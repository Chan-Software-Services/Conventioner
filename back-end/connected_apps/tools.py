"""The connector's tool table (T847).

A tool is a row: its name, what it says to the AI, the scope it needs, its annotations, the app's own
requests it makes (``routes``, as ``(method, rule)`` pairs) and the function that makes them and
answers the projection of what came back.
The row is the one place a tool lives: ``connector`` registers every row with the MCP server, the
scope challenge asks a row whether it writes, and ``app.a_request_loader`` signs a connection in only
for a route some row lists.

A tool's function takes ``app``, the connection's own way of asking the app (``in_process.Asker``),
then the tool's typed arguments, which become its input schema; it answers a dict, or raises
``ToolRefused`` with the sentence the AI is told.
Nothing of an applicant is in any answer: each is built by naming the fields it keeps.
"""
import functools
import inspect
import json
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Tuple

from connected_apps import config


#: The market actions whose refusals the setup tells the AI, by their names in the actions table.
YOUR_REFUSALS = ("change-setup", "change-form", "move-phase")


class ToolRefused(Exception):
    """A tool's answer that is a refusal; ``sentence`` is what the AI reads."""

    def __init__(self, sentence: str):
        super().__init__(sentence)
        self.sentence = sentence


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    scope: str
    read_only: bool
    run: Callable[..., Dict[str, Any]]
    routes: Tuple[Tuple[str, str], ...]
    destructive: bool = False
    idempotent: bool = False

    @property
    def writes(self) -> bool:
        return self.scope == config.WRITE_SCOPE


def list_markets(app) -> Dict[str, Any]:
    """Each market the organizer can see, as the market list serves it, by its allowlisted fields."""
    answer = app.get("/markets")
    if answer.status != 200:
        raise ToolRefused(answer.sentence())
    markets: List[Dict[str, Any]] = []
    for entry in answer.body.get("markets", []):
        dates = (entry.get("setupObject") or {}).get("marketDates") or []
        markets.append({
            "id": entry.get("id"),
            "name": entry.get("name"),
            "organization": entry.get("organization_name"),
            "phase": entry.get("phase"),
            "marketDates": [d.get("date") for d in dates if isinstance(d, dict)],
        })
    return {"markets": markets}


#: How a market's vendors apply, as the market guide says it, by the market's intake path.
HOW_VENDORS_APPLY = {
    "form": "on the market's page",
    "csv": "from your Google Form's responses",
}


def _read_of(app, route: str) -> Dict[str, Any]:
    """The body of the app's own answer to ``route``, or the app's refusal as the tool's."""
    answer = app.get(route)
    if answer.status != 200:
        raise ToolRefused(answer.sentence())
    return answer.body if isinstance(answer.body, dict) else {}


def list_organizations(app) -> Dict[str, Any]:
    """Each organization the organizer belongs to, by its id, name and the organizer's role in it."""
    body = _read_of(app, "/organizations")
    return {"organizations": [
        {"id": entry.get("id"), "name": entry.get("name"), "yourRole": entry.get("userRole")}
        for entry in body.get("organizations", []) if isinstance(entry, dict)]}


def get_market_setup(app, market_id: str) -> Dict[str, Any]:
    """A market's setup as the market read serves it, by the fields the AI is shown: the plan, the
    review setup, the revisions a write must send back, the reasons a change is locked and what is
    left before applications may open."""
    from datatypes import IntakeMode, MarketPhase, phase_label

    market = _read_of(app, f"/markets/{market_id}").get("market")
    if not isinstance(market, dict):
        raise ToolRefused("The market could not be read.")
    intake = IntakeMode(market.get("intakeMode") or IntakeMode.FORM.value)
    phase = MarketPhase(market.get("phase"))
    plan = market.get("setupObject") or {}
    refusals = market.get("actionRefusals") or {}
    blockers = (market.get("transitionBlockers") or {}).get("applications") or []
    slug = market.get("slug")
    return {
        "id": market.get("id"),
        "name": market.get("name"),
        "address": f"/{slug}" if slug else None,
        "phase": phase_label(phase, intake),
        "howVendorsApply": HOW_VENDORS_APPLY.get(intake.value),
        "plan": {key: plan.get(key) for key in (
            "marketDates", "tiers", "locations", "sections", "pricing", "tableTypes")},
        "planRevision": market.get("planRevision"),
        "formRevision": market.get("formRevision"),
        "reviewHighlights": market.get("reviewHighlights"),
        "nothingLeadsTheCard": market.get("nothingLeadsTheCard"),
        "rejectionRules": market.get("rejectionRules"),
        "noAutomaticRejections": market.get("noAutomaticRejections"),
        "setupLockReason": market.get("setupLockReason"),
        "applicationFormLockReason": market.get("applicationFormLockReason"),
        "yourRefusals": {action: refusals.get(action) for action in YOUR_REFUSALS},
        "whatIsLeft": [blocker.get("message") for blocker in blockers if isinstance(blocker, dict)],
    }


def get_application_form(app, market_id: str) -> Dict[str, Any]:
    """A market's application form: its questions as stored, the essential questions every form
    asks (by key and label), the ones it has declared it does not ask, and whether it may change."""
    import essential_fields

    body = _read_of(app, f"/markets/{market_id}/application-form")
    form = body.get("application_form") or {}
    return {
        "questions": form.get("fields") or [],
        "unaskedEssentials": form.get("unaskedEssentials") or [],
        "essentialQuestions": [
            {"key": key, "label": label} for key, label in essential_fields.ESSENTIAL_QUESTIONS],
        "editable": body.get("editable"),
        "lockReason": body.get("lock_reason"),
        "formRevision": body.get("formRevision"),
    }


def get_market_counts(app, market_id: str) -> Dict[str, Any]:
    """How many applied and where each stands, and the room the plan makes: the Stats page's
    counts, without its answers, check-in, fill or money headlines."""
    figures = _read_of(app, f"/markets/{market_id}/stats")
    applicants = figures.get("applicants") or {}
    return {
        "applicants": {key: applicants.get(key) for key in (
            "total", "addedByHand", "states", "openedAt", "closedAt")},
        "room": figures.get("room"),
    }


TOOLS: Tuple[Tool, ...] = (
    Tool(
        name="list_markets",
        description=(
            "List the markets the organizer can see: each one's id, name, organization, phase and "
            "market dates. Use an id from here for every other tool."),
        scope=config.READ_SCOPE,
        read_only=True,
        run=list_markets,
        routes=(("GET", "/markets"),),
    ),
    Tool(
        name="list_organizations",
        description=(
            "List the organizations the organizer belongs to: each one's id, name and the "
            "organizer's role in it."),
        scope=config.READ_SCOPE,
        read_only=True,
        run=list_organizations,
        routes=(("GET", "/organizations"),),
    ),
    Tool(
        name="get_market_setup",
        description=(
            "Read a market's setup: its plan (dates, tiers, locations, sections, prices, table "
            "types), review highlights, automatic rejections, the planRevision and formRevision to "
            "send back with a change, what locks a change, and whatIsLeft before applications may "
            "open. Read a market before changing it."),
        scope=config.READ_SCOPE,
        read_only=True,
        run=get_market_setup,
        routes=(("GET", "/markets/<market_id>"),),
    ),
    Tool(
        name="get_application_form",
        description=(
            "Read a market's application form: the organizer's own questions, the essential "
            "questions every form already asks, and the formRevision to send back with a change."),
        scope=config.READ_SCOPE,
        read_only=True,
        run=get_application_form,
        routes=(("GET", "/markets/<market_id>/application-form"),),
    ),
    Tool(
        name="get_market_counts",
        description=(
            "Count a market's applicants by where each stands, and the room its plan makes. "
            "Names no applicant."),
        scope=config.READ_SCOPE,
        read_only=True,
        run=get_market_counts,
        routes=(("GET", "/markets/<market_id>/stats"),),
    ),
)


def tool_named(name: Any) -> Tool | None:
    """The row of the table called ``name``, or None; read at call time, so a test may swap the table."""
    for tool in TOOLS:
        if tool.name == name:
            return tool
    return None


def the_routes_a_tool_may_ask() -> frozenset:
    """Every ``(method, rule)`` some row makes, the request loader's whole list."""
    return frozenset(route for tool in TOOLS for route in tool.routes)


def as_a_result(tool: Tool, connection: Dict[str, Any]):
    """The function the MCP server runs for ``tool``: it makes the tool's requests as ``connection``."""
    from mcp.types import CallToolResult, TextContent

    from connected_apps import in_process

    handler = tool.run

    @functools.wraps(handler)
    def call(**arguments: Any) -> CallToolResult:
        asker = in_process.Asker(connection())
        try:
            answer = handler(asker, **arguments)
        except ToolRefused as refused:
            return CallToolResult(
                content=[TextContent(type="text", text=refused.sentence)], is_error=True)
        return CallToolResult(
            content=[TextContent(type="text", text=json.dumps(answer))], structured_content=answer)

    parameters = list(inspect.signature(handler).parameters.values())[1:]
    call.__signature__ = inspect.Signature(  # type: ignore[attr-defined]
        parameters, return_annotation=CallToolResult)
    call.__annotations__ = {
        p.name: p.annotation for p in parameters if p.annotation is not inspect.Parameter.empty}
    call.__annotations__["return"] = CallToolResult
    return call

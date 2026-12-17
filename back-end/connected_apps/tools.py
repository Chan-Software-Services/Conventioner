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
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Tuple

from connected_apps import config


#: The market actions whose refusals the setup tells the AI, by their names in the actions table.
YOUR_REFUSALS = ("change-setup", "change-form", "move-phase")


#: What a write tool says to a connection that lacks ``markets:write``, in the challenge before the SDK
#: and again inside the tool.
NEEDS_WRITE_SCOPE = "Changing a market needs the markets:write scope."


#: An id no market has, which a tool asks for in place of a ``market_id`` that is more than one segment
#: of a route: the request is still made, only ever to ``/markets/no-such-market``, and the app answers
#: as it does for a market that does not exist.
NO_SUCH_MARKET = "no-such-market"


def _one_segment(market_id: Any) -> Any:
    """``market_id``, or ``NO_SUCH_MARKET`` when it holds a character that would end the route's
    segment or start its query, fragment or an escape."""
    if isinstance(market_id, str) and any(c in market_id for c in "/?#%"):
        return NO_SUCH_MARKET
    return market_id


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


#: What a refusal for a copy older than the stored market adds to the app's sentence.
READ_AGAIN = "Read the market again before changing it."

#: The way a market's vendors apply, by the sentence the AI is told it in, the intake path the app stores.
INTAKE_OF = {sentence: intake for intake, sentence in HOW_VENDORS_APPLY.items()}


def _refused_by(answer) -> ToolRefused:
    """The app's refusal as the tool's: its own sentence, and for a market that changed since it was
    read, what to do next."""
    sentence = answer.sentence()
    if answer.status == 409 and answer.body.get("code") == "market_changed":
        sentence = f"{sentence} {READ_AGAIN}"
    return ToolRefused(sentence)


def _written(answer) -> Dict[str, Any]:
    """The body of the app's answer to a write, or its refusal as the tool's."""
    if not 200 <= answer.status < 300:
        raise _refused_by(answer)
    return answer.body


#: The parts a plan write needs that a market made by a tool does not hold yet, empty as the app's own
#: plan page sends them, so the first plan write is not refused for a part the AI was never asked for.
NO_PLAN_YET: Dict[str, Any] = {
    "priority": [], "marketDates": [], "tiers": [], "locations": [], "sections": [],
    "assignmentOptions": {}}


def _the_plan_as_stored(app, market_id: str) -> Dict[str, Any]:
    """The market's stored plan and the intake path, as the market read serves them."""
    market = _read_of(app, f"/markets/{market_id}").get("market")
    if not isinstance(market, dict):
        raise ToolRefused("The market could not be read.")
    return {"setupObject": {**NO_PLAN_YET, **(market.get("setupObject") or {})},
            "intakeMode": market.get("intakeMode")}


def _the_setup_now(app, market_id: str) -> Dict[str, Any]:
    """The setup projection, read again after a write: what is stored, not what was sent."""
    return get_market_setup(app, market_id)


def create_market(app, organization_id: str, name: str, how_vendors_apply: str) -> Dict[str, Any]:
    """Create a market in an organization, a draft with no plan yet, owned by the organizer."""
    body = _written(app.post("/markets", {
        "name": name,
        "organizationId": organization_id,
        "intakeMode": INTAKE_OF.get(how_vendors_apply, how_vendors_apply),
        "creationDate": datetime.now(timezone.utc).isoformat(),
    }))
    market_id = body.get("market_id")
    return {"marketId": market_id, **_the_setup_now(app, market_id)}


def rename_market(app, market_id: str, name: str) -> Dict[str, Any]:
    """Rename a market, which moves its public address; the app allows it only in draft."""
    _written(app.put(f"/markets/{market_id}/name", {"name": name}))
    return _the_setup_now(app, market_id)


def save_market_plan(
    app, market_id: str, plan_revision: int,
    market_dates: List[Dict[str, Any]] | None = None, tiers: List[Dict[str, Any]] | None = None,
    locations: List[Dict[str, Any]] | None = None, sections: List[Dict[str, Any]] | None = None,
    pricing: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Replace each given part of a market's plan whole; the parts not given stay as stored."""
    given = {"marketDates": market_dates, "tiers": tiers, "locations": locations,
             "sections": sections, "pricing": pricing}
    stored = _the_plan_as_stored(app, market_id)
    plan = {**stored["setupObject"], **{key: part for key, part in given.items() if part is not None}}
    _written(app.put(f"/markets/{market_id}/plan", {"setupObject": plan, "planRevision": plan_revision}))
    return _the_setup_now(app, market_id)


def choose_how_vendors_apply(
    app, market_id: str, plan_revision: int, how_vendors_apply: str,
) -> Dict[str, Any]:
    """Choose how a market's vendors apply; the app allows it only in draft."""
    stored = _the_plan_as_stored(app, market_id)
    _written(app.put(f"/markets/{market_id}/plan", {
        "setupObject": stored["setupObject"],
        "intakeMode": INTAKE_OF.get(how_vendors_apply, how_vendors_apply),
        "planRevision": plan_revision,
    }))
    return _the_setup_now(app, market_id)


def save_table_types(app, market_id: str, table_types: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Replace a market's table types, which size a layout's tables; the app allows it only in draft."""
    _written(app.put(f"/markets/{market_id}/table-types", {"tableTypes": table_types}))
    return _the_setup_now(app, market_id)


def save_application_form(
    app, market_id: str, form_revision: int, questions: List[Dict[str, Any]],
    unasked_essentials: List[str],
) -> Dict[str, Any]:
    """Replace a market's own questions and the essential questions it does not ask, whole; the app
    allows it only in draft and before any application exists."""
    _written(app.put(f"/markets/{market_id}/application-form", {
        "fields": questions, "unaskedEssentials": unasked_essentials, "formRevision": form_revision}))
    return get_application_form(app, market_id)


def save_review_highlights(
    app, market_id: str, keys: List[str], nothing_leads_the_card: bool = False,
) -> Dict[str, Any]:
    """Choose which answers a reviewer reads first, or that nothing leads the card."""
    _written(app.put(f"/markets/{market_id}/review-highlights", {
        "keys": keys, "nothingLeadsTheCard": nothing_leads_the_card}))
    return _the_setup_now(app, market_id)


def save_automatic_rejections(
    app, market_id: str, rules: List[Dict[str, Any]], no_automatic_rejections: bool = False,
) -> Dict[str, Any]:
    """Choose which answers reject an application automatically, or that none does."""
    _written(app.put(f"/markets/{market_id}/rejection-rules", {
        "rules": rules, "noAutomaticRejections": no_automatic_rejections}))
    return _the_setup_now(app, market_id)


def open_applications(app, market_id: str) -> Dict[str, Any]:
    """Open a market to applications, as the Open applications button does: the app refuses while a
    blocker stands, and each blocker's message is what the AI is told."""
    answer = app.post(f"/markets/{market_id}/transition", {"toPhase": "applications"})
    if answer.status == 409 and answer.body.get("error") == "preconditions_not_met":
        blockers = [b.get("message") for b in answer.body.get("blockers") or [] if isinstance(b, dict)]
        raise ToolRefused(
            "Applications cannot open yet: " + " ".join(m for m in blockers if m)
            if any(blockers) else "Applications cannot open yet.")
    _written(answer)
    return _the_setup_now(app, market_id)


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
    Tool(
        name="create_market",
        description=(
            "Create a market, a draft with no plan yet, in an organization the organizer belongs to, "
            "and answer its setup. how_vendors_apply is \"on the market's page\" or \"from your Google "
            "Form's responses\". The organizer owns it."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=create_market,
        routes=(("POST", "/markets"), ("GET", "/markets/<market_id>")),
    ),
    Tool(
        name="rename_market",
        description=(
            "Rename a market. Its public address follows the name, so the app allows it only while "
            "the market is a draft."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=rename_market,
        routes=(("PUT", "/markets/<market_id>/name"), ("GET", "/markets/<market_id>")),
        idempotent=True,
    ),
    Tool(
        name="save_market_plan",
        description=(
            "Replace the parts of a market's plan you give, each whole: market_dates, tiers, "
            "locations, sections and pricing. A part you leave out stays as stored. Send the "
            "planRevision you read; the plan settles on leaving draft. Read the market first."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=save_market_plan,
        routes=(("PUT", "/markets/<market_id>/plan"), ("GET", "/markets/<market_id>")),
        destructive=True,
        idempotent=True,
    ),
    Tool(
        name="choose_how_vendors_apply",
        description=(
            "Choose how a market's vendors apply: \"on the market's page\" or \"from your Google "
            "Form's responses\". Send the planRevision you read; the app allows it only while the "
            "market is a draft."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=choose_how_vendors_apply,
        routes=(("PUT", "/markets/<market_id>/plan"), ("GET", "/markets/<market_id>")),
        destructive=True,
        idempotent=True,
    ),
    Tool(
        name="save_table_types",
        description=(
            "Replace a market's table types, each with an id, a name and a width and depth in "
            "millimetres. A type tables use is not taken away, and the types settle on leaving draft."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=save_table_types,
        routes=(("PUT", "/markets/<market_id>/table-types"), ("GET", "/markets/<market_id>")),
        destructive=True,
        idempotent=True,
    ),
    Tool(
        name="save_application_form",
        description=(
            "Replace the organizer's own application questions whole (each with a key, label, type "
            "and options) and the essential questions the market does not ask (unasked_essentials, "
            "rankings only). Send the formRevision you read. The app allows it only in draft and "
            "before any application exists."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=save_application_form,
        routes=(("PUT", "/markets/<market_id>/application-form"),
                ("GET", "/markets/<market_id>/application-form")),
        destructive=True,
        idempotent=True,
    ),
    Tool(
        name="save_review_highlights",
        description=(
            "Choose which answers a reviewer reads first, by question key, or set "
            "nothing_leads_the_card to decide that none leads."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=save_review_highlights,
        routes=(("PUT", "/markets/<market_id>/review-highlights"), ("GET", "/markets/<market_id>")),
        destructive=True,
        idempotent=True,
    ),
    Tool(
        name="save_automatic_rejections",
        description=(
            "Choose which answers reject an application automatically: each rule names a question "
            "key and the answers that reject. Set no_automatic_rejections to decide that none "
            "does. The app refuses a rule a question cannot carry."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=save_automatic_rejections,
        routes=(("PUT", "/markets/<market_id>/rejection-rules"), ("GET", "/markets/<market_id>")),
        destructive=True,
        idempotent=True,
    ),
    Tool(
        name="open_applications",
        description=(
            "Open a market to applications, which vendors can then send. Ask the organizer to "
            "confirm first. The app refuses while something is left to do, and says what."),
        scope=config.WRITE_SCOPE,
        read_only=False,
        run=open_applications,
        routes=(("POST", "/markets/<market_id>/transition"), ("GET", "/markets/<market_id>")),
        destructive=True,
        idempotent=False,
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
        who = connection()
        try:
            if tool.writes and config.WRITE_SCOPE not in who["scopes"]:
                raise ToolRefused(NEEDS_WRITE_SCOPE)
            if "market_id" in arguments:
                arguments["market_id"] = _one_segment(arguments["market_id"])
            answer = handler(in_process.Asker(who), **arguments)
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

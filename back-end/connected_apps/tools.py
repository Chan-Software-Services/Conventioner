import functools
import inspect
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Tuple

from connected_apps import config


YOUR_REFUSALS = ("change-setup", "change-form", "move-phase")


NEEDS_WRITE_SCOPE = "Changing a market needs the markets:write scope."


NO_SUCH_MARKET = "no-such-market"


def _one_segment(market_id: Any) -> Any:
    if isinstance(market_id, str) and any(c in market_id for c in "/?#%"):
        return NO_SUCH_MARKET
    return market_id


class ToolRefused(Exception):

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


HOW_VENDORS_APPLY = {
    "form": "on the market's page",
    "csv": "from your Google Form's responses",
}


def _read_of(app, route: str) -> Dict[str, Any]:
    answer = app.get(route)
    if answer.status != 200:
        raise ToolRefused(answer.sentence())
    return answer.body if isinstance(answer.body, dict) else {}


def list_organizations(app) -> Dict[str, Any]:
    body = _read_of(app, "/organizations")
    return {"organizations": [
        {"id": entry.get("id"), "name": entry.get("name"), "yourRole": entry.get("userRole")}
        for entry in body.get("organizations", []) if isinstance(entry, dict)]}


def get_market_setup(app, market_id: str) -> Dict[str, Any]:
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
    figures = _read_of(app, f"/markets/{market_id}/stats")
    applicants = figures.get("applicants") or {}
    return {
        "applicants": {key: applicants.get(key) for key in (
            "total", "addedByHand", "states", "openedAt", "closedAt")},
        "room": figures.get("room"),
    }


READ_AGAIN = "Read the market again before changing it."

INTAKE_OF = {sentence: intake for intake, sentence in HOW_VENDORS_APPLY.items()}


def _refused_by(answer) -> ToolRefused:
    sentence = answer.sentence()
    if answer.status == 409 and answer.body.get("code") == "market_changed":
        sentence = f"{sentence} {READ_AGAIN}"
    return ToolRefused(sentence)


def _written(answer) -> Dict[str, Any]:
    if not 200 <= answer.status < 300:
        raise _refused_by(answer)
    return answer.body


NO_PLAN_YET: Dict[str, Any] = {
    "priority": [], "marketDates": [], "tiers": [], "locations": [], "sections": [],
    "assignmentOptions": {}}


def _the_plan_as_stored(app, market_id: str) -> Dict[str, Any]:
    market = _read_of(app, f"/markets/{market_id}").get("market")
    if not isinstance(market, dict):
        raise ToolRefused("The market could not be read.")
    return {"setupObject": {**NO_PLAN_YET, **(market.get("setupObject") or {})},
            "intakeMode": market.get("intakeMode")}


def _the_setup_now(app, market_id: str) -> Dict[str, Any]:
    return get_market_setup(app, market_id)


def create_market(app, organization_id: str, name: str, how_vendors_apply: str) -> Dict[str, Any]:
    body = _written(app.post("/markets", {
        "name": name,
        "organizationId": organization_id,
        "intakeMode": INTAKE_OF.get(how_vendors_apply, how_vendors_apply),
        "creationDate": datetime.now(timezone.utc).isoformat(),
    }))
    market_id = body.get("market_id")
    return {"marketId": market_id, **_the_setup_now(app, market_id)}


def rename_market(app, market_id: str, name: str) -> Dict[str, Any]:
    _written(app.put(f"/markets/{market_id}/name", {"name": name}))
    return _the_setup_now(app, market_id)


def save_market_plan(
    app, market_id: str, plan_revision: int,
    market_dates: List[Dict[str, Any]] | None = None, tiers: List[Dict[str, Any]] | None = None,
    locations: List[Dict[str, Any]] | None = None, sections: List[Dict[str, Any]] | None = None,
    pricing: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    given = {"marketDates": market_dates, "tiers": tiers, "locations": locations,
             "sections": sections, "pricing": pricing}
    stored = _the_plan_as_stored(app, market_id)
    plan = {**stored["setupObject"], **{key: part for key, part in given.items() if part is not None}}
    _written(app.put(f"/markets/{market_id}/plan", {"setupObject": plan, "planRevision": plan_revision}))
    return _the_setup_now(app, market_id)


def choose_how_vendors_apply(
    app, market_id: str, plan_revision: int, how_vendors_apply: str,
) -> Dict[str, Any]:
    stored = _the_plan_as_stored(app, market_id)
    _written(app.put(f"/markets/{market_id}/plan", {
        "setupObject": stored["setupObject"],
        "intakeMode": INTAKE_OF.get(how_vendors_apply, how_vendors_apply),
        "planRevision": plan_revision,
    }))
    return _the_setup_now(app, market_id)


def save_table_types(app, market_id: str, table_types: List[Dict[str, Any]]) -> Dict[str, Any]:
    _written(app.put(f"/markets/{market_id}/table-types", {"tableTypes": table_types}))
    return _the_setup_now(app, market_id)


def save_application_form(
    app, market_id: str, form_revision: int, questions: List[Dict[str, Any]],
    unasked_essentials: List[str],
) -> Dict[str, Any]:
    _written(app.put(f"/markets/{market_id}/application-form", {
        "fields": questions, "unaskedEssentials": unasked_essentials, "formRevision": form_revision}))
    return get_application_form(app, market_id)


def save_review_highlights(
    app, market_id: str, keys: List[str], nothing_leads_the_card: bool = False,
) -> Dict[str, Any]:
    _written(app.put(f"/markets/{market_id}/review-highlights", {
        "keys": keys, "nothingLeadsTheCard": nothing_leads_the_card}))
    return _the_setup_now(app, market_id)


def save_automatic_rejections(
    app, market_id: str, rules: List[Dict[str, Any]], no_automatic_rejections: bool = False,
) -> Dict[str, Any]:
    _written(app.put(f"/markets/{market_id}/rejection-rules", {
        "rules": rules, "noAutomaticRejections": no_automatic_rejections}))
    return _the_setup_now(app, market_id)


def open_applications(app, market_id: str) -> Dict[str, Any]:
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
    for tool in TOOLS:
        if tool.name == name:
            return tool
    return None


def the_routes_a_tool_may_ask() -> frozenset:
    return frozenset(route for tool in TOOLS for route in tool.routes)


def as_a_result(tool: Tool, connection: Dict[str, Any]):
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

from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Mapping, Optional

import api.permissions as PermissionsApi
from assignment.made_from import assignment_rules
from client_errors import ForbiddenError
from datatypes import Market, MarketPermission, MarketRole, Organization, SetupObject
from utils.email_address import normalized_email


@dataclass(frozen=True)
class Action:
    id: str
    group: str
    label: str
    default: MarketRole
    may_what: str
    fixed: bool = False
    on_top_of: Optional["Action"] = None


ACTIONS: Dict[str, Action] = {}


def action(
    action_id: str, group: str, label: str, default: MarketRole, may_what: str, *,
    fixed: bool = False, on_top_of: Optional[Action] = None,
) -> Action:
    if action_id in ACTIONS:
        raise ValueError(f"The table already has a row {action_id!r}.")
    row = Action(action_id, group, label, default, may_what, fixed, on_top_of)
    ACTIONS[action_id] = row
    return row


READ = action(
    "read", "Reading",
    "Read the market: its applications, assignments, statistics, attendance and floorplan "
    "export",
    MarketRole.VIEWER, "see this market", fixed=True)
READ_HISTORY = action(
    "read-history", "Reading", "Read the market's history", MarketRole.VIEWER,
    "read this market's history")
EXPORT_CSV = action(
    "export-csv", "Reading", "Export CSV", MarketRole.VIEWER, "export this market's CSV")
CHANGE_SETUP = action(
    "change-setup", "Market Setup", "Change Market Setup: the plan, its floorplans, the market's name",
    MarketRole.EDITOR, "change this market's setup")
CHANGE_FORM = action(
    "change-form", "Market Setup",
    "Change the form, the automatic rejections and the review highlights",
    MarketRole.EDITOR, "change this market's form, automatic rejections or review highlights")
IMPORT_APPLICATIONS = action(
    "import-applications", "Applications", "Import applications, and start a market from a CSV",
    MarketRole.ADMIN, "import applications or start this market from a CSV")
GIVE_VERDICTS = action(
    "give-verdicts", "Applications", "Give verdicts and follow-ups", MarketRole.EDITOR,
    "give verdicts and follow-ups on this market")
CHANGE_VERDICTS = action(
    "change-verdicts", "Applications", "Change a verdict, or overturn an automatic rejection",
    MarketRole.ADMIN, "change a verdict or overturn an automatic rejection on this market",
    on_top_of=GIVE_VERDICTS)
CHOOSE_REVIEWERS = action(
    "choose-reviewers", "Applications", "Choose reviewers", MarketRole.ADMIN,
    "choose this market's reviewers")
REVIEW_WHEN_CHOSEN = action(
    "review-when-chosen", "Applications",
    "Be chosen as a reviewer, and then give verdicts and follow-ups", MarketRole.VIEWER,
    "be chosen as a reviewer on this market")
MOVE_PHASE = action(
    "move-phase", "Lifecycle", "Move the phase", MarketRole.ADMIN, "move this market's phase")
STOP_APPLICATIONS = action(
    "stop-applications", "Lifecycle", "Stop taking applications, and take them again",
    MarketRole.ADMIN, "stop or resume taking applications on this market")
PUBLISH_RESULTS = action(
    "publish-results", "Lifecycle", "Publish results", MarketRole.ADMIN,
    "publish this market's results")
ADD_VENDOR = action(
    "add-vendor", "Vendors", "Add a vendor who never applied", MarketRole.EDITOR,
    "add a vendor to this market")
WRITE_VENDOR_NOTES = action(
    "write-vendor-notes", "Vendors", "Write vendor notes", MarketRole.EDITOR,
    "write notes on this market's vendors")
UPDATE_VENDOR_INFO = action(
    "update-vendor-info", "Vendors", "Update a vendor's info", MarketRole.EDITOR,
    "update this market's vendors' info")
UPDATE_ASSIGNMENT_OR_PRICE_INFO = action(
    "update-assignment-or-price-info", "Vendors", "Update info the assignment or price reads",
    MarketRole.ADMIN, "update the answers this market's assignment or prices read")
ASSIGN = action(
    "assign", "Assignment", "Allocate tables, change the assignment rules, and assign, swap or free seats",
    MarketRole.EDITOR, "allocate this market's tables, change its assignment rules or assign its vendors")
RECORD_PAYMENT = action(
    "record-payment", "Payments", "Record a payment", MarketRole.EDITOR,
    "record payments on this market")
CHANGE_OWED = action(
    "change-owed", "Payments", "Change the amount owed", MarketRole.ADMIN,
    "change what this market's vendors owe")
ADJUST_PAID = action(
    "adjust-paid", "Payments", "Adjust the amount paid: edit or remove a payment, record a refund",
    MarketRole.ADMIN, "adjust what this market's vendors paid")
CHECK_IN = action(
    "check-in", "The door", "Check vendors in", MarketRole.EDITOR,
    "check vendors in at this market")
CONNECT_DISCORD = action(
    "connect-discord", "Discord", "Connect Discord and give roles", MarketRole.ADMIN,
    "connect this market to Discord or give its role")
PUBLISH_MAP = action(
    "publish-map", "Public map", "Publish the map", MarketRole.ADMIN,
    "turn the public map on or off and choose what it shows")
MANAGE_EDITORS_AND_VIEWERS = action(
    "manage-editors-and-viewers", "People", "Give and take Editor and Viewer roles",
    MarketRole.ADMIN, "give or take Editor and Viewer roles on this market")
MANAGE_ADMINS = action(
    "manage-admins", "People", "Give and take Admin roles", MarketRole.OWNER,
    "give or take Admin roles on this market", fixed=True)
HAND_ON_MARKET = action(
    "hand-on-market", "People", "Transfer ownership", MarketRole.OWNER,
    "transfer this market's ownership to someone else", fixed=True)
DELETE_MARKET = action(
    "delete-market", "People", "Delete the market", MarketRole.OWNER, "delete this market",
    fixed=True)
CHANGE_THE_TABLE = action(
    "change-the-table", "People", "Change this table", MarketRole.OWNER,
    "change who may do what on this market", fixed=True)


BUILT_IN = "built-in"
FROM_ORGANIZATION = "organization"
ON_THIS_MARKET = "market"
_STORED_SOURCES = (FROM_ORGANIZATION, ON_THIS_MARKET)


def held_row(row: Action, rows: Mapping[str, Any]) -> Optional[MarketPermission]:
    if row.fixed or not isinstance(rows, Mapping):
        return None
    held = rows.get(row.id)
    if isinstance(held, dict):
        try:
            held = MarketPermission(**held)
        except Exception:
            return None
    if not isinstance(held, MarketPermission):
        return None
    if held.role not in _ROLE_VALUES or held.source not in _STORED_SOURCES:
        return None
    return held


_ROLE_VALUES = frozenset(role.value for role in MarketRole)


def row_state(row: Action, held: Optional[MarketPermission]) -> Dict[str, str]:
    if held is None:
        return {"role": row.default.value, "source": BUILT_IN}
    return {"role": held.role, "source": held.source}


NOT_A_ROLE = "A row's role is one of viewer, editor, admin or owner."


def fixed_row_refusal(row: Action) -> str:
    return f'Who may take the row "{row.label}" is fixed, so it cannot be changed.'


def _minimum_role_of(row: Action, rows: Mapping[str, Any]) -> MarketRole:
    held = held_row(row, rows)
    return MarketRole(held.role) if held else row.default


def minimum_role(row: Action, market: Market) -> MarketRole:
    return _minimum_role_of(row, market.permissions)


def table(market: Market) -> List[Dict[str, Any]]:
    return _table_of(market.permissions)


def _table_of(rows: Mapping[str, Any]) -> List[Dict[str, Any]]:
    served = []
    for row in ACTIONS.values():
        held = held_row(row, rows)
        role = MarketRole(held.role) if held else row.default
        served.append({
            "id": row.id,
            "group": row.group,
            "label": row.label,
            "role": role.value,
            "default": row.default.value,
            "source": held.source if held else BUILT_IN,
            "fixed": row.fixed,
            "mayWhat": row.may_what,
            "whoMay": _WHO_MAY[who_may(row, rows)],
        })
    return served


def organization_rows(stored: Any) -> Dict[str, MarketPermission]:
    if not isinstance(stored, Mapping):
        return {}
    copied = {}
    for row in ACTIONS.values():
        value = stored.get(row.id)
        role = value.get("role") if isinstance(value, Mapping) else None
        held = held_row(row, {row.id: {"role": role, "source": FROM_ORGANIZATION}})
        if held is not None:
            copied[row.id] = held
    return copied


def default_table(stored: Any) -> List[Dict[str, Any]]:
    return _table_of(organization_rows(stored))


def who_may(row: Action, rows: Mapping[str, Any]) -> MarketRole:
    role = _minimum_role_of(row, rows)
    if row.on_top_of is None:
        return role
    under = who_may(row.on_top_of, rows)
    return under if PermissionsApi.role_reaches(under, role) else role


_WHO_MAY = {
    MarketRole.VIEWER: "someone who holds a role",
    MarketRole.EDITOR: "an Editor, an Admin or the owner",
    MarketRole.ADMIN: "an Admin or the owner",
    MarketRole.OWNER: "the market's owner",
}


def refusal_sentence(row: Action, required: Optional[MarketRole] = None) -> str:
    return f"Only {_WHO_MAY[required or row.default]} may {row.may_what}."


def refusal(
    row: Action, user_email: str, market: Market, organization: Optional[Organization],
) -> Optional[str]:
    if row.on_top_of is not None:
        under = refusal(row.on_top_of, user_email, market, organization)
        if under:
            return under
    required = minimum_role(row, market)
    if PermissionsApi.user_has_permission(user_email, market, required, organization):
        return None
    if row is GIVE_VERDICTS and is_chosen(user_email, market) and PermissionsApi.user_has_permission(
            user_email, market, minimum_role(REVIEW_WHEN_CHOSEN, market), organization):
        return None
    return refusal_sentence(row, required)


class RecordedARefusal(AssertionError):
    pass


@dataclass(frozen=True)
class Asked:
    row: Action
    market_id: str
    actor: str
    refused: Optional[str]

    def record(
        self, *, kind: Optional[str] = None, vendors: Iterable[str] = (),
        subject: Any = None, detail: Any, at: Optional[str] = None,
    ) -> None:
        if self.refused is not None:
            raise RecordedARefusal(
                f"A change on market {self.market_id} was recorded under {self.row.id!r}, which "
                "its person was refused.")
        import history as History
        History._record(self.market_id, self.actor, self.row, kind=kind, vendors=vendors,
                        subject=subject, detail=detail, at=at)


def ask(
    row: Action, user_email: str, market: Market, organization: Optional[Organization],
) -> Asked:
    return Asked(row, market.id, user_email, refusal(row, user_email, market, organization))


def role_refusal(
    row: Action, role: Optional[MarketRole], rows: Mapping[str, Any], chosen: bool = False,
) -> Optional[str]:
    if row.on_top_of is not None:
        under = role_refusal(row.on_top_of, role, rows, chosen)
        if under:
            return under
    required = _minimum_role_of(row, rows)
    if PermissionsApi.role_reaches(role, required):
        return None
    if row is GIVE_VERDICTS and chosen and PermissionsApi.role_reaches(
            role, _minimum_role_of(REVIEW_WHEN_CHOSEN, rows)):
        return None
    return refusal_sentence(row, required)


def is_chosen(user_email: str, market: Market) -> bool:
    address = normalized_email(user_email)
    team = market.review_team
    return bool(address) and team is not None and any(
        normalized_email(person.email) == address for person in team.reviewers)


def may_be_chosen(
    user_id: Optional[str], market: Market, organization: Optional[Organization],
) -> bool:
    return PermissionsApi.role_reaches(
        PermissionsApi.market_role_of(user_id, market, organization),
        minimum_role(REVIEW_WHEN_CHOSEN, market))


def may(
    row: Action, user_email: str, market: Market, organization: Optional[Organization],
) -> bool:
    return refusal(row, user_email, market, organization) is None


def ask_assign_if_the_rules_change(
    market: Market, plan: SetupObject, user_email: str, organization: Optional[Organization],
) -> Optional[Asked]:
    if assignment_rules(plan) == assignment_rules(market.setup_object):
        return None
    asked = ask(ASSIGN, user_email, market, organization)
    if asked.refused:
        raise ForbiddenError(asked.refused)
    return asked


def roles_row(role: MarketRole) -> Action:
    if role in (MarketRole.EDITOR, MarketRole.VIEWER):
        return MANAGE_EDITORS_AND_VIEWERS
    return MANAGE_ADMINS

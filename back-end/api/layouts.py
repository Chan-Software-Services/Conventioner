import copy
import logging
import uuid
from typing import Any, Dict, List, Optional

from pydantic import ValidationError

from assignment.utils import convert_keys_to_camel_case, convert_keys_to_snake_case
from client_errors import BadRequestError, ConflictError, parse_failure_detail
from datatypes import AssignmentOptionObject, Market, SetupObject, TableTypeObject
from market_documents import market_doc_key
from market_write import write_market

import api.market_actions as Actions
import api.markets as MarketsApi
import floorplan_limits as FloorplanLimits
import history as History

logger = logging.getLogger(__name__)

TABLE_TYPES_WRITE_FIELDS = ("tableTypes",)

NOT_A_LIST = "tableTypes must be a list of objects."
NO_NAME = "Each table type needs a name."
SAME_ID = "Each table type needs its own id."
TYPE_IN_USE_TEMPLATE = "{count} {name}. Change {them} first."


def _same_name_refusal(name: str) -> str:
    return f"Two table types are named {name}. Give each its own name."


def _type_in_use(count: int, name: str) -> str:
    if count == 1:
        return TYPE_IN_USE_TEMPLATE.format(count="1 table is", name=name, them="it")
    return TYPE_IN_USE_TEMPLATE.format(count=f"{count:,} tables are", name=name, them="them")


def size_in_words(width_mm: float, depth_mm: float) -> str:
    def cm(mm: float) -> str:
        return f"{round(mm / 10, 1):g}"
    return f"{cm(width_mm)} x {cm(depth_mm)} cm"


def _in_words(table_types: List[TableTypeObject]) -> List[Dict[str, str]]:
    return [{"id": table_type.id, "name": table_type.name,
             "size": size_in_words(table_type.width_mm, table_type.depth_mm)}
            for table_type in table_types]


def _camel(part: Any) -> Any:
    if not isinstance(part, str):
        return part
    head, *rest = part.split("_")
    return head + "".join(word[:1].upper() + word[1:] for word in rest)


def _parsed(market_id: str, sent: List[Dict[str, Any]]) -> List[TableTypeObject]:
    parsed: List[TableTypeObject] = []
    for index, raw in enumerate(sent):
        try:
            table_type = TableTypeObject.model_validate(convert_keys_to_snake_case(raw))
        except ValidationError as e:
            logger.warning("Refused table types for market %s: %s", market_id,
                           parse_failure_detail(e))
            problems = "; ".join(
                ".".join(str(_camel(part)) for part in (index, *problem["loc"]))
                + f": {problem['msg']}"
                for problem in e.errors(include_url=False, include_context=False,
                                        include_input=False))
            raise BadRequestError(f"Invalid table types: {problems}") from e
        given = raw.get("id")
        parsed.append(table_type.model_copy(update={
            "name": table_type.name.strip(),
            "id": given if isinstance(given, str) and given.strip() else str(uuid.uuid4()),
        }))
    return parsed


def _rules_refusal(table_types: List[TableTypeObject]) -> Optional[str]:
    if any(not table_type.name for table_type in table_types):
        return NO_NAME
    seen: Dict[str, str] = {}
    for table_type in table_types:
        key = table_type.name.casefold()
        if key in seen:
            return _same_name_refusal(seen[key])
        seen[key] = table_type.name
    if len({table_type.id for table_type in table_types}) != len(table_types):
        return SAME_ID
    return None


def _in_use_refusal(plan: Optional[SetupObject], table_types: List[TableTypeObject]) -> Optional[str]:
    if plan is None:
        return None
    kept = {table_type.id for table_type in table_types}
    for gone in plan.table_types:
        if gone.id in kept:
            continue
        count = sum(
            1 for floorplan in plan.floorplans or [] if floorplan.location_id is not None
            for table in floorplan.tables if table.table_type_id == gone.id)
        if count:
            return _type_in_use(count, gone.name)
    return None


def _empty_plan() -> SetupObject:
    return SetupObject(
        priority=[], market_dates=[], tiers=[], locations=[], sections=[],
        assignment_options=AssignmentOptionObject(),
    )


def save_table_types(market_id: str, body: Dict[str, Any], requesting_user: str) -> List[Dict[str, Any]]:
    extra = sorted(set(body) - set(TABLE_TYPES_WRITE_FIELDS))
    if extra:
        raise BadRequestError(
            f"The table types write carries only tableTypes; it does not accept {', '.join(extra)}.")
    sent = body.get("tableTypes")
    if not isinstance(sent, list) or not all(isinstance(one, dict) for one in sent):
        raise BadRequestError(NOT_A_LIST)

    change = MarketsApi._market_change(market_id, requesting_user, Actions.CHANGE_SETUP)
    market: Market = change.market
    settled = MarketsApi.setup_lock_reason(market)
    if settled:
        raise ConflictError(settled)

    table_types = _parsed(market_id, sent)
    refused = FloorplanLimits.table_types_refusal(table_types) or _rules_refusal(table_types)
    if refused:
        raise BadRequestError(refused)
    stored = market.setup_object
    refused = _in_use_refusal(stored, table_types)
    if refused:
        raise BadRequestError(refused)

    proposed = stored or _empty_plan()
    prepared = MarketsApi.prepared_plan(
        market, {"setupObject": convert_keys_to_camel_case(proposed.model_dump())},
        table_types=table_types)
    plan_key = market_doc_key("setup_object")
    written_plan = prepared.update[plan_key]
    update = ({plan_key: written_plan} if stored is None
              else {f"{plan_key}.tableTypes": written_plan["tableTypes"]})
    write_market(market, {"$set": update},
                 revisions={MarketsApi.PLAN_REVISION_KEY: market.plan_revision})

    before = _in_words(stored.table_types if stored else [])
    after = _in_words(prepared.plan.table_types)
    change.asked.record(
        kind=History.TABLE_TYPES,
        detail=lambda: History.changes({"table_types": before}, {"table_types": after}),
    )
    return copy.deepcopy(written_plan["tableTypes"])

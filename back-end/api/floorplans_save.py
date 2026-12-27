import logging
import uuid
from typing import Any, Dict, List, Optional, Tuple

from flask import Blueprint, request, jsonify
from flask_login import login_required
from pydantic import ValidationError

from assignment.utils import convert_keys_to_camel_case, convert_keys_to_snake_case
from client_errors import BadRequestError, field_named_copy, parse_failure_detail
from datatypes import (
    AssignmentOptionObject, FloorplanObject, SetupObject, StartingCount, TableTypeObject,
)
import layout as Layout
from market_write import MarketChanged, write_market
from services.gridfs_service import delete_image
from utils.identity import authenticated_email
from utils.request_body import NOT_AN_OBJECT, string_field

import api.markets as MarketsApi
import api.market_actions as Actions
import history as History

logger = logging.getLogger(__name__)

floorplans_save_bp = Blueprint("floorplans_save", __name__)


def _empty_plan() -> SetupObject:
    return SetupObject(
        priority=[], market_dates=[], tiers=[], locations=[], sections=[],
        assignment_options=AssignmentOptionObject(),
    )


def _not_whole_refusal(
    e: ValidationError, body: Dict[str, Any], plan: Optional[SetupObject],
) -> Optional[str]:
    errors = e.errors()
    if not errors or plan is None or not all(
            len(error["loc"]) == 3 and error["loc"][0] == "tables" and error["loc"][2] == "number"
            for error in errors):
        return None
    tables = body["floorplan"].get("tables")
    table = tables[errors[0]["loc"][1]] if isinstance(tables, list) else None
    section_id = table.get("sectionId") if isinstance(table, dict) else None
    for section in plan.sections:
        if section.id == section_id:
            return Layout.numbered_to_its_count(section.name, section.count)
    return None


def _follows_the_plan(
    stored: Optional[SetupObject], floorplan_id: Any, settled: Optional[str],
) -> bool:
    for held in (stored.floorplans if stored else None) or []:
        if held.id == floorplan_id:
            return held.follows_plan
    return settled is not None


def _parsed_floorplan(
    market_id: str, body: Dict[str, Any], follows_plan: bool = False,
    plan: Optional[SetupObject] = None,
) -> FloorplanObject:
    try:
        floorplan = FloorplanObject.model_validate(convert_keys_to_snake_case(body["floorplan"]))
    except ValidationError as e:
        logger.warning("Refused a floorplan for market %s: %s", market_id, parse_failure_detail(e))
        numbering = _not_whole_refusal(e, body, plan) if follows_plan else None
        raise BadRequestError(
            numbering or field_named_copy("Invalid floorplan", e)) from e
    given_id = body["floorplan"].get("id")
    if not isinstance(given_id, str) or not given_id.strip():
        raise BadRequestError("A floorplan needs its id.")
    return floorplan


def _with_floorplan(
    floorplans: Optional[List[FloorplanObject]], floorplan: FloorplanObject,
) -> List[FloorplanObject]:
    kept = list(floorplans or [])
    for index, stored in enumerate(kept):
        if stored.id == floorplan.id:
            kept[index] = floorplan
            return kept
    return kept + [floorplan]


STALE_LAYOUT = "This layout changed elsewhere. Reload to see the latest."

STANDARD_TABLE_TYPE = {"name": "Standard 6 ft", "width_mm": 1830, "depth_mm": 760}


SAVE_ID_MAX_LENGTH = 64


class StaleLayout(Exception):
    pass


def _revision(data: Dict[str, Any]) -> Optional[int]:
    revision = data.get("revision")
    if isinstance(revision, bool) or not isinstance(revision, int) or revision < 0:
        return None
    return revision


def _save_id(data: Dict[str, Any], field: str) -> Optional[str]:
    save_id = data.get(field)
    if save_id is None:
        return None
    if not isinstance(save_id, str) or not save_id.strip() or len(save_id) > SAVE_ID_MAX_LENGTH:
        raise BadRequestError(f"{field} must be a short text")
    return save_id


def _stands_where_the_save_read_it(
    held: FloorplanObject, revision: int, follows_save_id: Optional[str],
) -> bool:
    if held.revision == revision:
        return True
    return (follows_save_id is not None and held.save_id == follows_save_id
            and held.revision == revision + 1)


def _stored_layout(
    stored: Optional[SetupObject], floorplan: FloorplanObject, revision: int,
    follows_save_id: Optional[str],
) -> Optional[FloorplanObject]:
    floorplans = (stored.floorplans if stored else None) or []
    for held in floorplans:
        if held.id == floorplan.id:
            if not _stands_where_the_save_read_it(held, revision, follows_save_id):
                raise StaleLayout()
            return held
    if revision != 0:
        raise StaleLayout()
    if floorplan.location_id is not None and any(
            held.location_id == floorplan.location_id for held in floorplans):
        raise StaleLayout()
    return None


def _started(plan: SetupObject, floorplan: FloorplanObject, settled: bool) -> FloorplanObject:
    counts = [
        StartingCount(section_id=section.id, count=section.count)
        for section in plan.sections
        if section.location is not None and section.location.id == floorplan.location_id
    ]
    return floorplan.model_copy(update={"starting_counts": counts, "follows_plan": settled})


@floorplans_save_bp.route("/save-to-market", methods=["POST"])
@login_required
def save_floorplan_to_market() -> Tuple[Any, int]:
    data = request.get_json(silent=True)
    if not data:
        return jsonify({"error": "Request body must be valid JSON"}), 400
    if not isinstance(data, dict):
        return jsonify({"error": NOT_AN_OBJECT}), 400

    market_id = string_field(data, "market_id")
    if not market_id:
        return jsonify({"error": "market_id is required"}), 400
    if not isinstance(data.get("floorplan"), dict):
        return jsonify({"error": "floorplan is required"}), 400
    revision = _revision(data)
    if revision is None:
        return jsonify({"error": "revision is required"}), 400
    save_id = _save_id(data, "save_id")
    follows_save_id = _save_id(data, "follows_save_id")

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return jsonify({"error": "Market not found"}), 404
    if context.market is None:
        return jsonify({"error": "Invalid market data"}), 400
    market = context.market

    asked = Actions.ask(Actions.CHANGE_SETUP, authenticated_email(), market, context.organization)
    if asked.refused:
        return jsonify({"error": asked.refused}), 403
    refusal = MarketsApi.archived_refusal(market)
    if refusal:
        return jsonify({"error": refusal}), 403
    settled = MarketsApi.setup_lock_reason(market)

    stored = market.setup_object
    floorplan = _parsed_floorplan(
        market_id, data, _follows_the_plan(stored, data["floorplan"].get("id"), settled), stored)
    proposed = stored or _empty_plan()

    try:
        held = _stored_layout(stored, floorplan, revision, follows_save_id)
    except StaleLayout:
        return jsonify({"error": STALE_LAYOUT}), 409
    table_types = None
    if held is None:
        floorplan = _started(proposed, floorplan, settled is not None)
        if not proposed.table_types:
            table_types = [TableTypeObject(id=str(uuid.uuid4()), **STANDARD_TABLE_TYPE)]
    else:
        floorplan = floorplan.model_copy(update={
            "location_id": held.location_id, "starting_counts": held.starting_counts,
            "follows_plan": held.follows_plan})
    floorplan = Layout.in_its_sections(
        floorplan.model_copy(update={
            "revision": (held.revision if held else 0) + 1, "save_id": save_id}), proposed)
    floorplans = _with_floorplan(stored.floorplans if stored else None, floorplan)
    if settled:
        refused = Layout.settled_layout_refusal(
            stored, proposed.model_copy(update={"floorplans": floorplans}), settled)
        if refused:
            return jsonify({"error": refused}), 409

    prepared = MarketsApi.prepared_plan(
        market, {"setupObject": convert_keys_to_camel_case(proposed.model_dump())},
        floorplans=floorplans, table_types=table_types)
    plan = prepared.plan
    refused = Layout.layout_refusal(floorplan, plan)
    if refused:
        raise BadRequestError(refused)
    try:
        write_market(market, {"$set": prepared.update},
                     revisions={MarketsApi.PLAN_REVISION_KEY: market.plan_revision})
    except MarketChanged:
        return jsonify({"error": STALE_LAYOUT}), 409
    MarketsApi.release_removed_floorplans(market, prepared.removed_floorplans, asked)
    if held is not None and held.image_gridfs_id \
            and held.image_gridfs_id != floorplan.image_gridfs_id:
        delete_image(held.image_gridfs_id)
    location = next(
        (place.name for place in plan.locations if place.id == floorplan.location_id), None)
    asked.record(
        kind=History.FLOORPLAN,
        subject={"floorplan_id": floorplan.id, "location": location},
        detail=lambda: Layout.describe_change(held, floorplan, plan) or None,
    )

    saved = convert_keys_to_camel_case(plan.model_dump())
    return jsonify({
        "floorplan": next(f for f in saved["floorplans"] if f["id"] == floorplan.id),
        "sections": saved["sections"],
    }), 200

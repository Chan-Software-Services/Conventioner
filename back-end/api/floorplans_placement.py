import logging
from typing import Annotated, Dict, List, Literal, Optional, Tuple

from flask import Blueprint, request, jsonify
from flask_login import login_required
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from api.floorplans_access import market_refusal
import api.market_actions as Actions
from client_errors import BadRequestError, field_named_copy, parse_failure_detail
from datatypes import AisleConfigContract, BetaTableType, ObstacleZone, WallSegment
from floorplan_limits import placement_refusal
from services.placement_service import auto_place_tables
from utils.request_body import string_field

logger = logging.getLogger(__name__)

floorplans_placement_bp = Blueprint("floorplans_placement", __name__)

NO_ROOM_SIZE = (
    "The floor plan's size is needed to place tables: calibrate it first, or draw its walls."
)

_Measure = Annotated[float, Field(strict=True)]
_Length = Annotated[float, Field(strict=True, gt=0)]
_Point = Tuple[_Measure, _Measure]


class RoomSize(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    width_mm: Annotated[float, Field(strict=True, gt=0)]
    height_mm: Annotated[float, Field(strict=True, gt=0)]


class Grouping(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")

    size: Annotated[int, Field(strict=True, ge=1, le=50)]
    spacer_mm: Annotated[float, Field(strict=True, ge=0, le=100_000)]


class PlaceTablesRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    walls: List[WallSegment]
    obstacles: List[ObstacleZone]
    table_types: List[BetaTableType]
    counts: Dict[str, Annotated[int, Field(strict=True, ge=0)]]
    scale_px_per_mm: _Measure
    room_mm: Optional[RoomSize] = None
    aisle_config: Optional[AisleConfigContract] = None
    area_mm: Optional[Tuple[_Measure, _Measure, _Length, _Length]] = None
    area_polygon_mm: Optional[List[_Point]] = None
    existing_mm: List[Tuple[_Point, _Point, _Point, _Point]] = []
    direction: Literal["across", "down"] = "across"
    grouping: Optional[Grouping] = None


def _parsed_request(data, market_id: str) -> PlaceTablesRequest:
    try:
        return PlaceTablesRequest.model_validate(data)
    except ValidationError as e:
        logger.warning(
            "Refused a placement request for market %s: %s", market_id, parse_failure_detail(e),
        )
        raise BadRequestError(field_named_copy("Invalid placement request", e)) from e


@floorplans_placement_bp.route("/place-tables", methods=["POST"])
@login_required
def place_tables():
    data = request.get_json(silent=True)
    if not data:
        return jsonify({"error": "Request body must be valid JSON"}), 400

    market_id = string_field(data, "market_id")
    refusal = market_refusal(market_id, Actions.CHANGE_SETUP, edits=True)
    if refusal:
        return refusal

    asked = _parsed_request(data, market_id)
    fills_an_area = asked.area_mm is not None or asked.area_polygon_mm is not None
    if asked.room_mm is None and (fills_an_area or not asked.walls):
        raise BadRequestError(NO_ROOM_SIZE)
    refused = placement_refusal(
        walls=asked.walls,
        obstacles=asked.obstacles,
        table_types=asked.table_types,
        counts=asked.counts,
        room_mm=asked.room_mm.model_dump() if asked.room_mm else None,
        aisle=asked.aisle_config,
        area_mm=asked.area_mm,
        area_polygon_mm=asked.area_polygon_mm,
        existing_mm=asked.existing_mm,
    )
    if refused:
        raise BadRequestError(refused)

    result = auto_place_tables(
        walls=[wall.model_dump() for wall in asked.walls],
        obstacles=[zone.model_dump() for zone in asked.obstacles],
        table_types=[table_type.model_dump() for table_type in asked.table_types],
        counts=asked.counts,
        scale_px_per_mm=asked.scale_px_per_mm,
        aisle_config=asked.aisle_config.model_dump() if asked.aisle_config else None,
        room_mm=asked.room_mm.model_dump() if asked.room_mm else None,
        area_mm=asked.area_mm,
        area_polygon_mm=asked.area_polygon_mm,
        existing_mm=asked.existing_mm,
        direction=asked.direction,
        grouping=asked.grouping.model_dump() if asked.grouping else None,
    )

    return jsonify({"placed_tables": result.placed, "timed_out": result.timed_out}), 200

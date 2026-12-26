import math
from typing import Any, Iterator, List, Mapping, Optional, Sequence

from shapely.geometry import Polygon

from datatypes import (
    AisleConfigObject, BetaTableType, FloorplanObject, ObstacleZone, TableTypeObject, WallSegment,
)

MAX_FLOORPLANS_PER_MARKET = 20
MAX_WALLS = 100
MAX_OBSTACLES = 100
MAX_POLYGON_POINTS = 100
MAX_TABLE_TYPES = 50
MAX_PLACED_TABLES = 1_000
MAX_SECTIONS = 200
MAX_TEXT_LENGTH = 200
MAX_MAGNITUDE = 10_000_000
MAX_UPLOAD_BYTES = 4_000_000
UPLOAD_FORM_ALLOWANCE_BYTES = 64_000
MAX_PDF_PAGES = 20
MAX_PDF_PAGE_SIDE_PX = 8_000

MAX_TABLES_TO_PLACE = 500
MIN_TABLE_SIDE_MM = 100
MAX_TABLE_SIDE_MM = 20_000
MAX_ROOM_SIDE_MM = 500_000
MAX_AISLE_MM = 10_000
MIN_AREA_CORNERS = 3
MAX_AREA_CORNERS = 50

TOO_MANY_FLOORPLANS = f"A market keeps at most {MAX_FLOORPLANS_PER_MARKET:,} floorplans."
TOO_MANY_TABLE_TYPES = f"A market keeps at most {MAX_TABLE_TYPES:,} table types."
TABLE_TYPE_SIDES_OUT_OF_RANGE = (
    f"A table type's width and depth must be between {MIN_TABLE_SIDE_MM:,} mm and "
    f"{MAX_TABLE_SIDE_MM:,} mm."
)
TABLE_TYPE_TEXT_TOO_LONG = f"A table type's name and id are at most {MAX_TEXT_LENGTH:,} characters."
UPLOAD_TOO_LARGE = f"This file is larger than {MAX_UPLOAD_BYTES // 1_000_000} MB."
TOO_MANY_PDF_PAGES = (
    f"This PDF has more than {MAX_PDF_PAGES} pages. Send the page with the plan on it."
)


def unreadable_pdf(filename: str) -> str:
    return f"{filename} could not be read as a PDF."


TEXT_TOO_LONG = f"A floorplan's names and ids are at most {MAX_TEXT_LENGTH:,} characters."
UNBOUNDED_MEASUREMENT = (
    f"A floorplan's measurements must be finite numbers no larger than {MAX_MAGNITUDE:,}."
)

TOO_MANY_TABLES_TO_PLACE = f"Auto-Place places up to {MAX_TABLES_TO_PLACE:,} tables at a time."
TABLE_SIDES_OUT_OF_RANGE = (
    f"A table type's width and height must be between {MIN_TABLE_SIDE_MM:,} mm and "
    f"{MAX_TABLE_SIDE_MM:,} mm."
)
ROOM_TOO_LARGE = f"The room must be at most {MAX_ROOM_SIDE_MM // 1000:,} m on each side."
AISLES_OUT_OF_RANGE = (
    f"The wall buffer and table spacing must be between 0 and {MAX_AISLE_MM:,} mm."
)
TOO_MUCH_GEOMETRY_TO_PLACE = (
    f"Auto-Place takes up to {MAX_WALLS:,} walls, {MAX_OBSTACLES:,} obstacle zones and "
    f"{MAX_POLYGON_POINTS:,} points in each."
)
AREA_SHAPE = (
    f"An area is drawn with {MIN_AREA_CORNERS} to {MAX_AREA_CORNERS} corners that do not cross."
)
ONE_AREA = "An area is a box or a drawn shape, not both."
AREA_TOO_LARGE = f"An area must be at most {MAX_ROOM_SIDE_MM // 1000:,} m on each side."


def _holds_at_most(bound: int, what: str) -> str:
    return f"A floorplan holds at most {bound:,} {what}."


TOO_MANY_TABLES_STANDING = _holds_at_most(MAX_PLACED_TABLES, "tables")


def _leaves(value: Any) -> Iterator[Any]:
    if isinstance(value, dict):
        for item in value.values():
            yield from _leaves(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from _leaves(item)
    else:
        yield value


def _is_unbounded(number: Any) -> bool:
    if isinstance(number, bool) or not isinstance(number, (int, float)):
        return False
    return not math.isfinite(number) or abs(number) > MAX_MAGNITUDE


def measurement_refusal(dumped: Any) -> Optional[str]:
    if any(_is_unbounded(leaf) for leaf in _leaves(dumped)):
        return UNBOUNDED_MEASUREMENT
    return None


def floorplan_refusal(floorplan: FloorplanObject) -> Optional[str]:
    counts = (
        (len(floorplan.tables), MAX_PLACED_TABLES, "tables"),
        (len(floorplan.zones), MAX_OBSTACLES, "no-table zones"),
        (len(floorplan.section_styles), MAX_SECTIONS, "section styles"),
        (len(floorplan.starting_counts), MAX_SECTIONS, "starting counts"),
    )
    for count, bound, what in counts:
        if count > bound:
            return _holds_at_most(bound, what)
    dumped = floorplan.model_dump()
    if any(isinstance(leaf, str) and len(leaf) > MAX_TEXT_LENGTH for leaf in _leaves(dumped)):
        return TEXT_TOO_LONG
    return measurement_refusal(dumped)


def changed_floorplans(
    proposed: List[FloorplanObject], stored: List[FloorplanObject],
) -> List[FloorplanObject]:
    return [floorplan for floorplan in proposed if floorplan not in stored]


def floorplans_refusal(
    proposed: List[FloorplanObject], stored: List[FloorplanObject],
) -> Optional[str]:
    if len(proposed) > max(MAX_FLOORPLANS_PER_MARKET, len(stored)):
        return TOO_MANY_FLOORPLANS
    for floorplan in changed_floorplans(proposed, stored):
        refused = floorplan_refusal(floorplan)
        if refused:
            return refused
    return None


def table_types_refusal(table_types: List[TableTypeObject]) -> Optional[str]:
    if len(table_types) > MAX_TABLE_TYPES:
        return TOO_MANY_TABLE_TYPES
    dumped = [table_type.model_dump() for table_type in table_types]
    refused = measurement_refusal(dumped)
    if refused:
        return refused
    if any(isinstance(leaf, str) and len(leaf) > MAX_TEXT_LENGTH for leaf in _leaves(dumped)):
        return TABLE_TYPE_TEXT_TOO_LONG
    if any(
        not MIN_TABLE_SIDE_MM <= side <= MAX_TABLE_SIDE_MM
        for table_type in table_types for side in (table_type.width_mm, table_type.depth_mm)
    ):
        return TABLE_TYPE_SIDES_OUT_OF_RANGE
    return None


def tables_to_place(table_types: List[BetaTableType], counts: Mapping[str, int]) -> int:
    return sum(counts.get(table_type.id, 1) for table_type in table_types)


def area_refusal(
    area_mm: Optional[Sequence[float]], area_polygon_mm: Optional[Sequence[Sequence[float]]],
) -> Optional[str]:
    if area_mm is not None and area_polygon_mm is not None:
        return ONE_AREA
    if area_mm is not None:
        return AREA_TOO_LARGE if max(area_mm[2], area_mm[3]) > MAX_ROOM_SIDE_MM else None
    if area_polygon_mm is None:
        return None
    if not MIN_AREA_CORNERS <= len(area_polygon_mm) <= MAX_AREA_CORNERS:
        return AREA_SHAPE
    shape = Polygon(area_polygon_mm)
    if not shape.is_valid or shape.area <= 0:
        return AREA_SHAPE
    min_x, min_y, max_x, max_y = shape.bounds
    return AREA_TOO_LARGE if max(max_x - min_x, max_y - min_y) > MAX_ROOM_SIDE_MM else None


def placement_refusal(
    *,
    walls: List[WallSegment],
    obstacles: List[ObstacleZone],
    table_types: List[BetaTableType],
    counts: Mapping[str, int],
    room_mm: Optional[Mapping[str, float]],
    aisle: Optional[AisleConfigObject],
    area_mm: Optional[Sequence[float]] = None,
    area_polygon_mm: Optional[Sequence[Sequence[float]]] = None,
    existing_mm: Sequence[Sequence[Sequence[float]]] = (),
) -> Optional[str]:
    geometry: List[Any] = [item.model_dump() for item in (*walls, *obstacles, *table_types)]
    if aisle is not None:
        geometry.append(aisle.model_dump())
    geometry += [area_mm, area_polygon_mm, existing_mm]
    refused = measurement_refusal(geometry)
    if refused:
        return refused
    refused = area_refusal(area_mm, area_polygon_mm)
    if refused:
        return refused
    if len(existing_mm) > MAX_PLACED_TABLES:
        return TOO_MANY_TABLES_STANDING
    if (
        len(walls) > MAX_WALLS
        or len(obstacles) > MAX_OBSTACLES
        or any(len(zone.polygon) > MAX_POLYGON_POINTS for zone in obstacles)
    ):
        return TOO_MUCH_GEOMETRY_TO_PLACE
    if tables_to_place(table_types, counts) > MAX_TABLES_TO_PLACE:
        return TOO_MANY_TABLES_TO_PLACE
    if any(
        not MIN_TABLE_SIDE_MM <= side <= MAX_TABLE_SIDE_MM
        for table_type in table_types for side in (table_type.width_mm, table_type.height_mm)
    ):
        return TABLE_SIDES_OUT_OF_RANGE
    if room_mm is not None and max(room_mm["width_mm"], room_mm["height_mm"]) > MAX_ROOM_SIDE_MM:
        return ROOM_TOO_LARGE
    if aisle is not None and any(
        not 0 <= value <= MAX_AISLE_MM for value in (aisle.wall_buffer_mm, aisle.table_spacing_mm)
    ):
        return AISLES_OUT_OF_RANGE
    return None

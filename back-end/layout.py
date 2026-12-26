from typing import Any, Dict, List, Optional, Tuple

from datatypes import FloorplanObject, FloorplanTable, SectionObject, SetupObject

UNKNOWN_LOCATION = "This layout's location is not one of the market's locations."
NUMBERING = "Each section's tables are numbered 1 to N."


def numbered_to_its_count(section: str, count: int) -> str:
    if count <= 0:
        return f"{section} has no tables in the plan."
    return f"{section}'s tables are numbered 1 to {count}, each number once."


def holds_a_table_past(section: str, number: int) -> str:
    return f"{section}'s layout holds table {number}. Remove it from the layout first."


TABLE_IDS = "Every table must have an id of its own."
UNKNOWN_TABLE_TYPE = "Every table must be of one of the market's table types."
OUTSIDE_THE_FLOORPLAN = "Every table must stand inside the floorplan."
NOT_CALIBRATED = "Set the floorplan's scale before placing tables on it."

IN_NO_SECTION = "in no section"

_MOVED_MM = 0.5
_TURNED_DEGREES = 0.01
_EDGE_MM = 0.5

Seat = Tuple[str, Optional[str], Optional[int], str]


def _location_ids(plan: SetupObject) -> set:
    return {location.id for location in plan.locations}


def _sections_of(plan: SetupObject, location_id: str) -> List[SectionObject]:
    return [
        section for section in plan.sections
        if section.location is not None and section.location.id == location_id
    ]


def laid_out(plan: SetupObject) -> List[FloorplanObject]:
    locations = _location_ids(plan)
    return [floorplan for floorplan in plan.floorplans or [] if floorplan.location_id in locations]


def derive_counts(plan: SetupObject) -> SetupObject:
    counts: Dict[str, int] = {}
    for floorplan in laid_out(plan):
        if floorplan.follows_plan:
            continue
        own = {section.id for section in _sections_of(plan, floorplan.location_id)}
        for section_id in own:
            counts.setdefault(section_id, 0)
        for table in floorplan.tables:
            if table.section_id in own:
                counts[table.section_id] += 1
    if not counts:
        return plan
    sections = [
        section.model_copy(update={"count": counts[section.id]}) if section.id in counts
        else section
        for section in plan.sections
    ]
    return plan.model_copy(update={"sections": sections})


def tables_in_no_section(floorplan: FloorplanObject, plan: SetupObject) -> List[FloorplanTable]:
    own = {section.id for section in _sections_of(plan, floorplan.location_id)}
    return [table for table in floorplan.tables if table.section_id not in own]


def in_its_sections(floorplan: FloorplanObject, plan: SetupObject) -> FloorplanObject:
    own = {section.id for section in _sections_of(plan, floorplan.location_id)}
    if all(table.section_id is None or table.section_id in own for table in floorplan.tables):
        return floorplan
    return floorplan.model_copy(update={"tables": [
        table if table.section_id is None or table.section_id in own
        else table.model_copy(update={"section_id": None, "number": None})
        for table in floorplan.tables
    ]})


def _extent_mm(floorplan: FloorplanObject) -> Optional[Tuple[float, float]]:
    if not floorplan.image_width or not floorplan.image_height or not floorplan.scale_px_per_unit:
        return None
    return (floorplan.image_width / floorplan.scale_px_per_unit,
            floorplan.image_height / floorplan.scale_px_per_unit)


def _numbered_1_to_n(tables: List[FloorplanTable]) -> bool:
    by_section: Dict[str, List[Optional[int]]] = {}
    for table in tables:
        if table.section_id is None:
            if table.number is not None:
                return False
            continue
        by_section.setdefault(table.section_id, []).append(table.number)
    return all(
        sorted(numbers, key=lambda n: (n is None, n)) == list(range(1, len(numbers) + 1))
        for numbers in by_section.values()
    )


def _numbering_off_the_plan(floorplan: FloorplanObject, plan: SetupObject) -> Optional[str]:
    if any(table.section_id is None and table.number is not None for table in floorplan.tables):
        return NUMBERING
    for section in _sections_of(plan, floorplan.location_id):
        numbers = [table.number for table in floorplan.tables if table.section_id == section.id]
        if len(set(numbers)) != len(numbers) or any(
                number is None or not 1 <= number <= section.count for number in numbers):
            return numbered_to_its_count(section.name, section.count)
    return None


def layout_refusal(floorplan: FloorplanObject, plan: SetupObject) -> Optional[str]:
    if floorplan.location_id not in _location_ids(plan):
        return UNKNOWN_LOCATION
    if len({table.id for table in floorplan.tables}) != len(floorplan.tables):
        return TABLE_IDS
    if floorplan.follows_plan:
        numbering = _numbering_off_the_plan(floorplan, plan)
        if numbering:
            return numbering
    elif not _numbered_1_to_n(floorplan.tables):
        return NUMBERING
    types = {table_type.id for table_type in plan.table_types}
    if any(table.table_type_id not in types for table in floorplan.tables):
        return UNKNOWN_TABLE_TYPE
    if not floorplan.tables:
        return None
    extent = _extent_mm(floorplan)
    if extent is None:
        return NOT_CALIBRATED
    width, depth = extent
    if any(not (-_EDGE_MM <= table.x_mm <= width + _EDGE_MM
                and -_EDGE_MM <= table.y_mm <= depth + _EDGE_MM)
           for table in floorplan.tables):
        return OUTSIDE_THE_FLOORPLAN
    return None


def count_refusal(plan: SetupObject) -> Optional[str]:
    for floorplan in laid_out(plan):
        if not floorplan.follows_plan:
            continue
        for section in _sections_of(plan, floorplan.location_id):
            highest = max((table.number for table in floorplan.tables
                           if table.section_id == section.id and table.number is not None),
                          default=0)
            if highest > section.count:
                return holds_a_table_past(section.name, highest)
    return None


def _seat_order(seat: Seat) -> Tuple[str, str, int, str]:
    table_id, section_id, number, table_type_id = seat
    return table_id, section_id or "", -1 if number is None else number, table_type_id


def layout_seats(floorplan: FloorplanObject) -> Tuple[Optional[str], Tuple[Seat, ...]]:
    return floorplan.location_id, tuple(sorted(
        ((table.id, table.section_id, table.number, table.table_type_id)
         for table in floorplan.tables),
        key=_seat_order,
    ))


def settled_part(plan: Optional[SetupObject]) -> Dict[str, Any]:
    if plan is None:
        return {"floorplans": {}, "table_types": {}}
    return {
        "floorplans": {floorplan.id: layout_seats(floorplan) for floorplan in plan.floorplans or []
                       if not floorplan.follows_plan},
        "table_types": {table_type.id: table_type.model_dump() for table_type in plan.table_types},
    }


def settled_layout_refusal(
    stored: Optional[SetupObject], proposed: SetupObject, settled: str,
) -> Optional[str]:
    if settled_part(stored) != settled_part(proposed):
        return settled
    if _retyped_on_a_following_layout(stored, proposed):
        return settled
    return None


def _retyped_on_a_following_layout(stored: Optional[SetupObject], proposed: SetupObject) -> bool:
    if stored is None:
        return False
    proposed_layouts = {floorplan.id: floorplan for floorplan in proposed.floorplans or []}
    for floorplan in stored.floorplans or []:
        after = proposed_layouts.get(floorplan.id)
        if not floorplan.follows_plan or after is None:
            continue
        types = {table.id: table.table_type_id for table in after.tables}
        if any(table.id in types and types[table.id] != table.table_type_id
               for table in floorplan.tables):
            return True
    return False


def _section_name(plan: SetupObject, section_id: Optional[str]) -> str:
    for section in plan.sections:
        if section.id == section_id:
            return section.name
    return IN_NO_SECTION


def _per_section(plan: SetupObject, tables: List[FloorplanTable]) -> Dict[str, int]:
    counted: Dict[str, int] = {}
    for table in tables:
        name = _section_name(plan, table.section_id)
        counted[name] = counted.get(name, 0) + 1
    return counted


def _metres_across(floorplan: Optional[FloorplanObject]) -> Optional[float]:
    extent = _extent_mm(floorplan) if floorplan is not None else None
    return round(extent[0] / 1000, 3) if extent else None


def _turned_by(before: float, after: float) -> float:
    turn = abs(before - after) % 360
    return min(turn, 360 - turn)


def describe_change(
    before: Optional[FloorplanObject], after: FloorplanObject, plan: SetupObject,
) -> Dict[str, Any]:
    change: Dict[str, Any] = {}
    if before is None:
        change["started"] = True
    was = {table.id: table for table in (before.tables if before else [])}
    now = {table.id: table for table in after.tables}
    known = {section.id for section in plan.sections}

    def section_of(table: FloorplanTable) -> Optional[str]:
        return table.section_id if table.section_id in known else None

    left = [table for table_id, table in was.items()
            if table_id not in now or section_of(now[table_id]) != section_of(table)]
    joined = [table for table_id, table in now.items()
              if table_id not in was or section_of(was[table_id]) != section_of(table)]
    if joined:
        change["added"] = _per_section(plan, joined)
    if left:
        change["removed"] = _per_section(plan, left)

    kept = [(was[table_id], table) for table_id, table in now.items() if table_id in was]
    moved = sum(1 for old, new in kept
                if max(abs(old.x_mm - new.x_mm), abs(old.y_mm - new.y_mm)) >= _MOVED_MM)
    turned = sum(1 for old, new in kept
                 if _turned_by(old.rotation, new.rotation) >= _TURNED_DEGREES)
    retyped = sum(1 for old, new in kept if old.table_type_id != new.table_type_id)
    if moved:
        change["moved"] = moved
    if turned:
        change["turned"] = turned
    if retyped:
        change["retyped"] = retyped
    renumbered = sorted({
        _section_name(plan, new.section_id) for old, new in kept
        if old.section_id == new.section_id and old.number != new.number
    })
    if renumbered:
        change["renumbered"] = renumbered

    zones_was = {zone.id: zone for zone in (before.zones if before else [])}
    zones_now = {zone.id: zone for zone in after.zones}
    zones = {
        "added": sum(1 for zone_id in zones_now if zone_id not in zones_was),
        "changed": sum(1 for zone_id, zone in zones_now.items()
                       if zone_id in zones_was and zones_was[zone_id] != zone),
        "removed": sum(1 for zone_id in zones_was if zone_id not in zones_now),
    }
    if any(zones.values()):
        change["zones"] = zones

    if before is not None and before.image_gridfs_id and \
            before.image_gridfs_id != after.image_gridfs_id:
        change["image"] = "replaced"
    across_before, across_after = _metres_across(before), _metres_across(after)
    if across_before != across_after:
        change["scale"] = {"before": across_before, "after": across_after}

    styles_was = {style.section_id: style for style in (before.section_styles if before else [])}
    styles_now = {style.section_id: style for style in after.section_styles}
    styled = sorted(set(styles_was) | set(styles_now))
    colours = [section_id for section_id in styled
               if getattr(styles_was.get(section_id), "color", None)
               != getattr(styles_now.get(section_id), "color", None)]
    labels = [section_id for section_id in styled
              if getattr(styles_was.get(section_id), "label_at", None)
              != getattr(styles_now.get(section_id), "label_at", None)]
    if colours:
        change["colours"] = sorted(_section_name(plan, section_id) for section_id in colours)
    if labels:
        change["labels"] = sorted(_section_name(plan, section_id) for section_id in labels)
    return change

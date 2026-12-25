from __future__ import annotations

import logging
import math
import time
from typing import Dict, List, NamedTuple, Optional, Sequence, Set, Tuple

import numpy as np
from shapely.geometry import LineString, Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform, unary_union
from shapely.validation import make_valid
from shapely.prepared import prep

from client_errors import BadRequestError
from floorplan_limits import MAX_ROOM_SIDE_MM, ROOM_TOO_LARGE
from datatypes import (
    WallSegment,
    ObstacleZone,
    BetaTableType,
    AisleConfigObject,
)

logger = logging.getLogger(__name__)


def _points_are_close(a: Tuple[float, float], b: Tuple[float, float], tol: float = 0.1) -> bool:
    return math.hypot(a[0] - b[0], a[1] - b[1]) <= tol


def _dedupe_vertices(
    vertices: List[Tuple[float, float]], tol: float = 0.1
) -> List[Tuple[float, float]]:
    out: List[Tuple[float, float]] = []
    for v in vertices:
        if not any(_points_are_close(v, existing, tol) for existing in out):
            out.append(v)
    return out


def _order_wall_vertices(
    walls: List[WallSegment], tol: float = 0.1
) -> Optional[List[Tuple[float, float]]]:
    if not walls:
        return None

    edges: List[Tuple[Tuple[float, float], Tuple[float, float]]] = []
    ends: List[Tuple[float, float]] = []
    for w in walls:
        edges.append((w.start, w.end))
        ends.append(w.start)
        ends.append(w.end)
    all_verts = _dedupe_vertices(ends, tol)

    adj: Dict[int, List[int]] = {}
    for i, vi in enumerate(all_verts):
        adj.setdefault(i, [])
        for j, vj in enumerate(all_verts):
            if i == j:
                continue
            for a, b in edges:
                if (_points_are_close(vi, a, tol) and _points_are_close(vj, b, tol)) or \
                   (_points_are_close(vi, b, tol) and _points_are_close(vj, a, tol)):
                    adj[i].append(j)

    if not adj:
        return None

    visited: List[int] = [0]
    while len(visited) < len(all_verts):
        last = visited[-1]
        candidates = [n for n in adj.get(last, []) if n not in visited]
        if not candidates:
            break
        candidates.sort(key=lambda n: math.hypot(
            all_verts[last][0] - all_verts[n][0],
            all_verts[last][1] - all_verts[n][1],
        ))
        visited.append(candidates[0])

    first = visited[0]
    last = visited[-1]
    if len(visited) >= 3:
        closes = any(
            _points_are_close(all_verts[last], a, tol) and _points_are_close(all_verts[first], b, tol)
            for a, b in edges
        ) or any(
            _points_are_close(all_verts[last], b, tol) and _points_are_close(all_verts[first], a, tol)
            for a, b in edges
        )
        if closes and not _is_one_part_of_a_divided_room(visited, adj, all_verts, tol):
            ordered = [all_verts[i] for i in visited]
            return ordered

    return None


def _is_one_part_of_a_divided_room(
    walked: List[int],
    neighbours: Dict[int, List[int]],
    corners: List[Tuple[float, float]],
    tol: float,
) -> bool:
    outline = Polygon([corners[i] for i in walked])
    if not outline.is_valid:
        return False
    within_reach = outline.buffer(tol)
    on_the_walk = set(walked)
    left_out = {
        frozenset((corner, neighbour))
        for corner, joined in neighbours.items() for neighbour in joined
    } - {frozenset(wall) for wall in zip(walked, walked[1:] + walked[:1])}
    met_from_outside: Set[int] = set()
    while left_out:
        group = [left_out.pop()]
        met: Set[int] = set()
        reaches_outside = False
        while group:
            wall = group.pop()
            drawn = LineString([corners[end] for end in wall])
            if drawn.difference(within_reach).length > tol:
                reaches_outside = True
            for end in wall:
                if end in on_the_walk:
                    met.add(end)
                    continue
                for neighbour in neighbours[end]:
                    joined_wall = frozenset((end, neighbour))
                    if joined_wall in left_out:
                        left_out.discard(joined_wall)
                        group.append(joined_wall)
        if reaches_outside:
            met_from_outside |= met
    return len(met_from_outside) >= 2


def _build_room_polygon(
    walls: List[WallSegment], room_mm: Optional[Dict[str, float]] = None,
) -> Polygon:
    if not walls:
        if room_mm is None:
            raise ValueError("A room needs its walls or the floor plan's size.")
        return box(0, 0, room_mm["width_mm"], room_mm["height_mm"])

    all_points: List[Tuple[float, float]] = []
    for w in walls:
        all_points.append(w.start)
        all_points.append(w.end)

    ordered = _order_wall_vertices(walls)
    if ordered and len(ordered) >= 3:
        try:
            poly = Polygon(ordered)
            if poly.is_valid and not poly.is_empty and poly.area > 0:
                return poly
        except Exception:
            pass

    from shapely.geometry import MultiPoint
    hull = MultiPoint(all_points).convex_hull
    if isinstance(hull, Polygon) and not hull.is_empty:
        return hull

    if room_mm is not None:
        return box(0, 0, room_mm["width_mm"], room_mm["height_mm"])
    raise BadRequestError("The walls drawn do not enclose a room.")


def _compute_placement_zone(
    room: Polygon,
    obstacles: List[ObstacleZone],
    wall_buffer_mm: float,
) -> Polygon:
    zone = room.buffer(-wall_buffer_mm)
    if zone.is_empty:
        logger.warning("Room polygon became empty after wall buffer of %.1f mm", wall_buffer_mm)
        return Polygon()

    if zone.geom_type == "MultiPolygon":
        zone = max(zone.geoms, key=lambda g: g.area)
    if zone.geom_type != "Polygon":
        return Polygon()

    for obs in obstacles:
        try:
            obs_poly = Polygon(obs.polygon)
            if not obs_poly.is_empty and obs_poly.is_valid:
                zone = zone.difference(obs_poly)
        except Exception as exc:
            logger.warning("Skipping invalid obstacle %s: %s", obs.id, type(exc).__name__)

    if zone.is_empty:
        return Polygon()

    if zone.geom_type == "MultiPolygon":
        zone = max(zone.geoms, key=lambda g: g.area)

    if zone.geom_type != "Polygon":
        return Polygon()

    return zone


SOLVER_TIME_LIMIT_S = 10.0


def _pyckingsolver_place(
    zone: Polygon,
    tables: List[BetaTableType],
    counts: Dict[str, int],
    spacing_mm: float,
    time_limit_s: float = SOLVER_TIME_LIMIT_S,
) -> List[Dict]:
    from pyckingsolver import nest, Objective, SolverParams

    items: List[Polygon] = []
    meta: List[Dict] = []

    for tt in tables:
        tt_id = tt.id
        count = counts.get(tt_id, 1)
        for _ in range(count):
            items.append(box(0, 0, tt.width_mm, tt.height_mm))
            meta.append({
                "table_type_id": tt_id,
                "width_mm": tt.width_mm,
                "height_mm": tt.height_mm,
            })

    if not items:
        return []

    logger.info(
        "Running pyckingsolver with %d items in zone area %.0f mm²",
        len(items), zone.area,
    )

    result = nest(
        items=items,
        bins=[zone],
        objective=Objective.KNAPSACK,
        spacing=spacing_mm,
        allowed_rotations=[(0, 0), (90, 90)],
        group_identical=False,
        params=SolverParams(time_limit=time_limit_s),
    )
    if result is None:
        raise RuntimeError("pyckingsolver found no packing")

    placed: List[Dict] = []
    for item in result.all_items():
        shapes = result.placed_shapes(item)
        item_meta = meta[item.item_type_id]
        for shape in shapes:
            if shape.is_empty:
                continue
            centroid = shape.centroid
            placed.append({
                "x_mm": round(centroid.x, 2),
                "y_mm": round(centroid.y, 2),
                "rotation": round(item.angle, 2),
                "width_mm": item_meta["width_mm"],
                "height_mm": item_meta["height_mm"],
                "table_type_id": item_meta["table_type_id"],
            })

    logger.info("pyckingsolver placed %d / %d items", len(placed), len(items))
    return placed


GRID_TIME_LIMIT_S = 10.0


def _grid_place(
    zone: Polygon,
    tables: List[BetaTableType],
    counts: Dict[str, int],
    spacing_mm: float,
    time_limit_s: float = GRID_TIME_LIMIT_S,
) -> Tuple[List[Dict], bool]:
    if zone.is_empty or zone.area <= 0:
        return [], False

    deadline = time.monotonic() + time_limit_s

    table_entries: List[BetaTableType] = []
    for tt in tables:
        count = counts.get(tt.id, 1)
        for _ in range(count):
            table_entries.append(tt)
    table_entries.sort(key=lambda t: -(t.width_mm * t.height_mm))

    if not table_entries:
        return [], False

    min_dim = min(
        min(t.width_mm, t.height_mm) for t in table_entries
    )
    grid_step = max(min_dim / 2, 50.0)

    minx, miny, maxx, maxy = zone.bounds
    inside = prep(zone)

    placed: List[Dict] = []
    placed_bounds = np.empty((0, 4))
    timed_out = False

    for tt in table_entries:
        if time.monotonic() >= deadline:
            timed_out = True
            break
        best_pos: Optional[Tuple[float, float]] = None
        best_rot: bool = False

        for rotated in (False, True):
            cw = tt.height_mm if rotated else tt.width_mm
            ch = tt.width_mm if rotated else tt.height_mm

            for x in np.arange(minx, maxx - cw + grid_step, grid_step):
                if time.monotonic() >= deadline:
                    timed_out = True
                    break
                gap_x = np.maximum(
                    np.maximum(placed_bounds[:, 0] - (x + cw), x - placed_bounds[:, 2]), 0.0,
                )
                near = gap_x <= spacing_mm
                near_bounds, near_gap_x = placed_bounds[near], gap_x[near]

                for y in np.arange(miny, maxy - ch + grid_step, grid_step):
                    if len(near_bounds):
                        gap_y = np.maximum(
                            np.maximum(near_bounds[:, 1] - (y + ch), y - near_bounds[:, 3]), 0.0,
                        )
                        if np.any(np.hypot(near_gap_x, gap_y) <= spacing_mm):
                            continue

                    if not inside.contains(box(x, y, x + cw, y + ch)):
                        continue

                    best_pos = (x, y)
                    best_rot = rotated
                    break
                if best_pos:
                    break
            if best_pos or timed_out:
                break
        if timed_out:
            break

        if best_pos is None:
            continue

        x, y = float(best_pos[0]), float(best_pos[1])
        cw = tt.height_mm if best_rot else tt.width_mm
        ch = tt.width_mm if best_rot else tt.height_mm

        placed_bounds = np.vstack([placed_bounds, [x, y, x + cw, y + ch]])
        placed.append({
            "x_mm": round(x + cw / 2, 2),
            "y_mm": round(y + ch / 2, 2),
            "rotation": 90.0 if best_rot else 0.0,
            "width_mm": tt.width_mm,
            "height_mm": tt.height_mm,
            "table_type_id": tt.id,
        })

    logger.info(
        "Grid fallback placed %d / %d tables%s", len(placed), len(table_entries),
        " before its time ran out" if timed_out else "",
    )
    return placed, timed_out


_FIT_SLACK_MM = 1e-6


def _parts(geometry: BaseGeometry) -> List[BaseGeometry]:
    return list(getattr(geometry, "geoms", [geometry]))


def _free_stretches(zone: BaseGeometry, top: float, depth: float) -> List[Tuple[float, float]]:
    minx, _miny, maxx, _maxy = zone.bounds
    blocked = sorted(
        (part.bounds[0], part.bounds[2])
        for part in _parts(box(minx, top, maxx, top + depth).difference(zone))
        if part.area > _FIT_SLACK_MM
    )
    stretches: List[Tuple[float, float]] = []
    at = minx
    for left, right in blocked:
        if left > at:
            stretches.append((at, left))
        at = max(at, right)
    if maxx > at:
        stretches.append((at, maxx))
    return stretches


def _swapped(geometry: BaseGeometry) -> BaseGeometry:
    return transform(lambda x, y: (y, x), geometry)


def _area_zone(
    area: BaseGeometry,
    room: Polygon,
    obstacles: List[ObstacleZone],
    existing: Sequence[Sequence[Tuple[float, float]]],
    spacing_mm: float,
) -> BaseGeometry:
    taken = [make_valid(Polygon(zone.polygon)) for zone in obstacles if len(zone.polygon) >= 3]
    taken += [
        make_valid(Polygon(corners)).buffer(spacing_mm, join_style="mitre") for corners in existing
    ]
    zone = area.intersection(room)
    usable = [shape for shape in taken if not shape.is_empty]
    return zone.difference(unary_union(usable)) if usable else zone


def _row_lefts(left: float, right: float, width: float, grouping: Optional[Dict]) -> List[float]:
    lefts: List[float] = []
    x = left
    while x + width <= right + _FIT_SLACK_MM:
        lefts.append(x)
        x += width
        if grouping and len(lefts) % grouping["size"] == 0:
            x += grouping["spacer_mm"]
    return lefts


def _rows_place(
    zone: BaseGeometry,
    tables: List[BetaTableType],
    counts: Dict[str, int],
    spacing_mm: float,
    direction: str,
    deadline: float,
    grouping: Optional[Dict] = None,
) -> Tuple[List[Dict], bool]:
    down = direction == "down"
    if down:
        zone = _swapped(zone)
    placed: List[Dict] = []

    for table_type in tables:
        wanted = counts.get(table_type.id, 1)
        if zone.is_empty or zone.area <= 0:
            break
        width, depth = table_type.width_mm, table_type.height_mm
        _minx, miny, _maxx, maxy = zone.bounds
        mine: List[Polygon] = []
        top = miny
        while len(mine) < wanted and top + depth <= maxy + _FIT_SLACK_MM:
            if time.monotonic() >= deadline:
                return placed, True
            for left, right in _free_stretches(zone, top, depth):
                for x in _row_lefts(left, right, width, grouping)[: wanted - len(mine)]:
                    mine.append(box(x, top, x + width, top + depth))
                    centre = (x + width / 2, top + depth / 2)
                    placed.append({
                        "x_mm": round(centre[1] if down else centre[0], 2),
                        "y_mm": round(centre[0] if down else centre[1], 2),
                        "rotation": 90.0 if down else 0.0,
                        "width_mm": table_type.width_mm,
                        "height_mm": table_type.height_mm,
                        "table_type_id": table_type.id,
                    })
                if len(mine) >= wanted:
                    break
            top += depth + spacing_mm
        if mine:
            zone = zone.difference(unary_union(mine).buffer(spacing_mm, join_style="mitre"))

    logger.info("Rows placed %d tables in the area", len(placed))
    return placed, False


class PlacementResult(NamedTuple):
    placed: List[Dict]
    timed_out: bool


def auto_place_tables(
    walls: List[Dict],
    obstacles: List[Dict],
    table_types: List[Dict],
    counts: Dict[str, int],
    scale_px_per_mm: float,
    aisle_config: Optional[Dict] = None,
    room_mm: Optional[Dict[str, float]] = None,
    area_mm: Optional[Sequence[float]] = None,
    area_polygon_mm: Optional[Sequence[Sequence[float]]] = None,
    existing_mm: Sequence[Sequence[Sequence[float]]] = (),
    direction: str = "across",
    grouping: Optional[Dict] = None,
) -> PlacementResult:
    wall_objects = [WallSegment(**w) for w in walls]
    obstacle_objects = [ObstacleZone(**o) for o in obstacles]
    table_objects = [BetaTableType(**t) for t in table_types]

    if aisle_config:
        aisle = AisleConfigObject(**aisle_config)
    else:
        aisle = AisleConfigObject()

    wall_buffer = aisle.wall_buffer_mm
    table_spacing = aisle.table_spacing_mm

    if area_mm is not None or area_polygon_mm is not None:
        if room_mm is None:
            raise ValueError("An area needs the floor plan's size.")
        deadline = time.monotonic() + GRID_TIME_LIMIT_S
        if area_mm is not None:
            x, y, width, depth = area_mm
            area: BaseGeometry = box(x, y, x + width, y + depth)
        else:
            area = Polygon(area_polygon_mm)
        zone = _area_zone(
            area, _build_room_polygon([], room_mm), obstacle_objects, existing_mm, table_spacing,
        )
        placed, timed_out = _rows_place(
            zone, table_objects, counts, table_spacing, direction, deadline, grouping,
        )
        return PlacementResult(placed=placed, timed_out=timed_out)

    room = _build_room_polygon(wall_objects, room_mm)
    minx, miny, maxx, maxy = room.bounds
    if max(maxx - minx, maxy - miny) > MAX_ROOM_SIDE_MM:
        raise BadRequestError(ROOM_TOO_LARGE)
    zone = _compute_placement_zone(room, obstacle_objects, wall_buffer)

    if zone.is_empty or zone.area <= 0:
        logger.warning("Placement zone is empty - returning 0 placed tables")
        return PlacementResult(placed=[], timed_out=False)

    try:
        return PlacementResult(
            placed=_pyckingsolver_place(zone, table_objects, counts, table_spacing),
            timed_out=False,
        )
    except Exception as exc:
        logger.warning("pyckingsolver failed (%s), falling back to grid placement", type(exc).__name__)

    try:
        placed, timed_out = _grid_place(
            zone, table_objects, counts, table_spacing, time_limit_s=GRID_TIME_LIMIT_S,
        )
    except Exception as exc:
        logger.error("Grid fallback also failed: %s", type(exc).__name__)
        return PlacementResult(placed=[], timed_out=False)
    return PlacementResult(placed=placed, timed_out=timed_out)

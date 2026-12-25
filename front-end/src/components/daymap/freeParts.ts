import { layoutSections, type MapSeat } from '@/components/layout/layoutDrawing';
import type { DayMapLocation } from './dayMap';

export function drawsAFreePart(
  location: Pick<DayMapLocation, 'layout' | 'sections'>,
  seats: readonly MapSeat[],
): boolean {
  const held = new Map<string, Set<MapSeat['half']>>();
  for (const seat of seats) {
    const halves = held.get(seat.tableId) ?? new Set();
    halves.add(seat.half);
    held.set(seat.tableId, halves);
  }
  return layoutSections(location.layout, location.sections).some(({ tables }) =>
    tables.some((table) => {
      const halves = held.get(table.id);
      return !halves?.has('whole') && !(halves?.has('left') && halves.has('right'));
    }),
  );
}

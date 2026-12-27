import type { DayMapLocation } from '@/components/daymap/dayMap';
import {
  layoutSections,
  paintValue,
  seatPaint,
  sectionPaint,
  type MapSeat,
  type Paint,
} from '@/components/layout/layoutDrawing';

export interface TablePaint {
  fill: string;
  edge: string;
}

export interface PublicMapLegendItem {
  kind: 'section' | 'free';
  label: string;
  fill: string;
  edge: string;
  dashed: boolean;
}

const cssPaint = (paint: Paint): TablePaint => ({
  fill: paintValue(paint.fill),
  edge: paintValue(paint.edge),
});

export function tablePaints(locations: readonly DayMapLocation[]): Map<string, TablePaint> {
  const paints = new Map<string, TablePaint>();
  for (const location of locations) {
    for (const { paint, tables } of layoutSections(location.layout, location.sections)) {
      for (const table of tables) if (!paints.has(table.id)) paints.set(table.id, cssPaint(paint));
    }
  }
  return paints;
}

export function sectionLabel(name: string): string {
  const short = name.trim();
  return short.length <= 3 ? `Section ${short}` : name;
}

export const FREE_TABLE = 'Free table';

export function hallLegend(
  location: DayMapLocation | undefined,
  seats: readonly MapSeat[],
): PublicMapLegendItem[] {
  if (!location) return [];
  const drawn = layoutSections(location.layout, location.sections).filter(
    ({ tables }) => tables.length,
  );
  const items: PublicMapLegendItem[] = drawn.map(({ section, paint }) => ({
    kind: 'section',
    label: sectionLabel(section.name),
    ...cssPaint(paint),
    dashed: false,
  }));
  const held = (tableId: string, half: MapSeat['half']) =>
    seats.some((seat) => seat.tableId === tableId && seat.half === half);
  const hasFree = drawn.some(({ tables }) =>
    tables.some(
      (table) => !held(table.id, 'whole') && (!held(table.id, 'left') || !held(table.id, 'right')),
    ),
  );
  if (hasFree) {
    const free = seatPaint('free', sectionPaint(1));
    items.push({
      kind: 'free',
      label: FREE_TABLE,
      ...cssPaint(free),
      dashed: Boolean(free.dashes),
    });
  }
  return items;
}

import { ref, type Ref } from 'vue';
import type { FloorplanTable, FloorplanZone } from '@/assets/types/datatypes';
import { plural } from '@/utils/utils';
import { metres, placeInMetres, tableCode, type LayoutSection } from './layoutDrawing';
import type { Alignment, PointMm } from './layoutGeometry';

function codeOf(table: FloorplanTable, sections: readonly LayoutSection[]): string | null {
  const section = sections.find(({ section: one }) => one.id === table.sectionId)?.section;
  return tableCode(table, section);
}

function named(tables: readonly FloorplanTable[], sections: readonly LayoutSection[]): string {
  if (tables.length !== 1) return plural(tables.length, 'table', 'tables');
  return codeOf(tables[0], sections) ?? 'Table in no section';
}

function object(tables: readonly FloorplanTable[], sections: readonly LayoutSection[]): string {
  if (tables.length !== 1) return plural(tables.length, 'table', 'tables');
  return codeOf(tables[0], sections) ?? 'a table in no section';
}

function where(
  tables: readonly FloorplanTable[],
  lead: FloorplanTable,
  sections: readonly LayoutSection[],
  word: 'to' | 'at',
): string {
  const place = `${word} ${placeInMetres(lead)}`;
  return tables.length === 1 ? ` ${place}` : `, ${named([lead], sections)} ${place}`;
}

const them = (tables: readonly FloorplanTable[]) => (tables.length === 1 ? 'it' : 'them');

const degrees = (turn: number) => `${Math.round(turn * 100) / 100}°`;

export function saidPickedUp(
  tables: readonly FloorplanTable[],
  sections: readonly LayoutSection[],
): string {
  const it = them(tables);
  return (
    `${named(tables, sections)} picked up: the arrow keys move ${it}, R turns ${it}, ` +
    `Enter drops ${it}, Escape puts ${it} back`
  );
}

export function saidMoved(
  tables: readonly FloorplanTable[],
  lead: FloorplanTable,
  sections: readonly LayoutSection[],
): string {
  return `${named(tables, sections)} moved${where(tables, lead, sections, 'to')}`;
}

export function saidTurned(
  tables: readonly FloorplanTable[],
  by: number,
  sections: readonly LayoutSection[],
): string {
  return tables.length === 1
    ? `${named(tables, sections)} turned to ${degrees(tables[0].rotation)}`
    : `${named(tables, sections)} turned by ${by > 180 ? `${degrees(360 - by)} anticlockwise` : degrees(by)}`;
}

export function saidDropped(
  tables: readonly FloorplanTable[],
  lead: FloorplanTable,
  sections: readonly LayoutSection[],
): string {
  return `${named(tables, sections)} dropped${where(tables, lead, sections, 'at')}`;
}

export function saidPutBack(
  tables: readonly FloorplanTable[],
  lead: FloorplanTable,
  sections: readonly LayoutSection[],
): string {
  return `${named(tables, sections)} put back${where(tables, lead, sections, 'at')}`;
}

export function saidAdded(
  tables: readonly FloorplanTable[],
  sections: readonly LayoutSection[],
): string {
  return `Added ${object(tables, sections)}`;
}

export function saidRemoved(
  tables: readonly FloorplanTable[],
  sections: readonly LayoutSection[],
): string {
  return `Removed ${object(tables, sections)}`;
}

export function saidArranged(
  tables: readonly FloorplanTable[],
  how: Alignment | 'across' | 'down',
): string {
  const count = plural(tables.length, 'table', 'tables');
  return how === 'across' || how === 'down'
    ? `Spaced ${count} evenly ${how}`
    : `Aligned ${count} ${how}`;
}

export function saidSectioned(
  tables: readonly FloorplanTable[],
  sectionName: string | null,
  sections: readonly LayoutSection[],
): string {
  return `Put ${object(tables, sections)} in ${sectionName ?? 'no section'}`;
}

export function saidRetyped(
  tables: readonly FloorplanTable[],
  typeName: string,
  sections: readonly LayoutSection[],
): string {
  return `Made ${object(tables, sections)} ${typeName}`;
}

export function saidRowAdded(
  tables: readonly FloorplanTable[],
  sections: readonly LayoutSection[],
): string {
  if (tables.length === 1) return `${saidAdded(tables, sections)}.`;
  const first = codeOf(tables[0], sections);
  const last = tables[tables.length - 1];
  if (!first || last.number === null) {
    return `Added ${plural(tables.length, 'table', 'tables')} in no section.`;
  }
  return `Added ${first} to ${last.number}.`;
}

export type RowHolds = number | string;

const held = (holds: RowHolds) => {
  if (typeof holds === 'string') return holds;
  return holds ? `${plural(holds, 'table', 'tables')}.` : 'No tables yet.';
};

export function saidPoint(number: number, at: PointMm, count: RowHolds): string {
  return `Point ${number} at ${placeInMetres(at)}. ${held(count)}`;
}

export function saidPointTaken(number: number, count: RowHolds): string {
  return `Point ${number} taken back. ${number === 1 ? 'No points left.' : held(count)}`;
}

export function saidCrosshair(at: PointMm): string {
  return `Crosshair at ${placeInMetres(at)}`;
}

export function saidSide(side: 'right' | 'left', count: RowHolds | null): string {
  const said = `Tables on the ${side} of the line.`;
  return count === null ? said : `${said} ${held(count)}`;
}

export function saidClosed(count: RowHolds): string {
  return `Closed. ${held(count)}`;
}

export function saidOpened(count: RowHolds): string {
  return `Opened again. ${held(count)}`;
}

export function saidCurveDrawn(points: number, tables: RowHolds, closed: boolean): string {
  const drawn =
    !closed && points === 2
      ? `Line drawn. ${held(tables)}`
      : `${closed ? 'Loop' : 'Curve'} drawn through ${points} points. ${held(tables)}`;
  return typeof tables === 'string' ? drawn : `${drawn} Enter places it.`;
}

export const SHAPE_NEEDS_THREE = 'A shape takes three points or more.';

export function saidCorner(number: number, at: PointMm): string {
  return `Corner ${number} at ${placeInMetres(at)}.`;
}

export function saidCornerTaken(number: number): string {
  return `Corner ${number} taken back.${number === 1 ? ' No corners left.' : ''}`;
}

export const ROW_DROPPED = 'Row dropped. No table was added.';
export const NO_TABLE_FITS = 'No table fits along that line.';

export const AT_THE_EDGE = 'At the edge of the floorplan';

export function useAnnouncements(): { said: Ref<string>; say: (words: string) => void } {
  const said = ref('');
  function say(words: string) {
    said.value = said.value === words ? `${words} ` : words;
  }
  return { said, say };
}

export function saidZoneAdded(
  zone: Pick<FloorplanZone, 'widthMm' | 'depthMm' | 'rotation'>,
): string {
  const turned = zone.rotation ? `, turned ${zone.rotation}°` : '';
  return (
    `Added a no-table zone ${metres(zone.widthMm)} by ${metres(zone.depthMm)}${turned}. ` +
    'Name it in the panel.'
  );
}

export function saidZoneRemoved(label: string): string {
  return label.trim() ? `Removed the no-table zone ${label.trim()}` : 'Removed a no-table zone';
}

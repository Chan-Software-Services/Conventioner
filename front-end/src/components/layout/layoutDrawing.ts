import type {
  FloorplanObject,
  FloorplanTable,
  SectionObject,
  TableTypeObject,
} from '@/assets/types/datatypes';
import { plural } from '@/utils/utils';
import { sectionColors } from './layoutGeometry';

export interface Paint {
  fill: string;
  edge: string;
}

export interface SectionPaint extends Paint {
  out: string;
}

export function sectionPaint(index: number): SectionPaint {
  return {
    fill: `--layout-section-${index}-fill`,
    edge: `--layout-section-${index}-edge`,
    out: `--layout-section-${index}-out`,
  };
}

export const NO_SECTION_PAINT: Paint = {
  fill: '--layout-no-section-fill',
  edge: '--layout-no-section-edge',
};

export function paintValue(colour: string): string {
  return colour.startsWith('--') ? `var(${colour})` : colour;
}

export type SeatHalf = 'whole' | 'left' | 'right';

export type SeatTone = 'filled' | 'checkedOut' | 'outlined';

export type DrawnTone = SeatTone | 'free';

export const SEAT_TONES: readonly DrawnTone[] = ['filled', 'checkedOut', 'outlined', 'free'];

export interface MapSeat {
  key: string;
  tableId: string;
  half: SeatHalf;
  tone: SeatTone;
  name: string;
}

export interface SeatPaint extends Paint {
  dashes?: string;
  ink: string;
}

export const FREE_DASHES = '4 3';

export function seatPaint(tone: DrawnTone, section: SectionPaint): SeatPaint {
  if (tone === 'filled') return { fill: section.fill, edge: section.edge, ink: '--mm-black' };
  if (tone === 'checkedOut') return { fill: section.out, edge: section.edge, ink: '--mm-black' };
  if (tone === 'outlined') return { fill: 'white', edge: section.edge, ink: '--mm-black' };
  return {
    fill: '--layout-floor',
    edge: '--layout-no-section-edge',
    dashes: FREE_DASHES,
    ink: '--mm-black',
  };
}

export interface LayoutSection {
  section: SectionObject & { id: string };
  color: number;
  paint: SectionPaint;
  tables: FloorplanTable[];
}

export function layoutSections(
  layout: Pick<FloorplanObject, 'locationId' | 'tables' | 'sectionStyles'>,
  sections: readonly SectionObject[],
): LayoutSection[] {
  const here = sections.filter(
    (section): section is SectionObject & { id: string } =>
      Boolean(section.id) &&
      Boolean(layout.locationId) &&
      section.location?.id === layout.locationId,
  );
  const colors = sectionColors(
    here.map((section) => section.id),
    layout.sectionStyles ?? [],
  );
  return here.map((section) => {
    const color = colors.get(section.id) ?? 1;
    return {
      section,
      color,
      paint: sectionPaint(color),
      tables: layout.tables
        .filter((table) => table.sectionId === section.id && table.number !== null)
        .sort((a, b) => (a.number ?? 0) - (b.number ?? 0)),
    };
  });
}

export function tableCode(
  table: Pick<FloorplanTable, 'number'>,
  section: Pick<SectionObject, 'name'> | null | undefined,
): string | null {
  return section && table.number !== null ? `${section.name} ${table.number}` : null;
}

export const metres = (mm: number) => `${(mm / 1000).toFixed(1)} m`;

export function placeInMetres(table: Pick<FloorplanTable, 'xMm' | 'yMm'>): string {
  return `${metres(table.xMm)}, ${metres(table.yMm)}`;
}

export function tableName(
  table: Pick<FloorplanTable, 'number'>,
  section: Pick<SectionObject, 'name'> | null | undefined,
  type: Pick<TableTypeObject, 'name'> | null | undefined,
): string {
  const what = tableCode(table, section) ?? 'Table in no section';
  return type ? `${what}, ${type.name}` : what;
}

export function mapName(locationName: string, tables: number): string {
  return `${locationName} layout, ${plural(tables, 'table', 'tables')}`;
}

const OUTFIT_AVERAGE_LETTER_EM = 0.56;

let measurer: CanvasRenderingContext2D | null | undefined;

export function textWidthPx(text: string, sizePx: number, weight = 600, family = 'Outfit'): number {
  if (measurer === undefined) {
    try {
      measurer = /jsdom/i.test(globalThis.navigator?.userAgent ?? '')
        ? null
        : document.createElement('canvas').getContext('2d');
    } catch {
      measurer = null;
    }
  }
  if (measurer) {
    measurer.font = `${weight} ${sizePx}px '${family}', sans-serif`;
    return measurer.measureText(text).width;
  }
  return text.length * sizePx * OUTFIT_AVERAGE_LETTER_EM;
}

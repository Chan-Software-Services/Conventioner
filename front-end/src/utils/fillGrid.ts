import { figure } from '@/utils/roomRows';
import { getShortDate } from '@/utils/utils';

export interface FillCell {
  date: string;
  used: number;
  tables: number;
}

export interface FillSection {
  section: string;
  tier: string | null;
  cells: FillCell[];
}

export interface FillCounts {
  dates: string[];
  sections: FillSection[];
}

export type FillStep = 'none' | 'third' | 'two-thirds' | 'nearly' | 'full';

const FILL_STEP_WORDS: Record<FillStep, string> = {
  none: 'empty',
  third: 'a third full or less',
  'two-thirds': 'two thirds full or less',
  nearly: 'more than two thirds full',
  full: 'full',
};

export interface FillGridColumn {
  key: string;
  label: string;
}

export interface FillGridCell {
  key: string;
  used: number;
  tables: number;
  figures: string;
  step: FillStep;
  words: string;
}

export interface FillGridRow {
  key: string;
  label: string;
  tier: string;
  cells: FillGridCell[];
}

export interface FillGridModel {
  columns: FillGridColumn[];
  rows: FillGridRow[];
  total: FillGridRow;
}

export function fillStep(used: number, tables: number): FillStep {
  if (used <= 0 || tables <= 0) return 'none';
  if (used >= tables) return 'full';
  if (used * 3 <= tables) return 'third';
  if (used * 3 <= tables * 2) return 'two-thirds';
  return 'nearly';
}

function gridCell(key: string, used: number, tables: number): FillGridCell {
  const step = fillStep(used, tables);
  return {
    key,
    used,
    tables,
    figures: `${figure(used)}/${figure(tables)}`,
    step,
    words: `${figure(used)} of ${figure(tables)} used, ${FILL_STEP_WORDS[step]}`,
  };
}

export function fillGrid(fill: FillCounts | null): FillGridModel | null {
  if (!fill || !fill.dates.length || !fill.sections.length) return null;
  const columns = fill.dates.map((date) => ({ key: date, label: getShortDate(date) }));
  const byDate = (section: FillSection) => new Map(section.cells.map((cell) => [cell.date, cell]));
  const rows = fill.sections.map((section) => {
    const cells = byDate(section);
    return {
      key: section.section,
      label: section.section,
      tier: section.tier ?? '',
      cells: fill.dates.map((date) =>
        gridCell(date, cells.get(date)?.used ?? 0, cells.get(date)?.tables ?? 0),
      ),
    };
  });
  const total = {
    key: 'total',
    label: 'All sections',
    tier: '',
    cells: fill.dates.map((date, index) =>
      gridCell(
        date,
        sum(rows.map((row) => row.cells[index]!.used)),
        sum(rows.map((row) => row.cells[index]!.tables)),
      ),
    ),
  };
  return { columns, rows, total };
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

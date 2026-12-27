import type { FloorplanObject, FloorplanTable } from '@/assets/types/datatypes';
import { STALE_LAYOUT } from '@/components/layout/layoutSave';

export type Refusal = 'stale' | 'settled' | 'numbering' | 'uncalibrated';

export type LayoutAnswer =
  | { status: 200; floorplan: FloorplanObject }
  | { status: 400 | 409; refusal: Refusal; error: string };

const REFUSALS: Record<Refusal, LayoutAnswer> = {
  stale: { status: 409, refusal: 'stale', error: STALE_LAYOUT },
  settled: {
    status: 409,
    refusal: 'settled',
    error: 'The setup settled when the market left draft.',
  },
  numbering: {
    status: 400,
    refusal: 'numbering',
    error: "Each section's tables are numbered 1 to N.",
  },
  uncalibrated: {
    status: 400,
    refusal: 'uncalibrated',
    error: "Set the floorplan's scale before placing tables on it.",
  },
};

function whatSettles(tables: readonly FloorplanTable[]): string {
  return JSON.stringify(
    tables
      .map((table) => [table.id, table.sectionId, table.number, table.tableTypeId])
      .sort(([one], [other]) => String(one).localeCompare(String(other))),
  );
}

function eachSectionRunsFromOne(tables: readonly FloorplanTable[]): boolean {
  const bySection = new Map<string, (number | null)[]>();
  for (const { sectionId, number } of tables) {
    if (sectionId === null) {
      if (number !== null) return false;
      continue;
    }
    bySection.set(sectionId, [...(bySection.get(sectionId) ?? []), number]);
  }
  return [...bySection.values()].every((numbers) =>
    numbers.every((_, index) => numbers.includes(index + 1)),
  );
}

export function judged(
  held: FloorplanObject,
  settled: boolean,
  sent: FloorplanObject,
  revision: number,
): LayoutAnswer {
  if (revision !== held.revision) return REFUSALS.stale;
  if (settled && whatSettles(held.tables) !== whatSettles(sent.tables)) return REFUSALS.settled;
  if (!eachSectionRunsFromOne(sent.tables)) return REFUSALS.numbering;
  if (sent.tables.length > 0 && !sent.scalePxPerUnit) return REFUSALS.uncalibrated;
  return {
    status: 200,
    floorplan: {
      ...structuredClone(sent),
      revision: held.revision + 1,
      locationId: held.locationId,
      startingCounts: structuredClone(held.startingCounts),
      followsPlan: held.followsPlan,
    },
  };
}

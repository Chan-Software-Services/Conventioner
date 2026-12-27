import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import type { FloorplanObject } from '@/assets/types/datatypes';
import { STALE_LAYOUT } from '@/components/layout/layoutSave';
import { judged, type Refusal } from './support/layoutServer';

type LayoutSaveCase = {
  name: string;
  held: FloorplanObject;
  settled: boolean;
  sent: FloorplanObject;
  revision: number;
  status: number;
  refusal: Refusal | null;
  stored: FloorplanObject | null;
};

const CASES: LayoutSaveCase[] = JSON.parse(
  readFileSync(
    resolvePath(process.cwd(), '../back-end/tests/fixtures/layout_save_answers.json'),
    'utf8',
  ),
);

describe('the stand-in server answers a layout save as the real route does', () => {
  it.each(CASES.map((c) => [c.name, c] as const))('%s', (_name, asked) => {
    const heldBefore = structuredClone(asked.held);

    const answer = judged(asked.held, asked.settled, asked.sent, asked.revision);

    expect(answer.status).toBe(asked.status);
    expect(answer.status === 200 ? null : answer.refusal).toBe(asked.refusal);
    expect(answer.status === 200 ? answer.floorplan : null).toEqual(asked.stored);
    expect(asked.held).toEqual(heldBefore);
  });

  it('refuses a stale save in the words the editor knows it by', () => {
    const stale = CASES.find((asked) => asked.refusal === 'stale')!;

    const answer = judged(stale.held, stale.settled, stale.sent, stale.revision);

    expect(answer).toMatchObject({ error: STALE_LAYOUT });
  });

  it('is asked for every refusal, and for a save that lands in Draft and past it', () => {
    const read = new Set(CASES.map((asked) => asked.refusal ?? `stored, settled ${asked.settled}`));

    expect([...read].sort()).toEqual([
      'numbering',
      'settled',
      'stale',
      'stored, settled false',
      'stored, settled true',
      'uncalibrated',
    ]);
  });

  it('numbers each section on its own, and no table outside one', () => {
    const { held } = CASES[0];
    const [first, second] = held.tables;
    const seated = (sectionId: string | null, number: number | null) =>
      judged(held, false, { ...held, tables: [first, { ...second, sectionId, number }] }, 3);

    expect(seated('silver', 1)).toMatchObject({ status: 200 });
    expect(seated('silver', 2)).toMatchObject({ refusal: 'numbering' });
    expect(seated(null, null)).toMatchObject({ status: 200 });
    expect(seated(null, 2)).toMatchObject({ refusal: 'numbering' });
  });
});

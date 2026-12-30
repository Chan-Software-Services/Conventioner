import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';

import CsvImportView from '@/views/CsvImportView.vue';
import { IntakeMode, MarketPhase, type Market } from '@/assets/types/datatypes';
import type { InspectAnswer } from '@/utils/importWizard';
import { AVAILABLE_DATES_KEY, TIER_PREFERENCE_KEY } from '@/utils/essentialFields';
import { answersRefusing } from './support/servedAnswers';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
const open = vi.hoisted(() => ({ market: null as unknown }));

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ params: { marketId: 'market-1' } }),
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});
vi.mock('@/utils/openMarket', () => ({
  useOpenMarket: () => ({ market: open.market, status: ref('ready'), refresh: vi.fn() }),
}));

const EMAIL = 'Email Address';
const TIERS = 'Which tiers will you accept?';
const DAYS = 'Days you can attend';
const DATES_COLUMN = 'Which days can you come?';
const TIER_GRID = `${TIERS} (3 columns)`;

const tierColumns = ['2099-08-01', '2099-08-08', '2099-08-15'].map((day) => `${TIERS} [${day}]`);

function serveTheImport(
  extraHeaders: string[],
  restoredMapping: Record<string, number[]>,
  extraGroups: InspectAnswer['groups'] = [],
) {
  const answer: InspectAnswer = {
    headers: [EMAIL, ...tierColumns, ...extraHeaders],
    rowCount: 1,
    targets: [
      { key: 'applicant_email', label: 'Email', required: true, kind: 'identity' },
      { key: AVAILABLE_DATES_KEY, label: 'Available dates', required: true, kind: 'essential' },
      { key: TIER_PREFERENCE_KEY, label: 'Tier preference', required: true, kind: 'essential' },
    ],
    groups: [{ stem: TIERS, columns: [1, 2, 3], options: ['a', 'b', 'c'] }, ...extraGroups],
    restoredMapping: { applicant_email: [0], [TIER_PREFERENCE_KEY]: [1, 2, 3], ...restoredMapping },
  };
  api.post.mockImplementation(async (url: string) =>
    url.endsWith('/import/inspect') ? { data: answer } : { data: { validRows: 1, newRows: 1 } },
  );
}

async function sourcesOnPreview(): Promise<Record<string, string>> {
  const wrapper = mount(CsvImportView, {
    global: { stubs: { MarketFrame: { template: '<div><slot /></div>' }, AmendFormDialog: true } },
  });
  const input = wrapper.get('[data-testid="import-file-input"]');
  const file = new File([EMAIL], 'responses.csv', { type: 'text/csv' });
  Object.defineProperty(input.element, 'files', { value: [file] });
  await input.trigger('change');
  await flushPromises();
  await wrapper.get('[data-testid="import-preview-button"]').trigger('click');
  await flushPromises();
  return Object.fromEntries(
    wrapper
      .findAll('.preview-mapping li')
      .filter((row) => row.isVisible())
      .map((row) => [
        row.get('strong').text(),
        row.get('[data-testid="import-preview-source"]').text(),
      ]),
  );
}

beforeEach(() => {
  setActivePinia(createPinia());
  api.get.mockReset();
  api.get.mockResolvedValue({ data: {} });
  api.post.mockReset();
  open.market = ref({
    id: 'market-1',
    name: 'Riverside',
    phase: MarketPhase.Draft,
    intakeMode: IntakeMode.Csv,
    actionRefusals: answersRefusing(),
  } as Market);
});

describe('where each answer comes from, on the preview', () => {
  it('names the tier grid for the dates that only it answers', async () => {
    serveTheImport([], {});

    expect(await sourcesOnPreview()).toEqual({
      Email: EMAIL,
      'Available dates': TIER_GRID,
      'Tier preference': TIER_GRID,
    });
  });

  it('names the column mapped to the dates, over the tier grid', async () => {
    serveTheImport([DATES_COLUMN], { [AVAILABLE_DATES_KEY]: [4] });

    expect(await sourcesOnPreview()).toMatchObject({
      'Available dates': DATES_COLUMN,
      'Tier preference': TIER_GRID,
    });
  });

  it('names the grid mapped to the dates, over the tier grid', async () => {
    serveTheImport([`${DAYS} [Sat]`, `${DAYS} [Sun]`], { [AVAILABLE_DATES_KEY]: [4, 5] }, [
      { stem: DAYS, columns: [4, 5], options: ['Sat', 'Sun'] },
    ]);

    expect(await sourcesOnPreview()).toMatchObject({
      'Available dates': `${DAYS} (2 columns)`,
      'Tier preference': TIER_GRID,
    });
  });

  it('numbers a mapped column whose heading is blank', async () => {
    serveTheImport([''], { [AVAILABLE_DATES_KEY]: [4] });

    expect(await sourcesOnPreview()).toEqual({
      Email: EMAIL,
      'Available dates': 'column 5',
      'Tier preference': TIER_GRID,
    });
  });

  it('passes over a dates column the import leaves out, inside an unmapped grid', async () => {
    serveTheImport([`${DAYS} [Sat]`, `${DAYS} [Sun]`], { [AVAILABLE_DATES_KEY]: [4] }, [
      { stem: DAYS, columns: [4, 5], options: ['Sat', 'Sun'] },
    ]);

    expect(await sourcesOnPreview()).toMatchObject({ 'Available dates': TIER_GRID });
  });
});

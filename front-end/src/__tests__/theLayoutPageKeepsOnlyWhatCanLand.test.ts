/**
 * The layout page and the saves that did not land (T257's first review): a phase move from the
 * page waits for the layout's save and stops when it did not land, as Market Setup's does for the
 * plan; and once the market leaves Draft or is archived elsewhere, a change the server refused is
 * dropped and the server's layout shown, as Market Setup forgets a plan it may no longer send.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, reactive } from 'vue';
import { enableAutoUnmount, shallowMount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

import LayoutView from '@/components/layout/LayoutView.vue';
import LayoutEditor from '@/components/layout/LayoutEditor.vue';
import { useLayoutEditor, type LayoutEditor as Editor } from '@/components/layout/useLayoutEditor';
import { STALE_LAYOUT, type SavedLayout } from '@/components/layout/layoutSave';
import type { FloorplanObject } from '@/assets/types/datatypes';
import { ROW_CHOICES_AT_FIRST, rowChoices } from '@/components/layout/layoutRow';
import { useMarketStore } from '@/stores/market';
import { MARKET_ID, marketRouter } from './support/marketScreen';
import { MarketAction } from '@/utils/marketActions';
import { VIEWER_ANSWERS, answersRefusing } from './support/servedAnswers';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
const routing = vi.hoisted(() => ({ router: null as unknown, route: null as unknown }));

vi.mock('vue-router', () => ({
  useRouter: () => routing.router,
  useRoute: () => routing.route,
  onBeforeRouteLeave: () => {},
  onBeforeRouteUpdate: () => {},
}));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const SETTLED = 'The setup settled when the market left draft.';
const UPPER = { id: 'loc-upper', name: 'Upper Hall' };

function table(id: string, number: number, xMm: number) {
  return {
    id,
    sectionId: 'sec-gold',
    number,
    tableTypeId: 'tt-six',
    xMm,
    yMm: 2000,
    rotation: 0,
  };
}

const STORED = {
  id: 'fp-upper',
  locationId: UPPER.id,
  revision: 3,
  imageGridfsId: 'img-1',
  imageWidth: 800,
  imageHeight: 600,
  scalePxPerUnit: 800 / 30_000,
  tables: [table('g-1', 1, 4000), table('g-2', 2, 6000)],
  zones: [],
  sectionStyles: [],
  startingCounts: [],
};

function served(overrides: Record<string, unknown> = {}) {
  return {
    id: MARKET_ID,
    name: 'Riverside',
    phase: 'draft',
    actionRefusals: answersRefusing(),
    setupObject: {
      priority: [],
      marketDates: [{ date: '2099-08-01' }],
      tiers: [],
      locations: [UPPER],
      sections: [{ id: 'sec-gold', name: 'Gold row', count: 2, location: UPPER }],
      assignmentOptions: {},
      tableTypes: [{ id: 'tt-six', name: 'Standard 6 ft', widthMm: 1830, depthMm: 760 }],
      floorplans: [STORED],
    },
    ...overrides,
  };
}

let market: Record<string, unknown> = served();

function aRefusal(status: number, error: string) {
  return Object.assign(new Error(error), {
    isAxiosError: true,
    response: { status, data: { error } },
  });
}

async function mountPage(): Promise<VueWrapper> {
  const wrapper = shallowMount(LayoutView, {
    global: {
      stubs: {
        RouterLink: { template: '<a><slot /></a>' },
        // Layout settings shows its body while open, as the dialog does.
        AppDialog: {
          name: 'AppDialog',
          props: ['open', 'testid'],
          template: '<div v-if="open" :data-testid="testid"><slot /></div>',
        },
        // The frame stands as itself would, its page in its slot, its props read by the test.
        MarketFrame: {
          name: 'MarketFrame',
          props: ['market', 'beforeTransition'],
          template: '<div><slot /></div>',
        },
      },
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  return wrapper;
}

function editorOf(wrapper: VueWrapper): Editor {
  return wrapper.findComponent(LayoutEditor).props('editor') as Editor;
}

/** Open Layout settings from the page's head, where the table types and the floorplan's image
 *  are set (T422, the QC walk's item 9). */
async function openSettings(wrapper: VueWrapper) {
  await wrapper.get('[data-testid="layout-settings-open"]').trigger('click');
  await vi.advanceTimersByTimeAsync(0);
}

async function moveATable(wrapper: VueWrapper) {
  editorOf(wrapper).moveTables(['g-1'], 1000, 0);
  await vi.advanceTimersByTimeAsync(700);
}

enableAutoUnmount(afterEach);

beforeEach(() => {
  vi.useFakeTimers();
  setActivePinia(createPinia());
  routing.router = marketRouter();
  routing.route = reactive({
    name: 'market-layout',
    params: { marketId: 'market-1', locationId: 'loc-upper' },
    query: {},
    matched: [],
  });
  market = served();
  api.get.mockReset();
  api.post.mockReset();
  api.get.mockImplementation((url: string) =>
    url === `/markets/${MARKET_ID}`
      ? Promise.resolve({ data: { market } })
      : Promise.resolve({ data: new Blob() }),
  );
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  vi.useRealTimers();
  Object.assign(rowChoices, ROW_CHOICES_AT_FIRST);
});

describe('a phase move from the layout page', () => {
  it("stops when the layout's save did not land, and says why", async () => {
    api.post.mockRejectedValue(aRefusal(500, 'Server error'));
    const wrapper = await mountPage();
    await moveATable(wrapper);

    const why = await wrapper.findComponent({ name: 'MarketFrame' }).props('beforeTransition')!();

    const said = editorOf(wrapper).saveMessage.value;
    expect(said).not.toBe('');
    expect(why).toBe(`The market did not move, because the layout did not save. ${said}`);
  });

  it("goes ahead once the layout's save landed", async () => {
    api.post.mockImplementation(async (_url: string, body: { floorplan: typeof STORED }) => ({
      data: { floorplan: { ...body.floorplan, revision: 4 }, sections: [] },
    }));
    const wrapper = await mountPage();
    editorOf(wrapper).moveTables(['g-1'], 1000, 0);

    const why = await wrapper.findComponent({ name: 'MarketFrame' }).props('beforeTransition')!();

    expect(why).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});

describe('a refused change once the market is settled elsewhere', () => {
  it("is dropped, and the server's layout drawn, in the editor that stays", async () => {
    api.post.mockRejectedValue(aRefusal(409, SETTLED));
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    await moveATable(wrapper);
    expect(editor.pending()).toBe(true);

    market = served({ phase: 'applications', setupLockReason: SETTLED });
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);

    expect(editorOf(wrapper).layout.value!.tables).toEqual(STORED.tables);
    expect(editor.pending()).toBe(false);
    expect(editor.saveState.value).not.toBe('failed');
  });

  it('and archived, is dropped and the layout read', async () => {
    api.post.mockRejectedValue(aRefusal(403, 'This market is archived.'));
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    await moveATable(wrapper);

    market = served({
      phase: 'archived',
      setupLockReason: SETTLED,
      actionRefusals: answersRefusing(MarketAction.ChangeSetup),
    });
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);

    const shown = wrapper.findComponent({ name: 'LayoutMap' });
    expect(shown.exists()).toBe(true);
    expect(shown.props('layout').tables).toEqual(STORED.tables);
    expect(editor.pending()).toBe(false);
  });
});

describe('a save refused once the person may no longer write', () => {
  // The layout keeps its copy on a refusal, and the page reads the server's layout again when the
  // right to write goes, so the refusal's sentence stands alone: the plan's "back as it was last
  // saved" is not this page's to say (T420's review).
  it("says the server's sentence alone", async () => {
    let may = true;
    let refuse: (err: unknown) => void = () => {};
    const editor = useLayoutEditor({
      save: () =>
        new Promise<SavedLayout>((_resolve, reject) => {
          refuse = reject;
        }),
      may: () => may,
    });
    editor.adopt({ ...STORED, tables: [...STORED.tables] });
    editor.moveTables(['g-1'], 1000, 0);
    await vi.advanceTimersByTimeAsync(700);

    may = false;
    refuse(aRefusal(403, 'This market is archived.'));
    await vi.advanceTimersByTimeAsync(0);

    expect(editor.saveMessage.value).toBe('This market is archived.');
    expect(editor.pending()).toBe(false);
  });
});

describe("a save still out when the page takes the server's layout", () => {
  interface HeldSave {
    body: { floorplan: FloorplanObject; revision: number };
    land: (revision: number) => void;
    fail: (err: unknown) => void;
  }

  function holdTheSaves(): HeldSave[] {
    const held: HeldSave[] = [];
    api.post.mockImplementation(
      (_url: string, body: HeldSave['body']) =>
        new Promise((resolve, reject) => {
          held.push({
            body: structuredClone(body),
            land: (revision) =>
              resolve({ data: { floorplan: { ...body.floorplan, revision }, sections: [] } }),
            fail: reject,
          });
        }),
    );
    return held;
  }

  const settledWith = (floorplan: Record<string, unknown> = STORED) =>
    served({
      phase: 'applications',
      setupLockReason: SETTLED,
      setupObject: { ...served().setupObject, floorplans: [floorplan] },
    });

  async function leaveDraftElsewhereWithASaveOut(wrapper: VueWrapper, held: HeldSave[]) {
    await moveATable(wrapper);
    expect(held).toHaveLength(1);
    market = settledWith();
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(editorOf(wrapper).layout.value!.tables).toEqual(STORED.tables);
  }

  it.each([
    ['refused', aRefusal(409, SETTLED)],
    ['failed on the way', Object.assign(new Error('Network Error'), { isAxiosError: true })],
  ])(
    'says nothing of that save once it is %s, and holds nothing unsaved',
    async (_answer, failure) => {
      const held = holdTheSaves();
      const wrapper = await mountPage();
      const editor = editorOf(wrapper);
      await leaveDraftElsewhereWithASaveOut(wrapper, held);

      held[0].fail(failure);
      await vi.advanceTimersByTimeAsync(0);

      expect(editor.saveState.value).toBe('idle');
      expect(editor.saveMessage.value).toBe('');
      expect(editor.pending()).toBe(false);
      expect(wrapper.find('[data-testid="layout-save-retry"]').exists()).toBe(false);
      expect(wrapper.get('[data-testid="layout-save-state"]').text()).toBe('Saved');
      expect(editor.layout.value!.tables).toEqual(STORED.tables);
    },
  );

  it('draws the layout as the server holds it once that save has landed', async () => {
    const held = holdTheSaves();
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    await leaveDraftElsewhereWithASaveOut(wrapper, held);

    const landed = { ...STORED, revision: 4, tables: held[0].body.floorplan.tables };
    market = settledWith(landed);
    held[0].land(4);
    await vi.advanceTimersByTimeAsync(0);

    expect(editor.layout.value!.tables.map((t) => `${t.id}:${t.xMm}`)).toEqual([
      'g-1:5000',
      'g-2:6000',
    ]);
    expect(editor.layout.value!.revision).toBe(4);
    expect(editor.pending()).toBe(false);
  });

  it('sends a move made since from the layout it took, at the revision that was read at', async () => {
    const held = holdTheSaves();
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    await leaveDraftElsewhereWithASaveOut(wrapper, held);

    editor.moveTables(['g-2'], 1000, 0);
    held[0].land(4);
    await vi.advanceTimersByTimeAsync(700);

    expect(held).toHaveLength(2);
    expect(held[1].body.revision).toBe(STORED.revision);
    expect(held[1].body.floorplan.tables.map((t) => `${t.id}:${t.xMm}`)).toEqual([
      'g-1:4000',
      'g-2:7000',
    ]);
  });

  it('is not said to be stale again after Reload, when the save out was of the stale copy', async () => {
    api.post.mockRejectedValueOnce(aRefusal(409, STALE_LAYOUT));
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    await moveATable(wrapper);
    expect(editor.saveState.value).toBe('stale');

    const held = holdTheSaves();
    const move = wrapper.findComponent({ name: 'MarketFrame' }).props('beforeTransition')!();
    await vi.advanceTimersByTimeAsync(0);
    expect(held).toHaveLength(1);
    const latest = {
      ...STORED,
      revision: 5,
      tables: [table('g-1', 1, 4000), table('g-2', 2, 9000)],
    };
    market = served({ setupObject: { ...served().setupObject, floorplans: [latest] } });
    await wrapper.get('[data-testid="layout-save-reload"]').trigger('click');
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.layout.value!.tables).toEqual(latest.tables);

    held[0].fail(aRefusal(409, STALE_LAYOUT));
    await vi.advanceTimersByTimeAsync(0);

    expect(await move).toBeNull();
    expect(editor.saveState.value).toBe('idle');
    expect(editor.pending()).toBe(false);
    expect(wrapper.find('[data-testid="layout-save-reload"]').exists()).toBe(false);
    expect(editor.layout.value!.tables).toEqual(latest.tables);
  });

  it("writes nothing of a stale copy's scale over the layout Reload took while its resend was out", async () => {
    api.post.mockRejectedValueOnce(aRefusal(409, STALE_LAYOUT));
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    await moveATable(wrapper);
    expect(editor.saveState.value).toBe('stale');

    const held = holdTheSaves();
    await openSettings(wrapper);
    await wrapper.get('[data-testid="layout-recalibrate"]').trigger('click');
    await vi.advanceTimersByTimeAsync(0);
    wrapper
      .findComponent({ name: 'LayoutCalibration' })
      .vm.$emit('set', { start: [0, 0], end: [800, 0], lengthMm: 40_000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(held).toHaveLength(1);
    const latest = {
      ...STORED,
      revision: 5,
      imageGridfsId: 'img-2',
      scalePxPerUnit: 800 / 20_000,
      tables: [table('g-1', 1, 4000), table('g-2', 2, 9000)],
    };
    market = served({ setupObject: { ...served().setupObject, floorplans: [latest] } });
    await wrapper.get('[data-testid="layout-save-reload"]').trigger('click');
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.layout.value).toEqual(latest);

    held[0].fail(aRefusal(409, STALE_LAYOUT));
    await vi.advanceTimersByTimeAsync(0);

    expect(held).toHaveLength(1);
    expect(editor.layout.value).toEqual(latest);
    expect(editor.saveState.value).toBe('idle');
    expect(wrapper.findComponent({ name: 'LayoutCalibration' }).props('refusal')).toBe(
      'Could not save the layout. Retry in a moment.',
    );
  });

  it("leaves another layout's revision alone, when the editor was given it meanwhile", async () => {
    const answers: ((answer: SavedLayout) => void)[] = [];
    const revisions: number[] = [];
    const editor = useLayoutEditor({
      save: (_layout, revision) => {
        revisions.push(revision);
        return new Promise<SavedLayout>((resolve) => answers.push(resolve));
      },
    });
    const upper = { ...STORED, tables: [...STORED.tables] };
    const lower = { ...STORED, id: 'fp-lower', locationId: 'loc-lower', revision: 7 };
    editor.adopt(upper);
    editor.moveTables(['g-1'], 1000, 0);
    await vi.advanceTimersByTimeAsync(700);

    editor.adopt(lower);
    answers[0]({ floorplan: { ...upper, revision: 4 } });
    await vi.advanceTimersByTimeAsync(0);
    editor.moveTables(['g-2'], 1000, 0);
    await vi.advanceTimersByTimeAsync(700);

    expect(revisions).toEqual([3, 7]);
    expect(editor.layout.value!.id).toBe('fp-lower');
  });

  function anEditorWithItsSavesHeld() {
    const outcomes: { land: () => void; fail: (err: unknown) => void }[] = [];
    const editor = useLayoutEditor({
      save: (layout, revision) =>
        new Promise<SavedLayout>((resolve, reject) =>
          outcomes.push({
            land: () => resolve({ floorplan: { ...layout, revision: revision + 1 } }),
            fail: reject,
          }),
        ),
    });
    return { editor, outcomes };
  }

  it('counts as unsaved the table a cancelled drag puts back after the first scale failed', async () => {
    const { editor, outcomes } = anEditorWithItsSavesHeld();
    const read = { ...STORED, scalePxPerUnit: null, tables: [] };
    editor.adopt(read);
    const written = editor.write({ ...read, scalePxPerUnit: 0.5 }, { rollBack: true });
    await vi.advanceTimersByTimeAsync(0);
    const [added] = editor.addTables([
      { sectionId: 'gold', tableTypeId: 'type-1', xMm: 4000, yMm: 4000 },
    ]);
    editor.begin();
    editor.moveTables([added], 500, 0);

    outcomes[0].fail(Object.assign(new Error('Network Error'), { isAxiosError: true }));
    expect(await written).toBe(false);
    editor.cancel();

    expect(editor.layout.value!.tables.map((held) => held.id)).toEqual([added]);
    expect(editor.pending()).toBe(true);
  });

  it('counts nothing as unsaved when the cancelled drag puts back only what the page read', async () => {
    const { editor, outcomes } = anEditorWithItsSavesHeld();
    const read = { ...STORED, tables: [...STORED.tables] };
    editor.adopt(read);
    const written = editor.write({ ...read, scalePxPerUnit: 0.5 }, { rollBack: true });
    await vi.advanceTimersByTimeAsync(0);
    editor.begin();
    editor.moveTables(['g-1'], 500, 0);

    outcomes[0].fail(Object.assign(new Error('Network Error'), { isAxiosError: true }));
    expect(await written).toBe(false);
    editor.cancel();

    expect(editor.layout.value).toEqual(read);
    expect(editor.pending()).toBe(false);
  });

  describe("a write of the layout's own fields, its copy dropped while it is out", () => {
    function writeThenDrop() {
      const onRefused = vi.fn();
      const { editor, outcomes } = anEditorWithItsSavesHeld();
      const read = { ...STORED, tables: [...STORED.tables] };
      const served = { ...STORED, tables: [table('g-1', 1, 4000)] };
      editor.adopt(read);
      const written = editor.write({ ...read, scalePxPerUnit: 0.5 }, { rollBack: true, onRefused });
      return { editor, outcomes, onRefused, served, written };
    }

    it.each([
      ['refused', aRefusal(409, SETTLED), SETTLED],
      ['refused as stale', aRefusal(409, STALE_LAYOUT), STALE_LAYOUT],
      [
        'failed on the way',
        Object.assign(new Error('Network Error'), { isAxiosError: true }),
        'You seem to be offline. Check the connection and try again.',
      ],
    ])(
      'says that it did not land once it is %s, and leaves the layout taken alone',
      async (_answer, failure, sentence) => {
        const { editor, outcomes, onRefused, served, written } = writeThenDrop();
        await vi.advanceTimersByTimeAsync(0);
        editor.reload(served);

        outcomes[0].fail(failure);

        expect(await written).toBe(false);
        expect(onRefused.mock.calls).toEqual([[sentence]]);
        expect(editor.layout.value).toEqual(served);
        expect(editor.saveState.value).toBe('idle');
        expect(editor.pending()).toBe(false);
      },
    );

    it('says that it did not land when a change made since lands after it failed', async () => {
      const { editor, outcomes, onRefused, served, written } = writeThenDrop();
      await vi.advanceTimersByTimeAsync(0);
      editor.reload(served);
      editor.moveTables(['g-1'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);

      outcomes[0].fail(Object.assign(new Error('Network Error'), { isAxiosError: true }));
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(2);
      outcomes[1].land();

      expect(await written).toBe(false);
      expect(onRefused.mock.calls).toEqual([
        ['You seem to be offline. Check the connection and try again.'],
      ]);
      expect(editor.pending()).toBe(false);
    });

    it('answers that it did not land when it was never sent, a change made since landing', async () => {
      const offline = () => Object.assign(new Error('Network Error'), { isAxiosError: true });
      const onRefused = vi.fn();
      const { editor, outcomes } = anEditorWithItsSavesHeld();
      const read = { ...STORED, tables: [...STORED.tables] };
      const served = { ...STORED, revision: 9, tables: [...STORED.tables] };
      editor.adopt(read);
      editor.moveTables(['g-2'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);
      editor.moveTables(['g-1'], 1000, 0);
      const written = editor.write(
        { ...editor.layout.value!, imageGridfsId: 'img-2' },
        { rollBack: true, onRefused },
      );
      outcomes[0].fail(offline());
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(2);

      editor.reload(served);
      editor.moveTables(['g-1'], 500, 0);
      outcomes[1].land();
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(3);
      outcomes[2].land();

      expect(await written).toBe(false);
      expect(onRefused.mock.calls).toEqual([['Could not save the layout. Retry in a moment.']]);
      expect(editor.layout.value!.imageGridfsId).toBe('img-1');
    });

    it('answers that it landed once it has, and leaves the layout taken alone', async () => {
      const { editor, outcomes, onRefused, served, written } = writeThenDrop();
      await vi.advanceTimersByTimeAsync(0);
      editor.reload(served);

      outcomes[0].land();

      expect(await written).toBe(true);
      expect(onRefused).not.toHaveBeenCalled();
      expect(editor.layout.value).toEqual(served);
      expect(editor.pending()).toBe(false);
    });
  });

  describe("a write of the layout's own fields rolled back, a later change's save out", () => {
    it('takes the layout as the server holds it once that save has landed', async () => {
      const { editor, outcomes } = anEditorWithItsSavesHeld();
      const read = { ...STORED, scalePxPerUnit: null, tables: [...STORED.tables] };
      editor.adopt(read);
      const written = editor.write(
        { ...read, scalePxPerUnit: STORED.scalePxPerUnit },
        { rollBack: true },
      );
      await vi.advanceTimersByTimeAsync(0);
      editor.moveTables(['g-1'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);

      outcomes[0].fail(Object.assign(new Error('Network Error'), { isAxiosError: true }));
      expect(await written).toBe(false);
      expect(outcomes).toHaveLength(2);
      outcomes[1].land();
      await vi.advanceTimersByTimeAsync(0);

      const held = {
        ...read,
        revision: 4,
        scalePxPerUnit: STORED.scalePxPerUnit,
        tables: [table('g-1', 1, 5000), table('g-2', 2, 6000)],
      };
      editor.adopt(held);
      expect(editor.layout.value).toEqual(held);
    });

    it('takes it too when an earlier change was still unsaved as the write was made', async () => {
      const offline = () => Object.assign(new Error('Network Error'), { isAxiosError: true });
      const { editor, outcomes } = anEditorWithItsSavesHeld();
      const read = { ...STORED, scalePxPerUnit: null, tables: [...STORED.tables] };
      editor.adopt(read);
      editor.moveTables(['g-2'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);
      outcomes[0].fail(offline());
      await vi.advanceTimersByTimeAsync(0);
      const written = editor.write(
        { ...editor.layout.value!, scalePxPerUnit: STORED.scalePxPerUnit },
        { rollBack: true },
      );
      await vi.advanceTimersByTimeAsync(0);
      outcomes[1].fail(offline());
      await vi.advanceTimersByTimeAsync(0);
      editor.moveTables(['g-1'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);

      outcomes[2].fail(offline());
      expect(await written).toBe(false);
      expect(outcomes).toHaveLength(4);
      outcomes[3].land();
      await vi.advanceTimersByTimeAsync(0);

      const held = {
        ...read,
        revision: 4,
        scalePxPerUnit: STORED.scalePxPerUnit,
        tables: [table('g-1', 1, 5000), table('g-2', 2, 7000)],
      };
      editor.adopt(held);
      expect(editor.layout.value).toEqual(held);
    });
  });

  describe("a write of the layout's own fields that landed, a later change's save failing", () => {
    it('answers that it landed, and keeps the later change unsaved on the layout written', async () => {
      const onRefused = vi.fn();
      const { editor, outcomes } = anEditorWithItsSavesHeld();
      const read = { ...STORED, scalePxPerUnit: null, tables: [...STORED.tables] };
      editor.adopt(read);
      const written = editor.write(
        { ...read, scalePxPerUnit: STORED.scalePxPerUnit },
        { rollBack: true, onRefused },
      );
      await vi.advanceTimersByTimeAsync(0);
      editor.moveTables(['g-1'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);

      outcomes[0].land();
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(2);
      outcomes[1].fail(Object.assign(new Error('Network Error'), { isAxiosError: true }));

      expect(await written).toBe(true);
      expect(onRefused).not.toHaveBeenCalled();
      expect(editor.layout.value).toMatchObject({
        scalePxPerUnit: STORED.scalePxPerUnit,
        tables: [table('g-1', 1, 5000), table('g-2', 2, 6000)],
      });
      expect(editor.pending()).toBe(true);
      expect(editor.saveState.value).toBe('failed');
    });
  });

  describe("a write of the layout's own fields that waited behind a failed save sent again", () => {
    const offline = () => Object.assign(new Error('Network Error'), { isAxiosError: true });

    async function writeBehindAResend() {
      const onRefused = vi.fn();
      const { editor, outcomes } = anEditorWithItsSavesHeld();
      const read = { ...STORED, scalePxPerUnit: null, tables: [...STORED.tables] };
      editor.adopt(read);
      editor.moveTables(['g-2'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);
      editor.moveTables(['g-1'], 1000, 0);
      const written = editor.write(
        { ...editor.layout.value!, scalePxPerUnit: STORED.scalePxPerUnit },
        { rollBack: true, onRefused },
      );
      outcomes[0].fail(offline());
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(2);
      outcomes[1].land();
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(3);
      return { editor, outcomes, onRefused, written };
    }

    it("answers that it landed, and keeps its fields, when a later change's save fails", async () => {
      const { editor, outcomes, onRefused, written } = await writeBehindAResend();
      editor.moveTables(['g-1'], 500, 0);
      await vi.advanceTimersByTimeAsync(700);

      outcomes[2].land();
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(4);
      outcomes[3].fail(offline());

      expect(await written).toBe(true);
      expect(onRefused).not.toHaveBeenCalled();
      expect(editor.layout.value).toMatchObject({
        scalePxPerUnit: STORED.scalePxPerUnit,
        tables: [table('g-1', 1, 5500), table('g-2', 2, 7000)],
      });
      expect(editor.pending()).toBe(true);
    });

    it('answers that it landed when its copy was dropped before its answer', async () => {
      const { editor, outcomes, onRefused, written } = await writeBehindAResend();
      const served = { ...STORED, revision: 9, tables: [table('g-1', 1, 4000)] };
      editor.reload(served);

      outcomes[2].land();

      expect(await written).toBe(true);
      expect(onRefused).not.toHaveBeenCalled();
      expect(editor.layout.value).toEqual(served);
    });
  });

  describe("two writes of the layout's own fields at once", () => {
    const offline = () => Object.assign(new Error('Network Error'), { isAxiosError: true });

    function writeTwice() {
      const refusedOfTheFirst = vi.fn();
      const refusedOfTheSecond = vi.fn();
      const { editor, outcomes } = anEditorWithItsSavesHeld();
      const read = { ...STORED, tables: [...STORED.tables] };
      const served = { ...STORED, revision: 9, tables: [...STORED.tables] };
      editor.adopt(read);
      const first = editor.write(
        { ...read, scalePxPerUnit: 0.5 },
        { rollBack: true, onRefused: refusedOfTheFirst },
      );
      const second = editor.write(
        { ...read, imageGridfsId: 'img-2' },
        { rollBack: true, onRefused: refusedOfTheSecond },
      );
      return { editor, outcomes, served, first, second, refusedOfTheFirst, refusedOfTheSecond };
    }

    it('answers that neither landed when their copy was dropped and a change made since landed', async () => {
      const { editor, outcomes, served, first, second, refusedOfTheFirst, refusedOfTheSecond } =
        writeTwice();
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(1);
      editor.reload(served);
      editor.moveTables(['g-1'], 1000, 0);
      await vi.advanceTimersByTimeAsync(700);

      outcomes[0].fail(offline());
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(2);
      outcomes[1].land();

      expect(await first).toBe(false);
      expect(await second).toBe(false);
      expect(refusedOfTheFirst.mock.calls).toEqual([
        ['You seem to be offline. Check the connection and try again.'],
      ]);
      expect(refusedOfTheSecond.mock.calls).toEqual([
        ['Could not save the layout. Retry in a moment.'],
      ]);
      expect(editor.layout.value).toMatchObject({
        scalePxPerUnit: STORED.scalePxPerUnit,
        imageGridfsId: 'img-1',
        tables: [table('g-1', 1, 5000), table('g-2', 2, 6000)],
      });
    });

    it('answers that each landed when their copy was dropped before the second answer', async () => {
      const { editor, outcomes, served, first, second, refusedOfTheFirst, refusedOfTheSecond } =
        writeTwice();
      await vi.advanceTimersByTimeAsync(0);
      outcomes[0].land();
      await vi.advanceTimersByTimeAsync(0);
      expect(outcomes).toHaveLength(2);
      editor.reload(served);

      outcomes[1].land();

      expect(await first).toBe(true);
      expect(await second).toBe(true);
      expect(refusedOfTheFirst).not.toHaveBeenCalled();
      expect(refusedOfTheSecond).not.toHaveBeenCalled();
      expect(editor.layout.value).toEqual(served);
    });
  });
});

describe('a save refused with a later move waiting', () => {
  // The layout keeps its copy on a refusal; the move made while the refused save was out stays in
  // it, but its pause no longer sends it, since the server would refuse it again (T420's gate
  // review). The refused line with Retry stands, and leaving the page sends the copy.
  it('sends nothing by the pause, says the refusal with Retry, and sends the copy on leaving', async () => {
    const sent: FloorplanObject[] = [];
    const refusals: ((err: unknown) => void)[] = [];
    let editor!: Editor;
    const Host = defineComponent({
      setup() {
        editor = useLayoutEditor({
          save: (layout) => {
            sent.push(structuredClone(layout));
            return new Promise<SavedLayout>((_resolve, reject) => refusals.push(reject));
          },
        });
        editor.adopt({ ...STORED, tables: [...STORED.tables] });
        return () => h('div');
      },
    });
    const wrapper = shallowMount(Host);

    editor.moveTables(['g-1'], 1000, 0);
    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toHaveLength(1);
    editor.moveTables(['g-2'], 1000, 0);
    await vi.advanceTimersByTimeAsync(200);
    refusals.shift()!(aRefusal(400, "Each section's tables are numbered 1 to N."));
    await vi.advanceTimersByTimeAsync(2000);

    expect(sent).toHaveLength(1);
    // 'failed' is the state that shows the line with Retry (`layout-save-retry`).
    expect(editor.saveState.value).toBe('failed');
    expect(editor.saveMessage.value).toBe("Each section's tables are numbered 1 to N.");
    expect(editor.pending()).toBe(true);

    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(2);
    expect(sent[1].tables.map((t) => `${t.id}:${t.xMm}`)).toEqual(['g-1:5000', 'g-2:7000']);
  });
});

describe('a layout past Draft', () => {
  // The editor's own shortcuts list is told by the editor (`theLayoutPagesFrame.test.ts`); the
  // table types stand in Layout settings.
  const PANELS = [
    'LayoutEditor',
    'LayoutPanelSelection',
    'LayoutPanelSections',
    'LayoutPanelTypes',
  ];

  it('is edited under the settled sentence, every card told its seats are settled', async () => {
    market = served({ phase: 'applications', setupLockReason: SETTLED });
    const wrapper = await mountPage();
    await openSettings(wrapper);

    expect(wrapper.get('[data-testid="layout-setup-settled"]').text()).toBe(SETTLED);
    for (const name of PANELS) {
      expect(wrapper.findComponent({ name }).props('settled'), name).toBe(true);
    }
    // The image and its scale still change, from Layout settings, not the panel.
    const settings = wrapper.get('[data-testid="layout-settings"]');
    expect(settings.find('[data-testid="layout-replace-image"]').exists()).toBe(true);
    expect(settings.find('[data-testid="layout-recalibrate"]').exists()).toBe(true);
    const panel = wrapper.get('.layout-panel');
    expect(panel.find('[data-testid="layout-replace-image"]').exists()).toBe(false);
    expect(panel.find('[data-testid="layout-recalibrate"]').exists()).toBe(false);
    expect(panel.findComponent({ name: 'LayoutPanelTypes' }).exists()).toBe(false);
  });

  it('is told so in Draft', async () => {
    const wrapper = await mountPage();
    await openSettings(wrapper);

    expect(wrapper.find('[data-testid="layout-setup-settled"]').exists()).toBe(false);
    for (const name of PANELS) {
      expect(wrapper.findComponent({ name }).props('settled'), name).toBe(false);
    }
  });

  it('forgets the steps undo held once the market leaves Draft with it open', async () => {
    api.post.mockImplementation(async (_url: string, body: { floorplan: typeof STORED }) => ({
      data: { floorplan: { ...body.floorplan, revision: 4 }, sections: [] },
    }));
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    editor.removeTables(['g-2']);
    await vi.advanceTimersByTimeAsync(700);
    expect(editor.canUndo.value).toBe(true);

    market = served({
      phase: 'applications',
      setupLockReason: SETTLED,
      setupObject: {
        ...served().setupObject,
        floorplans: [{ ...STORED, revision: 4, tables: [STORED.tables[0]] }],
      },
    });
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);

    expect(editor.canUndo.value).toBe(false);
    expect(editor.layout.value!.tables.map((t) => t.id)).toEqual(['g-1']);
  });
});

describe('a layout read only', () => {
  it.each([
    ['an archived market', 'archived', answersRefusing(MarketAction.ChangeSetup)],
    ['a Viewer in Draft', 'draft', VIEWER_ANSWERS],
    ['a Viewer past Draft', 'market_days', VIEWER_ANSWERS],
  ])('for %s, is drawn with no editor and no card that edits', async (_who, phase, answers) => {
    market = served({
      phase,
      actionRefusals: answers,
      ...(phase === 'draft' ? {} : { setupLockReason: SETTLED }),
    });
    const wrapper = await mountPage();

    expect(wrapper.findComponent({ name: 'LayoutMap' }).props('mode')).toBe('read');
    for (const name of [
      'LayoutEditor',
      'LayoutPanelSelection',
      'LayoutPanelTypes',
      'LayoutPanelZones',
      'LayoutPanelKeyboard',
    ]) {
      expect(wrapper.findComponent({ name }).exists(), name).toBe(false);
    }
    expect(wrapper.findComponent({ name: 'LayoutPanelSections' }).props('editable')).toBe(false);
    expect(wrapper.find('[data-testid="layout-replace-image"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="layout-recalibrate"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="layout-save-state"]').exists()).toBe(false);
    // An archived market's rail says so: the page says nothing of a settled setup.
    expect(wrapper.find('[data-testid="layout-setup-settled"]').exists()).toBe(
      phase === 'market_days',
    );
  });
});

describe('a recalibration that would leave tables outside the floorplan', () => {
  it('is refused in the page with how many, and writes nothing', async () => {
    const wrapper = await mountPage();
    await openSettings(wrapper);
    await wrapper.get('[data-testid="layout-recalibrate"]').trigger('click');
    await vi.advanceTimersByTimeAsync(0);
    const calibration = wrapper.findComponent({ name: 'LayoutCalibration' });

    // 800 px across is now 5 m, 3.75 m deep: of the tables at 4 m and 6 m, the second is outside.
    calibration.vm.$emit('set', { start: [0, 0], end: [800, 0], lengthMm: 5000 });
    await vi.advanceTimersByTimeAsync(0);

    expect(api.post).not.toHaveBeenCalled();
    expect(wrapper.findComponent({ name: 'LayoutCalibration' }).props('refusal')).toBe(
      'At this scale 1 table would stand outside the floorplan. Draw the line again, or move it in first.',
    );
  });
});

describe("a recalibration's refusal", () => {
  it('is not carried to another location', async () => {
    const lower = { id: 'loc-lower', name: 'Lower Hall' };
    const uncalibrated = {
      ...STORED,
      id: 'fp-lower',
      locationId: lower.id,
      imageGridfsId: 'img-2',
      scalePxPerUnit: null,
      tables: [],
    };
    const setup = served().setupObject;
    market = served({
      setupObject: {
        ...setup,
        locations: [UPPER, lower],
        floorplans: [STORED, uncalibrated],
      },
    });
    const wrapper = await mountPage();
    await openSettings(wrapper);
    await wrapper.get('[data-testid="layout-recalibrate"]').trigger('click');
    await vi.advanceTimersByTimeAsync(0);
    wrapper
      .findComponent({ name: 'LayoutCalibration' })
      .vm.$emit('set', { start: [0, 0], end: [800, 0], lengthMm: 5000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(wrapper.findComponent({ name: 'LayoutCalibration' }).props('refusal')).not.toBe('');

    (routing.route as { params: Record<string, string> }).params.locationId = lower.id;
    await vi.advanceTimersByTimeAsync(0);

    const calibration = wrapper.findComponent({ name: 'LayoutCalibration' });
    expect(calibration.props('locationName')).toBe('Lower Hall');
    expect(calibration.props('refusal')).toBe('');
  });
});

describe('"Row of N…" with a gap that is no length', () => {
  it('lays nothing and says what the gap takes, as the row tool does', async () => {
    const wrapper = await mountPage();
    const editor = editorOf(wrapper);
    editor.select(['g-1']);
    await vi.advanceTimersByTimeAsync(0);
    rowChoices.gapCm = '-5';

    wrapper.findComponent({ name: 'LayoutPanelSelection' }).vm.$emit('row', 3);
    await vi.advanceTimersByTimeAsync(0);

    expect(editor.layout.value!.tables).toHaveLength(2);
    expect(wrapper.get('[data-testid="layout-announcement"]').text()).toBe(
      "Type the gap's width in centimetres, 0 to 1,000.",
    );

    rowChoices.gapCm = '0';
    wrapper.findComponent({ name: 'LayoutPanelSelection' }).vm.$emit('row', 3);
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.layout.value!.tables.length).toBeGreaterThan(2);
  });
});

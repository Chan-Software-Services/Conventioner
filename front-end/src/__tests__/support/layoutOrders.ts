import { defineComponent, h, nextTick, ref, shallowRef, watch } from 'vue';
import { mount } from '@vue/test-utils';
import { vi } from 'vitest';
import type { FloorplanObject, FloorplanTable } from '@/assets/types/datatypes';
import type { SavedLayout } from '@/components/layout/layoutSave';
import type { LayoutEditor, useLayoutEditor } from '@/components/layout/useLayoutEditor';
import { judged, type LayoutAnswer } from './layoutServer';

export const SEED = 1;
export const RUNS = 3000;
export const LONGEST_ORDER = 100;

export const STARTS = ['with a scale and two tables', 'with no scale'] as const;
export type Start = (typeof STARTS)[number];

export const ENDINGS = ['everything is answered', 'the tab is closed'] as const;
export type Ending = (typeof ENDINGS)[number];

export const STEPS = [
  'add a table',
  'move the first table',
  'move the last table',
  'remove the last table',
  'undo',
  'redo',
  'start a drag',
  'let the drag go',
  'escape the drag',
  'set the scale',
  'press Retry',
  'press Reload',
  'ask to leave the page',
  'wait 200 ms',
  'wait 600 ms',
  'a save reaches the server',
  'a save is lost on its way',
  "a save's answer arrives",
  "a save's answer is lost",
  'a read reaches the server',
  "a read's answer arrives",
  'a read fails',
  'another tab changes the layout',
  'the market leaves Draft',
  'the page is looked at again',
] as const;
export type StepName = (typeof STEPS)[number];

export type BrokenPart = 'overwritten' | 'refused' | 'lost';

export class BrokenRule extends Error {
  constructor(
    readonly part: BrokenPart,
    sentence: string,
    readonly story: readonly string[],
  ) {
    super([sentence, ...story.map((line, index) => `  ${index + 1}. ${line}`)].join('\n'));
    this.name = 'BrokenRule';
  }
}

const ROUNDS_TO_ANSWER_EVERYTHING = 60;
const ROUNDS_THAT_PRESS_RETRY = 40;
const NONE = 'none';
const IMAGE_WIDTH = 800;

type Values = Map<string, string>;

interface Edit {
  at: number;
  item: string;
  value: string;
  here: boolean;
  told: boolean;
}

interface Write {
  layout: FloorplanObject;
  revision: number;
  shown: number;
}

interface SaveOut extends Write {
  answer: LayoutAnswer | null;
  resolve: (saved: SavedLayout) => void;
  reject: (err: unknown) => void;
}

interface ReadOut {
  asked: number;
  answer: { floorplan: FloorplanObject; settled: boolean } | null;
  resolve: () => void;
  reject: (err: unknown) => void;
}

function aTable(id: string, number: number, xMm: number): FloorplanTable {
  return {
    id,
    sectionId: 'gold',
    number,
    tableTypeId: 'six-foot',
    xMm,
    yMm: 5000,
    rotation: 0,
  };
}

function aStartingLayout(start: Start): FloorplanObject {
  const scaled = start === 'with a scale and two tables';
  return {
    id: 'fp-1',
    locationId: 'loc-upper',
    revision: 3,
    imageGridfsId: 'img-1',
    imageWidth: IMAGE_WIDTH,
    imageHeight: 600,
    scalePxPerUnit: scaled ? IMAGE_WIDTH / 30_000 : null,
    tables: scaled ? [aTable('a', 1, 4000), aTable('b', 2, 6000)] : [],
    zones: [],
    sectionStyles: [],
    startingCounts: [],
    followsPlan: false,
  };
}

function valuesOf(layout: FloorplanObject | null): Values {
  const values: Values = new Map();
  if (!layout) return values;
  values.set('the scale', String(layout.scalePxPerUnit ?? NONE));
  for (const table of layout.tables) values.set(`table ${table.id}`, String(table.xMm));
  return values;
}

const valueIn = (values: Values, item: string) => values.get(item) ?? NONE;

function whatDiffers(one: Values, other: Values): string[] {
  return [...new Set([...one.keys(), ...other.keys()])].filter(
    (item) => valueIn(one, item) !== valueIn(other, item),
  );
}

const offline = () => Object.assign(new Error('Network Error'), { isAxiosError: true });

const refused = (status: number, error: string) =>
  Object.assign(new Error(error), { isAxiosError: true, response: { status, data: { error } } });

function theServerUnderTheRule(start: Start, broken: (part: BrokenPart, what: string) => never) {
  let held = aStartingLayout(start);
  let settled = false;
  let clock = 0;
  const edits: Edit[] = [];
  const heldAt = new Map<string, number>();

  const givenAt = (item: string, value: string) =>
    edits.findLast((edit) => edit.item === item && edit.value === value)?.at ?? 0;

  function log(item: string, value: string, here: boolean) {
    clock += 1;
    edits.push({ at: clock, item, value, here, told: false });
  }

  function store(next: FloorplanObject, whose: string) {
    const was = valuesOf(held);
    const now = valuesOf(next);
    for (const item of new Set([...was.keys(), ...now.keys()])) {
      const value = valueIn(now, item);
      const before = heldAt.get(item) ?? 0;
      const at = givenAt(item, value);
      if (value !== valueIn(was, item) && at < before) {
        broken('overwritten', `An edit was overwritten: ${whose} put ${item} back to ${value}.`);
      }
      heldAt.set(item, Math.max(before, at));
    }
    held = next;
  }

  return {
    held: () => structuredClone(held),
    settled: () => settled,
    settle: () => {
      settled = true;
    },
    now: () => clock,
    log,
    logWhatChanged(before: Values, after: Values) {
      for (const item of whatDiffers(before, after)) log(item, valueIn(after, item), true);
    },
    tellOfUnsaved(since = 0) {
      for (const edit of edits) if (edit.here && edit.at > since) edit.told = true;
    },
    storeAnotherTabs: (next: FloorplanObject) => store(next, 'another tab'),
    receive({ layout, revision, shown }: Write, whose: string): LayoutAnswer {
      const answer = judged(held, settled, layout, revision);
      if (answer.status === 200) store(answer.floorplan, whose);
      else if (
        answer.refusal === 'stale' &&
        shown === held.revision &&
        judged(held, settled, layout, held.revision).status === 200
      ) {
        broken(
          'refused',
          `A good edit was refused as stale: ${whose} named revision ${revision}, ` +
            `made on the layout the server still holds at ${held.revision}.`,
        );
      }
      return answer;
    },
    nothingIsLost(screen: Values, stillPending: boolean) {
      if (stillPending) broken('lost', 'A save never ended.');
      const stored = valuesOf(held);
      const latest = new Map(edits.map((edit) => [edit.item, edit]));
      const lost = [...latest.values()].find(
        (edit) =>
          edit.here &&
          !edit.told &&
          edit.at > (heldAt.get(edit.item) ?? 0) &&
          edit.value !== valueIn(stored, edit.item),
      );
      if (lost) {
        broken('lost', `An edit was lost with nothing said: ${lost.item} to ${lost.value}.`);
      }
      const [differs] = whatDiffers(screen, stored);
      if (differs) {
        broken(
          'lost',
          `The screen and the server differ with nothing said: ${differs} is ` +
            `${valueIn(screen, differs)} on the screen and ${valueIn(stored, differs)} on the server.`,
        );
      }
    },
  };
}

export async function playOrder(
  useEditor: typeof useLayoutEditor,
  start: Start,
  steps: readonly StepName[],
  ending: Ending,
): Promise<StepName[]> {
  const story: string[] = [];
  const server = theServerUnderTheRule(start, (part, what) => {
    throw new BrokenRule(part, what, story);
  });

  let saves: SaveOut[] = [];
  let reads: ReadOut[] = [];
  const lastWrites: Write[] = [];
  let newestRead = 0;
  let closed = false;
  let scaleOut = false;
  let recalibrating = false;
  let reloading = false;
  let foundByTheDrag: Values | null = null;
  let given = 0;
  let editor!: LayoutEditor;

  const stored = shallowRef<FloorplanObject>(server.held());
  const settled = ref(false);

  function readAgain(): Promise<void> {
    newestRead += 1;
    const asked = newestRead;
    return new Promise((resolve, reject) => {
      if (!closed) reads.push({ asked, answer: null, resolve, reject });
    });
  }

  const asWritten = (layout: FloorplanObject, revision: number): Write => ({
    layout: structuredClone(layout),
    revision,
    shown: editor.layout.value!.revision,
  });

  const Page = defineComponent({
    setup() {
      let ids = 0;
      editor = useEditor({
        save: (layout, revision) =>
          new Promise<SavedLayout>((resolve, reject) => {
            if (closed) return;
            saves.push({ ...asWritten(layout, revision), answer: null, resolve, reject });
          }),
        saveOnUnload: (layout, revision) => {
          lastWrites.push(asWritten(layout, revision));
          return true;
        },
        onSaved: () => void readAgain().catch(() => {}),
        draft: () => !settled.value,
        sectionIds: () => ['gold'],
        newId: () => `new-${(ids += 1)}`,
      });
      watch(stored, (held) => editor.adopt(structuredClone(held)), { immediate: true });
      watch(settled, () => {
        if (!editor.pending()) return editor.forgetUndo();
        server.tellOfUnsaved();
        editor.reload(structuredClone(stored.value));
      });
      return () => h('div');
    },
  });

  const onScreen = () => valuesOf(editor.layout.value);
  const tables = () => editor.layout.value?.tables ?? [];
  const mayEdit = () => Boolean(editor.layout.value?.scalePxPerUnit) && !recalibrating;
  const handsFree = () => mayEdit() && !foundByTheDrag;
  const aNewPlace = () => 1000 + (given += 1) * 10;
  const aNewScale = () => IMAGE_WIDTH / (30_000 + (given += 1) * 10);
  const moveToANewPlace = (table: FloorplanTable) =>
    editor.moveTables([table.id], aNewPlace() - table.xMm, 0);

  const unreadSave = () => saves.find((save) => !save.answer);
  const answeredSave = () => saves.find((save) => save.answer);
  const unreadRead = () => reads.find((read) => !read.answer);
  const answeredRead = () => reads.find((read) => read.answer);

  function byAPerson(change: () => unknown) {
    const before = onScreen();
    change();
    server.logWhatChanged(before, onScreen());
  }

  function deliver(write: Write, whose: string): LayoutAnswer {
    const answer = server.receive(write, whose);
    story[story.length - 1] +=
      answer.status === 200 ? ' and is stored' : ` and is refused: ${answer.refusal}`;
    return answer;
  }

  function loseSave(save: SaveOut) {
    saves = saves.filter((one) => one !== save);
    save.reject(offline());
  }

  function answerSave(save: SaveOut) {
    saves = saves.filter((one) => one !== save);
    const answer = save.answer!;
    if (answer.status === 200) save.resolve({ floorplan: structuredClone(answer.floorplan) });
    else save.reject(refused(answer.status, answer.error));
  }

  function answerRead(read: ReadOut) {
    reads = reads.filter((one) => one !== read);
    if (read.asked === newestRead) {
      stored.value = read.answer!.floorplan;
      settled.value = read.answer!.settled;
    }
    read.resolve();
  }

  function setTheScale() {
    const current = editor.layout.value!;
    const scalePxPerUnit = aNewScale();
    const since = server.now();
    scaleOut = true;
    recalibrating = Boolean(current.scalePxPerUnit);
    server.log('the scale', String(scalePxPerUnit), true);
    void editor.write({ ...current, scalePxPerUnit }, { rollBack: true }).then((landed) => {
      scaleOut = false;
      recalibrating = false;
      if (!landed) server.tellOfUnsaved(since);
    });
  }

  function startADrag() {
    foundByTheDrag = onScreen();
    editor.begin();
    moveToANewPlace(tables()[0]);
  }

  function letTheDragGo() {
    const found = foundByTheDrag!;
    foundByTheDrag = null;
    if (editor.end()) server.logWhatChanged(found, onScreen());
  }

  function cancelTheDrag() {
    foundByTheDrag = null;
    editor.cancel();
  }

  function pressReload() {
    reloading = true;
    readAgain().then(
      () => {
        reloading = false;
        server.tellOfUnsaved();
        foundByTheDrag = null;
        editor.reload(structuredClone(stored.value));
      },
      () => {
        reloading = false;
      },
    );
  }

  function changeInAnotherTab() {
    const next = server.held();
    next.revision += 1;
    if (!next.scalePxPerUnit) {
      next.scalePxPerUnit = aNewScale();
      server.log('the scale', String(next.scalePxPerUnit), false);
    } else if (next.tables.length) {
      next.tables[0].xMm = aNewPlace();
      server.log(`table ${next.tables[0].id}`, String(next.tables[0].xMm), false);
    }
    server.storeAnotherTabs(next);
  }

  const moves: Record<StepName, { may: () => boolean; act: () => unknown }> = {
    'add a table': {
      may: () => handsFree() && !settled.value,
      act: () =>
        byAPerson(() =>
          editor.addTables([
            { sectionId: 'gold', tableTypeId: 'six-foot', xMm: aNewPlace(), yMm: 5000 },
          ]),
        ),
    },
    'move the first table': {
      may: () => handsFree() && tables().length > 0,
      act: () => byAPerson(() => moveToANewPlace(tables()[0])),
    },
    'move the last table': {
      may: () => handsFree() && tables().length > 1,
      act: () => byAPerson(() => moveToANewPlace(tables().at(-1)!)),
    },
    'remove the last table': {
      may: () => handsFree() && !settled.value && tables().length > 0,
      act: () => byAPerson(() => editor.removeTables([tables().at(-1)!.id])),
    },
    undo: {
      may: () => handsFree() && editor.canUndo.value,
      act: () => byAPerson(() => editor.undo()),
    },
    redo: {
      may: () => handsFree() && editor.canRedo.value,
      act: () => byAPerson(() => editor.redo()),
    },
    'start a drag': { may: () => handsFree() && tables().length > 0, act: startADrag },
    'let the drag go': { may: () => Boolean(foundByTheDrag), act: letTheDragGo },
    'escape the drag': { may: () => Boolean(foundByTheDrag), act: cancelTheDrag },
    'set the scale': {
      may: () => !foundByTheDrag && !scaleOut && editor.saveState.value !== 'saving',
      act: setTheScale,
    },
    'press Retry': {
      may: () => editor.saveState.value === 'failed',
      act: () => void editor.retry(),
    },
    'press Reload': {
      may: () => editor.saveState.value === 'stale' && !reloading,
      act: pressReload,
    },
    'ask to leave the page': { may: () => editor.pending(), act: () => void editor.flush() },
    'wait 200 ms': { may: () => true, act: () => vi.advanceTimersByTimeAsync(200) },
    'wait 600 ms': { may: () => true, act: () => vi.advanceTimersByTimeAsync(600) },
    'a save reaches the server': {
      may: () => Boolean(unreadSave()),
      act: () => {
        const save = unreadSave()!;
        save.answer = deliver(save, "the page's save");
      },
    },
    'a save is lost on its way': {
      may: () => Boolean(unreadSave()),
      act: () => loseSave(unreadSave()!),
    },
    "a save's answer arrives": {
      may: () => Boolean(answeredSave()),
      act: () => answerSave(answeredSave()!),
    },
    "a save's answer is lost": {
      may: () => Boolean(answeredSave()),
      act: () => loseSave(answeredSave()!),
    },
    'a read reaches the server': {
      may: () => Boolean(unreadRead()),
      act: () => {
        unreadRead()!.answer = { floorplan: server.held(), settled: server.settled() };
      },
    },
    "a read's answer arrives": {
      may: () => Boolean(answeredRead()),
      act: () => answerRead(answeredRead()!),
    },
    'a read fails': {
      may: () => reads.length > 0,
      act: () => reads.shift()!.reject(offline()),
    },
    'another tab changes the layout': { may: () => true, act: changeInAnotherTab },
    'the market leaves Draft': { may: () => !server.settled(), act: () => server.settle() },
    'the page is looked at again': {
      may: () => reads.length === 0,
      act: () => void readAgain().catch(() => {}),
    },
  };

  async function take(step: StepName) {
    story.push(step);
    await moves[step].act();
    await vi.advanceTimersByTimeAsync(0);
    await nextTick();
    if (foundByTheDrag && !mayEdit()) cancelTheDrag();
  }

  function closeTheTab() {
    window.dispatchEvent(new Event('pagehide'));
    closed = true;
    for (const save of saves) {
      if (save.answer) {
        story.push(
          save.answer.status === 200
            ? 'a save already stored gets no answer'
            : `a save already refused gets no answer: ${save.answer.refusal}`,
        );
        continue;
      }
      story.push('a save still out reaches the server');
      deliver(save, "the page's save");
    }
    for (const write of lastWrites) {
      story.push("the closing tab's last write reaches the server");
      deliver(write, "the closing tab's last write");
    }
  }

  function whatIsLeftToAnswer(round: number): StepName | null {
    if (unreadSave()) return 'a save reaches the server';
    if (answeredSave()) return "a save's answer arrives";
    if (unreadRead()) return 'a read reaches the server';
    if (answeredRead()) return "a read's answer arrives";
    if (editor.pending() && editor.saveState.value === 'saving') return 'wait 600 ms';
    if (editor.saveState.value === 'failed' && round < ROUNDS_THAT_PRESS_RETRY) {
      return 'press Retry';
    }
    return null;
  }

  async function answerEverything() {
    if (foundByTheDrag) await take('let the drag go');
    let lookedAgain = false;
    for (let round = 0; round < ROUNDS_TO_ANSWER_EVERYTHING; round += 1) {
      const next = whatIsLeftToAnswer(round);
      if (!next && lookedAgain) break;
      if (!next) lookedAgain = true;
      await take(next ?? 'the page is looked at again');
    }
    const said = editor.saveState.value;
    if (said === 'stale' || said === 'failed') return;
    server.nothingIsLost(onScreen(), editor.pending() || saves.length > 0);
  }

  const page = mount(Page);
  const taken: StepName[] = [];
  try {
    await nextTick();
    for (const step of steps) {
      if (!moves[step].may()) continue;
      taken.push(step);
      await take(step);
    }
    story.push(`then ${ending}`);
    if (ending === 'the tab is closed') closeTheTab();
    else await answerEverything();
    return taken;
  } finally {
    closed = true;
    page.unmount();
  }
}

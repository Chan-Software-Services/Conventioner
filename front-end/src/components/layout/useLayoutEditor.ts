import { computed, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import { getApiErrorMessage } from '@/utils/api';
import { useAutosave } from '@/utils/useAutosave';
import type {
  FloorplanObject,
  FloorplanTable,
  SectionStyle,
  TableTypeObject,
} from '@/assets/types/datatypes';
import {
  STANDARD_TABLE,
  alignMoves,
  clampMove,
  clampToHall,
  closeGaps,
  duplicateOffset,
  hallOf,
  inNoSection,
  nextNumber,
  readingOrder,
  roundMm,
  roundTurn,
  sectionColors,
  shiftInside,
  spreadMoves,
  tableBounds,
  tableCorners,
  turnedAbout,
  offZones,
  standsOnAZone,
  zoneBounds,
  zoneCorners,
  type Alignment,
  type Bounds,
  type MoveMm,
  type PointMm,
} from './layoutGeometry';
import { SAVE_FAILED, STALE_LAYOUT, type SavedLayout, type SaveIds } from './layoutSave';
import { MAX_LAYOUT_TABLES } from './layoutRow';
import { MIN_ZONE_SIDE_MM, heldInHall } from './layoutZoneDraft';

const UNDO_STEPS = 200;
export const MAX_ZONES = 100;
export type LayoutSaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'stale';

type Step = Pick<FloorplanObject, 'tables' | 'sectionStyles' | 'zones'>;

const stepOf = (layout: FloorplanObject): Step => ({
  tables: layout.tables,
  sectionStyles: layout.sectionStyles,
  zones: layout.zones,
});
const sameStep = (a: Step, b: Step) =>
  a.tables === b.tables && a.sectionStyles === b.sectionStyles && a.zones === b.zones;

export interface NewTable {
  sectionId: string | null;
  tableTypeId: string;
  xMm: number;
  yMm: number;
  rotation?: number;
}

const byNumber = (a: FloorplanTable, b: FloorplanTable) =>
  a.number === b.number ? 0 : a.number === null ? 1 : b.number === null ? -1 : a.number - b.number;
const sameSpot = (a: PointMm, b: PointMm) => a.xMm === b.xMm && a.yMm === b.yMm;
const roundedPoint = (point: PointMm): PointMm => ({
  xMm: roundMm(point.xMm),
  yMm: roundMm(point.yMm),
});

export interface HeldBack {
  sectionId: string;
  count: number;
  placed: number;
}

export function saidHeldBack(held: HeldBack, sectionName: string): string {
  if (held.count <= 0) return `${sectionName} has no tables in the plan.`;
  if (held.placed === 0) {
    return held.count === 1
      ? `${sectionName}'s 1 table is on the layout.`
      : `${sectionName}'s ${held.count} tables are all on the layout.`;
  }
  return (
    `${sectionName} has ${held.count} ${held.count === 1 ? 'table' : 'tables'} in the plan; ` +
    `${held.placed} ${held.placed === 1 ? 'was' : 'were'} placed.`
  );
}

export function heldBackSaid(
  editor: Pick<LayoutEditor, 'heldBack'>,
  sections: readonly { id?: string | null; name: string }[],
): string | null {
  const held = editor.heldBack.value;
  if (!held) return null;
  const name = sections.find((section) => section.id === held.sectionId)?.name.trim();
  return saidHeldBack(held, name || 'Unnamed section');
}

export interface WriteOptions {
  rollBack?: boolean;
  onRefused?: (sentence: string) => void;
}

export interface LayoutEditorOptions {
  save: (layout: FloorplanObject, revision: number, ids: SaveIds) => Promise<SavedLayout>;
  onSaved?: (answer: SavedLayout) => void;
  saveOnUnload?: (layout: FloorplanObject, revision: number, ids: SaveIds) => boolean;
  may?: () => boolean;
  draft?: () => boolean;
  counts?: () => ReadonlyMap<string, number>;
  tableTypes?: () => readonly TableTypeObject[];
  sectionIds?: () => readonly string[];
  delayMs?: number;
  newId?: () => string;
}

export interface LayoutEditor {
  layout: Readonly<ShallowRef<FloorplanObject | null>>;
  selection: Readonly<ShallowRef<string[]>>;
  select(ids: readonly string[]): void;
  pickedUp: Readonly<ShallowRef<string[]>>;
  pickUp(ids: readonly string[]): boolean;
  drop(): boolean;
  putBack(): void;
  saveState: ComputedRef<LayoutSaveState>;
  saveMessage: ComputedRef<string>;
  canUndo: ComputedRef<boolean>;
  canRedo: ComputedRef<boolean>;
  adopt(stored: FloorplanObject | null): void;
  reload(stored: FloorplanObject | null): void;
  write(next: FloorplanObject, options?: WriteOptions): Promise<boolean>;
  addTables(tables: readonly NewTable[]): string[];
  moveTables(ids: readonly string[], dxMm: number, dyMm: number): void;
  turnTables(ids: readonly string[], degrees: number, about?: PointMm): void;
  removeTables(ids: readonly string[]): void;
  setSection(ids: readonly string[], sectionId: string | null): void;
  setNumber(id: string, number: number): boolean;
  heldBack: Readonly<ShallowRef<HeldBack | null>>;
  setType(ids: readonly string[], tableTypeId: string): void;
  duplicate(ids: readonly string[]): string[];
  align(ids: readonly string[], how: Alignment): void;
  distribute(ids: readonly string[], axis: 'across' | 'down'): void;
  renumber(sectionId: string): void;
  setSectionStyle(sectionId: string, style: { color?: number; labelAt?: PointMm | null }): void;
  addZone(box: Bounds, label?: string, rotation?: number): string | null;
  setZoneLabel(id: string, label: string): void;
  removeZone(id: string): void;
  begin(): void;
  end(): boolean;
  cancel(): void;
  undo(): void;
  redo(): void;
  forgetUndo(): void;
  retry(): void;
  flush(): Promise<string | null>;
  pending(): boolean;
  sendOnUnload(): boolean;
}

export function useLayoutEditor(options: LayoutEditorOptions): LayoutEditor {
  const newId = options.newId ?? (() => crypto.randomUUID());

  const layout = shallowRef<FloorplanObject | null>(null);
  const selection = shallowRef<string[]>([]);
  const heldBack = shallowRef<HeldBack | null>(null);
  const undone = shallowRef<Step[]>([]);
  const redone = shallowRef<Step[]>([]);

  let revision = 0;
  const stale = shallowRef(false);
  let gesture: { found: Step; from: Step | null; carried?: true } | null = null;
  const pickedUp = shallowRef<string[]>([]);
  let saveOut: { id: string; copy: number } | null = null;
  let copiesTaken = 0;
  let sendsStarted = 0;
  const writesAwaitingTheirSend = new Set<{
    send: number;
    copy: number;
    landed: boolean;
    refusal: string | null;
  }>();
  const writesSentAs = (send: number, copy: number) =>
    [...writesAwaitingTheirSend].filter(
      (written) => written.send === send && written.copy === copy,
    );

  const autosave = useAutosave({
    send: async () => {
      const held = layout.value;
      if (!held) return;
      const sent = gesture ? { ...held, ...gesture.found } : held;
      const copySent = copiesTaken;
      sendsStarted += 1;
      const sendNumber = sendsStarted;
      const saveId = crypto.randomUUID();
      saveOut = { id: saveId, copy: copySent };
      let answer: SavedLayout;
      try {
        answer = await options.save(sent, revision, { saveId });
      } catch (err) {
        const refusal = getApiErrorMessage(err, SAVE_FAILED);
        for (const written of writesSentAs(sendNumber, copySent)) written.refusal = refusal;
        throw err;
      } finally {
        saveOut = null;
      }
      for (const written of writesSentAs(sendNumber, copySent)) written.landed = true;
      const now = layout.value;
      if (now && copySent === copiesTaken) {
        revision = answer.floorplan.revision;
        layout.value =
          now === held && sent === held
            ? { ...answer.floorplan, ...stepOf(now) }
            : {
                ...now,
                revision,
                locationId: answer.floorplan.locationId,
                startingCounts: answer.floorplan.startingCounts,
                followsPlan: answer.floorplan.followsPlan,
              };
      }
      options.onSaved?.(answer);
    },
    sendOnUnload: () => sendOnUnload(),
    afterSave: () => {},
    afterRefusal: (sentence) => {
      if (sentence === STALE_LAYOUT) stale.value = true;
    },
    may: () => options.may?.() ?? true,
    failure: SAVE_FAILED,
    keepOnRefusal: true,
    delay: options.delayMs,
  });

  const saveState = computed<LayoutSaveState>(() => {
    if (stale.value) return 'stale';
    const status = autosave.status.value;
    if (status === 'failed' || status === 'refused') return 'failed';
    if (status === 'saving' || autosave.unsaved.value) return 'saving';
    return status;
  });
  const saveMessage = computed(() => (stale.value ? STALE_LAYOUT : autosave.message.value));

  function sendOnUnload(): boolean {
    const now = layout.value;
    if (!now || stale.value) return false;
    const sent = gesture ? { ...now, ...gesture.found } : now;
    const followsSaveId = saveOut?.copy === copiesTaken ? saveOut.id : undefined;
    const ids = { saveId: crypto.randomUUID(), followsSaveId };
    return Boolean(options.saveOnUnload?.(sent, revision, ids));
  }

  function touch() {
    if (!stale.value) autosave.edited();
  }

  function take(stored: FloorplanObject | null) {
    copiesTaken += 1;
    autosave.forget();
    stale.value = false;
    layout.value = stored;
    revision = stored?.revision ?? 0;
    gesture = null;
    pickedUp.value = [];
    undone.value = [];
    redone.value = [];
    const ids = new Set((stored?.tables ?? []).map((table) => table.id));
    selection.value = selection.value.filter((id) => ids.has(id));
  }

  function adopt(stored: FloorplanObject | null) {
    const now = layout.value;
    if (!now || (stored && stored.id !== now.id)) {
      take(stored);
      return;
    }
    if (stored && stored.revision > revision && !autosave.unsaved.value && !gesture) take(stored);
  }

  async function write(next: FloorplanObject, how: WriteOptions = {}): Promise<boolean> {
    const copyHeld = copiesTaken;
    await autosave.flush();
    if (copyHeld !== copiesTaken) {
      how.onRefused?.(SAVE_FAILED);
      return false;
    }
    if (stale.value) return false;
    const alreadyUnsaved = autosave.unsaved.value;
    if (!layout.value || layout.value.id !== next.id) {
      take(null);
      revision = 0;
    }
    const before = layout.value;
    layout.value = { ...next, ...(before ? stepOf(before) : {}) };
    touch();
    const copyWritten = copiesTaken;
    const ownSend = {
      send: sendsStarted + 1,
      copy: copyWritten,
      landed: false,
      refusal: null as string | null,
    };
    writesAwaitingTheirSend.add(ownSend);
    const refused = await autosave.flush();
    writesAwaitingTheirSend.delete(ownSend);
    if (copyWritten !== copiesTaken) {
      if (!ownSend.landed) how.onRefused?.(ownSend.refusal ?? SAVE_FAILED);
      return ownSend.landed;
    }
    const landed = refused === null || ownSend.landed;
    if (!landed && stale.value) layout.value = before;
    else if (!landed && how.rollBack) {
      how.onRefused?.(refused);
      layout.value = before;
      copiesTaken += 1;
      const gestureHoldsAChange =
        gesture !== null && !(before && sameStep(gesture.found, stepOf(before)));
      if (!alreadyUnsaved && !gestureHoldsAChange) autosave.forget();
    }
    return landed;
  }

  function alter(make: (from: Step, whole: FloorplanObject) => Partial<Step>) {
    const now = layout.value;
    if (!now) return;
    const found = gesture?.found ?? stepOf(now);
    const from = gesture?.carried ? normal(stepOf(now)) : (gesture?.from ?? normal(found));
    if (gesture && !gesture.carried) gesture.from = from;
    const made = { ...from, ...make(from, now) };
    if (gesture) {
      if (!sameStep(made, stepOf(now))) layout.value = { ...now, ...made };
      return;
    }
    if (sameStep(made, from)) return;
    layout.value = { ...now, ...made };
    step(found);
  }

  function normal(found: Step): Step {
    const sectionIds = options.sectionIds?.();
    if (!sectionIds) return found;
    const tables = inNoSection(found.tables, sectionIds) as FloorplanTable[];
    return tables === found.tables ? found : { ...found, tables };
  }

  function change(make: (tables: FloorplanTable[], whole: FloorplanObject) => FloorplanTable[]) {
    alter((from, whole) => ({ tables: make(from.tables, whole) }));
  }

  function step(from: Step) {
    undone.value = [...undone.value, from].slice(-UNDO_STEPS);
    redone.value = [];
    touch();
  }

  function keepSelection() {
    const ids = new Set((layout.value?.tables ?? []).map((table) => table.id));
    if (selection.value.some((id) => !ids.has(id))) {
      selection.value = selection.value.filter((id) => ids.has(id));
    }
  }

  const following = () => layout.value?.followsPlan === true;
  const seatsSettled = () => !following() && options.draft?.() === false;
  const typesSettled = () => options.draft?.() === false;
  const countOf = (sectionId: string) => options.counts?.().get(sectionId) ?? Infinity;

  function numberFor(tables: readonly FloorplanTable[], sectionId: string): number | null {
    if (!following()) return nextNumber(tables, sectionId);
    const taken = new Set(
      tables.filter((table) => table.sectionId === sectionId).map((table) => table.number),
    );
    const count = countOf(sectionId);
    for (let number = 1; number <= count; number += 1) {
      if (!taken.has(number)) return number;
    }
    return null;
  }

  const afterLeaving = (tables: FloorplanTable[]) => (following() ? tables : closeGaps(tables));

  function noteHeldBack(asked: Map<string, number>, placed: Map<string, number>) {
    if (!following()) {
      heldBack.value = null;
      return;
    }
    for (const [sectionId, wanted] of asked) {
      const made = placed.get(sectionId) ?? 0;
      if (made < wanted) {
        heldBack.value = { sectionId, count: countOf(sectionId), placed: made };
        return;
      }
    }
    heldBack.value = null;
  }
  const tally = (counted: Map<string, number>, sectionId: string | null) => {
    if (sectionId !== null) counted.set(sectionId, (counted.get(sectionId) ?? 0) + 1);
  };

  function addTables(added: readonly NewTable[]): string[] {
    const ids: string[] = [];
    if (seatsSettled()) return ids;
    const asked = new Map<string, number>();
    const placed = new Map<string, number>();
    change((tables, whole) => {
      asked.clear();
      placed.clear();
      ids.length = 0;
      const hall = hallOf(whole);
      const next = [...tables];
      for (const table of added.slice(0, Math.max(0, MAX_LAYOUT_TABLES - tables.length))) {
        tally(asked, table.sectionId);
        const number = table.sectionId === null ? null : numberFor(next, table.sectionId);
        if (table.sectionId !== null && number === null) continue;
        tally(placed, table.sectionId);
        const at = clampToHall(table, hall);
        const id = newId();
        ids.push(id);
        next.push({
          id,
          sectionId: table.sectionId,
          number,
          tableTypeId: table.tableTypeId,
          xMm: roundMm(at.xMm),
          yMm: roundMm(at.yMm),
          rotation: roundTurn(table.rotation ?? 0),
        });
      }
      return ids.length ? pushedOff(next, new Set(ids), whole) : tables;
    });
    noteHeldBack(asked, placed);
    return ids;
  }

  function moveTables(ids: readonly string[], dxMm: number, dyMm: number) {
    const moving = new Set(ids);
    change((tables, whole) => {
      const own = tables.filter((table) => moving.has(table.id));
      const by = clampMove(own, { dxMm, dyMm }, hallOf(whole));
      if (!own.length || (by.dxMm === 0 && by.dyMm === 0)) return tables;
      const moved = tables.map((table) =>
        moving.has(table.id)
          ? { ...table, xMm: roundMm(table.xMm + by.dxMm), yMm: roundMm(table.yMm + by.dyMm) }
          : table,
      );
      return carried() ? moved : pushedOff(moved, moving, whole);
    });
  }

  function turnTables(ids: readonly string[], degrees: number, about?: PointMm) {
    const turning = new Set(ids);
    change((tables, whole) => {
      const own = tables.filter((table) => turning.has(table.id));
      if (!own.length || roundTurn(degrees) === 0) return tables;
      const hall = hallOf(whole);
      const xs = own.map((table) => table.xMm);
      const ys = own.map((table) => table.yMm);
      const centre = about ?? {
        xMm: (Math.min(...xs) + Math.max(...xs)) / 2,
        yMm: (Math.min(...ys) + Math.max(...ys)) / 2,
      };
      const turned = own.map((table) =>
        turnedAbout(table, own.length === 1 ? table : centre, degrees),
      );
      const back = shiftInside(turned, hall);
      const placed = new Map(
        turned.map((table) => {
          const at = clampToHall(
            { xMm: roundMm(table.xMm + back.dxMm), yMm: roundMm(table.yMm + back.dyMm) },
            hall,
          );
          return [table.id, { ...table, ...at }] as const;
        }),
      );
      const done = tables.map((table) => placed.get(table.id) ?? table);
      return carried() ? done : pushedOff(done, turning, whole);
    });
  }

  function removeTables(ids: readonly string[]) {
    if (seatsSettled()) return;
    const going = new Set(ids);
    change((tables) => {
      const left = tables.filter((table) => !going.has(table.id));
      return left.length === tables.length ? tables : afterLeaving(left);
    });
    keepSelection();
  }

  const sizeOf = (table: FloorplanTable) =>
    options.tableTypes?.().find((type) => type.id === table.tableTypeId) ?? STANDARD_TABLE;

  function pushedOff(
    tables: FloorplanTable[],
    ids: ReadonlySet<string>,
    whole: FloorplanObject,
  ): FloorplanTable[] {
    if (!whole.zones.length) return tables;
    const own = tables
      .filter((table) => ids.has(table.id))
      .map((table) => tableCorners(table, sizeOf(table)));
    if (!standsOnAZone(own, whole.zones)) return tables;
    const by = offZones(own, whole.zones.map(zoneBounds), hallOf(whole));
    if (by.dxMm === 0 && by.dyMm === 0) return tables;
    return tables.map((table) =>
      ids.has(table.id)
        ? { ...table, xMm: roundMm(table.xMm + by.dxMm), yMm: roundMm(table.yMm + by.dyMm) }
        : table,
    );
  }
  const carried = () => Boolean(gesture?.carried);

  function setSection(ids: readonly string[], sectionId: string | null) {
    if (seatsSettled()) return;
    const named = new Set(ids);
    const asked = new Map<string, number>();
    const placed = new Map<string, number>();
    change((tables) => {
      asked.clear();
      placed.clear();
      const candidates = tables.filter(
        (table) => named.has(table.id) && table.sectionId !== sectionId,
      );
      const order = [...candidates].sort(byNumber);
      const numbers = new Map<string, number>();
      if (sectionId !== null) {
        let held: FloorplanTable[] = [...tables];
        for (const table of order) {
          tally(asked, sectionId);
          const number = numberFor(held, sectionId);
          if (number === null) break;
          tally(placed, sectionId);
          numbers.set(table.id, number);
          held = [...held, { ...table, sectionId, number }];
        }
      }
      const joining = sectionId === null ? order : order.filter((table) => numbers.has(table.id));
      if (!joining.length) return tables;
      const going = new Set(joining.map((table) => table.id));
      const left = afterLeaving(
        tables.map((table) =>
          going.has(table.id) ? { ...table, sectionId: null, number: null } : table,
        ),
      );
      if (sectionId === null) return left;
      if (!following()) {
        const from = nextNumber(left, sectionId);
        joining.forEach((table, index) => numbers.set(table.id, from + index));
      }
      return left.map((table) =>
        numbers.has(table.id) ? { ...table, sectionId, number: numbers.get(table.id)! } : table,
      );
    });
    noteHeldBack(asked, placed);
  }

  function setNumber(id: string, number: number): boolean {
    if (!following()) return false;
    const now = layout.value?.tables.find((table) => table.id === id);
    if (!now || now.sectionId === null || options.sectionIds?.().includes(now.sectionId) === false)
      return false;
    const sectionId = now.sectionId;
    if (!Number.isInteger(number) || number < 1 || number > countOf(sectionId)) return false;
    change((tables) => {
      const own = tables.find((table) => table.id === id);
      if (!own || own.number === number) return tables;
      const holder = tables.find(
        (table) => table.sectionId === sectionId && table.number === number && table.id !== id,
      );
      return tables.map((table) =>
        table.id === id
          ? { ...table, number }
          : table === holder
            ? { ...table, number: own.number }
            : table,
      );
    });
    return true;
  }

  function setType(ids: readonly string[], tableTypeId: string) {
    if (seatsSettled() || typesSettled()) return;
    const named = new Set(ids);
    change((tables) => {
      if (!tables.some((table) => named.has(table.id) && table.tableTypeId !== tableTypeId)) {
        return tables;
      }
      return tables.map((table) =>
        named.has(table.id) && table.tableTypeId !== tableTypeId
          ? { ...table, tableTypeId }
          : table,
      );
    });
  }

  function duplicate(ids: readonly string[]): string[] {
    const named = new Set(ids);
    const copies: string[] = [];
    if (seatsSettled()) return copies;
    const asked = new Map<string, number>();
    const placed = new Map<string, number>();
    change((tables, whole) => {
      asked.clear();
      placed.clear();
      copies.length = 0;
      const originals = tables.filter((table) => named.has(table.id)).sort(byNumber);
      if (!originals.length || tables.length + originals.length > MAX_LAYOUT_TABLES) return tables;
      const hall = hallOf(whole);
      const by = duplicateOffset(
        originals.map((table) => tableCorners(table, sizeOf(table))),
        [
          ...tables.map((table) => tableCorners(table, sizeOf(table))),
          ...whole.zones.map(zoneCorners),
        ],
        Math.min(...originals.map((table) => sizeOf(table).depthMm)),
        hall,
      );
      const held = clampMove(originals, by, hall);
      const next = [...tables];
      for (const table of originals) {
        tally(asked, table.sectionId);
        const number = table.sectionId === null ? null : numberFor(next, table.sectionId);
        if (table.sectionId !== null && number === null) continue;
        tally(placed, table.sectionId);
        const id = newId();
        copies.push(id);
        next.push({
          ...table,
          id,
          number,
          xMm: roundMm(table.xMm + held.dxMm),
          yMm: roundMm(table.yMm + held.dyMm),
        });
      }
      return copies.length ? next : tables;
    });
    noteHeldBack(asked, placed);
    return copies;
  }

  function moveEach(ids: readonly string[], movesOf: (boxes: Bounds[]) => MoveMm[]) {
    const named = new Set(ids);
    change((tables, whole) => {
      const own = tables.filter((table) => named.has(table.id));
      const moves = movesOf(own.map((table) => tableBounds(table, sizeOf(table))));
      const hall = hallOf(whole);
      const placed = new Map(
        own.map((table, index) => {
          const at = clampToHall(
            {
              xMm: roundMm(table.xMm + moves[index].dxMm),
              yMm: roundMm(table.yMm + moves[index].dyMm),
            },
            hall,
          );
          return [table.id, at] as const;
        }),
      );
      if (own.every((table) => sameSpot(table, placed.get(table.id)!))) return tables;
      return tables.map((table) => {
        const at = placed.get(table.id);
        return at && !sameSpot(table, at) ? { ...table, ...at } : table;
      });
    });
  }

  function align(ids: readonly string[], how: Alignment) {
    moveEach(ids, (boxes) => alignMoves(boxes, how));
  }

  function distribute(ids: readonly string[], axis: 'across' | 'down') {
    moveEach(ids, (boxes) => spreadMoves(boxes, axis));
  }

  function ownNumbers(own: readonly FloorplanTable[]): number[] {
    const held = own
      .map((table) => table.number)
      .filter((number): number is number => number !== null);
    const taken = new Set(held);
    for (let next = 1; held.length < own.length; next += 1) {
      if (!taken.has(next)) held.push(next);
    }
    return held.sort((a, b) => a - b);
  }

  function renumber(sectionId: string) {
    if (seatsSettled()) return;
    change((tables) => {
      const own = tables.filter((table) => table.sectionId === sectionId);
      const order = readingOrder(own, (table) => sizeOf(table).depthMm);
      const dealt = following() ? ownNumbers(own) : own.map((_, index) => index + 1);
      const numbers = new Map(order.map((table, index) => [table.id, dealt[index]]));
      if (own.every((table) => table.number === numbers.get(table.id))) return tables;
      return tables.map((table) => {
        const number = numbers.get(table.id);
        return number === undefined || number === table.number ? table : { ...table, number };
      });
    });
  }

  function setSectionStyle(sectionId: string, style: { color?: number; labelAt?: PointMm | null }) {
    alter((from, whole) => {
      const held = from.sectionStyles.find((one) => one.sectionId === sectionId);
      const drawn = () =>
        sectionColors(options.sectionIds?.() ?? [sectionId], from.sectionStyles).get(sectionId) ??
        1;
      const labelAt =
        style.labelAt === undefined
          ? (held?.labelAt ?? null)
          : style.labelAt && roundedPoint(clampToHall(style.labelAt, hallOf(whole)));
      const next: SectionStyle = {
        sectionId,
        color: style.color ?? held?.color ?? drawn(),
        labelAt,
      };
      if (
        held &&
        held.color === next.color &&
        held.labelAt?.xMm === next.labelAt?.xMm &&
        held.labelAt?.yMm === next.labelAt?.yMm
      ) {
        return {};
      }
      return {
        sectionStyles: held
          ? from.sectionStyles.map((one) => (one === held ? next : one))
          : [...from.sectionStyles, next],
      };
    });
  }

  function addZone(box: Bounds, label = '', rotation = 0): string | null {
    const id = newId();
    const turn = roundTurn(rotation);
    let added = false;
    alter((from, whole) => {
      const held = heldInHall(
        {
          xMm: box.left,
          yMm: box.top,
          widthMm: box.right - box.left,
          depthMm: box.bottom - box.top,
          rotation: turn,
        },
        hallOf(whole),
      );
      if (
        from.zones.length >= MAX_ZONES ||
        held.widthMm < MIN_ZONE_SIDE_MM ||
        held.depthMm < MIN_ZONE_SIDE_MM
      ) {
        return {};
      }
      added = true;
      return {
        zones: [
          ...from.zones,
          {
            id,
            label: label.trim(),
            xMm: roundMm(held.xMm),
            yMm: roundMm(held.yMm),
            widthMm: roundMm(held.widthMm),
            depthMm: roundMm(held.depthMm),
            ...(turn ? { rotation: turn } : {}),
          },
        ],
      };
    });
    return added ? id : null;
  }

  function setZoneLabel(id: string, label: string) {
    const named = label.trim();
    alter((from) => {
      const zone = from.zones.find((one) => one.id === id);
      if (!zone || zone.label === named) return {};
      return { zones: from.zones.map((one) => (one === zone ? { ...one, label: named } : one)) };
    });
  }

  function removeZone(id: string) {
    alter((from) => {
      const left = from.zones.filter((one) => one.id !== id);
      return left.length === from.zones.length ? {} : { zones: left };
    });
  }

  function begin() {
    if (layout.value && !gesture) gesture = { found: stepOf(layout.value), from: null };
  }

  function end() {
    const held = gesture;
    gesture = null;
    pickedUp.value = [];
    const now = layout.value;
    if (!held || !now) return false;
    const same =
      sameStep(stepOf(now), held.found) || (held.from !== null && sameStep(stepOf(now), held.from));
    if (same) layout.value = { ...now, ...held.found };
    else step(held.found);
    return !same;
  }

  function cancel() {
    const held = gesture;
    gesture = null;
    pickedUp.value = [];
    if (held && layout.value) layout.value = { ...layout.value, ...held.found };
  }

  function pickUp(ids: readonly string[]): boolean {
    const now = layout.value;
    if (!now || gesture) return false;
    const named = new Set(ids);
    const own = now.tables.filter((table) => named.has(table.id)).map((table) => table.id);
    if (!own.length) return false;
    gesture = { found: stepOf(now), from: null, carried: true };
    pickedUp.value = own;
    return true;
  }

  function drop(): boolean {
    const held = gesture;
    if (!held?.carried || !layout.value) return false;
    const ids = new Set(pickedUp.value);
    change((tables, whole) => pushedOff(tables, ids, whole));
    const now = layout.value;
    const before = new Map(held.found.tables.map((table) => [table.id, table]));
    const carried = new Set(pickedUp.value);
    const moved = now.tables.some((table) => {
      const was = before.get(table.id);
      return (
        carried.has(table.id) &&
        (!was || was.xMm !== table.xMm || was.yMm !== table.yMm || was.rotation !== table.rotation)
      );
    });
    if (!moved) {
      cancel();
      return false;
    }
    end();
    return true;
  }

  function putBack() {
    if (gesture?.carried) cancel();
  }

  function typed(step: Step): boolean {
    const types = options.tableTypes?.();
    if (!types) return true;
    const ids = new Set(types.map((type) => type.id));
    return step.tables.every((table) => ids.has(table.tableTypeId));
  }

  function forgetUntyped() {
    if (!undone.value.every(typed)) undone.value = undone.value.filter(typed);
    if (!redone.value.every(typed)) redone.value = redone.value.filter(typed);
  }

  function undo() {
    forgetUntyped();
    const now = layout.value;
    const last = undone.value.at(-1);
    if (!now || !last || gesture) return;
    undone.value = undone.value.slice(0, -1);
    redone.value = [...redone.value, stepOf(now)];
    layout.value = { ...now, ...last };
    keepSelection();
    touch();
  }

  function redo() {
    forgetUntyped();
    const now = layout.value;
    const next = redone.value.at(-1);
    if (!now || !next || gesture) return;
    redone.value = redone.value.slice(0, -1);
    undone.value = [...undone.value, stepOf(now)].slice(-UNDO_STEPS);
    layout.value = { ...now, ...next };
    keepSelection();
    touch();
  }

  return {
    layout,
    selection,
    saveState,
    saveMessage,
    canUndo: computed(() => undone.value.some(typed)),
    canRedo: computed(() => redone.value.some(typed)),
    select: (ids) => {
      selection.value = [...ids];
    },
    pickedUp,
    pickUp,
    drop,
    putBack,
    adopt,
    reload: take,
    write,
    addTables,
    moveTables,
    turnTables,
    removeTables,
    setSection,
    setNumber,
    heldBack,
    setType,
    duplicate,
    align,
    distribute,
    renumber,
    setSectionStyle,
    addZone,
    setZoneLabel,
    removeZone,
    begin,
    end,
    cancel,
    undo,
    redo,
    forgetUndo: () => {
      undone.value = [];
      redone.value = [];
    },
    retry: autosave.retry,
    flush: autosave.flush,
    pending: () => autosave.unsaved.value,
    sendOnUnload,
  };
}

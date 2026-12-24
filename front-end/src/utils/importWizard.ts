import { IGNORE_VALUE } from '@/utils/valueFixes';
import { MarketPhase } from '@/assets/types/datatypes';

export const NEEDS_A_FIELD = '__needs_a_field__';

export interface ImportTarget {
  key: string;
  label: string;
  required: boolean;
  kind: 'identity' | 'essential' | 'custom' | 'meta';
}

export interface ColumnGroup {
  stem: string;
  columns: number[];
  options: string[];
}

export interface UnmatchedValue {
  target: string;
  targetLabel: string;
  value: string;
  rows: number;
  offered: string[];
}

export interface DecidedValue extends UnmatchedValue {
  choice: string | null;
}

export interface PreviewRow {
  row: number;
  email: string;
  formData: Record<string, unknown> | null;
  reason?: string;
}

export interface RefusedRow {
  row: number;
  email: string;
  error: string;
}

export interface ImportRepeat {
  row: number;
  email: string;
  latestRow: number;
}

export interface ImportFile {
  name: string;
  content: string;
}

export interface Inspection {
  headers: string[];
  sampleValues: string[][];
  rowCount: number;
  targets: ImportTarget[];
  groups: ColumnGroup[];
  hasSavedMapping: boolean;
  savedMappingFrom: 'start' | 'import';
  ordersBySubmittedAt: boolean;
  commaBearingTargets: ReadonlySet<string>;
  restoredMissing: Array<{ target: string; missingHeaders: string[] }>;
  newHeaders: string[];
  restoredTargets: ReadonlySet<string>;
  startedResolutions: Record<string, Record<string, string>>;
}

export interface ImportMapping {
  columnTarget: Record<number, string>;
  groupTarget: Record<string, string>;
  splitStems: ReadonlySet<string>;
  resolutions: Record<string, Record<string, string>>;
}

export interface DryRun {
  unmatched: UnmatchedValue[];
  decided: DecidedValue[];
  validRows: number;
  failures: RefusedRow[];
  newRows: number;
  updatedRows: number;
  unchangedRows: number;
  keptVerdicts: number;
  samples: PreviewRow[];
  rejected: PreviewRow[];
  absentApplications: number;
  absentEmails: string[];
  returningToReview: number;
  returningEmails: string[];
  repeats: ImportRepeat[];
}

export interface ImportResult {
  created: number;
  updated: number;
  unchanged: number;
  rejectedByRules: number;
  failures: RefusedRow[];
  repeats: ImportRepeat[];
  importedFirst: boolean;
  enteredReview: boolean;
}

interface OnFile {
  file: ImportFile;
  inspection: Inspection;
  mapping: ImportMapping;
}

type PreviewStep = OnFile & {
  kind: 'preview';
  values: DryRun;
  refusal: string;
  reviewersRefusal: string;
};

export type ImportStep =
  | { kind: 'upload'; reading: ImportFile | null; refusal: string }
  | (OnFile & { kind: 'mapping'; values: DryRun | null; reading: boolean; refusal: string })
  | (OnFile & { kind: 'values'; values: DryRun | null })
  | PreviewStep
  | { kind: 'importing'; from: PreviewStep }
  | { kind: 'done'; fileName: string; result: ImportResult };

export interface ImportWizard {
  step: ImportStep;
  token: number;
}

export type MappingEdit =
  | { kind: 'map'; column: number; target: string }
  | { kind: 'mapGroup'; stem: string; target: string }
  | { kind: 'split'; stem: string }
  | { kind: 'resolve'; target: string; value: string; choice: string };

export type ImportEvent =
  | { kind: 'choose'; file: ImportFile }
  | { kind: 'unreadable'; sentence: string }
  | {
      kind: 'inspected';
      token: number;
      inspection: Inspection;
      mapping: ImportMapping;
      values: DryRun | null;
    }
  | MappingEdit
  | { kind: 'check' }
  | { kind: 'checked'; token: number; values: DryRun }
  | { kind: 'reread' }
  | {
      kind: 'reinspected';
      token: number;
      inspection: Inspection;
      mapping: ImportMapping;
      values: DryRun | null;
    }
  | { kind: 'back' }
  | { kind: 'confirm' }
  | { kind: 'imported'; token: number; result: ImportResult }
  | { kind: 'reviewersRefused'; token: number; sentence: string }
  | { kind: 'refused'; token: number; sentence: string }
  | { kind: 'reset' };

export const START: ImportWizard = {
  step: { kind: 'upload', reading: null, refusal: '' },
  token: 0,
};

export function mayGoBack(step: ImportStep): boolean {
  return (step.kind === 'mapping' && !step.reading) || step.kind === 'preview';
}

export function mayCheck(step: ImportStep): boolean {
  return step.kind === 'mapping' && !step.reading;
}

export function mayConfirm(step: ImportStep): boolean {
  return step.kind === 'preview' && step.values.validRows > 0;
}

export function asksBeforeLeaving(step: ImportStep): boolean {
  return step.kind === 'mapping' || step.kind === 'values' || step.kind === 'preview';
}

export function importStep(wizard: ImportWizard, event: ImportEvent): ImportWizard {
  if ('token' in event && event.token !== wizard.token) return wizard;
  if (event.kind === 'reset') return { step: START.step, token: wizard.token + 1 };
  const next = nextStep(wizard.step, event);
  if (next === null) return wizard;
  return { step: next.step, token: next.moves ? wizard.token + 1 : wizard.token };
}

function nextStep(
  step: ImportStep,
  event: ImportEvent,
): { step: ImportStep; moves: boolean } | null {
  const to = (next: ImportStep, moves = next.kind !== step.kind) => ({ step: next, moves });
  switch (step.kind) {
    case 'upload':
      if (event.kind === 'choose' && !step.reading)
        return to({ kind: 'upload', reading: event.file, refusal: '' }, true);
      if (event.kind === 'unreadable' && !step.reading)
        return to({ ...step, refusal: event.sentence });
      if (event.kind === 'inspected' && step.reading)
        return to({
          kind: 'mapping',
          file: step.reading,
          inspection: event.inspection,
          mapping: event.mapping,
          values: event.values,
          reading: false,
          refusal: '',
        });
      if (event.kind === 'refused' && step.reading)
        return to({ kind: 'upload', reading: null, refusal: event.sentence });
      return null;

    case 'mapping':
      if (isEdit(event)) return to({ ...step, mapping: edited(step.mapping, event) });
      if (step.reading) {
        if (event.kind === 'reinspected')
          return to({
            ...step,
            inspection: event.inspection,
            mapping: keepDecisions(event.mapping, step.mapping, event.inspection),
            values: event.values,
            reading: false,
          });
        if (event.kind === 'refused')
          return to({ ...step, reading: false, refusal: event.sentence });
        return null;
      }
      if (event.kind === 'check')
        return to({
          kind: 'values',
          file: step.file,
          inspection: step.inspection,
          mapping: step.mapping,
          values: step.values,
        });
      if (event.kind === 'refused') return to({ ...step, refusal: event.sentence });
      if (event.kind === 'reread') return to({ ...step, reading: true, refusal: '' }, true);
      if (event.kind === 'back') return to(START.step);
      return null;

    case 'values': {
      const onMapping = (
        values: DryRun | null,
        refusal: string,
        mapping = step.mapping,
      ): ImportStep => ({
        kind: 'mapping',
        file: step.file,
        inspection: step.inspection,
        mapping,
        values,
        reading: false,
        refusal,
      });
      if (isEdit(event)) return to(onMapping(step.values, '', edited(step.mapping, event)));
      if (event.kind === 'checked') {
        if (event.values.unmatched.length) return to(onMapping(event.values, ''));
        return to({
          kind: 'preview',
          file: step.file,
          inspection: step.inspection,
          mapping: step.mapping,
          values: event.values,
          refusal: '',
          reviewersRefusal: '',
        });
      }
      if (event.kind === 'refused') return to(onMapping(step.values, event.sentence));
      return null;
    }

    case 'preview':
      if (event.kind === 'back')
        return to({
          kind: 'mapping',
          file: step.file,
          inspection: step.inspection,
          mapping: step.mapping,
          values: step.values,
          reading: false,
          refusal: '',
        });
      if (event.kind === 'confirm' && mayConfirm(step))
        return to({ kind: 'importing', from: { ...step, refusal: '', reviewersRefusal: '' } });
      return null;

    case 'importing':
      if (event.kind === 'imported')
        return to({ kind: 'done', fileName: step.from.file.name, result: event.result });
      if (event.kind === 'refused') return to({ ...step.from, refusal: event.sentence });
      if (event.kind === 'reviewersRefused')
        return to({ ...step.from, reviewersRefusal: event.sentence });
      return null;

    case 'done':
      return null;
  }
}

function isEdit(event: ImportEvent): event is MappingEdit {
  return (
    event.kind === 'map' ||
    event.kind === 'mapGroup' ||
    event.kind === 'split' ||
    event.kind === 'resolve'
  );
}

function edited(mapping: ImportMapping, edit: MappingEdit): ImportMapping {
  switch (edit.kind) {
    case 'map':
      return { ...mapping, columnTarget: { ...mapping.columnTarget, [edit.column]: edit.target } };
    case 'mapGroup':
      return { ...mapping, groupTarget: { ...mapping.groupTarget, [edit.stem]: edit.target } };
    case 'split': {
      const groupTarget = { ...mapping.groupTarget };
      delete groupTarget[edit.stem];
      return { ...mapping, groupTarget, splitStems: new Set([...mapping.splitStems, edit.stem]) };
    }
    case 'resolve':
      return {
        ...mapping,
        resolutions: {
          ...mapping.resolutions,
          [edit.target]: { ...(mapping.resolutions[edit.target] ?? {}), [edit.value]: edit.choice },
        },
      };
  }
}

export function keepDecisions(
  fresh: ImportMapping,
  kept: ImportMapping,
  inspection: Inspection,
): ImportMapping {
  const columnTarget = { ...fresh.columnTarget };
  for (const [index, target] of Object.entries(kept.columnTarget)) {
    if (target) columnTarget[Number(index)] = target;
  }
  const stems = new Set(inspection.groups.map((group) => group.stem));
  const splitStems = new Set([
    ...fresh.splitStems,
    ...[...kept.splitStems].filter((stem) => stems.has(stem)),
  ]);
  const groupTarget = { ...fresh.groupTarget, ...kept.groupTarget };
  for (const stem of splitStems) delete groupTarget[stem];
  return { columnTarget, groupTarget, splitStems, resolutions: { ...kept.resolutions } };
}

export interface InspectAnswer {
  headers?: string[];
  sampleValues?: string[][];
  rowCount?: number;
  targets?: ImportTarget[];
  groups?: ColumnGroup[];
  suggestedMapping?: Record<string, number>;
  restoredMapping?: Record<string, number[]>;
  restoredResolutions?: Record<string, Record<string, string | null>>;
  restoredTargetsMissingColumns?: Array<{ target: string; missingHeaders: string[] }>;
  newHeaders?: string[];
  hasSavedMapping?: boolean;
  savedMappingFrom?: string;
  ordersBySubmittedAt?: boolean;
  commaBearingTargets?: string[];
}

export function inspectionFrom(data: InspectAnswer | null | undefined): {
  inspection: Inspection;
  mapping: ImportMapping;
} {
  const answer = data ?? {};
  const headers: string[] = answer.headers ?? [];
  const groups: ColumnGroup[] = answer.groups ?? [];
  const restoredMapping = answer.restoredMapping ?? {};

  const columnTarget: Record<number, string> = {};
  headers.forEach((_header, index) => {
    columnTarget[index] = '';
  });
  const groupTarget: Record<string, string> = Object.fromEntries(
    groups.map((group) => [group.stem, '']),
  );
  for (const [key, index] of Object.entries(answer.suggestedMapping ?? {})) {
    columnTarget[Number(index)] = key;
  }
  const groupByFirstColumn = new Map(groups.map((group) => [group.columns[0], group]));
  for (const [key, indexes] of Object.entries(restoredMapping)) {
    const group = groupByFirstColumn.get(indexes[0]);
    if (group && group.columns.length === indexes.length) groupTarget[group.stem] = key;
    else columnTarget[indexes[0]] = key;
  }
  const resolutions: Record<string, Record<string, string>> = Object.fromEntries(
    Object.entries(answer.restoredResolutions ?? {}).map(([target, byValue]) => [
      target,
      Object.fromEntries(
        Object.entries(byValue).map(([value, choice]) => [value, choice ?? IGNORE_VALUE]),
      ),
    ]),
  );

  return {
    inspection: {
      headers,
      sampleValues: answer.sampleValues ?? [],
      rowCount: answer.rowCount ?? 0,
      targets: answer.targets ?? [],
      groups,
      hasSavedMapping: answer.hasSavedMapping === true,
      savedMappingFrom: answer.savedMappingFrom === 'start' ? 'start' : 'import',
      ordersBySubmittedAt: answer.ordersBySubmittedAt === true,
      commaBearingTargets: new Set(answer.commaBearingTargets ?? []),
      restoredMissing: answer.restoredTargetsMissingColumns ?? [],
      newHeaders: answer.newHeaders ?? [],
      restoredTargets: new Set(Object.keys(restoredMapping)),
      startedResolutions: resolutions,
    },
    mapping: { columnTarget, groupTarget, splitStems: new Set(), resolutions },
  };
}

export function restoresAMapping(inspection: Inspection): boolean {
  return inspection.restoredTargets.size > 0;
}

export function dryRunFrom(data: Partial<DryRun> | null | undefined): DryRun {
  const answer = data ?? {};
  return {
    unmatched: answer.unmatched ?? [],
    decided: answer.decided ?? [],
    validRows: answer.validRows ?? 0,
    failures: answer.failures ?? [],
    newRows: answer.newRows ?? 0,
    updatedRows: answer.updatedRows ?? 0,
    unchangedRows: answer.unchangedRows ?? 0,
    keptVerdicts: answer.keptVerdicts ?? 0,
    samples: answer.samples ?? [],
    rejected: answer.rejected ?? [],
    absentApplications: answer.absentApplications ?? 0,
    absentEmails: answer.absentEmails ?? [],
    returningToReview: answer.returningToReview ?? 0,
    returningEmails: answer.returningEmails ?? [],
    repeats: answer.repeats ?? [],
  };
}

export function resultFrom(
  data:
    | (Partial<Omit<ImportResult, 'importedFirst' | 'enteredReview'>> & { phase?: string })
    | null
    | undefined,
  first: boolean,
): ImportResult {
  const answer = data ?? {};
  return {
    created: answer.created ?? 0,
    updated: answer.updated ?? 0,
    unchanged: answer.unchanged ?? 0,
    rejectedByRules: answer.rejectedByRules ?? 0,
    failures: answer.failures ?? [],
    repeats: answer.repeats ?? [],
    importedFirst: first,
    enteredReview: first && answer.phase === MarketPhase.Applications,
  };
}

export function activeGroups(inspection: Inspection, mapping: ImportMapping): ColumnGroup[] {
  return inspection.groups.filter((group) => !mapping.splitStems.has(group.stem));
}

export function mappingBody(
  inspection: Inspection,
  mapping: ImportMapping,
): Record<string, number | number[]> {
  const grids = activeGroups(inspection, mapping);
  const grouped = new Set(grids.flatMap((group) => group.columns));
  const body: Record<string, number | number[]> = {};
  for (const [index, key] of Object.entries(mapping.columnTarget)) {
    if (!key || key === NEEDS_A_FIELD) continue;
    if (!grouped.has(Number(index))) body[key] = Number(index);
  }
  for (const group of grids) {
    const key = mapping.groupTarget[group.stem];
    if (key) body[key] = group.columns;
  }
  return body;
}

export function resolutionsBody(
  mapping: ImportMapping,
): Record<string, Record<string, string | null>> {
  const out: Record<string, Record<string, string | null>> = {};
  for (const [target, byValue] of Object.entries(mapping.resolutions)) {
    out[target] = {};
    for (const [value, choice] of Object.entries(byValue)) {
      if (choice !== '') out[target][value] = choice === IGNORE_VALUE ? null : choice;
    }
  }
  return out;
}

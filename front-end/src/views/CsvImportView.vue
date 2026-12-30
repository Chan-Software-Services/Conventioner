<script setup lang="ts">
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { whoMayTake } from '@/utils/permissionTable';
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { marketPath } from '@/utils/market';
import { useRoute, useRouter } from 'vue-router';
import { useOpenMarket } from '@/utils/openMarket';
import { useUnsavedWork } from '@/utils/useUnsavedWork';
import MarketFrame from '@/components/MarketFrame.vue';
import FileDropZone from '@/components/FileDropZone.vue';
import { api, getApiErrorMessage } from '@/utils/api';
import { getFormattedDate, oneLine } from '@/utils/utils';
import { firstImportBlockers, importRefusal, takesNoImport } from '@/utils/importPhase';
import BlockerPanel from '@/components/BlockerPanel.vue';
import { IMPORT_FILE_TOO_LARGE, readCsvFile } from '@/utils/csvFile';
import AmendFormDialog from '@/components/application/AmendFormDialog.vue';
import ChoiceField from '@/components/ChoiceField.vue';
import type { PickerGroup, PickerOption } from '@/components/SearchPicker.vue';
import ValueFixes from '@/components/ValueFixes.vue';
import { IGNORE_VALUE } from '@/utils/valueFixes';
import {
  NEEDS_A_FIELD,
  START,
  activeGroups as activeGroupsOf,
  asksBeforeLeaving,
  dryRunFrom,
  importStep,
  inspectionFrom,
  keepDecisions,
  mappingBody,
  mayCheck,
  mayConfirm,
  mayGoBack,
  resolutionsBody,
  restoresAMapping,
  resultFrom,
  type ColumnGroup,
  type DecidedValue,
  type DryRun,
  type ImportEvent,
  type ImportFile,
  type ImportMapping,
  type ImportTarget,
  type ImportWizard,
  type Inspection,
  type PreviewRow,
  type UnmatchedValue,
} from '@/utils/importWizard';
import { EMPTY_ESSENTIAL_OPTIONS, applicantName } from '@/utils/essentialFields';
import {
  findsRejectedRow,
  findsReplacedRow,
  IMPORT_LIST_FIRST,
  previewHeadline as previewHeadlineText,
  previewMergeLine as previewMergeLineText,
  rejectedRowsWhy,
  writingRowCount,
} from '@/utils/importPreview';
import { reviewAnswers } from '@/utils/reviewQueue';
import ImportRowList, { type ImportRow } from '@/components/csvImport/ImportRowList.vue';
import ImportRefusedRows from '@/components/csvImport/ImportRefusedRows.vue';
import ListFrame from '@/components/ListFrame.vue';
import ReviewerPicker from '@/components/market/ReviewerPicker.vue';
import {
  chooseReviewers,
  reviewerAddresses,
  unableReviewers,
  sameTeam,
  teamToChange,
  unansweredWrite,
} from '@/utils/reviewTeam';
import {
  MarketPhase,
  type ApplicationForm,
  type EssentialFormOptions,
  type Market,
} from '@/assets/types/datatypes';
import {
  AVAILABLE_DATES_KEY,
  SECTION_RANKING_KEY,
  TABLE_TYPE_RANKING_KEY,
  TIER_PREFERENCE_KEY,
  UNASKABLE_ESSENTIAL_KEYS,
} from '@/utils/essentialFields';

const MULTI_VALUE_TARGETS = new Set<string>([
  AVAILABLE_DATES_KEY,
  TIER_PREFERENCE_KEY,
  SECTION_RANKING_KEY,
  TABLE_TYPE_RANKING_KEY,
]);

const SUBMITTED_AT_TARGET = 'submitted_at';

const router = useRouter();

const route = useRoute();
const marketId = computed(() => String(route.params.marketId ?? ''));
const { market, refresh: refreshMarket } = useOpenMarket(marketId);

const marketPhase = computed(() => String((market.value as { phase?: string })?.phase ?? ''));
const roleRefusal = computed(() => actionRefusal(market.value, MarketAction.ImportApplications));
const overturnedBy = computed(() =>
  whoMayTake(market.value?.permissionTable, MarketAction.ChangeVerdicts),
);
const phaseRefusal = computed(() => roleRefusal.value || importRefusal(market.value));
const firstImportWaitsOn = computed(() =>
  roleRefusal.value ? [] : firstImportBlockers(market.value),
);
const takingApplications = computed(() => Boolean(market.value) && !phaseRefusal.value);
const firstImport = computed(() => marketPhase.value === MarketPhase.Draft);

const wizard = shallowRef<ImportWizard>(START);
function dispatch(event: ImportEvent): boolean {
  const next = importStep(wizard.value, event);
  if (next === wizard.value) return false;
  wizard.value = next;
  return true;
}
const step = computed(() => wizard.value.step.kind);
const onFile = computed(() => {
  const at = wizard.value.step;
  if (at.kind === 'mapping' || at.kind === 'values' || at.kind === 'preview') return at;
  return at.kind === 'importing' ? at.from : null;
});
const previewStep = computed(() => {
  const at = wizard.value.step;
  if (at.kind === 'preview') return at;
  return at.kind === 'importing' ? at.from : null;
});
const onMapColumns = computed(() => step.value === 'mapping' || step.value === 'values');
const onPreview = computed(() => step.value === 'preview' || step.value === 'importing');
const result = computed(() =>
  wizard.value.step.kind === 'done' ? wizard.value.step.result : null,
);

const enteredReview = computed(() => result.value?.enteredReview ?? false);
const heading = computed(() =>
  (result.value ? !result.value.importedFirst : marketPhase.value === MarketPhase.Applications)
    ? 'Redo import'
    : 'Import responses',
);

const offersReviewers = computed(
  () => firstImport.value && mayTake(market.value, MarketAction.ChooseReviewers),
);
const reviewers = ref<string[]>([]);
watch(
  () => market.value?.id,
  () => {
    reviewers.value = teamToChange(market.value);
  },
  { immediate: true },
);
const reviewersError = computed(() =>
  wizard.value.step.kind === 'preview' ? wizard.value.step.reviewersRefusal : '',
);
const refused = computed(
  () => step.value === 'upload' && Boolean(marketId.value) && !takingApplications.value,
);

const refusalHeading = computed(() => {
  if (marketPhase.value === MarketPhase.Archived) return 'An archived market takes no imports';
  if (roleRefusal.value) return 'Importing into this market is not yours to do';
  if (takesNoImport(market.value)) return "Vendors apply on this market's page";
  return firstImport.value
    ? 'This market is not ready for its first import'
    : 'This market is not taking applications right now';
});

function leaveImport() {
  if (market.value?.id) router.push(marketPath(market.value.id, 'applications'));
  else router.push('/markets');
}
const holdsAMapping = computed(() => asksBeforeLeaving(wizard.value.step));
useUnsavedWork({
  unsaved: () => holdsAMapping.value,
  sentence:
    'Nothing from this file is imported yet. Leaving drops the column mapping and every value you settled.',
});
const error = computed(() => {
  if (!marketId.value) return 'No market is open. Open a market first, then import into it.';
  const at = wizard.value.step;
  return at.kind === 'upload' || at.kind === 'mapping' || at.kind === 'preview' ? at.refusal : '';
});
const previewRefusal = ref<HTMLElement | null>(null);
watch(error, async (words) => {
  if (!words || !onPreview.value) return;
  await nextTick();
  previewRefusal.value?.scrollIntoView({ block: 'nearest', inline: 'start' });
});
const fileName = computed(() => {
  const at = wizard.value.step;
  if (at.kind === 'upload') return at.reading?.name ?? '';
  if (at.kind === 'done') return at.fileName;
  return onFile.value?.file.name ?? '';
});
const readingFile = computed(
  () => wizard.value.step.kind === 'upload' && wizard.value.step.reading !== null,
);

const NO_INSPECTION: Inspection = inspectionFrom({}).inspection;
const NO_MAPPING: ImportMapping = inspectionFrom({}).mapping;
const NO_VALUES: DryRun = dryRunFrom({});
const inspection = computed(() => onFile.value?.inspection ?? NO_INSPECTION);
const mapping = computed(() => onFile.value?.mapping ?? NO_MAPPING);
const dryRun = computed<DryRun>(() => onFile.value?.values ?? NO_VALUES);

const headers = computed(() => inspection.value.headers);
const sampleValues = computed(() => inspection.value.sampleValues);
const rowCount = computed(() => inspection.value.rowCount);
const targets = computed<ImportTarget[]>(() => inspection.value.targets);
const restoredTargets = computed(() => inspection.value.restoredTargets);
const restoredMissing = computed(() => inspection.value.restoredMissing);
const newHeaders = computed(() => inspection.value.newHeaders);
const hasSavedMapping = computed(() => inspection.value.hasSavedMapping);
const savedMappingFrom = computed(() => inspection.value.savedMappingFrom);
const ordersBySubmittedAt = computed(() => inspection.value.ordersBySubmittedAt);
const commaBearingTargets = computed(() => inspection.value.commaBearingTargets);
const startedResolutions = computed(() => inspection.value.startedResolutions);
const columnTarget = computed(() => mapping.value.columnTarget);
const groupTarget = computed(() => mapping.value.groupTarget);
const resolutions = computed(() => mapping.value.resolutions);

const unmatched = computed<UnmatchedValue[]>(() => dryRun.value.unmatched);
const decided = computed<DecidedValue[]>(() => dryRun.value.decided);
const validRows = computed(() => dryRun.value.validRows);
const previewFailures = computed(() => dryRun.value.failures);
const newRows = computed(() => dryRun.value.newRows);
const updatedRows = computed(() => dryRun.value.updatedRows);
const unchangedRows = computed(() => dryRun.value.unchangedRows);
const keptVerdicts = computed(() => dryRun.value.keptVerdicts);
const absentApplications = computed(() => dryRun.value.absentApplications);
const absentEmails = computed(() => dryRun.value.absentEmails);
const returningToReview = computed(() => dryRun.value.returningToReview);
const returningEmails = computed(() => dryRun.value.returningEmails);
const repeats = computed(() => result.value?.repeats ?? dryRun.value.repeats);

const created = computed(() => result.value?.created ?? 0);
const updated = computed(() => result.value?.updated ?? 0);
const unchanged = computed(() => result.value?.unchanged ?? 0);
const rejectedByRules = computed(() => result.value?.rejectedByRules ?? 0);
const failures = computed(() => result.value?.failures ?? []);

const writingRows = computed(() =>
  writingRowCount({
    validRows: validRows.value,
    newRows: newRows.value,
    updatedRows: updatedRows.value,
    unchangedRows: unchangedRows.value,
  }),
);

const previewHeadline = computed(() =>
  previewHeadlineText({
    rowCount: rowCount.value,
    validRows: validRows.value,
    newRows: newRows.value,
    updatedRows: updatedRows.value,
    unchangedRows: unchangedRows.value,
    keptVerdicts: keptVerdicts.value,
    rejected: previewRejected.value.length,
  }),
);
const previewMergeLine = computed(() =>
  previewMergeLineText({
    newRows: newRows.value,
    updatedRows: updatedRows.value,
    unchangedRows: unchangedRows.value,
    keptVerdicts: keptVerdicts.value,
    rejected: previewRejected.value.length,
  }),
);

const activeGroups = computed(() => activeGroupsOf(inspection.value, mapping.value));
const groupedColumns = computed(
  () => new Set(activeGroups.value.flatMap((group) => group.columns)),
);

const ledgerRows = computed(() => {
  const byFirstColumn = new Map(activeGroups.value.map((g) => [g.columns[0], g]));
  const rows: Array<{ kind: 'group'; group: ColumnGroup } | { kind: 'column'; index: number }> = [];
  headers.value.forEach((_header, index) => {
    const group = byFirstColumn.get(index);
    if (group) {
      rows.push({ kind: 'group', group });
    } else if (!groupedColumns.value.has(index)) {
      rows.push({ kind: 'column', index });
    }
  });
  return rows;
});

const datesFromTierGrid = computed(() =>
  activeGroups.value.find((g) => groupTarget.value[g.stem] === TIER_PREFERENCE_KEY),
);

const requiredTargets = computed(() => targets.value.filter((t) => t.required));
const mappedKeys = computed(() => {
  const keys = new Set(
    [
      ...Object.entries(columnTarget.value)
        .filter(([index]) => !groupedColumns.value.has(Number(index)))
        .map(([, key]) => key)
        .filter((key) => key !== NEEDS_A_FIELD),
      ...activeGroups.value.map((g) => groupTarget.value[g.stem]),
    ].filter(Boolean),
  );
  if (datesFromTierGrid.value) keys.add(AVAILABLE_DATES_KEY);
  return keys;
});

function shapeLabel(group: ColumnGroup): string {
  const target = groupTarget.value[group.stem];
  const perDay = target === TIER_PREFERENCE_KEY || target === AVAILABLE_DATES_KEY;
  return `${group.columns.length} columns · one per ${perDay ? 'day' : 'option'}`;
}

function singleShapeLabel(index: number): string {
  const key = columnTarget.value[index];
  return key && MULTI_VALUE_TARGETS.has(key) ? '1 column · values split on commas' : '';
}

function unmatchedFor(key: string | undefined): UnmatchedValue[] {
  if (!key) return [];
  return unmatched.value.filter((entry) => entry.target === key);
}

function decidedFor(key: string | undefined): (DecidedValue & { decidedBy?: string })[] {
  if (!key) return [];
  return decided.value
    .filter((entry) => entry.target === key)
    .map((entry) => ({ ...entry, decidedBy: decidedByStart(entry.target, entry.value) }));
}

function decidedByStart(target: string, value: string): string | undefined {
  if (savedMappingFrom.value !== 'start') return undefined;
  const started = startedResolutions.value[target]?.[value];
  if (started === undefined || resolutionFor(target, value) !== started) return undefined;
  return started === IGNORE_VALUE
    ? 'set aside when your form was started'
    : 'decided when your form was started';
}

function isRestored(key: string | undefined): boolean {
  return !!key && restoredTargets.value.has(key);
}

const restoredBadge = computed(() =>
  savedMappingFrom.value === 'start'
    ? 'mapped when your form was started'
    : 'restored from last import',
);

function offeredLabel(target: string, value: string): string {
  const day = target === AVAILABLE_DATES_KEY || target === TIER_PREFERENCE_KEY;
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(value)) return getFormattedDate(value) ?? value;
  return value;
}

function cannotSplitReliably(key: string | undefined): boolean {
  return !!key && commaBearingTargets.value.has(key);
}

function labelForTarget(key: string): string {
  return targets.value.find((t) => t.key === key)?.label ?? key;
}

type TargetSource =
  { kind: 'group'; group: ColumnGroup } | { kind: 'column'; index: number } | { kind: 'none' };

function sourceFor(key: string): TargetSource {
  const group = activeGroups.value.find((g) => groupTarget.value[g.stem] === key);
  if (group) return { kind: 'group', group };
  const index = Object.entries(columnTarget.value).find(
    ([column, k]) => k === key && !groupedColumns.value.has(Number(column)),
  )?.[0];
  if (index !== undefined) return { kind: 'column', index: Number(index) };
  const tiers = key === AVAILABLE_DATES_KEY ? datesFromTierGrid.value : undefined;
  return tiers ? { kind: 'group', group: tiers } : { kind: 'none' };
}

function sourceLabelFor(key: string): string {
  const source = sourceFor(key);
  if (source.kind === 'group') {
    return `${source.group.stem} (${source.group.columns.length} columns)`;
  }
  return source.kind === 'column' ? (headers.value[source.index] ?? '') : '';
}

const previewSamples = computed<PreviewRow[]>(() => dryRun.value.samples);

const sampleApplications = computed(() => previewRows(previewSamples.value));

const previewRejected = computed<PreviewRow[]>(() => dryRun.value.rejected);

const rejectedApplications = computed(() => previewRows(previewRejected.value));

function previewRows(rows: PreviewRow[]): ImportRow[] {
  const held = market.value as Market | null;
  return rows
    .filter((row) => row.formData)
    .map((row) => ({
      row: row.row,
      email: row.email,
      name: applicantName(row.formData),
      reason: row.reason,
      ...reviewAnswers(
        { formData: row.formData ?? {} },
        held?.applicationForm,
        held?.reviewHighlights ?? [],
      ),
    }));
}

function isNewHeader(index: number): boolean {
  return newHeaders.value.includes((headers.value[index] ?? '').trim());
}

function resolutionFor(target: string, value: string): string {
  return resolutions.value[target]?.[value] ?? '';
}

function setResolution(target: string, value: string, choice: string) {
  dispatch({ kind: 'resolve', target, value, choice });
}

const unresolvedCount = computed(
  () => unmatched.value.filter((e) => resolutionFor(e.target, e.value) === '').length,
);

function splitGroup(stem: string) {
  dispatch({ kind: 'split', stem });
}
const unservedRequired = computed(() =>
  requiredTargets.value.filter((t) => !mappedKeys.value.has(t.key)),
);
const declarableUnasked = computed(() =>
  unservedRequired.value.filter((t) => UNASKABLE_ESSENTIAL_KEYS.includes(t.key)),
);

const canPreview = computed(() => unservedRequired.value.length === 0);

type LedgerRowId = { column: number; stem: null } | { column: null; stem: string };

function columnName(index: number): string {
  return oneLine(headers.value[index] ?? '') || `column ${index + 1}`;
}

const holders = computed(() => {
  const held = new Map<string, (LedgerRowId & { name: string })[]>();
  const hold = (key: string, holder: LedgerRowId & { name: string }) => {
    if (key) held.set(key, [...(held.get(key) ?? []), holder]);
  };
  for (const [index, key] of Object.entries(columnTarget.value)) {
    const column = Number(index);
    if (!groupedColumns.value.has(column)) {
      hold(key, { column, stem: null, name: columnName(column) });
    }
  }
  for (const [stem, key] of Object.entries(groupTarget.value)) {
    hold(key, { column: null, stem, name: oneLine(stem) });
  }
  return held;
});

function takenBy(key: string, row: LedgerRowId): string | undefined {
  return holders.value
    .get(key)
    ?.find((holder) => holder.column !== row.column || holder.stem !== row.stem)?.name;
}

const isEssentialTarget = (target: ImportTarget) =>
  target.kind === 'identity' || target.kind === 'essential' || target.key === SUBMITTED_AT_TARGET;
const essentialTargets = computed(() => targets.value.filter(isEssentialTarget));
const ownTargets = computed(() => targets.value.filter((target) => !isEssentialTarget(target)));

function mapsTo(row: LedgerRowId): PickerGroup[] {
  const option = (target: ImportTarget): PickerOption => {
    const holder = takenBy(target.key, row);
    return {
      value: target.key,
      label: `${target.label}${target.required ? ' *' : ''}`,
      detail: holder === undefined ? undefined : `Mapped from "${holder}"`,
      disabled: holder !== undefined,
    };
  };
  return [
    {
      label: 'Ignore',
      options:
        row.column === null
          ? [{ value: '', label: 'Ignore these columns' }]
          : [
              { value: '', label: 'Ignore this column' },
              { value: NEEDS_A_FIELD, label: 'This column has nowhere to go…' },
            ],
    },
    { label: 'Essential', options: essentialTargets.value.map(option) },
    { label: 'Your questions', options: ownTargets.value.map(option) },
  ];
}

const mapsToCount = computed(() => targets.value.length + 2);

async function acceptFile(file: File) {
  const read = await readCsvFile(file, IMPORT_FILE_TOO_LARGE);
  if ('error' in read) {
    dispatch({ kind: 'unreadable', sentence: read.error });
    return;
  }
  const chosen: ImportFile = { name: file.name, content: read.text };
  if (!dispatch({ kind: 'choose', file: chosen })) return;
  const token = wizard.value.token;
  let inspected: { inspection: Inspection; mapping: ImportMapping };
  try {
    inspected = await inspect(chosen);
  } catch (e) {
    dispatch({
      kind: 'refused',
      token,
      sentence: getApiErrorMessage(e, 'That file could not be read.'),
    });
    return;
  }
  if (!still(token)) return;
  const values = restoresAMapping(inspected.inspection)
    ? await valuesOrNothing(chosen, inspected.inspection, inspected.mapping)
    : null;
  dispatch({ kind: 'inspected', token, ...inspected, values });
}

const amendOpen = ref(false);
const amendFieldLabel = ref('');
const amendUnasked = ref('');
const amendForm = ref<ApplicationForm | null>(null);
const amendOptions = ref<EssentialFormOptions>(EMPTY_ESSENTIAL_OPTIONS);
const amendRevision = ref<number | null>(null);
const amendAvailability = computed(() =>
  market.value
    ? {
        available: !market.value.applicationFormLockReason,
        reason: market.value.applicationFormLockReason ?? null,
      }
    : null,
);

function still(token: number): boolean {
  return wizard.value.token === token;
}

async function readAmendForm(): Promise<boolean> {
  const token = wizard.value.token;
  try {
    const { data } = await api.get(`/markets/${marketId.value}/application-form`);
    if (!still(token)) return false;
    amendForm.value = (data?.application_form ?? null) as ApplicationForm | null;
    amendOptions.value = (data?.essential_options ??
      EMPTY_ESSENTIAL_OPTIONS) as EssentialFormOptions;
    amendRevision.value = data?.formRevision ?? null;
    return true;
  } catch (err) {
    dispatch({
      kind: 'refused',
      token,
      sentence: getApiErrorMessage(err, "Could not read this market's application form."),
    });
    return false;
  }
}

async function openAmend(options: { fieldLabel?: string; unasked?: string }) {
  if (!mayCheck(wizard.value.step)) return;
  amendFieldLabel.value = options.fieldLabel ?? '';
  amendUnasked.value = options.unasked ?? '';
  if (await readAmendForm()) amendOpen.value = true;
}

async function onAmended() {
  void refreshMarket();
  if (!dispatch({ kind: 'reread' })) return;
  const token = wizard.value.token;
  const file = onFile.value?.file;
  if (!file) return;
  let inspected: { inspection: Inspection; mapping: ImportMapping };
  try {
    inspected = await inspect(file);
  } catch (e) {
    dispatch({
      kind: 'refused',
      token,
      sentence: getApiErrorMessage(e, 'That file could not be read.'),
    });
    return;
  }
  if (!still(token)) return;
  const kept = keepDecisions(inspected.mapping, mapping.value, inspected.inspection);
  const values = await valuesOrNothing(file, inspected.inspection, kept);
  dispatch({ kind: 'reinspected', token, ...inspected, values });
}

async function inspect(file: ImportFile) {
  const { data } = await api.post(`/markets/${marketId.value}/applications/import/inspect`, {
    csvContent: file.content,
  });
  return inspectionFrom(data);
}

async function readValues(
  file: ImportFile,
  read: Inspection,
  decisions: ImportMapping,
): Promise<DryRun> {
  const { data } = await api.post(`/markets/${marketId.value}/applications/import/preview`, {
    csvContent: file.content,
    mapping: mappingBody(read, decisions),
    resolutions: resolutionsBody(decisions),
  });
  return dryRunFrom(data);
}

async function valuesOrNothing(
  file: ImportFile,
  read: Inspection,
  decisions: ImportMapping,
): Promise<DryRun | null> {
  try {
    return await readValues(file, read, decisions);
  } catch {
    return null;
  }
}

async function checkValues() {
  if (!dispatch({ kind: 'check' })) return;
  const token = wizard.value.token;
  const at = onFile.value;
  if (!at) return;
  try {
    const values = await readValues(at.file, at.inspection, at.mapping);
    dispatch({ kind: 'checked', token, values });
  } catch (e) {
    dispatch({
      kind: 'refused',
      token,
      sentence: getApiErrorMessage(e, 'That file could not be checked.'),
    });
  }
}

async function confirmImport() {
  const pressedOn = marketId.value;
  const first = firstImport.value;
  const offers = offersReviewers.value;
  if (!dispatch({ kind: 'confirm' })) return;
  const token = wizard.value.token;
  const at = previewStep.value;
  if (!at) return;
  if (offers) {
    try {
      await unansweredWrite(pressedOn)?.answer;
      if (still(token) && !sameTeam(reviewers.value, teamToChange(market.value))) {
        await chooseReviewers(pressedOn, reviewers.value);
        await refreshMarket();
      }
    } catch (err) {
      dispatch({
        kind: 'reviewersRefused',
        token,
        sentence: getApiErrorMessage(err, 'Could not save the reviewers.'),
      });
      return;
    }
    if (!still(token)) return;
  }
  try {
    const { data } = await api.post(`/markets/${marketId.value}/applications/import`, {
      csvContent: at.file.content,
      mapping: mappingBody(at.inspection, at.mapping),
      resolutions: resolutionsBody(at.mapping),
    });
    void refreshMarket();
    dispatch({ kind: 'imported', token, result: resultFrom(data, first) });
  } catch (e) {
    dispatch({
      kind: 'refused',
      token,
      sentence: getApiErrorMessage(e, 'The import could not be completed.'),
    });
  }
}

function samplesFor(index: number): string {
  const values = (sampleValues.value[index] ?? []).filter((value) => value.trim() !== '');
  return values.length ? values.join(' · ') : 'no values in the first rows';
}

onBeforeUnmount(() => {
  dispatch({ kind: 'reset' });
});
watch(marketId, () => {
  amendOpen.value = false;
  dispatch({ kind: 'reset' });
});
</script>

<template>
  <MarketFrame :market="market">
    <div class="import-view" data-testid="import-view">
      <header class="import-header">
        <div>
          <h2 data-testid="import-heading">{{ heading }}</h2>
          <p v-if="fileName" class="import-subtitle" data-testid="import-filename">
            {{ fileName }}
          </p>
        </div>
        <ol v-if="!refused" class="import-steps">
          <li :class="{ current: step === 'upload' }">1 Upload</li>
          <li :class="{ current: onMapColumns }">2 Map columns</li>
          <li :class="{ current: onPreview }">3 Preview</li>
          <li :class="{ current: step === 'done' }">4 Confirm</li>
        </ol>
      </header>

      <p v-if="error && !onPreview" class="import-error" role="alert" data-testid="import-error">
        {{ error }}
      </p>

      <section v-if="refused" class="import-panel" data-testid="import-wrong-phase">
        <h2>{{ refusalHeading }}</h2>
        <BlockerPanel
          v-if="market && firstImportWaitsOn.length"
          :blockers="firstImportWaitsOn"
          :market="market"
          heading="Before its first import, this market needs:"
        />
        <p v-else class="import-help">{{ phaseRefusal }}</p>
        <button type="button" class="button-secondary import-refusal-back" @click="leaveImport">
          Back to the market
        </button>
      </section>

      <section
        v-if="step === 'upload' && takingApplications"
        class="import-panel"
        data-testid="import-upload"
      >
        <h2>Choose the CSV your form produced</h2>
        <p v-if="market" class="import-help" data-testid="import-target-market">
          Importing into <strong>{{ market.name }}</strong>. Nothing is written until you confirm.
        </p>
        <p class="import-help" data-testid="import-what-it-does">
          {{
            firstImport
              ? 'Bring every response your Google Form collected. Once the import is written, the market enters Review.'
              : 'Bring your whole responses file again, the earlier responses with the new: new rows are added, changed rows are updated and the rest stay as they are. The market stays in Review.'
          }}
        </p>
        <FileDropZone
          accept=".csv,text/csv"
          label="Drop your CSV here, or choose a file"
          hint="Any form tool or spreadsheet that exports CSV will do. Every column comes across; you decide which ones mean something on the next step."
          :busy="readingFile"
          testid="import-drop-zone"
          input-testid="import-file-input"
          @file="acceptFile"
        />
      </section>

      <section v-if="onMapColumns" class="import-map" data-testid="import-map">
        <div class="import-ledger">
          <div v-if="hasSavedMapping" class="import-restored" data-testid="import-restored-banner">
            <strong v-if="savedMappingFrom === 'start'">
              Mapped when your form was started from this file.
            </strong>
            <strong v-else>Restored from your last import.</strong>
            <span v-if="restoredMissing.length" data-testid="import-restored-missing">
              <template v-for="(entry, position) in restoredMissing" :key="entry.target">
                {{ position ? '; ' : '' }}{{ labelForTarget(entry.target) }} lost
                {{ entry.missingHeaders.join(', ') }}
              </template>
              - map {{ restoredMissing.length === 1 ? 'it' : 'them' }} again.
            </span>
            <span v-if="newHeaders.length" data-testid="import-restored-new">
              {{ newHeaders.length }} column{{ newHeaders.length === 1 ? ' is' : 's are' }} new
              since then.
            </span>
          </div>
          <h2 data-testid="import-column-count">
            {{ headers.length }} column{{ headers.length === 1 ? '' : 's' }} in this file
          </h2>
          <p class="import-help">
            Every column, in file order. Leave a column unmapped to ignore it.
          </p>
          <table class="ledger-table" data-testid="import-ledger-table">
            <thead>
              <tr>
                <th>CSV column</th>
                <th>First rows</th>
                <th>Maps to</th>
              </tr>
            </thead>
            <tbody>
              <template
                v-for="row in ledgerRows"
                :key="row.kind === 'group' ? row.group.stem : row.index"
              >
                <template v-if="row.kind === 'group'">
                  <tr class="ledger-group-row" data-testid="import-group-row">
                    <td class="ledger-header">
                      <span
                        class="ledger-header-text"
                        data-testid="import-ledger-header-text"
                        :title="oneLine(row.group.stem)"
                        >{{ oneLine(row.group.stem) }}</span
                      >
                      <span
                        v-if="isRestored(groupTarget[row.group.stem])"
                        class="ledger-badge"
                        data-testid="import-restored-badge"
                      >
                        {{ restoredBadge }}
                      </span>
                      <span class="ledger-shape" data-testid="import-group-shape">
                        {{ shapeLabel(row.group) }}
                      </span>
                    </td>
                    <td class="ledger-samples">
                      <button
                        class="ledger-split"
                        :data-testid="`import-split-group-${row.group.columns[0]}`"
                        @click="splitGroup(row.group.stem)"
                      >
                        Not one question - split
                      </button>
                    </td>
                    <td>
                      <ChoiceField
                        class="ledger-select"
                        :model-value="groupTarget[row.group.stem] ?? ''"
                        :groups="mapsTo({ column: null, stem: row.group.stem })"
                        :whole-count="mapsToCount"
                        :label="`What ${oneLine(row.group.stem)} maps to`"
                        :name="`import-group-target-${row.group.columns[0]}`"
                        :testid="`import-group-select-${row.group.columns[0]}`"
                        hide-label
                        writes
                        @update:model-value="
                          dispatch({ kind: 'mapGroup', stem: row.group.stem, target: $event })
                        "
                      />

                      <ValueFixes
                        v-if="unmatchedFor(groupTarget[row.group.stem]).length"
                        :entries="unmatchedFor(groupTarget[row.group.stem])"
                        :resolution-for="resolutionFor"
                        :label-for="offeredLabel"
                        @resolve="setResolution"
                      />
                      <ValueFixes
                        v-if="decidedFor(groupTarget[row.group.stem]).length"
                        :entries="decidedFor(groupTarget[row.group.stem])"
                        :resolution-for="resolutionFor"
                        :label-for="offeredLabel"
                        decided
                        testid="import-decided"
                        @resolve="setResolution"
                      />
                    </td>
                  </tr>
                  <tr
                    v-for="(option, position) in row.group.options"
                    :key="`${row.group.stem}-${option}`"
                    class="ledger-member-row"
                    data-testid="import-group-member"
                  >
                    <td class="ledger-member">↳ {{ option }}</td>
                    <td
                      class="ledger-samples"
                      :class="{
                        empty: samplesFor(row.group.columns[position]).startsWith('no values'),
                      }"
                    >
                      {{ samplesFor(row.group.columns[position]) }}
                    </td>
                    <td class="ledger-member-note">part of the question above</td>
                  </tr>
                </template>

                <tr v-else data-testid="import-column-row">
                  <td class="ledger-header">
                    <span
                      class="ledger-header-text"
                      data-testid="import-ledger-header-text"
                      :title="oneLine(headers[row.index] ?? '')"
                      >{{ oneLine(headers[row.index] ?? '') || `(column ${row.index + 1})` }}</span
                    >
                    <span
                      v-if="isRestored(columnTarget[row.index])"
                      class="ledger-badge"
                      data-testid="import-restored-badge"
                    >
                      {{ restoredBadge }}
                    </span>
                    <span
                      v-else-if="isNewHeader(row.index)"
                      class="ledger-badge new"
                      data-testid="import-new-badge"
                    >
                      new since last import
                    </span>
                    <span
                      v-if="singleShapeLabel(row.index)"
                      class="ledger-shape"
                      data-testid="import-column-shape"
                    >
                      {{ singleShapeLabel(row.index) }}
                    </span>
                  </td>
                  <td
                    class="ledger-samples"
                    :class="{ empty: samplesFor(row.index).startsWith('no values') }"
                  >
                    {{ samplesFor(row.index) }}
                  </td>
                  <td>
                    <ChoiceField
                      class="ledger-select"
                      :model-value="columnTarget[row.index] ?? ''"
                      :groups="mapsTo({ column: row.index, stem: null })"
                      :whole-count="mapsToCount"
                      :label="`What ${columnName(row.index)} maps to`"
                      :name="`import-target-${row.index}`"
                      :testid="`import-target-select-${row.index}`"
                      hide-label
                      writes
                      @update:model-value="
                        dispatch({ kind: 'map', column: row.index, target: $event })
                      "
                    />

                    <div
                      v-if="columnTarget[row.index] === NEEDS_A_FIELD"
                      class="ledger-deadend"
                      data-testid="import-needs-a-field"
                    >
                      <p>
                        Nothing here answers this column. To keep it, this market has to ask for it.
                      </p>
                      <button
                        v-if="amendAvailability?.available"
                        type="button"
                        class="btn btn--compact btn--primary"
                        data-testid="import-add-a-field-button"
                        :disabled="!mayCheck(wizard.step)"
                        @click="openAmend({ fieldLabel: headers[row.index] })"
                      >
                        Add a question for it
                      </button>
                      <p v-else-if="amendAvailability" class="ledger-deadend-why">
                        {{ amendAvailability.reason }}
                      </p>
                    </div>

                    <p
                      v-if="cannotSplitReliably(columnTarget[row.index])"
                      class="ledger-deadend"
                      data-testid="import-cannot-split"
                    >
                      One column cannot answer
                      <strong>{{ labelForTarget(columnTarget[row.index]) }}</strong> reliably: one
                      of its options is other options joined by commas, and this column separates
                      answers with commas too, so there is no way to tell one answer from two.
                      Re-export this question as a grid, one column per option, or rename that
                      option.
                    </p>

                    <ValueFixes
                      v-if="unmatchedFor(columnTarget[row.index]).length"
                      :entries="unmatchedFor(columnTarget[row.index])"
                      :resolution-for="resolutionFor"
                      :label-for="offeredLabel"
                      @resolve="setResolution"
                    />
                    <ValueFixes
                      v-if="decidedFor(columnTarget[row.index]).length"
                      :entries="decidedFor(columnTarget[row.index])"
                      :resolution-for="resolutionFor"
                      :label-for="offeredLabel"
                      decided
                      testid="import-decided"
                      @resolve="setResolution"
                    />
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <aside class="import-rail">
          <h3>Required questions</h3>
          <ul class="rail-list">
            <li
              v-for="target in requiredTargets"
              :key="target.key"
              :class="{ served: mappedKeys.has(target.key) }"
              data-testid="import-required-target"
            >
              <span class="rail-tick">{{ mappedKeys.has(target.key) ? '✓' : '○' }}</span>
              {{ target.label }}
            </li>
          </ul>
          <p v-if="canPreview" class="rail-ok" data-testid="import-all-mapped">
            All required questions are mapped.
          </p>
          <p
            v-if="ordersBySubmittedAt && !mappedKeys.has(SUBMITTED_AT_TARGET)"
            class="rail-warning"
            data-testid="import-no-submitted-at-warning"
          >
            This market orders vendors by when they applied, but no column is mapped to “Submitted
            at”. That rule will order nothing.
          </p>
          <p v-if="unresolvedCount" class="rail-warning" data-testid="import-unresolved-warning">
            {{
              unresolvedCount === 1 ? '1 value still needs' : `${unresolvedCount} values still need`
            }}
            a match.
          </p>
          <p
            v-else-if="unservedRequired.length"
            class="rail-warning"
            data-testid="import-unmapped-warning"
          >
            Still unmapped: {{ unservedRequired.map((t) => t.label).join(', ') }}
          </p>

          <div
            v-for="target in declarableUnasked"
            :key="target.key"
            class="rail-unasked"
            data-testid="import-declare-unasked"
          >
            <p>
              No column in this file answers <strong>{{ target.label }}</strong>. It is a
              preference, not a constraint, so this market can stop asking it and treat every
              applicant equally.
            </p>
            <button
              v-if="amendAvailability?.available"
              type="button"
              class="btn btn--compact btn--primary"
              :data-testid="`import-stop-asking-${target.key}`"
              :disabled="!mayCheck(wizard.step)"
              @click="openAmend({ unasked: target.key })"
            >
              Stop asking it
            </button>
            <p v-else-if="amendAvailability" class="rail-unasked-how">
              {{ amendAvailability.reason }}
            </p>
          </div>
        </aside>
      </section>

      <section v-if="onPreview" class="import-panel" data-testid="import-preview">
        <h2 data-testid="import-preview-counts">{{ previewHeadline }}</h2>
        <p class="import-help" data-testid="import-preview-merge">{{ previewMergeLine }}</p>

        <p v-if="returningToReview" class="import-note warn" data-testid="import-returning-note">
          {{ returningToReview }} decided application{{ returningToReview === 1 ? '' : 's' }} will
          return to review because
          {{ returningToReview === 1 ? 'its answers have' : 'their answers have' }} changed<span
            v-if="returningEmails.length"
          >
            ({{ returningEmails.join(', ') }})</span
          >.
        </p>

        <div v-if="repeats.length" class="import-note" data-testid="import-repeat-note">
          <p>
            {{ repeats.length }} earlier submission{{ repeats.length === 1 ? '' : 's' }} will be
            replaced by the same applicant's later row. Each applicant is imported once, from their
            latest row, keeping the time they first applied.
          </p>
          <ListFrame
            class="import-note-list"
            :items="repeats"
            :finds="findsReplacedRow"
            :item-key="(repeat) => String(repeat.row)"
            :noun="{ one: 'submission', many: 'submissions' }"
            :page-size="IMPORT_LIST_FIRST"
            show-all
            find-label="Find by address or row"
            testid="import-repeats-list"
          >
            <template #rows="{ rows }">
              <ul>
                <li v-for="repeat in rows" :key="repeat.row" data-list-row tabindex="-1">
                  Row {{ repeat.row }} ({{ repeat.email }}) is replaced by row
                  {{ repeat.latestRow }}
                </li>
              </ul>
            </template>
          </ListFrame>
        </div>

        <p v-if="absentApplications" class="import-note" data-testid="import-absent-note">
          {{ absentApplications }} existing application{{ absentApplications === 1 ? '' : 's' }}
          {{ absentApplications === 1 ? 'is' : 'are' }} not in this file<span
            v-if="absentEmails.length"
          >
            ({{ absentEmails.join(', ') }})</span
          >. They will be left exactly as they are.
        </p>

        <div
          v-if="previewFailures.length"
          class="import-failures"
          data-testid="import-preview-failures"
        >
          <h3>
            {{ previewFailures.length }} row{{ previewFailures.length === 1 ? '' : 's' }} will be
            skipped
          </h3>
          <p class="import-help">
            These will not be imported. Import the rest, or fix them first: in your spreadsheet, or
            with Back, for an answer that was left out or ignored.
          </p>
          <ImportRefusedRows
            :rows="previewFailures"
            testid="import-preview-failures-list"
            row-testid="import-preview-failure-row"
          />
        </div>
        <section v-if="sampleApplications.length" class="preview-rows" data-testid="import-samples">
          <h3>
            The first
            {{ sampleApplications.length === 1 ? 'row' : sampleApplications.length + ' rows' }}, as
            {{ sampleApplications.length === 1 ? 'it' : 'they' }} will be imported
          </h3>
          <p class="preview-rows-why">A check that each answer lands in the right question.</p>
          <ImportRowList :rows="sampleApplications" open-first row-testid="import-sample-row" />
        </section>

        <section
          v-if="rejectedApplications.length"
          class="preview-rows"
          data-testid="import-rejected"
        >
          <h3>
            Rejected by your automatic rejections
            <span class="chip chip--destructive" data-testid="import-rejected-count">{{
              rejectedApplications.length
            }}</span>
          </h3>
          <p class="preview-rows-why" data-testid="import-rejected-why">
            {{ rejectedRowsWhy(overturnedBy) }}
          </p>
          <ListFrame
            :items="rejectedApplications"
            :finds="findsRejectedRow"
            :item-key="(row) => String(row.row)"
            :noun="{ one: 'row', many: 'rows' }"
            :page-size="IMPORT_LIST_FIRST"
            show-all
            find-label="Find by name or address"
            testid="import-rejected-list"
          >
            <template #rows="{ rows }">
              <ImportRowList :rows="rows" row-testid="import-rejected-row" />
            </template>
          </ListFrame>
        </section>

        <h3 class="preview-mapping-heading">Where each answer comes from</h3>
        <ul class="preview-mapping">
          <li v-for="target in targets" :key="target.key" v-show="mappedKeys.has(target.key)">
            <strong>{{ target.label }}</strong>
            <span data-testid="import-preview-source">{{ sourceLabelFor(target.key) }}</span>
          </li>
        </ul>

        <section
          v-if="offersReviewers"
          class="preview-reviewers"
          aria-label="Reviewers"
          data-testid="import-reviewers"
        >
          <ReviewerPicker
            v-model="reviewers"
            :candidates="market?.reviewerCandidates ?? []"
            :current="reviewerAddresses(market)"
            :unable="unableReviewers(market)"
            :disabled="step === 'importing'"
          />
          <p
            v-if="reviewersError"
            class="import-error"
            role="alert"
            data-testid="import-reviewers-error"
          >
            {{ reviewersError }}
          </p>
        </section>
      </section>

      <section v-if="step === 'done'" class="import-panel" data-testid="import-done">
        <h2 data-testid="import-result-summary">
          Imported {{ created }} new application{{ created === 1 ? '' : 's'
          }}<span v-if="updated">, updated {{ updated }}</span
          >.{{ unchanged ? ` ${unchanged} unchanged.` : '' }}
        </h2>
        <p v-if="enteredReview" class="import-note" data-testid="import-result-in-review">
          This market is now in Review: decide every application, then begin assignment.
        </p>
        <p v-if="rejectedByRules" class="import-note" data-testid="import-result-rejected-note">
          {{ rejectedByRules }} {{ rejectedByRules === 1 ? 'was' : 'were' }} rejected by your
          automatic rejections, each with its reason<template v-if="overturnedBy"
            >; {{ overturnedBy }} can overturn any of them</template
          >.
        </p>
        <p v-if="repeats.length" class="import-note" data-testid="import-result-repeat-note">
          {{ repeats.length }} earlier submission{{ repeats.length === 1 ? ' was' : 's were' }}
          replaced by the same applicant's later row.
        </p>
        <div v-if="failures.length" class="import-failures" data-testid="import-failures">
          <h3>{{ failures.length }} row{{ failures.length === 1 ? '' : 's' }} skipped</h3>
          <p class="import-help">
            These were not imported. Fix them and import again: in your spreadsheet, or, for an
            answer that was left out or ignored, when you map the columns.
          </p>
          <ImportRefusedRows
            :rows="failures"
            testid="import-failures-list"
            row-testid="import-failure-row"
          />
        </div>
      </section>

      <p
        v-if="error && onPreview"
        ref="previewRefusal"
        class="import-error"
        role="alert"
        data-testid="import-error"
      >
        {{ error }}
      </p>

      <footer v-if="!refused" class="import-actions">
        <button
          v-if="step !== 'done'"
          class="button-secondary"
          data-testid="import-leave-button"
          @click="leaveImport"
        >
          Cancel import
        </button>
        <button
          v-if="step !== 'upload' && step !== 'done'"
          class="button-secondary"
          data-testid="import-back-button"
          :disabled="!mayGoBack(wizard.step)"
          @click="dispatch({ kind: 'back' })"
        >
          Back
        </button>
        <button
          v-if="onMapColumns"
          class="button-primary"
          :disabled="!mayCheck(wizard.step) || !canPreview || unresolvedCount > 0"
          data-testid="import-preview-button"
          @click="checkValues"
        >
          {{ unmatched.length ? 'Re-check values' : 'Preview import' }}
        </button>
        <button
          v-if="onPreview"
          class="button-primary"
          :disabled="!mayConfirm(wizard.step)"
          data-testid="import-confirm-button"
          @click="confirmImport"
        >
          <template v-if="writingRows"
            >Import {{ writingRows }} row{{ writingRows === 1 ? '' : 's' }}</template
          >
          <template v-else>Import nothing new</template>
        </button>
        <button
          v-if="step === 'done'"
          class="button-primary"
          data-testid="import-finish-button"
          @click="leaveImport()"
        >
          {{
            marketPhase === MarketPhase.Applications ? 'Go to the review' : 'Back to applications'
          }}
        </button>
      </footer>

      <AmendFormDialog
        :open="amendOpen"
        :market-id="marketId"
        :application-form="amendForm"
        :form-revision="amendRevision"
        :essential-options="amendOptions"
        :suggested-field-label="amendFieldLabel"
        :suggested-unasked="amendUnasked"
        @close="amendOpen = false"
        @amended="onAmended()"
        @changed="readAmendForm()"
      />
    </div>
  </MarketFrame>
</template>

<style scoped>
.import-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  padding: var(--space-6) var(--space-6) calc(var(--space-12) + var(--space-12));
  color: var(--mm-black);
}

.import-header {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  justify-content: space-between;
  align-items: flex-start;
  border-bottom: 1px solid var(--mm-border);
  padding-bottom: var(--space-4);
}

.import-header h2 {
  margin: 0;
  font-size: var(--text-xl);
}

.import-subtitle {
  margin: var(--space-1) 0 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.import-steps {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.import-steps .current {
  color: var(--mm-black);
  font-weight: 600;
}

.import-error {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-red);
  border-radius: var(--radius-control);
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.import-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: 100%;
  max-width: 720px;
  margin-inline: auto;
}

.import-panel h2 {
  margin: 0;
  font-size: var(--text-lg);
}

.import-refusal-back {
  align-self: flex-start;
}

.import-help {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.import-map {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 280px);
  gap: var(--space-6);
  align-items: start;
}

.import-ledger h2 {
  margin: 0 0 var(--space-1);
  font-size: var(--text-lg);
}

.ledger-table {
  width: 100%;
  border-collapse: collapse;
  margin-top: var(--space-3);
  font-size: var(--text-sm);
}

.ledger-table th {
  text-align: left;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--mm-border);
}

.ledger-table td {
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--mm-border);
  vertical-align: middle;
}

.ledger-header {
  font-weight: 600;
  max-width: 260px;
}

.ledger-header-text {
  font-weight: 600;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.ledger-samples.empty {
  font-style: italic;
  color: var(--mm-text-muted);
}

.ledger-samples {
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ledger-group-row {
  background: color-mix(in srgb, var(--mm-green) 16%, transparent);
}

.ledger-shape {
  display: block;
  margin-top: var(--space-hairline);
  font-weight: 400;
  font-size: var(--text-xs);
  color: var(--mm-text-green);
}

.ledger-member td {
  border-bottom: none;
}

.ledger-member {
  padding-left: var(--space-6) !important;
  color: var(--mm-text-muted);
}

.ledger-member-note {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.import-restored {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid color-mix(in srgb, var(--mm-green) 16%, transparent);
  border-radius: var(--radius-control);
  background: color-mix(in srgb, var(--mm-green) 16%, transparent);
  font-size: var(--text-xs);
}

.ledger-badge {
  display: inline-block;
  margin-left: var(--space-2);
  padding: var(--space-hairline) var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--mm-chip-positive);
  color: var(--mm-text-green);
  font-size: var(--text-xs);
  font-weight: 400;
}

.ledger-group-row .ledger-badge {
  background: var(--mm-white);
}

.ledger-badge.new {
  background: var(--mm-chip-attention);
  color: var(--mm-text-yellow-on-tint);
}

.ledger-split {
  --focus-border-offset: var(--focus-border-width);
  border: none;
  background: none;
  padding: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
  text-decoration: underline;
  cursor: pointer;
}

.ledger-deadend {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
  margin: var(--space-2) 0 0;
  padding: var(--space-2) var(--space-3);
  background: color-mix(in srgb, var(--mm-yellow) 18%, transparent);
  font-size: var(--text-xs);
  max-width: 42ch;
}

.ledger-deadend p {
  margin: 0;
}

.ledger-select {
  max-width: 260px;
}

.ledger-select :deep(.search-picker-option-detail) {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.import-rail {
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  padding: var(--space-4);
  background: var(--mm-beige);
}

.import-rail h3 {
  margin: 0 0 var(--space-2);
  font-size: var(--text-sm);
}

.rail-list {
  list-style: none;
  margin: 0 0 var(--space-3);
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.rail-tick {
  display: inline-block;
  width: 16px;
  color: var(--mm-text-muted-on-beige);
}

.rail-list .served .rail-tick {
  color: var(--mm-text-green);
}

.rail-ok {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-green);
}

.rail-unasked {
  margin-top: var(--space-3);
  padding: var(--space-2) var(--space-3);
  background: color-mix(in srgb, var(--mm-green) 16%, transparent);
  font-size: var(--text-xs);
}

.rail-unasked p {
  margin: 0 0 var(--space-1);
}

.rail-unasked p:last-child {
  margin-bottom: 0;
}

.ledger-deadend-why {
  margin: 0;
}

.rail-unasked-how {
  color: color-mix(in srgb, var(--mm-black) 66%, transparent);
}

.rail-warning {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-red-on-tint);
}

.preview-rows {
  margin-top: var(--space-6);
}

.preview-rows h3,
.preview-mapping-heading {
  font-family: var(--font-display);
  font-size: var(--text-sm);
  margin: 0 0 var(--space-2);
}

.preview-rows-why {
  margin: calc(-1 * var(--space-1)) 0 var(--space-3);
  text-wrap: pretty;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.preview-mapping-heading {
  margin-top: var(--space-6);
}

.preview-reviewers {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-6);
}

.preview-reviewers :deep(legend) {
  font-family: var(--font-display);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.preview-mapping {
  list-style: none;
  margin: var(--space-2) 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.preview-mapping li {
  display: flex;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.preview-mapping span {
  color: var(--mm-text-muted);
}

.import-note.warn {
  border-color: var(--mm-yellow);
  background: color-mix(in srgb, var(--mm-yellow) 18%, transparent);
  color: var(--mm-text-yellow);
}

.import-note {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
  font-size: var(--text-xs);
  --mm-text-muted: var(--mm-text-muted-on-beige);
  color: var(--mm-text-muted);
}

.import-note p {
  margin: 0;
}

.import-note-list {
  margin-top: var(--space-1);
}

.import-note ul {
  margin: 0;
  padding-left: var(--space-4);
}

.import-failures {
  margin-top: var(--space-2);
  border: 1px solid var(--mm-red);
  border-radius: var(--radius-control);
  padding: var(--space-3) var(--space-4);
}

.import-failures h3 {
  margin: 0 0 var(--space-1);
  font-size: var(--text-sm);
  color: var(--mm-red);
}

.import-actions {
  display: flex;
  gap: var(--space-2);
  justify-content: flex-end;
  border-top: 1px solid var(--mm-border);
  padding-top: var(--space-4);
}

.button-primary,
.button-secondary {
  height: 38px;
  padding: 0 var(--space-4);
  border-radius: var(--radius-control);
  font-size: var(--text-sm);
  cursor: pointer;
  border: 1px solid var(--mm-border);
  background: var(--mm-white);
}

.button-primary {
  --focus-border: var(--brand-focus);
  background: var(--brand-fill);
  border-color: var(--brand-edge);
  color: var(--brand-ink);
}

.button-primary:hover:not(:disabled) {
  background: var(--brand-fill-hover);
}

.button-primary:active:not(:disabled) {
  background: var(--brand-fill-pressed);
}

.button-primary:disabled,
.button-secondary:disabled {
  background: var(--mm-beige);
  color: var(--mm-text-muted-on-beige);
  border-color: var(--mm-border);
  cursor: not-allowed;
}

@media (max-width: 900px) {
  .import-map {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

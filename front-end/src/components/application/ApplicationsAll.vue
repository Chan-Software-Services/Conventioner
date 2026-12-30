<script setup lang="ts">
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { whoMayTake } from '@/utils/permissionTable';
import { PEOPLE_CAP } from '@/utils/personChoice';
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter, type LocationQuery } from 'vue-router';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import {
  fetchMarketApplications,
  reviewSelection,
  type SelectionResult,
} from '@/utils/applicantApi';
import { applicantName } from '@/utils/essentialFields';
import {
  ALL_VIEW_FILTERS,
  allViewApplications,
  allViewFilter,
  findsApplication,
  heldElsewhere as heldBySomeoneElse,
  notSelectedLine,
  reviewAnswers,
  selectAll,
} from '@/utils/reviewQueue';
import {
  assignedAddress,
  assignedTo as assignedToIn,
  assignedToGroups,
  dealtElsewhere,
  dealtWarning,
  findsAssignedTo,
  reviewerLine,
  selectionDealtLine,
} from '@/utils/reviewers';
import { useVendorDetails } from '@/utils/vendorDetails';
import { useMarketStore } from '@/stores/market';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import type { NotesUnread } from '@/utils/vendorNotes';
import { mergeApplication, useVerdictActions, type VerdictOutcome } from '@/utils/verdictActions';
import { useServerRead } from '@/utils/useServerRead';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { Refusal } from '@/utils/useSubmit';
import { useVerdictUndo, type UndoOutcome } from '@/utils/verdictUndo';
import VerdictUndoLine from '@/components/application/VerdictUndoLine.vue';
import { applicationsAllSeed, NO_FILTERS, type ExportFilters } from '@/utils/vendorExport';
import { isDecided, statusChip, statusLabel, verdictGiverLine } from '@/utils/verdicts';
import FollowUpDialog from '@/components/application/FollowUpDialog.vue';
import AppDialog from '@/components/AppDialog.vue';
import ExportVendorsDialog from '@/components/ExportVendorsDialog.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import ListFrame from '@/components/ListFrame.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import SearchPicker from '@/components/SearchPicker.vue';
import SegmentedControl from '@/components/SegmentedControl.vue';
import type { AddressPart } from '@/utils/addressParts';
import type { ReviewViewTools } from '@/components/application/reviewViewTools';

const props = defineProps<{
  market: Market | null;
  dealt?: number;
}>();

const route = useRoute();
const router = useRouter();
const marketStore = useMarketStore();
const marketId = computed(() => props.market?.id ?? '');

const listRead = useServerRead(() => marketId.value || null, fetchMarketApplications, {
  failure: 'The applications could not be loaded.',
  refreshFailure: 'Could not refresh. The list is as it was last read.',
});
const applications = computed<Application[]>(() => listRead.data.value ?? []);
const errorMessage = computed(() =>
  listRead.phase.value === 'failed' ? listRead.sentence.value : '',
);
const readAt = listRead.readAt;
const refreshing = ref(false);
const refreshError = computed(() =>
  listRead.phase.value === 'refresh_failed' || listRead.phase.value === 'refreshing'
    ? listRead.sentence.value
    : '',
);
const reading = computed(
  () => listRead.phase.value === 'loading' || listRead.phase.value === 'refreshing',
);

const REREAD_MS = 30_000;
let rereading: ReturnType<typeof setInterval> | null = null;
function rereadOnTheClock() {
  if (document.visibilityState !== 'visible' || saving.value || reading.value) return;
  void listRead.reread();
}

async function refresh() {
  if (refreshing.value || saving.value) return;
  refreshing.value = true;
  try {
    await readAgain();
  } finally {
    refreshing.value = false;
  }
}
async function readAgain() {
  await listRead.reread();
  if (listRead.phase.value === 'ready') void marketStore.refresh();
}
watch(
  () => props.dealt,
  () => {
    if (!saving.value) void readAgain();
  },
);
onMounted(() => (rereading = setInterval(rereadOnTheClock, REREAD_MS)));
onUnmounted(() => {
  if (rereading) clearInterval(rereading);
});

const filter = computed(() => allViewFilter(route.query.status));
const mine = computed(() => route.query.mine === '1');
const SEARCH_KEY = 'search';
const words = computed(() => {
  const asked = route.query[SEARCH_KEY];
  return typeof asked === 'string' ? asked.trim() : '';
});

function adoptInto(id: string, app: Application) {
  listRead.adopt(id, (list) => mergeApplication(list, app));
}
const verdicts = useVerdictActions(
  computed(() => props.market),
  adoptInto,
);
const { me, people, writesNotes } = verdicts;

function infoUpdated(saved: Application) {
  const wasRereading = listRead.phase.value === 'refreshing';
  verdicts.adopt(saved, saved.marketId);
  if (!wasRereading) void listRead.reread();
}

const undo = useVerdictUndo(
  computed(() => props.market),
  verdicts.adopt,
);
const { offered: undoOffered, refusal: undoRefusal, undoing } = undo;
const undoFrom = ref<'row' | 'selection' | null>(null);
const undoInDrawer = computed(
  () =>
    undoFrom.value === 'row' &&
    !!opened.value &&
    undoOffered.value?.items[0]?.application.id === opened.value.id,
);

function setQuery(change: Record<string, string | null>) {
  const query: LocationQuery = { ...route.query };
  for (const [key, value] of Object.entries(change)) {
    if (value === null) delete query[key];
    else query[key] = value;
  }
  void router.replace({ query });
}

const assignedGroups = computed(() => assignedToGroups(me.value, props.market));
const findsAssigned = computed(() => findsAssignedTo(me.value));
const assignedTo = computed(() => assignedToIn(route.query.reviewer, me.value, props.market));
function assignTo(choice: string) {
  if (choice !== assignedTo.value) setQuery({ reviewer: choice });
}

const shown = computed(() =>
  allViewApplications(
    applications.value,
    filter.value,
    mine.value,
    me.value,
    assignedAddress(assignedTo.value, me.value),
  ),
);

const APPLICATION_NOUN = { one: 'application', many: 'applications' };
const applicationKey = (app: Application) => app.id;
const filterKey = computed(() => `${filter.value}|${mine.value}|${assignedTo.value}`);
const listState = computed(() => {
  if (listRead.phase.value === 'failed') return 'failed';
  return listRead.phase.value === 'loading' ? 'loading' : 'ready';
});

const onScreen = shallowRef<Application[]>([]);
const capped = ref(false);
function rowsDrawn(rows: Application[], left: number): void {
  onScreen.value = rows;
  capped.value = left > 0;
}

function nameOf(app: Application): string {
  return applicantName(app.formData);
}

function leading(app: Application): string {
  return reviewAnswers(app, props.market?.applicationForm, props.market?.reviewHighlights ?? [])
    .leading.map((row) => row.value)
    .filter(Boolean)
    .join(' · ');
}

const leadingShown = computed(() => shown.value.some((app) => leading(app)));

function holderOf(app: Application): string | null {
  const holder = app.heldBy?.email;
  if (!holder) return null;
  return holder.toLowerCase() === me.value.toLowerCase()
    ? 'You have this open'
    : `${holder} is looking at this`;
}

function reviewerOf(app: Application): AddressPart[] | null {
  return reviewerLine(app, me.value, props.market);
}

const exporting = ref(false);
const mayExport = computed(() => mayTake(props.market, MarketAction.ExportCsv));
const exportSeed = ref<ExportFilters>(NO_FILTERS);
function openExport(): void {
  exportSeed.value = applicationsAllSeed({
    filter: filter.value,
    mine: mine.value,
    search: words.value,
  });
  exporting.value = true;
}

const freshness = computed<ReviewViewTools['freshness']>(() => ({
  readAt: readAt.value,
  refreshing: refreshing.value || saving.value,
  failed: refreshError.value,
  ready: true,
}));
defineExpose({ freshness, refresh, mayExport, openExport });

const details = useVendorDetails(
  marketId,
  computed(() => props.market),
);
const drawer = useVendorDrawer();
const opened = computed(() =>
  drawer.email.value
    ? (applications.value.find((a) => a.applicantEmail.toLowerCase() === drawer.email.value) ??
      null)
    : null,
);

const decides = computed(
  () => mayTake(props.market, MarketAction.GiveVerdicts) && !props.market?.verdictsSettledReason,
);
const changes = computed(() => decides.value && mayTake(props.market, MarketAction.ChangeVerdicts));
const changeRefusal = computed(() =>
  decides.value && !changes.value ? actionRefusal(props.market, MarketAction.ChangeVerdicts) : null,
);
const whoChanges = computed(() =>
  whoMayTake(props.market?.permissionTable, MarketAction.ChangeVerdicts),
);
const decidesOpened = computed(
  () => decides.value && (changes.value || !opened.value || !isDecided(opened.value)),
);
const openedDealtElsewhere = computed(() =>
  opened.value && decidesOpened.value ? dealtElsewhere(opened.value, me.value, props.market) : null,
);

const saving = ref(false);
const verdictMessage = ref('');
const followUpOpen = ref(false);
const followUp = useDialogSubmit({
  opening: () => followUpOpen.value,
  failure: 'The verdict was not saved.',
});
const drawerPanel = ref<InstanceType<typeof VendorDrawer> | null>(null);
const noteWriting = computed(() =>
  opened.value ? drawerPanel.value?.writing(opened.value.applicantEmail) : undefined,
);
const notesUnread = computed<NotesUnread | null>(() =>
  drawerPanel.value ? drawerPanel.value.notesUnread : { why: 'waiting' },
);

function rowVerdictWritten(
  before: Application,
  outcome: VerdictOutcome,
  status: ApplicationStatus,
) {
  if (outcome.kind !== 'written') return;
  result.value = null;
  undoFrom.value = 'row';
  undo.offerOne(before, outcome.application, status, outcome.undoSeconds);
}

async function give(status: ApplicationStatus) {
  const app = opened.value;
  if (!app || saving.value) return;
  saving.value = true;
  verdictMessage.value = '';
  const before = { ...app };
  try {
    const held = await listRead.holdWhile(() => verdicts.give(app, status));
    if (held.kind !== 'ok') return;
    const outcome = held.answer;
    rowVerdictWritten(before, outcome, status);
    if (outcome.kind !== 'written') verdictMessage.value = outcome.message;
    else void details.load();
  } finally {
    saving.value = false;
  }
}

async function markFollowUp(choice: { ownerEmail: string }) {
  const app = opened.value;
  if (!app || saving.value) return;
  saving.value = true;
  const before = { ...app };
  const writing = noteWriting.value;
  try {
    await followUp.submit(
      async () => {
        const held = await listRead.holdWhile(() => verdicts.markFollowUp(app, choice, writing));
        if (held.kind === 'left') return null;
        if (held.kind === 'failed') throw held.error;
        const outcome = held.answer;
        rowVerdictWritten(before, outcome, ApplicationStatus.NeedsFollowUp);
        void drawerPanel.value?.loadNotes();
        if (outcome.kind === 'failed') throw new Refusal(outcome.message);
        return outcome;
      },
      {
        done: (outcome) => {
          if (!outcome) return;
          followUpOpen.value = false;
          if (outcome.kind === 'changed') verdictMessage.value = outcome.message;
          else void details.load();
        },
      },
    );
  } finally {
    saving.value = false;
  }
}

watch(
  () => drawer.email.value,
  () => {
    verdictMessage.value = '';
    followUpOpen.value = false;
  },
);

const selected = ref<Set<string>>(new Set());
function heldElsewhere(app: Application): string | null {
  return heldBySomeoneElse(app, me.value);
}
function decidedForMe(app: Application): boolean {
  return !changes.value && isDecided(app);
}
function untickable(app: Application): string | null {
  const holder = heldElsewhere(app);
  if (holder) return `${holder} has it open`;
  return decidedForMe(app) ? changeRefusal.value : null;
}
const showsUnchangeable = computed(() => onScreen.value.some((a) => decidedForMe(a)));
const skippedHeld = ref(0);
const skippedDecided = ref(0);
const notSelected = computed(() =>
  notSelectedLine(skippedHeld.value, skippedDecided.value, whoChanges.value),
);
function toggle(app: Application, ticked: boolean) {
  const next = new Set(selected.value);
  if (ticked) next.add(app.id);
  else next.delete(app.id);
  selected.value = next;
  forgetSkipped();
}
function forgetSkipped() {
  skippedHeld.value = 0;
  skippedDecided.value = 0;
}
function tickAllShown() {
  const { ids, held, decided } = selectAll(onScreen.value, me.value, changes.value);
  selected.value = new Set(ids);
  skippedHeld.value = held;
  skippedDecided.value = decided;
}
function clearSelection() {
  selected.value = new Set();
  forgetSkipped();
}
watch([filter, mine, assignedTo, words], forgetSkipped);
watch(onScreen, (rows) => {
  const tickable = new Set(rows.filter((a) => !decidedForMe(a)).map((a) => a.id));
  selected.value = new Set([...selected.value].filter((id) => tickable.has(id)));
  skippedHeld.value = Math.min(skippedHeld.value, rows.filter((a) => heldElsewhere(a)).length);
  skippedDecided.value = Math.min(
    skippedDecided.value,
    rows.filter((a) => !heldElsewhere(a) && decidedForMe(a)).length,
  );
});

const VERDICT_WORDS: Partial<Record<ApplicationStatus, { verb: string; done: string }>> = {
  [ApplicationStatus.ReviewerApproved]: { verb: 'Approve', done: 'approved' },
  [ApplicationStatus.ReviewerRejected]: { verb: 'Reject', done: 'rejected' },
  [ApplicationStatus.NeedsFollowUp]: {
    verb: 'Mark for follow-up',
    done: 'marked for follow-up',
  },
};
const asking = ref<ApplicationStatus | null>(null);
const result = ref<(SelectionResult & { done: string }) | null>(null);
const selection = useDialogSubmit({
  opening: () => (asking.value ? `${marketId.value}:${asking.value}` : null),
  failure: 'Could not decide the selection.',
});
watch(listRead.key, () => {
  asking.value = null;
  result.value = null;
  undo.withdraw();
  undoFrom.value = null;
});
const plural = (n: number) => `${n} application${n === 1 ? '' : 's'}`;
const askingTitle = computed(() =>
  asking.value ? `${VERDICT_WORDS[asking.value]?.verb} ${plural(selected.value.size)}?` : '',
);
const askingDealtLine = computed(() =>
  selectionDealtLine(
    applications.value.filter(
      (a) => selected.value.has(a.id) && dealtElsewhere(a, me.value, props.market),
    ).length,
  ),
);

function offerSelectionUndo(written: string[], seconds: number) {
  undoFrom.value = 'selection';
  undo.offer(
    written.map((id) => {
      const now = applications.value.find((app) => app.id === id);
      return now ? { application: now } : null;
    }),
    '',
    seconds,
  );
}

async function undoLast() {
  if (!undoOffered.value || undoRefusal.value || undoing.value) return;
  const from = undoFrom.value;
  const held = await listRead.holdWhile(() => undo.undo());
  if (held.kind !== 'ok') return;
  const outcome: UndoOutcome = held.answer;
  if (outcome.kind !== 'undone') return;
  if (from === 'selection') {
    const written = outcome.result?.written ?? outcome.applications.map((app) => app.id);
    result.value = { written, skipped: outcome.result?.skipped ?? [], done: 'undone' };
  }
  void details.load();
}

async function decideSelection() {
  const status = asking.value;
  const market = props.market;
  if (!status || !market) return;
  const picked = applications.value.filter((a) => selected.value.has(a.id));
  await selection.submit(
    async () => {
      const held = await listRead.holdWhile((id) => reviewSelection(id, picked, status));
      if (held.kind === 'failed') throw held.error;
      return held;
    },
    {
      done: async (held) => {
        if (held.kind !== 'ok') return;
        const answer = held.answer;
        result.value = { ...answer, done: VERDICT_WORDS[status]?.done ?? '' };
        asking.value = null;
        clearSelection();
        await listRead.settled();
        offerSelectionUndo(answer.written, answer.undoSeconds ?? 0);
        void details.load();
        void marketStore.refresh();
      },
    },
  );
}
</script>

<template>
  <div class="all-view" data-testid="applications-all">
    <ListFrame
      :items="shown"
      :wholeCount="applications.length"
      :filterKey="filterKey"
      :finds="findsApplication"
      :itemKey="applicationKey"
      :noun="APPLICATION_NOUN"
      :findKey="SEARCH_KEY"
      findLabel="Find by name or address"
      labelAsPlaceholder
      pinnedTools
      :state="listState"
      testid="applications-all-list"
      @drawn="rowsDrawn"
    >
      <template #filters>
        <SegmentedControl
          :options="ALL_VIEW_FILTERS"
          :model-value="filter"
          label="Filter"
          describedBy="applications-all-filter-hint"
          wrapsOnAPhone
          testid="applications-all-filter"
          @update:model-value="setQuery({ status: $event === 'all' ? null : $event })"
        />
        <label class="all-mine" data-testid="applications-all-mine-label">
          <input
            type="checkbox"
            :checked="mine"
            data-testid="applications-all-mine"
            @change="setQuery({ mine: ($event.target as HTMLInputElement).checked ? '1' : null })"
          />
          Mine: the follow-ups I own
        </label>
        <SearchPicker
          v-if="assignedTo"
          class="all-assigned"
          :model-value="assignedTo"
          :groups="assignedGroups"
          :finds="findsAssigned"
          :cap="PEOPLE_CAP"
          holds-choice
          list-over
          compact
          label="Assigned to"
          placeholder="Type an address…"
          testid="applications-all-assigned-to"
          @update:model-value="assignTo($event as string)"
        />
      </template>

      <template #aboveRows>
        <p id="applications-all-filter-hint" class="visually-hidden">
          Open is not decided yet. Needs follow-up waits on someone reaching out to the applicant.
        </p>
        <slot name="lead" />

        <div v-if="decides && onScreen.length" class="all-select-all">
          <button
            type="button"
            class="btn btn--secondary btn--compact"
            data-testid="applications-all-select-all"
            @click="tickAllShown"
          >
            {{ capped ? `Select all ${onScreen.length} shown` : 'Select all' }}
          </button>
          <span
            v-if="notSelected"
            class="all-meta"
            role="status"
            data-testid="applications-all-select-all-skipped"
            >{{ notSelected }}</span
          >
        </div>
        <p
          v-if="showsUnchangeable && changeRefusal && !skippedDecided"
          class="all-meta change-reason"
          data-testid="applications-all-change-reason"
        >
          {{ changeRefusal }}
        </p>

        <div
          v-if="decides && selected.size"
          class="all-selection"
          data-testid="applications-all-selection"
        >
          <span class="all-selected">{{ plural(selected.size) }} selected</span>
          <button
            type="button"
            class="btn btn--destructive btn--compact"
            data-testid="applications-all-selection-reject"
            @click="asking = ApplicationStatus.ReviewerRejected"
          >
            Reject
          </button>
          <button
            type="button"
            class="btn btn--secondary btn--compact"
            data-testid="applications-all-selection-follow-up"
            @click="asking = ApplicationStatus.NeedsFollowUp"
          >
            Needs follow-up
          </button>
          <button
            type="button"
            class="btn btn--primary btn--compact"
            data-testid="applications-all-selection-approve"
            @click="asking = ApplicationStatus.ReviewerApproved"
          >
            Approve
          </button>
          <button
            type="button"
            class="btn btn--secondary btn--compact"
            data-testid="applications-all-selection-clear"
            @click="clearSelection"
          >
            Clear
          </button>
        </div>

        <VerdictUndoLine
          v-if="undoOffered && undoFrom === 'row' && !undoInDrawer"
          :line="undoOffered.line"
          :refusal="undoRefusal"
          :busy="undoing || saving"
          testid="applications-all-undo"
          @undo="undoLast"
        />

        <div v-if="result" class="all-result" data-testid="applications-all-result" role="status">
          <p class="all-result-line">
            <span
              >{{ plural(result.written.length) }} {{ result.done
              }}<template v-if="result.skipped.length"
                >; {{ result.skipped.length }} skipped:</template
              ><template v-else>.</template></span
            >
            <template v-if="undoOffered && undoFrom === 'selection'">
              <span
                v-if="undoRefusal"
                class="all-meta"
                data-testid="applications-all-result-refusal"
                >{{ undoRefusal }}</span
              >
              <button
                v-else
                type="button"
                class="btn btn--secondary btn--compact"
                :disabled="undoing"
                data-testid="applications-all-result-undo"
                @click="undoLast"
              >
                Undo
              </button>
            </template>
          </p>
          <ul v-if="result.skipped.length">
            <li
              v-for="skip in result.skipped"
              :key="skip.id"
              data-testid="applications-all-skipped"
            >
              {{ skip.email ?? skip.id }}: {{ skip.reason }}
            </li>
          </ul>
        </div>
      </template>

      <template #failed>
        <ReadFailed name="applications" :message="errorMessage" @retry="listRead.reread()" />
      </template>
      <template #empty>
        <p data-testid="applications-all-empty">
          {{ applications.length ? 'No application matches.' : 'No applications received yet.' }}
        </p>
      </template>

      <template #rows="{ rows }">
        <ul :class="['all-list', { 'all-list-no-leading': !leadingShown }]">
          <li
            v-for="app in rows"
            :key="app.id"
            data-list-row
            tabindex="-1"
            :class="['all-row', { 'all-row-picked': selected.has(app.id) }]"
            data-testid="applications-all-row"
          >
            <label v-if="decides" class="all-tick">
              <input
                type="checkbox"
                :checked="selected.has(app.id)"
                :disabled="!!untickable(app)"
                :aria-label="
                  untickable(app)
                    ? `${app.applicantEmail}: ${untickable(app)}`
                    : `Select ${app.applicantEmail}`
                "
                data-testid="applications-all-tick"
                @change="toggle(app, ($event.target as HTMLInputElement).checked)"
              />
            </label>
            <button
              type="button"
              class="all-row-button"
              :data-application-id="app.id"
              @click="drawer.open(app.applicantEmail)"
            >
              <span class="all-who">
                <span class="all-name" data-testid="applications-all-name"
                  ><EmailAddress :words="nameOf(app) || app.applicantEmail"
                /></span>
                <span v-if="nameOf(app)" class="all-email"
                  ><EmailAddress :words="app.applicantEmail"
                /></span>
              </span>
              <span
                v-if="leadingShown"
                class="all-leading"
                data-testid="applications-all-leading"
                >{{ leading(app) }}</span
              >
              <span class="all-state">
                <span :class="statusChip(app.status)" data-testid="applications-all-status">
                  {{ statusLabel(app.status) }}
                </span>
                <span
                  v-if="verdictGiverLine(app)"
                  class="all-meta"
                  data-testid="applications-all-giver"
                  ><EmailAddress :words="verdictGiverLine(app) ?? ''"
                /></span>
                <span
                  v-if="reviewerOf(app)"
                  class="all-meta"
                  data-testid="applications-all-reviewer"
                  ><EmailAddress :words="reviewerOf(app) ?? []"
                /></span>
                <span v-if="app.followUpOwner" class="all-meta" data-testid="applications-all-owner"
                  >Followed up by <EmailAddress :words="app.followUpOwner.email"
                /></span>
                <span v-if="holderOf(app)" class="all-meta" data-testid="applications-all-holder"
                  ><EmailAddress :words="holderOf(app) ?? ''"
                /></span>
              </span>
            </button>
          </li>
        </ul>
      </template>
    </ListFrame>

    <VendorDrawer
      ref="drawerPanel"
      :market="market"
      :details="details"
      :email="drawer.email.value"
      :tab="drawer.tab.value"
      @close="drawer.close()"
      @update:tab="drawer.setTab"
      @infoUpdated="infoUpdated"
    >
      <template v-if="opened" #actions>
        <div class="drawer-verdict" data-testid="applications-all-drawer-verdict">
          <p class="drawer-status">
            <span :class="statusChip(opened.status)">{{ statusLabel(opened.status) }}</span>
            <span
              v-if="verdictGiverLine(opened)"
              class="all-meta"
              data-testid="applications-all-drawer-giver"
              ><EmailAddress :words="verdictGiverLine(opened) ?? ''"
            /></span>
            <span
              v-if="reviewerOf(opened)"
              class="all-meta"
              data-testid="applications-all-drawer-reviewer"
              ><EmailAddress :words="reviewerOf(opened) ?? []"
            /></span>
            <span
              v-if="holderOf(opened)"
              class="all-meta"
              data-testid="applications-all-drawer-holder"
              ><EmailAddress :words="holderOf(opened) ?? ''"
            /></span>
          </p>
          <p
            v-if="verdictMessage"
            class="drawer-message"
            role="alert"
            data-testid="applications-all-verdict-message"
          >
            {{ verdictMessage }}
          </p>
          <VerdictUndoLine
            v-if="undoInDrawer && undoOffered"
            :line="undoOffered.line"
            :refusal="undoRefusal"
            :busy="undoing || saving"
            testid="applications-all-drawer-undo"
            @undo="undoLast"
          />
          <p
            v-if="decides && !decidesOpened"
            class="all-meta change-reason"
            data-testid="applications-all-drawer-change-reason"
          >
            {{ changeRefusal }}
          </p>
          <p
            v-if="openedDealtElsewhere"
            class="drawer-dealt"
            data-testid="applications-all-drawer-dealt-warning"
          >
            <EmailAddress :words="dealtWarning(openedDealtElsewhere)" />
          </p>
          <div v-if="decidesOpened" class="drawer-buttons">
            <button
              type="button"
              class="btn btn--destructive btn--compact"
              :disabled="saving"
              data-testid="applications-all-reject"
              @click="give(ApplicationStatus.ReviewerRejected)"
            >
              Reject
            </button>
            <button
              type="button"
              class="btn btn--secondary btn--compact"
              :disabled="saving || opened.status === ApplicationStatus.NeedsFollowUp"
              data-testid="applications-all-follow-up"
              @click="followUpOpen = true"
            >
              Needs follow-up
            </button>
            <button
              type="button"
              class="btn btn--primary btn--compact"
              :disabled="saving"
              data-testid="applications-all-approve"
              @click="give(ApplicationStatus.ReviewerApproved)"
            >
              Approve
            </button>
          </div>
        </div>
      </template>
    </VendorDrawer>

    <AppDialog
      :open="asking !== null"
      :title="askingTitle"
      testid="applications-all-confirm"
      :confirmLabel="asking ? VERDICT_WORDS[asking]?.verb : ''"
      :destructive="asking === ApplicationStatus.ReviewerRejected"
      :submission="selection"
      @close="asking = null"
      @submit="decideSelection"
    >
      <p class="all-confirm">
        Each is written only if it is still as you see it here; any that another reviewer has
        changed or has open is skipped, and said so.
        <template v-if="asking === ApplicationStatus.NeedsFollowUp">
          You will own the follow-ups.</template
        >
      </p>
      <p v-if="askingDealtLine" class="all-confirm" data-testid="applications-all-confirm-dealt">
        {{ askingDealtLine }}
      </p>
    </AppDialog>

    <ExportVendorsDialog
      :open="exporting"
      :market-id="marketId"
      :seed="exportSeed"
      @close="exporting = false"
    />

    <FollowUpDialog
      :open="followUpOpen"
      :applicantEmail="opened?.applicantEmail ?? ''"
      :people="people"
      :me="me"
      :writing="noteWriting"
      :unread="notesUnread"
      :writesNotes="writesNotes"
      :submission="followUp"
      @close="followUpOpen = false"
      @confirm="markFollowUp"
      @readNotes="drawerPanel?.loadNotes()"
    />
  </div>
</template>

<style scoped>
.all-view {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.all-mine {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.all-view .all-assigned {
  flex: 1 1 22rem;
  flex-flow: row wrap;
  align-items: center;
  gap: var(--space-1) var(--space-2);
  min-width: 0;
  max-width: 28rem;
}

.all-view .all-assigned :deep(.field-label) {
  margin-bottom: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  white-space: nowrap;
}

.all-view .all-assigned :deep(.field) {
  flex: 1 1 14rem;
  width: auto;
  min-width: 0;
}

.all-selection {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mark);
  border-radius: var(--radius-control);
  background: var(--on-fill);
}

.all-selected {
  margin-right: auto;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.all-result {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.all-result p,
.all-result ul {
  margin: 0;
}

.all-result-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
}

.all-result ul {
  padding-left: var(--space-4);
  color: var(--mm-text-muted);
}

.all-confirm {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.all-select-all {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.all-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.all-row {
  --first-line: max(var(--target-min), 2 * var(--space-2) + 1lh);
  display: flex;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  font-size: var(--text-sm);
  line-height: normal;
}

.all-row:hover {
  border-color: var(--mark);
}

.all-row-picked {
  border-color: var(--mark);
  background: var(--on-fill);
}

.all-row-picked .all-email,
.all-row-picked .all-meta {
  color: var(--mm-text-muted-on-beige);
}

.all-row-picked .chip--neutral {
  background: var(--mm-white);
}

.all-row:has(.all-row-button:focus-visible) {
  outline: var(--focus-border-width) solid var(--focus-border);
  outline-offset: var(--focus-border-offset);
}

.all-tick {
  flex: 0 0 auto;
  display: grid;
  grid-template-rows: var(--first-line) 1fr;
  align-items: center;
  justify-items: center;
  min-width: var(--target-min);
  padding: 0 var(--space-3);
  cursor: pointer;
}

.all-tick:has(input:disabled) {
  cursor: not-allowed;
}

.all-tick input:focus-visible {
  outline: var(--focus-border-width) solid var(--focus-border);
  outline-offset: var(--focus-border-width);
}

.all-row-button {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, max(14rem, 33%)) minmax(8rem, 1fr) minmax(min(22rem, 40%), 1fr);
  align-items: start;
  gap: var(--space-3);
  padding: calc((var(--first-line) - 1lh) / 2) var(--space-3);
  border: 0;
  border-radius: var(--radius-control);
  background: none;
  text-align: left;
  cursor: pointer;
}

.all-row-button:not(:first-child) {
  padding-left: 0;
}

.all-row-button:focus-visible {
  outline: none;
}

.all-list-no-leading .all-row-button {
  grid-template-columns: minmax(0, max(14rem, 33%)) minmax(min(22rem, 40%), 1fr);
}

.all-who {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.all-name {
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.all-email,
.all-meta {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.all-leading {
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.all-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}

@media (width <= 640px) {
  .all-row-button,
  .all-list-no-leading .all-row-button {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1);
  }
}

.drawer-verdict {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.drawer-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
}

.change-reason {
  margin: 0;
}

.drawer-message,
.drawer-dealt {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  font-size: var(--text-sm);
  color: var(--mm-text-yellow-on-tint);
  overflow-wrap: anywhere;
}

.drawer-buttons {
  display: flex;
  gap: var(--space-2);
}
</style>

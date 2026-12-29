<script lang="ts">
export const REREAD_MS = 15_000;
</script>

<script setup lang="ts">
import { MarketAction, mayTake } from '@/utils/marketActions';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { api, getApiErrorMessage } from '@/utils/api';
import { MarketPhase } from '@/assets/types/datatypes';
import { getShortDate, getTimestampTime } from '@/utils/utils';
import { tableInWords } from '@/utils/placementChange';
import { vendorMatches, type VendorNames } from '@/utils/vendorIdentity';
import MarketFrame from '@/components/MarketFrame.vue';
import SearchPicker, { type PickerGroup, type PickerOption } from '@/components/SearchPicker.vue';
import VendorDrawer from '@/components/VendorDrawer.vue';
import AttendanceMap from '@/components/attendance/AttendanceMap.vue';
import { laidOutLocations, openLocationId } from '@/components/attendance/laidOutLocations';
import { rosterSeats } from '@/components/daymap/dayMap';
import { PEOPLE_CAP } from '@/utils/personChoice';
import PinnedTools from '@/components/PinnedTools.vue';
import SegmentedControl, { type SegmentedOption } from '@/components/SegmentedControl.vue';
import ToolGroup from '@/components/ToolGroup.vue';
import ToolRow from '@/components/ToolRow.vue';
import VendorNameButton from '@/components/VendorNameButton.vue';
import VendorNotes from '@/components/VendorNotes.vue';
import ListFreshness from '@/components/ListFreshness.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import DoorCodeScreen from '@/components/DoorCodeScreen.vue';
import DoorRosterPrint, { type PrintedRow } from '@/components/DoorRosterPrint.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import { offersDoorCode } from '@/utils/doorCode';
import { useVendorDetails } from '@/utils/vendorDetails';
import { useVendorDrawer } from '@/utils/vendorDrawer';
import { useVendorNotes } from '@/utils/vendorNotes';
import { calendarToday } from '@/utils/marketGuide';
import { useOpenMarket } from '@/utils/openMarket';
import { signedInEmail } from '@/utils/signedIn';
import { withoutQueryKey } from '@/utils/routeQuery';
import { useServerRead } from '@/utils/useServerRead';
import { useUpdatedWords } from '@/utils/useUpdatedWords';

type RosterState = 'expected' | 'here' | 'here_elsewhere' | 'here_without_seat';

interface RosterRow {
  date: string;
  vendorEmail: string;
  vendorName: string;
  vendorFullName?: string;
  vendorBusinessName?: string;
  tableCode: string | null;
  tableChoice: string | null;
  section: string | null;
  location: string | null;
  state: RosterState;
  checkedInTableCode: string | null;
  checkedInAt: string | null;
  checkedInBy: string | null;
  checkedInVia?: string | null;
  checkedOutAt?: string | null;
  checkedOutBy?: string | null;
  checkedOutVia?: string | null;
}

type DoorWrite = 'check-in' | 'undo-check-in' | 'check-out' | 'undo-check-out';

const NOT_WRITTEN: Record<DoorWrite, string> = {
  'check-in': 'That check-in was not recorded.',
  'undo-check-in': 'That check-in was not undone.',
  'check-out': 'That check-out was not recorded.',
  'undo-check-out': 'That check-out was not undone.',
};

type Show = 'all' | 'not-checked-in' | 'checked-in' | 'checked-out';

interface Roster {
  dates: string[];
  roster: RosterRow[];
}

const route = useRoute();
const router = useRouter();

const marketId = computed(() => String(route.params.marketId ?? ''));
const { market } = useOpenMarket(marketId);

const rosterRead = useServerRead<string, Roster>(
  () => marketId.value || null,
  (id) =>
    api
      .get<Partial<Roster>>(`/markets/${encodeURIComponent(id)}/attendance`, {
        timeout: REREAD_MS,
      })
      .then(({ data }) => ({ dates: data.dates ?? [], roster: data.roster ?? [] })),
  {
    failure: 'Attendance could not be loaded.',
    refreshFailure: 'Could not update. The roster is as it was last read.',
  },
);
const dates = computed(() => rosterRead.data.value?.dates ?? []);
const roster = computed(() => rosterRead.data.value?.roster ?? []);
const readAt = rosterRead.readAt;
const updatedWords = useUpdatedWords(readAt);
const wasRead = computed(() => rosterRead.data.value !== null);
const firstFailure = ref<{ key: string; sentence: string } | null>(null);
watch(
  [rosterRead.phase, rosterRead.sentence],
  ([phase, sentence]) => {
    if (phase === 'failed' && rosterRead.key.value)
      firstFailure.value = { key: rosterRead.key.value, sentence };
    else if (phase !== 'loading') firstFailure.value = null;
  },
  { flush: 'sync' },
);
const readError = computed(() => {
  if (rosterRead.phase.value === 'failed') return rosterRead.sentence.value;
  const kept = firstFailure.value;
  return rosterRead.phase.value === 'loading' && kept?.key === rosterRead.key.value
    ? kept.sentence
    : '';
});
const isLoading = computed(() => rosterRead.phase.value === 'loading' && !readError.value);
const hasRoster = computed(() => !isLoading.value && dates.value.length > 0);
const refreshing = computed(() => rosterRead.phase.value === 'refreshing');
const refreshError = computed(() =>
  rosterRead.phase.value === 'refresh_failed' || rosterRead.phase.value === 'refreshing'
    ? rosterRead.sentence.value
    : '',
);
const refusal = ref<{ key: string; sentence: string } | null>(null);
const errorMessage = computed(() =>
  refusal.value && refusal.value.key === rosterRead.key.value ? refusal.value.sentence : '',
);
watch(
  rosterRead.key,
  () => {
    refusal.value = null;
    firstFailure.value = null;
  },
  { flush: 'sync' },
);
const show = ref<Show>('all');
const search = ref('');
const busyRows = ref<ReadonlySet<string>>(new Set());

const selectedDate = computed(() => {
  const asked = String(route.query.date ?? '');
  if (dates.value.includes(asked)) return asked;
  const today = calendarToday();
  return dates.value.find((d) => d >= today) ?? dates.value[dates.value.length - 1] ?? '';
});

function chooseDate(date: string) {
  void router.replace({ query: { ...route.query, date } });
}

const laidOut = computed(() => laidOutLocations(market.value?.setupObject));
const locationId = computed(() =>
  openLocationId(laidOut.value, String(route.query.location ?? '')),
);

function chooseLocation(location: string) {
  void router.replace({ query: { ...route.query, location } });
}

type View = 'list' | 'map';
const VIEWS: readonly SegmentedOption[] = [
  { id: 'list', label: 'List' },
  { id: 'map', label: 'Map' },
];
const view = computed<View>(() => (route.query.view === 'map' ? 'map' : 'list'));

function chooseView(next: View) {
  const query = withoutQueryKey(route.query, 'view');
  void router.replace({ query: next === 'map' ? { ...query, view: 'map' } : query });
}

function showListFromMap() {
  show.value = 'all';
  chooseView('list');
}

const signedInAs = computed(() => (signedInEmail() ?? '').toLowerCase());

const names = computed<VendorNames>(() => {
  const out: Record<string, string> = {};
  for (const row of roster.value) if (row.vendorName) out[row.vendorEmail] = row.vendorName;
  return out;
});
const fullNames = computed<VendorNames>(() => {
  const out: Record<string, string> = {};
  for (const row of roster.value) if (row.vendorFullName) out[row.vendorEmail] = row.vendorFullName;
  return out;
});
const businessNames = computed<VendorNames>(() => {
  const out: Record<string, string> = {};
  for (const row of roster.value) {
    const business = (row.vendorBusinessName ?? '').trim();
    if (business) out[row.vendorEmail] = business;
  }
  return out;
});

const canCheckIn = computed(
  () =>
    market.value?.phase === MarketPhase.MarketDays && mayTake(market.value, MarketAction.CheckIn),
);

const offersTheDoorCode = computed(() => offersDoorCode(market.value));
const showingDoorCode = ref(false);

function hasSeat(row: RosterRow): boolean {
  return row.state !== 'here_without_seat';
}

function showsUnder(row: RosterRow): Exclude<Show, 'all'> {
  if (!row.checkedInAt) return 'not-checked-in';
  return row.checkedOutAt ? 'checked-out' : 'checked-in';
}

const today = computed(() => {
  const day = roster.value.filter((row) => row.date === selectedDate.value && hasSeat(row));
  const under = (which: Show) => day.filter((row) => showsUnder(row) === which).length;
  return {
    expected: day.length,
    here: day.filter((row) => row.checkedInAt).length,
    notCheckedIn: under('not-checked-in'),
    checkedIn: under('checked-in'),
    checkedOut: under('checked-out'),
  };
});

const filters = computed<{ id: Show; label: string; count: number }[]>(() => [
  { id: 'all', label: 'All', count: today.value.expected },
  { id: 'not-checked-in', label: 'Not checked in', count: today.value.notCheckedIn },
  { id: 'checked-in', label: 'Checked in', count: today.value.checkedIn },
  { id: 'checked-out', label: 'Checked out', count: today.value.checkedOut },
]);

const checkInOpen = computed(() => !!selectedDate.value && selectedDate.value <= calendarToday());

const shownToday = computed(() => {
  const term = search.value.trim().toLowerCase();
  return roster.value.filter((row) => {
    if (row.date !== selectedDate.value) return false;
    if (show.value !== 'all' && showsUnder(row) !== show.value) return false;
    if (!term) return true;
    if ((row.tableCode ?? '').toLowerCase().includes(term)) return true;
    return vendorMatches(term, row.vendorEmail, names.value, fullNames.value, businessNames.value);
  });
});
const shown = computed(() => shownToday.value.filter(hasSeat));
const shownWithoutSeat = computed(() => shownToday.value.filter((row) => !hasSeat(row)));
const withoutSeatToday = computed(
  () => roster.value.filter((row) => row.date === selectedDate.value && !hasSeat(row)).length,
);
const unseatedHeading = computed(
  () => `Checked in, with no table on this date (${withoutSeatToday.value})`,
);

const lists = computed(() =>
  [
    { key: 'seated', heading: '', rows: shown.value },
    { key: 'unseated', heading: unseatedHeading.value, rows: shownWithoutSeat.value },
  ].filter((list) => list.rows.length > 0),
);

function printedRow(row: RosterRow): PrintedRow {
  return {
    key: rowKey(row),
    email: row.vendorEmail,
    name: row.vendorName,
    business: businessNames.value[row.vendorEmail],
    table: whereTheySit(row),
    here: row.checkedInAt ? status(row) : null,
  };
}
const dayRows = computed(() => roster.value.filter((row) => row.date === selectedDate.value));
const printedSeated = computed(() => dayRows.value.filter(hasSeat).map(printedRow));
const printedUnseated = computed(() =>
  dayRows.value.filter((row) => !hasSeat(row)).map(printedRow),
);

const mapSearchGroups = computed<PickerGroup[]>(() => [
  {
    options: dayRows.value.map((row) => ({
      value: row.vendorEmail,
      label: row.vendorName || row.vendorEmail,
      address: !row.vendorName,
      detail: [businessNames.value[row.vendorEmail], whereTheySit(row)].filter(Boolean).join(', '),
    })),
  },
]);
const dayRowByEmail = computed(() => new Map(dayRows.value.map((row) => [row.vendorEmail, row])));

function findsOnMap(option: PickerOption, words: string): boolean {
  const term = words.toLowerCase();
  const tableCode = dayRowByEmail.value.get(option.value)?.tableCode ?? '';
  return (
    tableCode.toLowerCase().includes(term) ||
    vendorMatches(term, option.value, names.value, fullNames.value, businessNames.value)
  );
}

async function pickOnMap(email: string): Promise<void> {
  if (!email) return;
  const seat = rosterSeats(roster.value, selectedDate.value, laidOut.value).seats.find(
    (each) => each.key === email,
  );
  const location = seat
    ? laidOut.value.find((each) => each.layout.tables.some((one) => one.id === seat.tableId))?.id
    : undefined;
  if (location && location !== locationId.value) {
    await router.replace({ query: { ...route.query, location } });
  }
  drawer.open(email);
}

function printRoster(): void {
  window.print();
}

interface ChipWords {
  when: string;
  by: string;
  where?: string;
}

function chipText(words: ChipWords): string {
  return words.by ? `${words.when} ${words.by}` : words.when;
}

function statusWords(row: RosterRow): ChipWords {
  if (!row.checkedInAt) return { when: 'Not checked in', by: '' };
  return {
    ...arrival(row, getTimestampTime(row.checkedInAt), 'Checked in '),
    where: elsewhere(row),
  };
}

function status(row: RosterRow): string {
  const at = getTimestampTime(row.checkedInAt ?? '');
  const where = elsewhere(row);
  return chipText(arrival(row, at, '')) + (where ? `, ${where.replaceAll(' ', '\u00a0')}` : '');
}

function arrival(row: RosterRow, at: string, said: string): ChipWords {
  if (row.checkedInVia === 'door_code') return { when: `Scanned in at ${at}`, by: '' };
  return { when: `${said}${at}`, by: byWhom(row.checkedInBy) };
}

function elsewhere(row: RosterRow): string {
  if (row.state !== 'here_elsewhere') return '';
  return `at table ${row.checkedInTableCode}`;
}

function byWhom(organizer: string | null | undefined): string {
  if (!organizer) return '';
  return `by ${organizer.toLowerCase() === signedInAs.value ? 'you' : organizer}`;
}

function departure(row: RosterRow): ChipWords {
  const at = getTimestampTime(row.checkedOutAt ?? '');
  if (row.checkedOutVia === 'door_code') return { when: `Scanned out at ${at}`, by: '' };
  return { when: `Checked out ${at}`, by: byWhom(row.checkedOutBy) };
}

function statusTone(row: RosterRow): string {
  return row.state === 'here' ? 'chip--positive' : 'chip--attention';
}

function whereTheySit(row: RosterRow): string {
  return row.tableCode ? `Table ${tableInWords(row.tableCode, row.tableChoice ?? '')}` : 'No table';
}

function rowKey(row: RosterRow): string {
  return `${row.date}|${row.vendorEmail}`;
}

function whoFor(row: RosterRow): string {
  return row.vendorName || row.vendorEmail;
}

function retry(): void {
  firstFailure.value = null;
  void rosterRead.reread();
}

let rereading: ReturnType<typeof setInterval> | null = null;
function tick(): void {
  if (document.visibilityState !== 'visible') return;
  if (rosterRead.phase.value === 'loading' || refreshing.value) return;
  void rosterRead.reread();
}
function backInView(): void {
  if (document.visibilityState === 'visible') void rosterRead.reread();
}
onMounted(() => {
  rereading = setInterval(tick, REREAD_MS);
  document.addEventListener('visibilitychange', backInView);
  window.addEventListener('online', backInView);
});
onUnmounted(() => {
  if (rereading) clearInterval(rereading);
  document.removeEventListener('visibilitychange', backInView);
  window.removeEventListener('online', backInView);
});

function busyKey(forMarket: string, row: RosterRow): string {
  return `${forMarket}|${rowKey(row)}`;
}

function isBusy(row: RosterRow): boolean {
  return busyRows.value.has(busyKey(marketId.value, row));
}

function holdBusy(key: string, busy: boolean): void {
  const rows = new Set(busyRows.value);
  if (busy) rows.add(key);
  else rows.delete(key);
  busyRows.value = rows;
}

async function write(row: RosterRow, what: DoorWrite) {
  const forMarket = rosterRead.key.value;
  if (!forMarket) return;
  const busy = busyKey(forMarket, row);
  holdBusy(busy, true);
  refusal.value = null;
  const key = rowKey(row);
  const body = { vendorEmail: row.vendorEmail, date: row.date };
  const outcome = await rosterRead.holdWhile(async (id) => {
    const checkIn = `/markets/${encodeURIComponent(id)}/attendance`;
    const checkOut = `${checkIn}/check-out`;
    let answered: Partial<RosterRow>;
    if (what === 'check-in') {
      const { data } = await api.post<{ checkedInAt: string }>(checkIn, body);
      answered = {
        state: 'here',
        checkedInTableCode: row.tableCode,
        checkedInAt: data.checkedInAt,
        checkedInBy: signedInEmail(),
        checkedInVia: null,
      };
    } else if (what === 'undo-check-in') {
      await api.delete(checkIn, { data: body });
      answered = {
        state: 'expected',
        checkedInTableCode: null,
        checkedInAt: null,
        checkedInBy: null,
        checkedInVia: null,
      };
    } else if (what === 'check-out') {
      const { data } = await api.post<{
        checkedOutAt: string;
        checkedOutBy: string | null;
        checkedOutVia: string | null;
      }>(checkOut, body);
      answered = {
        checkedOutAt: data.checkedOutAt,
        checkedOutBy: data.checkedOutBy,
        checkedOutVia: data.checkedOutVia,
      };
    } else {
      await api.delete(checkOut, { data: body });
      answered = { checkedOutAt: null, checkedOutBy: null, checkedOutVia: null };
    }
    rosterRead.adopt(id, (held) => ({
      ...held,
      roster: held.roster.flatMap((one) => {
        if (rowKey(one) !== key) return [one];
        if (!hasSeat(one) && what === 'undo-check-in') return [];
        return [{ ...one, ...answered }];
      }),
    }));
  });
  holdBusy(busy, false);
  if (outcome.kind === 'failed') {
    refusal.value = {
      key: forMarket,
      sentence: getApiErrorMessage(outcome.error, NOT_WRITTEN[what]),
    };
  }
}

const {
  load: loadNotes,
  entryFor,
  writing: noteWriting,
} = useVendorNotes(marketId, {
  nameFor: (email) =>
    roster.value.find((row) => row.vendorEmail.toLowerCase() === email)?.vendorName ?? null,
});
const canWriteNotes = computed(() => mayTake(market.value, MarketAction.WriteVendorNotes));

const details = useVendorDetails(marketId, market);
const drawer = useVendorDrawer();
</script>

<template>
  <MarketFrame :market="market" @retry="retry">
    <PinnedTools v-if="hasRoster" testid="attendance-tools">
      <template #tools>
        <ToolRow testid="attendance-toolbar">
          <label>
            <span class="visually-hidden">Market date</span>
            <select
              class="field field--select field--compact door-select"
              name="attendance-date-select"
              data-testid="attendance-date-select"
              :value="selectedDate"
              @change="chooseDate(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="date in dates" :key="date" :value="date">
                {{ getShortDate(date) }}
              </option>
            </select>
          </label>
          <label v-if="view === 'map' && laidOut.length > 1">
            <span class="visually-hidden">Location</span>
            <select
              class="field field--select field--compact door-select"
              name="attendance-location-select"
              data-testid="attendance-location-select"
              :value="locationId"
              @change="chooseLocation(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="location in laidOut" :key="location.id" :value="location.id">
                {{ location.name }}
              </option>
            </select>
          </label>
          <template #end>
            <div class="door-end">
              <ToolGroup>
                <SegmentedControl
                  :options="VIEWS"
                  label="Show as"
                  testid="attendance-view"
                  :modelValue="view"
                  @update:modelValue="chooseView($event as View)"
                />
              </ToolGroup>
              <ToolGroup>
                <button
                  type="button"
                  class="btn btn--secondary btn--compact"
                  data-testid="attendance-print"
                  @click="printRoster"
                >
                  Print roster
                </button>
                <button
                  v-if="offersTheDoorCode"
                  type="button"
                  class="btn btn--secondary btn--compact"
                  data-testid="attendance-door-code"
                  @click="showingDoorCode = true"
                >
                  Door code
                </button>
              </ToolGroup>
              <ToolGroup>
                <ListFreshness
                  testid="attendance"
                  :readAt="readAt"
                  :refreshing="refreshing"
                  failed=""
                  :showTime="false"
                  @refresh="retry"
                />
              </ToolGroup>
              <p
                v-if="refreshError"
                class="door-refresh-error"
                role="alert"
                data-testid="attendance-refresh-error"
              >
                {{ refreshError }}
              </p>
            </div>
          </template>
        </ToolRow>
        <ToolRow testid="attendance-bar">
          <h2 class="door-summary" data-testid="attendance-summary">
            {{ today.here }} of {{ today.expected }} checked in
          </h2>
          <div v-if="view === 'list'" class="door-show" role="group" aria-label="Show">
            <button
              v-for="filter in filters"
              :key="filter.id"
              type="button"
              class="btn btn--secondary btn--compact"
              :aria-pressed="show === filter.id"
              :data-words="`${filter.label} ${filter.count}`"
              :data-testid="`attendance-show-${filter.id}`"
              @click="show = filter.id"
            >
              {{ filter.label }} {{ filter.count }}
            </button>
          </div>
          <SearchPicker
            v-if="view === 'map'"
            class="door-search"
            label="Find a vendor"
            hideLabel
            placeholder="Name, email or table"
            testid="attendance-map-search"
            compact
            listOver
            clearsOnChoice
            :cap="PEOPLE_CAP"
            :groups="mapSearchGroups"
            :finds="findsOnMap"
            modelValue=""
            @update:modelValue="pickOnMap($event as string)"
          />
          <input
            v-else
            v-model="search"
            type="search"
            name="attendance-search"
            class="field field--compact door-search"
            aria-label="Find a vendor"
            placeholder="Name, email or table"
            data-testid="attendance-search"
          />
        </ToolRow>
      </template>

      <div class="door">
        <p v-if="errorMessage" class="door-error" role="alert">{{ errorMessage }}</p>
        <AttendanceMap
          v-if="view === 'map'"
          :market="market"
          :rows="roster"
          :date="selectedDate"
          :openVendor="drawer.email.value"
          :hereWithoutSeat="withoutSeatToday"
          :updated="updatedWords"
          @open="drawer.open($event)"
          @showList="showListFromMap"
        />
        <template v-else>
          <p v-if="updatedWords" class="door-updated" data-testid="attendance-updated">
            {{ updatedWords }}
          </p>
          <p v-if="today.expected === 0 && withoutSeatToday === 0" class="door-note">
            Nobody is assigned on this date.
          </p>
          <p v-else-if="lists.length === 0" class="door-note">Nobody matches.</p>
          <div v-if="lists.length > 0" class="door-lists">
            <div class="door-columns" :class="{ 'door-columns--read': !canCheckIn }">
              <template v-for="list in lists" :key="list.key">
                <h3
                  v-if="list.heading"
                  class="door-heading"
                  data-testid="attendance-unseated-heading"
                >
                  {{ list.heading }}
                </h3>
                <ul class="door-list" :data-testid="`attendance-list-${list.key}`">
                  <li
                    v-for="row in list.rows"
                    :key="rowKey(row)"
                    class="door-row"
                    :class="{ 'door-row--read': !canCheckIn }"
                    data-testid="attendance-row"
                    :data-vendor="row.vendorEmail"
                  >
                    <span class="door-top">
                      <span class="door-who">
                        <VendorNameButton
                          :email="row.vendorEmail"
                          :names="names"
                          :business="businessNames[row.vendorEmail]"
                          testid="attendance-vendor"
                          @open="drawer.open(row.vendorEmail)"
                        />
                      </span>
                      <span v-if="canCheckIn" class="door-action">
                        <button
                          v-if="!row.checkedInAt && checkInOpen"
                          type="button"
                          class="btn btn--primary btn--compact"
                          :disabled="isBusy(row)"
                          :aria-label="`Check in ${whoFor(row)}`"
                          data-testid="attendance-check-in"
                          @click="write(row, 'check-in')"
                        >
                          Check in
                        </button>
                        <button
                          v-else-if="row.checkedInAt && !row.checkedOutAt"
                          type="button"
                          class="btn btn--primary btn--compact"
                          :disabled="isBusy(row)"
                          :aria-label="`Check out ${whoFor(row)}`"
                          data-testid="attendance-check-out"
                          @click="write(row, 'check-out')"
                        >
                          Check out
                        </button>
                      </span>
                    </span>
                    <span class="door-place">
                      <span class="door-table" data-testid="attendance-row-table">{{
                        whereTheySit(row)
                      }}</span>
                      <span class="door-chips">
                        <span class="door-line">
                          <span class="door-pill-line">
                            <button
                              v-if="canCheckIn && row.checkedInAt && !row.checkedOutAt"
                              type="button"
                              class="door-undo"
                              :disabled="isBusy(row)"
                              :aria-label="`Undo ${whoFor(row)}'s check-in`"
                              data-testid="attendance-undo"
                              @click="write(row, 'undo-check-in')"
                            >
                              Undo?
                            </button>
                            <span
                              class="chip door-status"
                              :class="statusTone(row)"
                              data-testid="attendance-row-status"
                              >{{ statusWords(row).when }}</span
                            >
                          </span>
                          <span
                            v-if="statusWords(row).by || statusWords(row).where"
                            class="door-chip-by"
                            data-testid="attendance-row-status-by"
                            ><EmailAddress
                              v-if="statusWords(row).by"
                              :words="statusWords(row).by + (statusWords(row).where ? ',' : '')"
                            /><span v-if="statusWords(row).where" class="door-chip-rest"
                              >{{ statusWords(row).by ? ' ' : ''
                              }}<span class="door-chip-where">{{
                                statusWords(row).where
                              }}</span></span
                            ></span
                          >
                        </span>
                        <span v-if="row.checkedOutAt" class="door-line">
                          <span class="door-pill-line">
                            <button
                              v-if="canCheckIn"
                              type="button"
                              class="door-undo"
                              :disabled="isBusy(row)"
                              :aria-label="`Undo ${whoFor(row)}'s check-out`"
                              data-testid="attendance-undo-check-out"
                              @click="write(row, 'undo-check-out')"
                            >
                              Undo?
                            </button>
                            <span
                              class="chip chip--neutral door-out"
                              data-testid="attendance-row-out"
                              >{{ departure(row).when }}</span
                            >
                          </span>
                          <span
                            v-if="departure(row).by"
                            class="door-chip-by"
                            data-testid="attendance-row-out-by"
                            ><EmailAddress :words="departure(row).by"
                          /></span>
                        </span>
                      </span>
                    </span>
                    <VendorNotes
                      class="door-notes"
                      :marketId="marketId"
                      :email="row.vendorEmail"
                      :entry="entryFor(row.vendorEmail)"
                      :writing="noteWriting(row.vendorEmail)"
                      :canWrite="canWriteNotes"
                      onlyWhenNoted
                      :testid="`attendance-notes-${row.vendorEmail}`"
                      @changed="loadNotes"
                    />
                  </li>
                </ul>
              </template>
            </div>
          </div>
        </template>
      </div>
    </PinnedTools>
    <div v-else class="door">
      <ReadFailed v-if="readError" name="attendance" :message="readError" @retry="retry" />
      <p v-if="isLoading" class="door-note">Loading…</p>
      <p v-else-if="wasRead && dates.length === 0" class="door-note">
        This market has no dates yet.
      </p>
    </div>
    <VendorDrawer
      :market="market"
      :details="details"
      :email="drawer.email.value"
      :tab="drawer.tab.value"
      @close="drawer.close()"
      @update:tab="drawer.setTab"
      @notesChanged="loadNotes"
    />
    <DoorRosterPrint
      v-if="dates.length && market"
      :marketName="market.name"
      :date="selectedDate"
      :expected="today.expected"
      :seated="printedSeated"
      :unseated="printedUnseated"
      :unseatedHeading="unseatedHeading"
    />
    <DoorCodeScreen
      v-if="showingDoorCode && market"
      :marketId="marketId"
      :marketName="market.name"
      @close="showingDoorCode = false"
    />
  </MarketFrame>
</template>

<style scoped>
.door {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-6);
  color: var(--mm-black);
}

.door-select {
  width: auto;
  font-variant-numeric: tabular-nums;
}

.door-end {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2) var(--space-3);
}

.door-refresh-error {
  flex-basis: 100%;
  contain: inline-size;
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-xs);
  text-align: end;
}

.door-show {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.door-summary {
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.door-search {
  flex: 1 1 240px;
  min-width: 0;
}

.door-search :deep(.search-picker-list) {
  right: auto;
  width: min(100%, 32rem);
}

.door-updated {
  margin: 0 0 calc(-1 * var(--space-3));
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
  text-align: end;
}

.door-heading {
  margin: var(--space-2) 0 0;
  font-size: var(--text-md);
  font-weight: 600;
}

.door-lists {
  container: door-list / inline-size;
}

.door-columns {
  display: grid;
  grid-template-columns: minmax(14rem, max-content) minmax(16rem, 1fr) auto auto;
  gap: var(--space-4);
}

.door-columns--read {
  grid-template-columns: minmax(14rem, max-content) minmax(16rem, 1fr) auto;
}

.door-heading,
.door-list,
.door-row {
  grid-column: 1 / -1;
}

.door-list,
.door-row {
  display: grid;
  grid-template-columns: subgrid;
}

.door-list {
  row-gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.door-row {
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
}

.door-notes {
  grid-column: 1 / -1;
  grid-row: 2;
}

.door-top,
.door-place {
  display: contents;
}

.door-table {
  grid-column: 1;
  grid-row: 1;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.door-who {
  grid-column: 2;
  grid-row: 1;
  display: flex;
  min-width: 0;
}

.door-chips {
  grid-column: 3;
  grid-row: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-1);
}

.door-chip-by {
  min-width: 0;
  max-width: 100%;
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
  line-height: 1.5;
  text-align: end;
  white-space: nowrap;
}

.door-chip-by :deep(.email-address) {
  white-space: normal;
}

.door-chip-rest {
  white-space: normal;
}

.door-chip-where {
  display: inline-block;
  overflow-wrap: break-word;
  text-wrap: balance;
}

.door-line,
.door-pill-line {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-1);
}

.door-undo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--target-min);
  min-height: var(--target-min);
  padding: 0 var(--space-1);
  border: none;
  border-radius: var(--radius-control);
  background: none;
  color: var(--mm-text-muted);
  font: inherit;
  font-size: var(--text-xs);
  text-decoration: underline;
  white-space: nowrap;
  cursor: pointer;
}

.door-undo:hover:not(:disabled) {
  color: var(--mm-black);
}

.door-undo:disabled {
  text-decoration: none;
  cursor: not-allowed;
}

.door-action {
  grid-column: 4;
  grid-row: 1;
  display: grid;
}

.door-action::before {
  content: 'Check out';
  grid-area: 1 / 1;
  padding: 0 var(--space-3);
  border: 1px solid transparent;
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  visibility: hidden;
}

.door-action > .btn {
  grid-area: 1 / 1;
  width: 100%;
}

.door-note {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.door-error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

@media (width <= 640px) {
  .door {
    padding: var(--space-4);
  }

  .door-end {
    justify-content: flex-start;
    gap: var(--space-2);
  }

  .door-refresh-error {
    text-align: start;
  }
}

@container door-list (width < 64rem) {
  .door-columns,
  .door-list {
    display: flex;
    flex-direction: column;
  }

  .door-row {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'top'
      'place';
    gap: var(--space-2) var(--space-3);
  }

  .door-top {
    grid-area: top;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .door-who {
    flex: 1 1 min-content;
  }

  .door-who :deep(.vendor-identity-name),
  .door-who :deep(.vendor-identity-email),
  .door-who :deep(.email-address) {
    overflow-wrap: break-word;
  }

  .door-place {
    grid-area: place;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .door-table {
    min-width: 0;
  }

  .door-chips {
    flex-flow: row wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-inline-start: auto;
  }

  .door-row:not(.door-row--read) .door-chips {
    flex-flow: column;
    gap: var(--space-1);
    max-width: 100%;
  }

  .door-pill-line {
    flex-wrap: wrap-reverse;
  }

  .door-line {
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-hairline);
  }

  .door-pill-line:has(.door-undo) + .door-chip-by {
    pointer-events: none;
    /* stylelint-disable-next-line declaration-property-value-allowed-list -- the "Undo?" target's slack around the chip's one line: a length from --target-min and the chip's height, not a spacing step */
    margin-top: calc((var(--text-xs) * 1.5 + 2 * var(--space-hairline) - var(--target-min)) / 2);
  }

  .door-action {
    margin-inline-start: auto;
  }

  .door-action:empty {
    display: none;
  }

  .door-notes {
    grid-area: auto;
    grid-column: 1;
    grid-row: 3;
  }
}
</style>

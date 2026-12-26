<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useApplicationStore } from '@/stores/application';
import { calendarToday } from '@/utils/marketGuide';
import { seatLine } from '@/utils/applicantOutcome';
import { getFormattedDate, getTimestampTime } from '@/utils/utils';
import {
  atTheDoorLine,
  cameAndLeft,
  checkInSection,
  onlyOrganizersCheckIn,
  scannedCodeRefusal,
  type CheckInSection,
} from '@/utils/vendorPage';
import { isWholeDoorCode } from '@/utils/doorCode';
import type { ApplicantSeat } from '@/assets/types/datatypes';
import { tableInWords } from '@/utils/placementChange';

const props = defineProps<{ marketSlug: string }>();

const store = useApplicationStore();

const today = ref(calendarToday());
function readToday() {
  today.value = calendarToday();
}

const section = computed<CheckInSection>(() =>
  store.page
    ? checkInSection(store.page, store.application, today.value)
    : { mode: 'none', today: null, others: [] },
);

const selfCheckIn = computed(() => Boolean(store.page?.selfCheckIn));

const atTheDoor = computed(() =>
  !selfCheckIn.value && section.value.today ? atTheDoorLine(section.value.today) : null,
);

const typed = ref('');
const typedOut = ref('');
const doing = ref<'in' | 'undo-in' | 'out' | 'undo-out' | null>(null);
const busy = computed(() => doing.value !== null);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);

const typedIsWhole = computed(() => isWholeDoorCode(typed.value));
const typedOutIsWhole = computed(() => isWholeDoorCode(typedOut.value));

async function checkIn(code: string, scanned: boolean) {
  const seat = section.value.today;
  if (!seat) return;
  doing.value = 'in';
  error.value = null;
  const vendor = store.applicantEmail;
  const result = await store.checkIn(seat.date, code);
  doing.value = null;
  if (result.ok) {
    typed.value = '';
    return;
  }
  if (result.signedOut && scanned) store.holdDoorCode(props.marketSlug, code, vendor);
  error.value = result.message;
}

async function checkInTyped() {
  readToday();
  if (!typedIsWhole.value || busy.value) return;
  await checkIn(typed.value, false);
}

async function checkOut() {
  readToday();
  const seat = section.value.today;
  if (!seat || !typedOutIsWhole.value || busy.value) return;
  doing.value = 'out';
  error.value = null;
  const result = await store.checkOut(seat.date, typedOut.value);
  doing.value = null;
  if (result.ok) typedOut.value = '';
  else error.value = result.message;
}

async function undo(what: 'undo-in' | 'undo-out') {
  const seat = section.value.today;
  if (!seat) return;
  doing.value = what;
  error.value = null;
  const result = await (what === 'undo-in'
    ? store.undoCheckIn(seat.date)
    : store.undoCheckOut(seat.date));
  doing.value = null;
  if (!result.ok) error.value = result.message;
}

async function useScannedCode() {
  if (!store.isAuthenticatedFor(props.marketSlug)) return;
  const code = store.takeDoorCode(props.marketSlug);
  if (!code || !store.page) return;
  if (onlyOrganizersCheckIn(store.page)) return;
  readToday();
  notice.value = scannedCodeRefusal(store.page, store.application, today.value);
  if (notice.value) return;
  const seat = section.value.today;
  if (seat?.checkedOutAt) return;
  if (seat?.checkedInAt) {
    typedOut.value = code;
    return;
  }
  await checkIn(code, true);
}

watch(
  () => store.heldDoorCode,
  () => void useScannedCode(),
);

function onVisible() {
  if (document.visibilityState === 'visible') readToday();
}

onMounted(() => {
  document.addEventListener('visibilitychange', onVisible);
  void useScannedCode();
});
onUnmounted(() => document.removeEventListener('visibilitychange', onVisible));

function dayOf(seat: ApplicantSeat): string {
  return getFormattedDate(seat.date) ?? seat.date;
}

function tableOf(seat: ApplicantSeat): string {
  return [tableInWords(seat.tableCode, seat.tableChoice), seat.location].filter(Boolean).join(', ');
}

function whenOf(seat: ApplicantSeat): string | null {
  return cameAndLeft(seat, getTimestampTime);
}

function recordOf(seat: ApplicantSeat): string {
  const said = whenOf(seat);
  return said ? said.charAt(0).toUpperCase() + said.slice(1) : 'Not checked in';
}
</script>

<template>
  <p v-if="notice" class="check-in-notice" role="status" data-testid="vendor-check-in-notice">
    {{ notice }}
  </p>

  <section
    v-if="section.mode === 'door'"
    class="check-in"
    aria-labelledby="vendor-check-in-title"
    data-testid="vendor-check-in"
  >
    <h2 id="vendor-check-in-title" class="check-in-title">Check-in</h2>

    <article v-if="section.today" class="seat seat--today" data-testid="vendor-check-in-today">
      <p class="seat-day"><span class="chip chip--informational">Today</span></p>
      <p class="seat-date">{{ dayOf(section.today) }}</p>
      <p class="seat-table">{{ tableOf(section.today) }}</p>

      <div v-if="section.today.checkedInAt" class="seat-done">
        <span class="chip chip--positive" data-testid="vendor-check-in-done">
          Checked in at {{ getTimestampTime(section.today.checkedInAt) }}
        </span>
        <span
          v-if="section.today.checkedOutAt"
          class="chip chip--informational"
          data-testid="vendor-check-out-done"
        >
          Checked out at {{ getTimestampTime(section.today.checkedOutAt) }}
        </span>
        <template v-if="selfCheckIn">
          <button
            v-if="section.today.checkedOutAt"
            type="button"
            class="btn btn--secondary"
            :disabled="busy"
            data-testid="vendor-check-out-undo-btn"
            @click="undo('undo-out')"
          >
            {{ doing === 'undo-out' ? 'Undoing…' : 'Undo' }}
          </button>
          <button
            v-else
            type="button"
            class="btn btn--secondary"
            :disabled="busy"
            data-testid="vendor-check-in-undo-btn"
            @click="undo('undo-in')"
          >
            {{ doing === 'undo-in' ? 'Undoing…' : 'Undo' }}
          </button>
        </template>
      </div>

      <template v-if="!selfCheckIn">
        <p v-if="atTheDoor" class="seat-at-door" data-testid="vendor-check-in-at-door">
          {{ atTheDoor }}
        </p>
      </template>

      <template v-else-if="!section.today.checkedInAt">
        <p v-if="doing === 'in' && !typed" class="seat-busy" data-testid="vendor-check-in-busy">
          Checking you in…
        </p>

        <form
          v-else
          class="seat-form"
          data-testid="vendor-check-in-form"
          @submit.prevent="checkInTyped"
        >
          <div class="seat-field">
            <label class="field-label" for="vendor-check-in-code">Door code</label>
            <input
              id="vendor-check-in-code"
              v-model="typed"
              class="field"
              type="text"
              inputmode="text"
              autocapitalize="characters"
              autocomplete="off"
              spellcheck="false"
              maxlength="9"
              placeholder="K7M 4QP"
              aria-describedby="vendor-check-in-code-help"
              data-testid="vendor-check-in-code-input"
            />
            <p id="vendor-check-in-code-help" class="seat-help">
              Type the code under the QR code at the door.
            </p>
          </div>
          <button
            type="submit"
            class="btn btn--primary"
            :disabled="busy || !typedIsWhole"
            data-testid="vendor-check-in-btn"
          >
            {{ doing === 'in' ? 'Checking in…' : 'Check in' }}
          </button>
        </form>
      </template>

      <form
        v-else-if="!section.today.checkedOutAt"
        class="seat-form"
        data-testid="vendor-check-out-form"
        @submit.prevent="checkOut"
      >
        <div class="seat-field">
          <label class="field-label" for="vendor-check-out-code">Door code</label>
          <input
            id="vendor-check-out-code"
            v-model="typedOut"
            class="field"
            type="text"
            inputmode="text"
            autocapitalize="characters"
            autocomplete="off"
            spellcheck="false"
            maxlength="9"
            placeholder="K7M 4QP"
            aria-describedby="vendor-check-out-code-help"
            data-testid="vendor-check-out-code-input"
          />
          <p id="vendor-check-out-code-help" class="seat-help">
            Type the code under the QR code at the door.
          </p>
        </div>
        <button
          type="submit"
          class="btn btn--primary"
          :disabled="busy || !typedOutIsWhole"
          data-testid="vendor-check-out-btn"
        >
          {{ doing === 'out' ? 'Checking out…' : 'Check out' }}
        </button>
      </form>

      <p v-if="error" class="seat-error" role="alert" data-testid="vendor-check-in-error">
        {{ error }}
      </p>
    </article>

    <ul v-if="section.others.length" class="seat-list" data-testid="vendor-check-in-other-days">
      <li v-for="seat in section.others" :key="seat.date">
        {{ seatLine(seat) }}
        <span v-if="whenOf(seat)" class="seat-when">({{ whenOf(seat) }})</span>
      </li>
    </ul>
  </section>

  <section
    v-else-if="section.mode === 'record'"
    class="check-in"
    aria-labelledby="vendor-check-in-record-title"
    data-testid="vendor-check-in-record"
  >
    <h2 id="vendor-check-in-record-title" class="check-in-title">Where you sat</h2>
    <p class="check-in-ended">This market has ended.</p>
    <ul class="seat-list">
      <li
        v-for="seat in section.others"
        :key="seat.date"
        class="seat-record"
        data-testid="vendor-check-in-record-seat"
      >
        {{ seatLine(seat) }}
        <span class="seat-when">{{ recordOf(seat) }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.check-in {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.check-in-title {
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--mm-black);
  margin: 0;
}

.seat {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-6);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
}

.seat p {
  margin: 0;
}

.seat-date {
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.seat-table {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.seat-done {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.seat-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-top: var(--space-2);
}

.seat-field {
  display: flex;
  flex-direction: column;
}

.seat-help {
  margin: var(--space-1) 0 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.check-in-ended {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.seat-busy,
.seat-at-door {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.seat-error {
  font-size: var(--text-sm);
  color: var(--mm-red);
}

.seat-list {
  margin: 0;
  padding-left: var(--space-6);
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.seat-when {
  color: var(--mm-text-muted);
}

.seat-record .seat-when {
  display: block;
}

.check-in-notice {
  margin: 0;
  background: var(--mm-chip-informational);
  border: 1px solid var(--mm-blue);
  border-radius: var(--radius-control);
  padding: var(--space-4);
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--mm-blue);
}
</style>

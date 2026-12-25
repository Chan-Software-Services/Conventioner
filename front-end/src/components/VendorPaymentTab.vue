<script setup lang="ts">
import { computed, inject, onScopeDispose, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import ChangeOwedDialog from '@/components/ChangeOwedDialog.vue';
import RecordPaymentDialog from '@/components/RecordPaymentDialog.vue';
import RowMenu from '@/components/RowMenu.vue';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { useServerRead } from '@/utils/useServerRead';
import { getFormattedTimestamp } from '@/utils/utils';
import { dateLabel } from '@/utils/vendorDetails';
import {
  PAYMENT_WRITTEN,
  accountAsItStands,
  balanceChip,
  balanceText,
  entryChange,
  entryText,
  lineSource,
  loadAccount,
  money,
  removePayment,
  useCalculatedPrice,
  type Payment,
  type PaymentLine,
  type VendorAccount,
} from '@/utils/payments';

const props = defineProps<{
  marketId: string;
  email: string;
  canRecord: boolean;
  canChangeOwed?: boolean;
  canAdjustPaid?: boolean;
}>();

const emit = defineEmits<{
  changed: [];
}>();

type AccountKey = readonly [marketId: string, email: string];

const accountRead = useServerRead<AccountKey, VendorAccount>(
  () => (props.marketId && props.email ? [props.marketId, props.email] : null),
  ([marketId, email]) => loadAccount(marketId, email),
  { failure: 'Their payments could not be loaded.' },
);
const { phase, sentence, key: openOn } = accountRead;
const account = accountRead.data;
const accountName = computed(() => openOn.value?.join('\n') ?? '');

type Open =
  | { kind: 'payment' | 'refund' }
  | { kind: 'edit'; entry: Payment }
  | { kind: 'owed'; line: PaymentLine }
  | { kind: 'calculated'; line: PaymentLine }
  | { kind: 'remove'; entry: Payment };
const open = ref<Open | null>(null);
const confirmSpent = ref(false);

function show(dialog: Open): void {
  confirmSpent.value = false;
  open.value = dialog;
}

let moves = 0;
watch(
  openOn,
  () => {
    moves += 1;
    open.value = null;
    confirmSpent.value = false;
  },
  { flush: 'sync' },
);

let gone = false;
onScopeDispose(() => (gone = true));
const paymentWritten = inject(PAYMENT_WRITTEN, null);
function sending(write: Promise<VendorAccount>): void {
  const sentAt = moves;
  const sentOn = openOn.value;
  write.then(
    () => {
      if (gone) paymentWritten?.();
      else if (moves !== sentAt) {
        readAgainIfBack(sentOn, sentAt);
        emit('changed');
      }
    },
    () => undefined,
  );
}

function readAgainIfBack(on: AccountKey | null, sentAt: number): void {
  if (on && moves !== sentAt && accountName.value === on.join('\n')) void accountRead.reread();
}

function saved(on: AccountKey | null, updated: VendorAccount): void {
  if (on) accountRead.adopt(on, () => updated);
  open.value = null;
  emit('changed');
}

function refreshed(on: AccountKey | null, updated: VendorAccount): void {
  if (on) accountRead.adopt(on, () => updated);
  emit('changed');
}

const entryDialog = computed(() => {
  const dialog = open.value;
  if (dialog?.kind === 'payment' || dialog?.kind === 'refund')
    return { mode: dialog.kind, entry: null };
  if (dialog?.kind === 'edit') return { mode: 'edit' as const, entry: dialog.entry };
  return null;
});
const owedLine = computed(() => (open.value?.kind === 'owed' ? open.value.line : null));
const confirming = computed(() =>
  open.value?.kind === 'calculated' || open.value?.kind === 'remove' ? open.value : null,
);
const confirmSubmission = useDialogSubmit({
  opening: () => confirming.value,
  failure: 'That change could not be saved.',
});
const { sending: confirmSending } = confirmSubmission;

const confirmText = computed(() => {
  const dialog = confirming.value;
  if (!dialog || !account.value) return null;
  if (dialog.kind === 'calculated') {
    const price = dialog.line.priceCents;
    return {
      title: 'Use the calculated price',
      body: `${dateLabel(dialog.line.date)} will owe ${
        price == null ? 'no price' : money(price, account.value)
      }, as the pricing calculates, instead of ${money(dialog.line.owedCents ?? 0, account.value)}.`,
      confirm: 'Use the calculated price',
    };
  }
  const what = dialog.entry.kind === 'refund' ? 'refund' : 'payment';
  return {
    title: `Remove this ${what}`,
    body: `The ${money(Math.abs(dialog.entry.cents), account.value)} ${what} comes off what they paid. It stays listed as removed, with who removed it and when.`,
    confirm: `Remove ${what}`,
  };
});

async function confirm(): Promise<void> {
  const dialog = confirming.value;
  const on = openOn.value;
  const sentAt = moves;
  if (!dialog || !on || confirmSpent.value) return;
  const [marketId, email] = on;
  await confirmSubmission.submit(
    () => {
      const write =
        dialog.kind === 'calculated'
          ? useCalculatedPrice(marketId, email, dialog.line.date)
          : removePayment(marketId, dialog.entry.id);
      write.then(
        () => {
          if (gone) paymentWritten?.();
        },
        () => undefined,
      );
      return write;
    },
    {
      done: (updated) => saved(on, updated),
      refused: (err) => {
        const standing = accountAsItStands(err);
        if (standing) {
          refreshed(on, standing);
          confirmSpent.value = true;
        }
      },
      late: (answer) => {
        const standing = answer.ok ? answer.answer : accountAsItStands(answer.error);
        if (standing) refreshed(on, standing);
        if (answer.ok) readAgainIfBack(on, sentAt);
      },
    },
  );
}

function lineItems(line: PaymentLine) {
  return [
    { id: 'owed', label: 'Change the amount owed' },
    ...(line.owedSetBy ? [{ id: 'calculated', label: 'Use the calculated price' }] : []),
  ];
}

function onLineMenu(line: PaymentLine, id: string): void {
  show(id === 'calculated' ? { kind: 'calculated', line } : { kind: 'owed', line });
}

const ENTRY_ITEMS = [
  { id: 'edit', label: 'Edit' },
  { id: 'remove', label: 'Remove', destructive: true },
];

function onEntryMenu(entry: Payment, id: string): void {
  show(id === 'remove' ? { kind: 'remove', entry } : { kind: 'edit', entry });
}

const state = computed(() => account.value?.balanceState ?? 'none');

function owedText(cents: number | null): string {
  return cents == null || !account.value ? 'No price' : money(cents, account.value);
}

function dateParts(date: string): { weekday: string; day: string } {
  const label = dateLabel(date);
  const comma = label.indexOf(', ');
  return comma < 0
    ? { weekday: '', day: label }
    : { weekday: label.slice(0, comma), day: label.slice(comma + 2) };
}

function struckPrice(line: PaymentLine): boolean {
  return !!line.owedSetBy && line.priceCents != null && line.priceCents !== line.owedCents;
}
</script>

<template>
  <section class="payment-tab" data-testid="payment-tab">
    <p v-if="phase === 'loading'" class="payment-note">Loading…</p>
    <p v-else-if="phase === 'failed'" class="payment-note">{{ sentence }}</p>

    <template v-else-if="account">
      <div class="payment-totals" data-testid="payment-totals">
        <dl class="payment-figures">
          <div class="payment-figure">
            <dt>Owed</dt>
            <dd data-testid="payment-owed">{{ money(account.owedCents, account) }}</dd>
          </div>
          <div class="payment-figure">
            <dt>Paid</dt>
            <dd data-testid="payment-paid">{{ money(account.paidCents, account) }}</dd>
          </div>
        </dl>
        <span
          class="chip"
          :class="balanceChip(account.balanceState)"
          :data-state="state"
          data-testid="payment-balance"
        >
          {{ balanceText(account) }}
        </span>
      </div>

      <div class="payment-group" data-testid="payment-days">
        <h3 class="payment-heading">Table-days</h3>
        <p v-if="account.lines.length === 0" class="payment-note">
          No table yet, so nothing is owed.
        </p>
        <ul v-else class="payment-list">
          <li
            v-for="line in account.lines"
            :key="line.date"
            class="payment-line"
            :data-date="line.date"
            data-testid="payment-line"
          >
            <div class="payment-line-main" data-testid="payment-line-main">
              <span class="payment-line-date"
                ><span class="payment-date" data-testid="payment-line-date"
                  ><template v-if="dateParts(line.date).weekday"
                    >{{ dateParts(line.date).weekday }},{{ ' ' }}</template
                  ><span class="payment-day" data-testid="payment-line-day">{{
                    dateParts(line.date).day
                  }}</span></span
                ></span
              >
              <span class="payment-line-seat" data-testid="payment-line-source"
                >{{ lineSource(line).text
                }}<template v-if="lineSource(line).freedOn"
                  >{{ ' '
                  }}<span class="payment-entry-when">{{ lineSource(line).freedOn }}</span></template
                ></span
              >
              <span v-if="line.owedSetBy" class="payment-line-seat" data-testid="payment-line-set">
                {{ line.owedByFree ? 'Removed when the table was freed, by' : 'Set by' }}
                {{ line.owedSetBy }},
                <span class="payment-entry-when">{{
                  getFormattedTimestamp(line.owedSetAt) || line.owedSetAt
                }}</span>
              </span>
            </div>
            <div class="payment-end">
              <span class="payment-amounts" data-testid="payment-line-amounts">
                <s
                  v-if="struckPrice(line)"
                  class="payment-struck"
                  data-testid="payment-line-price"
                  :aria-label="`Calculated ${owedText(line.priceCents)}`"
                  >{{ owedText(line.priceCents) }}</s
                >
                <span class="payment-amount" data-testid="payment-line-owed">
                  {{ owedText(line.owedCents) }}
                </span>
              </span>
              <RowMenu
                v-if="canChangeOwed"
                :label="`Change what ${dateLabel(line.date)} owes`"
                :items="lineItems(line)"
                testid="payment-line-menu"
                @select="onLineMenu(line, $event)"
              />
            </div>
          </li>
        </ul>
      </div>

      <div class="payment-group" data-testid="payment-payments">
        <div class="payment-group-head">
          <h3 class="payment-heading">Payments</h3>
          <div class="payment-actions">
            <button
              v-if="canAdjustPaid"
              type="button"
              class="btn btn--secondary btn--compact"
              data-testid="payment-refund"
              @click="show({ kind: 'refund' })"
            >
              Record refund
            </button>
            <button
              v-if="canRecord"
              type="button"
              class="btn btn--secondary btn--compact"
              data-testid="payment-record"
              @click="show({ kind: 'payment' })"
            >
              Record payment
            </button>
          </div>
        </div>
        <p v-if="account.payments.length === 0" class="payment-note">No payments recorded.</p>
        <ul v-else class="payment-list">
          <li
            v-for="payment in account.payments"
            :key="payment.id"
            class="payment-entry"
            :class="{ 'payment-entry--removed': payment.removedAt }"
            :data-kind="payment.kind"
            data-testid="payment-entry"
          >
            <div class="payment-line-main" data-testid="payment-entry-main">
              <span class="payment-entry-what"
                >{{ entryText(payment) }}{{ ' '
                }}<span class="payment-date" data-testid="payment-entry-date"
                  ><template v-if="dateParts(payment.paidOn).weekday"
                    >{{ dateParts(payment.paidOn).weekday }},{{ ' ' }}</template
                  ><span class="payment-day" data-testid="payment-entry-day">{{
                    dateParts(payment.paidOn).day
                  }}</span></span
                ></span
              >
              <span v-if="payment.note" class="payment-entry-note">{{ payment.note }}</span>
              <span class="payment-entry-who" data-testid="payment-entry-who">
                Recorded by {{ payment.recordedBy }},
                <span class="payment-entry-when">{{
                  getFormattedTimestamp(payment.recordedAt) || payment.recordedAt
                }}</span>
              </span>
              <span
                v-if="entryChange(payment)"
                class="payment-entry-who"
                data-testid="payment-entry-change"
              >
                {{ entryChange(payment)?.verb }} by {{ entryChange(payment)?.by }},
                <span class="payment-entry-when">{{
                  getFormattedTimestamp(entryChange(payment)?.at) || entryChange(payment)?.at
                }}</span>
              </span>
            </div>
            <div class="payment-end">
              <span class="payment-amounts" data-testid="payment-entry-amounts">
                <component
                  :is="payment.removedAt ? 's' : 'span'"
                  class="payment-amount"
                  data-testid="payment-entry-amount"
                  >{{ money(payment.cents, account) }}</component
                >
              </span>
              <RowMenu
                v-if="canAdjustPaid && !payment.removedAt"
                :label="`Change the ${money(Math.abs(payment.cents), account)} ${payment.kind}`"
                :items="ENTRY_ITEMS"
                testid="payment-entry-menu"
                @select="onEntryMenu(payment, $event)"
              />
              <span v-else-if="canAdjustPaid" class="payment-menu-room" aria-hidden="true" />
            </div>
          </li>
        </ul>
      </div>
    </template>

    <Teleport to="body">
      <RecordPaymentDialog
        :key="`record ${accountName}`"
        :open="!!entryDialog"
        :marketId="marketId"
        :email="email"
        :currency="account?.currency"
        :mode="entryDialog?.mode"
        :entry="entryDialog?.entry"
        @close="open = null"
        @saved="saved(openOn, $event)"
        @refreshed="refreshed(openOn, $event)"
        @sending="sending"
      />
      <ChangeOwedDialog
        :key="`owed ${accountName}`"
        :open="!!owedLine"
        :marketId="marketId"
        :email="email"
        :line="owedLine"
        :currency="account?.currency ?? null"
        @close="open = null"
        @saved="saved(openOn, $event)"
        @refreshed="refreshed(openOn, $event)"
        @sending="sending"
      />
      <AppDialog
        :open="!!confirmText"
        :title="confirmText?.title ?? ''"
        testid="payment-confirm"
        :confirm-label="confirmSending ? 'Saving…' : confirmText?.confirm"
        :confirm-disabled="confirmSpent"
        :destructive="confirming?.kind === 'remove'"
        :submission="confirmSubmission"
        @close="open = null"
        @submit="confirm"
      >
        <p class="payment-confirm-body" data-testid="payment-confirm-body">
          {{ confirmText?.body }}
        </p>
      </AppDialog>
    </Teleport>
  </section>
</template>

<style scoped>
.payment-tab {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.payment-note {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.payment-totals {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-4);
}

.payment-totals,
.payment-group {
  padding: var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
}

.payment-figures {
  display: flex;
  gap: var(--space-6);
  margin: 0;
}

.payment-figure dt {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.payment-figure dd {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--mm-black);
}

.payment-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.payment-group-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.payment-heading {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-sm);
  color: var(--mm-green);
}

.payment-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.payment-line,
.payment-entry {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2) var(--space-4);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.payment-line-main {
  flex: 1 1 7.5rem;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-hairline);
}

.payment-line-date,
.payment-entry-what {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.payment-line-seat,
.payment-entry-who {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.payment-entry-when {
  white-space: nowrap;
}

.payment-date {
  display: inline-block;
  max-width: 100%;
}

.payment-day {
  white-space: nowrap;
}

.payment-entry-note {
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.payment-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-left: auto;
}

.payment-end {
  flex-shrink: 0;
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: var(--space-4);
}

.payment-end > .row-menu {
  display: flex;
}

.payment-amounts {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
}

.payment-menu-room {
  flex-shrink: 0;
  width: var(--target-min);
}

.payment-struck {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.payment-entry--removed .payment-entry-what,
.payment-entry--removed .payment-entry-note,
.payment-entry--removed .payment-amount {
  color: var(--mm-text-muted);
}

.payment-confirm-body {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.payment-amount {
  flex-shrink: 0;
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  color: var(--mm-black);
}
</style>

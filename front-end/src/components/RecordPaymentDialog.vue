<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import { getApiErrorMessage } from '@/utils/api';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import {
  PAYMENT_METHODS,
  accountAsItStands,
  editPayment,
  recordPayment,
  recordRefund,
  today,
  type NewPayment,
  type Payment,
  type PaymentMethod,
  type VendorAccount,
  currencyOf,
  money,
} from '@/utils/payments';
import { centsFromText } from '@/utils/pricing';
import { useAmountField } from '@/utils/useAmountField';

const props = defineProps<{
  open: boolean;
  marketId: string;
  email: string;
  currency?: string | null;
  mode?: 'payment' | 'refund' | 'edit';
  entry?: Payment | null;
}>();
const emit = defineEmits<{
  close: [];
  saved: [account: VendorAccount];
  refreshed: [account: VendorAccount];
  sending: [write: Promise<VendorAccount>];
}>();

const amount = ref('');
const method = ref<PaymentMethod>('e-transfer');
const paidOn = ref(today());
const note = ref('');
const submission = useDialogSubmit({
  opening: () => props.open,
  failure: 'It could not be recorded.',
});
const { sending } = submission;
let requestKey = '';

const account = computed(() => ({ currency: props.currency ?? null }));

const amountField = useAmountField(amount, () => currencyOf(account.value));

const isRefund = computed(
  () => props.mode === 'refund' || (props.mode === 'edit' && props.entry?.kind === 'refund'),
);
const title = computed(() => {
  if (props.mode === 'edit') return isRefund.value ? 'Edit refund' : 'Edit payment';
  return isRefund.value ? 'Record refund' : 'Record payment';
});
const confirmLabel = computed(() => {
  if (sending.value) return props.mode === 'edit' ? 'Saving…' : 'Recording…';
  return props.mode === 'edit' ? 'Save' : title.value;
});

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    const entry = props.mode === 'edit' ? props.entry : null;
    amount.value = entry ? money(Math.abs(entry.cents), account.value) : '';
    method.value = entry?.method ?? 'e-transfer';
    paidOn.value = entry?.paidOn ?? today();
    note.value = entry?.note ?? '';
    requestKey = props.mode === 'edit' ? '' : crypto.randomUUID();
  },
  { immediate: true },
);

const cents = computed(() => {
  const typed = centsFromText(amount.value);
  return typed ? typed : null;
});
const amountError = computed(() =>
  amount.value.trim() && cents.value === null ? 'Type an amount, such as 35 or 35.50.' : '',
);
const ready = computed(() => cents.value !== null && !!paidOn.value);

function send(fields: NewPayment): Promise<VendorAccount> {
  if (props.mode === 'edit' && props.entry) {
    return editPayment(props.marketId, props.entry.id, fields);
  }
  return isRefund.value
    ? recordRefund(props.marketId, props.email, fields, requestKey)
    : recordPayment(props.marketId, props.email, fields, requestKey);
}

async function save(): Promise<void> {
  if (!ready.value || cents.value === null) return;
  const fields: NewPayment = {
    cents: cents.value,
    method: method.value,
    paidOn: paidOn.value,
    note: note.value.trim(),
  };
  const failure =
    props.mode === 'edit' ? 'The change could not be saved.' : 'It could not be recorded.';
  await submission.submit(
    () => {
      const write = send(fields);
      emit('sending', write);
      return write;
    },
    {
      done: (account) => emit('saved', account),
      refused: (err) => {
        const standing = accountAsItStands(err);
        if (standing) emit('refreshed', standing);
        return getApiErrorMessage(err, failure);
      },
      late: (answer) => {
        const standing = answer.ok ? answer.answer : accountAsItStands(answer.error);
        if (standing) emit('refreshed', standing);
      },
    },
  );
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="title"
    testid="record-payment"
    anchored
    :confirm-label="confirmLabel"
    :confirm-disabled="!ready"
    :submission="submission"
    @close="emit('close')"
    @submit="save"
  >
    <p v-if="isRefund && mode !== 'edit'" class="record-payment-intro">
      Record a refund once the money is given back: it comes off what they paid.
    </p>
    <div class="record-payment-fields">
      <label class="record-payment-field">
        <span class="field-label">Amount{{ currency ? ` (${currency})` : '' }}</span>
        <input
          id="record-payment-amount"
          v-model="amount"
          type="text"
          inputmode="decimal"
          class="field"
          autocomplete="off"
          :aria-invalid="!!amountError"
          :aria-describedby="amountError ? 'record-payment-amount-error' : undefined"
          data-testid="record-payment-amount"
          @focus="amountField.onFocus"
          @blur="amountField.onBlur"
          @pointerdown="amountField.onPointerdown"
          @click="amountField.onClick"
        />
        <span
          v-if="amountError"
          id="record-payment-amount-error"
          class="record-payment-error"
          role="alert"
          data-testid="record-payment-amount-error"
          >{{ amountError }}</span
        >
      </label>

      <fieldset class="record-payment-field">
        <legend class="field-label">{{ isRefund ? 'Given back by' : 'Paid by' }}</legend>
        <div class="record-payment-methods">
          <label v-for="option in PAYMENT_METHODS" :key="option.id" class="record-payment-radio">
            <input
              v-model="method"
              type="radio"
              name="record-payment-method"
              :value="option.id"
              :data-testid="`record-payment-method-${option.id}`"
            />
            <span>{{ option.label }}</span>
          </label>
        </div>
      </fieldset>

      <label class="record-payment-field">
        <span class="field-label">{{ isRefund ? 'Given back on' : 'Paid on' }}</span>
        <input
          id="record-payment-date"
          v-model="paidOn"
          type="date"
          class="field"
          required
          data-testid="record-payment-date"
        />
      </label>

      <label class="record-payment-field">
        <span class="field-label">Note (optional)</span>
        <textarea
          id="record-payment-note"
          v-model="note"
          class="field field--textarea"
          rows="2"
          maxlength="500"
          data-testid="record-payment-note"
        />
      </label>
    </div>
  </AppDialog>
</template>

<style scoped>
.record-payment-intro {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.record-payment-fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.record-payment-field {
  display: flex;
  flex-direction: column;
  border: none;
  padding: 0;
  margin: 0;
}

.record-payment-field legend {
  padding: 0;
}

.record-payment-methods {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-6);
}

.record-payment-radio {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.record-payment-error {
  margin-top: var(--space-1);
  font-size: var(--text-xs);
  color: var(--mm-red);
}
</style>

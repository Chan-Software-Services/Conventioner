<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import {
  accountAsItStands,
  currencyOf,
  money,
  setAmountOwed,
  type PaymentLine,
  type VendorAccount,
} from '@/utils/payments';
import { centsFromText } from '@/utils/pricing';
import { useAmountField } from '@/utils/useAmountField';
import { dateLabel } from '@/utils/vendorDetails';

const props = defineProps<{
  open: boolean;
  marketId: string;
  email: string;
  line: PaymentLine | null;
  currency: string | null;
}>();
const emit = defineEmits<{
  close: [];
  saved: [account: VendorAccount];
  refreshed: [account: VendorAccount];
  sending: [write: Promise<VendorAccount>];
}>();

const amount = ref('');
const submission = useDialogSubmit({
  opening: () => props.open,
  failure: 'The amount owed could not be changed.',
});
const { sending } = submission;
const account = computed(() => ({ currency: props.currency }));

const amountField = useAmountField(amount, () => currencyOf(account.value));

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    amount.value = money(props.line?.owedCents ?? 0, account.value);
  },
  { immediate: true },
);

const cents = computed(() => centsFromText(amount.value) ?? null);
const amountError = computed(() =>
  cents.value === null ? 'Type an amount, such as 0, 35 or 35.50.' : '',
);

const sentence = computed(() => {
  const line = props.line;
  if (!line || cents.value === null || cents.value === line.owedCents) return '';
  const was = line.owedCents == null ? 'no price' : money(line.owedCents, account.value);
  return `${dateLabel(line.date)} will owe ${money(cents.value, account.value)} instead of ${was}.`;
});
const ready = computed(() => cents.value !== null && cents.value !== props.line?.owedCents);

async function save(): Promise<void> {
  const line = props.line;
  const owed = cents.value;
  if (!ready.value || !line || owed === null) return;
  await submission.submit(
    () => {
      const write = setAmountOwed(props.marketId, props.email, line.date, owed);
      emit('sending', write);
      return write;
    },
    {
      done: (account) => emit('saved', account),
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
    :open="open && !!line"
    title="Change the amount owed"
    testid="change-owed"
    anchored
    :confirm-label="sending ? 'Saving…' : 'Set amount owed'"
    :confirm-disabled="!ready"
    :submission="submission"
    @close="emit('close')"
    @submit="save"
  >
    <div class="change-owed-body">
      <p v-if="line" class="change-owed-note">
        The pricing calculates
        {{ line.priceCents == null ? 'no price' : money(line.priceCents, account) }} for this day.
        Set $0.00 to waive it.
      </p>
      <label class="change-owed-field">
        <span class="field-label">Amount owed{{ currency ? ` (${currency})` : '' }}</span>
        <input
          id="change-owed-amount"
          v-model="amount"
          type="text"
          inputmode="decimal"
          class="field"
          autocomplete="off"
          :aria-invalid="!!amountError"
          :aria-describedby="amountError ? 'change-owed-amount-error' : 'change-owed-sentence'"
          data-testid="change-owed-amount"
          @focus="amountField.onFocus"
          @blur="amountField.onBlur"
          @pointerdown="amountField.onPointerdown"
          @click="amountField.onClick"
        />
        <span
          v-if="amountError"
          id="change-owed-amount-error"
          class="change-owed-error"
          role="alert"
          data-testid="change-owed-amount-error"
          >{{ amountError }}</span
        >
      </label>
      <p
        v-if="sentence"
        id="change-owed-sentence"
        class="change-owed-note"
        data-testid="change-owed-sentence"
      >
        {{ sentence }}
      </p>
    </div>
  </AppDialog>
</template>

<style scoped>
.change-owed-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.change-owed-note {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.change-owed-field {
  display: flex;
  flex-direction: column;
}

.change-owed-error {
  margin-top: var(--space-1);
  font-size: var(--text-xs);
  color: var(--mm-red);
}
</style>

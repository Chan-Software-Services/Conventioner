<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ApplicationForm, FormField } from '@/assets/types/datatypes';
import AppDialog from '@/components/AppDialog.vue';
import ApplicationFormFields from '@/components/application/ApplicationFormFields.vue';
import { api } from '@/utils/api';
import { sortedFormFields } from '@/utils/applicationForm';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

const props = defineProps<{
  open: boolean;
  marketId: string;
  form: ApplicationForm | null | undefined;
  priceReads: readonly string[];
}>();
const emit = defineEmits<{ close: []; added: [email: string] }>();

const name = ref('');
const email = ref('');
const answers = ref<Record<string, unknown>>({});
const submission = useDialogSubmit({
  opening: () => props.open,
  failure: 'The vendor could not be added.',
});
const { sending } = submission;

const asked = computed<FormField[]>(() =>
  sortedFormFields(props.form?.fields ?? [])
    .filter((field) => props.priceReads.includes(field.key))
    .map((field) => ({ ...field, required: field.type !== 'checkbox' })),
);

function answered(field: FormField): boolean {
  const value = answers.value[field.key];
  if (!field.required) return true;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === 'string' ? value.trim() !== '' : value != null;
}

const ready = computed(
  () => !!name.value.trim() && !!email.value.trim() && asked.value.every(answered),
);

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    name.value = '';
    email.value = '';
    answers.value = {};
  },
);

async function add(): Promise<void> {
  if (!ready.value) return;
  const body = {
    name: name.value,
    email: email.value,
    answers: Object.fromEntries(
      asked.value.map((field) => [
        field.key,
        answers.value[field.key] ?? (field.type === 'checkbox' ? false : undefined),
      ]),
    ),
  };
  await submission.submit(
    () =>
      api.post<{ application: { applicantEmail: string } }>(
        `/markets/${encodeURIComponent(props.marketId)}/vendors`,
        body,
      ),
    { done: (response) => emit('added', response.data.application.applicantEmail) },
  );
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Add a vendor"
    testid="add-vendor"
    :confirm-label="sending ? 'Adding…' : 'Add vendor'"
    :confirm-disabled="!ready"
    :submission="submission"
    @close="emit('close')"
    @submit="add"
  >
    <p class="add-vendor-note">
      For someone who never applied. They are added as approved, and you assign them on the
      Assignments page.
    </p>
    <div class="add-vendor-field">
      <label class="add-vendor-label" for="add-vendor-name">
        Name <span class="add-vendor-required">*</span>
      </label>
      <input
        id="add-vendor-name"
        v-model="name"
        type="text"
        autocomplete="off"
        class="field"
        data-testid="add-vendor-name-input"
      />
    </div>
    <div class="add-vendor-field">
      <label class="add-vendor-label" for="add-vendor-email">
        Email <span class="add-vendor-required">*</span>
      </label>
      <input
        id="add-vendor-email"
        v-model="email"
        type="email"
        autocomplete="off"
        class="field"
        data-testid="add-vendor-email-input"
      />
    </div>
    <template v-if="asked.length">
      <p class="add-vendor-note" data-testid="add-vendor-price-note">
        Their price is set by these answers.
      </p>
      <ApplicationFormFields v-model="answers" :fields="asked" prefix="add-vendor" />
    </template>
  </AppDialog>
</template>

<style scoped>
.add-vendor-note {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.add-vendor-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.add-vendor-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.add-vendor-required {
  color: var(--mm-red);
}
</style>

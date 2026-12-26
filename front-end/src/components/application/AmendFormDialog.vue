<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import { api, isMarketChanged } from '@/utils/api';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import {
  SECTION_RANKING_KEY,
  SECTION_RANKING_LABEL,
  TABLE_TYPE_RANKING_KEY,
  TABLE_TYPE_RANKING_LABEL,
  REQUEST_KEY,
  REQUEST_LABEL,
  UNASKABLE_ESSENTIAL_KEYS,
  askedEssentialAnswers,
  planDerivedAskedKeys,
} from '@/utils/essentialFields';
import { fieldKeyError } from '@/utils/applicationForm';
import type { ApplicationForm, EssentialFormOptions, FormField } from '@/assets/types/datatypes';

const props = defineProps<{
  open: boolean;
  marketId: string;
  applicationForm: ApplicationForm | null;
  formRevision: number | null;
  essentialOptions: EssentialFormOptions;
  suggestedFieldLabel?: string;
  suggestedUnasked?: string;
}>();

const emit = defineEmits<{ close: []; amended: [form: ApplicationForm]; changed: [] }>();

const newFieldLabel = ref('');
const newFieldKey = ref('');
const unasked = ref<string[]>([]);
const keyTouched = ref(false);
const submission = useDialogSubmit({
  opening: () => (props.open ? props.marketId : null),
  failure: 'Could not save the form.',
  says: 'self',
});
const { sentence: errorMessage } = submission;

watch(newFieldLabel, (label) => {
  if (keyTouched.value) return;
  newFieldKey.value = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
});

function seedUnasked() {
  unasked.value = [...(props.applicationForm?.unaskedEssentials ?? [])];
  if (props.suggestedUnasked && !unasked.value.includes(props.suggestedUnasked)) {
    unasked.value.push(props.suggestedUnasked);
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    newFieldLabel.value = props.suggestedFieldLabel ?? '';
    keyTouched.value = false;
    seedUnasked();
  },
  { immediate: true },
);

watch(
  () => props.formRevision,
  () => {
    if (props.open) seedUnasked();
  },
);

const UNASKABLE_LABELS: Record<string, string> = {
  [SECTION_RANKING_KEY]: SECTION_RANKING_LABEL,
  [TABLE_TYPE_RANKING_KEY]: TABLE_TYPE_RANKING_LABEL,
  [REQUEST_KEY]: REQUEST_LABEL,
};

const askedNow = computed(() =>
  askedEssentialAnswers({ ...props.essentialOptions, unasked: [] }).map((answer) => answer.key),
);

const togglable = computed(() =>
  UNASKABLE_ESSENTIAL_KEYS.filter((key) => askedNow.value.includes(key)).map((key) => ({
    key,
    label: UNASKABLE_LABELS[key] ?? key,
  })),
);

const existingFields = computed(() => props.applicationForm?.fields ?? []);

const keyError = computed(() => {
  if (!newFieldLabel.value.trim()) return '';
  const key = newFieldKey.value.trim();
  const refusal = fieldKeyError(key);
  if (refusal) return refusal;
  if (existingFields.value.some((field) => field.key === key)) {
    return 'This market already asks a question with that key.';
  }
  return '';
});

const proposed = computed<ApplicationForm>(() => {
  const fields: FormField[] = [...existingFields.value];
  const label = newFieldLabel.value.trim();
  if (label && !keyError.value) {
    fields.push({
      key: newFieldKey.value.trim(),
      label,
      type: 'text',
      required: false,
      options: [],
      order: fields.length,
    } as FormField);
  }
  return {
    ...(props.applicationForm ?? { fields: [] }),
    fields,
    unaskedEssentials: [...unasked.value],
  };
});

function asksNothing(fields: readonly FormField[], unaskedKeys: readonly string[]): boolean {
  return (
    fields.length === 0 &&
    planDerivedAskedKeys({ ...props.essentialOptions, unasked: [...unaskedKeys] }).length === 0
  );
}

const wouldAskNothing = computed(() => asksNothing(proposed.value.fields, unasked.value));

const alreadyAsksNothing = computed(() =>
  asksNothing(existingFields.value, props.applicationForm?.unaskedEssentials ?? []),
);

function remedyLabels(unaskedKeys: readonly string[]): string[] {
  return planDerivedAskedKeys({ ...props.essentialOptions, unasked: [...unaskedKeys] }).map(
    (key) => UNASKABLE_LABELS[key] ?? key,
  );
}

const asksNothingSentence = computed(() => {
  if (!alreadyAsksNothing.value) {
    const kept = remedyLabels(props.applicationForm?.unaskedEssentials ?? []).join(' or ');
    return (
      'That would leave the form asking nothing about what this market offers, so it could not ' +
      `enter Review. Keep asking ${kept}, or add a question.`
    );
  }
  const questions = remedyLabels([]).join(' or ');
  if (!questions) {
    return (
      'The form asks nothing about what this market offers, so it cannot enter Review until you ' +
      'add a question.'
    );
  }
  return (
    'The form asks nothing about what this market offers, so it cannot enter Review. ' +
    `Ask ${questions} again, or add a question.`
  );
});

const changesNothing = computed(
  () =>
    proposed.value.fields.length === existingFields.value.length &&
    unasked.value.length === (props.applicationForm?.unaskedEssentials ?? []).length,
);

const cannotSave = computed(
  () =>
    Boolean(keyError.value) ||
    (wouldAskNothing.value && !alreadyAsksNothing.value) ||
    changesNothing.value,
);

async function save() {
  if (cannotSave.value) return;
  const proposal = proposed.value;
  await submission.submit(
    async () => {
      const { data } = await api.put(`/markets/${props.marketId}/application-form`, {
        ...proposal,
        formRevision: props.formRevision,
      });
      return (data?.application_form ?? proposal) as ApplicationForm;
    },
    {
      done: (form) => {
        emit('amended', form);
        emit('close');
      },
      refused: (err) => {
        if (isMarketChanged(err)) emit('changed');
      },
    },
  );
}
</script>

<template>
  <AppDialog
    :open="open"
    title="Fix the form"
    testid="amend-form"
    size="wide"
    scroll="body"
    anchored
    confirm-label="Save and carry on"
    :confirm-disabled="cannotSave"
    :submission="submission"
    @close="emit('close')"
    @submit="save"
  >
    <p class="amend-lede">
      Your upload and your mapping stay exactly as they are. This saves the market's questions, as
      Market Setup would.
    </p>

    <section v-if="togglable.length" class="amend-section">
      <h3>Questions this market asks</h3>
      <p class="amend-help">
        Turn one off and every applicant is treated equally on it. These are preferences, not
        constraints, so a market can stop asking them.
      </p>
      <label
        v-for="question in togglable"
        :key="question.key"
        class="amend-toggle"
        :data-testid="`amend-form-unask-${question.key}`"
      >
        <input v-model="unasked" type="checkbox" :value="question.key" />
        <span>Stop asking {{ question.label }}</span>
      </label>
    </section>

    <section class="amend-section">
      <h3>Add a question</h3>
      <p class="amend-help">For a column with nowhere to go. Leave it blank to add nothing.</p>
      <label class="amend-field">
        <span class="field-label">Question</span>
        <input
          v-model="newFieldLabel"
          type="text"
          class="field"
          placeholder="e.g. What do you sell?"
          data-testid="amend-form-label-input"
        />
      </label>
      <label v-if="newFieldLabel.trim()" class="amend-field">
        <span class="field-label">Answer key</span>
        <input
          v-model="newFieldKey"
          type="text"
          class="field"
          data-testid="amend-form-key-input"
          @input="keyTouched = true"
        />
        <p v-if="keyError" class="amend-error" data-testid="amend-form-key-error">{{ keyError }}</p>
      </label>
    </section>

    <p
      v-if="wouldAskNothing"
      :class="alreadyAsksNothing ? 'amend-warning' : 'amend-error'"
      data-testid="amend-form-asks-nothing"
    >
      {{ asksNothingSentence }}
    </p>

    <p v-if="errorMessage" class="amend-error" data-testid="amend-form-error">
      {{ errorMessage }}
    </p>
  </AppDialog>
</template>

<style scoped>
.amend-lede {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.amend-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.amend-section h3 {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.amend-help {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.amend-toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.amend-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.amend-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.amend-warning {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-yellow);
}
</style>

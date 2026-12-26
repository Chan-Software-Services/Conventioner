<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type {
  Application,
  ApplicationForm,
  EssentialFormOptions,
  FormField,
} from '@/assets/types/datatypes';
import AppDialog from '@/components/AppDialog.vue';
import UpdateInfoTheirs from '@/components/UpdateInfoTheirs.vue';
import ApplicationFormFields from '@/components/application/ApplicationFormFields.vue';
import EssentialApplicationFields from '@/components/application/EssentialApplicationFields.vue';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { sortedFormFields } from '@/utils/applicationForm';
import {
  ASSIGNMENT_READS,
  CHANGED_SINCE,
  KEEPS_ON_SAVE,
  MATCHES_ON_SAVE,
  asAsked,
  inPlanOrder,
  questionKeys,
  sameAnswer,
  theirAnswer,
  theirAnswers,
  updateOf,
  updatedByLine,
  updateVendorInfo,
} from '@/utils/answerUpdates';
import {
  AVAILABLE_DATES_KEY,
  BUSINESS_NAME_KEY,
  ESSENTIAL_KEY_PREFIX,
  FULL_NAME_KEY,
  MAX_DATES_KEY,
  PREFERRED_NAME_KEY,
  REQUEST_KEY,
  SECTION_RANKING_KEY,
  TABLE_CHOICE_KEY,
  TABLE_SHARE_EMAIL_KEY,
  TABLE_TYPE_RANKING_KEY,
  TIER_PREFERENCE_KEY,
  answerText,
  essentialAnswerText,
} from '@/utils/essentialFields';

const props = defineProps<{
  open: boolean;
  marketId: string;
  application: Application | null;
  form: ApplicationForm | null | undefined;
  options: EssentialFormOptions;
  assignmentRefusal: string | null;
  priceReads?: readonly string[];
}>();
const emit = defineEmits<{
  close: [];
  saved: [application: Application];
  refreshed: [application: Application];
}>();

const ESSENTIAL_QUESTIONS = [
  FULL_NAME_KEY,
  PREFERRED_NAME_KEY,
  BUSINESS_NAME_KEY,
  MAX_DATES_KEY,
  TIER_PREFERENCE_KEY,
  TABLE_CHOICE_KEY,
  TABLE_SHARE_EMAIL_KEY,
  SECTION_RANKING_KEY,
  TABLE_TYPE_RANKING_KEY,
  REQUEST_KEY,
];

const draft = ref<Record<string, unknown>>({});
const touched = ref(new Set<string>());
const submission = useDialogSubmit({
  opening: () => (props.open && props.application ? props.application.id : null),
  failure: 'The update could not be saved.',
});
const { sending } = submission;

const fields = computed<FormField[]>(() =>
  sortedFormFields(props.form?.fields ?? []).filter(
    (field) => !field.key.startsWith(ESSENTIAL_KEY_PREFIX),
  ),
);

const locked = computed<readonly string[]>(() =>
  props.assignmentRefusal ? [...ASSIGNMENT_READS, ...(props.priceReads ?? [])] : [],
);

const priceLocked = computed(() => fields.value.some((field) => locked.value.includes(field.key)));

const now = computed(() => inPlanOrder(asAsked(props.application?.formData ?? {}), props.options));
const theirs = computed(() =>
  props.application ? inPlanOrder(theirAnswers(props.application), props.options) : {},
);

const isEssential = (question: string) => ESSENTIAL_QUESTIONS.includes(question);

const maxDatesOptional = computed(
  () =>
    props.application === null ||
    props.application.formData?.[MAX_DATES_KEY] == null ||
    theirAnswer(props.application, MAX_DATES_KEY) == null,
);

function sameOn(question: string, a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return questionKeys(question).every((key) => sameAnswer(a[key], b[key]));
}

watch(
  () => [props.open, props.application] as const,
  ([open, application]) => {
    if (!open || !application) return;
    draft.value = { ...now.value };
    touched.value = new Set();
  },
  { immediate: true },
);

const changed = computed<Record<string, unknown>>(() => {
  if (!props.application) return {};
  const questions = [
    ...fields.value.map((field) => field.key),
    ...ESSENTIAL_QUESTIONS.filter((question) => touched.value.has(question)),
  ];
  return Object.fromEntries(
    questions
      .filter((question) => !sameOn(question, draft.value, now.value))
      .flatMap(questionKeys)
      .map((key) => [key, draft.value[key]]),
  );
});

const isChanged = (question: string) => questionKeys(question).some((key) => key in changed.value);

function keeps(question: string): boolean {
  return (
    !!updateOn(question)?.changedSince && !isChanged(question) && !locked.value.includes(question)
  );
}

const sent = computed<Record<string, unknown>>(() => ({
  ...Object.fromEntries(
    [...fields.value.map((field) => field.key), ...ESSENTIAL_QUESTIONS]
      .filter(keeps)
      .flatMap(questionKeys)
      .map((key) => [key, draft.value[key]]),
  ),
  ...changed.value,
}));

function differsFromTheirs(question: string): boolean {
  if (isEssential(question) && !touched.value.has(question) && !updateOn(question)) return false;
  return !sameOn(question, draft.value, theirs.value);
}

function theyWroteText(question: string): string {
  const key =
    question === TIER_PREFERENCE_KEY && !props.options.tiers.length
      ? AVAILABLE_DATES_KEY
      : question;
  const text = isEssential(question)
    ? essentialAnswerText(key, theirs.value[key])
    : answerText(theirs.value[key]);
  return text.trim() || 'Nothing';
}

function useTheirs(question: string): void {
  const back = Object.fromEntries(
    questionKeys(question).map((key) => {
      const value = theirs.value[key];
      return [key, value && typeof value === 'object' ? structuredClone(value) : value];
    }),
  );
  draft.value = { ...draft.value, ...back };
  if (isEssential(question)) touched.value = new Set([...touched.value, question]);
}

function updateOn(question: string) {
  return questionKeys(question)
    .map((key) => updateOf(props.application, key))
    .find(Boolean);
}

function standingUpdate(question: string): string | null {
  const update = updateOn(question);
  if (!update || isChanged(question)) return null;
  if (!update.changedSince) return `${updatedByLine(update)}.`;
  if (!keeps(question)) return `${updatedByLine(update)}. ${CHANGED_SINCE}`;
  return sameOn(question, theirs.value, now.value)
    ? `${updatedByLine(update)}. ${MATCHES_ON_SAVE}`
    : `${updatedByLine(update)}. ${CHANGED_SINCE} ${KEEPS_ON_SAVE}`;
}

function goesBack(question: string): boolean {
  return !!updateOn(question) && isChanged(question) && !differsFromTheirs(question);
}

function answered(field: FormField, value: Record<string, unknown>): void {
  draft.value = { ...draft.value, [field.key]: value[field.key] };
}

function answeredEssentials(value: Record<string, unknown>): void {
  const essentials = Object.fromEntries(
    ESSENTIAL_QUESTIONS.flatMap(questionKeys).map((key) => [key, value[key]]),
  );
  draft.value = inPlanOrder({ ...draft.value, ...essentials }, props.options);
}

function essentialChanged(key: string): void {
  const question = key === AVAILABLE_DATES_KEY ? TIER_PREFERENCE_KEY : key;
  touched.value = new Set([...touched.value, question]);
}

async function save(): Promise<void> {
  const application = props.application;
  const answers = sent.value;
  if (!application || !Object.keys(answers).length) return;
  await submission.submit(() => updateVendorInfo(props.marketId, application.id, answers), {
    done: (saved) => emit('saved', saved),
    late: (answer) => {
      if (answer.ok) emit('refreshed', answer.answer);
    },
  });
}
</script>

<template>
  <AppDialog
    :open="open && !!application"
    title="Update info"
    testid="update-info"
    size="wide"
    scroll="body"
    :confirm-label="sending ? 'Saving…' : 'Save'"
    :confirm-disabled="!Object.keys(sent).length"
    :submission="submission"
    @close="emit('close')"
    @submit="save"
  >
    <p class="update-info-note">
      What the vendor wrote is kept. Your update reads in its place wherever their answers show, and
      outlasts a re-import.
    </p>

    <div v-if="fields.length" class="update-info-fields">
      <p v-if="priceLocked" class="update-info-meta" data-testid="update-info-price-note">
        {{ assignmentRefusal }}
      </p>
      <div
        v-for="field in fields"
        :key="field.key"
        class="update-info-answer"
        :data-testid="`update-info-answer-${field.key}`"
      >
        <ApplicationFormFields
          :modelValue="draft"
          :fields="[field]"
          :locked="locked"
          prefix="update-info"
          @update:modelValue="answered(field, $event)"
        />
        <UpdateInfoTheirs
          :question="field.key"
          :locked="locked.includes(field.key)"
          :differs="differsFromTheirs(field.key)"
          :theyWrote="theyWroteText(field.key)"
          :goesBack="goesBack(field.key)"
          :standing="standingUpdate(field.key)"
          @useTheirs="useTheirs(field.key)"
        />
      </div>
    </div>
    <p v-else class="update-info-note">This market asks no questions of its own.</p>

    <section class="update-info-essentials" data-testid="update-info-essentials">
      <h3 class="update-info-heading">Essential questions</h3>
      <p class="update-info-meta" data-testid="update-info-essentials-note">
        <template v-if="assignmentRefusal">{{ assignmentRefusal }}</template>
        <template v-else>
          The assignment reads their dates, tiers, table and preferences: the next run places them
          by what you save here.
        </template>
      </p>
      <EssentialApplicationFields
        :options="options"
        :modelValue="draft"
        :locked="locked"
        :maxDatesOptional="maxDatesOptional"
        table-share-accepts-words
        prefix="update-info"
        @update:modelValue="answeredEssentials"
        @field-change="essentialChanged"
      >
        <template #after="{ question }">
          <UpdateInfoTheirs
            :question="question"
            :locked="locked.includes(question)"
            :differs="differsFromTheirs(question)"
            :theyWrote="theyWroteText(question)"
            :goesBack="goesBack(question)"
            :standing="standingUpdate(question)"
            @useTheirs="useTheirs(question)"
          />
        </template>
      </EssentialApplicationFields>
    </section>
  </AppDialog>
</template>

<style scoped>
.update-info-note {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.update-info-fields {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.update-info-answer {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.update-info-meta {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.update-info-essentials {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-4);
  border-top: 1px solid var(--mm-border);
}

.update-info-heading {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-md);
  color: var(--mm-black);
}
</style>

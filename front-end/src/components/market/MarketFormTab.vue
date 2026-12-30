<script setup lang="ts">
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { whoMayTake } from '@/utils/permissionTable';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useUnsavedWork } from '@/utils/useUnsavedWork';
import { useAutosave } from '@/utils/useAutosave';
import { useRoute, useRouter } from 'vue-router';
import { useMarketStore } from '@/stores/market';
import ElementSettingContainer from '@/components/elements/ElementSettingContainer.vue';
import FormBuilder from '@/components/application/FormBuilder.vue';
import FormPreview from '@/components/application/FormPreview.vue';
import EssentialFieldsPanel from '@/components/application/EssentialFieldsPanel.vue';
import ReviewHighlights from '@/components/application/ReviewHighlights.vue';
import AutomaticRejections from '@/components/application/AutomaticRejections.vue';
import ReviewSetupDecision from '@/components/application/ReviewSetupDecision.vue';
import StepHeader from '@/components/StepHeader.vue';
import { liveHighlights, useReviewHighlights } from '@/utils/reviewHighlights';
import { rulesDecide, useRejectionRules } from '@/utils/rejectionRules';
import {
  blockersFor,
  formStepNamed,
  formSteps,
  intakeModeOf,
  type FormStepId,
} from '@/utils/marketGuide';
import { api, getApiErrorMessage, getApiErrorStatus, isMarketChanged } from '@/utils/api';
import { newRow, type QuestionRow } from '@/utils/questionRows';
import { applicationFormError, applicationFormHint } from '@/utils/applicationForm';
import {
  EMPTY_ESSENTIAL_OPTIONS,
  essentialOptionsFromSetup,
  marketEssentialOptions,
} from '@/utils/essentialFields';
import { IntakeMode } from '@/assets/types/datatypes';
import type {
  ApplicationForm,
  EssentialFormOptions,
  FormField,
  Market,
  SetupObject,
} from '@/assets/types/datatypes';

const props = defineProps<{ market: Market | null; setupObject: SetupObject }>();
const emit = defineEmits<{ unsaved: [unsaved: boolean] }>();
const marketStore = useMarketStore();

const market = computed(() => props.market);

const applicationForm = ref<ApplicationForm | null>(null);
const storedForm = ref<ApplicationForm | null>(null);
const storedFields = ref('[]');
const rows = ref<QuestionRow[]>([]);
const formRevision = ref<number | null>(null);
const formErrorMessage = ref<string | null>(null);
const formLoadStatus = ref<'loading' | 'loaded' | 'error'>('loading');
const formLoadError = ref<string | null>(null);
const rereadsAfterARefusal = ref(0);
const takingBackARefusal = computed(() => rereadsAfterARefusal.value > 0);
const formLockReason = computed(
  () =>
    market.value?.applicationFormLockReason ||
    actionRefusal(market.value, MarketAction.ChangeForm) ||
    null,
);
const changesForm = computed(() => mayTake(market.value, MarketAction.ChangeForm));
const formLockKnown = computed(() => market.value?.applicationFormLockReason !== undefined);
const formLocked = computed(() => formLockReason.value !== null);
const formEditable = computed(
  () => formLoadStatus.value === 'loaded' && formLockKnown.value && !formLocked.value,
);
const formStateUnknown = computed(
  () => formLoadStatus.value !== 'loaded' && applicationForm.value === null,
);

const serverEssentialOptions = ref<EssentialFormOptions | null>(null);
const essentialOptions = computed<EssentialFormOptions>(() => {
  const unasked = applicationForm.value?.unaskedEssentials ?? [];
  const base = formLocked.value
    ? (serverEssentialOptions.value ?? EMPTY_ESSENTIAL_OPTIONS)
    : essentialOptionsFromSetup(props.setupObject);
  return unasked.length ? { ...base, unasked } : base;
});

function writtenQuestion({ key, label, type, required, options, helpText, order }: FormField) {
  return JSON.stringify([key, label, type, required, options, helpText ?? null, order]);
}

const writtenQuestions = (fields: FormField[]) => JSON.stringify(fields.map(writtenQuestion));

function adoptApplicationForm(form: ApplicationForm | null) {
  applicationForm.value = form;
  storedForm.value = form ? (JSON.parse(JSON.stringify(form)) as ApplicationForm) : null;
  storedFields.value = writtenQuestions(form?.fields ?? []);
}

const unsaved = computed(
  () => writtenQuestions(applicationForm.value?.fields ?? []) !== storedFields.value,
);

useUnsavedWork({
  unsaved: () => unsaved.value,
  sentence: "Your changes to the form's questions are not saved. Leaving drops them.",
});
watch(unsaved, (now) => emit('unsaved', now), { immediate: true });
onBeforeUnmount(() => emit('unsaved', false));

function adoptStoredApplicationForm(form: ApplicationForm | null) {
  adoptApplicationForm(form);
  rows.value = (form?.fields ?? []).map(() => newRow(true));
}

async function loadApplicationForm() {
  if (!market.value?.id) {
    formLoadStatus.value = 'error';
    formLoadError.value = 'No market is loaded, so its application form is unknown.';
    return;
  }
  formLoadStatus.value = 'loading';
  formLoadError.value = null;
  try {
    const response = await api.get(`/markets/${market.value.id}/application-form`);
    adoptStoredApplicationForm(response.data?.application_form ?? null);
    serverEssentialOptions.value = response.data?.essential_options ?? null;
    formRevision.value = response.data?.formRevision ?? null;
    formLoadStatus.value = 'loaded';
  } catch (err: unknown) {
    formLoadStatus.value = 'error';
    formLoadError.value = getApiErrorMessage(
      err,
      'Could not load the application form. Retry before editing it.',
    );
  }
}

const formIncompleteHint = computed(() =>
  applicationFormHint(applicationForm.value, storedForm.value),
);

const formValidationError = computed(() => applicationFormError(applicationForm.value));

const formAutosave = useAutosave({
  send: sendForm,
  sendOnUnload: () => false,
  afterSave: () => {
    if (!formAutosave.unsaved.value) void marketStore.refresh();
  },
  afterRefusal: takeBackAfterARefusal,
  may: () => formEditable.value,
  failure: 'The form was not saved.',
  delay: 0,
  takesBackOnFailure: true,
});

const saveLeftQuestionsUnsaved = ref(false);

const formSaveStatus = computed<'idle' | 'saving' | 'saved' | 'error'>(() => {
  const status = formAutosave.status.value;
  if (status === 'saved' && saveLeftQuestionsUnsaved.value && unsaved.value) return 'idle';
  return status === 'failed' || status === 'refused' ? 'error' : status;
});

const SAVING = 'Saving…';
const SAVED = 'Saved';

const formSaveSaid = computed(() => {
  if (!formEditable.value) return '';
  if (formSaveStatus.value === 'saving') return SAVING;
  if (formSaveStatus.value === 'saved') return SAVED;
  if (formSaveStatus.value === 'error') return formErrorMessage.value ?? '';
  return '';
});

const canSaveForm = computed(
  () =>
    formEditable.value &&
    formIncompleteHint.value === null &&
    formValidationError.value === null &&
    formSaveStatus.value !== 'saving' &&
    !takingBackARefusal.value,
);

const saveFormButton = useTemplateRef<HTMLButtonElement>('saveFormButton');
const saveButtonFocused = ref(false);
watch(saveFormButton, () => {
  saveButtonFocused.value = false;
});
const saveButtonHeld = computed(
  () =>
    formSaveStatus.value === 'saving' ||
    takingBackARefusal.value ||
    (saveButtonFocused.value && !canSaveForm.value),
);
const saveRowStands = computed(
  () => formEditable.value || (takingBackARefusal.value && !formLocked.value),
);

let questionsWanted = false;
let ticks = 0;
let lastRejection: unknown = null;

function savedForm(form: ApplicationForm) {
  return { ...form, formRevision: formRevision.value };
}

const asWritten = (field: FormField) => writtenQuestion({ ...field, order: 0 });

function questionsChangedSince(
  sent: string[],
  now: FormField[],
  stored: FormField[],
): FormField[] | null {
  const written = now.map(asWritten);
  if (written.length === sent.length && written.every((q, i) => q === sent[i])) return null;
  return now.map((field, order) => {
    const at = sent.indexOf(written[order]!);
    return at < 0 ? field : { ...stored[at]!, order };
  });
}

function holdStoredKeys(sentRowIds: number[], now: FormField[], stored: FormField[]): FormField[] {
  const held = now.map((field, at) => {
    const row = rows.value[at];
    const sentAt = row && !row.keyTouched ? sentRowIds.indexOf(row.id) : -1;
    return sentAt < 0 ? field : { ...field, key: stored[sentAt]!.key };
  });
  rows.value = rows.value.map((row) =>
    sentRowIds.includes(row.id) ? { ...row, keyTouched: true } : row,
  );
  return held;
}

async function sendForm() {
  if (!market.value?.id) throw new Error('No market is loaded.');
  const working = applicationForm.value;
  const unaskedEssentials = working?.unaskedEssentials ?? storedForm.value?.unaskedEssentials ?? [];
  const carriesQuestions = questionsWanted && working !== null;
  questionsWanted = false;
  const body: ApplicationForm = carriesQuestions
    ? working
    : { ...(storedForm.value ?? { fields: [] }), unaskedEssentials };
  const ticksAtSend = ticks;
  const questionsAtSend = body.fields.map(asWritten);
  const rowIdsAtSend = rows.value.map((row) => row.id);
  formErrorMessage.value = null;
  let response;
  try {
    response = await api.put(`/markets/${market.value.id}/application-form`, savedForm(body));
  } catch (err: unknown) {
    lastRejection = err;
    throw err;
  }
  const stored: ApplicationForm = response.data?.application_form ?? body;
  formRevision.value = response.data?.formRevision ?? formRevision.value;
  const now = applicationForm.value;
  adoptApplicationForm(stored);
  const kept = ticks !== ticksAtSend && formEditable.value ? now?.unaskedEssentials : undefined;
  if (carriesQuestions) {
    const held =
      now && formEditable.value ? holdStoredKeys(rowIdsAtSend, now.fields, stored.fields) : null;
    const newer = held && questionsChangedSince(questionsAtSend, held, stored.fields);
    if (!newer) rows.value = rowIdsAtSend.map((id) => ({ id, keyTouched: true }));
    saveLeftQuestionsUnsaved.value = newer !== null;
    applicationForm.value = {
      ...stored,
      ...(newer && { fields: newer }),
      ...(kept && { unaskedEssentials: kept }),
    };
  } else if (now) {
    applicationForm.value = { ...now, unaskedEssentials: kept ?? stored.unaskedEssentials ?? [] };
  }
}

async function takeBackAfterARefusal(sentence: string) {
  formErrorMessage.value = sentence;
  const working = applicationForm.value;
  if (working) {
    applicationForm.value = {
      ...working,
      unaskedEssentials: storedForm.value?.unaskedEssentials ?? [],
    };
  }
  const err = lastRejection;
  lastRejection = null;
  await rereadAfterARefusal(err);
}

async function rereadAfterARefusal(err: unknown) {
  if (getApiErrorStatus(err) !== 409) return;
  rereadsAfterARefusal.value += 1;
  try {
    await Promise.all([
      isMarketChanged(err) ? Promise.resolve() : marketStore.refresh(),
      loadApplicationForm(),
    ]);
  } finally {
    rereadsAfterARefusal.value -= 1;
  }
}

function handleToggleUnasked(key: string, unasked: boolean) {
  if (!market.value?.id || !formEditable.value) return;
  const working = applicationForm.value ?? storedForm.value ?? { fields: [] };
  const next = new Set(working.unaskedEssentials ?? []);
  if (unasked) {
    next.add(key);
  } else {
    next.delete(key);
  }
  applicationForm.value = { ...working, unaskedEssentials: [...next] };
  ticks += 1;
  saveLeftQuestionsUnsaved.value = false;
  formAutosave.edited();
}

function handleSaveButtonBlur() {
  saveButtonFocused.value = document.activeElement === saveFormButton.value;
}

async function saveApplicationForm() {
  if (!market.value?.id || !canSaveForm.value || !applicationForm.value) return;
  questionsWanted = true;
  formAutosave.edited();
  await formAutosave.flush();
}

const {
  highlights,
  nothingLeadsTheCard,
  error: highlightsError,
  save: saveHighlights,
  chooseNone: chooseNothingLeads,
} = useReviewHighlights(market);

function waitsFor(guard: string): boolean {
  return (
    market.value != null &&
    blockersFor(market.value, 'applications').some((blocker) => blocker.id === guard)
  );
}
const waitsOnThis = computed(() =>
  forApplicants.value ? 'Opening applications waits on this.' : 'Your first import waits on this.',
);
const highlightsUndecided = computed(
  () =>
    waitsFor('review_highlights_decided') &&
    !nothingLeadsTheCard.value &&
    liveHighlights(
      highlights.value,
      market.value?.applicationForm?.fields ?? [],
      marketEssentialOptions(market.value),
    ).length === 0,
);

const {
  rules: rejectionRules,
  noAutomaticRejections,
  error: rejectionRulesError,
  save: saveRejectionRules,
  chooseNone: chooseNoRejections,
} = useRejectionRules(market);
const rejectionsUndecided = computed(
  () =>
    waitsFor('rejection_rules_decided') &&
    !noAutomaticRejections.value &&
    !rulesDecide(rejectionRules.value, market.value?.rejectionQuestions ?? []),
);
const noRejectionsChosen = computed(
  () => noAutomaticRejections.value && !market.value?.rejectionRulesLockReason,
);

const forApplicants = computed(() => intakeModeOf(market.value) === IntakeMode.Form);
const steps = computed(() => formSteps(intakeModeOf(market.value)));
const route = useRoute();
const router = useRouter();
const namedStep = computed(() => formStepNamed(route.query.step, intakeModeOf(market.value)));
const chosenStep = ref<FormStepId>(namedStep.value ?? (formLocked.value ? 'review' : 'essentials'));
const step = computed<FormStepId>({
  get: () =>
    steps.value.some((s) => s.id === chosenStep.value) ? chosenStep.value : steps.value[0].id,
  set: (id) => {
    chosenStep.value = id;
    void router.replace({ query: { ...route.query, step: id } });
  },
});
watch(namedStep, (named) => {
  if (!named || named === chosenStep.value) return;
  chosenStep.value = named;
  window.scrollTo({ top: 0 });
});
const stepIndex = computed(() => steps.value.findIndex((s) => s.id === step.value));
const previousStep = computed(() => steps.value[stepIndex.value - 1] ?? null);
const nextStep = computed(() => steps.value[stepIndex.value + 1] ?? null);
function moveTo(id: FormStepId) {
  step.value = id;
  window.scrollTo({ top: 0 });
}
const lockHere = computed(() =>
  step.value === 'review' ? null : (market.value?.applicationFormLockReason ?? null),
);
const savesHere = computed(() => step.value === 'questions' || step.value === 'preview');

onMounted(() => {
  adoptStoredApplicationForm(market.value?.applicationForm ?? null);
  loadApplicationForm();
});

watch(formLocked, (locked, wasLocked) => {
  if (locked && !wasLocked && formLoadStatus.value === 'loaded') void loadApplicationForm();
});
</script>

<template>
  <div class="settings-body">
    <StepHeader
      :steps="steps"
      :current="step"
      :label="forApplicants ? 'Application form setup' : 'Questions setup'"
      testid="form-steps"
      stepTestid="form-step"
      @select="(id) => (step = id)"
    />
    <ElementSettingContainer>
      <template #setting-title>
        <h2 data-testid="form-step-title">{{ steps[stepIndex].label }}</h2>
      </template>
      <template #setting-content>
        <div class="form-step-body" :data-testid="`form-step-body-${step}`">
          <div v-if="lockHere" class="form-lock-banner" data-testid="form-builder-lock-banner">
            {{ lockHere }}
          </div>
          <div
            v-else-if="formLoadStatus === 'error'"
            class="form-load-error-banner"
            data-testid="form-builder-load-error"
          >
            <span>{{ formLoadError }}</span>
            <button
              type="button"
              class="btn btn--secondary btn--compact form-load-error-retry"
              @click="loadApplicationForm()"
              data-testid="form-builder-retry-button"
            >
              Retry
            </button>
          </div>
          <div
            v-else-if="formLoadStatus === 'loading'"
            class="form-loading-banner"
            data-testid="form-builder-loading"
          >
            Loading the application form…
          </div>

          <template v-if="step === 'essentials'">
            <EssentialFieldsPanel
              v-if="!formStateUnknown"
              :options="essentialOptions"
              :locked="formLocked"
              :editable="formEditable"
              :forApplicants="forApplicants"
              @toggleUnasked="handleToggleUnasked"
            />
          </template>

          <template v-else-if="step === 'questions'">
            <FormBuilder
              v-if="!formStateUnknown"
              :applicationForm="applicationForm"
              v-model:rows="rows"
              :readonly="!formEditable"
              :forApplicants="forApplicants"
              :exampleColumns="market?.exampleColumns ?? []"
              @update:applicationForm="(form: ApplicationForm) => (applicationForm = form)"
            />
          </template>

          <template v-else-if="step === 'preview'">
            <div v-if="!formStateUnknown" class="form-preview-column">
              <FormPreview
                :applicationForm="applicationForm"
                :essentialOptions="essentialOptions"
              />
            </div>
            <p v-else class="preview-unavailable" data-testid="form-preview-unavailable">
              Preview unavailable until the application form loads.
            </p>
          </template>

          <div v-else-if="!formStateUnknown" class="review-setup">
            <section class="review-setup-section" aria-labelledby="review-highlights-title">
              <h3 id="review-highlights-title" class="review-setup-title">
                What a reviewer reads first
              </h3>
              <ReviewHighlights
                :fields="applicationForm?.fields ?? []"
                :essentialOptions="essentialOptions"
                :highlights="highlights"
                :disabled="!changesForm"
                @update:highlights="saveHighlights"
              >
                <template #decision>
                  <ReviewSetupDecision
                    testid="review-highlights"
                    :undecided="highlightsUndecided"
                    :waitsOn="waitsOnThis"
                    :noneOffered="changesForm"
                    noneLabel="Nothing leads the card"
                    :noneChosen="nothingLeadsTheCard"
                    readBack="Nothing leads the card: a reviewer reads every answer, in the form's order."
                    @choose-none="chooseNothingLeads"
                  />
                </template>
              </ReviewHighlights>
              <p
                v-if="highlightsError"
                class="review-setup-error"
                data-testid="review-highlights-error"
              >
                {{ highlightsError }}
              </p>
            </section>
            <section class="review-setup-section" aria-labelledby="automatic-rejections-title">
              <h3 id="automatic-rejections-title" class="review-setup-title">
                Automatic rejections
              </h3>
              <AutomaticRejections
                :questions="market?.rejectionQuestions ?? []"
                :rules="rejectionRules"
                :lockReason="market?.rejectionRulesLockReason ?? null"
                :disabled="!changesForm"
                :overturnedBy="whoMayTake(market?.permissionTable, MarketAction.ChangeVerdicts)"
                :noneReadBack="noRejectionsChosen"
                @update:rules="saveRejectionRules"
              >
                <template #decision>
                  <ReviewSetupDecision
                    testid="rejection-rules"
                    :undecided="rejectionsUndecided"
                    :waitsOn="waitsOnThis"
                    :noneOffered="changesForm"
                    noneLabel="No automatic rejections"
                    :noneChosen="noRejectionsChosen"
                    readBack="No automatic rejections: every application arrives undecided."
                    @choose-none="chooseNoRejections"
                  />
                </template>
              </AutomaticRejections>
              <p
                v-if="rejectionRulesError"
                class="review-setup-error"
                data-testid="rejection-rules-error"
              >
                {{ rejectionRulesError }}
              </p>
            </section>
          </div>

          <div
            v-if="saveRowStands && (savesHere || formSaveStatus !== 'idle')"
            class="form-save-row"
          >
            <button
              v-if="savesHere"
              ref="saveFormButton"
              class="btn btn--primary done-button"
              :disabled="!canSaveForm && !saveButtonHeld"
              :aria-disabled="saveButtonHeld || undefined"
              @click="saveApplicationForm()"
              @focus="saveButtonFocused = true"
              @blur="handleSaveButtonBlur"
              data-testid="form-builder-save-button"
            >
              {{ formSaveStatus === 'saving' ? SAVING : 'Save form' }}
            </button>
            <span
              v-if="formSaveStatus === 'saved'"
              class="save-status success"
              data-testid="form-builder-save-success"
            >
              {{ SAVED }}
            </span>
            <span
              v-else-if="formSaveStatus === 'error'"
              class="save-status error"
              data-testid="form-builder-save-error"
            >
              {{ formErrorMessage }}
            </span>
            <span
              v-else-if="formSaveStatus === 'saving' && !savesHere"
              class="save-status hint"
              data-testid="form-builder-saving"
            >
              {{ SAVING }}
            </span>
            <span
              v-else-if="savesHere && formValidationError"
              class="save-status error"
              data-testid="form-builder-validation-error"
            >
              {{ formValidationError }}
            </span>
            <span
              v-else-if="savesHere && formIncompleteHint"
              class="save-status hint"
              data-testid="form-builder-save-hint"
            >
              {{ formIncompleteHint }}
            </span>
          </div>
        </div>
      </template>
    </ElementSettingContainer>
    <div class="form-step-nav">
      <button
        v-if="previousStep"
        type="button"
        class="btn btn--secondary"
        data-testid="form-step-back"
        @click="moveTo(previousStep.id)"
      >
        Back
      </button>
      <button
        v-if="nextStep"
        type="button"
        class="btn btn--primary form-step-next"
        data-testid="form-step-next"
        @click="moveTo(nextStep.id)"
      >
        Next: {{ nextStep.label }}
      </button>
    </div>
    <p class="visually-hidden" aria-live="polite" data-testid="form-builder-save-said">
      {{ formSaveSaid }}
    </p>
  </div>
</template>

<style scoped>
.review-setup {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.review-setup-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.review-setup-section + .review-setup-section {
  padding-top: var(--space-6);
  border-top: 1px solid var(--mm-border);
}

.review-setup-title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.review-setup-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.settings-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-6);
}
.form-step-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.form-preview-column {
  width: 100%;
  max-width: var(--applicant-max);
  margin: 0 auto;
}
.form-step-nav {
  display: flex;
  align-items: center;
}
.form-step-next {
  margin-left: auto;
}
.form-lock-banner {
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-yellow-on-tint);
  background: color-mix(in srgb, var(--mm-yellow) 18%, transparent);
  border: 1px solid var(--mm-yellow);
  border-radius: var(--radius-control);
  padding: var(--space-2) var(--space-3);
}
.form-load-error-banner {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-red);
  background: color-mix(in srgb, var(--mm-red) 14%, transparent);
  border: 1px solid var(--mm-red);
  border-radius: var(--radius-control);
  padding: var(--space-2) var(--space-3);
}
.form-load-error-retry {
  flex-shrink: 0;
}
.form-loading-banner {
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-muted-on-beige);
  background: var(--mm-beige);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  padding: var(--space-2) var(--space-3);
}
.form-save-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--mm-border);
}
.form-save-row:has(.done-button) {
  padding-top: var(--space-6);
}
.form-save-row .done-button {
  order: 1;
  margin-left: auto;
}
.done-button {
  min-width: 100px;
}
.save-status {
  font-size: var(--text-xs);
}
.save-status.success {
  color: var(--mm-green);
}
.save-status.error {
  color: var(--mm-red);
}
.save-status.hint {
  color: var(--mm-text-muted);
}
.preview-unavailable {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  text-align: center;
  padding: var(--space-12);
}
</style>

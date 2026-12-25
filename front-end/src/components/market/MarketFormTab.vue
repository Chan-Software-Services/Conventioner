<script setup lang="ts">
/**
 * The application form tab's body (E18/F02/S01).
 *
 * Extracted from `MarketSetupView`, which held all four tab bodies inline across 1300 lines along
 * with each one's state. The DOM and every `data-testid` are unchanged - this is the prefactor
 * that makes `S02`'s shell change a shell change rather than a whole-file rewrite carrying a
 * fifteen-spec migration.
 *
 * It owns the form: the document, its load and save status, the lock, and what the essential
 * questions offer. What it cannot own arrives as props - the market it belongs to, and the PLAN,
 * because while the form is editable the essential offering follows the organizer's local plan.
 * One thing Market Setup needs back is emitted rather than reached for: whether the questions hold
 * changes not yet saved, which stops a phase move until Save form (T271).
 *
 * Unsaved questions ask before they are dropped: a tab, a link or Back opens "Leave without
 * saving?", and a reload or closing the tab is asked by the browser (`utils/useUnsavedWork.ts`).
 */
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { whoMayTake } from '@/utils/permissionTable';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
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
  Market,
  SetupObject,
} from '@/assets/types/datatypes';

const props = defineProps<{ market: Market | null; setupObject: SetupObject }>();
const emit = defineEmits<{ unsaved: [unsaved: boolean] }>();
/** A save is a write, so it is followed by the store re-reading the market (E21/F02/S02). */
const marketStore = useMarketStore();

const market = computed(() => props.market);

const applicationForm = ref<ApplicationForm | null>(null);
/**
 * The form as the server last handed it, apart from the working copy (T271). Its fields are what
 * "unsaved" is measured against, and it is what "Ask this" sends, so a question still being written
 * never rides along on a toggle, past Save form's checks.
 */
const storedForm = ref<ApplicationForm | null>(null);
const storedFields = ref('[]');
/**
 * Per-field "the organizer typed this key themselves" flags, positionally aligned with the
 * form's fields. It lives beside the form, whose lifetime it shares, rather than inside the
 * FormBuilder that tabbing away unmounts. It records intent, which a stored key cannot: an
 * auto-derived key and a hand-typed one are indistinguishable once written. Only a direct edit
 * of a key input and the stored-form seed in {@link adoptStoredApplicationForm} ever write it.
 */
const keyTouched = ref<boolean[]>([]);
/**
 * The revision of the form this tab's copy came from (ADR 0024): the form read answers it, every
 * save sends it and answers the next, so a save from a copy older than the stored form is refused
 * rather than replacing the questions someone else saved. Null until the form is read.
 */
const formRevision = ref<number | null>(null);
const formErrorMessage = ref<string | null>(null);
const formLoadStatus = ref<'loading' | 'loaded' | 'error'>('loading');
const formLoadError = ref<string | null>(null);
/**
 * Why the form cannot be edited, read off the MARKET (E21/F02/S03).
 *
 * It used to be fetched once, when this tab mounted, and nothing re-read it: open applications from
 * the rail and Add field stayed live; reopen and a notice named a phase the rail directly above it
 * contradicted. The server computes it on every read of the market, and the store re-reads the
 * market after every write - a transition included - so it is right the moment one lands.
 */
/** The form's own lock first - the phase and the first application - then whether this person may
 *  change the form (bug 37, E39/F01/S02). */
const formLockReason = computed(
  () =>
    market.value?.applicationFormLockReason ||
    actionRefusal(market.value, MarketAction.ChangeForm) ||
    null,
);
/** The highlights and the automatic rejections are the form's row too. */
const changesForm = computed(() => mayTake(market.value, MarketAction.ChangeForm));
const formLockKnown = computed(() => market.value?.applicationFormLockReason !== undefined);
const formLocked = computed(() => formLockReason.value !== null);
/**
 * Only edit a form we know to be editable. Until the server answers - the load is still in
 * flight, it failed, or the market in hand has not said whether it is locked - the lock state is
 * unknown, and assuming "editable" there invites the organizer to rework a locked form and lose it
 * to a 409.
 */
const formEditable = computed(
  () => formLoadStatus.value === 'loaded' && formLockKnown.value && !formLocked.value,
);
/**
 * No answer from the server and nothing cached tells us nothing about the market's form - not
 * even whether it has one - so there is nothing we can honestly render but the load state.
 */
const formStateUnknown = computed(
  () => formLoadStatus.value !== 'loaded' && applicationForm.value === null,
);

const serverEssentialOptions = ref<EssentialFormOptions | null>(null);
/**
 * What the essential questions offer right now. While the form is editable it follows the
 * organizer's local market plan live - an unsaved date shows up immediately - and once the form
 * is locked it is the server's frozen offering, which local plan edits can no longer move.
 */
const essentialOptions = computed<EssentialFormOptions>(() => {
  // The declaration of which questions this market asks lives on the FORM, and the offering is
  // derived or frozen - so it has to be carried across, or an unasked question reappears the
  // moment the offering is recomputed. Mirrors `_with_unasked` in back-end/essential_fields.py.
  const unasked = applicationForm.value?.unaskedEssentials ?? [];
  const base = formLocked.value
    ? (serverEssentialOptions.value ?? EMPTY_ESSENTIAL_OPTIONS)
    : essentialOptionsFromSetup(props.setupObject);
  return unasked.length ? { ...base, unasked } : base;
});

/**
 * Take the form the server holds as this tab's working copy. The key flags are the organizer's
 * intent, so they are left exactly as they are: a save hands back the same fields it was given,
 * and saving does not make an auto-derived key a hand-typed one.
 *
 * It used to write the form onto the market it was handed, and into `localStorage`, so the rest of
 * the page would see it. The market belongs to the store now (E21/F02/S02): a save is followed by
 * the store re-reading it, which is how every other surface learns the form changed.
 */
function adoptApplicationForm(form: ApplicationForm | null) {
  applicationForm.value = form;
  // A copy, so nothing done to the working copy reaches the stored one.
  storedForm.value = form ? (JSON.parse(JSON.stringify(form)) as ApplicationForm) : null;
  storedFields.value = JSON.stringify(form?.fields ?? []);
}

/**
 * Whether the questions hold changes the server does not have: the working copy's fields differ
 * from the stored ones. Only the fields: the essentials' "Ask this" saves itself as it is ticked,
 * and the key flags are intent, never sent.
 */
const unsaved = computed(
  () => JSON.stringify(applicationForm.value?.fields ?? []) !== storedFields.value,
);

useUnsavedWork({
  unsaved: () => unsaved.value,
  sentence: "Your changes to the form's questions are not saved. Leaving drops them.",
});
watch(unsaved, (now) => emit('unsaved', now), { immediate: true });
// Before the unmount, since Vue drops an emit from an unmounted component.
onBeforeUnmount(() => emit('unsaved', false));

/**
 * Adopt a form read back from storage, dropping whatever the organizer had in flight. Its keys
 * are already stored as those fields' answer keys, so re-labelling one must never rewrite it:
 * seed every flag as the organizer's own. The one place the flags come from field data.
 */
function adoptStoredApplicationForm(form: ApplicationForm | null) {
  adoptApplicationForm(form);
  keyTouched.value = (form?.fields ?? []).map(() => true);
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

/** Why importing is refused in this market's phase, or null. Mirrors the server's own rule. */

const formIncompleteHint = computed(() =>
  applicationFormHint(applicationForm.value, storedForm.value),
);

const formValidationError = computed(() => applicationFormError(applicationForm.value));

/**
 * Every write of the form, the essentials' "Ask this" and Save form alike, goes through one autosave
 * with no pause (T420): one whole-form `PUT` out at a time, each carrying the revision the last one
 * answered. They used to be two writes of their own, and only Save form was refused while a save was
 * out, so two quick ticks, or a tick while Save form was out, put two `PUT`s out at the same
 * revision; the server refused the second as "the market changed", and the tab read the form again
 * over the questions not yet saved. A tick made while a save is out shows at once and is sent when
 * that save answers. The tab has no Retry, so a save that does not land, refused or failed on the
 * way, takes the stored "Ask this" choices back and says why, as a refusal does.
 */
const formAutosave = useAutosave({
  send: sendForm,
  sendOnUnload: () => false,
  afterSave: () => {
    // One re-read once the last save of a run of ticks lands.
    if (!formAutosave.unsaved.value) void marketStore.refresh();
  },
  afterRefusal: takeBackAfterARefusal,
  may: () => formEditable.value,
  failure: 'The form was not saved.',
  delay: 0,
  takesBackOnFailure: true,
});

/** The save row's state: a save that did not land, refused or failed, is its error. */
const formSaveStatus = computed<'idle' | 'saving' | 'saved' | 'error'>(() => {
  const status = formAutosave.status.value;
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
    formSaveStatus.value !== 'saving',
);

/** Save form was pressed since the last save went, so the next one carries the questions. */
let questionsWanted = false;
/** Every tick of "Ask this", so an answer knows whether one came after its save went. */
let ticks = 0;
/** What the last save that did not land was rejected with, for the re-read after it. */
let lastRejection: unknown = null;

/** A form save's body: the form, and the revision this tab's copy of it came from. */
function savedForm(form: ApplicationForm) {
  return { ...form, formRevision: formRevision.value };
}

/**
 * Send the form as it stands: the working copy when Save form was pressed since the last save
 * went, else the form as stored with the working copy's "Ask this" choices, so a question still
 * being written never rides along on a tick, past Save form's checks (T271). Its answer becomes the
 * stored form, and its revision the next save's, before the next save goes.
 */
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
  formErrorMessage.value = null;
  let response;
  try {
    response = await api.put(`/markets/${market.value.id}/application-form`, savedForm(body));
  } catch (err: unknown) {
    lastRejection = err;
    throw err;
  }
  // What was sent is what is stored, when the answer does not say otherwise.
  const stored: ApplicationForm = response.data?.application_form ?? body;
  formRevision.value = response.data?.formRevision ?? formRevision.value;
  const now = applicationForm.value;
  adoptApplicationForm(stored);
  // Save form's answer is the working copy whole; a tick's is only its choices, so unsaved
  // questions stay unsaved and unsent. A tick made after this save went keeps its own choice,
  // while the form may still change, for the save behind it.
  const kept = ticks !== ticksAtSend && formEditable.value ? now?.unaskedEssentials : undefined;
  if (carriesQuestions) {
    if (kept) applicationForm.value = { ...stored, unaskedEssentials: kept };
  } else if (now) {
    applicationForm.value = { ...now, unaskedEssentials: kept ?? stored.unaskedEssentials ?? [] };
  }
}

/**
 * A save that did not land: the sentence shows where a save's error shows, the "Ask this" choices
 * go back to the stored form's, and the questions stay in the working copy, unless a 409 reads the
 * form again.
 */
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

/**
 * A save the server refused with a 409: either the form locked under us, or the market changed
 * since this tab read it (ADR 0024). Either way the tab stops presenting the rejected edits and
 * puts back the form as it now stands, with its revision for the next save; the market-changed
 * interceptor already re-reads the market, so only a lock reads it here.
 */
async function rereadAfterARefusal(err: unknown) {
  if (getApiErrorStatus(err) !== 409) return;
  await Promise.all([
    isMarketChanged(err) ? Promise.resolve() : marketStore.refresh(),
    loadApplicationForm(),
  ]);
}

/**
 * Switch a preference ordering on or off for this market (E01/F06).
 *
 * Saved as it is ticked rather than on the form's Save button: it is a property of what the market
 * asks, not of the custom fields being edited.
 * The back end refuses anything but a ranking, so this cannot turn off a constraint.
 *
 * The choice is the working copy's at once, so the box shows it while it saves and a second tick
 * builds on the first; the save itself goes through the form's one autosave.
 */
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
  formAutosave.edited();
}

async function saveApplicationForm() {
  if (!market.value?.id || !canSaveForm.value || !applicationForm.value) return;
  questionsWanted = true;
  formAutosave.edited();
  await formAutosave.flush();
}

/**
 * Which answers a reviewer reads first. Saved to its own endpoint, not through the market PUT:
 * the list is server-owned precisely because a reviewer changes it mid-queue (E19/F03).
 *
 * The queue changes the same list through the same composable, so the two screens cannot diverge.
 */
const {
  highlights,
  nothingLeadsTheCard,
  error: highlightsError,
  save: saveHighlights,
  chooseNone: chooseNothingLeads,
} = useReviewHighlights(market);

/**
 * Review waits on the review setup (T206): while the market read serves the move into Review
 * refused by a decision's guard, its section says so and offers its "none". Never past draft, which
 * the guards never judge. A tick or a "none" on screen ends the notice at once, before the re-read.
 */
function waitsFor(guard: string): boolean {
  return (
    market.value != null &&
    blockersFor(market.value, 'applications').some((blocker) => blocker.id === guard)
  );
}
/** What the decisions hold up, on each path: opening applications, or the first import. */
const waitsOnThis = computed(() =>
  forApplicants.value ? 'Opening applications waits on this.' : 'Your first import waits on this.',
);
/**
 * Judged against the form and plan as the market read serves them, as the guard judges them, never
 * the tab's working copy: a mark on a question not yet saved decides nothing until Save form.
 */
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

/** Which answers reject automatically (E33/F03/S01), on the same step and written the same way. */
const {
  rules: rejectionRules,
  noAutomaticRejections,
  error: rejectionRulesError,
  save: saveRejectionRules,
  chooseNone: chooseNoRejections,
} = useRejectionRules(market);
/** As the highlights' notice, for the rejections: a rule with no answer ticked decides nothing. */
const rejectionsUndecided = computed(
  () =>
    waitsFor('rejection_rules_decided') &&
    !noAutomaticRejections.value &&
    !rulesDecide(rejectionRules.value, market.value?.rejectionQuestions ?? []),
);
/** "No automatic rejections" reads back while the rules may change, and not while they are closed. */
const noRejectionsChosen = computed(
  () => noAutomaticRejections.value && !market.value?.rejectionRulesLockReason,
);

/**
 * The tab is a sequence of steps, each with the whole width (E33/F01/S01). The builder and the
 * preview sat side by side and crowded each other. The form is this tab's working copy, so moving
 * between steps never loses an unsaved edit; only Save form writes it.
 */
/**
 * On a Google Form market nobody fills the form in: it has no preview step, and nothing on its tab
 * describes what an applicant would see (E33/F01/S02).
 */
const forApplicants = computed(() => intakeModeOf(market.value) === IntakeMode.Form);
const steps = computed(() => formSteps(intakeModeOf(market.value)));
const route = useRoute();
const router = useRouter();
/** The step the address names in its `step` query, while this path has it (T206). */
const namedStep = computed(() => formStepNamed(route.query.step, intakeModeOf(market.value)));
/**
 * The step the address names: a blocker's fix, a bookmark or a shared link opens Review setup as
 * `form?step=review` (T206). With none, a locked form - an applicant has submitted, or the market
 * has left draft - opens on what is still the organizer's to change: what a reviewer reads first
 * (E33/F01/S03). The earlier steps stay one click away, read-only and saying why. Decided once, as
 * the tab opens: a lock that lands while the organizer is on a step does not move them off it.
 */
const chosenStep = ref<FormStepId>(namedStep.value ?? (formLocked.value ? 'review' : 'essentials'));
/**
 * The chosen step, while this path has it. Choosing one (the header, Back, Next) replaces the
 * address, as a page's own view does, so a refresh keeps the step and Back leaves the page rather
 * than stepping back through the steps.
 */
const step = computed<FormStepId>({
  get: () =>
    steps.value.some((s) => s.id === chosenStep.value) ? chosenStep.value : steps.value[0].id,
  set: (id) => {
    chosenStep.value = id;
    void router.replace({ query: { ...route.query, step: id } });
  },
});
/**
 * A link that names another step while the tab is open - the rail's "Decide what reviewers read
 * first" from Your questions - moves there, at the top of the page as Back and Next do. An address
 * naming no step, or one the path lacks, leaves the step as it is.
 */
watch(namedStep, (named) => {
  if (!named || named === chosenStep.value) return;
  chosenStep.value = named;
  window.scrollTo({ top: 0 });
});
const stepIndex = computed(() => steps.value.findIndex((s) => s.id === step.value));
const previousStep = computed(() => steps.value[stepIndex.value - 1] ?? null);
const nextStep = computed(() => steps.value[stepIndex.value + 1] ?? null);
/**
 * Back and Next sit below the step, often far down a long one: the step they open starts at the top
 * of the page, as a new page does (the router's `scrollBehavior`), not wherever the last one ended.
 */
function moveTo(id: FormStepId) {
  step.value = id;
  window.scrollTo({ top: 0 });
}
/**
 * What this step says of why it cannot change: the form's own lock, and nothing on Review setup,
 * which the form's lock does not reach. Why this person may change nothing at all is the frame's
 * to say, once for every page of the market (T15); the steps still offer them no control.
 */
const lockHere = computed(() =>
  step.value === 'review' ? null : (market.value?.applicationFormLockReason ?? null),
);
/** Save form belongs to the organizer's questions, and to the preview they check them in. */
const savesHere = computed(() => step.value === 'questions' || step.value === 'preview');

onMounted(() => {
  // Paint the cached form immediately, then reconcile with the server, which also
  // tells us whether the form is still editable.
  adoptStoredApplicationForm(market.value?.applicationForm ?? null);
  loadApplicationForm();
});

/**
 * A form that has just become locked - a transition landed while the organizer had edits in hand -
 * shows what applicants will actually see, rather than edits that can no longer be saved.
 */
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
          <!-- Review setup is not the form, so the form's lock is not its; only a person who may not
               change the market at all is refused there (E33/F01/S03). -->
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
              class="retry-button"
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
              :keyTouched="keyTouched"
              :readonly="!formEditable"
              :forApplicants="forApplicants"
              :exampleColumns="market?.exampleColumns ?? []"
              @update:applicationForm="(form: ApplicationForm) => (applicationForm = form)"
              @update:keyTouched="(touched: boolean[]) => (keyTouched = touched)"
            />
          </template>

          <!-- Inside the tab, never a browser tab of its own: a draft has no public page to open. -->
          <template v-else-if="step === 'preview'">
            <!-- At the applicant's own width, so it is the form as they see it. -->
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

          <!--
            Which answers a reviewer reads first (E19/F03/S01). NOT gated on `formEditable`: the
            form freezes at the first application, and this deliberately does not, because an
            organizer only finds out which answers they needed once they are reviewing.
          -->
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
            <!-- On the questions as saved: a question still being written is not one an application
                 can have answered (E33/F03/S01). -->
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

          <!-- The status of any save on any step: the essentials' Ask this saves the moment it is
               ticked, and said so here. The button is the questions' own. -->
          <div
            v-if="formEditable && (savesHere || formSaveStatus !== 'idle')"
            class="form-save-row"
          >
            <button
              v-if="savesHere"
              class="btn btn--primary done-button"
              :disabled="!canSaveForm"
              @click="saveApplicationForm()"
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
            <!-- Save form says it on its own steps; a tick's save out says it here, or the row
                 stood empty under its rule. -->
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

/* The sibling tabs' padding, so moving between them the content does not jump. */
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
/* Back at the start, the step onward at the end, as on the import. */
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
.retry-button {
  flex-shrink: 0;
  background: none;
  border: 1px solid var(--mm-red);
  color: var(--mm-red);
  border-radius: var(--radius-control);
  padding: var(--space-1) var(--space-3);
  cursor: pointer;
  font-size: var(--text-xs);
}
/* The beige card's own muted ink: `--mm-text-muted` is 4.23:1 on beige, below AA (T315). */
.form-loading-banner {
  font-size: var(--text-xs);
  line-height: 1.4;
  color: var(--mm-text-muted-on-beige);
  background: var(--mm-beige);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  padding: var(--space-2) var(--space-3);
}
/*
 * The confirm action sits at the row's right (E17/F03/S02). The row had no `justify-content`, so it
 * defaulted to the start and the save button sat bottom LEFT with its status messages trailing to
 * its right.
 *
 * `margin-left: auto` on the button rather than `justify-content: flex-end` on the row, so the
 * status - saved, the validation error, the incomplete hint - stays readable at the START of the
 * row instead of being crowded against the button.
 */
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
/*
 * Height, padding, radius, type, focus and the disabled state come from `.btn btn--primary`
 * (E17/F03/S02). This re-decided all of them, and set its label at `--text-lg` - which the scale
 * documents as "section headings, card titles", two steps above the `--text-sm` it names for
 * BUTTONS. Only the minimum footprint is this screen's own.
 */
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

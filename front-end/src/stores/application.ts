import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  requestLoginCode,
  verifyLoginCode,
  resumeSignIn,
  endRememberedSignIn,
  type SignedIn,
  verifyErrorFrom,
  codeStateFrom,
  type CodeState,
  requestErrorFrom,
  saveErrorFrom,
  fetchApplicantApplication,
  saveApplicantApplication,
  checkInWithDoorCode,
  checkOutWithDoorCode,
  undoOwnCheckIn,
  undoOwnCheckOut,
} from '@/utils/applicantApi';
import { getApiErrorMessage, getApiErrorStatus, isFormChanged } from '@/utils/api';
import { isHumanCheckRequired } from '@/utils/captcha';
import {
  IntakeMode,
  type ApplicantApplication,
  type EssentialFormOptions,
  type FormField,
} from '@/assets/types/datatypes';
import { EMPTY_ESSENTIAL_OPTIONS } from '@/utils/essentialFields';
import { fetchPublicApplicationForm } from '@/utils/publicApplicationForm';
import { fetchVendorPage, type VendorPageInfo, type VendorPageRead } from '@/utils/vendorPage';

export interface ApplicationRead {
  application: ApplicantApplication | null;
  failed: boolean;
}

export interface VendorRead {
  failed: boolean;
  notFound: boolean;
}

const SESSION_KEY = 'conventioner.applicantSession';

interface StoredSession {
  marketId: string;
  marketSlug: string;
  applicantEmail: string;
  token: string;
}

function storedSession(): StoredSession | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const session = parsed as Partial<StoredSession>;
    if (!session.marketId || !session.marketSlug || !session.applicantEmail || !session.token) {
      return null;
    }
    return session as StoredSession;
  } catch {
    return null;
  }
}

function keepSession(session: StoredSession | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {}
}

const DOOR_CODE_KEY = 'conventioner.doorCode';

interface HeldDoorCode {
  marketSlug: string;
  code: string;
  applicantEmail: string | null;
}

function storedDoorCode(): HeldDoorCode | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(DOOR_CODE_KEY) ?? 'null') as unknown;
    const held = parsed as Partial<HeldDoorCode> | null;
    if (!held?.marketSlug || !held.code) return null;
    const applicantEmail = typeof held.applicantEmail === 'string' ? held.applicantEmail : null;
    return { marketSlug: held.marketSlug, code: held.code, applicantEmail };
  } catch {
    return null;
  }
}

function keepDoorCode(held: HeldDoorCode | null): void {
  try {
    if (held) sessionStorage.setItem(DOOR_CODE_KEY, JSON.stringify(held));
    else sessionStorage.removeItem(DOOR_CODE_KEY);
  } catch {}
}

const DRAFT_KEY = 'conventioner.applicationDraft';

export interface ApplicationDraft {
  marketSlug: string;
  applicantEmail: string;
  formData: Record<string, unknown>;
  saveAfterSignIn: boolean;
  formVersion: string | null;
}

function storedDraft(): ApplicationDraft | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const draft = parsed as Partial<ApplicationDraft>;
    if (
      typeof draft.marketSlug !== 'string' ||
      typeof draft.applicantEmail !== 'string' ||
      !draft.formData ||
      typeof draft.formData !== 'object' ||
      Array.isArray(draft.formData)
    ) {
      return null;
    }
    return {
      marketSlug: draft.marketSlug,
      applicantEmail: draft.applicantEmail,
      formData: draft.formData,
      saveAfterSignIn: draft.saveAfterSignIn === true,
      formVersion: typeof draft.formVersion === 'string' ? draft.formVersion : null,
    };
  } catch {
    return null;
  }
}

function keepDraft(draft: ApplicationDraft | null): void {
  try {
    if (draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(DRAFT_KEY);
  } catch {}
}

export type CheckInResult = { ok: true } | { ok: false; message: string; signedOut: boolean };

export type CodeAnswer =
  | { ok: true }
  | { ok: false; sentence: string; codeState: CodeState | null; humanCheckRequired: boolean };

export const useApplicationStore = defineStore('application', () => {
  const session = ref<StoredSession | null>(storedSession());
  const marketId = computed(() => session.value?.marketId ?? null);
  const marketSlug = computed(() => session.value?.marketSlug ?? null);
  const applicantEmail = computed(() => session.value?.applicantEmail ?? null);
  const token = computed(() => session.value?.token ?? null);
  let epoch = 0;
  const application = ref<ApplicantApplication | null>(null);
  const error = ref<string | null>(null);
  const page = ref<VendorPageInfo | null>(null);
  const formFields = ref<FormField[]>([]);
  const essentialOptions = ref<EssentialFormOptions>(EMPTY_ESSENTIAL_OPTIONS);
  const formVersion = ref<string | null>(null);
  const formChangedError = ref<string | null>(null);
  const formChanged = computed(
    () => formChangedError.value !== null && formChangedError.value === error.value,
  );
  const heldDoorCode = ref<HeldDoorCode | null>(storedDoorCode());
  const draft = ref<ApplicationDraft | null>(storedDraft());

  function draftFor(slug: string, email: string | null): ApplicationDraft | null {
    const held = draft.value;
    if (!held || !email || held.marketSlug !== slug || held.applicantEmail !== email) return null;
    return held;
  }

  function holdDraft(formData: Record<string, unknown>): void {
    if (!marketSlug.value || !applicantEmail.value) return;
    draft.value = {
      marketSlug: marketSlug.value,
      applicantEmail: applicantEmail.value,
      formData: JSON.parse(JSON.stringify(formData)) as Record<string, unknown>,
      saveAfterSignIn: false,
      formVersion: null,
    };
    keepDraft(draft.value);
  }

  function dropDraft(): void {
    draft.value = null;
    keepDraft(null);
  }

  function takeSaveAfterSignIn(): { formVersion: string | null } | null {
    const held = marketSlug.value ? draftFor(marketSlug.value, applicantEmail.value) : null;
    if (!held?.saveAfterSignIn) return null;
    draft.value = { ...held, saveAfterSignIn: false, formVersion: null };
    keepDraft(draft.value);
    return { formVersion: held.formVersion };
  }

  function isAuthenticatedFor(slug: string): boolean {
    return token.value !== null && marketSlug.value === slug;
  }

  let pageReads = 0;

  async function loadPage(slug: string): Promise<VendorPageRead> {
    const mine = ++pageReads;
    const read = await fetchVendorPage(slug);
    if (mine === pageReads) page.value = read.page;
    return read;
  }

  async function loadVendorRead(): Promise<VendorRead> {
    const slug = marketSlug.value;
    if (!slug) return { failed: false, notFound: false };
    const asked = epoch;
    const asksQuestions = page.value?.intakeMode === IntakeMode.Form;
    const [read, form] = await Promise.all([
      fetchApplication(),
      asksQuestions ? fetchPublicApplicationForm(slug) : Promise.resolve(null),
    ]);
    if (epoch !== asked) return { failed: false, notFound: false };
    formFields.value = form?.fields ?? [];
    essentialOptions.value = form?.essentialOptions ?? EMPTY_ESSENTIAL_OPTIONS;
    formVersion.value = form?.formVersion ?? null;
    return {
      failed: read.failed || Boolean(form?.failed && !form.notFound),
      notFound: Boolean(form?.notFound),
    };
  }

  async function requestCode(
    slug: string,
    email: string,
    captchaToken: string,
  ): Promise<CodeAnswer> {
    try {
      await requestLoginCode(slug, email, captchaToken);
      const held = heldDoorCode.value;
      if (held && held.marketSlug === slug && held.applicantEmail === null) {
        holdDoorCode(slug, held.code, email);
      }
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        sentence: requestErrorFrom(err),
        codeState: null,
        humanCheckRequired: isHumanCheckRequired(err),
      };
    }
  }

  function holdSignIn(slug: string, result: SignedIn & { token: string }): void {
    const held = draft.value;
    if (held && held.marketSlug === slug && held.applicantEmail !== result.applicantEmail) {
      dropDraft();
    }
    const door = heldDoorCode.value;
    if (door && door.marketSlug === slug && !doorCodeIsFor(door, result.applicantEmail)) {
      dropDoorCode();
    }
    session.value = {
      marketId: result.marketId,
      marketSlug: slug,
      applicantEmail: result.applicantEmail,
      token: result.token,
    };
    keepSession(session.value);
  }

  function signedInAs(slug: string, email: string): boolean {
    const standing = session.value;
    return !!standing && standing.marketSlug === slug && standing.applicantEmail === email;
  }

  async function verifyCode(
    slug: string,
    email: string,
    code: string,
    remember: boolean,
    captchaToken: string,
  ): Promise<CodeAnswer> {
    try {
      const result = await verifyLoginCode(slug, email, code, remember, captchaToken);
      if (!result.token) {
        return {
          ok: false,
          sentence: 'Sign-in did not complete. Please request a new code and try again.',
          codeState: null,
          humanCheckRequired: false,
        };
      }
      if (!signedInAs(slug, result.applicantEmail)) epoch += 1;
      holdSignIn(slug, { ...result, token: result.token });
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        sentence: verifyErrorFrom(err),
        codeState: codeStateFrom(err),
        humanCheckRequired: isHumanCheckRequired(err),
      };
    }
  }

  async function resume(slug: string, renewing: string | null = null): Promise<boolean> {
    const asked = epoch;
    const signedInHereWhenAsked = isAuthenticatedFor(slug);
    try {
      const result = await resumeSignIn(slug);
      if (!result.token) return false;
      if (renewing !== null && result.applicantEmail !== renewing) return false;
      const signedInHereSince = !signedInHereWhenAsked && isAuthenticatedFor(slug);
      if (epoch !== asked || signedInHereSince) return false;
      if (session.value && !signedInAs(slug, result.applicantEmail)) epoch += 1;
      holdSignIn(slug, { ...result, token: result.token });
      return true;
    } catch {
      return false;
    }
  }

  async function withRenewal<T>(
    asked: number,
    call: (slug: string, token: string) => Promise<T>,
  ): Promise<T> {
    const slug = marketSlug.value;
    const email = applicantEmail.value;
    if (!slug || !email || !token.value) throw new Error('Not signed in');
    try {
      return await call(slug, token.value);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status !== 401 || epoch !== asked || !(await resume(slug, email))) throw err;
      if (epoch !== asked || !token.value) throw err;
      return call(slug, token.value);
    }
  }

  async function fetchApplication(): Promise<ApplicationRead> {
    if (!token.value || !marketSlug.value) return { application: null, failed: false };
    const asked = epoch;
    error.value = null;
    try {
      const app = await withRenewal(asked, fetchApplicantApplication);
      if (epoch !== asked) return { application: null, failed: false };
      application.value = app;
      return { application: app, failed: false };
    } catch (err: unknown) {
      if (epoch !== asked) return { application: null, failed: false };
      if ((err as { response?: { status?: number } })?.response?.status === 401) {
        clearSession();
        error.value = 'Your session has expired. Please sign in again.';
        return { application: null, failed: false };
      }
      error.value = requestErrorFrom(err);
      return { application: null, failed: true };
    }
  }

  async function saveApplication(
    formData: Record<string, unknown>,
    version: string | null = formVersion.value,
  ): Promise<ApplicantApplication | null> {
    if (!token.value || !marketSlug.value) return null;
    const slug = marketSlug.value;
    const email = applicantEmail.value;
    const asked = epoch;
    error.value = null;
    formChangedError.value = null;
    try {
      const app = await withRenewal(asked, (slug, current) =>
        saveApplicantApplication(slug, current, formData, version),
      );
      if (epoch !== asked) return null;
      application.value = app;
      return app;
    } catch (err: unknown) {
      if (epoch !== asked) return null;
      if ((err as { response?: { status?: number } })?.response?.status === 401) {
        if (email) {
          draft.value = {
            marketSlug: slug,
            applicantEmail: email,
            formData: JSON.parse(JSON.stringify(formData)) as Record<string, unknown>,
            saveAfterSignIn: true,
            formVersion: version,
          };
          keepDraft(draft.value);
        }
        clearSession();
        error.value = email
          ? 'Your session has expired. Sign in again, and your answers will be saved.'
          : 'Your session has expired. Please sign in again.';
      } else {
        error.value = saveErrorFrom(err);
        if (isFormChanged(err)) formChangedError.value = error.value;
      }
      return null;
    }
  }

  function holdDoorCode(slug: string, code: string, email: string | null = null): void {
    heldDoorCode.value = { marketSlug: slug, code, applicantEmail: email };
    keepDoorCode(heldDoorCode.value);
  }

  function dropDoorCode(): void {
    heldDoorCode.value = null;
    keepDoorCode(null);
  }

  function doorCodeIsFor(held: HeldDoorCode, email: string | null): boolean {
    return held.applicantEmail === null || held.applicantEmail === email;
  }

  function takeDoorCode(slug: string): string | null {
    const held = heldDoorCode.value;
    if (!held || held.marketSlug !== slug || !doorCodeIsFor(held, applicantEmail.value)) {
      return null;
    }
    dropDoorCode();
    return held.code;
  }

  function setCheckedIn(date: string, at: string | null): void {
    const app = application.value;
    if (!app?.seats) return;
    app.seats = app.seats.map((seat) => (seat.date === date ? { ...seat, checkedInAt: at } : seat));
  }

  function setCheckedOut(date: string, at: string | null): void {
    const app = application.value;
    if (!app?.seats) return;
    app.seats = app.seats.map((seat) =>
      seat.date === date ? { ...seat, checkedOutAt: at } : seat,
    );
  }

  function checkInRefusal(err: unknown, fallback: string): CheckInResult {
    if (getApiErrorStatus(err) === 401) return signedOutRefusal();
    return { ok: false, message: getApiErrorMessage(err, fallback), signedOut: false };
  }

  function signedOutRefusal(): CheckInResult {
    clearSession();
    error.value = 'Your session has expired. Please sign in again.';
    return { ok: false, message: error.value, signedOut: true };
  }

  const LEFT: CheckInResult = { ok: false, message: '', signedOut: false };

  async function checkIn(date: string, doorCode: string): Promise<CheckInResult> {
    if (!token.value || !marketSlug.value) return signedOutRefusal();
    const asked = epoch;
    try {
      const { checkedInAt } = await withRenewal(asked, (slug, current) =>
        checkInWithDoorCode(slug, current, date, doorCode),
      );
      if (epoch !== asked) return LEFT;
      setCheckedIn(date, checkedInAt);
      return { ok: true };
    } catch (err: unknown) {
      if (epoch !== asked) return LEFT;
      return checkInRefusal(err, 'You were not checked in. Please try again.');
    }
  }

  async function undoCheckIn(date: string): Promise<CheckInResult> {
    if (!token.value || !marketSlug.value) return signedOutRefusal();
    const asked = epoch;
    try {
      await withRenewal(asked, (slug, current) => undoOwnCheckIn(slug, current, date));
      if (epoch !== asked) return LEFT;
      setCheckedIn(date, null);
      return { ok: true };
    } catch (err: unknown) {
      if (epoch !== asked) return LEFT;
      return checkInRefusal(err, 'Your check-in was not undone. Please try again.');
    }
  }

  async function checkOut(date: string, doorCode: string): Promise<CheckInResult> {
    if (!token.value || !marketSlug.value) return signedOutRefusal();
    const asked = epoch;
    try {
      const { checkedOutAt } = await withRenewal(asked, (slug, current) =>
        checkOutWithDoorCode(slug, current, date, doorCode),
      );
      if (epoch !== asked) return LEFT;
      setCheckedOut(date, checkedOutAt);
      return { ok: true };
    } catch (err: unknown) {
      if (epoch !== asked) return LEFT;
      return checkInRefusal(err, 'You were not checked out. Please try again.');
    }
  }

  async function undoCheckOut(date: string): Promise<CheckInResult> {
    if (!token.value || !marketSlug.value) return signedOutRefusal();
    const asked = epoch;
    try {
      await withRenewal(asked, (slug, current) => undoOwnCheckOut(slug, current, date));
      if (epoch !== asked) return LEFT;
      setCheckedOut(date, null);
      return { ok: true };
    } catch (err: unknown) {
      if (epoch !== asked) return LEFT;
      return checkInRefusal(err, 'Your check-out was not undone. Please try again.');
    }
  }

  function clearSession(): void {
    epoch += 1;
    session.value = null;
    application.value = null;
    formFields.value = [];
    essentialOptions.value = EMPTY_ESSENTIAL_OPTIONS;
    formVersion.value = null;
    formChangedError.value = null;
    error.value = null;
    keepSession(null);
  }

  async function signOut(slug: string): Promise<boolean> {
    dropDraft();
    try {
      await endRememberedSignIn(slug);
    } catch {
      return false;
    }
    if (draft.value?.marketSlug === slug) dropDraft();
    if (!session.value || marketSlug.value === slug) clearSession();
    return true;
  }

  return {
    marketId,
    marketSlug,
    applicantEmail,
    token,
    application,
    error,
    page,
    formFields,
    essentialOptions,
    formVersion,
    formChanged,
    heldDoorCode,
    draft,
    draftFor,
    holdDraft,
    dropDraft,
    takeSaveAfterSignIn,
    isAuthenticatedFor,
    loadPage,
    loadVendorRead,
    requestCode,
    verifyCode,
    resume,
    fetchApplication,
    saveApplication,
    clearSession,
    signOut,
    holdDoorCode,
    dropDoorCode,
    takeDoorCode,
    checkIn,
    undoCheckIn,
    checkOut,
    undoCheckOut,
  };
});

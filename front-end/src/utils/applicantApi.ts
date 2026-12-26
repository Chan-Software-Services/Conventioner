import { api, getApiErrorMessage, isRequestFailure } from '@/utils/api';
import type { ApplicantApplication, Application } from '@/assets/types/datatypes';

export async function requestLoginCode(
  marketSlug: string,
  email: string,
  captchaToken: string,
): Promise<{ message: string }> {
  const { data } = await api.post(`/public/markets/${marketSlug}/applicant-login/request-code`, {
    email,
    captcha_token: captchaToken,
  });
  return data;
}

export async function verifyLoginCode(
  marketSlug: string,
  email: string,
  code: string,
  remember: boolean,
  captchaToken: string,
): Promise<SignedIn> {
  const { data } = await api.post(`/public/markets/${marketSlug}/applicant-login/verify-code`, {
    email,
    code,
    remember,
    captcha_token: captchaToken,
  });
  return signedInFrom(data);
}

export interface SignedIn {
  success: boolean;
  marketId: string;
  applicantEmail: string;
  token?: string;
}

function signedInFrom(data: Record<string, unknown>): SignedIn {
  return {
    success: true,
    marketId: String(data.marketId ?? ''),
    applicantEmail: String(data.applicantEmail ?? ''),
    token: typeof data.token === 'string' ? data.token : undefined,
  };
}

export async function resumeSignIn(marketSlug: string): Promise<SignedIn> {
  const { data } = await api.post(`/public/markets/${marketSlug}/applicant-login/resume`, null, {
    timeout: APPLICANT_READ_TIMEOUT_MS,
  });
  return signedInFrom(data);
}

export async function endRememberedSignIn(marketSlug: string): Promise<void> {
  await api.post(`/public/markets/${marketSlug}/applicant-login/sign-out`, null, {
    timeout: APPLICANT_READ_TIMEOUT_MS,
  });
}

export function verifyErrorFrom(err: unknown): string {
  return getApiErrorMessage(err, 'That code could not be checked. Please try again.');
}

export type CodeState = 'retry' | 'spent';

export function codeStateFrom(err: unknown): CodeState | null {
  const data = isRequestFailure(err) ? err.response?.data : undefined;
  const state = (data as { codeState?: unknown } | undefined)?.codeState;
  return state === 'retry' || state === 'spent' ? state : null;
}

export function requestErrorFrom(err: unknown): string {
  return getApiErrorMessage(err, 'Unable to send code. Please try again.');
}

export function saveErrorFrom(err: unknown): string {
  return getApiErrorMessage(err, 'Your application could not be saved. Please try again.');
}

export const APPLICANT_READ_TIMEOUT_MS = 15000;

export async function fetchApplicantApplication(
  marketSlug: string,
  token: string,
): Promise<ApplicantApplication | null> {
  const { data } = await api.get(`/public/markets/${marketSlug}/applicant/application`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: APPLICANT_READ_TIMEOUT_MS,
  });
  return (data.application as ApplicantApplication | null) ?? null;
}

export async function saveApplicantApplication(
  marketSlug: string,
  token: string,
  formData: Record<string, unknown>,
  formVersion: string | null,
): Promise<ApplicantApplication> {
  const { data } = await api.put(
    `/public/markets/${marketSlug}/applicant/application`,
    { formData, formVersion },
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return data.application as ApplicantApplication;
}

export async function checkInWithDoorCode(
  marketSlug: string,
  token: string,
  date: string,
  doorCode: string,
): Promise<{ checkedInAt: string }> {
  const { data } = await api.post(
    `/public/markets/${marketSlug}/vendor/check-in`,
    { date, doorCode },
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return { checkedInAt: String(data.checkedInAt ?? '') };
}

export async function undoOwnCheckIn(
  marketSlug: string,
  token: string,
  date: string,
): Promise<void> {
  await api.delete(`/public/markets/${marketSlug}/vendor/check-in`, {
    data: { date },
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function checkOutWithDoorCode(
  marketSlug: string,
  token: string,
  date: string,
  doorCode: string,
): Promise<{ checkedOutAt: string }> {
  const { data } = await api.post(
    `/public/markets/${marketSlug}/vendor/check-out`,
    { date, doorCode },
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return { checkedOutAt: String(data.checkedOutAt ?? '') };
}

export async function undoOwnCheckOut(
  marketSlug: string,
  token: string,
  date: string,
): Promise<void> {
  await api.delete(`/public/markets/${marketSlug}/vendor/check-out`, {
    data: { date },
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function fetchMarketApplications(marketId: string): Promise<Application[]> {
  const { data } = await api.get(`/markets/${marketId}/applications`);
  return data.applications as Application[];
}

function seenOf(application: Application) {
  return {
    status: application.status,
    verdictAt: application.verdictAt ?? null,
    updatedAt: application.updatedAt,
  };
}

export interface VerdictWritten {
  application: Application;
  undoSeconds: number;
}

export async function reviewApplication(
  marketId: string,
  application: Application,
  status: string,
  ownerEmail?: string,
): Promise<VerdictWritten> {
  const { data } = await api.put(`/markets/${marketId}/applications/${application.id}/review`, {
    status,
    seen: seenOf(application),
    ...(ownerEmail ? { ownerEmail } : {}),
  });
  return { application: data.application as Application, undoSeconds: data.undoSeconds ?? 0 };
}

export interface UndoItem {
  application: Application;
}

function undoBody({ application }: UndoItem) {
  return { seen: seenOf(application) };
}

export async function undoVerdict(marketId: string, item: UndoItem): Promise<Application> {
  const { data } = await api.post(
    `/markets/${marketId}/applications/${item.application.id}/review/undo`,
    undoBody(item),
  );
  return data.application as Application;
}

export async function undoSelection(marketId: string, items: UndoItem[]): Promise<SelectionResult> {
  const { data } = await api.post(`/markets/${marketId}/applications/verdicts/undo`, {
    applications: items.map((item) => ({ id: item.application.id, ...undoBody(item) })),
  });
  return data as SelectionResult;
}

export function changedSinceSeen(
  err: unknown,
): { message: string; application: Application } | null {
  const response = (err as { response?: { status?: number; data?: Record<string, unknown> } })
    ?.response;
  if (response?.status !== 409 || !response.data?.application) return null;
  return {
    message: String(response.data.error ?? ''),
    application: response.data.application as Application,
  };
}

export interface SelectionResult {
  written: string[];
  skipped: { id: string; email: string | null; reason: string }[];
  undoSeconds?: number;
}

export async function reviewSelection(
  marketId: string,
  applications: Application[],
  status: string,
): Promise<SelectionResult> {
  const { data } = await api.post(`/markets/${marketId}/applications/verdicts`, {
    status,
    applications: applications.map((app) => ({
      id: app.id,
      seen: seenOf(app),
    })),
  });
  return data as SelectionResult;
}

export async function reassignFollowUp(
  marketId: string,
  applicationId: string,
  ownerEmail: string,
): Promise<Application> {
  const { data } = await api.put(
    `/markets/${marketId}/applications/${applicationId}/follow-up-owner`,
    { ownerEmail },
  );
  return data.application as Application;
}

export async function publishResults(marketId: string): Promise<{ results_published: boolean }> {
  const { data } = await api.post(`/markets/${marketId}/publish-results`);
  return data;
}

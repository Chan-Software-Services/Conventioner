import { getApiErrorMessage, getApiErrorStatus } from '@/utils/api';
import { refusalSentence } from '@/utils/useSubmit';

export interface SignInNotice {
  tone: 'error' | 'success';
  text: string;
  next?: 'reset' | 'resend';
}

export const LINK_RESENT = 'If that address needs verifying, a new link is on its way.';

export function refusedSignIn(
  err: unknown,
  fallback: string,
  { offersReset = false } = {},
): SignInNotice {
  const own = refusalSentence(err);
  if (own) return { tone: 'error', text: own };
  const status = getApiErrorStatus(err);
  if (status === null || status >= 500) {
    return { tone: 'error', text: getApiErrorMessage(err, fallback) };
  }
  const text = serverSentence(err) ?? fallback;
  if (status === 403) return { tone: 'error', text, next: 'resend' };
  if ((status === 401 || status === 429) && offersReset) {
    return { tone: 'error', text, next: 'reset' };
  }
  return { tone: 'error', text };
}

export function resentLink(err: unknown | null): SignInNotice {
  const status = err === null ? 200 : getApiErrorStatus(err);
  if (status === 429) {
    return {
      tone: 'error',
      text: serverSentence(err) ?? 'You have asked several times. Try again later.',
    };
  }
  if (status !== null && status < 500) return { tone: 'success', text: LINK_RESENT };
  return {
    tone: 'error',
    text: getApiErrorMessage(err, 'The link was not sent. Try again.'),
    next: 'resend',
  };
}

function serverSentence(err: unknown): string | undefined {
  const data = (err as { response?: { data?: { message?: unknown; msg?: unknown } } }).response
    ?.data;
  return [data?.message, data?.msg].find((s): s is string => typeof s === 'string' && s !== '');
}

import axios, {
  AxiosError,
  type AxiosRequestTransformer,
  type InternalAxiosRequestConfig,
} from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_FLASK_HOST,
  withCredentials: true,
  transformRequest: [...defaultTransforms(), refuseWhatTheHostWould],
});

export const plainAxios = axios;

export const OFFLINE_MESSAGE = 'You seem to be offline. Check the connection and try again.';
export const SERVER_FAULT_MESSAGE = 'Something went wrong on our side. Try again in a moment.';
export const SESSION_ENDED_MESSAGE = 'Your session has ended. Sign in again.';
export const REQUEST_TOO_LARGE_MESSAGE = 'This was larger than the 4.5 MB one request can carry.';

export const MAX_REQUEST_BODY_BYTES = 4_500_000;
export const REQUEST_TOO_LARGE_CODE = 'ERR_REQUEST_TOO_LARGE';

function defaultTransforms(): AxiosRequestTransformer[] {
  const transforms = axios.defaults.transformRequest;
  if (!transforms) return [];
  return Array.isArray(transforms) ? transforms : [transforms];
}

function textPassesTheLimit(text: string): boolean {
  if (text.length > MAX_REQUEST_BODY_BYTES) return true;
  if (text.length * 3 <= MAX_REQUEST_BODY_BYTES) return false;
  return new TextEncoder().encode(text).byteLength > MAX_REQUEST_BODY_BYTES;
}

function passesTheHostsLimit(data: unknown): boolean {
  if (typeof data === 'string') return textPassesTheLimit(data);
  if (data instanceof Blob) return data.size > MAX_REQUEST_BODY_BYTES;
  if (data instanceof ArrayBuffer || ArrayBuffer.isView(data))
    return data.byteLength > MAX_REQUEST_BODY_BYTES;
  if (data instanceof URLSearchParams) return textPassesTheLimit(data.toString());
  if (data instanceof FormData) {
    let bytes = 0;
    for (const [, value] of data.entries()) {
      bytes += typeof value === 'string' ? new TextEncoder().encode(value).byteLength : value.size;
      if (bytes > MAX_REQUEST_BODY_BYTES) return true;
    }
  }
  return false;
}

function refuseWhatTheHostWould(this: InternalAxiosRequestConfig, data: unknown): unknown {
  if (passesTheHostsLimit(data)) {
    throw new AxiosError(REQUEST_TOO_LARGE_MESSAGE, REQUEST_TOO_LARGE_CODE, this);
  }
  return data;
}

function sentenceOf(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const { error, message } = data as { error?: unknown; message?: unknown };
  if (typeof error === 'string' && error) return error;
  if (typeof message === 'string' && message) return message;
  return null;
}

export function getApiErrorMessage(err: unknown, fallback: string): string {
  if (!isRequestFailure(err)) return fallback;
  if (err.code === REQUEST_TOO_LARGE_CODE) return REQUEST_TOO_LARGE_MESSAGE;
  return answerMessage(err.response, fallback);
}

export function isRequestFailure(err: unknown): err is AxiosError {
  return axios.isAxiosError(err) && !axios.isCancel(err);
}

export function answerMessage(
  response: { status: number; data?: unknown } | undefined,
  fallback: string,
): string {
  if (!response) return OFFLINE_MESSAGE;
  if (response.status === 500) return SERVER_FAULT_MESSAGE;
  const sentence = sentenceOf(response.data);
  if (sentence) return sentence;
  if (response.status >= 500) return SERVER_FAULT_MESSAGE;
  if (response.status === 401) return SESSION_ENDED_MESSAGE;
  if (response.status === 413) return REQUEST_TOO_LARGE_MESSAGE;
  return fallback;
}

export function getApiErrorStatus(err: unknown): number | null {
  return axios.isAxiosError(err) ? (err.response?.status ?? null) : null;
}

export const ORGANIZATION_CHANGED_CODE = 'organization_changed';

export function isOrganizationChanged(err: unknown): boolean {
  if (!axios.isAxiosError(err) || err.response?.status !== 409) return false;
  const data: unknown = err.response.data;
  return (
    !!data &&
    typeof data === 'object' &&
    (data as { code?: unknown }).code === ORGANIZATION_CHANGED_CODE
  );
}

const SIGN_IN_PATHS = new Set(['/login', '/login-otp', '/request-otp', '/register', '/logout']);
const SESSION_PROBE_PATH = '/check-session';

function endsTheSession(url: string | undefined): boolean {
  if (!url) return true;
  const path = new URL(url, 'http://request.invalid').pathname;
  if (path.startsWith('/public/')) return false;
  return !SIGN_IN_PATHS.has(path) && path !== SESSION_PROBE_PATH;
}

export function onSessionEnded(handler: () => void): () => void {
  const id = api.interceptors.response.use(undefined, (err: unknown) => {
    if (
      axios.isAxiosError(err) &&
      err.response?.status === 401 &&
      endsTheSession(err.config?.url)
    ) {
      handler();
    }
    return Promise.reject(err);
  });
  return () => api.interceptors.response.eject(id);
}

export const MARKET_CHANGED_CODE = 'market_changed';

export function isMarketChanged(err: unknown): boolean {
  if (!axios.isAxiosError(err) || err.response?.status !== 409) return false;
  const data: unknown = err.response.data;
  return (
    !!data && typeof data === 'object' && (data as { code?: unknown }).code === MARKET_CHANGED_CODE
  );
}

export const VENDOR_IS_HERE_CODE = 'vendor_is_here';

export function isVendorHere(err: unknown): boolean {
  if (!axios.isAxiosError(err) || err.response?.status !== 409) return false;
  const data: unknown = err.response.data;
  return (
    !!data && typeof data === 'object' && (data as { code?: unknown }).code === VENDOR_IS_HERE_CODE
  );
}

export const NOTE_CHANGED_CODE = 'note_changed';

export function isNoteChanged(err: unknown): boolean {
  if (!axios.isAxiosError(err) || err.response?.status !== 409) return false;
  const data: unknown = err.response.data;
  return (
    !!data && typeof data === 'object' && (data as { code?: unknown }).code === NOTE_CHANGED_CODE
  );
}

export const FORM_CHANGED_CODE = 'form_changed';

export function isFormChanged(err: unknown): boolean {
  if (!axios.isAxiosError(err) || err.response?.status !== 409) return false;
  const data: unknown = err.response.data;
  return (
    !!data && typeof data === 'object' && (data as { code?: unknown }).code === FORM_CHANGED_CODE
  );
}

export function onMarketChanged(handler: () => void): () => void {
  const id = api.interceptors.response.use(undefined, (err: unknown) => {
    if (isMarketChanged(err)) handler();
    return Promise.reject(err);
  });
  return () => api.interceptors.response.eject(id);
}

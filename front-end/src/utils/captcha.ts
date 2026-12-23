import { Refusal } from '@/utils/useSubmit';

export interface HumanCheckRenderOptions {
  sitekey: string;
  action: string;
  appearance: 'interaction-only';
  size: 'flexible' | 'compact';
  'refresh-expired': 'auto';
  retry: 'auto';
  execution: 'render';
  theme: 'light';
  language: 'auto';
  callback: (token: string) => void;
  'error-callback': (code: string) => void;
  'expired-callback': () => void;
  'unsupported-callback': () => void;
  'before-interactive-callback': () => void;
  'after-interactive-callback': () => void;
}

export interface Turnstile {
  render: (container: HTMLElement, options: HumanCheckRenderOptions) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

export const HUMAN_CHECK_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const HUMAN_CHECK_LOAD_TIMEOUT_MS = 15_000;

export const HUMAN_CHECK_SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? '';

export const PLACEHOLDER_TOKEN = 'e2e-test-captcha-token';

export const HUMAN_CHECK_DIDNT_LOAD =
  "The check that you're a person didn't load. Check your connection, then reload the page.";

export const HUMAN_CHECK_NOT_CONFIRMED = "We couldn't confirm you're a person. Try again.";

export class HumanCheckUnavailable extends Refusal {
  constructor() {
    super(HUMAN_CHECK_DIDNT_LOAD);
    this.name = 'HumanCheckUnavailable';
  }
}

let loading: Promise<Turnstile> | null = null;

export function loadHumanCheck(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;

  const script = document.createElement('script');
  script.src = HUMAN_CHECK_SCRIPT_URL;
  script.async = true;
  const load = new Promise<Turnstile>((resolve, reject) => {
    const timer = setTimeout(fail, HUMAN_CHECK_LOAD_TIMEOUT_MS);
    function fail() {
      clearTimeout(timer);
      script.remove();
      if (loading === load) loading = null;
      reject(new HumanCheckUnavailable());
    }
    script.addEventListener('load', () => {
      if (!window.turnstile) return fail();
      clearTimeout(timer);
      resolve(window.turnstile);
    });
    script.addEventListener('error', fail);
  });
  loading = load;
  document.head.appendChild(script);
  return load;
}

export interface HumanCheckHandle {
  token: () => Promise<string>;
  reset: () => void;
}

export function isHumanCheckRequired(error: unknown): boolean {
  const response = (error as { response?: { status?: number; data?: { captcha?: unknown } } })
    ?.response;
  return response?.status === 403 && response.data?.captcha === 'required';
}

export async function withHumanCheck<T>(
  check: HumanCheckHandle,
  send: (token: string) => Promise<T>,
  required: (error: unknown) => boolean = isHumanCheckRequired,
  sends = 2,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const token = await check.token();
    try {
      return await send(token);
    } catch (error) {
      if (!required(error)) throw error;
      if (attempt === sends) throw new Refusal(HUMAN_CHECK_NOT_CONFIRMED);
    } finally {
      check.reset();
    }
  }
}

export async function withHumanCheckWhenAsked<T>(
  held: HumanCheckHandle | null,
  ask: () => Promise<HumanCheckHandle>,
  send: (token?: string) => Promise<T>,
): Promise<T> {
  if (held) return withHumanCheck(held, send);
  try {
    return await send();
  } catch (error) {
    if (!isHumanCheckRequired(error)) throw error;
  }
  return withHumanCheck(await ask(), send, isHumanCheckRequired, 1);
}

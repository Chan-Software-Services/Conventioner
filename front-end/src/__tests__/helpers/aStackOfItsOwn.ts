import { vi } from 'vitest';

const STACK_VARS = [
  'CI',
  'COMPOSE_PROJECT_NAME',
  'TH_BACKEND_PORT',
  'TH_FRONTEND_PORT',
  'TH_MONGO_PORT',
  'BACKEND_URL',
  'FRONTEND_PORT',
  'VITE_BACKEND_URL',
];

export const SLOT_7 = {
  COMPOSE_PROJECT_NAME: 'conventioner-7',
  TH_BACKEND_PORT: '5071',
  TH_FRONTEND_PORT: '5243',
  TH_MONGO_PORT: '27087',
};

export const LOADS_A_CONFIG = 60_000;

const saved = Object.fromEntries(STACK_VARS.map((name) => [name, process.env[name]]));

export async function withStack<T>(
  env: Record<string, string>,
  load: () => Promise<T>,
): Promise<T> {
  vi.resetModules();
  for (const name of STACK_VARS) delete process.env[name];
  Object.assign(process.env, env);
  return load();
}

export function playwrightConfigWith(env: Record<string, string>) {
  return withStack(env, async () => (await import('../../../playwright.config')).default);
}

export function restoreStackVars() {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

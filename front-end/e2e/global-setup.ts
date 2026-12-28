import type { FullConfig } from '@playwright/test';
import { mongoEval } from './helpers/mongo';
import { hostNetworkSettled } from './helpers/networkSettles';
import { clearStackLocks } from './helpers/stackLock';
import { stackReady } from './helpers/stackReady';

export default async function globalSetup(config: FullConfig): Promise<void> {
  mongoEval('db.sign_in_attempts.deleteMany({})');
  clearStackLocks();
  await hostNetworkSettled();
  const baseURL = config.projects[0]?.use.baseURL;
  if (!baseURL) throw new Error('e2e: the config names no baseURL to wait for the stack at');
  await stackReady(baseURL);
}

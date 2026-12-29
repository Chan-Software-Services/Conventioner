import type { APIRequestContext } from '@playwright/test';
import { createApplicantLoginChallenge } from './seedApplicantMarket';
import { HUMAN_CHECK_TOKEN } from './humanCheck';
import { mongoEval } from './mongo';
import type { VendorPage } from '../pages/VendorPage';

export const VENDOR_CODE = '602914';

export async function signInOnThePage(
  vendorPage: VendorPage,
  marketId: string,
  email: string,
): Promise<void> {
  await vendorPage.requestCode(email);
  createApplicantLoginChallenge(marketId, email, VENDOR_CODE);
  await vendorPage.enterCode(VENDOR_CODE);
  await vendorPage.signedInAs.waitFor({ timeout: 10000 });
}

export async function vendorToken(
  request: APIRequestContext,
  baseURL: string,
  marketSlug: string,
  marketId: string,
  email: string,
): Promise<string> {
  const asked = await request.post(
    `${baseURL}/public/markets/${marketSlug}/applicant-login/request-code`,
    { data: { email, captcha_token: HUMAN_CHECK_TOKEN } },
  );
  if (!asked.ok()) throw new Error(`request-code: ${asked.status()} ${await asked.text()}`);
  createApplicantLoginChallenge(marketId, email, VENDOR_CODE);
  const verified = await request.post(
    `${baseURL}/public/markets/${marketSlug}/applicant-login/verify-code`,
    { data: { email, code: VENDOR_CODE, captcha_token: HUMAN_CHECK_TOKEN } },
  );
  if (!verified.ok()) throw new Error(`verify-code: ${verified.status()} ${await verified.text()}`);
  return ((await verified.json()) as { token: string }).token;
}

export function forgetSignInAttempts(): void {
  mongoEval('db.sign_in_attempts.deleteMany({})');
}

export function calendarToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

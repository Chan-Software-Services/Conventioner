import { createHash } from 'node:crypto';
import { mongoEval } from './mongo';
import { waitForRoomInWindow } from './signInWindow';

export interface SignInLimit {
  name: string;
  attempts: number;
}

const WINDOW_MS = 15 * 60 * 1000;

export const VERIFY_CODE_PER_ADDRESS_CEILING: SignInLimit = {
  name: 'verify-code:address-ceiling',
  attempts: 50,
};

export const PASSWORD_PER_ADDRESS_CEILING: SignInLimit = {
  name: 'password:address-ceiling',
  attempts: 50,
};

export const ORGANIZER_CODE_PER_ADDRESS_CEILING: SignInLimit = {
  name: 'organizer-code:address-ceiling',
  attempts: 50,
};

function counter(limit: SignInLimit, subject: string): { key: string; windowEnds: Date } {
  const window = Math.floor(Date.now() / WINDOW_MS);
  const key = createHash('sha256').update(`${limit.name}\0${subject}\0${window}`).digest('hex');
  return { key, windowEnds: new Date((window + 1) * WINDOW_MS) };
}

export async function fillSignInLimit(limit: SignInLimit, subject: string): Promise<void> {
  await waitForRoomInWindow();
  const { key, windowEnds } = counter(limit, subject);
  mongoEval(
    `db.sign_in_attempts.updateOne(${JSON.stringify({ _id: key })}, ` +
      `{ $set: { count: ${limit.attempts} }, ` +
      `$setOnInsert: { expires_at: new Date(${windowEnds.getTime()}) } }, { upsert: true })`,
  );
}

export function signInLimitCount(limit: SignInLimit, subject: string): number {
  const { key } = counter(limit, subject);
  return Number(
    mongoEval(
      `(db.sign_in_attempts.findOne(${JSON.stringify({ _id: key })}) || { count: 0 }).count`,
    ),
  );
}

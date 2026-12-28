import crypto from 'node:crypto';
import { mongoEval } from './mongo';

const CODE_LIFE_MS = 5 * 60_000;
const CODE_WAIT_MS = 60 * 60_000;

function filterFor(email: string): string {
  return `{ email: ${JSON.stringify(email.toLowerCase())} }`;
}

export function plantSignInCode(
  email: string,
  code: string,
  { tries = 0 }: { tries?: number } = {},
): void {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
  const expiresAt = Date.now() + CODE_LIFE_MS;
  mongoEval(
    `db.users.updateOne(${filterFor(email)}, { $set: { 'secrets.code': {` +
      ` hash: ${JSON.stringify(`${salt}:${digest}`)},` +
      ` expires_at: new Date(${expiresAt}),` +
      ` next_allowed_at: new Date(${expiresAt + CODE_WAIT_MS}),` +
      ` tries: NumberInt(${tries}), state: 'live' } } })`,
  );
}

const LINKS = {
  reset: {
    lifeMs: 60 * 60_000,
    nextAllowedAt: (_mailedAt: number, expiresAt: number) => expiresAt + 60 * 60_000,
  },
  verify: { lifeMs: 60 * 60_000, nextAllowedAt: (mailedAt: number) => mailedAt },
} as const;

export type AccountLinkKind = keyof typeof LINKS;

export function newAccountLink(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function accountLinkHash(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function plantAccountLink(email: string, kind: AccountLinkKind, token: string): void {
  const { lifeMs, nextAllowedAt } = LINKS[kind];
  const mailedAt = Date.now();
  const expiresAt = mailedAt + lifeMs;
  mongoEval(
    `db.users.updateOne(${filterFor(email)}, { $set: { 'secrets.${kind}': {` +
      ` hash: ${JSON.stringify(accountLinkHash(token))},` +
      ` expires_at: new Date(${expiresAt}),` +
      ` next_allowed_at: new Date(${nextAllowedAt(mailedAt, expiresAt)}),` +
      ` tries: NumberInt(0), state: 'live' } } })`,
  );
}

export function storedAccountLinkHash(email: string, kind: AccountLinkKind): string {
  return mongoEval(
    `const account = db.users.findOne(${filterFor(email)});` +
      ` print(account?.secrets?.${kind}?.hash ?? '')`,
  );
}

export function forgetSignInCode(email: string): void {
  mongoEval(`db.users.updateOne(${filterFor(email)}, { $unset: { 'secrets.code': '' } })`);
}

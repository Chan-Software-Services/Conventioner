import { createHash, randomBytes } from 'node:crypto';
import { expect, type APIRequestContext } from '@playwright/test';
import { FAKE_CLIENT_ID, FAKE_CLIENT_REDIRECT } from './fakeClientDocument';

export interface ConnectionAsked {
  consentPath: string;
  requestId: string;
  issuer: string;
  verifier: string;
}

export async function askToConnect(
  request: APIRequestContext,
  backend: string,
  { scope, state }: { scope: string; state: string },
): Promise<ConnectionAsked> {
  const metadata = await request.get(`${backend}/.well-known/oauth-authorization-server`);
  expect(metadata.status(), 'the connector is on: API_URL is set on the stack').toBe(200);
  const issuer = ((await metadata.json()) as { issuer: string }).issuer.replace(/\/+$/, '');
  const verifier = randomBytes(32).toString('base64url');
  const authorize = new URLSearchParams({
    response_type: 'code',
    client_id: FAKE_CLIENT_ID,
    redirect_uri: FAKE_CLIENT_REDIRECT,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    scope,
    resource: `${issuer}/mcp`,
    state,
  });
  const authorized = await request.get(`${backend}/oauth/authorize?${authorize}`, {
    maxRedirects: 0,
  });
  expect(authorized.status(), await authorized.text()).toBe(302);
  const consentPath = new URL(authorized.headers()['location']!).pathname;
  expect(consentPath).toMatch(/^\/connect\/[\w-]+$/);
  const requestId = consentPath.slice('/connect/'.length);
  return { consentPath, requestId, issuer, verifier };
}

export async function exchangeCode(
  request: APIRequestContext,
  backend: string,
  { issuer, verifier }: ConnectionAsked,
  code: string,
): Promise<{ scope: string }> {
  const exchanged = await request.post(`${backend}/oauth/token`, {
    form: {
      grant_type: 'authorization_code',
      code,
      redirect_uri: FAKE_CLIENT_REDIRECT,
      client_id: FAKE_CLIENT_ID,
      code_verifier: verifier,
      resource: `${issuer}/mcp`,
    },
  });
  expect(exchanged.status(), await exchanged.text()).toBe(200);
  return (await exchanged.json()) as { scope: string };
}

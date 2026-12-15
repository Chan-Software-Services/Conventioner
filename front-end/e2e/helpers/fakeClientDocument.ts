import { mongoEval } from './mongo';

/**
 * A connected app's client document the stack's fake answers for (`back-end/connected_apps/
 * client_documents.py`, T847).
 *
 * An AI app such as Claude names itself to Conventioner by the address of a document it publishes
 * (its client id), which the back end fetches. The stack runs with `CLIENT_DOCUMENT_FAKE=true` (the
 * worktree overlay, `nm-test.sh` and CI's e2e shards set it), so the back end reads the document
 * from `fake_client_documents` instead, and a spec runs the real consent flow against it.
 */
export const FAKE_CLIENT_ID = 'https://client.example.test/client.json';
export const FAKE_CLIENT_REDIRECT = 'https://client.example.test/callback';
export const FAKE_CLIENT_NAME = 'Example Assistant';

export interface FakeClientDocument {
  /** The client id: the address the document is served at, which the document names itself. */
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

export const EXAMPLE_ASSISTANT: FakeClientDocument = {
  clientId: FAKE_CLIENT_ID,
  clientName: FAKE_CLIENT_NAME,
  redirectUris: [FAKE_CLIENT_REDIRECT],
};

/**
 * Write the document for the fake to answer for, in the shape an app publishes. Replaced when it is
 * there, so specs running side by side, each writing the same app, never meet a duplicate key.
 */
export function seedFakeClientDocument(app: FakeClientDocument = EXAMPLE_ASSISTANT): void {
  const document = {
    client_id: app.clientId,
    client_name: app.clientName,
    redirect_uris: app.redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
  mongoEval(
    `db.fake_client_documents.replaceOne(` +
      `{ _id: ${JSON.stringify(app.clientId)} }, ` +
      `{ _id: ${JSON.stringify(app.clientId)}, document: ${JSON.stringify(document)} }, ` +
      `{ upsert: true })`,
  );
}

/** The app's document is gone, as when its address stops serving one. */
export function removeFakeClientDocument(clientId: string = FAKE_CLIENT_ID): void {
  mongoEval(`db.fake_client_documents.deleteOne({ _id: ${JSON.stringify(clientId)} })`);
}

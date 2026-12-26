import { mongoEval } from './mongo';

export const FAKE_CLIENT_ID = 'https://client.example.test/client.json';
export const FAKE_CLIENT_REDIRECT = 'https://client.example.test/callback';
export const FAKE_CLIENT_NAME = 'Example Assistant';

export interface FakeClientDocument {
  clientId: string;
  clientName: string;
  redirectUris: string[];
}

export const EXAMPLE_ASSISTANT: FakeClientDocument = {
  clientId: FAKE_CLIENT_ID,
  clientName: FAKE_CLIENT_NAME,
  redirectUris: [FAKE_CLIENT_REDIRECT],
};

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

import type { APIRequestContext } from '@playwright/test';

export interface SavedApplicationForm {
  application_form: { fields: Array<Record<string, unknown>>; [key: string]: unknown };
  formRevision: number;
}

export async function saveApplicationForm(
  request: APIRequestContext,
  baseURL: string,
  marketId: string,
  form: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<SavedApplicationForm> {
  const address = `${baseURL}/markets/${encodeURIComponent(marketId)}/application-form`;
  const read = await request.get(address, { headers });
  if (!read.ok()) {
    throw new Error(`Form read failed: ${read.status()} ${await read.text()}`);
  }
  const { formRevision } = (await read.json()) as { formRevision: number };
  const res = await request.put(address, {
    headers: { 'Content-Type': 'application/json', ...headers },
    data: { ...form, formRevision },
  });
  if (!res.ok()) {
    throw new Error(`Form write failed: ${res.status()} ${await res.text()}`);
  }
  return (await res.json()) as SavedApplicationForm;
}

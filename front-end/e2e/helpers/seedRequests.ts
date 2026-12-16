import type { APIRequestContext } from '@playwright/test';
import { mongoEval } from './mongo';

/**
 * A market's requests, for the Requests page and its screen states (T874).
 *
 * A request is the vendor's own answer to "Anything else you need from us?", stored on their
 * application, which no seed script writes: it is planted here, as `vendor-notes.spec.ts` does. The
 * organizer's note and the mark that a request was handled go through the API as the organizer,
 * so each carries who and when as it would.
 */

/** One vendor's request, with what the organizer has done about it. */
export interface PlantedRequest {
  email: string;
  request: string;
  /** The organizer's note on the vendor, written as the signed-in organizer. */
  note?: string;
  /** Marked handled, as the signed-in organizer. */
  handled?: true;
}

/** Plant `request` as `email`'s answer on `marketId`, as their application would hold it. */
export function planRequest(marketId: string, email: string, request: string): void {
  mongoEval(
    `db.applications.updateOne({market_id:${JSON.stringify(marketId)}, applicant_email:${JSON.stringify(email)}}, {$set:{"form_data.essential_request": ${JSON.stringify(request)}}})`,
  );
}

/**
 * Plant every request, then write each note and mark each handled. `api` carries the organizer's
 * session, at the back end's own address (`BACKEND_URL`).
 */
export async function plantRequests(
  api: APIRequestContext,
  backend: string,
  marketId: string,
  requests: readonly PlantedRequest[],
): Promise<void> {
  for (const { email, request } of requests) planRequest(marketId, email, request);
  const at = `${backend}/markets/${marketId}/vendor-notes`;
  for (const { email, note, handled } of requests) {
    if (note) {
      const res = await api.put(`${at}/${encodeURIComponent(email)}`, { data: { note } });
      if (!res.ok()) throw new Error(`Writing a note failed: ${res.status()} ${await res.text()}`);
    }
    if (handled) {
      const res = await api.put(`${at}/${encodeURIComponent(email)}/request-handled`, {
        data: { handled: true },
      });
      if (!res.ok()) throw new Error(`Marking handled failed: ${res.status()} ${await res.text()}`);
    }
  }
}

const WINDOW_MS = 15 * 60 * 1000;
const ROOM_MS = 60 * 1000;

export const ROOM_IN_WINDOW_WAIT_MS = ROOM_MS + 1000;

export async function waitForRoomInWindow(): Promise<void> {
  const left = WINDOW_MS - (Date.now() % WINDOW_MS);
  if (left >= ROOM_MS) return;
  await new Promise((resolve) => setTimeout(resolve, left + 1000));
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { CLAIM_RENEWAL_MS, IDLE_AFTER_MS, useReviewClaims } from '@/utils/reviewClaims';

const api = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/api')>()),
  api,
}));

beforeEach(() => {
  vi.useFakeTimers();
  api.post.mockResolvedValue({ data: { application: { id: 'app-2' } } });
  api.put.mockResolvedValue({ data: { held: true } });
  api.delete.mockResolvedValue({ data: { held: false } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('the card a reviewer holds', () => {
  it('is asked of the server, after the one moved on from', async () => {
    const claims = useReviewClaims(ref('market-1'));

    const app = await claims.next('app-1', true);

    expect(api.post).toHaveBeenCalledWith('/markets/market-1/review/next', {
      after: 'app-1',
      includeFollowUps: true,
    });
    expect(app?.id).toBe('app-2');
    expect(claims.held.value).toBe('app-2');
  });

  it('is renewed while it stays open, and let go on leaving', async () => {
    const claims = useReviewClaims(ref('market-1'));
    await claims.next(null, false);

    await vi.advanceTimersByTimeAsync(CLAIM_RENEWAL_MS);
    expect(api.put).toHaveBeenCalledWith('/markets/market-1/applications/app-2/claim');

    claims.release();
    expect(api.delete).toHaveBeenCalledWith('/markets/market-1/applications/app-2/claim');
    await vi.advanceTimersByTimeAsync(CLAIM_RENEWAL_MS * 2);
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('holds nothing when every card left is held by someone else', async () => {
    api.post.mockResolvedValue({ data: { application: null } });
    const claims = useReviewClaims(ref('market-1'));

    expect(await claims.next(null, false)).toBeNull();
    expect(claims.held.value).toBeNull();
  });
});

describe('a hand-out overtaken before it answered (the Next race)', () => {
  function heldBack() {
    let answer: (id: string) => void = () => undefined;
    const pending = new Promise((resolve) => {
      answer = (id) => resolve({ data: { application: { id } } });
    });
    return { pending, answer };
  }

  it('holds nothing of a later Next', async () => {
    const first = heldBack();
    api.post.mockReturnValueOnce(first.pending);
    api.post.mockResolvedValueOnce({ data: { application: { id: 'app-3' } } });
    const claims = useReviewClaims(ref('market-1'));

    const overtaken = claims.next('app-1', false);
    expect((await claims.next('app-1', true))?.id).toBe('app-3');
    first.answer('app-2');

    expect(await overtaken).toBeUndefined();
    expect(claims.held.value).toBe('app-3');
    await vi.advanceTimersByTimeAsync(CLAIM_RENEWAL_MS);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put).toHaveBeenCalledWith('/markets/market-1/applications/app-3/claim');
  });

  it('lets go of the card a later Next overtook, once that Next has answered', async () => {
    const first = heldBack();
    api.post.mockReturnValueOnce(first.pending);
    api.post.mockResolvedValueOnce({ data: { application: { id: 'app-3' } } });
    const claims = useReviewClaims(ref('market-1'));

    const overtaken = claims.next('app-1', false);
    await claims.next('app-1', true);
    first.answer('app-2');
    await overtaken;

    expect(api.delete).toHaveBeenCalledWith('/markets/market-1/applications/app-2/claim');
    expect(api.delete).not.toHaveBeenCalledWith('/markets/market-1/applications/app-3/claim');
  });

  it('waits for the later Next before letting go, and keeps the card if it is handed again', async () => {
    const first = heldBack();
    const second = heldBack();
    api.post.mockReturnValueOnce(first.pending);
    api.post.mockReturnValueOnce(second.pending);
    const claims = useReviewClaims(ref('market-1'));

    const overtaken = claims.next('app-1', false);
    const later = claims.next('app-1', true);
    first.answer('app-2');
    await overtaken;
    expect(api.delete).not.toHaveBeenCalled();
    second.answer('app-2');

    expect((await later)?.id).toBe('app-2');
    expect(claims.held.value).toBe('app-2');
    expect(api.delete).not.toHaveBeenCalled();
  });

  it('lets go of a card claimed for a reviewer who has left since', async () => {
    const first = heldBack();
    api.post.mockReturnValueOnce(first.pending);
    const claims = useReviewClaims(ref('market-1'));

    const overtaken = claims.next(null, false);
    claims.release();
    first.answer('app-2');

    expect(await overtaken).toBeUndefined();
    expect(claims.held.value).toBeNull();
    expect(api.delete).toHaveBeenCalledWith('/markets/market-1/applications/app-2/claim');
    await vi.advanceTimersByTimeAsync(CLAIM_RENEWAL_MS);
    expect(api.put).not.toHaveBeenCalled();
  });
});

describe('an idle reviewer', () => {
  it('stops renewing, so the card lapses to someone else', async () => {
    const claims = useReviewClaims(ref('market-1'));
    await claims.next(null, false);

    await vi.advanceTimersByTimeAsync(IDLE_AFTER_MS + CLAIM_RENEWAL_MS);

    expect(api.put.mock.calls.length).toBeLessThan(IDLE_AFTER_MS / CLAIM_RENEWAL_MS);
    const before = api.put.mock.calls.length;
    await vi.advanceTimersByTimeAsync(CLAIM_RENEWAL_MS * 3);
    expect(api.put.mock.calls.length).toBe(before);
  });

  it('keeps holding while they are at it', async () => {
    const claims = useReviewClaims(ref('market-1'));
    await claims.next(null, false);

    for (let minute = 0; minute < 8; minute++) {
      claims.touch();
      await vi.advanceTimersByTimeAsync(CLAIM_RENEWAL_MS);
    }

    expect(api.put).toHaveBeenCalledTimes(8);
  });
});

import type { FloorplanObject } from '@/assets/types/datatypes';
import { api } from '@/utils/api';

export const STALE_LAYOUT = 'This layout changed elsewhere. Reload to see the latest.';
export const SAVE_FAILED = 'Could not save the layout. Retry in a moment.';

export type UploadedFloorplan = {
  gridfs_id: string;
  width: number;
  height: number;
  page?: number;
};

export interface SavedLayout {
  floorplan: FloorplanObject;
}

export async function saveLayout(
  marketId: string,
  floorplan: FloorplanObject,
  revision: number,
): Promise<SavedLayout> {
  const { data } = await api.post('/floorplans/save-to-market', {
    market_id: marketId,
    floorplan,
    revision,
  });
  return data as SavedLayout;
}

export function saveLayoutOnUnload(
  marketId: string,
  floorplan: FloorplanObject,
  revision: number,
): boolean {
  try {
    void fetch(`${import.meta.env.VITE_FLASK_HOST}/floorplans/save-to-market`, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ market_id: marketId, floorplan, revision }),
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

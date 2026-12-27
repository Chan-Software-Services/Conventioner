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

export interface SaveIds {
  saveId: string;
  followsSaveId?: string;
}

function saveBody(
  marketId: string,
  floorplan: FloorplanObject,
  revision: number,
  { saveId, followsSaveId }: SaveIds,
) {
  return {
    market_id: marketId,
    floorplan,
    revision,
    save_id: saveId,
    follows_save_id: followsSaveId,
  };
}

export async function saveLayout(
  marketId: string,
  floorplan: FloorplanObject,
  revision: number,
  ids: SaveIds,
): Promise<SavedLayout> {
  const { data } = await api.post(
    '/floorplans/save-to-market',
    saveBody(marketId, floorplan, revision, ids),
  );
  return data as SavedLayout;
}

export function saveLayoutOnUnload(
  marketId: string,
  floorplan: FloorplanObject,
  revision: number,
  ids: SaveIds,
): boolean {
  try {
    void fetch(`${import.meta.env.VITE_FLASK_HOST}/floorplans/save-to-market`, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(saveBody(marketId, floorplan, revision, ids)),
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

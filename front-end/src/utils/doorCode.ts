import { MarketPhase, type Market } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { MarketAction, mayTake } from '@/utils/marketActions';

export type DoorCode = { selfCheckIn: boolean } & (
  { code: null } | { code: string; madeAt: string; madeBy: string; url: string }
);

export const DOOR_CODE_LENGTH = 6;

export function doorCodeInWords(code: string): string {
  const half = DOOR_CODE_LENGTH / 2;
  return code.length === DOOR_CODE_LENGTH ? `${code.slice(0, half)} ${code.slice(half)}` : code;
}

export function normalizedDoorCode(typed: string): string {
  return typed.replace(/[\s-]/g, '').toUpperCase();
}

export function isWholeDoorCode(typed: string): boolean {
  return normalizedDoorCode(typed).length === DOOR_CODE_LENGTH;
}

export function offersDoorCode(market: Pick<Market, 'phase' | 'actionRefusals'> | null): boolean {
  return market?.phase === MarketPhase.MarketDays && mayTake(market, MarketAction.CheckIn);
}

function doorCodePath(marketId: string): string {
  return `/markets/${encodeURIComponent(marketId)}/door-code`;
}

export async function readDoorCode(marketId: string): Promise<DoorCode> {
  const { data } = await api.get<DoorCode>(doorCodePath(marketId));
  return data;
}

export async function makeDoorCode(marketId: string): Promise<DoorCode> {
  const { data } = await api.post<DoorCode>(doorCodePath(marketId));
  return data;
}

export async function setSelfCheckIn(marketId: string, enabled: boolean): Promise<DoorCode> {
  const { data } = await api.put<DoorCode>(
    `/markets/${encodeURIComponent(marketId)}/self-check-in`,
    { enabled },
  );
  return data;
}

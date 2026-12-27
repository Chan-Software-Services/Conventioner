import type { PreconditionResult } from '@/assets/types/datatypes';
import { VALID_TRANSITIONS } from '@/utils/phase';

export function movesServedFrom(phase: string): Record<string, PreconditionResult[]> {
  return Object.fromEntries(
    VALID_TRANSITIONS.filter(([from]) => from === phase).map(([, to]) => [to, []]),
  );
}

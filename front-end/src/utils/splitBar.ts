import type { Counted } from '@/utils/barLedger';

export interface SplitPart extends Counted {
  fill: string;
}

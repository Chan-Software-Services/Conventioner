import { onScopeDispose, ref, type Ref } from 'vue';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import {
  changedSinceSeen,
  undoSelection,
  undoVerdict,
  type SelectionResult,
  type UndoItem,
} from '@/utils/applicantApi';
import { getApiErrorMessage } from '@/utils/api';
import { applicantName } from '@/utils/essentialFields';
import { useMarketStore } from '@/stores/market';

export function nameAndEmail(app: Pick<Application, 'formData' | 'applicantEmail'>): string {
  const name = applicantName(app.formData as Record<string, unknown> | undefined);
  return name ? `${name} (${app.applicantEmail})` : app.applicantEmail;
}

export function undoLine(
  status: ApplicationStatus,
  app: Pick<Application, 'formData' | 'applicantEmail'>,
): string {
  const who = nameAndEmail(app);
  if (status === ApplicationStatus.NeedsFollowUp) return `Marked ${who} for follow-up.`;
  if (status === ApplicationStatus.ReviewerApproved) return `Approved ${who}.`;
  return `Rejected ${who}.`;
}

export interface UndoOffer {
  items: UndoItem[];
  line: string;
}

export type UndoOutcome =
  { kind: 'undone'; applications: Application[]; result?: SelectionResult } | { kind: 'refused' };

export function useVerdictUndo(
  market: Ref<Market | null | undefined>,
  adopt: (app: Application, marketId: string) => void,
) {
  const offered = ref<UndoOffer | null>(null);
  const refusal = ref('');
  const undoing = ref(false);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function withdraw() {
    if (timer) clearTimeout(timer);
    timer = null;
    offered.value = null;
    refusal.value = '';
  }

  function offer(items: (UndoItem | null)[], line: string, seconds: number) {
    withdraw();
    if (!seconds || !items.length || items.some((item) => item === null)) return;
    offered.value = { items: items as UndoItem[], line };
    timer = setTimeout(withdraw, seconds * 1000);
  }

  function offerOne(
    before: Application,
    after: Application,
    status: ApplicationStatus,
    seconds: number,
  ) {
    offer([{ application: after }], undoLine(status, before), seconds);
  }

  async function undo(): Promise<UndoOutcome> {
    const marketId = market.value?.id;
    const on = offered.value;
    if (!marketId || !on || refusal.value || undoing.value) return { kind: 'refused' };
    undoing.value = true;
    try {
      if (on.items.length === 1) {
        const undone = await undoVerdict(marketId, on.items[0]!);
        adopt(undone, marketId);
        withdraw();
        void useMarketStore().refresh();
        return { kind: 'undone', applications: [undone] };
      }
      const result = await undoSelection(marketId, on.items);
      withdraw();
      void useMarketStore().refresh();
      return { kind: 'undone', applications: [], result };
    } catch (err) {
      const changed = changedSinceSeen(err);
      if (changed) adopt(changed.application, marketId);
      refusal.value = changed?.message || getApiErrorMessage(err, 'Could not undo the verdict.');
      return { kind: 'refused' };
    } finally {
      undoing.value = false;
    }
  }

  onScopeDispose(withdraw);

  return { offered, refusal, undoing, offer, offerOne, withdraw, undo };
}

import { computed, type Ref } from 'vue';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import { changedSinceSeen, reviewApplication } from '@/utils/applicantApi';
import { getApiErrorMessage } from '@/utils/api';
import { useMarketStore } from '@/stores/market';
import { signedInEmail } from '@/utils/signedIn';
import { saveVendorNote } from '@/utils/vendorNotes';
import { MarketAction, mayTake } from '@/utils/marketActions';

export type VerdictOutcome =
  | { kind: 'written'; application: Application; undoSeconds: number }
  | { kind: 'changed'; application: Application; message: string }
  | { kind: 'failed'; message: string };

export type VerdictList = Ref<Application[]> | ((marketId: string, app: Application) => void);

export function mergeApplication(list: Application[], app: Application): Application[] {
  const index = list.findIndex((a) => a.id === app.id);
  if (index === -1) return [...list, app];
  return list.map((a, i) => (i === index ? { ...a, ...app } : a));
}

export function useVerdictActions(market: Ref<Market | null | undefined>, list: VerdictList) {
  const marketStore = useMarketStore();

  const me = computed(() => signedInEmail() ?? '');

  const people = computed(() => market.value?.peopleOnMarket ?? []);

  const writesNotes = computed(() => mayTake(market.value, MarketAction.WriteVendorNotes));

  function adopt(app: Application, marketId: string | undefined = market.value?.id) {
    if (typeof list === 'function') {
      if (marketId) list(marketId, app);
      return;
    }
    const index = list.value.findIndex((a) => a.id === app.id);
    if (index !== -1) list.value[index] = { ...list.value[index], ...app };
    else list.value.push(app);
  }

  async function give(
    app: Application,
    status: ApplicationStatus,
    ownerEmail?: string,
  ): Promise<VerdictOutcome> {
    const marketId = market.value?.id;
    if (!marketId) return { kind: 'failed', message: 'No market is open.' };
    try {
      const { application: written, undoSeconds } = await reviewApplication(
        marketId,
        app,
        status,
        ownerEmail,
      );
      adopt(written, marketId);
      void marketStore.refresh();
      return { kind: 'written', application: written, undoSeconds };
    } catch (err) {
      const changed = changedSinceSeen(err);
      if (changed) {
        adopt(changed.application, marketId);
        void marketStore.refresh();
        return { kind: 'changed', application: changed.application, message: changed.message };
      }
      return { kind: 'failed', message: getApiErrorMessage(err, 'The verdict was not saved.') };
    }
  }

  async function markFollowUp(
    app: Application,
    { ownerEmail, note }: { ownerEmail: string; note?: string },
    noteBefore: string,
  ): Promise<VerdictOutcome> {
    const marketId = market.value?.id;
    if (!marketId) return { kind: 'failed', message: 'No market is open.' };
    if (note !== undefined && writesNotes.value && note !== noteBefore.trim()) {
      try {
        await saveVendorNote(marketId, app.applicantEmail, note, noteBefore);
      } catch (err) {
        return { kind: 'failed', message: getApiErrorMessage(err, 'Could not keep the note.') };
      }
    }
    return give(
      app,
      ApplicationStatus.NeedsFollowUp,
      ownerEmail.toLowerCase() === me.value.toLowerCase() ? undefined : ownerEmail,
    );
  }

  return { me, people, writesNotes, adopt, give, markFollowUp };
}

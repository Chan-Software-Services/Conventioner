import type { Ref } from 'vue';
import { api } from '@/utils/api';
import { useSavedOnTheMarket } from '@/utils/savedOnTheMarket';
import { askedEssentialAnswers, marketEssentialOptions } from '@/utils/essentialFields';
import type { EssentialFormOptions, FormField, Market } from '@/assets/types/datatypes';

export interface HighlightCandidate {
  key: string;
  label: string;
  custom: boolean;
}

export function highlightCandidates(
  fields: FormField[],
  essentialOptions: EssentialFormOptions,
): HighlightCandidate[] {
  return [
    ...fields
      .filter((field) => field.key)
      .map((field) => ({ key: field.key, label: field.label || field.key, custom: true })),
    ...askedEssentialAnswers(essentialOptions).map((answer) => ({ ...answer, custom: false })),
  ];
}

export function liveHighlights(
  highlights: string[],
  fields: FormField[],
  essentialOptions: EssentialFormOptions,
): string[] {
  const asked = new Set(highlightCandidates(fields, essentialOptions).map((c) => c.key));
  return highlights.filter((key) => asked.has(key));
}

export function leadingLabels(
  market: Pick<Market, 'applicationForm' | 'setupObject' | 'reviewHighlights'>,
): string[] {
  const labels = new Map(
    highlightCandidates(market.applicationForm?.fields ?? [], marketEssentialOptions(market)).map(
      (candidate) => [candidate.key, candidate.label],
    ),
  );
  return (market.reviewHighlights ?? []).flatMap((key) => labels.get(key) ?? []);
}

export function useReviewHighlights(market: Ref<Market | null | undefined>) {
  const { value, none, error, save, chooseNone } = useSavedOnTheMarket<string>(
    market,
    (held) => held.reviewHighlights,
    async (id, keys, nothingLeadsTheCard) => {
      const response = await api.put(`/markets/${id}/review-highlights`, {
        keys,
        nothingLeadsTheCard,
      });
      return {
        list: response.data?.reviewHighlights ?? keys,
        none: response.data?.nothingLeadsTheCard ?? nothingLeadsTheCard,
      };
    },
    'Could not save what a reviewer reads first.',
    (held) => held.nothingLeadsTheCard ?? false,
  );
  return { highlights: value, nothingLeadsTheCard: none, error, save, chooseNone };
}

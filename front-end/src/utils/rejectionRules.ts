import type { Ref } from 'vue';
import { api } from '@/utils/api';
import { useSavedOnTheMarket } from '@/utils/savedOnTheMarket';
import type { Market, RejectionQuestion, RejectionRule } from '@/assets/types/datatypes';

export function rejectingRules(
  rules: RejectionRule[],
  questions: RejectionQuestion[],
): RejectionRule[] {
  const offered = new Map(questions.map((q) => [q.key, new Set(q.answers.map((a) => a.value))]));
  return rules.filter((rule) => rule.answers.some((answer) => offered.get(rule.key)?.has(answer)));
}

export function rulesDecide(rules: RejectionRule[], questions: RejectionQuestion[]): boolean {
  return rejectingRules(rules, questions).length > 0;
}

export function useRejectionRules(market: Ref<Market | null | undefined>) {
  const { value, none, error, save, chooseNone } = useSavedOnTheMarket<RejectionRule>(
    market,
    (held) => held.rejectionRules,
    async (id, rules, noAutomaticRejections) => {
      const response = await api.put(`/markets/${id}/rejection-rules`, {
        rules,
        noAutomaticRejections,
      });
      return {
        list: response.data?.rejectionRules ?? rules,
        none: response.data?.noAutomaticRejections ?? noAutomaticRejections,
      };
    },
    'Could not save the automatic rejections.',
    (held) => held.noAutomaticRejections ?? false,
  );
  return { rules: value, noAutomaticRejections: none, error, save, chooseNone };
}

<script setup lang="ts">
import { computed } from 'vue';
import type { TableShareNotice } from '@/assets/types/datatypes';

const props = defineProps<{
  notice: TableShareNotice;
  words?: string;
  testid: string;
}>();

type Reason = TableShareNotice['reason'];

const WORDING: Record<Reason, (address: string, words: string) => string> = {
  no_address: (_, words) =>
    words
      ? `Their answer, "${words}", has no email address in it, so they may share with a stranger.`
      : 'Their answer has no email address in it, so they may share with a stranger.',
  no_applicant: (address) => `Nobody else in this market applied as ${address}.`,
  partner_wants_full_table: (address) =>
    `${address} asked for a full table, so the two will not share one.`,
  partner_not_accepted: (address) =>
    `${address} was not accepted for this market, so the two will not share a table.`,
  partner_asked_for_someone_else: (address) =>
    `${address} asked to share with someone else, and their own request comes first.`,
  another_named_not_used: (address) =>
    `Their answer also names ${address}, who applied too. Only the first applicant named is used.`,
};

const text = computed(() =>
  WORDING[props.notice.reason](props.notice.address ?? '', props.words ?? ''),
);
</script>

<template>
  <p class="note table-share-notice" role="note" aria-label="Table share" :data-testid="testid">
    <strong>Table share:</strong> {{ text }}
  </p>
</template>

<style scoped>
.table-share-notice {
  background-color: var(--mm-tint-attention-light);
}
</style>

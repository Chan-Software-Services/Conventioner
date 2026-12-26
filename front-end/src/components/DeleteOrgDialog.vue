<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import { api, getApiErrorMessage } from '@/utils/api';
import { marketPagePath, vendorPagePath } from '@/utils/market';
import { useDialogSubmit } from '@/utils/useDialogSubmit';

interface MarketSummary {
  id: string;
  name: string;
  phase: string;
  phaseLabel: string;
  ran: boolean;
  placements: number;
  publicSlug: string | null;
}

function pagesThatStop(slug: string): string {
  return `Its market page, ${marketPagePath(slug)}, and vendor page, ${vendorPagePath(slug)}, will stop working for anyone who has the links.`;
}

const props = defineProps<{ open: boolean; orgId: string; orgName: string }>();
const emit = defineEmits<{ close: []; deleted: [] }>();

const loading = ref(false);
const errorMessage = ref('');
const canDelete = ref(false);
const blocking = ref<MarketSummary[]>([]);
const doomed = ref<MarketSummary[]>([]);

const deletion = useDialogSubmit({
  opening: () => (props.open ? props.orgId : null),
  failure: 'Could not delete this organization.',
  says: 'self',
});
const { sentence: deletionSentence } = deletion;
const shownError = computed(() => deletionSentence.value || errorMessage.value);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    loading.value = true;
    errorMessage.value = '';
    blocking.value = [];
    doomed.value = [];
    canDelete.value = false;
    try {
      const { data } = await api.get(`/organizations/${props.orgId}/deletion-preview`);
      canDelete.value = data?.canDelete === true;
      blocking.value = (data?.blockingMarkets ?? []) as MarketSummary[];
      doomed.value = (data?.marketsToDelete ?? []) as MarketSummary[];
    } catch (err) {
      errorMessage.value = getApiErrorMessage(err, 'Could not read what this would delete.');
    } finally {
      loading.value = false;
    }
  },
  { immediate: true },
);

function consequence(market: MarketSummary): string {
  const parts: string[] = [market.phaseLabel];
  if (market.ran) parts.push('it ran');
  if (market.placements) {
    parts.push(`${market.placements} assignment${market.placements === 1 ? '' : 's'}`);
  }
  return parts.join(' · ');
}

const cannotConfirm = computed(() => loading.value || !canDelete.value);

async function confirm() {
  if (cannotConfirm.value) return;
  const orgId = props.orgId;
  await deletion.submit(() => api.delete(`/organizations/${orgId}`), {
    done: () => {
      emit('deleted');
      emit('close');
    },
    refused: (err) => {
      const body = (err as { response?: { data?: Record<string, unknown> } })?.response?.data;
      if (body?.error !== 'organization_has_live_markets') return;
      canDelete.value = false;
      blocking.value = (body.blockingMarkets ?? []) as MarketSummary[];
      return String(body.message ?? '');
    },
  });
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="`Delete ${orgName}?`"
    testid="delete-org"
    size="wide"
    scroll="body"
    destructive
    confirm-label="Delete it all"
    :confirm-disabled="cannotConfirm"
    :submission="deletion"
    @close="emit('close')"
    @submit="confirm"
  >
    <p v-if="loading" class="delete-org-loading" data-testid="delete-org-loading">
      Working out what this would destroy…
    </p>

    <template v-else>
      <section v-if="blocking.length" class="delete-org-block" data-testid="delete-org-blocked">
        <p class="delete-org-lede">
          This cannot be deleted yet. It still holds
          {{ blocking.length }} market{{ blocking.length === 1 ? '' : 's' }} that
          {{ blocking.length === 1 ? 'is' : 'are' }} under way:
        </p>
        <ul class="delete-org-list">
          <li v-for="market in blocking" :key="market.id" data-testid="delete-org-blocking-market">
            <strong>{{ market.name }}</strong>
            <span class="delete-org-detail">{{ market.phaseLabel }}</span>
          </li>
        </ul>
        <p class="delete-org-help">Archive or delete them first, then come back.</p>
      </section>

      <template v-else>
        <p class="delete-org-lede">
          This deletes the organization and everything below it. There is no undo.
        </p>

        <section v-if="doomed.length" class="delete-org-section">
          <h3>{{ doomed.length }} market{{ doomed.length === 1 ? '' : 's' }} will be destroyed</h3>
          <ul class="delete-org-list">
            <li v-for="market in doomed" :key="market.id" data-testid="delete-org-doomed-market">
              <strong>{{ market.name }}</strong>
              <span class="delete-org-detail">{{ consequence(market) }}</span>
              <span
                v-if="market.publicSlug"
                class="delete-org-url"
                data-testid="delete-org-public-url"
              >
                {{ pagesThatStop(market.publicSlug) }}
              </span>
            </li>
          </ul>
        </section>
        <p v-else class="delete-org-help" data-testid="delete-org-no-markets">
          This organization holds no markets, so nothing else goes with it.
        </p>
      </template>
    </template>

    <p v-if="shownError" class="delete-org-error" data-testid="delete-org-error">
      {{ shownError }}
    </p>
  </AppDialog>
</template>

<style scoped>
.delete-org-loading,
.delete-org-lede,
.delete-org-help {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.delete-org-help {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.delete-org-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.delete-org-section h3 {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.delete-org-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.delete-org-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.delete-org-list li {
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.delete-org-detail {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.delete-org-url {
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.delete-org-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}
</style>

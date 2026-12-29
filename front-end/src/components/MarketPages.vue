<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { Market } from '@/assets/types/datatypes';
import ScrollBox from '@/components/ScrollBox.vue';
import { marketPath } from '@/utils/market';
import { placeFilterQuery } from '@/utils/resultFilters';
import { PAGE_LABELS, TAB_PAGES, pageOfRoute, tabOf, type MarketPage } from '@/utils/marketPage';
import { currentPage } from '@/utils/marketGuide';

const props = defineProps<{ market: Market | null }>();
const route = useRoute();

const here = computed(() => pageOfRoute(route.name, route.params));
const pages = computed(() => (here.value ? TAB_PAGES[tabOf(here.value)] : []));
const current = computed(() => currentPage(props.market?.phase, props.market?.allocation));

const FILTERED_PAGES: readonly MarketPage[] = ['assignments', 'vendors'];

function linkTo(marketId: string, page: MarketPage) {
  const path = marketPath(marketId, page);
  const carries =
    FILTERED_PAGES.includes(here.value as MarketPage) && FILTERED_PAGES.includes(page);
  return carries ? { path, query: placeFilterQuery(route.query) } : path;
}
</script>

<template>
  <ScrollBox v-if="market && pages.length > 1" class="market-pages" axis="x" testid="market-pages">
    <nav class="market-pages-links" aria-label="Pages">
      <RouterLink
        v-for="page in pages"
        :key="page"
        :to="linkTo(market.id, page)"
        class="market-page"
        :class="{ active: here === page, current: current === page }"
        :aria-current="here === page ? 'page' : undefined"
        :data-testid="`market-pages-${page}`"
        :data-keep-in-sight="here === page ? '' : undefined"
      >
        {{ PAGE_LABELS[page]
        }}<span
          v-if="current === page"
          class="current-dot"
          aria-hidden="true"
          data-testid="market-pages-current-dot"
        />
      </RouterLink>
    </nav>
  </ScrollBox>
</template>

<style scoped>
.market-pages {
  --scroll-box-overflow: visible;
  border-bottom: 1px solid var(--mm-border);
  background-color: var(--mm-white);
}

.market-pages-links {
  display: flex;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-6);
}

.market-page {
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  text-decoration: none;
}

@media (width <= 640px) {
  .market-fits-a-phone .market-pages {
    --scroll-box-overflow: inherit;
  }

  .market-fits-a-phone .market-pages-links {
    gap: 0;
    padding: var(--space-2);
  }

  .market-fits-a-phone .market-page {
    flex: none;
    padding: var(--space-1) var(--space-2);
    line-height: calc(var(--target-min) - 2 * var(--space-1));
    white-space: nowrap;
  }
}

.market-page:hover {
  color: var(--mm-black);
  background: var(--mm-beige);
}

.market-page.active {
  color: var(--mm-black);
  background: var(--mm-beige);
  font-weight: 600;
}

.current-dot {
  display: inline-block;
  width: 5px;
  height: 5px;
  margin-left: var(--space-2);
  vertical-align: calc(0.5cap - 2.5px);
  border-radius: var(--radius-pill);
  background: var(--brand-sign);
}
</style>

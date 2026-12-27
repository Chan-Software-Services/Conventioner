<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { Market } from '@/assets/types/datatypes';
import ScrollBox from '@/components/ScrollBox.vue';
import { marketPath } from '@/utils/market';
import { currentPage, intakeModeOf, pageForTab, pathTabLabel } from '@/utils/marketGuide';
import { TAB_LABELS, pageOfRoute, tabOf, tabsFor, type MarketTab } from '@/utils/marketPage';

const props = defineProps<{ market: Market | null }>();
const route = useRoute();

const here = computed(() => pageOfRoute(route.name, route.params));

const current = computed(() => currentPage(props.market?.phase, props.market?.allocation));
const activeTab = computed(() => (here.value ? tabOf(here.value) : null));

const tabs = computed((): MarketTab[] => tabsFor());
const path = computed(() => intakeModeOf(props.market));

function linkFor(tab: MarketTab): string {
  return marketPath(
    props.market!.id,
    pageForTab(tab, props.market?.phase, props.market?.allocation),
  );
}
</script>

<template>
  <div class="market-bar" data-testid="market-bar">
    <div class="market-bar-row">
      <ScrollBox v-if="market" class="market-bar-tabs" axis="x" tone="bar" testid="market-bar-tabs">
        <nav class="market-bar-links" aria-label="Market">
          <RouterLink
            v-for="tab in tabs"
            :key="tab"
            :to="linkFor(tab)"
            class="market-bar-tab"
            :class="{ active: activeTab === tab, current: tabOf(current) === tab }"
            :aria-current="tabOf(current) === tab ? 'step' : undefined"
            :data-testid="`market-bar-tab-${tab}`"
          >
            <span
              >{{ pathTabLabel(tab, path, TAB_LABELS)
              }}<span
                v-if="tabOf(current) === tab"
                class="current-dot"
                aria-hidden="true"
                data-testid="market-bar-current-dot"
            /></span>
          </RouterLink>
        </nav>
      </ScrollBox>
    </div>
  </div>
</template>

<style scoped>
.market-bar {
  align-self: stretch;
  background-color: var(--bar-fill);
  background-image: linear-gradient(to top, var(--bar-edge), var(--bar-edge));
  background-position: bottom;
  background-repeat: no-repeat;
  background-size: 100% 1px;
  container: market-bar / inline-size;
}

.market-bar-row {
  display: flex;
  height: 44px;
  padding: 0 var(--space-6);
}

.market-bar-tabs {
  flex-shrink: 0;
  --scroll-box-overflow: visible;
}

.market-bar-links {
  display: flex;
  flex-direction: row;
  gap: var(--space-hairline);
}

.market-bar-tab {
  --focus-halo: var(--bar-halo);
  --focus-halo-inset: var(--bar-halo-inset);
  display: inline-flex;
  align-items: center;
  height: 44px;
  padding: 0 var(--space-4);
  border-bottom: 2px solid transparent;
  font-size: var(--text-sm);
  color: var(--bar-ink-quiet);
  text-decoration: none;
  transition:
    color 0.15s,
    border-color 0.15s;
}

.market-bar-tab:hover {
  color: var(--bar-ink-hover);
  text-decoration: var(--bar-hover-underline);
}

.market-bar-tab:focus-visible {
  border-radius: var(--radius-control);
  box-shadow: var(--focus-halo);
}

.market-bar-tab.active {
  color: var(--bar-ink);
  border-bottom-color: var(--bar-sign);
}

@container market-bar (width < 49rem) {
  .market-bar-tabs {
    flex-shrink: 1;
    min-width: 0;
    max-width: 100%;
    --scroll-box-overflow: inherit;
  }

  .market-bar-tab {
    white-space: nowrap;
  }

  .market-bar-tab:focus-visible {
    box-shadow: var(--focus-halo-inset);
  }
}

@media (width <= 640px) {
  .market-fits-a-phone .market-bar-row {
    padding: 0 var(--space-4);
  }
}

.current-dot {
  display: inline-block;
  width: 5px;
  height: 5px;
  margin-left: var(--space-2);
  vertical-align: calc(0.5cap - 2.5px);
  border-radius: var(--radius-pill);
  background: var(--bar-sign);
}
</style>

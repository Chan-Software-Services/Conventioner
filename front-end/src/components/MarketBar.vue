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
      <template v-if="market">
        <h1 class="market-bar-title" data-testid="market-bar-title" :title="market.name">
          {{ market.name }}
        </h1>
        <ScrollBox class="market-bar-tabs" axis="x" tone="bar" testid="market-bar-tabs">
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
      </template>
      <span v-else class="market-bar-loading" data-testid="market-bar-loading" aria-hidden="true" />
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
  height: 50px;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: 0 var(--space-6);
}

.market-bar-title {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-2xl);
  color: var(--mm-white);
}

.market-bar-loading {
  width: 18rem;
  height: var(--space-6);
  border-radius: var(--radius-control);
  background-color: color-mix(in srgb, var(--mm-text-muted-on-dark) 20%, transparent);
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
  min-height: var(--target-min);
  padding: var(--space-2) var(--space-4);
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

@container market-bar (width < 59rem) {
  .market-bar-row {
    height: auto;
    flex-wrap: wrap;
    row-gap: 0;
    padding-top: var(--space-2);
  }

  .market-bar-title {
    flex: 1 1 100%;
  }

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
    padding: var(--space-2) var(--space-4) 0;
  }

  .market-bar-title {
    font-size: var(--text-xl);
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

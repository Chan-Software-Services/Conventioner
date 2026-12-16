<script setup lang="ts">
/**
 * The market's bar: its name and its tabs, on every market page (E22/F04/S02).
 *
 * Rendered once, by `MarketFrame`, rather than by each screen: Tables, Vendors and Attendance used
 * to draw a title of their own ("Tables: <name>") with no tabs, so moving between a market's
 * screens was two kinds of navigation. Every page is reached the same way now.
 *
 * Two marks, for two ideas: the underline is the tab you are looking at, and the dot is the tab the
 * market is worked on in its phase - so the bar and the rail beneath it say the same thing about
 * where the market is. A tab opens the page carrying the dot when it holds it (`pageForTab`).
 */
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { Market } from '@/assets/types/datatypes';
import ScrollBox from '@/components/ScrollBox.vue';
import { marketPath } from '@/utils/market';
import { currentPage, intakeModeOf, pageForTab, pathTabLabel } from '@/utils/marketGuide';
import { TAB_LABELS, pageOfRoute, tabOf, tabsFor, type MarketTab } from '@/utils/marketPage';

const props = defineProps<{ market: Market | null }>();
const route = useRoute();

/** The page or flow this route is, read off the route rather than told by each screen. */
const here = computed(() => pageOfRoute(route.name, route.params));

const current = computed(() => currentPage(props.market?.phase, props.market?.allocation));
const activeTab = computed(() => (here.value ? tabOf(here.value) : null));

/** The same seven tabs in every phase (E31/F03/S02, E45/F01/S01, E46/F01/S02). */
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
        <!-- The market's own name, whole wherever it fits beside the tabs (E22/F04/S01). -->
        <h1 class="market-bar-title" data-testid="market-bar-title" :title="market.name">
          {{ market.name }}
        </h1>
        <ScrollBox class="market-bar-tabs" axis="x" tone="dark" testid="market-bar-tabs">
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
              <!-- One inline run, so the dot is raised against the label's capitals in its line
               rather than centred as a flex item of the tab. -->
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
      <!-- Where the name will be, while the market is on its way: an empty black band read as
         broken (bug 43). The words are below it, in the card. -->
      <span v-else class="market-bar-loading" data-testid="market-bar-loading" aria-hidden="true" />
    </div>
  </div>
</template>

<style scoped>
.market-bar {
  align-self: stretch;
  background-color: var(--mm-black);
  /* Its own width decides whether the name and the tabs share a line (below), not the window's:
     the routes that lift the desktop floor reach every width between a phone and a desk. */
  container: market-bar / inline-size;
}

.market-bar-row {
  height: 50px;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  /* The rail's own inset, so the name and the rail's first stage line up. */
  padding: 0 var(--space-6);
}

/* Whole wherever it fits beside the tabs; ellipsed, with the full name on hover, only where it does
   not. The tabs never give way to it. */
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

/* The tabs fit here, so nothing scrolls, and a scroller would clip a tab's outer halo for nothing. */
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
  display: inline-flex;
  align-items: center;
  min-height: var(--target-min);
  padding: var(--space-2) var(--space-4);
  border-bottom: 2px solid transparent;
  font-size: var(--text-sm);
  color: var(--mm-text-muted-on-dark);
  text-decoration: none;
  transition:
    color 0.15s,
    border-color 0.15s;
}

.market-bar-tab:hover {
  color: var(--mm-text-hover-on-dark);
}

/* The bar is dark, so its tabs take the white halo rather than the green one (E38/F01/S01).
   Rounded only while focused: at rest a radius would curl the active tab's underline. */
.market-bar-tab:focus-visible {
  border-radius: var(--radius-control);
  box-shadow: var(--focus-halo-on-dark);
}

.market-bar-tab.active {
  color: var(--mm-white);
  border-bottom-color: var(--mm-green);
}

/*
 * Too narrow for the tabs (731px) and a readable name beside them, as the market screens that fit
 * a phone are (the router's `meta.fitsAPhone`; the design language lists them) on a phone or a
 * tablet: the name takes its own line and the tabs scroll sideways inside the bar rather
 * than widening the page. At 768 the name drew 0px wide beside them and the tabs ran past the
 * window (T142). Every other market screen keeps the desktop floor, where the bar is 968px wide.
 * In the `ScrollBox`, which clips anything drawn outside the tabs, the halo is drawn inside, and its
 * shade reads on the bar's dark ground (`tone="dark"`).
 */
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
    box-shadow: var(--focus-halo-on-dark-inset);
  }
}

/* A phone: the bar takes a smaller name, and the phone's gutter on a screen that fits a phone (the
   frame's `market-fits-a-phone`); one that keeps the desktop floor keeps the desk's inset, on one
   line with its page. */
@media (width <= 640px) {
  .market-fits-a-phone .market-bar-row {
    padding: var(--space-2) var(--space-4) 0;
  }

  .market-bar-title {
    font-size: var(--text-xl);
  }
}

/*
 * Where the market IS, as against which tab is open (E18/F02/S02). A dot rather than a second
 * underline: the underline already means "you are looking at this", and two treatments for two
 * ideas on one control is how a bar stops being readable.
 */
/* The current mark (E28/F04/S02): raised so its centre is the middle of the label's capitals - half
   the cap height above the baseline, less half its own height. `cap` is the label's own font, so it
   holds at any type size; `vertical-align: middle` centred it on the lower-case letters instead. */
.current-dot {
  display: inline-block;
  width: 5px;
  height: 5px;
  margin-left: var(--space-2);
  vertical-align: calc(0.5cap - 2.5px);
  border-radius: var(--radius-pill);
  background: var(--mm-green);
}
</style>

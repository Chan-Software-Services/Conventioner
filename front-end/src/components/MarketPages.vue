<script setup lang="ts">
/**
 * The pages of the open tab, when it has more than one (E22/F04/S03).
 *
 * Only the Assignment tab does: Settings (the rules and the run), Assignments (the assignment by
 * table), Vendors (the assignment by vendor), Payments (the money it is owed, E44/F02/S01) and
 * Requests (what each vendor asked for, T874), named for what they hold (E38/F08/S01): the first two read "Assignment" and "Result" until the
 * 2026-10-29 walk. The row sits under the rail and is
 * pinned with the frame. The dot marks the page the market is worked on in its phase, as the bar's
 * does for tabs.
 */
import { computed, nextTick, onMounted, useTemplateRef, watch } from 'vue';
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

/** The two pages that read the assignment through the same filters (E28/F02/S02). */
const FILTERED_PAGES: readonly MarketPage[] = ['assignments', 'vendors'];

/**
 * Where a page link goes. Between Assignments and Vendors it keeps the day, section, tier and table
 * size in view, so moving from who-is-at-which-table to who-is-where does not lose the question.
 */
function linkTo(marketId: string, page: MarketPage) {
  const path = marketPath(marketId, page);
  const carries =
    FILTERED_PAGES.includes(here.value as MarketPage) && FILTERED_PAGES.includes(page);
  return carries ? { path, query: placeFilterQuery(route.query) } : path;
}

/**
 * Tab brings a link into the scrolled row of a phone, whole and with room for its halo. The browser
 * leaves a link it can partly see where it is, so the fifth page's would stay half out of view with
 * the keyboard on it (T874); `scroll-margin-inline` on the link is the room.
 */
function bringIntoView(event: FocusEvent) {
  (event.target as HTMLElement).scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

/**
 * The page the person is on, whole, as the row opens or the page changes: a phone's row scrolls
 * sideways, and the fifth page's own link stood half out of view at its right on arriving (T874).
 */
const links = useTemplateRef<HTMLElement>('links');
function showCurrentLink() {
  void nextTick(() =>
    links.value
      ?.querySelector<HTMLElement>('.market-page.active')
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' }),
  );
}
onMounted(showCurrentLink);
watch(here, showCurrentLink);
</script>

<template>
  <ScrollBox v-if="market && pages.length > 1" class="market-pages" axis="x" testid="market-pages">
    <nav ref="links" class="market-pages-links" aria-label="Pages" @focusin="bringIntoView">
      <RouterLink
        v-for="page in pages"
        :key="page"
        :to="linkTo(market.id, page)"
        class="market-page"
        :class="{ active: here === page, current: current === page }"
        :aria-current="here === page ? 'page' : undefined"
        :data-testid="`market-pages-${page}`"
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
/* A quieter second row than the bar's tabs: pages of one tab, not places of their own. */
.market-pages {
  --scroll-box-overflow: visible;
  border-bottom: 1px solid var(--mm-border);
  background-color: white;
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

/* A phone (T142): a thumb's target, by the line's height so the current mark keeps its place on it.
   The row scrolls away with the rail there (the market frame). Each link stays one whole line: the
   fourth page ran past the card at 390 and squeezed Assignments onto two lines (E44/F02/S01). So
   the links touch, and each label stands on the phone's 16px gutter with its pill reaching into
   it, which fits four at 390 and scrolls the fifth into view; a narrower phone scrolls the row sideways inside itself, as the
   bar's tabs do, never the page, its `ScrollBox` shading the end with more beyond it. The row's own
   padding keeps a link's halo inside the scroller.
   Only on a screen that fits a phone (the frame's `market-fits-a-phone`): one that keeps the desktop
   floor is a desk's layout in a phone's window, and its labels stay on the page's desk inset. */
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

    /* Focus brings a link into the scroller flush to its edge, which would cut the halo: a fifth
       page made the row scroll at 390 (T874). */
    scroll-margin-inline: var(--space-2);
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

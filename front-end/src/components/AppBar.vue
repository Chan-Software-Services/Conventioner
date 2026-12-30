<script setup lang="ts">
import {
  computed,
  h,
  inject,
  nextTick,
  onUnmounted,
  ref,
  shallowRef,
  useId,
  watch,
  type Component,
  type Ref,
} from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import RowMenu from '@/components/RowMenu.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import SignOutEverywhereDialog from '@/components/SignOutEverywhereDialog.vue';
import IconBack from '@/components/icons/IconBack.vue';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';
import IconMenu from '@/components/icons/IconMenu.vue';
import {
  currentPlace,
  shownMarketFor,
  standsApart,
  vendorLinkFor,
  type AppPlace,
} from '@/utils/currentPlace';
import { vendorPagePath } from '@/utils/market';
import { signOut } from '@/utils/sessionEnded';
import { siteAdmin } from '@/utils/siteAdmin';
import { useEscapeToClose } from '@/utils/useEscapeToClose';
import { useFocusGoesBack } from '@/utils/useFocusGoesBack';
import { useInertBehind } from '@/utils/useInertBehind';
import { mayEndTheSession } from '@/utils/useUnsavedWork';

const PLACES: readonly { place: AppPlace; to: string; label: string }[] = [
  { place: 'markets', to: '/markets', label: 'Markets' },
  { place: 'organizations', to: '/organizations', label: 'Organizations' },
];
const APPROVALS: { place: AppPlace; to: string; label: string } = {
  place: 'approvals',
  to: '/organizations/approvals',
  label: 'Approvals',
};
const CHANGE_PASSWORD = '/reset-password-request';
const CONNECTED_APPS = '/account/connected-apps';
const ACCOUNT_ITEMS = [
  { id: 'connected-apps', label: 'Connected apps' },
  { id: 'change-password', label: 'Change password' },
  { id: 'sign-out', label: 'Sign out' },
  { id: 'sign-out-everywhere', label: 'Sign out everywhere' },
];

const route = useRoute();
const router = useRouter();
const user = inject<Ref<string | null>>('user', ref(null));

const here = computed(() => currentPlace(route));
const places = computed(() => (siteAdmin.value ? [...PLACES, APPROVALS] : PLACES));
const organizer = computed(() => (standsApart(route) ? null : user.value));

const market = computed(() => shownMarketFor(route));
const marketLogo = computed(() => {
  const shown = market.value;
  if (!shown?.logo) return null;
  const id = encodeURIComponent(shown.marketId);
  const version = encodeURIComponent(shown.logo.version);
  return {
    source: `/markets/${id}/organization-logo?v=${version}`,
    alt: shown.logo.organizationName,
  };
});
const OrganizationLogo = shallowRef<Component>(() => h('span', { class: 'app-bar-logo-place' }));
watch(
  marketLogo,
  async (logo) => {
    if (!logo) return;
    const loaded = await import('@/components/OrganizationLogo.vue').catch((error) => {
      OrganizationLogo.value = () => null;
      throw error;
    });
    OrganizationLogo.value = loaded.default;
  },
  { immediate: true },
);

const vendorLink = computed(() => {
  const link = vendorLinkFor(route);
  if (link === null) return null;
  const label = link.signedIn ? 'Your vendor page' : 'Vendor sign-in';
  return { to: vendorPagePath(link.slug), label };
});

async function leave() {
  closeSheetToItsButton();
  if (await mayEndTheSession()) await signOut(router);
}

function chooseFromAccount(id: string) {
  if (id === 'connected-apps') void router.push(CONNECTED_APPS);
  if (id === 'change-password') void router.push(CHANGE_PASSWORD);
  if (id === 'sign-out') void leave();
  if (id === 'sign-out-everywhere') void askToSignOutEverywhere();
}

const everywhereOpen = ref(false);

async function askToSignOutEverywhere() {
  closeSheetToItsButton();
  if (await mayEndTheSession()) everywhereOpen.value = true;
}

const sheetOpen = ref(false);
function closeSheet() {
  sheetOpen.value = false;
}
function closeSheetToItsButton() {
  if (!sheetOpen.value) return;
  menuButton.value?.focus();
  closeSheet();
}

const sheetId = `app-bar-sheet-${useId()}`;
const menuButton = ref<HTMLButtonElement | null>(null);
const scrim = ref<HTMLElement | null>(null);
const sheet = ref<HTMLElement | null>(null);

function toggleSheet() {
  if (sheetOpen.value) {
    closeSheet();
    return;
  }
  menuButton.value?.focus();
  sheetOpen.value = true;
  void nextTick(() => sheet.value?.querySelector('a')?.focus());
}

useInertBehind(
  sheetOpen,
  () => [scrim.value, sheet.value, menuButton.value],
  () => market.value,
);
useEscapeToClose(sheetOpen, closeSheet);
useFocusGoesBack(() => sheetOpen.value);
watch(() => route.fullPath, closeSheet);
watch(organizer, () => {
  closeSheet();
  everywhereOpen.value = false;
});

let phoneWindow: MediaQueryList | null = null;
function closeOnWidening(event: MediaQueryListEvent) {
  if (!event.matches) closeSheet();
}
function stopWatchingTheWindow() {
  phoneWindow?.removeEventListener('change', closeOnWidening);
  phoneWindow = null;
}
watch(sheetOpen, (open) => {
  stopWatchingTheWindow();
  if (!open) return;
  phoneWindow = window.matchMedia('(width <= 640px)');
  phoneWindow.addEventListener('change', closeOnWidening);
});
onUnmounted(stopWatchingTheWindow);
</script>

<template>
  <div class="app-bar" :class="{ 'app-bar-outside-market': !market }" data-testid="app-bar">
    <div class="app-bar-row">
      <template v-if="organizer">
        <template v-if="market">
          <RouterLink
            to="/markets"
            class="app-bar-back"
            aria-label="Back to Markets"
            data-testid="app-bar-back"
          >
            <IconBack class="app-bar-back-arrow" aria-hidden="true" />
          </RouterLink>
          <span v-if="marketLogo" class="app-bar-market-logo">
            <OrganizationLogo v-bind="marketLogo" />
          </span>
          <h1
            v-if="market.name !== null"
            class="app-bar-market"
            data-testid="market-bar-title"
            :title="market.name"
          >
            {{ market.name }}
          </h1>
          <span
            v-else
            class="app-bar-market-loading"
            data-testid="market-bar-loading"
            aria-hidden="true"
          />
        </template>
        <RouterLink v-else to="/markets" class="app-bar-logo-link" aria-current-value="false">
          <img
            class="app-bar-logo"
            alt="Conventioner, Markets"
            data-testid="app-bar-logo"
            src="@/assets/brand/conventioner-logo.svg"
          />
        </RouterLink>
        <nav class="app-bar-links" aria-label="Main">
          <RouterLink
            v-for="{ place, to, label } in places"
            :key="place"
            :to="to"
            class="app-bar-link"
            :data-words="label"
            :aria-current="here === place ? 'page' : undefined"
          >
            {{ label }}
          </RouterLink>
        </nav>
        <RowMenu
          class="app-bar-account"
          label="Account"
          :items="ACCOUNT_ITEMS"
          testid="app-bar-account"
          @select="chooseFromAccount"
        >
          <template #trigger>
            <span class="app-bar-address" :title="organizer">{{ organizer }}</span>
            <IconExpandDown class="app-bar-chevron" aria-hidden="true" />
          </template>
        </RowMenu>
        <button
          ref="menuButton"
          type="button"
          class="app-bar-menu-button"
          data-testid="app-bar-menu-button"
          :aria-label="sheetOpen ? 'Close menu' : 'Open menu'"
          :aria-expanded="sheetOpen"
          :aria-controls="sheetId"
          @click="toggleSheet"
        >
          <IconCloseRound v-if="sheetOpen" aria-hidden="true" />
          <IconMenu v-else aria-hidden="true" />
        </button>
      </template>
      <template v-else>
        <img
          class="app-bar-logo"
          alt="Conventioner"
          data-testid="app-bar-logo"
          src="@/assets/brand/conventioner-logo.svg"
        />
        <RouterLink
          v-if="vendorLink"
          :to="vendorLink.to"
          class="app-bar-link app-bar-vendor-link"
          :data-words="vendorLink.label"
          data-testid="app-bar-vendor-link"
        >
          {{ vendorLink.label }}
        </RouterLink>
      </template>
    </div>

    <template v-if="sheetOpen">
      <div ref="scrim" class="app-bar-scrim" data-testid="app-bar-scrim" @click="closeSheet"></div>
      <div :id="sheetId" ref="sheet" class="app-bar-sheet" data-testid="app-bar-sheet">
        <ScrollBox testid="app-bar-sheet-scroll">
          <div class="app-bar-sheet-rows">
            <nav aria-label="Main">
              <RouterLink
                v-for="{ place, to, label } in places"
                :key="place"
                :to="to"
                class="app-bar-sheet-row"
                :aria-current="here === place ? 'page' : undefined"
                @click="closeSheet"
              >
                {{ label }}
              </RouterLink>
            </nav>
            <p class="app-bar-sheet-row app-bar-sheet-address" :title="organizer ?? undefined">
              {{ organizer }}
            </p>
            <RouterLink
              :to="CONNECTED_APPS"
              class="app-bar-sheet-row"
              aria-current-value="false"
              data-testid="app-bar-sheet-connected-apps"
              @click="closeSheet"
            >
              Connected apps
            </RouterLink>
            <RouterLink
              :to="CHANGE_PASSWORD"
              class="app-bar-sheet-row"
              aria-current-value="false"
              @click="closeSheet"
            >
              Change password
            </RouterLink>
            <button
              type="button"
              class="app-bar-sheet-row"
              data-testid="app-bar-sheet-sign-out"
              @click="leave"
            >
              Sign out
            </button>
            <button
              type="button"
              class="app-bar-sheet-row"
              data-testid="app-bar-sheet-sign-out-everywhere"
              @click="askToSignOutEverywhere"
            >
              Sign out everywhere
            </button>
          </div>
        </ScrollBox>
      </div>
    </template>

    <Teleport to="body">
      <SignOutEverywhereDialog :open="everywhereOpen" @close="everywhereOpen = false" />
    </Teleport>
  </div>
</template>

<style scoped>
.app-bar {
  box-sizing: border-box;
  height: var(--banner-h);
  border-bottom: 1px solid var(--mm-border);
  background: var(--mm-white);
}

.app-bar-row {
  box-sizing: border-box;
  position: fixed;
  top: 0;
  right: 0;
  left: 0;
  display: flex;
  align-items: center;
  height: var(--banner-h);
  padding: 0 var(--space-4);
}

.app-bar-logo {
  display: block;
  flex: none;
  height: 26px;
  width: auto;
}

.app-bar-logo-link {
  flex: none;
  border-radius: var(--radius-control);
  transition: opacity 0.15s ease-in-out;
}

.app-bar-logo-link:hover {
  opacity: 0.8;
}

.app-bar-back {
  display: none;
}

.app-bar-market-logo {
  display: flex;
  flex: none;
  margin-right: var(--space-2);
}

.app-bar-market-logo:empty {
  display: none;
}

.app-bar-logo-place {
  width: var(--space-8);
  height: var(--space-8);
}

.app-bar-market {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--mm-black);
  font-family: var(--font-display);
  font-size: var(--text-lg);
  font-weight: 400;
}

.app-bar-market-loading {
  width: 12rem;
  min-width: 0;
  height: var(--text-lg);
  border-radius: var(--radius-control);
  background: color-mix(in srgb, var(--mm-text-muted) 20%, transparent);
}

.app-bar-links {
  display: flex;
  align-self: stretch;
  flex: none;
  margin-left: var(--space-6);
}

.app-bar-link {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 0 var(--space-3);
  color: var(--mm-black);
  font-size: var(--text-sm);
  line-height: normal;
}

.app-bar-link::before {
  content: attr(data-words);
  height: 0;
  overflow: hidden;
  visibility: hidden;
  font-weight: 600;
}

.app-bar-outside-market {
  --brand-words: var(--mm-green);
}

.app-bar-link:hover {
  color: var(--brand-words);
}

.app-bar-link:focus-visible {
  box-shadow: var(--focus-halo-inset);
}

.app-bar-link[aria-current='page'] {
  color: var(--brand-words);
  font-weight: 600;
}

.app-bar-link[aria-current='page']::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 2px;
  background: var(--brand-words);
}

.app-bar-vendor-link {
  flex: none;
  align-self: stretch;
  margin-right: calc(-1 * var(--space-3));
  margin-left: auto;
  white-space: nowrap;
}

.app-bar .app-bar-account {
  --address-min: 120px;

  display: flex;
  flex: 1 1 0;
  justify-content: flex-end;
  min-width: calc(var(--address-min) + var(--space-1) + 16px + 2 * var(--space-2));
  max-width: 260px;
  margin-left: auto;
}

.app-bar-address {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-bar-chevron {
  flex: none;
  width: 16px;
  height: 16px;
}

.app-bar-menu-button {
  display: none;
}

.app-bar-scrim {
  position: fixed;
  inset: var(--banner-h) 0 0;
  background: var(--mm-scrim);
}

.app-bar-sheet {
  position: fixed;
  top: var(--banner-h);
  right: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - var(--banner-h));
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
}

.app-bar-sheet-rows {
  padding: var(--space-1) 0 var(--space-2);
}

.app-bar-sheet-row {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  width: 100%;
  min-height: var(--target-min);
  margin: 0;
  padding: 0 var(--space-4);
  border: none;
  background: var(--mm-white);
  color: var(--mm-black);
  cursor: pointer;
  font: inherit;
  font-size: var(--text-md);
  line-height: normal;
  text-align: left;
}

.app-bar-sheet-row:hover {
  background: var(--mm-beige);
}

a.app-bar-sheet-row:focus-visible {
  box-shadow: var(--focus-halo-inset);
}

.app-bar-sheet-row[aria-current='page'] {
  color: var(--brand-words);
  font-weight: 600;
}

.app-bar-sheet-address:hover {
  background: var(--mm-white);
}

.app-bar-sheet-address {
  margin-top: var(--space-1);
  padding: var(--space-1) var(--space-4);
  border-top: 1px solid var(--mm-border);
  overflow-wrap: anywhere;
  color: var(--mm-text-muted);
  cursor: auto;
  font-size: var(--text-sm);
}

@media (width <= 640px) {
  .app-bar-links,
  .app-bar .app-bar-account {
    display: none;
  }

  .app-bar-logo-link {
    display: flex;
    align-items: center;
    height: var(--target-min);
  }

  .app-bar-logo-link:focus-visible {
    box-shadow: var(--focus-halo-inset);
  }

  .app-bar-back {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--target-min);
    height: var(--target-min);
    margin-left: calc(-1 * var(--space-4));
    border-bottom: 1px solid transparent;
    background-clip: padding-box;
    color: var(--mm-black);
  }

  .app-bar-back:hover {
    background-color: var(--mm-beige);
  }

  .app-bar-back:focus-visible {
    box-shadow: var(--focus-halo-inset);
  }

  .app-bar-back-arrow {
    width: 20px;
    height: 20px;
  }

  .app-bar-menu-button {
    box-sizing: border-box;
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--target-min);
    height: var(--target-min);
    margin-right: calc(-1 * var(--space-3));
    margin-left: auto;
    padding: 0;
    border: none;
    border-bottom: 1px solid transparent;
    background: none;
    background-clip: padding-box;
    color: var(--mm-black);
    cursor: pointer;
  }

  .app-bar-menu-button:hover {
    background-color: var(--mm-beige);
  }
}
</style>

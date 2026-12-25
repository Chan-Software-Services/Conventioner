<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useApplicationStore } from '@/stores/application';
import { vendorPageAnswered } from '@/utils/currentPlace';
import { marketPagePath } from '@/utils/market';
import { getFormattedDate } from '@/utils/utils';
import { onlyOrganizersCheckIn, SELF_CHECK_IN_OFF } from '@/utils/vendorPage';
import PageNotFound from '@/components/PageNotFound.vue';
import VendorSignIn from '@/components/vendorPage/VendorSignIn.vue';
import VendorStatus from '@/components/vendorPage/VendorStatus.vue';
import VendorApplication from '@/components/vendorPage/VendorApplication.vue';
import VendorCheckIn from '@/components/vendorPage/VendorCheckIn.vue';

const route = useRoute();
const router = useRouter();
const store = useApplicationStore();

const marketSlug = computed(() => String(route.params.marketSlug ?? ''));

type State = 'loading' | 'not-found' | 'failed' | 'ready';
const state = ref<State>('loading');

let answeredFor = marketSlug.value;
watch(state, (now) => {
  answeredFor = marketSlug.value;
  vendorPageAnswered(answeredFor, now === 'not-found');
});
onUnmounted(() => vendorPageAnswered(answeredFor, false));

const signedIn = computed(() => store.isAuthenticatedFor(marketSlug.value));
const vendorName = computed(() => store.application?.vendorName || '');
const marketPage = computed(() => marketPagePath(marketSlug.value));

async function load() {
  state.value = 'loading';
  scannedWhileOff.value = false;
  const read = await store.loadPage(marketSlug.value);
  if (read.notFound) {
    state.value = 'not-found';
    return;
  }
  if (read.failed) {
    state.value = 'failed';
    return;
  }
  dropDoorCodeWhileOff();
  if (!signedIn.value) await store.resume(marketSlug.value);
  if (signedIn.value) {
    await loadSignedIn();
    return;
  }
  state.value = 'ready';
}

let signedInReadOut: object | null = null;

async function loadSignedIn() {
  const mine = (signedInReadOut = {});
  state.value = 'loading';
  const read = await store.loadVendorRead();
  if (signedInReadOut !== mine) return;
  signedInReadOut = null;
  state.value = read.notFound ? 'not-found' : read.failed ? 'failed' : 'ready';
}

const signedInVendor = computed(() => (signedIn.value ? store.applicantEmail : null));

watch(signedInVendor, (vendor) => {
  if (vendor && (state.value === 'ready' || signedInReadOut)) void loadSignedIn();
});

const signingOut = ref(false);
const signOutFailed = ref(false);

async function signOut() {
  signingOut.value = true;
  signOutFailed.value = false;
  signOutFailed.value = !(await store.signOut(marketSlug.value));
  signingOut.value = false;
}

const scannedWhileOff = ref(false);

function doorIsOrganizersOnly(): boolean {
  return state.value !== 'loading' && !!store.page && onlyOrganizersCheckIn(store.page);
}

function holdDoorCodeFromAddress() {
  const door = route.query.door;
  if (typeof door !== 'string') return;
  if (door.trim()) {
    if (doorIsOrganizersOnly()) scannedWhileOff.value = true;
    else store.holdDoorCode(marketSlug.value, door.trim());
  }
  const rest = Object.fromEntries(Object.entries(route.query).filter(([key]) => key !== 'door'));
  void router.replace({ query: rest, hash: route.hash });
}

watch(() => route.query.door, holdDoorCodeFromAddress);

const doorCodeHeld = computed(() => store.heldDoorCode?.marketSlug === marketSlug.value);

function dropDoorCodeWhileOff() {
  if (!store.page || !onlyOrganizersCheckIn(store.page) || !doorCodeHeld.value) return;
  store.dropDoorCode();
  scannedWhileOff.value = true;
}

onMounted(() => {
  store.error = null;
  holdDoorCodeFromAddress();
  void load();
});
</script>

<template>
  <div v-if="state === 'not-found'" data-testid="vendor-page-not-found">
    <PageNotFound />
  </div>
  <div v-else class="vendor-page" data-testid="vendor-page">
    <div v-if="state === 'loading'" class="vendor-page-loading" data-testid="vendor-page-loading">
      Loading…
    </div>

    <div
      v-else-if="state === 'failed'"
      class="vendor-page-failed"
      data-testid="vendor-page-load-failed"
    >
      <h1>This page could not be loaded</h1>
      <p>Check your connection and try again.</p>
      <button
        type="button"
        class="btn btn--secondary"
        data-testid="vendor-page-retry-button"
        @click="load"
      >
        Try again
      </button>
    </div>

    <template v-else>
      <header class="vendor-page-header">
        <h1 data-testid="vendor-page-market-name">{{ store.page?.marketName }}</h1>
        <ul
          v-if="store.page?.marketDates.length"
          class="vendor-page-dates"
          aria-label="Market dates"
          data-testid="vendor-page-dates"
        >
          <li v-for="date in store.page.marketDates" :key="date">
            {{ getFormattedDate(date) ?? date }}
          </li>
        </ul>
        <RouterLink
          v-if="store.page?.mapOpen"
          :to="marketPage"
          class="link-alone"
          data-testid="vendor-page-map-link"
        >
          See the market map
        </RouterLink>
        <p v-if="signedIn" class="vendor-page-who" data-testid="vendor-page-signed-in-as">
          Signed in as
          <strong>{{ vendorName || store.applicantEmail }}</strong>
          <template v-if="vendorName">{{ ` (${store.applicantEmail})` }}</template>
        </p>
      </header>

      <p
        v-if="scannedWhileOff"
        class="vendor-page-notice"
        role="status"
        data-testid="vendor-self-check-in-off"
      >
        {{ SELF_CHECK_IN_OFF }}
      </p>

      <template v-if="!signedIn">
        <p v-if="doorCodeHeld" class="vendor-page-door" data-testid="vendor-page-door-held">
          Sign in, and you'll be checked in for today.
        </p>
        <VendorSignIn :market-slug="marketSlug" />
      </template>

      <template v-else>
        <VendorStatus />
        <VendorCheckIn :market-slug="marketSlug" />
        <VendorApplication />
        <div class="vendor-page-actions">
          <button
            type="button"
            class="btn btn--secondary"
            :disabled="signingOut"
            data-testid="vendor-page-sign-out-btn"
            @click="signOut"
          >
            {{ signingOut ? 'Signing out…' : 'Sign out' }}
          </button>
          <p
            v-if="signOutFailed"
            class="vendor-page-sign-out-error"
            role="alert"
            data-testid="vendor-page-sign-out-error"
          >
            You could not be signed out. Check your connection and try again.
          </p>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.vendor-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  width: 100%;
  max-width: var(--applicant-max);
  margin: var(--space-8) auto;
  padding: 0 var(--space-4);
}

.vendor-page-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  text-align: center;
}

.vendor-page-header h1,
.vendor-page-failed h1 {
  font-family: var(--font-display);
  font-size: var(--text-xl);
  color: var(--mm-black);
  margin: 0;
  overflow-wrap: anywhere;
}

.vendor-page-dates {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.vendor-page-who {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.vendor-page-loading {
  text-align: center;
  padding: var(--space-12);
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.vendor-page-failed {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
}

.vendor-page-failed p {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.vendor-page-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}

.vendor-page-notice {
  margin: 0;
  background: var(--mm-chip-informational);
  border: 1px solid var(--mm-blue);
  border-radius: var(--radius-control);
  padding: var(--space-4);
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--mm-blue);
}

.vendor-page-door {
  margin: 0;
  text-align: center;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.vendor-page-sign-out-error {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-red);
}
</style>

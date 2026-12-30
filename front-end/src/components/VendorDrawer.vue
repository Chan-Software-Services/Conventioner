<script setup lang="ts">
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { Application, Market } from '@/assets/types/datatypes';
import { marketPath } from '@/utils/market';
import { intakeModeOf } from '@/utils/marketGuide';
import {
  TABLE_SHARE_ANSWER_KEY,
  businessName,
  marketEssentialOptions,
} from '@/utils/essentialFields';
import { dateLabel, type VendorDetails } from '@/utils/vendorDetails';
import { vendorHeadline, vendorName } from '@/utils/vendorIdentity';
import { vendorIn, type VendorTab } from '@/utils/vendorDrawer';
import { hasNotes, useVendorNotes } from '@/utils/vendorNotes';
import { discordAsks, discordVendors } from '@/utils/discordCheck';
import { useEscapeToClose } from '@/utils/useEscapeToClose';
import { useMarketStore } from '@/stores/market';
import { useFocusGoesBack } from '@/utils/useFocusGoesBack';
import { useFocusStaysInside } from '@/utils/useFocusStaysInside';
import { FOCUSABLE } from '@/utils/focusable';
import { useInertBehind } from '@/utils/useInertBehind';
import AnswerUpdateNote from '@/components/AnswerUpdateNote.vue';
import AnswerValue from '@/components/AnswerValue.vue';
import EmailAddress from '@/components/EmailAddress.vue';
import MarketHistory from '@/components/MarketHistory.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import TableShareNotice from '@/components/TableShareNotice.vue';
import UpdateInfoDialog from '@/components/UpdateInfoDialog.vue';
import VendorDateCard from '@/components/VendorDateCard.vue';
import VendorDiscordOffer from '@/components/VendorDiscordOffer.vue';
import VendorNotes from '@/components/VendorNotes.vue';
import VendorPaymentTab from '@/components/VendorPaymentTab.vue';

const TABS: readonly { id: VendorTab; label: string }[] = [
  { id: 'application', label: 'Application' },
  { id: 'assignments', label: 'Assignments' },
  { id: 'payment', label: 'Payment' },
  { id: 'history', label: 'History' },
];

const props = defineProps<{
  market: Market | null | undefined;
  details: VendorDetails;
  email: string | null;
  tab: VendorTab;
}>();

const emit = defineEmits<{
  close: [];
  'update:tab': [tab: VendorTab];
  notesChanged: [];
  infoUpdated: [application: Application];
  paymentChanged: [];
}>();

const router = useRouter();
const marketId = computed(() => props.market?.id ?? '');
const open = computed(() => props.email !== null);
const vendor = computed(() => (props.email ? props.details.rowFor(props.email) : null));
const names = computed(() => props.details.vendorNames.value);
const submission = computed(() => (vendor.value ? props.details.submission(vendor.value) : []));

const readsHistory = computed(() => mayTake(props.market, MarketAction.ReadHistory));
const tabs = computed(() => TABS.filter((t) => t.id !== 'history' || readsHistory.value));
const shownTab = computed<VendorTab>(() =>
  tabs.value.some((t) => t.id === props.tab) ? props.tab : 'application',
);
const rowLabels = computed(() =>
  Object.fromEntries((props.market?.permissionTable ?? []).map((row) => [row.id, row.label])),
);

const {
  load: loadNotes,
  entryFor,
  unread: notesUnread,
  writing,
} = useVendorNotes(marketId, {
  changed: () => emit('notesChanged'),
  nameFor: (email) => vendorName(email, names.value),
  leaves: (to, from) => {
    const on = vendorIn(from.query);
    return !!on && vendorIn(to.query) !== on;
  },
});
const writesNotes = computed(() => mayTake(props.market, MarketAction.WriteVendorNotes));
const showNotes = computed(
  () => !!props.email && (writesNotes.value || hasNotes(entryFor(props.email))),
);

watch(
  open,
  (opened) => {
    if (!opened) return;
    if (!props.details.loaded.value && !props.details.isLoading.value) void props.details.load();
    void loadNotes();
  },
  { immediate: true },
);

function notesChanged() {
  void loadNotes();
  emit('notesChanged');
}

const updatesInfo = computed(() => mayTake(props.market, MarketAction.UpdateVendorInfo));
const updating = ref(false);
const application = computed<Application | null>(
  () =>
    props.details.applications.value.find((app) => app.id === vendor.value?.applicationId) ?? null,
);
const business = computed(() => businessName(application.value?.formData));
watch(
  () => props.email,
  () => (updating.value = false),
);

async function infoSaved(saved: Application): Promise<void> {
  updating.value = false;
  await infoRefreshed(saved);
}

async function infoRefreshed(saved: Application): Promise<void> {
  emit('infoUpdated', saved);
  if (props.market?.discordVendors?.length) void useMarketStore().refresh();
  await props.details.load();
}

const discordVendor = computed(() =>
  application.value ? (discordVendors(props.market).get(application.value.id) ?? null) : null,
);
const answersDiscord = computed(
  () =>
    updatesInfo.value &&
    !(
      (props.market?.priceReads ?? []).includes(props.market?.discord?.usernameQuestion ?? '') &&
      actionRefusal(props.market, MarketAction.UpdateAssignmentOrPriceInfo)
    ),
);

defineExpose({ writing, loadNotes, notesUnread });

function resultLinkFor(date: string): string | null {
  const id = props.market?.id;
  if (!id || !props.email || !mayTake(props.market, MarketAction.Assign)) return null;
  const query = new URLSearchParams({ date, search: props.email });
  return `${marketPath(id, 'assignments')}?${query.toString()}`;
}

function goToResult(date: string): void {
  const href = resultLinkFor(date);
  if (href) void router.push(href);
}

const tabButtons = ref<HTMLButtonElement[]>([]);
function onTabKey(event: KeyboardEvent) {
  const held = tabs.value;
  const at = held.findIndex((t) => t.id === shownTab.value);
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  event.preventDefault();
  const next = held[(at + step + held.length) % held.length];
  emit('update:tab', next.id);
  void nextTick(() => tabButtons.value[held.indexOf(next)]?.focus());
}

useEscapeToClose(open, () => emit('close'));

const overlay = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);
useInertBehind(
  () => open.value,
  () => [overlay.value, panel.value],
);

const closeButton = ref<HTMLButtonElement | null>(null);
useFocusGoesBack(() => open.value);
useFocusStaysInside(
  panel,
  () =>
    [...(panel.value?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
      (control) => !control.matches('.btn--destructive, .detail-close, [data-scroll-stop]'),
    ),
  () => closeButton.value?.focus(),
);
watch(
  () => props.email,
  async (shown) => {
    if (shown === null) return;
    await nextTick();
    closeButton.value?.focus();
  },
  { immediate: true },
);
</script>

<template>
  <div
    ref="overlay"
    class="detail-overlay"
    data-testid="vendors-detail-overlay"
    :class="{ 'detail-overlay--open': open }"
    @click="emit('close')"
  />

  <div
    ref="panel"
    class="detail-panel"
    data-testid="vendors-detail-panel"
    :class="{ 'detail-panel--open': open }"
    role="dialog"
    aria-modal="true"
    aria-labelledby="vendor-drawer-title"
    :aria-hidden="!open"
    @click.stop
  >
    <template v-if="open && email">
      <div class="detail-header" data-testid="vendors-detail-head">
        <div class="detail-title-wrap">
          <h2 id="vendor-drawer-title" class="detail-title" data-testid="vendors-detail-title">
            {{ vendorHeadline(email, names) }}
          </h2>
          <p v-if="business" class="detail-subtitle" data-testid="vendors-detail-business">
            {{ business }}
          </p>
          <p
            v-if="vendorName(email, names)"
            class="detail-subtitle"
            data-testid="vendors-detail-email"
          >
            {{ vendor?.displayEmail ?? email }}
          </p>
          <p v-if="vendor?.verdict" class="detail-subtitle" data-testid="vendors-detail-giver">
            <EmailAddress :words="vendor.verdict" />
          </p>
        </div>
        <button
          type="button"
          ref="closeButton"
          class="detail-close"
          aria-label="Close vendor details"
          @click="emit('close')"
          data-testid="vendors-detail-close"
        >
          &times;
        </button>
      </div>

      <ScrollBox class="detail-content" testid="vendors-detail-content">
        <slot name="actions" />

        <section v-if="showNotes" class="detail-section">
          <VendorNotes
            :marketId="marketId"
            :email="email"
            :entry="entryFor(email)"
            :writing="writing(email)"
            :canWrite="writesNotes"
            :unread="notesUnread"
            open
            testid="vendors-detail-notes"
            @changed="notesChanged"
            @retry="loadNotes"
          />
        </section>

        <div class="detail-tabs" role="tablist" aria-label="Vendor details" @keydown="onTabKey">
          <button
            v-for="t in tabs"
            :id="`vendor-drawer-tab-${t.id}`"
            :key="t.id"
            ref="tabButtons"
            type="button"
            role="tab"
            class="detail-tab"
            :class="{ 'detail-tab--current': t.id === shownTab }"
            :aria-selected="t.id === shownTab"
            :aria-controls="`vendor-drawer-panel-${t.id}`"
            :tabindex="t.id === shownTab ? 0 : -1"
            :data-testid="`vendor-drawer-tab-${t.id}`"
            @click="emit('update:tab', t.id)"
          >
            {{ t.label }}
          </button>
        </div>

        <section
          :id="`vendor-drawer-panel-${shownTab}`"
          role="tabpanel"
          :aria-labelledby="`vendor-drawer-tab-${shownTab}`"
          class="detail-panel-body"
          :data-testid="`vendor-drawer-panel-${shownTab}`"
        >
          <p
            v-if="details.loadError.value && !details.isLoading.value"
            class="detail-error"
            role="alert"
            data-testid="vendors-detail-load-error"
          >
            {{ details.loadError.value }}
          </p>

          <p v-if="details.isLoading.value && !vendor" class="detail-empty">Loading…</p>

          <template v-else-if="shownTab === 'application'">
            <div v-if="vendor?.tableShareNotice" class="detail-section">
              <TableShareNotice
                :notice="vendor.tableShareNotice"
                :words="String(vendor.answers[TABLE_SHARE_ANSWER_KEY] ?? '')"
                testid="vendors-detail-table-share-notice"
              />
            </div>
            <div v-if="discordAsks(discordVendor)" class="detail-section">
              <h3 class="detail-section-title">Discord</h3>
              <VendorDiscordOffer
                :market="market"
                :application="application"
                :vendor="discordVendor"
                :canAnswer="answersDiscord"
                @confirmed="infoSaved"
                @refreshed="infoRefreshed"
              />
            </div>
            <div class="detail-section">
              <div class="detail-section-head">
                <h3 class="detail-section-title">Submission</h3>
                <button
                  v-if="updatesInfo && application"
                  type="button"
                  class="btn btn--secondary btn--compact"
                  data-testid="vendors-detail-update-info"
                  @click="updating = true"
                >
                  Update info
                </button>
              </div>
              <dl v-if="submission.length" class="detail-grid">
                <template v-for="field in submission" :key="field.key">
                  <dt>{{ field.label }}</dt>
                  <dd :data-testid="`vendors-detail-answer-${field.key}`">
                    <AnswerValue :value="field.value" />
                    <AnswerUpdateNote
                      :update="field.update"
                      :testid="`vendors-detail-answer-${field.key}`"
                    />
                  </dd>
                </template>
              </dl>
              <p v-else-if="vendor" class="detail-empty">
                This market asks no questions of its own.
              </p>
            </div>
          </template>

          <div v-else-if="shownTab === 'assignments'" class="detail-section">
            <div v-if="details.marketDates.value.length === 0" class="detail-empty">
              No market dates configured.
            </div>
            <ul v-else-if="vendor && details.placementsRead.value" class="assignment-list">
              <VendorDateCard
                v-for="date in details.marketDates.value"
                :key="date.date"
                :data-date="date.date"
                :label="dateLabel(date.date)"
                :placement="details.placementOn(vendor, date.date)"
                :price="details.priceOn(vendor, date.date)"
                :reason="details.reasonFor(email, date.date)"
                :overrides="details.overridesFor(email, date.date)"
                :placeHref="resultLinkFor(date.date)"
                :orphaned="details.isOrphaned(email, date.date)"
                @place="goToResult(date.date)"
              />
            </ul>
          </div>

          <div v-else-if="tab === 'payment'" class="detail-section">
            <VendorPaymentTab
              v-if="market?.id"
              :marketId="market.id"
              :email="email"
              :canRecord="mayTake(market, MarketAction.RecordPayment)"
              :canChangeOwed="mayTake(market, MarketAction.ChangeOwed)"
              :canAdjustPaid="mayTake(market, MarketAction.AdjustPaid)"
              @changed="emit('paymentChanged')"
            />
          </div>

          <div v-else class="detail-section">
            <MarketHistory
              v-if="market?.id"
              :marketId="market.id"
              :vendor="email"
              box="parent"
              :rowLabels="rowLabels"
              :path="intakeModeOf(market)"
              :fields="market.applicationForm?.fields ?? []"
            />
          </div>
        </section>
      </ScrollBox>
    </template>
  </div>

  <UpdateInfoDialog
    :open="updating"
    :marketId="marketId"
    :application="application"
    :form="market?.applicationForm"
    :options="marketEssentialOptions(market)"
    :assignmentRefusal="actionRefusal(market, MarketAction.UpdateAssignmentOrPriceInfo)"
    :priceReads="market?.priceReads ?? []"
    @close="updating = false"
    @saved="infoSaved"
    @refreshed="infoRefreshed"
  />
</template>

<style scoped>
.detail-overlay {
  position: fixed;
  inset: 0;
  background: var(--mm-scrim-soft);
  opacity: 0;
  visibility: hidden;
  z-index: 50;
  transition:
    opacity 0.2s ease-in-out,
    visibility 0.2s ease-in-out;
}

.detail-overlay--open {
  opacity: 1;
  visibility: visible;
}

.detail-panel {
  position: fixed;
  top: 0;
  right: 0;
  height: 100vh;
  height: 100dvh;
  width: min(480px, 92vw);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
  transform: translateX(100%);
  visibility: hidden;
  transition:
    transform 0.25s ease-in-out,
    visibility 0s linear 0.25s;
  z-index: 60;
  display: flex;
  flex-direction: column;
}

.detail-panel--open {
  transform: translateX(0);
  visibility: visible;
  transition-delay: 0s;
}

@media (prefers-reduced-motion: reduce) {
  .detail-overlay,
  .detail-panel {
    transition: none;
  }
}

.detail-content {
  flex: 1;
}

.detail-header {
  flex: none;
  background: var(--mm-black);
  color: var(--mm-white);
  padding: var(--space-4) var(--space-6);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}

.detail-title-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.detail-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  line-height: var(--leading);
  color: var(--mm-white);
  overflow-wrap: anywhere;
}

.detail-subtitle {
  margin: var(--space-hairline) 0 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-dark);
  overflow-wrap: anywhere;
}

.detail-close {
  flex-shrink: 0;
  position: relative;
  top: calc(var(--text-lg) * var(--leading) / 2);
  transform: translateY(-50%);
  margin-right: calc(-1 * var(--space-1));
  min-width: var(--target-min);
  min-height: var(--target-min);
  background: transparent;
  border: none;
  color: var(--mm-white);
  font-size: var(--text-2xl);
  line-height: 1;
  cursor: pointer;
  padding: 0 var(--space-1);
  border-radius: var(--radius-control);
  transition: background-color 0.15s ease-in-out;
}

.detail-close:hover {
  background: color-mix(in srgb, var(--mm-white) 12%, transparent);
}

.detail-section {
  padding: var(--space-4) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.detail-panel-body .detail-section:last-child {
  border-bottom: none;
}

.detail-tabs {
  display: flex;
  gap: var(--space-1);
  padding: 0 var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.detail-tab {
  padding: var(--space-3) var(--space-2);
  border: none;
  border-bottom: 2px solid transparent;
  /* stylelint-disable-next-line declaration-property-value-allowed-list -- a border's width, not spacing: the underline lies over the strip's rule */
  margin-bottom: -1px;
  background: none;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  cursor: pointer;
}

.detail-tab:hover {
  color: var(--mm-black);
}

.detail-tab:focus-visible {
  border-radius: var(--radius-control);
}

.detail-tab--current {
  border-bottom-color: var(--brand-sign);
  color: var(--mm-black);
  font-weight: 600;
}

.detail-section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-3);
  border-bottom: 2px solid var(--mm-border);
}

.detail-section-head .detail-section-title {
  flex: 1;
  border-bottom: none;
}

.detail-section-head .btn {
  margin-bottom: var(--space-2);
}

.detail-section-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-md);
  color: var(--mm-black);
  padding-bottom: var(--space-2);
  border-bottom: 2px solid var(--mm-border);
}

.detail-grid {
  margin: 0;
  display: grid;
  grid-template-columns: minmax(120px, 0.6fr) 1fr;
  gap: var(--space-2) var(--space-4);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.detail-grid dt {
  font-family: var(--font-display);
  font-size: var(--text-xs);
  color: var(--mm-black);
  opacity: 0.75;
  align-self: start;
  padding-top: var(--space-hairline);
}

.detail-grid dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.detail-empty {
  margin: 0;
  padding: var(--space-4) var(--space-6);
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.detail-error {
  margin: 0;
  padding: var(--space-4) var(--space-6) 0;
  color: var(--mm-red);
  font-size: var(--text-sm);
}

.detail-section .detail-empty {
  padding: 0;
}

.assignment-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
</style>

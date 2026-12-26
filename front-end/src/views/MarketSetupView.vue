<script setup lang="ts">
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import { computed, reactive, nextTick, ref, watch } from 'vue';
import { layoutPath, marketPath } from '@/utils/market';
import { useRoute, useRouter } from 'vue-router';

import DraftedFrom from '@/components/market/DraftedFrom.vue';
import MarketPlanTab from '@/components/market/MarketPlanTab.vue';
import PlanSaveStatus from '@/components/market/PlanSaveStatus.vue';
import {
  type SetupObject,
  type FormField,
  type IncompleteApplication,
  type Market,
} from '@/assets/types/datatypes';
import { api, getApiErrorMessage } from '@/utils/api';
import {
  SETUP_VIEW_PAGES,
  hasAssignment,
  type MarketPage,
  type SetupViewPage,
} from '@/utils/marketPage';
import { IntakeMode, MarketPhase } from '@/assets/types/datatypes';
import MarketApplicationsTab from '@/components/market/MarketApplicationsTab.vue';
import MarketFormTab from '@/components/market/MarketFormTab.vue';
import MarketAssignmentTab from '@/components/market/MarketAssignmentTab.vue';
import MarketFrame from '@/components/MarketFrame.vue';
import { useOpenMarket } from '@/utils/openMarket';
import { fitsAPhone } from '@/utils/fitsAPhone';
import { takeDraftedFrom } from '@/utils/draftedFrom';
import { useAutosave } from '@/utils/useAutosave';
import { useUnsavedWork } from '@/utils/useUnsavedWork';

const router = useRouter();

const route = useRoute();

const activeTab = computed((): SetupViewPage => {
  const page = String(route.params.page ?? '');
  return (SETUP_VIEW_PAGES as readonly string[]).includes(page) ? (page as SetupViewPage) : 'setup';
});

const onAPhoneLayout = computed(() => fitsAPhone(route));

const draftedFrom = ref<string | null>(null);
watch(
  () => route.fullPath,
  (path) => {
    draftedFrom.value = takeDraftedFrom(router, path);
  },
  { immediate: true },
);

function showTab(page: MarketPage) {
  router.push(marketPath(marketId.value, page));
}

const marketId = computed(() => String(route.params.marketId ?? ''));
const { market, refresh: refreshMarket } = useOpenMarket(marketId);

const formFields = computed<FormField[]>(() => market.value?.applicationForm?.fields ?? []);
const setupObject = reactive<SetupObject>({
  priority: [],
  marketDates: [],
  tiers: [],
  locations: [],
  sections: [],
  assignmentOptions: {
    maxAssignmentsPerVendor: null,
    maxHalfTableProportionPerSection: null,
  },
});

function parseFiniteInt(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? parseInt(v, 10) : Number(v);
  return Number.isFinite(n) ? Math.floor(n) : null;
}

function parseFiniteNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? parseFloat(v) : Number(v);
  return Number.isFinite(n) ? n : null;
}

const assignmentOptionsComplete = computed(() => {
  const ao = setupObject.assignmentOptions;
  const numMarketDates = setupObject.marketDates.length;

  const maxPer = parseFiniteInt(ao.maxAssignmentsPerVendor);
  if (maxPer !== null && (maxPer < 1 || (numMarketDates > 0 && maxPer > numMarketDates))) {
    return false;
  }

  const halfProp = parseFiniteNumber(ao.maxHalfTableProportionPerSection);
  if (halfProp !== null && (halfProp < 0 || halfProp > 100)) return false;

  return true;
});

const planIntakeMode = ref<IntakeMode | undefined>(undefined);

let planMarket: Market | null = null;

let serverPlan = '';

let planRevision = 0;

function planBody() {
  return { setupObject: { ...setupObject }, intakeMode: planIntakeMode.value, planRevision };
}

function workingPlan(): string {
  return JSON.stringify({ setupObject, intakeMode: planIntakeMode.value });
}

const {
  status: planSaveStatus,
  message: planSaveMessage,
  unsaved: planUnsaved,
  edited: planEdited,
  hold: holdPlan,
  flush: flushPlan,
  retry: retryPlan,
  forgetUnsendable: forgetUnsendablePlan,
} = useAutosave({
  send: async () => {
    const response = await api.put(
      `/markets/${encodeURIComponent(planMarket!.id)}/plan`,
      planBody(),
    );
    planRevision = response.data?.planRevision ?? planRevision;
  },
  sendOnUnload: () => {
    try {
      void fetch(
        `${import.meta.env.VITE_FLASK_HOST}/markets/${encodeURIComponent(planMarket!.id)}/plan`,
        {
          method: 'PUT',
          keepalive: true,
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(planBody()),
        },
      ).catch(() => {});
      return true;
    } catch {
      return false;
    }
  },
  afterSave: () => refreshMarket(),
  afterRefusal: async () => {
    await refreshMarket();
    if (market.value && market.value.id === planMarket?.id) adoptPlan(market.value);
  },
  may: () => Boolean(planMarket?.id) && mayTake(planMarket, MarketAction.ChangeSetup),
  failure: 'The plan was not saved.',
});

useUnsavedWork({ unsaved: () => planUnsaved.value, inApp: false });

const planSaveDidNotLand = computed(
  () => planSaveStatus.value === 'failed' || planSaveStatus.value === 'refused',
);

function adoptPlan(fresh: Market) {
  if (fresh.setupObject) {
    for (const key of Object.keys(setupObject)) {
      if (!(key in fresh.setupObject)) delete (setupObject as Record<string, unknown>)[key];
    }
    Object.assign(setupObject, fresh.setupObject);
  }
  planIntakeMode.value = fresh.intakeMode;
  planRevision = fresh.planRevision ?? 0;
  serverPlan = workingPlan();
}

watch(
  market,
  (fresh) => {
    if (!fresh) return;
    const arrived = fresh.id !== planMarket?.id;
    planMarket = fresh;
    if (!arrived && planUnsaved.value) {
      if (mayTake(fresh, MarketAction.ChangeSetup)) return;
      forgetUnsendablePlan();
    }
    adoptPlan(fresh);
  },
  { immediate: true },
);

const assignRefusalReason = computed(
  () =>
    actionRefusal(market.value, MarketAction.Assign) || (market.value?.assignRefusalReason ?? null),
);

const rulesWritable = computed(
  () =>
    mayTake(market.value, MarketAction.ChangeSetup) && mayTake(market.value, MarketAction.Assign),
);

const intakeEditable = computed(() => market.value?.phase === MarketPhase.Draft);

function handleUpdateIntakeMode(mode: IntakeMode) {
  if (!market.value) return;
  planIntakeMode.value = mode;
  planEdited();
  void flushPlan();
}

const formUnsaved = ref(false);

function refuseMove(): string | null {
  return formUnsaved.value
    ? 'The market did not move: the form has changes that are not saved. Save form first.'
    : null;
}

async function beforeTransition(): Promise<string | null> {
  const why = await flushPlan();
  return why === null ? null : `The market did not move, because the plan did not save. ${why}`;
}

async function startFromCsv(): Promise<void> {
  if ((await flushPlan()) !== null) return;
  void router.push(marketPath(marketId.value, 'start-from-csv'));
}

const handleUpdateSetupObject = (newSetupObject: SetupObject) => {
  nextTick(() => {
    if (market.value) {
      Object.assign(setupObject, newSetupObject);
      if (!planUnsaved.value && workingPlan() === serverPlan) return;
      planEdited();
    }
  });
};

const assignError = ref('');
const assignIncomplete = ref<IncompleteApplication[]>([]);

const handPlacements = computed((): number | null => {
  if (!hasAssignment(market.value)) return null;
  return (market.value?.assignmentObject?.vendorAssignments ?? []).filter((row) => row.handPlaced)
    .length;
});

const allocated = computed(() => {
  const allocation = market.value?.allocation;
  return Boolean(allocation) && allocation !== 'none' && allocation !== 'pinned';
});

const handleAssign = async () => {
  if (!assignmentOptionsComplete.value || assignRefusalReason.value) {
    return;
  }
  assignError.value = '';
  assignIncomplete.value = [];
  try {
    if (mayTake(market.value, MarketAction.ChangeSetup)) {
      const why = await flushPlan();
      if (why !== null) {
        assignError.value = `The tables were not allocated, because the plan did not save. ${why}`;
        return;
      }
    }

    await api.post('/markets/' + market.value!.id + '/assignment');

    await refreshMarket();
    showTab('assignments');
  } catch (err: unknown) {
    const data = (
      err as {
        response?: { data?: { error?: string; incomplete?: IncompleteApplication[] } };
      }
    )?.response?.data;
    assignError.value = getApiErrorMessage(err, 'The tables were not allocated.');
    assignIncomplete.value = data?.incomplete ?? [];
  }
};

async function openLayout(locationId: string): Promise<void> {
  if ((await flushPlan()) !== null) return;
  void router.push(layoutPath(marketId.value, locationId));
}
</script>

<template>
  <div
    class="market-setup-view"
    :class="{ 'market-setup-view--fits-a-phone': onAPhoneLayout }"
    data-testid="market-setup-view"
  >
    <MarketFrame :market="market" :beforeTransition="beforeTransition" :refuseMove="refuseMove">
      <template v-if="market">
        <DraftedFrom
          v-if="activeTab === 'form' && draftedFrom"
          class="market-setup-drafted-from"
          :market="market"
          :fileName="draftedFrom"
        />

        <MarketFormTab
          v-if="activeTab === 'form'"
          :market="market"
          :setupObject="setupObject"
          @unsaved="(now: boolean) => (formUnsaved = now)"
        />

        <MarketPlanTab
          v-if="activeTab === 'setup'"
          :setupObject="setupObject"
          :intakeMode="planIntakeMode"
          :intakeEditable="intakeEditable"
          :csvStartRefusal="
            actionRefusal(market, MarketAction.ImportApplications) ||
            market?.csvStartRefusal ||
            null
          "
          :marketId="market.id"
          :readOnly="!mayTake(market, MarketAction.ChangeSetup)"
          :setupLockReason="market.setupLockReason ?? null"
          :formQuestions="market.applicationForm?.fields?.length ?? 0"
          :formLockReason="market.applicationFormLockReason ?? null"
          :choiceQuestions="market.rejectionQuestions ?? []"
          @update:setupObject="handleUpdateSetupObject"
          @update:intakeMode="handleUpdateIntakeMode"
          @held="holdPlan"
          @openLayout="openLayout"
          @startFromCsv="startFromCsv"
          @openForm="showTab('form')"
        />

        <MarketApplicationsTab
          v-if="activeTab === 'applications'"
          :market="market"
          :visible="activeTab === 'applications'"
        />

        <MarketAssignmentTab
          v-if="activeTab === 'settings'"
          :setupObject="setupObject"
          :formFields="formFields"
          :assignmentOptionsComplete="assignmentOptionsComplete"
          :assignRefusalReason="assignRefusalReason"
          :assignError="assignError"
          :assignIncomplete="assignIncomplete"
          :marketId="market.id"
          :readOnly="!rulesWritable"
          :mayAllocate="mayTake(market, MarketAction.Assign)"
          :rulesLockReason="market.assignmentRulesLockReason ?? null"
          :handPlacements="handPlacements"
          :allocated="allocated"
          @update:setupObject="handleUpdateSetupObject"
          @assign="handleAssign"
        >
          <template v-if="planSaveDidNotLand" #planStatus>
            <PlanSaveStatus
              :status="planSaveStatus"
              :message="planSaveMessage"
              @retry="retryPlan"
            />
          </template>
        </MarketAssignmentTab>

        <div v-if="activeTab === 'setup'" class="plan-actions">
          <PlanSaveStatus :status="planSaveStatus" :message="planSaveMessage" @retry="retryPlan" />
        </div>
      </template>
    </MarketFrame>
  </div>
</template>

<style scoped>
.plan-actions {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--space-2);
  padding: 0 var(--space-6) var(--space-6);
}

.market-setup-drafted-from {
  margin: var(--space-6) var(--space-6) 0;
}

.settings-body-stacked {
  flex-direction: column;
  gap: 0;
}

.market-setup-view {
  width: 100%;
  min-width: 1000px;
  flex: 1;
  min-height: 0;

  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  align-items: center;
}

.market-setup-view--fits-a-phone {
  min-width: 0;
}

.settings-body {
  align-self: stretch;
  display: flex;
  gap: var(--space-8);
  padding: var(--space-6);
}
</style>

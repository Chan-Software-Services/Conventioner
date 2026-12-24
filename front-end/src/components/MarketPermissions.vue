<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import {
  type Market,
  MarketPhase,
  MarketRole,
  type PermissionTableRow,
} from '@/assets/types/datatypes';
import { api, getApiErrorMessage, isMarketChanged } from '@/utils/api';
import { useMarketStore } from '@/stores/market';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import type { LateAnswer } from '@/utils/useSubmit';
import AppDialog from '@/components/AppDialog.vue';
import PermissionChanges from '@/components/PermissionChanges.vue';
import PermissionRows from '@/components/PermissionRows.vue';
import { MarketAction, actionRefusal, mayTake } from '@/utils/marketActions';
import {
  changeConsequence,
  changeQuestion,
  heldRows,
  selfPromotionWarning,
  sourceLine,
  whoMayLabel,
  type PermissionHistoryEntry,
} from '@/utils/permissionTable';

const props = defineProps<{ market: Market }>();

const emit = defineEmits<{
  changed: [table: PermissionTableRow[]];
  marketChanged: [];
}>();

const open = ref(false);
const dialog = ref<InstanceType<typeof AppDialog> | null>(null);
const history = ref<PermissionHistoryEntry[]>([]);
const historyError = ref('');
const pendingChange = ref<{
  row: PermissionTableRow;
  role: MarketRole;
  select: HTMLSelectElement;
} | null>(null);
const resetConfirming = ref(false);
const copyConfirming = ref(false);
const change = useDialogSubmit({
  opening: () => pendingChange.value,
  failure: 'Who may do this was not changed.',
});
const reset = useDialogSubmit({
  opening: () => resetConfirming.value,
  failure: 'The table was not reset.',
});
const copy = useDialogSubmit({
  opening: () => copyConfirming.value,
  failure: "The organization's defaults were not copied.",
});
const tableError = ref('');

const table = computed(() => props.market.permissionTable ?? []);
const held = computed(() => heldRows(table.value));

const readsHistory = computed(() => mayTake(props.market, MarketAction.ReadHistory));

const mayChange = computed(() => mayTake(props.market, MarketAction.ChangeTheTable));

const readOnlyLine = computed(() => {
  if (mayChange.value) return null;
  if (props.market.phase === MarketPhase.Archived) {
    return actionRefusal(props.market, MarketAction.ChangeTheTable);
  }
  return "Only the market's owner changes these.";
});

const summary = computed(() => {
  const count = held.value.length;
  if (!count) return 'Every row is at its built-in default.';
  return `${count} ${count === 1 ? 'row differs' : 'rows differ'} from the built-in defaults.`;
});

const resetChanges = computed(() =>
  held.value.map((row) => `${row.label}: ${whoMayLabel(row.role)} to ${whoMayLabel(row.default)}`),
);

const mayCopy = computed(() => mayChange.value && !!props.market.organizationId);

const marketPath = () => `/markets/${encodeURIComponent(props.market.id)}`;

watch(table, (rows) => {
  const pending = pendingChange.value;
  if (pending) {
    const now = rows.find((row) => row.id === pending.row.id);
    if (!now || now.role === pending.role) void closeWithNothingToChange(change.sentence.value);
    else if (now.role !== pending.row.role) {
      pending.row = now;
    }
  }
  if (resetConfirming.value && !resetChanges.value.length) {
    void closeWithNothingToChange(reset.sentence.value);
  }
});

async function closeWithNothingToChange(refusal: string) {
  tableError.value = refusal;
  pendingChange.value = null;
  resetConfirming.value = false;
  await nextTick();
  await nextTick();
  if (open.value && document.activeElement === document.body) await dialog.value?.focusInside();
}

function askReset() {
  tableError.value = '';
  resetConfirming.value = true;
}

function askCopy() {
  tableError.value = '';
  copyConfirming.value = true;
}

async function openDialog() {
  history.value = [];
  tableError.value = '';
  open.value = true;
  await fetchHistory();
}

async function fetchHistory() {
  historyError.value = '';
  if (!readsHistory.value) return;
  try {
    const response = await api.get(`${marketPath()}/permission-history`);
    history.value = response.data.entries ?? [];
  } catch (err) {
    historyError.value = getApiErrorMessage(err, 'The changes could not be loaded.');
  }
}

function askChange(row: PermissionTableRow, role: MarketRole, select: HTMLSelectElement) {
  tableError.value = '';
  pendingChange.value = { row, role, select };
}

function cancelChange() {
  if (pendingChange.value) pendingChange.value.select.value = pendingChange.value.row.role;
  pendingChange.value = null;
}

type TableAnswer = { data: { permissionTable?: PermissionTableRow[] } };

function refusedOnAChangedMarket(err: unknown): void {
  if (isMarketChanged(err)) emit('marketChanged');
}

function lateAnswer(answer: LateAnswer<TableAnswer>): void {
  if (answer.ok) void afterWrite(answer.answer.data.permissionTable);
  else refusedOnAChangedMarket(answer.error);
}

async function confirmChange() {
  const pending = pendingChange.value;
  if (!pending) return;
  await change.submit(
    (): Promise<TableAnswer> =>
      api.put(`${marketPath()}/permissions/${encodeURIComponent(pending.row.id)}`, {
        role: pending.role,
      }),
    {
      done: async (response) => {
        pendingChange.value = null;
        await afterWrite(response.data.permissionTable);
      },
      refused: refusedOnAChangedMarket,
      late: lateAnswer,
    },
  );
}

function cancelReset() {
  resetConfirming.value = false;
}

async function confirmReset() {
  await reset.submit((): Promise<TableAnswer> => api.delete(`${marketPath()}/permissions`), {
    done: async (response) => {
      resetConfirming.value = false;
      await afterWrite(response.data.permissionTable);
      if (document.activeElement === document.body) await dialog.value?.focusInside();
    },
    refused: refusedOnAChangedMarket,
    late: lateAnswer,
  });
}

function cancelCopy() {
  copyConfirming.value = false;
}

async function confirmCopy() {
  await copy.submit(
    (): Promise<TableAnswer> => api.post(`${marketPath()}/permissions/organization-default`),
    {
      done: async (response) => {
        copyConfirming.value = false;
        await afterWrite(response.data.permissionTable);
      },
      refused: refusedOnAChangedMarket,
      late: lateAnswer,
    },
  );
}

async function afterWrite(answered: PermissionTableRow[] | undefined) {
  if (answered) emit('changed', answered);
  await fetchHistory();
  const store = useMarketStore();
  if (store.marketId === props.market.id) void store.refresh();
}
</script>

<template>
  <section
    class="section"
    aria-labelledby="manage-market-permissions-heading"
    data-testid="manage-market-permissions"
  >
    <div class="section-head">
      <h3 id="manage-market-permissions-heading">Permissions</h3>
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        data-testid="manage-market-permissions-open"
        @click="openDialog"
      >
        Show<span class="visually-hidden"> permissions</span>
      </button>
    </div>
    <p class="hint" data-testid="manage-market-permissions-summary">
      Who may do what on this market. {{ summary }}
    </p>
  </section>

  <Teleport to="body">
    <AppDialog
      ref="dialog"
      :open="open"
      title="Permissions"
      testid="manage-market-permissions"
      size="wide"
      scroll="body"
      :error="tableError"
      @close="open = false"
    >
      <div>
        <p v-if="readOnlyLine" class="hint" data-testid="manage-market-permissions-read-only">
          {{ readOnlyLine }}
        </p>
        <PermissionRows
          :table="table"
          :editable="mayChange"
          :source-of="(row) => sourceLine(row, history)"
          testid="manage-market-permission"
          @ask="askChange"
        />
        <PermissionChanges
          v-if="readsHistory"
          :entries="history"
          :table="table"
          :error="historyError"
          testid="manage-market-permission"
        />
      </div>
      <template v-if="mayChange" #actions>
        <button
          type="button"
          class="btn btn--secondary"
          :disabled="!resetChanges.length"
          data-testid="manage-market-permissions-reset"
          @click="askReset"
        >
          Reset to built-in defaults
        </button>
        <button
          v-if="mayCopy"
          type="button"
          class="btn btn--secondary"
          data-testid="manage-market-permissions-copy"
          @click="askCopy"
        >
          Copy the organization's defaults again
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="!!pendingChange"
      :title="pendingChange ? changeQuestion(pendingChange.row, pendingChange.role) : ''"
      testid="manage-market-permission-confirm"
      confirm-label="Change"
      :submission="change"
      @close="cancelChange"
      @submit="confirmChange"
    >
      <template v-if="pendingChange">
        <p class="confirm-text" data-testid="manage-market-permission-confirm-change">
          {{ pendingChange.row.label }}: {{ whoMayLabel(pendingChange.row.role) }} to
          {{ whoMayLabel(pendingChange.role) }}.
          {{ changeConsequence(pendingChange.row.role, pendingChange.role) }}
        </p>
        <p
          v-if="selfPromotionWarning(pendingChange.row.id, pendingChange.role)"
          class="confirm-text"
          data-testid="manage-market-permission-confirm-warning"
        >
          {{ selfPromotionWarning(pendingChange.row.id, pendingChange.role) }}
        </p>
      </template>
    </AppDialog>

    <AppDialog
      :open="resetConfirming"
      title="Reset every row to its built-in default?"
      testid="manage-market-permissions-reset-confirm"
      scroll="body"
      destructive
      confirm-label="Reset"
      :submission="reset"
      @close="cancelReset"
      @submit="confirmReset"
    >
      <ul class="rows reset-changes" data-testid="manage-market-permissions-reset-changes">
        <li v-for="line in resetChanges" :key="line" class="confirm-text">{{ line }}</li>
      </ul>
    </AppDialog>

    <AppDialog
      :open="copyConfirming"
      title="Copy the organization's defaults again?"
      testid="manage-market-permissions-copy-confirm"
      destructive
      confirm-label="Copy"
      :submission="copy"
      @close="cancelCopy"
      @submit="confirmCopy"
    >
      <p class="confirm-text">
        Every row takes the organization's default for new markets as it is now, and a row it does
        not set returns to its built-in default. Rows changed on this market are replaced.
      </p>
    </AppDialog>
  </Teleport>
</template>

<style scoped>
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-1);
}

.section-head h3 {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--mm-black);
}

.hint {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.confirm-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.reset-changes {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
</style>

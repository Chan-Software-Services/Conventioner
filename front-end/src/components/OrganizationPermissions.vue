<script setup lang="ts">
import { computed, ref } from 'vue';
import { MarketRole, type Organization, type PermissionTableRow } from '@/assets/types/datatypes';
import { api, getApiErrorMessage } from '@/utils/api';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import type { LateAnswer } from '@/utils/useSubmit';
import AppDialog from '@/components/AppDialog.vue';
import PermissionChanges from '@/components/PermissionChanges.vue';
import PermissionRows from '@/components/PermissionRows.vue';
import {
  DEFAULT_REACHES,
  changeConsequence,
  defaultChangeQuestion,
  defaultSourceLine,
  heldRows,
  selfPromotionWarning,
  whoMayLabel,
  type PermissionHistoryEntry,
} from '@/utils/permissionTable';

const props = defineProps<{ org: Organization }>();

const emit = defineEmits<{
  changed: [table: PermissionTableRow[]];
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
const change = useDialogSubmit({
  opening: () => pendingChange.value,
  failure: 'Who may do this was not changed.',
});
const reset = useDialogSubmit({
  opening: () => resetConfirming.value,
  failure: 'The defaults were not reset.',
});

const table = computed(() => props.org.defaultPermissionTable ?? []);
const held = computed(() => heldRows(table.value));

const mayChange = computed(() => props.org.userRole === 'owner' || props.org.userRole === 'admin');

const summary = computed(() => {
  const count = held.value.length;
  if (!count) return 'Every row is at its built-in default.';
  return `${count} ${count === 1 ? 'row differs' : 'rows differ'} from the built-in defaults.`;
});

const resetChanges = computed(() =>
  held.value.map((row) => `${row.label}: ${whoMayLabel(row.role)} to ${whoMayLabel(row.default)}`),
);

const orgPath = () => `/organizations/${encodeURIComponent(props.org.id)}`;

async function openDialog() {
  history.value = [];
  open.value = true;
  await fetchHistory();
}

async function fetchHistory() {
  historyError.value = '';
  try {
    const response = await api.get(`${orgPath()}/default-permission-history`);
    history.value = response.data.entries ?? [];
  } catch (err) {
    historyError.value = getApiErrorMessage(err, 'The changes could not be loaded.');
  }
}

function askChange(row: PermissionTableRow, role: MarketRole, select: HTMLSelectElement) {
  pendingChange.value = { row, role, select };
}

function cancelChange() {
  if (pendingChange.value) pendingChange.value.select.value = pendingChange.value.row.role;
  pendingChange.value = null;
}

type TableAnswer = { data: { permissionTable?: PermissionTableRow[] } };

function lateAnswer(answer: LateAnswer<TableAnswer>): void {
  if (answer.ok) void afterWrite(answer.answer.data.permissionTable);
}

async function confirmChange() {
  const pending = pendingChange.value;
  if (!pending) return;
  await change.submit(
    (): Promise<TableAnswer> =>
      api.put(`${orgPath()}/default-permissions/${encodeURIComponent(pending.row.id)}`, {
        role: pending.role,
      }),
    {
      done: async (response) => {
        pendingChange.value = null;
        await afterWrite(response.data.permissionTable);
      },
      late: lateAnswer,
    },
  );
}

function cancelReset() {
  resetConfirming.value = false;
}

async function confirmReset() {
  await reset.submit((): Promise<TableAnswer> => api.delete(`${orgPath()}/default-permissions`), {
    done: async (response) => {
      resetConfirming.value = false;
      await afterWrite(response.data.permissionTable);
      if (document.activeElement === document.body) await dialog.value?.focusInside();
    },
    late: lateAnswer,
  });
}

async function afterWrite(answered: PermissionTableRow[] | undefined) {
  if (answered) emit('changed', answered);
  await fetchHistory();
}
</script>

<template>
  <section
    class="section"
    aria-labelledby="manage-org-permissions-heading"
    data-testid="manage-org-permissions"
  >
    <div class="section-head">
      <h3 id="manage-org-permissions-heading">Default permissions for new markets</h3>
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        data-testid="manage-org-permissions-open"
        @click="openDialog"
      >
        Show<span class="visually-hidden"> default permissions</span>
      </button>
    </div>
    <p class="hint" data-testid="manage-org-permissions-summary">
      Each market created in this organization starts with these. {{ summary }}
    </p>
  </section>

  <Teleport to="body">
    <AppDialog
      ref="dialog"
      :open="open"
      title="Default permissions for new markets"
      testid="manage-org-permissions"
      size="wide"
      scroll="body"
      @close="open = false"
    >
      <div>
        <p v-if="!mayChange" class="hint" data-testid="manage-org-permissions-read-only">
          Only the organization's owner and its admins change these.
        </p>
        <PermissionRows
          :table="table"
          :editable="mayChange"
          :source-of="(row) => defaultSourceLine(row, history)"
          testid="manage-org-permission"
          @ask="askChange"
        />
        <PermissionChanges
          :entries="history"
          :table="table"
          :error="historyError"
          testid="manage-org-permission"
        />
      </div>
      <template v-if="mayChange" #actions>
        <button
          type="button"
          class="btn btn--secondary"
          :disabled="!resetChanges.length"
          data-testid="manage-org-permissions-reset"
          @click="resetConfirming = true"
        >
          Reset to built-in defaults
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="!!pendingChange"
      :title="pendingChange ? defaultChangeQuestion(pendingChange.row) : ''"
      testid="manage-org-permission-confirm"
      confirm-label="Change"
      :submission="change"
      @close="cancelChange"
      @submit="confirmChange"
    >
      <template v-if="pendingChange">
        <p class="confirm-text" data-testid="manage-org-permission-confirm-change">
          {{ pendingChange.row.label }}: {{ whoMayLabel(pendingChange.row.role) }} to
          {{ whoMayLabel(pendingChange.role) }}.
          {{ changeConsequence(pendingChange.row.role, pendingChange.role) }}
        </p>
        <p
          v-if="selfPromotionWarning(pendingChange.row.id, pendingChange.role)"
          class="confirm-text"
          data-testid="manage-org-permission-confirm-warning"
        >
          {{ selfPromotionWarning(pendingChange.row.id, pendingChange.role) }}
        </p>
        <p class="confirm-text" data-testid="manage-org-permission-confirm-reach">
          {{ DEFAULT_REACHES }}
        </p>
      </template>
    </AppDialog>

    <AppDialog
      :open="resetConfirming"
      title="Reset every row for new markets to its built-in default?"
      testid="manage-org-permissions-reset-confirm"
      scroll="body"
      destructive
      confirm-label="Reset"
      :submission="reset"
      @close="cancelReset"
      @submit="confirmReset"
    >
      <ul class="rows reset-changes" data-testid="manage-org-permissions-reset-changes">
        <li v-for="line in resetChanges" :key="line" class="confirm-text">{{ line }}</li>
      </ul>
      <p class="confirm-text">{{ DEFAULT_REACHES }}</p>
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

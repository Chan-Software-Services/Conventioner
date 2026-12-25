<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import ExportVendorsForm from '@/components/ExportVendorsForm.vue';
import { getApiErrorMessage } from '@/utils/api';
import {
  chosenColumns,
  defaultOrder,
  downloadExport,
  fetchExportPreview,
  type ExportColumn,
  type ExportFilters,
  type ExportPreview,
} from '@/utils/vendorExport';

const props = defineProps<{ open: boolean; marketId: string; seed: ExportFilters }>();
const emit = defineEmits<{ close: [] }>();

const PREVIEW_DELAY_MS = 250;

const filters = ref<ExportFilters>(copyOf(props.seed));
const order = ref<ExportColumn[]>([]);
let started = false;
const preview = ref<ExportPreview | null>(null);
const previewError = ref('');
const error = ref('');
const busy = ref(false);
let asked = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function copyOf(seed: ExportFilters): ExportFilters {
  return {
    ...seed,
    statuses: [...seed.statuses],
    discord: [...seed.discord],
    answers: Object.fromEntries(Object.entries(seed.answers).map(([k, v]) => [k, [...v]])),
  };
}

const offered = computed(() => preview.value?.offered ?? null);
const columns = computed(() => chosenColumns(order.value));

async function ask(): Promise<void> {
  const mine = ++asked;
  try {
    const countAlone = started && !columns.value.length;
    const answer = await fetchExportPreview(
      props.marketId,
      filters.value,
      started && !countAlone ? columns.value : undefined,
    );
    if (mine !== asked) return;
    if (!started) {
      order.value = defaultOrder(answer.offered);
      started = true;
    }
    for (const question of answer.offered.questions) filters.value.answers[question.key] ??= [];
    preview.value = countAlone ? { ...answer, header: [], rows: [] } : answer;
    previewError.value = '';
  } catch (err: unknown) {
    if (mine !== asked) return;
    previewError.value = getApiErrorMessage(err, 'The preview could not be loaded.');
  }
}

function askSoon(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void ask(), PREVIEW_DELAY_MS);
}

watch(
  () => props.open,
  (open) => {
    if (!open) return;
    filters.value = copyOf(props.seed);
    order.value = [];
    started = false;
    preview.value = null;
    previewError.value = '';
    error.value = '';
    void ask();
  },
  { immediate: true },
);

watch(
  [filters, columns],
  () => {
    if (props.open && preview.value) askSoon();
  },
  { deep: true },
);

onBeforeUnmount(() => clearTimeout(timer));

async function download(): Promise<void> {
  if (busy.value || !columns.value.length) return;
  busy.value = true;
  error.value = '';
  const refused = await downloadExport(props.marketId, filters.value, columns.value);
  busy.value = false;
  if (refused) {
    error.value = refused;
    return;
  }
  emit('close');
}
</script>

<template>
  <ExportVendorsForm
    v-model:filters="filters"
    v-model:order="order"
    :open="open"
    :offered="offered"
    :preview="preview"
    :preview-error="previewError"
    :error="error"
    :busy="busy"
    @close="emit('close')"
    @download="download"
  />
</template>

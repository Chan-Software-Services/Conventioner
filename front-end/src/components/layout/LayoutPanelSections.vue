<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import type { StartingCount } from '@/assets/types/datatypes';
import RowMenu from '@/components/RowMenu.vue';
import { plural } from '@/utils/utils';
import { sectionPaint, type LayoutSection } from './layoutDrawing';
import { PALETTE_SIZE } from './layoutGeometry';

const props = withDefaults(
  defineProps<{
    locationName: string;
    sections: readonly LayoutSection[];
    unsectioned?: number;
    startingCounts?: readonly StartingCount[];
    editable?: boolean;
    settled?: boolean;
    followsPlan?: boolean;
  }>(),
  {
    unsectioned: 0,
    startingCounts: () => [],
    editable: false,
    settled: false,
    followsPlan: false,
  },
);

const emit = defineEmits<{
  color: [sectionId: string, color: number];
  renumber: [sectionId: string];
  selectUnsectioned: [];
}>();

const titleId = useId();
const paletteId = useId();

const BASE_CSS_SECTION_COLOR_NAMES = [
  'Gold',
  'Blue',
  'Terracotta',
  'Green',
  'Violet',
  'Teal',
  'Rose',
  'Olive',
];
const palette = Array.from({ length: PALETTE_SIZE }, (_, index) => ({
  color: index + 1,
  name: BASE_CSS_SECTION_COLOR_NAMES[index],
  paint: sectionPaint(index + 1),
}));

const choosing = ref<string | null>(null);
const list = ref<HTMLElement | null>(null);

const swatchOf = (sectionId: string) =>
  [...(list.value?.querySelectorAll<HTMLButtonElement>('[data-swatch-of]') ?? [])].find(
    (button) => button.dataset.swatchOf === sectionId,
  );

const above = ref(false);

async function toggle(sectionId: string) {
  choosing.value = choosing.value === sectionId ? null : sectionId;
  above.value = false;
  if (!choosing.value) return;
  await nextTick();
  const bubble = list.value?.querySelector<HTMLElement>('[data-palette]');
  if (bubble && bubble.getBoundingClientRect().bottom > window.innerHeight) {
    above.value = true;
    await nextTick();
  }
  list.value?.querySelector<HTMLButtonElement>('[data-palette] [aria-pressed="true"]')?.focus();
}

function onPressOutside(event: PointerEvent) {
  const target = event.target as Element | null;
  if (target?.closest('[data-palette], [data-swatch-of]')) return;
  const sectionId = choosing.value;
  choosing.value = null;
  if (!sectionId) return;
  const pressEnded = new AbortController();
  document.addEventListener(
    'pointerup',
    () => {
      pressEnded.abort();
      if (document.activeElement === document.body) {
        swatchOf(sectionId)?.focus({ preventScroll: true });
      }
    },
    { signal: pressEnded.signal },
  );
  document.addEventListener('pointercancel', () => pressEnded.abort(), {
    signal: pressEnded.signal,
  });
}
watch(choosing, (open) => {
  if (open) document.addEventListener('pointerdown', onPressOutside, true);
  else document.removeEventListener('pointerdown', onPressOutside, true);
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPressOutside, true));

async function close(sectionId: string) {
  choosing.value = null;
  await nextTick();
  swatchOf(sectionId)?.focus();
}

function onRowEscape(event: KeyboardEvent, sectionId: string) {
  if (choosing.value !== sectionId) return;
  if ((event.target as Element).closest('.row-menu')) return;
  event.stopPropagation();
  void close(sectionId);
}

function choose(sectionId: string, color: number) {
  emit('color', sectionId, color);
  void close(sectionId);
}

const nameOf = (section: { name: string }) => section.name.trim() || 'Unnamed section';

const MENU = [{ id: 'renumber', label: 'Renumber by position (rows across the page)' }];

const short = computed(() =>
  props.sections.flatMap(({ section, tables }) => {
    if (props.followsPlan) return [];
    const started = props.startingCounts.find((one) => one.sectionId === section.id)?.count ?? 0;
    return tables.length < started
      ? [
          {
            id: section.id,
            text: `Section setup had ${nameOf(section)} at ${started}: ${tables.length} placed.`,
          },
        ]
      : [];
  }),
);
</script>

<template>
  <section :aria-labelledby="titleId" data-testid="layout-panel-sections">
    <h2 :id="titleId" class="sections-title">Sections in {{ locationName }}</h2>
    <p v-if="!sections.length" class="sections-none" data-testid="layout-panel-no-sections">
      {{ locationName }} has no sections yet. Name them on Market Setup's Section setup card.
    </p>
    <ul v-else ref="list" class="sections-list">
      <li
        v-for="{ section, color, paint, tables } in sections"
        :key="section.id"
        class="sections-row"
        data-testid="layout-panel-section"
        @keydown.esc="onRowEscape($event, section.id)"
      >
        <button
          v-if="editable"
          type="button"
          class="sections-swatch-button"
          :aria-label="`${nameOf(section)}'s colour`"
          :aria-expanded="choosing === section.id"
          :aria-controls="choosing === section.id ? paletteId : undefined"
          :data-swatch-of="section.id"
          data-testid="layout-panel-section-colour"
          @click="toggle(section.id)"
        >
          <span
            class="sections-swatch"
            :style="{ background: `var(${paint.fill})`, borderColor: `var(${paint.edge})` }"
            data-testid="layout-panel-section-swatch"
          />
        </button>
        <span
          v-else
          class="sections-swatch"
          :style="{ background: `var(${paint.fill})`, borderColor: `var(${paint.edge})` }"
          aria-hidden="true"
          data-testid="layout-panel-section-swatch"
        />
        <span class="sections-name">
          {{ nameOf(section) }}
          <span class="sections-tier">
            {{ section.tier ? `${section.tier.name} tier` : 'No tier' }}
          </span>
        </span>
        <span class="sections-count" data-testid="layout-panel-section-count">
          {{
            followsPlan
              ? `${tables.length} of ${section.count}`
              : plural(tables.length, 'table', 'tables')
          }}
        </span>
        <RowMenu
          v-if="editable"
          :label="`${nameOf(section)}'s tables`"
          :items="MENU"
          :disabled="settled"
          :testid="`layout-panel-section-menu-${section.id}`"
          @select="emit('renumber', section.id)"
        />
        <div
          v-if="editable && choosing === section.id"
          :id="paletteId"
          class="sections-palette"
          :class="{ 'sections-palette--above': above }"
          role="group"
          :aria-label="`${nameOf(section)}'s colour`"
          data-palette
          data-testid="layout-panel-palette"
        >
          <button
            v-for="choice in palette"
            :key="choice.color"
            type="button"
            class="sections-swatch-button"
            :aria-label="choice.name"
            :aria-pressed="choice.color === color"
            :data-testid="`layout-panel-colour-${choice.color}`"
            @click="choose(section.id, choice.color)"
          >
            <span
              class="sections-swatch"
              :class="{ 'sections-swatch--chosen': choice.color === color }"
              :style="{
                background: `var(${choice.paint.fill})`,
                borderColor: `var(${choice.paint.edge})`,
              }"
            />
          </button>
        </div>
      </li>
    </ul>
    <p v-if="unsectioned > 0" class="sections-loose" data-testid="layout-panel-no-section">
      <span
        class="sections-swatch sections-swatch--none"
        aria-hidden="true"
        data-testid="layout-panel-no-section-swatch"
      />
      <span class="sections-loose-text">
        {{ unsectioned === 1 ? '1 table is' : `${unsectioned} tables are` }} in no section
      </span>
      <button
        v-if="editable"
        type="button"
        class="btn btn--secondary btn--compact"
        data-testid="layout-panel-select-no-section"
        @click="emit('selectUnsectioned')"
      >
        Select them
      </button>
    </p>
    <ul v-if="editable && short.length" class="sections-short" data-testid="layout-panel-starting">
      <li v-for="note in short" :key="note.id">{{ note.text }}</li>
    </ul>
  </section>
</template>

<style scoped>
.sections-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
}

.sections-none {
  margin: 0;
  font-size: var(--text-sm);
}

.sections-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  align-self: stretch;
  margin: 0;
  padding: 0;
  list-style: none;
}

.sections-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.sections-swatch {
  display: block;
  width: var(--space-4);
  height: var(--space-4);
  border: 1.5px solid;
  border-radius: var(--radius-control);
}

.sections-swatch-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--target-min);
  min-height: var(--target-min);
  padding: 0;
  border: none;
  border-radius: var(--radius-control);
  background: none;
  cursor: pointer;
}

.sections-swatch-button:hover,
.sections-swatch-button[aria-expanded='true'] {
  background: var(--mm-beige-hover);
}

.sections-row {
  position: relative;
}

.sections-palette {
  position: absolute;
  top: calc(100% + var(--space-2));
  left: calc(-1 * var(--space-2));
  z-index: 10;
  display: grid;
  grid-template-columns: repeat(4, auto);
  gap: var(--space-1);
  padding: var(--space-2);
  background: var(--mm-white);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.sections-palette::before {
  content: '';
  position: absolute;
  top: -6px;
  left: calc(var(--space-2) + var(--target-min) / 2 - 5px);
  width: 10px;
  height: 10px;
  background: var(--mm-white);
  border-top: 1px solid var(--mm-border);
  border-left: 1px solid var(--mm-border);
  transform: rotate(45deg);
}

.sections-palette--above {
  top: auto;
  bottom: calc(100% + var(--space-2));
}

.sections-palette--above::before {
  top: auto;
  bottom: -6px;
  transform: rotate(225deg);
}

.sections-palette .sections-swatch-button:hover {
  background: var(--mm-beige);
}

.sections-swatch--chosen {
  border-width: 3px;
}

.sections-name {
  min-width: 0;
  overflow-wrap: anywhere;
}

.sections-tier {
  display: block;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}

.sections-count {
  white-space: nowrap;
}

.sections-loose {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  align-self: stretch;
  margin: 0;
  font-size: var(--text-sm);
}

.sections-loose-text {
  flex: 1 1 auto;
}

.sections-swatch--none {
  flex: 0 0 auto;
  background: var(--layout-no-section-fill);
  border-color: var(--layout-no-section-edge);
}

.sections-short {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  align-self: stretch;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
}
</style>

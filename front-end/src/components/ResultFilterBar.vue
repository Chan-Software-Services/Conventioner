<script setup lang="ts">
import { computed } from 'vue';
import { getFormattedDate } from '@/utils/utils';
import { useResultFilters } from '@/utils/useResultFilters';
import type { FilterOptions, ResultFilterName } from '@/utils/resultFilters';

const props = defineProps<{
  options: FilterOptions;
  offered: ResultFilterName[];
  testid: string;
}>();

const { filters, setFilter, clearFilters } = useResultFilters();

const offers = (name: ResultFilterName) => props.offered.includes(name);

const clearAll = () => clearFilters(offers('search') ? [] : ['search']);

const formatDate = (date: string) => getFormattedDate(date) ?? date;

const CHOICE_LABELS: Record<string, string> = { full: 'Full tables', half: 'Half tables' };

const chips = computed(() => {
  const f = filters.value;
  const all: Array<{ name: ResultFilterName; text: string; what: string }> = [
    { name: 'date', text: `Date: ${formatDate(f.date)}`, what: 'date' },
    { name: 'section', text: `Section: ${f.section}`, what: 'section' },
    { name: 'tier', text: `Tier: ${f.tier}`, what: 'tier' },
    { name: 'choice', text: CHOICE_LABELS[f.choice] ?? '', what: 'table size' },
    { name: 'status', text: `Status: ${f.status}`, what: 'status' },
    { name: 'search', text: `Search: ${f.search.trim()}`, what: 'search' },
  ];
  return all.filter((chip) => f[chip.name].trim() && offers(chip.name));
});
</script>

<template>
  <div class="filter-bar" :data-testid="`${testid}-filter-bar`">
    <div class="filter-pickers">
      <label v-if="offers('search')" class="filter-picker filter-search">
        <span class="field-label">Search</span>
        <input
          type="search"
          class="field"
          :value="filters.search"
          placeholder="Name, business, email or table"
          :name="`${testid}-filter-search`"
          :data-testid="`${testid}-filter-search`"
          @input="setFilter('search', ($event.target as HTMLInputElement).value)"
        />
      </label>
      <label v-if="offers('date')" class="filter-picker">
        <span class="field-label">Date</span>
        <select
          class="field field--select"
          :value="filters.date"
          :name="`${testid}-filter-date`"
          :data-testid="`${testid}-filter-date`"
          @change="setFilter('date', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">All dates</option>
          <option v-for="option in options.dates" :key="option" :value="option">
            {{ formatDate(option) }}
          </option>
        </select>
      </label>
      <label v-if="offers('section')" class="filter-picker">
        <span class="field-label">Section</span>
        <select
          class="field field--select"
          :value="filters.section"
          :name="`${testid}-filter-section`"
          :data-testid="`${testid}-filter-section`"
          @change="setFilter('section', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">All sections</option>
          <option v-for="option in options.sections" :key="option" :value="option">
            {{ option }}
          </option>
        </select>
      </label>
      <label v-if="offers('tier') && options.tiers.length" class="filter-picker">
        <span class="field-label">Tier</span>
        <select
          class="field field--select"
          :value="filters.tier"
          :name="`${testid}-filter-tier`"
          :data-testid="`${testid}-filter-tier`"
          @change="setFilter('tier', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">All tiers</option>
          <option v-for="option in options.tiers" :key="option" :value="option">
            {{ option }}
          </option>
        </select>
      </label>
      <label v-if="offers('choice')" class="filter-picker">
        <span class="field-label">Table</span>
        <select
          class="field field--select"
          :value="filters.choice"
          :name="`${testid}-filter-choice`"
          :data-testid="`${testid}-filter-choice`"
          @change="setFilter('choice', ($event.target as HTMLSelectElement).value)"
        >
          <option value="">Any size</option>
          <option value="full">{{ CHOICE_LABELS.full }}</option>
          <option value="half">{{ CHOICE_LABELS.half }}</option>
        </select>
      </label>
    </div>

    <div v-if="chips.length" class="filter-chips">
      <span class="filter-chips-label">Filters:</span>
      <button
        v-for="chip in chips"
        :key="chip.name"
        type="button"
        class="filter-chip"
        :data-testid="`${testid}-filter-chip-${chip.name}`"
        @click="setFilter(chip.name, '')"
      >
        {{ chip.text }}
        <span class="filter-chip-close" aria-hidden="true">×</span>
        <span class="visually-hidden">Remove {{ chip.what }} filter</span>
      </button>
      <button
        type="button"
        class="filter-chip filter-chip--clear-all"
        :data-testid="`${testid}-filter-chip-clear-all`"
        @click="clearAll"
      >
        Clear all
      </button>
    </div>

    <slot />
  </div>
</template>

<style scoped>
.filter-bar {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.filter-pickers {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.filter-picker {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.filter-search {
  flex: 1 1 16rem;
  max-width: 24rem;
}

.filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.filter-chips-label {
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-3);
  background-color: var(--mm-beige);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-pill);
  font-family: inherit;
  font-size: var(--text-xs);
  color: var(--mm-black);
  cursor: pointer;
  transition:
    background-color 0.12s ease-in-out,
    border-color 0.12s ease-in-out;
}

.filter-chip:hover {
  background-color: var(--mm-white);
  border-color: var(--mm-green);
}

.filter-chip-close {
  font-size: var(--text-md);
  line-height: 1;
  color: var(--mm-black);
  font-weight: 600;
}

.filter-chip--clear-all {
  background-color: var(--mm-white);
  border-style: dashed;
}

@media (width <= 640px) {
  .filter-picker {
    flex: 1 1 auto;
  }

  .filter-search {
    flex-basis: 100%;
    max-width: none;
  }

  .filter-chip {
    min-height: var(--target-min);
  }
}
</style>

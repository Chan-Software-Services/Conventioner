<script setup lang="ts">
import { ref } from 'vue';
import ResultSeat from '@/components/ResultSeat.vue';
import { FULL_TABLE } from '@/utils/placementChange';
import { vendorHeadline, type VendorNames } from '@/utils/vendorIdentity';
import ReadOut from './ReadOut.vue';

const props = defineProps<{ code: string; email: string; names: VendorNames }>();

const pressed = ref<string | null>(null);
const who = () => vendorHeadline(props.email, props.names);
</script>

<template>
  <div class="seat-row">
    <div class="seat-row__head">
      <span class="seat-row__code">{{ code }}</span>
      <span class="chip chip--positive" data-testid="tables-table-choice">{{ FULL_TABLE }}</span>
    </div>
    <div class="seat-row__assignment">
      <ResultSeat
        :email="email"
        vacantLabel="Unassigned"
        whole
        :names="names"
        :readOnly="false"
        @open="pressed = `Change ${code}, ${who()}`"
        @view="pressed = `The drawer of ${who()}`"
      />
    </div>
    <ReadOut v-if="pressed" label="Pressed" :value="pressed" />
  </div>
</template>

<style scoped>
.seat-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  background-color: var(--mm-white);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.seat-row__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.seat-row__code {
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--mm-black);
  letter-spacing: 0.5px;
}

.seat-row__assignment {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding-top: var(--space-1);
  border-top: 1px dashed var(--mm-border);
}
</style>

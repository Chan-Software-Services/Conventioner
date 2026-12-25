<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    names: readonly string[];
    noun: { one: string; many: string };
    named?: number;
    testid: string;
  }>(),
  { named: 3 },
);

defineEmits<{ more: [] }>();

const rest = computed(() => Math.max(props.names.length - props.named, 0));

const restNoun = computed(() => (rest.value === 1 ? props.noun.one : props.noun.many));

const lead = computed(() => {
  const { names, noun } = props;
  if (!names.length) return `No ${noun.many}`;
  return `${names.length} ${names.length === 1 ? noun.one : noun.many}: `;
});

const said = computed(() => props.names.slice(0, props.named));

function after(place: number): string {
  const last = said.value.length - 1;
  if (place === last) return rest.value ? ' ' : '';
  return !rest.value && place === last - 1 ? ' and ' : ', ';
}
</script>

<template>
  <p class="name-list" :data-testid="testid">
    {{ lead
    }}<template v-for="(name, place) in said" :key="place"
      ><slot name="name" :text="name" :index="place">{{ name }}</slot
      >{{ after(place) }}</template
    ><button
      v-if="rest"
      type="button"
      class="name-list__more"
      :data-testid="`${testid}-more`"
      @click="$emit('more')"
    >
      and {{ rest }} more <span class="visually-hidden">{{ restNoun }}</span></button
    ><slot name="end" />
  </p>
</template>

<style scoped>
.name-list {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.name-list__more {
  display: inline-flex;
  align-items: center;
  min-height: var(--target-min);
  padding: 0;
  border: none;
  background: none;
  color: var(--mm-text-link);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  white-space: nowrap;
  cursor: pointer;
}
</style>

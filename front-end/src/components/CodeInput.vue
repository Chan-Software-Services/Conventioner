<script setup lang="ts">
import { ref } from 'vue';

const code = defineModel<string>({ required: true });

const input = ref<HTMLInputElement | null>(null);

defineExpose({
  focus: () => input.value?.focus(),
});
</script>

<template>
  <input
    ref="input"
    v-model="code"
    class="field code-input"
    type="text"
    inputmode="numeric"
    autocomplete="one-time-code"
    maxlength="6"
    placeholder="000000"
  />
</template>

<style scoped>
.code-input {
  --code-spacing: 12px;
  height: 48px;
  font-size: var(--text-xl);
  font-variant-numeric: tabular-nums;
  letter-spacing: var(--code-spacing);
  text-indent: var(--code-spacing);
  text-align: center;
}

.code-input:focus::placeholder {
  color: transparent;
}
</style>

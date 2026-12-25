<template>
  <div class="tool-group"><slot /></div>
</template>

<style scoped>
.tool-group {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

@media (width > 640px) {
  .tool-group + .tool-group {
    padding-inline-start: var(--space-3);
    border-inline-start: 1px solid var(--mm-border);
  }
}

@media (width <= 640px) {
  .tool-group {
    display: contents;
  }
}
</style>

<template>
  <div class="setting-container">
    <div class="setting-header"><slot name="setting-title"></slot></div>
    <div class="setting-body"><slot name="setting-content"></slot></div>
  </div>
</template>

<style scoped>
.setting-container {
  width: 100%;

  display: flex;
  flex-direction: column;

  border-radius: var(--radius-card);
  background-color: var(--mm-white);
  box-shadow: var(--shadow-card);
}

::v-deep(.setting-header h2) {
  font-family: var(--font-display);
  text-align: left;
  font-size: var(--text-lg);
  color: var(--mm-white);
}

.setting-header {
  height: 35px;
  background-color: var(--mm-black);
  border-top-left-radius: var(--radius-card);
  border-top-right-radius: var(--radius-card);
  display: flex;
  flex-direction: row;
  align-items: center;
  padding: var(--space-4);
}

.setting-body {
  flex-grow: 1;
  background-color: var(--mm-white);
  border-bottom-left-radius: var(--radius-card);
  border-bottom-right-radius: var(--radius-card);
  padding-top: var(--space-4);
  padding-left: var(--space-6);
  padding-right: var(--space-6);
  padding-bottom: var(--space-6);
}

::v-deep(.rows) {
  padding: var(--space-2);
}

::v-deep(.row-container) {
  width: 100%;

  text-align: center;
  font-size: var(--text-xs);

  border-radius: var(--radius-card);
  background-color: var(--mm-white);
  box-shadow: var(--shadow-card);
}

::v-deep(.row-container.setup-row) {
  min-height: 2rem;
  padding-top: var(--space-1);
  padding-bottom: var(--space-1);
}

::v-deep(.row-remove-button) {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-width: 24px;
  min-height: 24px;
  padding: 0;
  background: none;
  border: none;
  cursor: pointer;
}

::v-deep(.column-titles.row-container) {
  background-color: transparent;
  box-shadow: none;
  border-radius: 0;
  border-bottom: 1px solid var(--mm-border);
  padding-bottom: var(--space-2);
  margin-bottom: var(--space-1);

  width: calc(100% - 2 * var(--space-2));
  margin-left: auto;
  margin-right: auto;
}

::v-deep(.column-titles h3) {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  font-weight: 400;
  white-space: nowrap;
}
</style>

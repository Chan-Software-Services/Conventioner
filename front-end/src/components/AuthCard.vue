<template>
  <div class="auth-page">
    <div class="auth-card" data-testid="auth-card">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.auth-page {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
}

.auth-card {
  width: 100%;
  max-width: 600px;
  background-color: var(--mm-white);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
  padding: var(--space-8);
}

.auth-card :slotted(h1) {
  font-size: var(--text-xl);
}
</style>

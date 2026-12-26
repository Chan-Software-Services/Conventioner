<script setup lang="ts">
import { RouterView } from 'vue-router';
import AppBar from './components/AppBar.vue';

import { onMounted, onUnmounted, ref, provide, inject, computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { routerSettled } from '@/utils/routerReady';
import { fitsAPhone as routeFitsAPhone } from '@/utils/fitsAPhone';
import { endSession, keepsTheSession } from '@/utils/sessionEnded';
import { plainAxios } from '@/utils/api';
import { rememberSignedIn, signedInEmail } from '@/utils/signedIn';
import { siteAdmin } from '@/utils/siteAdmin';
import ReadFailed from '@/components/ReadFailed.vue';
import UnsavedWorkDialog from '@/components/UnsavedWorkDialog.vue';
import { PAGE_FAILED, openAfresh } from '@/utils/pageFailed';

const hostname = import.meta.env.VITE_FLASK_HOST;

const route = useRoute();
const router = useRouter();
const isPublicPage = computed(() => route.matched.some((r) => r.meta.public === true));
const fitsAPhone = computed(() => isPublicPage.value || routeFitsAPhone(route));

const pageFailed = inject(PAGE_FAILED, ref(null));

const user = ref<string | null>(signedInEmail());
provide('user', user);
function readTheUser() {
  user.value = signedInEmail();
}
const stopReadingTheUser = router.afterEach(readTheUser);
onUnmounted(stopReadingTheUser);
window.addEventListener('storage', readTheUser);
onUnmounted(() => window.removeEventListener('storage', readTheUser));

watch(user, (now) => {
  if (!now) siteAdmin.value = false;
});

onMounted(async () => {
  await routerSettled(router);

  if (isPublicPage.value) return;

  const asked = signedInEmail();
  const sameSession = () => signedInEmail() === asked;

  try {
    const response = await plainAxios.get(`${hostname}/check-session`, {
      withCredentials: true,
    });

    if (!sameSession()) return;

    if (response.status === 200) {
      const user_email = response.data.email;
      if (user_email !== asked) rememberSignedIn(user_email);
      user.value = user_email;
      siteAdmin.value = response.data.siteAdmin === true;
    } else {
      endSession(router, { ended: false });
    }
  } catch (err) {
    if (sameSession()) keepsTheSession(router, err);
  }
});
</script>

<template>
  <div class="app-container" :class="{ 'app-public': fitsAPhone }">
    <header data-testid="app-header">
      <AppBar />
    </header>

    <main class="app-main" :class="{ 'app-main-public': fitsAPhone }">
      <ReadFailed
        v-if="pageFailed"
        name="page"
        class="page-failed"
        :message="pageFailed.message"
        @retry="openAfresh(pageFailed.to)"
      />
      <RouterView class="router-view" />
    </main>

    <UnsavedWorkDialog />
  </div>
</template>

<style scoped>
.app-container {
  min-height: 100vh;
  min-width: 1000px;
  background-color: var(--mm-white);
  padding: 0;
  margin: 0;

  display: flex;
  flex-direction: column;
}

.app-container.app-public {
  min-width: 0;
}

html.fills-the-window .app-container {
  min-height: 100dvh;
}

header {
  position: sticky;
  top: 0;
  z-index: 30;

  width: 100%;
  line-height: 1.5;
  max-height: 100vh;
}

@media print {
  header {
    display: none;
  }
}

.app-main {
  flex: 1;
  min-height: 0;
  min-width: 1000px;

  display: flex;
  flex-direction: column;
}

.app-main-public {
  min-width: 0;
}

.app-main > .page-failed {
  justify-content: center;
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--mm-border);
}

@media (width <= 640px) {
  .app-main > .page-failed {
    justify-content: flex-start;
    padding: var(--space-2) var(--space-4);
  }
}

.router-view {
  flex: 1;
  min-height: 0;
}
</style>

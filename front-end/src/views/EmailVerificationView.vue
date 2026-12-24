<script setup lang="ts">
import { plainAxios } from '@/utils/api';
import type { AxiosError } from 'axios';
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import type { ComponentPublicInstance } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import AuthCard from '@/components/AuthCard.vue';
import { resentLink, type SignInNotice } from '@/utils/signInNotice';

const hostname = import.meta.env.VITE_FLASK_HOST;
const router = useRouter();
const route = useRoute();

const REDIRECT_PAUSE_MS = 3000;
const ADDRESS_MISSING = 'Type your email address.';

const isLoading = ref(true);
const verified = ref('');
const notice = ref<SignInNotice | null>(null);
const resent = computed(() => notice.value?.tone === 'success');

const address = ref('');
const addressError = ref('');
const addressInput = ref<HTMLInputElement | null>(null);
const backLink = ref<ComponentPublicInstance | null>(null);
const sending = ref(false);

let redirect: ReturnType<typeof setTimeout> | undefined;
onBeforeUnmount(() => clearTimeout(redirect));

onMounted(async () => {
  const token = route.query.token;

  if (typeof token !== 'string' || !token) {
    notice.value = { tone: 'error', text: 'No verification token provided' };
    isLoading.value = false;
    return;
  }

  try {
    const response = await plainAxios.post(
      `${hostname}/verify-email`,
      { token },
      {
        withCredentials: true,
        headers: {
          'Content-Type': 'application/json',
        },
      },
    );

    if (response.status === 200) {
      verified.value = response.data.msg || 'Email verified.';
      redirect = setTimeout(() => {
        router.push('/login');
      }, REDIRECT_PAUSE_MS);
    }
  } catch (_e: unknown) {
    const error = _e as AxiosError<{ msg?: string }>;
    let text: string;
    if (error.response) {
      text = error.response.data?.msg || 'Verification failed';
    } else if (error.request) {
      text = 'Unable to connect to server. Please try again.';
    } else {
      text = 'An error occurred. Please try again.';
    }
    notice.value = { tone: 'error', text };
  } finally {
    isLoading.value = false;
  }
});

function onAddressInput() {
  addressError.value = '';
}

async function sendTheLinkAgain() {
  if (sending.value) return;
  const email = address.value.trim();
  if (!email) {
    addressError.value = ADDRESS_MISSING;
    await nextTick();
    addressInput.value?.focus();
    return;
  }
  sending.value = true;
  try {
    await plainAxios.post(
      `${hostname}/resend-verification`,
      { email },
      { withCredentials: true, headers: { 'Content-Type': 'application/json' } },
    );
    notice.value = resentLink(null);
  } catch (err: unknown) {
    notice.value = resentLink(err);
  } finally {
    sending.value = false;
  }
  if (resent.value) {
    await nextTick();
    (backLink.value?.$el as HTMLElement | undefined)?.focus();
  }
}
</script>

<template>
  <AuthCard>
    <h1>Verify your email</h1>

    <p v-if="isLoading" class="description">Verifying your email…</p>

    <template v-else-if="verified">
      <p class="success-message" role="status" data-testid="email-verification-success-message">
        {{ verified }}
      </p>
      <p class="description" data-testid="email-verification-redirecting">
        Redirecting to sign in…
      </p>
    </template>

    <template v-else>
      <p
        class="error-message"
        role="alert"
        v-show="notice?.tone === 'error'"
        data-testid="email-verification-error-message"
      >
        <template v-if="notice?.tone === 'error'">{{ notice.text }}</template>
      </p>
      <p
        class="success-message"
        role="status"
        v-show="resent"
        data-testid="email-verification-resent-message"
      >
        <template v-if="resent">{{ notice?.text }}</template>
      </p>

      <form
        v-if="!resent"
        class="resend-form"
        novalidate
        @submit.prevent="sendTheLinkAgain"
        data-testid="email-verification-resend-form"
      >
        <p class="description">Type your email address and we'll send you a new link.</p>
        <label class="field-label" for="verification-email">Email</label>
        <input
          id="verification-email"
          ref="addressInput"
          v-model="address"
          type="email"
          placeholder="you@example.com"
          class="field"
          autocomplete="email"
          :aria-invalid="addressError ? 'true' : undefined"
          :aria-describedby="addressError ? 'verification-email-error' : undefined"
          @input="onAddressInput"
          data-testid="email-verification-email-input"
        />
        <p
          v-if="addressError"
          id="verification-email-error"
          class="field-error"
          data-testid="email-verification-email-error"
        >
          {{ addressError }}
        </p>
        <button
          type="submit"
          class="btn btn--primary submit-button"
          :disabled="sending"
          data-testid="email-verification-resend-button"
        >
          Send the link again
        </button>
      </form>

      <div class="form-links">
        <RouterLink
          ref="backLink"
          to="/login"
          class="link-alone"
          data-testid="email-verification-back-link"
          >Back to sign in</RouterLink
        >
      </div>
    </template>
  </AuthCard>
</template>

<style scoped>
h1 {
  margin: 0;
}

.description {
  margin: var(--space-2) 0 0;
  color: var(--mm-text-muted);
  font-size: var(--text-sm);
}

.error-message,
.success-message {
  margin: var(--space-2) 0 0;
  font-size: var(--text-sm);
}

.error-message {
  color: var(--mm-red);
}

.resend-form {
  display: flex;
  flex-direction: column;
}

.field-label {
  margin-top: var(--space-4);
}

.field-error {
  margin: var(--space-1) 0 0;
  font-size: var(--text-xs);
  color: var(--mm-red);
}

.success-message {
  color: var(--mm-text-green);
}

.submit-button {
  width: 100%;
  margin-top: var(--space-6);
}

.form-links {
  margin-top: var(--space-4);
  text-align: center;
}
</style>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import type { SignInNotice } from '@/utils/signInNotice';

const props = defineProps<{
  notice: SignInNotice | null;
  testidPrefix: string;
  sending?: boolean;
}>();

const emit = defineEmits<{ resend: [] }>();

const errorLine = ref<HTMLElement | null>(null);
const successLine = ref<HTMLElement | null>(null);

let asked = false;

function resend() {
  asked = true;
  emit('resend');
}

watch(
  () => props.sending,
  async (sending, wasSending) => {
    if (sending || !wasSending || !asked) return;
    asked = false;
    await nextTick();
    if (props.notice?.next === 'resend') return;
    (props.notice?.tone === 'success' ? successLine : errorLine).value?.focus();
  },
);
</script>

<template>
  <p
    ref="errorLine"
    class="sign-in-notice sign-in-notice--error"
    role="alert"
    tabindex="-1"
    v-show="notice?.tone === 'error'"
    :data-testid="`${testidPrefix}-error-message`"
  >
    <template v-if="notice?.tone === 'error'">{{ notice.text }}</template>
    <template v-if="notice?.next === 'reset'">
      {{ ' '
      }}<RouterLink
        to="/reset-password-request"
        class="sign-in-notice__link"
        :data-testid="`${testidPrefix}-error-forgot-password-link`"
        >Forgot password?</RouterLink
      >
    </template>
  </p>
  <button
    v-if="notice?.next === 'resend'"
    type="button"
    class="btn btn--secondary btn--compact sign-in-notice__resend"
    :disabled="sending"
    :data-testid="`${testidPrefix}-resend-verification-button`"
    @click="resend"
  >
    Send the link again
  </button>
  <p
    ref="successLine"
    class="sign-in-notice sign-in-notice--success"
    role="status"
    tabindex="-1"
    v-show="notice?.tone === 'success'"
    :data-testid="`${testidPrefix}-success-message`"
  >
    <template v-if="notice?.tone === 'success'">{{ notice.text }}</template>
  </p>
</template>

<style scoped>
.sign-in-notice {
  text-align: left;
  font-size: var(--text-sm);
  margin-top: var(--space-2);
  margin-bottom: 0;
}

.sign-in-notice--error {
  color: var(--mm-red);
}

.sign-in-notice--success {
  color: var(--mm-green);
}

.sign-in-notice__link {
  color: var(--mm-text-link);
  text-decoration: underline;
  white-space: nowrap;
}

.sign-in-notice__resend {
  align-self: flex-start;
  margin-top: var(--space-2);
}
</style>

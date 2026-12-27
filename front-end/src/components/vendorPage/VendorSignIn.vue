<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, useTemplateRef } from 'vue';
import CodeInput from '@/components/CodeInput.vue';
import HumanCheck from '@/components/HumanCheck.vue';
import { useApplicationStore, type CodeAnswer } from '@/stores/application';
import type { CodeState } from '@/utils/applicantApi';
import { withHumanCheck, type HumanCheckHandle } from '@/utils/captcha';
import { Refusal, useSubmit } from '@/utils/useSubmit';
import { getShortDate } from '@/utils/utils';

const props = defineProps<{ marketSlug: string }>();

const store = useApplicationStore();

const RESEND_COOLDOWN_SECONDS = 60;

const email = ref('');
const code = ref('');
const step = ref<'email' | 'code'>('email');
const validationError = ref<string | null>(null);
const { sending: submitting, sentence: refusal, submit } = useSubmit({ scope: () => step.value });
const sent = ref(false);
const arrivedWith = computed(() => (sent.value ? null : store.error));
const displayedError = computed(() => validationError.value || refusal.value || arrivedWith.value);

class CodeRefused extends Refusal {
  constructor(readonly answer: Extract<CodeAnswer, { ok: false }>) {
    super(answer.sentence);
  }
}

const signInCheck = useTemplateRef<HumanCheckHandle>('signInCheck');

async function sendFromHere(request: (captchaToken: string) => Promise<CodeAnswer>): Promise<void> {
  validationError.value = null;
  sent.value = true;
  await withHumanCheck(
    signInCheck.value!,
    async (captchaToken) => {
      const answer = await request(captchaToken);
      if (!answer.ok) throw new CodeRefused(answer);
    },
    (error) => error instanceof CodeRefused && error.answer.humanCheckRequired,
  );
}

const codeInput = ref<InstanceType<typeof CodeInput> | null>(null);
const remember = ref(false);
const rememberUntil = computed(() => {
  const until = store.page?.rememberUntil;
  return until ? getShortDate(until) : null;
});
const codeState = ref<CodeState | null>(null);
const spent = computed(() => codeState.value === 'spent');

const requestedEmail = ref('');
const cooldownRemaining = ref(0);
let cooldownTimer: ReturnType<typeof setInterval> | undefined;

const cooldownApplies = computed(
  () => cooldownRemaining.value > 0 && requestedEmail.value === email.value.trim().toLowerCase(),
);

function startCooldown() {
  cooldownRemaining.value = RESEND_COOLDOWN_SECONDS;
  clearInterval(cooldownTimer);
  cooldownTimer = setInterval(() => {
    cooldownRemaining.value -= 1;
    if (cooldownRemaining.value <= 0) {
      clearInterval(cooldownTimer);
      cooldownTimer = undefined;
    }
  }, 1000);
}

onUnmounted(() => clearInterval(cooldownTimer));

async function requestCode() {
  if (!email.value.trim()) {
    validationError.value = 'Email address is required.';
    return;
  }
  if (cooldownApplies.value) {
    return;
  }
  const address = email.value.trim().toLowerCase();
  await submit(() => sendFromHere((token) => store.requestCode(props.marketSlug, address, token)), {
    done: async () => {
      codeState.value = null;
      requestedEmail.value = address;
      startCooldown();
      code.value = '';
      step.value = 'code';
      await nextTick();
      codeInput.value?.focus();
    },
  });
}

async function verifyCode() {
  if (!code.value.trim()) {
    validationError.value = 'Verification code is required.';
    return;
  }
  const typed = code.value.trim();
  const keep = Boolean(rememberUntil.value) && remember.value;
  await submit(
    () =>
      sendFromHere((token) =>
        store.verifyCode(props.marketSlug, email.value.trim().toLowerCase(), typed, keep, token),
      ),
    {
      refused: (err) => {
        if (!(err instanceof CodeRefused)) return;
        codeState.value = err.answer.codeState;
        if (codeState.value === 'retry') {
          code.value = '';
          void nextTick(() => codeInput.value?.focus());
        }
      },
    },
  );
}

function goBack() {
  step.value = 'email';
  code.value = '';
  validationError.value = null;
  codeState.value = null;
}
</script>

<template>
  <section class="sign-in" data-testid="vendor-sign-in">
    <h2 class="sign-in-title">Sign in</h2>

    <div
      v-if="displayedError"
      class="sign-in-error"
      role="alert"
      data-testid="vendor-sign-in-error"
    >
      {{ displayedError }}
    </div>

    <form
      class="sign-in-step"
      :data-testid="step === 'email' ? 'vendor-sign-in-email-step' : 'vendor-sign-in-code-step'"
      @submit.prevent="step === 'email' ? requestCode() : verifyCode()"
    >
      <template v-if="step === 'email'">
        <p class="sign-in-instruction">
          Enter your email address. We'll send you a code to sign in with.
        </p>
        <div class="sign-in-field">
          <label class="field-label" for="vendor-sign-in-email">Email</label>
          <input
            id="vendor-sign-in-email"
            v-model="email"
            class="field"
            type="email"
            autocomplete="email"
            placeholder="you@example.com"
            data-testid="vendor-sign-in-email-input"
          />
        </div>
      </template>
      <template v-else>
        <p
          class="sign-in-instruction sign-in-instruction--centred"
          data-testid="vendor-sign-in-code-instruction"
        >
          We've sent a code to {{ requestedEmail }}. Only the newest one works.
        </p>
        <template v-if="!spent">
          <div class="sign-in-field">
            <label class="field-label" for="vendor-sign-in-code">Sign-in code</label>
            <CodeInput
              id="vendor-sign-in-code"
              ref="codeInput"
              v-model="code"
              data-testid="vendor-sign-in-code-input"
            />
          </div>
          <div v-if="rememberUntil">
            <label class="remember-me">
              <input
                v-model="remember"
                type="checkbox"
                aria-describedby="vendor-sign-in-remember-me-help"
                data-testid="vendor-sign-in-remember-me"
              />
              <span>
                Remember me on this device
                <span class="remember-me-until">until {{ rememberUntil }}</span>
              </span>
            </label>
            <p id="vendor-sign-in-remember-me-help" class="remember-me-help">
              Leave it unticked on a shared device.
            </p>
          </div>
        </template>
      </template>
      <div class="sign-in-actions">
        <HumanCheck ref="signInCheck" action="vendor-sign-in" />
        <button
          v-if="step === 'email'"
          type="submit"
          class="btn btn--primary"
          :disabled="submitting || !email.trim() || cooldownApplies"
          data-testid="vendor-sign-in-request-btn"
        >
          <template v-if="cooldownApplies"
            >Code already sent - retry in {{ cooldownRemaining }}s</template
          >
          <template v-else>{{ submitting ? 'Sending…' : 'Send code' }}</template>
        </button>
        <button
          v-else-if="!spent"
          type="submit"
          class="btn btn--primary"
          :disabled="submitting || code.trim().length !== 6"
          data-testid="vendor-sign-in-verify-btn"
        >
          {{ submitting ? 'Signing in…' : 'Sign in' }}
        </button>
        <button
          v-else
          type="button"
          class="btn btn--primary"
          :disabled="submitting || cooldownRemaining > 0"
          data-testid="vendor-sign-in-send-new-code-btn"
          @click="requestCode"
        >
          {{
            cooldownRemaining > 0 ? `Send a new code in ${cooldownRemaining}s` : 'Send a new code'
          }}
        </button>
      </div>
      <div v-if="step === 'code'" class="sign-in-alt">
        <button
          type="button"
          class="sign-in-link-btn"
          :disabled="submitting"
          data-testid="vendor-sign-in-back-btn"
          @click="goBack"
        >
          Use a different email
        </button>
        <template v-if="!spent">
          <span class="sign-in-sep" aria-hidden="true">|</span>
          <button
            type="button"
            class="sign-in-link-btn"
            :disabled="submitting || cooldownRemaining > 0"
            data-testid="vendor-sign-in-resend-btn"
            @click="requestCode"
          >
            {{ cooldownRemaining > 0 ? `Resend code in ${cooldownRemaining}s` : 'Resend code' }}
          </button>
        </template>
      </div>
    </form>
  </section>
</template>

<style scoped>
.sign-in {
  width: 100%;
  max-width: 420px;
  margin: 0 auto;
}

.sign-in-title {
  font-family: var(--font-display);
  font-size: var(--text-lg);
  color: var(--mm-black);
  text-align: center;
  margin: 0 0 var(--space-4);
}

.sign-in-error {
  background: var(--mm-chip-destructive);
  border: 1px solid var(--mm-red);
  border-radius: var(--radius-control);
  padding: var(--space-3) var(--space-4);
  margin-bottom: var(--space-4);
  font-size: var(--text-sm);
  color: var(--mm-text-red-on-tint);
}

.sign-in-step {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.sign-in-actions {
  display: flex;
  flex-direction: column;
}

.sign-in-field {
  display: flex;
  flex-direction: column;
}

.sign-in-instruction {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
  margin: 0;
  line-height: 1.5;
}

.sign-in-instruction--centred {
  text-align: center;
}

.remember-me {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
}

.remember-me-until {
  white-space: nowrap;
}

.remember-me-help {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.sign-in-alt {
  display: flex;
  flex-direction: row;
  justify-content: center;
  align-items: center;
  gap: var(--space-2);
}

.sign-in-link-btn {
  --focus-border-offset: var(--focus-border-width);
  min-height: var(--target-min);
  background: none;
  border: none;
  color: var(--mm-text-muted);
  cursor: pointer;
  font-size: var(--text-xs);
  text-decoration: underline;
  padding: 0;
}

.sign-in-link-btn:disabled {
  text-decoration: none;
  cursor: not-allowed;
}

.sign-in-sep {
  color: var(--mm-text-muted);
}
</style>

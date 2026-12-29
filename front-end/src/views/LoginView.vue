<script setup lang="ts">
import {
  computed,
  onUnmounted,
  ref,
  nextTick,
  useTemplateRef,
  type Ref,
  type ShallowRef,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AuthCard from '@/components/AuthCard.vue';
import CodeInput from '@/components/CodeInput.vue';
import HumanCheck from '@/components/HumanCheck.vue';
import SignInMessage from '@/components/SignInMessage.vue';
import { SESSION_ENDED_MESSAGE, plainAxios } from '@/utils/api';
import {
  HumanCheckUnavailable,
  withHumanCheck,
  withHumanCheckWhenAsked,
  type HumanCheckHandle,
} from '@/utils/captcha';
import { rememberSignedIn } from '@/utils/signedIn';
import { readSiteAdmin } from '@/utils/siteAdmin';
import { refusedSignIn, resentLink, type SignInNotice } from '@/utils/signInNotice';
import { SIGNED_OUT_EVERYWHERE_MESSAGE, safeNext } from '@/utils/signInNext';
import { refusalSentence, useSubmit } from '@/utils/useSubmit';
import { forgetTheNamesNotSaved, namesNotSaved } from '@/utils/useUnsavedWork';

const hostname = import.meta.env.VITE_FLASK_HOST;

const router = useRouter();
const route = useRoute();

const afterSignIn = computed(() => safeNext(route.query.next) ?? '/markets');
const sessionEnded = computed(() => route.query.ended === '1');
onUnmounted(forgetTheNamesNotSaved);
const signedOutEverywhere = computed(() => route.query.everywhere === '1');

type Mode = 'login' | 'register' | 'otp';
const mode = ref<Mode>('login');

const MODE_TABS: ReadonlyArray<{ mode: Mode; label: string; testid: string }> = [
  { mode: 'login', label: 'Sign in', testid: 'login' },
  { mode: 'register', label: 'Register', testid: 'register' },
  { mode: 'otp', label: 'Sign-in code', testid: 'otp' },
];

function selectMode(next: Mode) {
  mode.value = next;
  loginNotice.value = null;
  registerErrorMessage.value = '';
  otpNotice.value = null;
  if (next === 'otp') otpRequested.value = false;
}

function onTabKey(event: KeyboardEvent) {
  const at = MODE_TABS.findIndex((tab) => tab.mode === mode.value);
  const last = MODE_TABS.length - 1;
  const to =
    event.key === 'ArrowRight'
      ? (at + 1) % MODE_TABS.length
      : event.key === 'ArrowLeft'
        ? (at + last) % MODE_TABS.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null;
  if (to === null) return;
  event.preventDefault();
  selectMode(MODE_TABS[to].mode);
  void nextTick(() => document.getElementById(`login-tab-${MODE_TABS[to].mode}`)?.focus());
}

const email = ref('');
const password = ref('');
const loginNotice = ref<SignInNotice | null>(null);
const showPassword = ref(false);
const passwordCheckAsked = ref(false);
const passwordCheck = useTemplateRef<HumanCheckHandle>('passwordCheck');

const registerEmail = ref('');
const registerPassword = ref('');
const registerPasswordConfirm = ref('');
const registerErrorMessage = ref('');
const registerSuccessMessage = ref('');
const showRegisterPassword = ref(false);
const signUpCheck = useTemplateRef<HumanCheckHandle>('signUpCheck');

const otpEmail = ref('');
const otpCode = ref('');
const otpRequested = ref(false);
const otpNotice = ref<SignInNotice | null>(null);
const codeCheckAsked = ref(false);
const codeCheck = useTemplateRef<HumanCheckHandle>('codeCheck');

async function askTheCheck(
  asked: Ref<boolean>,
  check: Readonly<ShallowRef<HumanCheckHandle | null>>,
): Promise<HumanCheckHandle> {
  asked.value = true;
  await nextTick();
  if (!check.value) throw new HumanCheckUnavailable();
  return check.value;
}

const { sending: signingIn, submit: submitSignIn } = useSubmit({ scope: () => mode.value });
const { sending: creatingAccount, submit: submitRegistration } = useSubmit({
  scope: () => mode.value,
});
const { sending: sendingCode, submit: submitCodeForm } = useSubmit({
  scope: () => `${mode.value}:${otpRequested.value}`,
});
const { sending: resendingLink, submit: submitResend } = useSubmit({ scope: () => mode.value });

async function useADifferentEmail() {
  otpRequested.value = false;
  otpCode.value = '';
  otpNotice.value = null;
  await nextTick();
  document.getElementById('otp-email')?.focus();
}

const unverifiedAddress = ref('');

function noticeOf(refusal: SignInNotice, address: string): SignInNotice {
  if (refusal.next === 'resend') unverifiedAddress.value = address;
  return refusal;
}

function resendVerification(form: 'login' | 'otp') {
  const notice = form === 'login' ? loginNotice : otpNotice;
  return submitResend(
    () =>
      plainAxios.post(
        `${hostname}/resend-verification`,
        { email: unverifiedAddress.value },
        { withCredentials: true, headers: { 'Content-Type': 'application/json' } },
      ),
    {
      done: () => {
        notice.value = resentLink(null);
      },
      refused: (err) => {
        notice.value = resentLink(err);
        return '';
      },
    },
  );
}

const remember = ref(false);
const REMEMBER_ME_HELP =
  'Keeps you signed in on this device for 30 days. Leave it unticked on a shared one.';

async function signedIn(response: { status: number; data: { user_data: { email: string } } }) {
  if (response.status !== 200) return;
  rememberSignedIn(response.data.user_data.email);
  await readSiteAdmin(hostname);
  router.push(afterSignIn.value);
}

const submitLogin = () => {
  const address = email.value;
  return submitSignIn(
    () => {
      loginNotice.value = null;
      return withHumanCheckWhenAsked(
        passwordCheck.value,
        () => askTheCheck(passwordCheckAsked, passwordCheck),
        (captchaToken) =>
          plainAxios.post(
            `${hostname}/login`,
            {
              email: email.value,
              password: password.value,
              remember: remember.value,
              captcha_token: captchaToken,
            },
            {
              withCredentials: true,
              headers: {
                'Content-Type': 'application/json',
              },
            },
          ),
      );
    },
    {
      done: signedIn,
      refused: (err) => {
        loginNotice.value = noticeOf(
          refusedSignIn(err, 'That email and password do not match.', { offersReset: true }),
          address,
        );
        return '';
      },
    },
  );
};

function registrationRefusal(_e: unknown): string {
  const own = refusalSentence(_e);
  if (own) return own;
  const error = _e as {
    response?: { data?: { msg?: string; message?: string }; status?: number };
    request?: unknown;
    message?: string;
  };
  if (error.response) return error.response.data?.msg || 'Registration failed';
  if (error.request) return 'Unable to connect to server. Please try again.';
  return 'An error occurred. Please try again.';
}

const submitRegister = () => {
  registerErrorMessage.value = '';
  registerSuccessMessage.value = '';

  if (!registerEmail.value || !registerPassword.value) {
    registerErrorMessage.value = 'Email and password are required';
    return;
  }

  if (registerPassword.value !== registerPasswordConfirm.value) {
    registerErrorMessage.value = 'Passwords do not match';
    return;
  }

  if (registerPassword.value.length < 8) {
    registerErrorMessage.value = 'Password must be at least 8 characters long';
    return;
  }

  return submitRegistration(
    () =>
      withHumanCheck(signUpCheck.value!, (captchaToken) =>
        plainAxios.post(
          `${hostname}/register`,
          {
            email: registerEmail.value,
            password: registerPassword.value,
            captcha_token: captchaToken,
          },
          {
            withCredentials: true,
            headers: {
              'Content-Type': 'application/json',
            },
          },
        ),
      ),
    {
      done: (response) => {
        if (response.status !== 201) return;
        registerSuccessMessage.value =
          response.data.msg || 'Account created. Check your email to verify your account.';
        registerEmail.value = '';
        registerPassword.value = '';
        registerPasswordConfirm.value = '';
      },
      refused: (err) => {
        registerErrorMessage.value = registrationRefusal(err);
        return '';
      },
    },
  );
};

const requestOTP = () => {
  const address = otpEmail.value;

  if (!address) {
    otpNotice.value = { tone: 'error', text: 'Enter your email address.' };
    return;
  }

  return submitCodeForm(
    () => {
      otpNotice.value = null;
      return plainAxios.post(
        `${hostname}/request-otp`,
        {
          email: address,
        },
        {
          withCredentials: true,
          headers: {
            'Content-Type': 'application/json',
          },
        },
      );
    },
    {
      done: (response) => {
        if (response.status !== 200) return;
        otpRequested.value = true;
        otpNotice.value = {
          tone: 'success',
          text: response.data.msg || 'A sign-in code has been sent to your email.',
        };
      },
      refused: (err) => {
        otpNotice.value = noticeOf(
          refusedSignIn(err, 'The sign-in code could not be sent. Please try again.'),
          address,
        );
        return '';
      },
    },
  );
};

const submitOTPLogin = () => {
  const address = otpEmail.value;

  if (!address || !otpCode.value) {
    otpNotice.value = { tone: 'error', text: 'Enter your email address and the code.' };
    return;
  }

  return submitCodeForm(
    () =>
      withHumanCheckWhenAsked(
        codeCheck.value,
        () => askTheCheck(codeCheckAsked, codeCheck),
        (captchaToken) =>
          plainAxios.post(
            `${hostname}/login-otp`,
            {
              email: address,
              otp: otpCode.value,
              remember: remember.value,
              captcha_token: captchaToken,
            },
            {
              withCredentials: true,
              headers: {
                'Content-Type': 'application/json',
              },
            },
          ),
      ),
    {
      done: signedIn,
      refused: (err) => {
        otpNotice.value = noticeOf(refusedSignIn(err, 'That code is not right.'), address);
        return '';
      },
    },
  );
};
</script>

<template>
  <AuthCard>
    <p
      v-if="signedOutEverywhere"
      class="session-ended"
      role="status"
      data-testid="login-signed-out-everywhere"
    >
      {{ SIGNED_OUT_EVERYWHERE_MESSAGE }}
    </p>
    <template v-else-if="sessionEnded">
      <p class="session-ended" role="status" data-testid="login-session-ended">
        {{ SESSION_ENDED_MESSAGE }}
      </p>
      <p
        v-for="(name, at) in namesNotSaved"
        :key="at"
        class="session-ended"
        role="status"
        data-testid="login-note-not-saved"
      >
        Your note on {{ name }} was not saved before your session ended.
      </p>
    </template>
    <div class="mode-tabs" role="tablist" aria-label="How to sign in">
      <button
        v-for="tab in MODE_TABS"
        :id="`login-tab-${tab.mode}`"
        :key="tab.mode"
        type="button"
        role="tab"
        class="mode-tab"
        :class="{ active: mode === tab.mode }"
        :aria-selected="mode === tab.mode"
        :aria-controls="`login-panel-${tab.mode}`"
        :tabindex="mode === tab.mode ? 0 : -1"
        :data-testid="`login-tab-${tab.testid}`"
        @click="selectMode(tab.mode)"
        @keydown="onTabKey"
      >
        {{ tab.label }}
      </button>
    </div>

    <div
      v-if="mode === 'login'"
      id="login-panel-login"
      class="form-container"
      role="tabpanel"
      aria-labelledby="login-tab-login"
    >
      <h1>Sign in</h1>
      <form
        id="login-form"
        class="login-form"
        @submit.prevent="submitLogin"
        data-testid="login-form"
      >
        <label class="field-label" for="email">Email</label>
        <div class="login-input" data-testid="login-field-box">
          <input
            id="email"
            type="email"
            v-model="email"
            placeholder="you@example.com"
            class="email-input"
            autocomplete="username"
            required
            data-testid="login-email-input"
          />
        </div>
        <label class="field-label" for="password">Password</label>
        <div class="login-input" data-testid="login-field-box">
          <input
            id="password"
            :type="showPassword ? 'text' : 'password'"
            v-model="password"
            placeholder=""
            class="password-input"
            autocomplete="current-password"
            required
            data-testid="login-password-input"
          />
          <button
            type="button"
            id="toggle-password"
            class="show-button"
            @click="showPassword = !showPassword"
            data-testid="login-toggle-password"
          >
            {{ showPassword ? 'Hide' : 'Show' }}
          </button>
        </div>
        <SignInMessage
          :notice="loginNotice"
          testid-prefix="login"
          :sending="resendingLink"
          @resend="resendVerification('login')"
        />
        <label class="remember-me">
          <input
            v-model="remember"
            type="checkbox"
            aria-describedby="remember-me-help"
            data-testid="login-remember-me"
          />
          Remember me
        </label>
        <p id="remember-me-help" class="field-help remember-me-help">{{ REMEMBER_ME_HELP }}</p>
        <div class="form-actions">
          <HumanCheck v-if="passwordCheckAsked" ref="passwordCheck" action="sign-in" />
          <button
            type="submit"
            class="btn btn--primary submit-button"
            :disabled="signingIn"
            data-testid="login-submit-button"
          >
            {{ signingIn ? 'Signing in…' : 'Sign in' }}
          </button>
        </div>
        <div class="form-links">
          <RouterLink
            to="/reset-password-request"
            class="link-alone"
            data-testid="login-forgot-password-link"
            >Forgot password?</RouterLink
          >
        </div>
      </form>
    </div>

    <div
      v-if="mode === 'register'"
      id="login-panel-register"
      class="form-container"
      role="tabpanel"
      aria-labelledby="login-tab-register"
    >
      <h1>Create account</h1>
      <form
        id="register-form"
        class="login-form"
        @submit.prevent="submitRegister"
        data-testid="login-register-form"
      >
        <label class="field-label" for="register-email">Email</label>
        <div class="login-input" data-testid="login-field-box">
          <input
            id="register-email"
            type="email"
            v-model="registerEmail"
            placeholder="you@example.com"
            class="email-input"
            autocomplete="username"
            required
            data-testid="login-register-email-input"
          />
        </div>
        <label class="field-label" for="register-password">Password</label>
        <div class="login-input" data-testid="login-field-box">
          <input
            id="register-password"
            :type="showRegisterPassword ? 'text' : 'password'"
            v-model="registerPassword"
            placeholder=""
            class="password-input"
            autocomplete="new-password"
            required
            data-testid="login-register-password-input"
          />
          <button
            type="button"
            class="show-button"
            @click="showRegisterPassword = !showRegisterPassword"
            data-testid="login-register-toggle-password"
          >
            {{ showRegisterPassword ? 'Hide' : 'Show' }}
          </button>
        </div>
        <p class="field-help">At least 8 characters.</p>
        <label class="field-label" for="register-password-confirm">Confirm password</label>
        <div class="login-input" data-testid="login-field-box">
          <input
            id="register-password-confirm"
            :type="showRegisterPassword ? 'text' : 'password'"
            v-model="registerPasswordConfirm"
            placeholder=""
            class="password-input"
            autocomplete="new-password"
            required
            data-testid="login-register-password-confirm-input"
          />
        </div>
        <p
          class="error-message"
          role="alert"
          v-show="registerErrorMessage"
          data-testid="login-register-error-message"
        >
          {{ registerErrorMessage }}
        </p>
        <p
          class="success-message"
          role="status"
          v-show="registerSuccessMessage"
          data-testid="login-register-success-message"
        >
          {{ registerSuccessMessage }}
        </p>
        <div class="form-actions">
          <HumanCheck ref="signUpCheck" action="sign-up" />
          <button
            type="submit"
            class="btn btn--primary submit-button"
            :disabled="creatingAccount"
            data-testid="login-register-submit-button"
          >
            {{ creatingAccount ? 'Creating account…' : 'Create account' }}
          </button>
        </div>
        <p class="field-help">
          We will email you a link to verify this address. You cannot sign in until you have
          followed it.
        </p>
      </form>
    </div>

    <div
      v-if="mode === 'otp'"
      id="login-panel-otp"
      class="form-container"
      role="tabpanel"
      aria-labelledby="login-tab-otp"
    >
      <h1>Sign in with a code</h1>
      <form
        id="otp-form"
        class="login-form"
        @submit.prevent="otpRequested ? submitOTPLogin() : requestOTP()"
        data-testid="login-otp-form"
      >
        <label class="field-label" for="otp-email">Email</label>
        <div class="login-input" data-testid="login-field-box">
          <input
            id="otp-email"
            type="email"
            v-model="otpEmail"
            placeholder="you@example.com"
            class="email-input"
            autocomplete="username"
            required
            :disabled="otpRequested"
            data-testid="login-otp-email-input"
          />
        </div>
        <label v-if="otpRequested" class="field-label" for="otp-code">Sign-in code</label>
        <CodeInput
          v-if="otpRequested"
          id="otp-code"
          v-model="otpCode"
          required
          pattern="[0-9]{6}"
          data-testid="login-otp-code-input"
        />
        <SignInMessage
          :notice="otpNotice"
          testid-prefix="login-otp"
          :sending="resendingLink"
          @resend="resendVerification('otp')"
        />
        <template v-if="otpRequested">
          <label class="remember-me">
            <input
              v-model="remember"
              type="checkbox"
              aria-describedby="otp-remember-me-help"
              data-testid="login-otp-remember-me"
            />
            Remember me
          </label>
          <p id="otp-remember-me-help" class="field-help remember-me-help">
            {{ REMEMBER_ME_HELP }}
          </p>
        </template>
        <div class="form-actions">
          <HumanCheck v-if="otpRequested && codeCheckAsked" ref="codeCheck" action="sign-in" />
          <button
            type="submit"
            class="btn btn--primary submit-button"
            :disabled="sendingCode"
            data-testid="login-otp-submit-button"
          >
            <template v-if="otpRequested">{{ sendingCode ? 'Signing in…' : 'Sign in' }}</template>
            <template v-else>{{ sendingCode ? 'Sending…' : 'Send code' }}</template>
          </button>
        </div>
        <div v-if="otpRequested" class="form-links">
          <button
            type="button"
            class="link-alone text-button"
            data-testid="login-otp-different-email-button"
            @click="useADifferentEmail"
          >
            Use a different email
          </button>
        </div>
      </form>
    </div>
  </AuthCard>
</template>

<style scoped>
.mode-tabs {
  display: flex;
  gap: var(--space-2);
  margin-bottom: var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.mode-tab {
  flex: 1;
  padding: var(--space-3) var(--space-1);
  white-space: nowrap;
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  font-size: var(--text-sm);
  cursor: pointer;
  color: var(--mm-text-muted);
  transition: color 0.15s ease-in-out;
}

.mode-tab:hover {
  color: var(--mm-black);
}

.mode-tab.active {
  color: var(--brand-words);
  border-bottom-color: var(--brand-words);
  font-weight: 600;
}

.form-container {
  display: flex;
  flex-direction: column;
}

.login-form {
  display: flex;
  flex-direction: column;
  padding-top: var(--space-4);
}

.field-label {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  margin-top: var(--space-4);
  margin-bottom: var(--space-1);
}

.field-help {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  margin: var(--space-2) 0 0;
}

.login-input + .login-input {
  margin-top: var(--space-3);
}

.login-input {
  box-sizing: content-box;
  height: max(calc(var(--control-height) - 2px), var(--target-min));
  padding: 0 var(--space-3);
  border-radius: var(--radius-control);
  border: 1px solid var(--mm-border);
  font-size: var(--text-sm);
  display: flex;
  flex-direction: row;
  align-items: stretch;
  background-color: var(--mm-white);
}

.login-input:has(input:disabled) {
  background-color: var(--mm-beige);
  color: var(--mm-text-muted);
}

.login-input:has(.show-button) {
  padding-right: var(--space-2);
}

.show-button {
  border: none;
  background-color: transparent;
  width: fit-content;
  min-width: calc(var(--target-min) + var(--space-1));
  padding: 0 var(--space-1) 0 var(--space-2);
  color: var(--mm-text-link);
  font-size: var(--text-xs);
  cursor: pointer;
}

.email-input,
.password-input {
  min-width: 0;
  width: auto;
  border: none;
  font-size: var(--text-sm);
  flex-grow: 1;
  outline: none;
  background: transparent;
}

.remember-me {
  display: inline-flex;
  align-self: flex-start;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  margin-top: var(--space-4);
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
}

.remember-me-help {
  margin-top: 0;
}

.session-ended {
  margin: 0 0 var(--space-4);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  background: var(--mm-chip-attention);
  color: var(--mm-black);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.session-ended:has(+ .session-ended) {
  margin-bottom: var(--space-2);
}

.error-message {
  color: var(--mm-red);
  text-align: left;
  font-size: var(--text-sm);
  margin-top: var(--space-2);
  margin-bottom: 0;
}

.success-message {
  color: var(--mm-green);
  text-align: left;
  font-size: var(--text-sm);
  margin-top: var(--space-2);
  margin-bottom: 0;
}

.submit-button {
  width: 100%;
  margin-top: var(--space-6);
}

.form-actions {
  display: flex;
  flex-direction: column;
  margin-top: var(--space-6);
}

.form-actions .submit-button {
  margin-top: 0;
}

.form-links {
  margin-top: var(--space-4);
  text-align: center;
}

.text-button {
  padding: 0;
  border: 0;
  background: none;
}
</style>

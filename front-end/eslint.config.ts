import pluginVue from 'eslint-plugin-vue';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting';

// `npm run lint:check` runs this config on the whole front end, as CI does. The no-mistakes gate
// runs ESLint with it on the files a branch changes, or the whole `lint:check` when a branch
// changes this file, since that may reach any file (docs/implementation/testing/ci-and-the-gate.md).

// To allow more languages other than `ts` in `.vue` files, uncomment the following lines:
// import { configureVueProject } from '@vue/eslint-config-typescript'
// configureVueProject({ scriptLangs: ['ts', 'tsx'] })
// More info at https://github.com/vuejs/eslint-config-typescript/#advanced-setup

const AXIOS_MESSAGE =
  "Axios is utils/api.ts's alone: send with `api` and read a failure with `getApiErrorMessage`, `getApiErrorStatus` or `isRequestFailure`, all from '@/utils/api'. `import type` is free.";
const PLAIN_AXIOS_MESSAGE =
  "`plainAxios` is axios itself, without `api`'s defaults, and only the six files that sign in, verify, reset a password or probe the session may import it: send with `api` ('@/utils/api') and read a failure with `getApiErrorMessage`, `getApiErrorStatus` or `isRequestFailure`.";
const IS_AXIOS_ERROR_MESSAGE =
  'Ask `isRequestFailure(err)` (a type guard), `getApiErrorStatus(err)` or `getApiErrorMessage(err, fallback)` from `@/utils/api`, not `isAxiosError`.';
const LOCAL_STORAGE_MESSAGE =
  "Do not touch localStorage here: use the utility that keeps the value - `signedInEmail` and `rememberSignedIn` ('@/utils/signedIn'), `lastMarket` ('@/utils/lastMarket'), `sessionEnded` ('@/utils/sessionEnded') or `layoutViewChoices`.";
const E2E_CLASS_SELECTOR_MESSAGE =
  'Do not find an element by a CSS class: use `getByTestId` (or a `data-*` attribute for a state), or where its node says so, `getByRole`, `getByLabel` or `getByText`, or a helper in e2e/helpers/ that names the element.';

/** An import of axios's values: the client, or a named function or class. */
const AXIOS_VALUE_IMPORT =
  "ImportDeclaration[source.value='axios'][importKind!='type']:has(ImportSpecifier[importKind!='type'], ImportDefaultSpecifier, ImportNamespaceSpecifier)";
/** An import of axios's client, the default export, which a test may not take either. */
const AXIOS_CLIENT_IMPORT =
  "ImportDeclaration[source.value='axios']:has(ImportDefaultSpecifier, ImportNamespaceSpecifier)";

/** The files that may import `plainAxios`: sign-in, email verification, password reset and the session probe. */
const PLAIN_AXIOS_FILES = [
  'src/App.vue',
  'src/utils/siteAdmin.ts',
  'src/views/LoginView.vue',
  'src/views/EmailVerificationView.vue',
  'src/views/PasswordResetRequestView.vue',
  'src/views/PasswordResetView.vue',
];

/**
 * `plainAxios`, however a file takes it: imported (renamed or not), reached as a member of a
 * namespace import, re-exported, or destructured (from a namespace import or a dynamic import).
 */
const PLAIN_AXIOS_SELECTORS = [
  { selector: "ImportSpecifier[imported.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
  { selector: "MemberExpression[property.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
  { selector: "ExportSpecifier[local.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
  { selector: "ObjectPattern > Property[key.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
];

/** The restricted selectors for axios: its import (as given), and `isAxiosError` however reached. */
function axiosSelectors(importSelector: string) {
  return [
    { selector: importSelector, message: AXIOS_MESSAGE },
    { selector: "MemberExpression[property.name='isAxiosError']", message: IS_AXIOS_ERROR_MESSAGE },
    { selector: "ImportSpecifier[imported.name='isAxiosError']", message: IS_AXIOS_ERROR_MESSAGE },
  ];
}

export default defineConfigWithVueTs(
  {
    name: 'app/files-to-lint',
    files: ['**/*.{ts,mts,tsx,vue}'],
  },

  {
    name: 'app/files-to-ignore',
    ignores: [
      '**/dist/**',
      '**/dist-ssr/**',
      '**/coverage/**',
      // What a local Playwright run writes: generated, and never committed.
      '**/playwright-report/**',
      '**/test-results/**',
    ],
  },

  pluginVue.configs['flat/essential'],
  {
    // No template renders raw HTML, so an applicant's text always reaches the page escaped;
    // this keeps it that way. `flat/recommended` would only warn, and would bring other rules.
    name: 'app/no-raw-html',
    rules: { 'vue/no-v-html': 'error' },
  },
  {
    // The component library (`src/dev/`) is a development build's only, and the router's
    // development block is its one way in: anything else importing it would bundle it into
    // production, where `vite.config.ts`'s `noDevModules` would then fail the build. Matched by the
    // alias and by any relative path through a `dev` folder, since `src/dev/` is the only one.
    name: 'app/dev-pages-stay-out',
    files: ['**/*.{ts,mts,tsx,vue}'],
    ignores: ['src/dev/**', 'src/router/index.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(@/|(\\.{1,2}/)+(.+/)?)dev(/|$)',
              message:
                'src/dev/ is the development-only component library: only the router reaches it, inside `if (import.meta.env.DEV)`.',
            },
          ],
        },
      ],
    },
  },
  {
    // Axios is `utils/api.ts`'s alone, so every request carries the app's defaults (the session
    // cookie, the body-size refusal, the interceptors that end a session) and every failure is read
    // one way. Anything else asks `api.ts`: `api` to send, `getApiErrorMessage`, `getApiErrorStatus`
    // or `isRequestFailure` to read what failed. Types stay free to import (`import type`).
    // `plainAxios` is axios under another name, for the few requests that must not use `api`, so
    // only the six files of `PLAIN_AXIOS_FILES` may import it, and the next object holds them to
    // the rest of this one: a later `no-restricted-syntax` replaces an earlier one, so each file
    // is in one of the two objects, never both.
    name: 'app/axios-stays-in-the-api-utilities',
    files: ['src/**/*.{ts,mts,tsx,vue}'],
    ignores: ['src/utils/api.ts', 'src/__tests__/**', ...PLAIN_AXIOS_FILES],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...axiosSelectors(AXIOS_VALUE_IMPORT),
        ...PLAIN_AXIOS_SELECTORS,
      ],
    },
  },
  {
    // The six files that may import `plainAxios` still take no axios of their own.
    name: 'app/plain-axios-stays-in-six-files',
    files: PLAIN_AXIOS_FILES,
    rules: {
      'no-restricted-syntax': ['error', ...axiosSelectors(AXIOS_VALUE_IMPORT)],
    },
  },
  {
    // A test builds the errors axios rejects with, so it may import `AxiosError` and `AxiosHeaders`;
    // what it may not do is take the client, which sends and is spied on through `utils/api.ts`.
    name: 'app/tests-take-no-axios-client',
    files: ['src/__tests__/**/*.{ts,mts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...axiosSelectors(AXIOS_CLIENT_IMPORT)],
    },
  },
  {
    // The browser's storage is read and written through the utilities that name what they keep:
    // the signed-in address, the last market, the session's end and a layout's view choices. A
    // screen that reaches for `localStorage` itself writes a key nothing else knows to clear.
    // A test seeds and inspects storage as a browser's user would, so tests are out of it.
    name: 'app/local-storage-stays-in-its-utilities',
    files: ['src/**/*.{ts,mts,tsx,vue}'],
    ignores: [
      'src/__tests__/**',
      'src/utils/lastMarket.ts',
      'src/utils/signedIn.ts',
      'src/utils/sessionEnded.ts',
      'src/components/layout/layoutViewChoices.ts',
    ],
    rules: {
      'no-restricted-globals': ['error', { name: 'localStorage', message: LOCAL_STORAGE_MESSAGE }],
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'localStorage', message: LOCAL_STORAGE_MESSAGE },
        { object: 'globalThis', property: 'localStorage', message: LOCAL_STORAGE_MESSAGE },
      ],
    },
  },
  {
    // A class is a style's name, and a style is free to change: an e2e spec that finds its element
    // by one fails the day the style is renamed and says nothing of what the page shows. Find it by
    // the test id the control carries (`getByTestId`), or by a `data-*` attribute for a state it
    // shows; by role, label or text (`getByRole`, `getByLabel`, `getByText`) only where its node's
    // exceptions say so; and name it in a helper when several specs need it.
    name: 'app/e2e-finds-by-what-a-person-sees',
    files: ['e2e/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.property.name='locator'][arguments.0.type='Literal'][arguments.0.value=/^\\.[\\w-]/]",
          message: E2E_CLASS_SELECTOR_MESSAGE,
        },
        {
          selector:
            "CallExpression[callee.property.name='locator'][arguments.0.type='TemplateLiteral'][arguments.0.quasis.0.value.raw=/^\\.[\\w-]/]",
          message: E2E_CLASS_SELECTOR_MESSAGE,
        },
      ],
    },
  },
  vueTsConfigs.recommended,
  skipFormatting,
);

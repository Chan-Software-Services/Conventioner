import pluginVue from 'eslint-plugin-vue';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting';
import smells from './eslint/smells.ts';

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

const AXIOS_VALUE_IMPORT =
  "ImportDeclaration[source.value='axios'][importKind!='type']:has(ImportSpecifier[importKind!='type'], ImportDefaultSpecifier, ImportNamespaceSpecifier)";
const AXIOS_CLIENT_IMPORT =
  "ImportDeclaration[source.value='axios']:has(ImportDefaultSpecifier, ImportNamespaceSpecifier)";

const PLAIN_AXIOS_FILES = [
  'src/App.vue',
  'src/utils/siteAdmin.ts',
  'src/views/LoginView.vue',
  'src/views/EmailVerificationView.vue',
  'src/views/PasswordResetRequestView.vue',
  'src/views/PasswordResetView.vue',
];

const PLAIN_AXIOS_SELECTORS = [
  { selector: "ImportSpecifier[imported.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
  { selector: "MemberExpression[property.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
  { selector: "ExportSpecifier[local.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
  { selector: "ObjectPattern > Property[key.name='plainAxios']", message: PLAIN_AXIOS_MESSAGE },
];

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
    name: 'app/plain-axios-stays-in-six-files',
    files: PLAIN_AXIOS_FILES,
    rules: {
      'no-restricted-syntax': ['error', ...axiosSelectors(AXIOS_VALUE_IMPORT)],
    },
  },
  {
    name: 'app/tests-take-no-axios-client',
    files: ['src/__tests__/**/*.{ts,mts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...axiosSelectors(AXIOS_CLIENT_IMPORT)],
    },
  },
  {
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
  {
    name: 'app/copy-carries-no-ai-tells',
    files: ['src/**/*.{ts,mts,tsx,vue}'],
    ignores: ['src/__tests__/**'],
    plugins: { smells },
    rules: {
      'smells/no-copy-tell': 'error',
      'smells/no-decorative-icon': 'error',
      'vue/no-restricted-class': ['error', '/eyebrow|kicker|overline|pretitle/'],
    },
  },
  {
    name: 'app/sentence-case',
    files: ['src/**/*.{ts,mts,tsx,vue}'],
    ignores: ['src/__tests__/**', 'src/dev/**'],
    plugins: { smells },
    rules: { 'smells/sentence-case': 'error' },
  },
  vueTsConfigs.recommended,
  skipFormatting,
);

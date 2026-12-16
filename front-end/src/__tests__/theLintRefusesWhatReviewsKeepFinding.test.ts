// @vitest-environment node
/**
 * The lint refuses, by rule, the constructs a review kept finding: axios taken outside the api
 * utilities, `localStorage` and `isAxiosError` used outside the utilities that own them, and a
 * class selector in an e2e spec. Each rule is driven through the project's own ESLint config, on
 * a violation linted as the file it would be in, and each is shown to leave alone what it must
 * (a type import, the utility itself, a test's seed, an object key that only reads like the call).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';

const ROOT = process.cwd();
const eslint = new ESLint({ cwd: ROOT });

/** The rules that fired for `code` linted as the file at `path`, each with its message. */
async function refusals(path: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: resolve(ROOT, path) });
  return result!.messages
    .filter((message) =>
      ['no-restricted-syntax', 'no-restricted-globals', 'no-restricted-properties'].includes(
        message.ruleId ?? '',
      ),
    )
    .map((message) => message.message);
}

// The first lint loads the project's configuration and its plugins, which can take longer than one
// test's 5 seconds; loaded here, each case below only lints.
beforeAll(async () => {
  await refusals('src/components/Fine.ts', 'export {};\n');
}, 60_000);

describe('axios stays in the api utilities', () => {
  it.each([
    ["import axios from 'axios';"],
    ["import axios, { AxiosError } from 'axios';"],
    ["import { AxiosError } from 'axios';"],
    ["import * as axios from 'axios';"],
  ])('refuses %s in a screen', async (code) => {
    const found = await refusals('src/views/Leak.ts', `${code}\nexport {};\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/utils\/api\.ts's alone/);
    expect(found[0]).toMatch(/`api`/);
    expect(found[0]).not.toMatch(/plainAxios/);
  });

  it('refuses it in a utility that is not the api', async () => {
    const found = await refusals('src/utils/siteAdmin.ts', "import axios from 'axios';\n");
    expect(found).toHaveLength(1);
  });

  it('leaves a type import free', async () => {
    expect(
      await refusals('src/views/Fine.ts', "import type { AxiosError } from 'axios';\nexport {};\n"),
    ).toEqual([]);
    expect(
      await refusals('src/views/Fine.ts', "import { type AxiosError } from 'axios';\nexport {};\n"),
    ).toEqual([]);
  });

  it('leaves the api utility its own axios', async () => {
    expect(
      await refusals(
        'src/utils/api.ts',
        "import axios from 'axios';\nexport const a = axios.isAxiosError(1);\n",
      ),
    ).toEqual([]);
  });

  it('refuses a test the client but leaves it the errors axios rejects with', async () => {
    expect(
      await refusals('src/__tests__/Leak.test.ts', "import axios from 'axios';\n"),
    ).toHaveLength(1);
    expect(
      await refusals(
        'src/__tests__/Fine.test.ts',
        "import { AxiosError, AxiosHeaders } from 'axios';\nexport const a = [AxiosError, AxiosHeaders];\n",
      ),
    ).toEqual([]);
  });
});

describe('plainAxios stays in the six files that need it', () => {
  const PLAIN = "import { plainAxios } from '@/utils/api';\nexport const a = plainAxios;\n";

  it.each([
    'src/views/Leak.ts',
    'src/views/MarketsView.vue',
    'src/components/Leak.ts',
    'src/stores/leak.ts',
    'src/utils/other.ts',
  ])('refuses importing it in %s', async (path) => {
    const code = path.endsWith('.vue') ? `<script setup lang="ts">\n${PLAIN}</script>\n` : PLAIN;
    const found = await refusals(path, code);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/plainAxios/);
    expect(found[0]).toMatch(/`api`/);
  });

  it('refuses it re-exported and destructured from a dynamic import', async () => {
    expect(
      await refusals('src/views/Leak.ts', "export { plainAxios } from '@/utils/api';\n"),
    ).toHaveLength(1);
    expect(
      await refusals(
        'src/views/Leak.ts',
        "export const load = async () => {\n  const { plainAxios } = await import('@/utils/api');\n  return plainAxios;\n};\n",
      ),
    ).toHaveLength(1);
  });

  it('refuses it renamed on import and reached through a namespace import', async () => {
    expect(
      await refusals(
        'src/views/Leak.ts',
        "import { plainAxios as client } from '@/utils/api';\nexport const a = client;\n",
      ),
    ).toHaveLength(1);
    expect(
      await refusals(
        'src/views/Leak.ts',
        "import * as api from '@/utils/api';\nexport const a = api.plainAxios;\n",
      ),
    ).toHaveLength(1);
  });

  it.each([
    'src/App.vue',
    'src/utils/siteAdmin.ts',
    'src/views/LoginView.vue',
    'src/views/EmailVerificationView.vue',
    'src/views/PasswordResetRequestView.vue',
    'src/views/PasswordResetView.vue',
  ])('leaves %s its import', async (path) => {
    const code = path.endsWith('.vue') ? `<script setup lang="ts">\n${PLAIN}</script>\n` : PLAIN;
    expect(await refusals(path, code)).toEqual([]);
  });

  it('still refuses axios itself and isAxiosError in those six files', async () => {
    expect(
      await refusals(
        'src/views/LoginView.vue',
        '<script setup lang="ts">\nimport axios from \'axios\';\n</script>\n',
      ),
    ).toHaveLength(1);
    expect(
      await refusals(
        'src/utils/siteAdmin.ts',
        "import { isAxiosError } from 'axios';\nexport const a = isAxiosError;\n",
      ),
    ).not.toEqual([]);
  });

  it('leaves the api utility and a unit test, which spies on it, their import', async () => {
    expect(await refusals('src/utils/api.ts', 'export const plainAxios = {};\n')).toEqual([]);
    expect(await refusals('src/__tests__/Fine.test.ts', PLAIN)).toEqual([]);
  });
});

describe('isAxiosError stays in the api utility', () => {
  it.each([
    [
      'a call on the client',
      'export const a = (e: unknown) => axios.isAxiosError(e);\ndeclare const axios: { isAxiosError(e: unknown): boolean };\n',
    ],
    ['a named import', "import { isAxiosError } from 'axios';\nexport const a = isAxiosError;\n"],
  ])('refuses %s in a screen', async (_what, code) => {
    const found = await refusals('src/views/Leak.ts', code);
    expect(found.some((message) => /isRequestFailure/.test(message))).toBe(true);
  });

  it('refuses it in a test too', async () => {
    const found = await refusals(
      'src/__tests__/Leak.test.ts',
      'declare const axios: { isAxiosError(e: unknown): boolean };\nexport const a = axios.isAxiosError(1);\n',
    );
    expect(found).toHaveLength(1);
  });

  it('leaves an object key of that name alone, as a test uses to build an error', async () => {
    expect(
      await refusals(
        'src/__tests__/Fine.test.ts',
        'export const a = { isAxiosError: true, response: { status: 404 } };\n',
      ),
    ).toEqual([]);
  });
});

describe('localStorage stays in its utilities', () => {
  it.each([
    ['a read', "export const a = localStorage.getItem('user');\n"],
    ['a write', "localStorage.setItem('user', '1');\n"],
    ['one reached through window', "export const a = window.localStorage.getItem('user');\n"],
    ['one reached through globalThis', 'export const a = globalThis.localStorage;\n'],
  ])('refuses %s in a screen', async (_what, code) => {
    const found = await refusals('src/views/Leak.ts', code);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/signedInEmail/);
  });

  it('refuses it in a component and in a store', async () => {
    expect(await refusals('src/components/Leak.ts', 'localStorage.clear();\n')).toHaveLength(1);
    expect(await refusals('src/stores/leak.ts', 'localStorage.clear();\n')).toHaveLength(1);
  });

  it.each([
    'src/utils/lastMarket.ts',
    'src/utils/signedIn.ts',
    'src/utils/sessionEnded.ts',
    'src/components/layout/layoutViewChoices.ts',
  ])('leaves %s its own', async (path) => {
    expect(await refusals(path, "export const a = localStorage.getItem('k');\n")).toEqual([]);
  });

  it('leaves a test to seed and inspect it, and a comment to name it', async () => {
    expect(
      await refusals('src/__tests__/Fine.test.ts', "localStorage.setItem('user', '1');\n"),
    ).toEqual([]);
    expect(
      await refusals('src/views/Fine.ts', '// it used to be written to localStorage\nexport {};\n'),
    ).toEqual([]);
  });
});

describe('an e2e spec finds no element by a class', () => {
  const spec = (body: string) =>
    `import type { Page } from '@playwright/test';\nexport const f = (page: Page) => ${body};\n`;

  it.each([
    ["page.locator('.card')"],
    ['page.locator(`.card-${1}`)'],
    ["page.getByRole('main').locator('.card .title')"],
  ])('refuses %s', async (body) => {
    const found = await refusals('e2e/leak.spec.ts', spec(body));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/getByRole/);
  });

  it('leaves a role, a test id, a tag or attribute selector and the parent step alone', async () => {
    expect(
      await refusals(
        'e2e/fine.spec.ts',
        spec(
          "[page.getByRole('button'), page.getByTestId('x'), page.locator('table'), page.locator('[data-x]'), page.locator('..')]",
        ),
      ),
    ).toEqual([]);
  });
});

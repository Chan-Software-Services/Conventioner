// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ESLint } from 'eslint';
import { build, loadConfigFromFile, mergeConfig, type InlineConfig, type UserConfig } from 'vite';

const ROOT = process.cwd();
const SRC = resolve(ROOT, 'src');

let config: UserConfig;
let scratch: string;
let linked: string;
let linkedConfig: UserConfig;

async function projectConfig(root: string): Promise<UserConfig> {
  const allowInsecure = process.env.VITE_ALLOW_INSECURE_LOCAL_DEV;
  process.env.VITE_ALLOW_INSECURE_LOCAL_DEV = 'true';
  try {
    const loaded = await loadConfigFromFile(
      { command: 'build', mode: 'production' },
      resolve(root, 'vite.config.ts'),
      root,
      'silent',
    );
    return loaded!.config;
  } finally {
    if (allowInsecure === undefined) delete process.env.VITE_ALLOW_INSECURE_LOCAL_DEV;
    else process.env.VITE_ALLOW_INSECURE_LOCAL_DEV = allowInsecure;
  }
}

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'library-never-ships-'));
  symlinkSync(resolve(ROOT, '..'), join(scratch, 'checkout'), 'dir');
  linked = join(scratch, 'checkout', 'front-end');
  config = await projectConfig(ROOT);
  linkedConfig = await projectConfig(linked);
}, 60_000);

afterAll(() => {
  rmSync(scratch, { recursive: true });
});

async function buildEntry(name: string, code: string, using = config): Promise<void> {
  const entry = join(scratch, `${name}.ts`);
  writeFileSync(entry, code);
  const one: InlineConfig = {
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry, formats: ['es'] },
      rolldownOptions: { external: ['vue', 'vue-router'] },
    },
  };
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build(mergeConfig(using, one));
  } finally {
    process.env.NODE_ENV = nodeEnv;
  }
}

describe('the production build', () => {
  it("fails when a shipped module imports the library's fixture, and names it", async () => {
    await expect(
      buildEntry(
        'leaks-the-fixture',
        `import { fixture } from '${SRC}/dev/library/fixture';\n` +
          'export const people = fixture.people.length;\n',
      ),
    ).rejects.toThrow(/src\/dev\/library\/fixture/);
  }, 60_000);

  it('fails when a shipped module imports one of its parts', async () => {
    await expect(
      buildEntry(
        'leaks-a-part',
        `import ReadOut from '${SRC}/dev/library/parts/ReadOut.vue';\nexport default ReadOut;\n`,
      ),
    ).rejects.toThrow(/src\/dev\/library\/parts\/ReadOut\.vue/);
  }, 60_000);

  it('fails the same when the checkout is reached through a symbolic link', async () => {
    await expect(
      buildEntry(
        'leaks-the-fixture-through-a-link',
        `import { fixture } from '${linked}/src/dev/library/fixture';\n` +
          'export const people = fixture.people.length;\n',
        linkedConfig,
      ),
    ).rejects.toThrow(/src\/dev\/library\/fixture/);
  }, 60_000);

  it('builds what the app ships', async () => {
    await expect(
      buildEntry(
        'ships-a-component',
        `import ReadFailed from '${SRC}/components/ReadFailed.vue';\nexport default ReadFailed;\n`,
      ),
    ).resolves.toBeUndefined();
  }, 60_000);
});

describe('ESLint', () => {
  const eslint = new ESLint({ cwd: ROOT });

  async function refusals(path: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: resolve(ROOT, path) });
    return result!.messages
      .filter((message) => message.ruleId === 'no-restricted-imports')
      .map((message) => message.message);
  }

  beforeAll(async () => {
    await refusals('src/components/Fine.ts', 'export {};\n');
  }, 60_000);

  it.each([
    ['src/components/Leak.ts', "import { fixture } from '../dev/library/fixture';"],
    ['src/components/application/Leak.ts', "import { fixture } from '../../dev/library/fixture';"],
    ['src/main.ts', "import { fixture } from './dev/library/fixture';"],
    ['src/components/Leak.ts', "import { fixture } from '@/dev/library/fixture';"],
    ['src/components/Leak.ts', "import '@/dev';"],
  ])('refuses %s importing the library (%s)', async (path, code) => {
    expect(await refusals(path, `${code}\nexport {};\n`)).toEqual([
      expect.stringContaining('src/dev/ is the development-only component library'),
    ]);
  });

  it.each([
    ['src/router/index.ts', "import { ENTRIES } from '@/dev/library/catalog';"],
    ['src/dev/library/LibraryIndexView.ts', "import { ENTRIES } from './catalog';"],
    ['src/dev/library/entries/Leak.ts', "import { fixture } from '../fixture';"],
    ['src/components/Fine.ts', "import { devices } from '../utils/devices';"],
    ['src/components/Fine.ts', "import { x } from './developer';"],
  ])('lets %s import %s', async (path, code) => {
    expect(await refusals(path, `${code}\nexport {};\n`)).toEqual([]);
  });
});

// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';

const ROOT = process.cwd();
const eslint = new ESLint({ cwd: ROOT });

async function refusals(path: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: resolve(ROOT, path) });
  return result!.messages
    .filter(
      (message) =>
        (message.ruleId ?? '').startsWith('smells/') ||
        message.ruleId === 'vue/no-restricted-class',
    )
    .map((message) => message.message);
}

function view(template: string, script = ''): string {
  return `<template>\n${template}\n</template>\n<script setup lang="ts">\n${script}\nexport {};\n</script>\n`;
}

function inTemplate(text: string): Promise<string[]> {
  return refusals('src/views/Page.vue', view(`<p>${text}</p>`));
}

beforeAll(async () => {
  await refusals('src/components/Fine.ts', 'export {};\n');
}, 60_000);

describe('each copy tell is refused in a template, and its clean twin passes', () => {
  it.each([
    ['an em dash', 'Tables — and chairs', /em dash/, 'Tables - and chairs'],
    ['three full stops', 'Saving...', /ellipsis/, 'Saving…'],
    ['"successfully"', 'Saved successfully', /successfully/, 'Saved'],
    ['an exclamation mark', 'Welcome back!', /exclamation/, 'Welcome back.'],
    ['an exclamation mark after a space', '{{ name }} !', /exclamation/, '{{ name }}.'],
    ['an emoji', 'Done 🚀', /emoji/, 'Done'],
    ['an arrow after the words', 'Open the market &rarr;', /arrow/, 'Open the market'],
    ['a hype word', 'A seamless setup', /hype word/, 'A setup in three steps'],
    ['a stock phrase', 'Unlock the power of markets', /stock phrase/, 'Open a market'],
    ['a chatbot leftover', 'I hope this helps', /leftover/, 'Pick a table'],
    ['"AI-powered"', 'AI-powered placement', /AI-powered/, 'Automatic placement'],
    ['"magic"', 'Magic placement', /magic/i, 'Automatic placement'],
    ['Markdown bold', 'Pick **one** table', /Markdown/, 'Pick one table'],
  ])('%s', async (_name, text, message, clean) => {
    const found = await inTemplate(text);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(message);
    expect(await inTemplate(clean)).toEqual([]);
  });

  it('refuses a heading hash opening the text', async () => {
    const found = await inTemplate('# Tables');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/Markdown/);
  });

  it.each([
    'delve into it',
    'a plethora of tables',
    'robust matching',
    'a cutting-edge map',
    'it showcases vendors',
  ])('refuses the hype in "%s"', async (text) => {
    expect(await inTemplate(text)).toHaveLength(1);
  });

  it.each([
    'say goodbye to spreadsheets',
    'learn more',
    'get started',
    'trusted by millions of vendors',
  ])('refuses the stock phrase "%s"', async (text) => {
    expect(await inTemplate(text)).toHaveLength(1);
  });

  it('passes a number word outside its stock phrase', async () => {
    expect(await inTemplate('Thousands separator')).toEqual([]);
  });

  it('refuses "in just a few clicks" as a stock phrase', async () => {
    const found = await inTemplate('Set up in just a few clicks');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/stock phrase/);
  });

  it.each(['certainly! here it is', 'As an AI I cannot', 'Lorem ipsum dolor', '[company name]'])(
    'refuses the leftover "%s"',
    async (text) => {
      expect((await inTemplate(text)).join('\n')).toMatch(/leftover/);
    },
  );
});

describe('the emoji tell', () => {
  it.each(['✨', '✦', '✧', '❇', '🇨🇦', '1️⃣'])('refuses %s', async (mark) => {
    const found = await inTemplate(`Placed ${mark}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/emoji/);
  });

  it.each(['© 2026', '®', '™', 'Placed ✓', 'Rated ★', 'Open ○'])('passes %s', async (text) => {
    expect(await inTemplate(text)).toEqual([]);
  });
});

describe('the clean twins of the other tells', () => {
  it('leaves a class and a test id holding a banned word alone', async () => {
    expect(
      await refusals(
        'src/views/Page.vue',
        view(
          '<p class="seamless" data-testid="magic-box" :class="{ robust: ok }" :data-testid="\'seamless\'">Fine</p>',
          'const ok = true;',
        ),
      ),
    ).toEqual([]);
  });

  it('leaves an import path, a regex literal, a spread and !== alone', async () => {
    expect(
      await refusals(
        'src/utils/fine.ts',
        [
          "import type { Seamless } from '../magic/seamless...x';",
          'export const pattern = /seamless\\.\\.\\./;',
          'export const join = (a: number[], b: number[]) => [...a, ...b];',
          'export const differs = (a: number, b: number) => a !== b;',
          "export const flag = '!important';",
          'export const keyed = { seamless: 1 };',
        ].join('\n'),
      ),
    ).toEqual([]);
  });
});

describe('the ellipsis tell reads every place a text sits', () => {
  it('refuses it in text, an attribute, an expression, a script string and a template literal', async () => {
    const cases = [
      view('<p>Saving...</p>'),
      view('<input placeholder="Search..." />'),
      view('<p>{{ ok ? "Saving..." : "Saved" }}</p>', 'const ok = true;'),
      view('<p>Fine</p>', "const label = 'Saving...';"),
      view('<p>Fine</p>', 'const label = `Saving...`;'),
    ];
    for (const code of cases) {
      const found = await refusals('src/views/Page.vue', code);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/ellipsis/);
    }
  });

  it('refuses it in an action attribute, which is copy', async () => {
    const found = await refusals(
      'src/views/Page.vue',
      view('<BarLedger action="Show these tables..." />'),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/ellipsis/);
  });

  it('refuses a script string in a .ts file', async () => {
    const found = await refusals('src/utils/label.ts', "export const label = 'Saving...';\n");
    expect(found).toHaveLength(1);
  });

  it('refuses the arrow after a RouterLink’s words', async () => {
    const found = await refusals(
      'src/views/Page.vue',
      view('<RouterLink to="/markets">All markets &rarr;</RouterLink>'),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/arrow/);
  });
});

describe('an exclamation mark straight after an interpolation', () => {
  it('is refused in a template and in a template literal', async () => {
    const inText = await refusals(
      'src/views/Page.vue',
      view('<p>Welcome, {{ name }}!</p>', "const name = 'Ada';"),
    );
    const inLiteral = await refusals(
      'src/utils/label.ts',
      'export const greet = (name: string) => `Welcome, ${name}!`;\n',
    );
    for (const found of [inText, inLiteral]) {
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(/exclamation/);
    }
  });
});

describe('where the copy rules apply', () => {
  const SMELL = view('<p>Saving...</p>');

  it('reaches the component library in src/dev/', async () => {
    expect(await refusals('src/dev/Library.vue', SMELL)).toHaveLength(1);
  });

  it('leaves a unit test and an E2E spec alone', async () => {
    expect(
      await refusals('src/__tests__/Copy.test.ts', "export const text = 'Saving...';\n"),
    ).toEqual([]);
    expect(await refusals('e2e/copy.spec.ts', "export const text = 'Saving...';\n")).toEqual([]);
  });

  it('passes a tell with a reasoned disable on its line', async () => {
    expect(
      await refusals(
        'src/utils/label.ts',
        "// eslint-disable-next-line smells/no-copy-tell -- the quoted vendor wrote this\nexport const label = 'Saving...';\n",
      ),
    ).toEqual([]);
  });

  it('passes a tell with a reasoned disable above its line in a template', async () => {
    expect(
      await refusals(
        'src/views/Page.vue',
        view(
          '<!-- eslint-disable-next-line smells/no-copy-tell -- the quoted vendor wrote this -->\n<p>Saving...</p>',
        ),
      ),
    ).toEqual([]);
  });

  it('passes a tell between a reasoned disable and its enable in a template, and refuses one after it', async () => {
    const found = await refusals(
      'src/views/Page.vue',
      view(
        '<!-- eslint-disable smells/no-copy-tell -- the quoted vendor wrote this -->\n<p\n  class="quote"\n>\n  Saving...\n</p>\n<!-- eslint-enable smells/no-copy-tell -->\n<p>Saved successfully</p>',
      ),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/successfully/);
  });
});

describe('the decorative icon and the eyebrow class', () => {
  it.each([
    "import IconSparkle from '@/components/icons/IconSparkle.vue';",
    "import IconSparkles from '@/components/icons/IconSparkles.vue';",
    "import IconMagic from './IconMagic.vue';",
    "import IconMagicWand from './IconMagicWand.vue';",
    "import IconWand from './IconWand';",
    "import IconAi from './IconAi.vue';",
    "import IconSparkle from '@/components/icons/iconsparkle.vue';",
  ])('refuses %s', async (line) => {
    const found = await refusals('src/views/Page.vue', view('<p>Fine</p>', line));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/No sparkle, magic, wand or AI icon/);
  });

  it('refuses a dynamic import of one', async () => {
    const found = await refusals(
      'src/utils/icon.ts',
      "export const icon = () => import('@/components/icons/IconSparkle.vue');\n",
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/No sparkle, magic, wand or AI icon/);
  });

  it('refuses a file named for such an icon', async () => {
    const found = await refusals('src/components/icons/IconSparkle.vue', view('<p>Fine</p>'));
    expect(found).toHaveLength(1);
  });

  it.each([
    "import IconCheck from '@/components/icons/IconCheck.vue';",
    "import IconStar from './IconStar.vue';",
    "import IconRobot from './IconRobot.vue';",
  ])('allows %s', async (line) => {
    expect(await refusals('src/views/Page.vue', view('<p>Fine</p>', line))).toEqual([]);
  });

  it.each([
    '<p class="eyebrow">Fine</p>',
    '<p class="title kicker">Fine</p>',
    '<p :class="[\'overline\']">Fine</p>',
    '<p :class="{ pretitle: ok }">Fine</p>',
  ])('refuses the eyebrow class in %s', async (template) => {
    expect(await refusals('src/views/Page.vue', view(template, 'const ok = true;'))).toHaveLength(
      1,
    );
  });

  it('allows a plain class', async () => {
    expect(await refusals('src/views/Page.vue', view('<p class="title">Fine</p>'))).toEqual([]);
  });
});

describe('Title Case that is not a proper name', () => {
  it('refuses a Title Case run in a heading', async () => {
    const found = await refusals('src/views/Page.vue', view('<h2>Tier Setup</h2>'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/"Tier Setup" is in Title Case/);
  });

  it('refuses a Title Case run in a script string and a template literal', async () => {
    const inString = await refusals('src/utils/label.ts', "export const label = 'Save Form';\n");
    expect(inString).toHaveLength(1);
    expect(inString[0]).toMatch(/"Save Form" is in Title Case/);
    expect(
      await refusals('src/utils/label.ts', 'export const label = `Save Form ${1}`;\n'),
    ).toHaveLength(1);
  });

  it('refuses a Title Case run in an attribute', async () => {
    expect(
      await refusals('src/views/Page.vue', view('<button aria-label="Delete Row">x</button>')),
    ).toHaveLength(1);
  });

  it('refuses a run that only shares a word with a proper name', async () => {
    expect(await inTemplate('Delete Row')).toHaveLength(1);
    expect(await inTemplate('Back to Market')).toHaveLength(1);
  });

  it('allows a proper name on the list, an acronym and sentence case', async () => {
    expect(await inTemplate('Back to Market Setup')).toEqual([]);
    expect(await inTemplate('Export PNG')).toEqual([]);
    expect(await inTemplate('Save the form')).toEqual([]);
  });

  it('reads a proper name split over lines as one run', async () => {
    expect(await inTemplate('Back to\n Market Setup')).toEqual([]);
  });

  it('leaves a Title Case run in src/dev/ and in a unit test alone', async () => {
    expect(await refusals('src/dev/Library.vue', view('<h2>Tier Setup</h2>'))).toEqual([]);
    expect(
      await refusals('src/__tests__/Copy.test.ts', "export const text = 'Save Form';\n"),
    ).toEqual([]);
  });

  it('passes a run with a reasoned disable on its line', async () => {
    expect(
      await refusals(
        'src/utils/label.ts',
        "// eslint-disable-next-line smells/sentence-case -- the vendor's own product name\nexport const label = 'Save Form';\n",
      ),
    ).toEqual([]);
  });

  it('passes a run with a reasoned disable above its line in a template', async () => {
    expect(
      await refusals(
        'src/views/Page.vue',
        view(
          "<!-- eslint-disable-next-line smells/sentence-case -- the vendor's own product name -->\n<h2>Tier Setup</h2>",
        ),
      ),
    ).toEqual([]);
  });

  it('passes a run between a reasoned disable and its enable in a template, and refuses one after it', async () => {
    const found = await refusals(
      'src/views/Page.vue',
      view(
        '<!-- eslint-disable smells/sentence-case -- the vendor\'s own product name -->\n<h2\n  class="name"\n>\n  Tier Setup\n</h2>\n<!-- eslint-enable smells/sentence-case -->\n<h2>Save Form</h2>',
      ),
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/"Save Form" is in Title Case/);
  });
});

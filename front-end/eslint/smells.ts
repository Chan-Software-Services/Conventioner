import { basename } from 'node:path';
import type { Rule } from 'eslint';
import { TELLS, TITLE_RUN } from './copyTells.ts';
import { PROPER_NAMES } from './properNames.ts';

interface Located {
  type: string;
  loc?: Rule.Node['loc'];
  parent?: Located | null;
}

interface TemplateText extends Located {
  value: string;
}

interface TemplateAttribute extends Located {
  directive: boolean;
  key: { name?: string | { name?: string }; argument?: { name?: string } | null };
  value: { type: string; value: string } | null;
}

interface ScriptLiteral extends Located {
  value?: unknown;
  regex?: unknown;
  bigint?: unknown;
}

interface ScriptTemplateElement extends Located {
  value: { cooked?: string | null };
}

interface ParserServices {
  defineTemplateBodyVisitor?: (
    templateVisitor: Record<string, (node: never) => void>,
    scriptVisitor?: Rule.RuleListener,
  ) => Rule.RuleListener;
}

const NON_COPY_ATTRIBUTES = new Set([
  'class',
  'id',
  'key',
  'ref',
  'is',
  'name',
  'type',
  'role',
  'for',
  'form',
  'href',
  'src',
  'to',
  'style',
  'slot',
  'lang',
  'autocomplete',
  'inputmode',
  'enterkeyhint',
  'pattern',
  'accept',
  'rel',
  'target',
  'method',
  'action',
  'tabindex',
  'xmlns',
  'viewBox',
  'd',
  'fill',
  'stroke',
]);

function isNonCopyAttribute(name: string): boolean {
  return NON_COPY_ATTRIBUTES.has(name) || name.startsWith('data-');
}

function attributeName(attribute: TemplateAttribute): string {
  const { key } = attribute;
  if (!attribute.directive) {
    return typeof key.name === 'string' ? key.name : (key.name?.name ?? '');
  }
  return key.argument?.name ?? '';
}

function isInNonCopyBinding(node: Located): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === 'VAttribute') {
      const attribute = current as TemplateAttribute;
      return attribute.directive && isNonCopyAttribute(attributeName(attribute));
    }
  }
  return false;
}

const MODULE_SOURCE_PARENTS = new Set([
  'ImportDeclaration',
  'ExportAllDeclaration',
  'ExportNamedDeclaration',
  'ImportExpression',
  'TSExternalModuleReference',
  'TSImportType',
]);

function isModuleSource(node: Located): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (MODULE_SOURCE_PARENTS.has(parent.type)) return true;
  return parent.type === 'TSLiteralType' && parent.parent?.type === 'TSImportType';
}

function isPlainKey(node: Located): boolean {
  const parent = node.parent as
    (Located & { key?: unknown; computed?: boolean }) | null | undefined;
  if (!parent) return false;
  const keyed = ['Property', 'MethodDefinition', 'PropertyDefinition', 'TSPropertySignature'];
  return keyed.includes(parent.type) && parent.key === node && !parent.computed;
}

function readCopy(context: Rule.RuleContext, read: (node: Located, text: string) => void) {
  const scriptVisitor: Rule.RuleListener = {
    Literal(node) {
      const literal = node as unknown as ScriptLiteral;
      if (typeof literal.value !== 'string') return;
      if (isModuleSource(literal) || isPlainKey(literal)) return;
      if (isInNonCopyBinding(literal)) return;
      read(literal, literal.value);
    },
    TemplateElement(node) {
      const element = node as unknown as ScriptTemplateElement;
      if (isInNonCopyBinding(element) || !element.value.cooked) return;
      read(element, element.value.cooked);
    },
  };

  const services = context.sourceCode.parserServices as ParserServices | undefined;
  if (!services?.defineTemplateBodyVisitor) return scriptVisitor;

  return services.defineTemplateBodyVisitor(
    {
      VText(node: TemplateText) {
        read(node, node.value);
      },
      VAttribute(node: TemplateAttribute) {
        if (node.directive || !node.value) return;
        if (isNonCopyAttribute(attributeName(node))) return;
        read(node.value as unknown as Located, node.value.value);
      },
      Literal: scriptVisitor.Literal as (node: never) => void,
      TemplateElement: scriptVisitor.TemplateElement as (node: never) => void,
    },
    scriptVisitor,
  );
}

export const noCopyTell: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { tell: '{{ message }}' },
    docs: {
      description:
        "Refuse the tells an AI's copy carries (docs/implementation/conventions/copy-carries-no-ai-tells.md).",
    },
  },
  create(context) {
    return readCopy(context, (node, text) => {
      if (!text || !node.loc) return;
      for (const tell of TELLS) {
        if (tell.pattern.test(text)) {
          context.report({ loc: node.loc, messageId: 'tell', data: { message: tell.message } });
        }
      }
    });
  },
};

const PROPER_RUNS = new Set(PROPER_NAMES.map((name) => name.run));

export const sentenceCase: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      titleCase:
        '"{{ run }}" is in Title Case: write it in sentence case, or add a proper name to front-end/eslint/properNames.ts.',
    },
    docs: {
      description:
        'Refuse a run of Title Case words that is not a proper name on the allow-list (docs/implementation/conventions/copy-carries-no-ai-tells.md).',
    },
  },
  create(context) {
    return readCopy(context, (node, text) => {
      if (!text || !node.loc) return;
      for (const match of text.matchAll(TITLE_RUN)) {
        const run = match[0].replace(/\s+/g, ' ');
        if (PROPER_RUNS.has(run)) continue;
        context.report({ loc: node.loc, messageId: 'titleCase', data: { run } });
      }
    });
  },
};

const DECORATIVE_ICON = /^icon(?:sparkles?|magic|magicwand|wand|ai)$/i;
const ICON_MESSAGE =
  "No sparkle, magic or wand icon: the app's icons draw an action or a state, never a feeling. See docs/implementation/conventions/copy-carries-no-ai-tells.md.";

function iconName(path: string): string {
  return basename(path.replace(/\\/g, '/')).replace(/\.(?:vue|ts|tsx|js|mjs)$/, '');
}

export const noDecorativeIcon: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { icon: ICON_MESSAGE },
    docs: {
      description: 'Refuse a sparkle, magic or wand icon.',
    },
  },
  create(context) {
    function check(node: Located, path: unknown): void {
      if (typeof path === 'string' && node.loc && DECORATIVE_ICON.test(iconName(path))) {
        context.report({ loc: node.loc, messageId: 'icon' });
      }
    }

    return {
      Program() {
        if (DECORATIVE_ICON.test(iconName(context.filename))) {
          context.report({ loc: { line: 1, column: 0 }, messageId: 'icon' });
        }
      },
      ImportDeclaration(node) {
        check(node as unknown as Located, node.source.value);
      },
      ImportExpression(node) {
        const source = node.source as unknown as ScriptLiteral;
        check(node as unknown as Located, source.value);
      },
    };
  },
};

export default {
  rules: {
    'no-copy-tell': noCopyTell,
    'sentence-case': sentenceCase,
    'no-decorative-icon': noDecorativeIcon,
  },
};

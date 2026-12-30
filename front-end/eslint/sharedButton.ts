import { relative, sep } from 'node:path';
import type { Rule } from 'eslint';
import { OWN_BUTTONS } from './ownButtons.ts';

type ClassList = string[];

type Expression =
  | { type: 'Literal'; value: unknown }
  | {
      type: 'TemplateLiteral';
      quasis: { value: { cooked?: string | null } }[];
      expressions: unknown[];
    }
  | { type: 'ArrayExpression'; elements: (Expression | null)[] }
  | { type: 'ConditionalExpression'; consequent: Expression; alternate: Expression }
  | { type: 'LogicalExpression'; operator: '&&' | '||' | '??'; left: Expression; right: Expression }
  | {
      type: 'TSAsExpression' | 'TSNonNullExpression' | 'TSSatisfiesExpression' | 'TSTypeAssertion';
      expression: Expression;
    };

type TemplateAttribute =
  | { directive: false; key: { name: string }; value: { value: string } | null }
  | {
      directive: true;
      key: { name: { name: string }; argument: { name?: string } | null };
      value: { expression: Expression | null } | null;
    };

export interface TemplateElement {
  rawName: string;
  startTag: { loc: NonNullable<Rule.Node['loc']>; attributes: TemplateAttribute[] };
}

interface ParserServices {
  defineTemplateBodyVisitor?: (
    templateVisitor: Record<string, (element: TemplateElement) => void>,
  ) => Rule.RuleListener;
}

const BASE = 'btn';
const INTENTS = ['btn--primary', 'btn--secondary', 'btn--destructive'];
const WHOLE_STYLES = ['quiet-sign', 'link-button', 'menu-row', 'tab', 'add-row'];
const BUTTON_INPUT_TYPES = ['button', 'submit', 'reset', 'image'];
const UNREADABLE: ClassList[] = [[]];

function wordsOf(text: string | null | undefined): string[] {
  return (text ?? '').split(/\s+/).filter(Boolean);
}

function everyPairing(one: ClassList[], other: ClassList[]): ClassList[] {
  return one.flatMap((first) => other.map((second) => [...first, ...second]));
}

function listsOnEachBranch(expression: Expression | null | undefined): ClassList[] {
  switch (expression?.type) {
    case 'Literal':
      return typeof expression.value === 'string' ? [wordsOf(expression.value)] : UNREADABLE;
    case 'TemplateLiteral':
      return expression.expressions.length
        ? UNREADABLE
        : [wordsOf(expression.quasis[0]?.value.cooked)];
    case 'ArrayExpression':
      return expression.elements.map(listsOnEachBranch).reduce(everyPairing, [[]]);
    case 'ConditionalExpression':
      return [
        ...listsOnEachBranch(expression.consequent),
        ...listsOnEachBranch(expression.alternate),
      ];
    case 'LogicalExpression':
      return [
        ...(expression.operator === '&&' ? [[]] : listsOnEachBranch(expression.left)),
        ...listsOnEachBranch(expression.right),
      ];
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return listsOnEachBranch(expression.expression);
    default:
      return UNREADABLE;
  }
}

function listsOfAttribute({ startTag }: TemplateElement, name: string): ClassList[] {
  return startTag.attributes
    .map((attribute) => {
      if (!attribute.directive) {
        return attribute.key.name === name ? [wordsOf(attribute.value?.value)] : UNREADABLE;
      }
      return attribute.key.name.name === 'bind' && attribute.key.argument?.name === name
        ? listsOnEachBranch(attribute.value?.expression)
        : UNREADABLE;
    })
    .reduce(everyPairing, [[]]);
}

function canBe(element: TemplateElement, attribute: string, values: string[]): boolean {
  return listsOfAttribute(element, attribute)
    .flat()
    .some((value) => values.includes(value));
}

function isButton(element: TemplateElement): boolean {
  return (
    element.rawName === 'button' ||
    canBe(element, 'role', ['button']) ||
    (element.rawName === 'input' && canBe(element, 'type', BUTTON_INPUT_TYPES)) ||
    (/^component$/i.test(element.rawName) && canBe(element, 'is', ['button']))
  );
}

export function classListsOfButton(element: TemplateElement): ClassList[] | null {
  return isButton(element) ? listsOfAttribute(element, 'class') : null;
}

function wearsAStyle(classes: ClassList, ownKinds: string[]): boolean {
  return (
    (classes.includes(BASE) && INTENTS.some((intent) => classes.includes(intent))) ||
    [...WHOLE_STYLES, ...ownKinds].some((style) => classes.includes(style))
  );
}

function ownKindsOf(context: Rule.RuleContext): string[] {
  const file = relative(context.cwd, context.filename).split(sep).join('/');
  return Object.keys(OWN_BUTTONS[file] ?? {});
}

const sharedStyle: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Refuse a button that wears none of the shared button styles' },
    schema: [],
    messages: {
      noSharedStyle:
        'This button wears no shared style ({{ classes }}): give it `.btn` with an intent, `.quiet-sign`, `.link-button`, `.menu-row`, `.tab` or `.add-row`. They are drawn at /dev/components/primitives; docs/implementation/conventions/every-button-wears-a-shared-style.md says when a kind of its own is right.',
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices as ParserServices;
    if (!services.defineTemplateBodyVisitor) return {};
    const ownKinds = ownKindsOf(context);
    return services.defineTemplateBodyVisitor({
      VElement(element) {
        const bare = classListsOfButton(element)?.find(
          (classes) => !wearsAStyle(classes, ownKinds),
        );
        if (!bare) return;
        context.report({
          loc: element.startTag.loc,
          messageId: 'noSharedStyle',
          data: { classes: bare.join(' ') || 'no class' },
        });
      },
    });
  },
};

export default { rules: { 'shared-style': sharedStyle } };

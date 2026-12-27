import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import postcss from 'postcss';
import { parse as parseSfc } from 'vue/compiler-sfc';

export function stylesOf(file: string): postcss.Root {
  const { descriptor } = parseSfc(
    readFileSync(resolvePath(process.cwd(), 'src/components', file), 'utf8'),
  );
  return postcss.parse(descriptor.styles.map((style) => style.content).join('\n'));
}

export const queryOf = (rule: postcss.Rule): string =>
  rule.parent?.type === 'atrule' ? (rule.parent as postcss.AtRule).params : '';

export function valueOf(
  root: postcss.Root,
  selector: string,
  property: string,
  query = '',
): string | null {
  let value: string | null = null;
  root.walkRules((rule) => {
    if (!rule.selectors.includes(selector) || queryOf(rule) !== query) return;
    rule.walkDecls(property, (decl) => {
      value = decl.value;
    });
  });
  return value;
}

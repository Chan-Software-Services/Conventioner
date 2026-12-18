import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

export const BASE_CSS = readFileSync(resolvePath(process.cwd(), 'src/assets/base.css'), 'utf8');

export function isColour(value: string): boolean {
  return /^(#|rgb|hsl)/i.test(value.trim());
}

const ALIAS_OF = /^var\(\s*(--[\w-]+)\s*\)$/;

export function parseTokens(css: string): {
  tokens: Record<string, string>;
  aliases: Record<string, string>;
} {
  const declared: Record<string, string> = {};
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, name, value] of withoutComments.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    declared[name] = value.trim();
  }
  const settle = (name: string, seen: string[] = []): string | undefined => {
    const value = declared[name];
    if (value === undefined || seen.includes(name)) return undefined;
    const target = value.match(ALIAS_OF)?.[1];
    return target ? settle(target, [...seen, name]) : value;
  };
  const tokens: Record<string, string> = {};
  const aliases: Record<string, string> = {};
  for (const name of Object.keys(declared)) {
    const value = settle(name);
    if (value === undefined || !isColour(value)) continue;
    tokens[name] = value;
    const target = declared[name]!.match(ALIAS_OF)?.[1];
    if (target) aliases[name] = target;
  }
  return { tokens, aliases };
}

export const BASE_TOKENS = parseTokens(BASE_CSS);

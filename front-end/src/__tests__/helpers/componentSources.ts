import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'vue/compiler-sfc';

export type TemplateNode = {
  tag?: string;
  loc: { source: string };
  content?: unknown;
  children?: TemplateNode[];
  props?: {
    name: string;
    value?: { content: string };
    arg?: { content?: string };
    exp?: { loc: { source: string } };
  }[];
};

export function sourceFiles(dir: string, extensions: readonly string[]): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return sourceFiles(full, extensions);
    return extensions.some((extension) => entry.endsWith(extension)) ? [full] : [];
  });
}

export const vueFiles = (dir: string): string[] => sourceFiles(dir, ['.vue']);

export function elementsOf(source: string): TemplateNode[] {
  const walk = (node: TemplateNode): TemplateNode[] => [
    ...(node.tag ? [node] : []),
    ...(node.children ?? []).flatMap(walk),
  ];
  const root = parse(source).descriptor.template?.ast as unknown as TemplateNode | undefined;
  return root ? walk(root) : [];
}

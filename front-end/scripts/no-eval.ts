import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const STRING_EVALUATION = /(?<![\w$.])(?:eval|Function)\s*\((?!\?)/g;

export interface Finding {
  file: string;
  excerpt: string;
}

export function findStringEvaluation(distDir: string): Finding[] {
  const assets = join(distDir, 'assets');
  return readdirSync(assets)
    .filter((file) => file.endsWith('.js'))
    .sort()
    .flatMap((file) => {
      const source = readFileSync(join(assets, file), 'utf8');
      return [...source.matchAll(STRING_EVALUATION)].map((match) => ({
        file: `assets/${file}`,
        excerpt: source.slice(Math.max(0, match.index - 40), match.index + 40).replace(/\s+/g, ' '),
      }));
    });
}

export function report(findings: Finding[]): { ok: boolean; lines: string[] } {
  if (findings.length === 0) return { ok: true, lines: ['No string is evaluated as script.'] };
  return {
    ok: false,
    lines: [
      'These calls evaluate a string as script, which the Content-Security-Policy refuses:',
      ...findings.map((finding) => `  ${finding.file}: ...${finding.excerpt}...`),
      'Find the dependency that ships it and resolve an ES build of it without the call, as ' +
        'vite.config.ts does for vuedraggable, or replace it.',
    ],
  };
}

if (import.meta.main) {
  const { ok, lines } = report(
    findStringEvaluation(fileURLToPath(new URL('../dist/', import.meta.url))),
  );
  for (const line of lines) (ok ? console.log : console.error)(line);
  process.exitCode = ok ? 0 : 1;
}

export type AddressPart =
  { kind: 'text'; text: string } | { kind: 'address'; local: string; domain: string };

const ADDRESS = /[^\s@,;():]+@[^\s@,;():]+\.[^\s@,;():]*[^\s@,;():.]/g;

export function addressParts(value: string): AddressPart[] {
  const parts: AddressPart[] = [];
  let at = 0;
  for (const match of value.matchAll(ADDRESS)) {
    const start = match.index ?? 0;
    if (start > at) parts.push({ kind: 'text', text: value.slice(at, start) });
    const split = match[0].indexOf('@');
    parts.push({ kind: 'address', local: match[0].slice(0, split), domain: match[0].slice(split) });
    at = start + match[0].length;
  }
  if (at < value.length) parts.push({ kind: 'text', text: value.slice(at) });
  return parts;
}

export function dotPieces(part: string): string[] {
  return part.split(/(?=\.)/).filter(Boolean);
}

export interface LineRun {
  text: string;
  held: boolean;
}

export function hyphenRuns(piece: string): LineRun[] {
  const runs: LineRun[] = [];
  let at = 0;
  for (const match of piece.matchAll(/-+[^-]?/g)) {
    const start = match.index ?? 0;
    if (start > at) runs.push({ text: piece.slice(at, start), held: false });
    runs.push({ text: match[0], held: true });
    at = start + match[0].length;
  }
  if (at < piece.length) runs.push({ text: piece.slice(at), held: false });
  return runs;
}

const HELD_ENDING = /-*[^.-]?\.(?:(?:ac|co|com|edu|gov|net|org)\.[a-z]{2}|[^.]+)$/i;

export function domainPieces(domain: string): LineRun[][] {
  const ending = HELD_ENDING.exec(domain)![0];
  const pieces = dotPieces(domain.slice(0, -ending.length)).map(hyphenRuns);
  pieces.at(-1)!.push({ text: ending, held: true });
  return pieces;
}

export function partsText(parts: readonly AddressPart[]): string {
  return parts
    .map((part) => (part.kind === 'text' ? part.text : part.local + part.domain))
    .join('');
}

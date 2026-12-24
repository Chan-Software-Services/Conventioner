export interface AnswerSegment {
  text: string;
  href?: string;
}

const ADDRESS = /https?:\/\/[^\s<>"]+/gi;

const TRAILING = /[.,;:!?'"]+$/;

function trimmed(found: string): string {
  let address = found;
  for (;;) {
    const before = address;
    address = address.replace(TRAILING, '');
    const opens = (address.match(/\(/g) ?? []).length;
    const closes = (address.match(/\)/g) ?? []).length;
    if (address.endsWith(')') && closes > opens) address = address.slice(0, -1);
    if (address === before) return address;
  }
}

function webAddress(text: string): string | undefined {
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function answerSegments(value: string): AnswerSegment[] {
  const segments: AnswerSegment[] = [];
  let from = 0;
  for (const match of value.matchAll(ADDRESS)) {
    const address = trimmed(match[0]);
    const href = webAddress(address);
    if (!href) continue;
    const at = match.index ?? 0;
    if (at > from) segments.push({ text: value.slice(from, at) });
    segments.push({ text: address, href });
    from = at + address.length;
  }
  if (from < value.length) segments.push({ text: value.slice(from) });
  return segments;
}

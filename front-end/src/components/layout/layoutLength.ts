export const MAX_LENGTH_CM = 1000;

export function lengthMmOf(typed: string): number | null {
  const text = String(typed).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const cm = Number(text);
  return cm <= MAX_LENGTH_CM ? Math.round(cm * 10) : null;
}

export const saidNoLength = (what: 'gap' | 'aisle' | 'spacer') =>
  `Type the ${what}'s width in centimetres, 0 to ${MAX_LENGTH_CM.toLocaleString('en')}.`;

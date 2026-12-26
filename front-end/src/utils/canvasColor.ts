export function canvasColor(value: string): string {
  const token = /^var\((--[\w-]+)\)$/.exec(value.trim());
  if (!token) return value;
  const resolved = getComputedStyle(document.documentElement).getPropertyValue(token[1]).trim();
  return resolved || value;
}

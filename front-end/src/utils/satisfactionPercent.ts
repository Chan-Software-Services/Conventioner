export function satisfactionPercent(score: number | null | undefined): string {
  if (score === null || score === undefined) return 'Not applicable';
  return `${Math.floor(score * 100 + 1e-9)}%`;
}

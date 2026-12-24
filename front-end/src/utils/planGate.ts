import type { EssentialFormOptions } from '@/assets/types/datatypes';

export function planOffersSomething(options: EssentialFormOptions): boolean {
  return (
    (options.dates?.length ?? 0) > 0 ||
    (options.tiers?.length ?? 0) > 0 ||
    (options.sections?.length ?? 0) >= 2 ||
    (options.tableTypes?.length ?? 0) >= 2
  );
}

export function planGateReason(options: EssentialFormOptions): string | null {
  if (planOffersSomething(options)) return null;

  const missing: string[] = [];
  if (!options.dates?.length) missing.push('dates');
  if (!options.tiers?.length) missing.push('tiers');
  if ((options.sections?.length ?? 0) < 2) missing.push('two or more sections');

  return `Add ${missing.join(', ')} above, and this form will have something to ask about.`;
}

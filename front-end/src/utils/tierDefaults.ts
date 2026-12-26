import type { TierObject } from '@/assets/types/datatypes';

export function buildDefaultTierObjects(names: string[]): TierObject[] {
  return names.map((name, index) => ({
    id: index + 1,
    name,
  }));
}

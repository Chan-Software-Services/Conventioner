import { randomInt } from 'node:crypto';

export function uniqueMarketName(prefix: string): string {
  return `${prefix} ${Date.now()}${randomInt(1000, 10000)}`;
}

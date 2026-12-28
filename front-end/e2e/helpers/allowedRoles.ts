import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export async function rolesNotAllowed(page: Page, testid: string): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .include(`[data-testid="${testid}"]`)
    .options({ runOnly: { type: 'rule', values: ['aria-allowed-role'] } })
    .analyze();
  return violations.flatMap((v) => v.nodes.map((node) => node.target.join(' ')));
}

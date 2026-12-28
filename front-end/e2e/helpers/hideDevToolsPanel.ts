import type { BrowserContext } from '@playwright/test';

export async function hideDevToolsPanel(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const inject = () => {
      const style = document.createElement('style');
      style.textContent = '#__vue-devtools-container__ { display: none !important; }';
      document.head.appendChild(style);
    };
    if (document.head) inject();
    else document.addEventListener('DOMContentLoaded', inject, { once: true });
  });
}

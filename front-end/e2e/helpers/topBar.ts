import type { Page } from '@playwright/test';

export const mainLinks = (page: Page) => page.getByRole('navigation', { name: 'Main' });

export const placeLink = (page: Page, name: string) => mainLinks(page).getByRole('link', { name });

import type { Page, TestInfo } from '@playwright/test';
import type { App, ComponentPublicInstance } from 'vue';
import { test, expect } from './fixtures';
import type { ThrownRecord } from './helpers/pagesThrew';
import { LoginPage } from './pages/LoginPage';

type RunningApp = App & { _instance: { proxy: ComponentPublicInstance } };
type AppRoot = Element & { __vue_app__: RunningApp };

const throwOutsideVue = (page: Page, words: string) =>
  page.evaluate((message) => {
    setTimeout(() => {
      throw new Error(message);
    });
  }, words);

test('what a signed-out page throws is kept, however it is thrown', async ({
  page,
  browser,
  whatThePagesThrew,
}) => {
  const newestThrown = () => whatThePagesThrew().threw.at(-1);
  const throwInAComponent = (words: string) =>
    page.evaluate((message) => {
      const { __vue_app__: app } = document.querySelector('#app') as AppRoot;
      setTimeout(() => {
        app._instance.proxy.$watch(
          () => {
            throw new Error(message);
          },
          () => {},
        );
      });
    }, words);

  const login = new LoginPage(page);
  await login.goto();
  await expect(login.loginForm).toBeVisible();
  await page.evaluate(() => console.error('fixture: plain words a page printed'));

  await throwInAComponent('fixture: thrown in a component');
  await expect.poll(newestThrown).toMatchObject({
    kind: 'uncaught',
    error: 'Error: fixture: thrown in a component',
    page: '/login',
  });
  await expect
    .poll(() => whatThePagesThrew().vue)
    .toEqual([expect.stringContaining('Unhandled error during execution of watcher getter')]);

  await page.evaluate(() => {
    const { __vue_app__: app } = document.querySelector('#app') as AppRoot;
    app.config.errorHandler = (error) => console.error(error);
  });
  await throwInAComponent('fixture: handed to the error handler');
  await expect.poll(newestThrown).toMatchObject({
    kind: 'logged',
    error: 'Error: fixture: handed to the error handler',
    page: '/login',
  });

  await throwOutsideVue(page, 'fixture: thrown outside Vue');
  await expect.poll(newestThrown).toMatchObject({
    kind: 'uncaught',
    error: 'Error: fixture: thrown outside Vue',
    page: '/login',
  });

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await secondPage.goto('/reset-password-request');
  await throwOutsideVue(secondPage, 'fixture: thrown in a second context');
  await expect.poll(newestThrown).toMatchObject({
    kind: 'uncaught',
    error: 'Error: fixture: thrown in a second context',
    page: '/reset-password-request',
  });
  await secondContext.close();

  expect(whatThePagesThrew().threw).toHaveLength(4);
});

test.describe('on the result of a test that does not ask for the record', () => {
  let ran: TestInfo;

  test.afterAll(() => {
    const attached = ran.attachments.find(({ name }) => name === 'what the pages threw');
    expect(attached, 'the record is attached to the result').toBeDefined();
    const record = JSON.parse(String(attached!.body)) as ThrownRecord;
    expect(record.threw).toContainEqual(
      expect.objectContaining({
        kind: 'caught',
        error: expect.stringContaining('The first navigation failed'),
        page: '/organizations/approval',
      }),
    );
    expect(record.threw.filter(({ kind }) => kind === 'uncaught')).toEqual([]);
    expect(record.network).toContainEqual(expect.stringContaining('ApprovalLinkView.vue'));
  });

  test('an error the app catches and prints is kept beside the request that failed', async ({
    page,
  }, testInfo) => {
    ran = testInfo;
    await page.route(/ApprovalLinkView\.vue/, (route) => route.abort());
    const printed = page.waitForEvent('console', (message) =>
      message.text().includes('The first navigation failed'),
    );

    await page.goto('/organizations/approval');

    await printed;
  });
});

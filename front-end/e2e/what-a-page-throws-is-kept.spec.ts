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

test.describe('errors that the spec throws on purpose', () => {
  test.use({
    mayThrow: {
      'the spec throws in and outside Vue': /fixture: thrown/,
      'the spec hands an error to the error handler': /fixture: handed to the error handler/,
    },
  });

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

test.describe('an error that no entry of mayThrow matches', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ mayThrow: { 'the spec allows another error': /fixture: allowed/ } });

  const ran: TestInfo[] = [];

  const throwOnTheLoginPage = async (page: Page, record: () => ThrownRecord) => {
    await new LoginPage(page).goto();
    await throwOutsideVue(page, 'fixture: nothing allows this');
    await expect.poll(() => record().threw).toHaveLength(1);
  };

  test('fails the test', async ({ page, whatThePagesThrew }, testInfo) => {
    test.fail();
    ran.push(testInfo);

    await throwOnTheLoginPage(page, whatThePagesThrew);
  });

  test('fails a test that fails of its own', async ({ page, whatThePagesThrew }, testInfo) => {
    test.fail();
    ran.push(testInfo);

    await throwOnTheLoginPage(page, whatThePagesThrew);
    throw new Error('fixture: the test fails of its own');
  });

  test('is named in both results, after the error a test already had', () => {
    const named = expect.stringMatching(
      /no mayThrow allows it:\nuncaught on \/login: Error: fixture: nothing allows this\n {4}at /,
    );
    const messages = ran.map(({ errors }) => errors.map(({ message }) => message));

    expect(messages).toEqual([
      [named],
      [expect.stringContaining('fixture: the test fails of its own'), named],
    ]);
  });
});

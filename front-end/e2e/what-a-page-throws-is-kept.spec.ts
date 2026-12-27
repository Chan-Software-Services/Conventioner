import type { App, ComponentPublicInstance } from 'vue';
import { test, expect } from './fixtures';

type RunningApp = App & { _instance: { proxy: ComponentPublicInstance } };
type AppRoot = Element & { __vue_app__: RunningApp };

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

  await page.goto('/login');
  await expect(page.getByTestId('login-form')).toBeVisible();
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

  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('fixture: thrown outside Vue');
    });
  });
  await expect.poll(newestThrown).toMatchObject({
    kind: 'uncaught',
    error: 'Error: fixture: thrown outside Vue',
    page: '/login',
  });

  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await secondPage.goto('/reset-password-request');
  await secondPage.evaluate(() => {
    setTimeout(() => {
      throw new Error('fixture: thrown in a second context');
    });
  });
  await expect.poll(newestThrown).toMatchObject({
    kind: 'uncaught',
    error: 'Error: fixture: thrown in a second context',
    page: '/reset-password-request',
  });
  await secondContext.close();

  expect(whatThePagesThrew().threw).toHaveLength(4);
});

test('an error the app catches and prints is kept beside the request that failed', async ({
  page,
  whatThePagesThrew,
}) => {
  await page.route(/ApprovalLinkView\.vue/, (route) => route.abort());
  await page.goto('/organizations/approval');

  await expect
    .poll(() => whatThePagesThrew().threw)
    .toContainEqual(
      expect.objectContaining({
        kind: 'caught',
        error: expect.stringContaining('The first navigation failed'),
        page: '/organizations/approval',
      }),
    );
  expect(whatThePagesThrew().threw.filter(({ kind }) => kind === 'uncaught')).toEqual([]);
  expect(whatThePagesThrew().network).toContainEqual(
    expect.stringContaining('ApprovalLinkView.vue'),
  );
});

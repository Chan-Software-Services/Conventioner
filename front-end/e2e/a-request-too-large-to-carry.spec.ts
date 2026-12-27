import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect } from './fixtures';

const TOO_LARGE = 'This was larger than the 4.5 MB one request can carry.';

let host: Server;
let hostOrigin = '';
const sent: string[] = [];

test.beforeAll(async () => {
  const appOrigin = new URL(String(test.info().project.use.baseURL)).origin;
  host = createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': appOrigin,
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }
    sent.push(String(req.method));
    req.resume();
    req.on('end', () => {
      res.writeHead(413, { 'Content-Type': 'text/plain' });
      res.end('Request Entity Too Large');
    });
  });
  await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve));
  hostOrigin = `http://127.0.0.1:${(host.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => host.close(resolve));
});

test.use({ bypassCSP: true });

test("a body over the host's 4.5 MB is refused as too large, before it is sent", async ({
  page,
}) => {
  await page.goto('/login');

  const said = await page.evaluate(async (url) => {
    const client = '/src/utils/api.ts';
    const { api, getApiErrorMessage } = await import(/* @vite-ignore */ client);
    try {
      await api.post(url, { csvContent: 'x'.repeat(4_600_000) });
      return 'answered';
    } catch (err) {
      return getApiErrorMessage(err, 'The request failed.');
    }
  }, `${hostOrigin}/markets/m/applications/import/inspect`);

  expect(said).toBe(TOO_LARGE);
  expect(sent, 'nothing the host would refuse is sent').toEqual([]);
});

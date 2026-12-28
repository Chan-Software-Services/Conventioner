import { type APIRequestContext, type Page, type Request, type Response } from '@playwright/test';
import { BACKEND_URL, TEST_USER, expect } from '../fixtures';
import { ManageMarketPage } from '../pages/ManageMarketPage';
import { OrganizationsPage } from '../pages/OrganizationsPage';
import { detectLayout, gates, minTargetAt, SPACE_SCALE, TYPE_SCALE } from './layoutDetectors';
import { mongoEval } from './mongo';
import { widths } from './phoneWindow';
import { seedApplicationWithStatus, seedPhaseMarket, transitionMarket } from './seedPhaseMarket';
import { loginViaApi } from './seeds';
import { uniqueMarketName } from './uniqueName';

export async function seedOnePersonMarket(request: APIRequestContext) {
  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const org = await request.post(`${BACKEND_URL}/organizations`, {
    data: { name: uniqueMarketName('Example One Person Org') },
  });
  expect(org.ok(), await org.text()).toBeTruthy();
  const orgId = (await org.json()).organization_id as string;
  const market = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    intakeMode: 'form',
    orgId,
  });
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, market.marketId, 'applications');
  for (let n = 1; n <= 5; n++) {
    seedApplicationWithStatus(market.marketId, 'open', `one-person-applicant-${n}@example.com`);
  }
  return { ...market, orgId };
}

export async function toTheMarket(page: Page, marketName: string) {
  await page.goto(`/markets?q=${encodeURIComponent(marketName)}`);
  await expect(page.getByTestId('market-card-manage-button')).toHaveCount(1);
}

export async function openManage(page: Page): Promise<ManageMarketPage> {
  await page.getByTestId('market-card-manage-button').click();
  const manage = new ManageMarketPage(page);
  await manage.waitForOverlay();
  return manage;
}

const QUIET_WITHIN_MS = 15_000;

async function quiet(out: Map<Request, number>, within: number): Promise<void> {
  let stillSince = Date.now();
  await expect
    .poll(
      () => {
        const now = Date.now();
        if (out.size > 0) stillSince = now;
        if (now - stillSince >= 750) return 'quiet';
        if (!out.size) return `the last request ended ${now - stillSince}ms ago`;
        const named = [...out].map(([request, sent]) => {
          const { pathname, search } = new URL(request.url());
          return `${request.method()} ${pathname}${search} for ${now - sent}ms`;
        });
        return `still open: ${named.join('; ')}`;
      },
      { message: 'the API went quiet', intervals: [100], timeout: within },
    )
    .toBe('quiet');
}

export async function requestsWhile(
  page: Page,
  ids: Record<string, string>,
  open: () => Promise<void>,
  { within = QUIET_WITHIN_MS }: { within?: number } = {},
): Promise<string[]> {
  const made: string[] = [];
  const out = new Map<Request, number>();
  const sent = (request: Request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/api/')) return;
    out.set(request, Date.now());
    let path = url.pathname;
    for (const [name, id] of Object.entries(ids)) path = path.replaceAll(id, `<${name}>`);
    made.push(`${request.method()} ${path}`);
  };
  const done = (request: Request) => {
    out.delete(request);
  };
  const arrived = (response: Response) => {
    const request = response.request();
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) out.clear();
  };
  page.on('request', sent);
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  page.on('response', arrived);
  try {
    await open();
    await quiet(out, within);
  } finally {
    page.off('request', sent);
    page.off('requestfinished', done);
    page.off('requestfailed', done);
    page.off('response', arrived);
  }
  return made.sort();
}

export interface ProfiledRead {
  op: string;
  filter: unknown;
}

export async function usersReadsWhile(act: () => Promise<void>): Promise<ProfiledRead[]> {
  try {
    mongoEval(
      'db.setProfilingLevel(0); db.system.profile.drop(); ' +
        'db.setProfilingLevel(2, { filter: { ns: db.getName() + ".users" } })',
    );
    await act();
    return JSON.parse(
      mongoEval(
        'EJSON.stringify(db.system.profile.find({ ns: db.getName() + ".users" }).toArray()' +
          '.map((entry) => ({ op: entry.op, filter: (entry.command || {}).filter ?? (entry.command || {}).q ?? null })))',
      ),
    ) as ProfiledRead[];
  } finally {
    profilerOff();
  }
}

function profilerOff(): void {
  mongoEval("db.setProfilingLevel(0, { filter: 'unset' }); db.system.profile.drop()");
}

export function readsMade(reads: ProfiledRead[]): ProfiledRead[] {
  return reads.filter((read) => read.op !== 'getmore');
}

export function idsNamed(read: ProfiledRead): { alone: string | null; batch: string[] } {
  const byId = (read.filter as { id?: unknown } | null)?.id;
  if (typeof byId === 'string') return { alone: byId, batch: [] };
  const batch = (byId as { $in?: unknown } | undefined)?.$in;
  return { alone: null, batch: Array.isArray(batch) ? (batch as string[]) : [] };
}

export async function expectLaidOut(page: Page, what: string): Promise<void> {
  const { width } = page.viewportSize()!;
  expect(await widths(page), `${what} keeps the window's width`).toEqual({
    layout: width,
    sideways: 0,
    zoom: 1,
  });
  const findings = await page.evaluate(detectLayout, {
    spaceScale: SPACE_SCALE,
    textScale: TYPE_SCALE,
    minTarget: minTargetAt(width),
  });
  expect(
    findings.filter((finding) => gates(finding, width)),
    `${what}: the layout detectors' gating findings`,
  ).toEqual([]);
}

export const PAGE = 50;

export async function openManageOrganization(
  page: Page,
  orgId: string,
  people: { admins: number; members: number },
): Promise<OrganizationsPage> {
  await page.goto(`/organizations?manage=${encodeURIComponent(orgId)}`);
  const orgs = new OrganizationsPage(page);
  await expect(orgs.manageWindow).toBeVisible();
  await expect(orgs.adminEmails).toHaveCount(Math.min(people.admins, PAGE));
  await expect(orgs.memberEmails).toHaveCount(Math.min(people.members, PAGE));
  return orgs;
}

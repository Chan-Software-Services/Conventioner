// @vitest-environment happy-dom
import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { enableAutoUnmount, flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';

import VendorPage from '@/views/VendorPage.vue';
import { useApplicationStore } from '@/stores/application';
import { IntakeMode, MarketPhase, type Application } from '@/assets/types/datatypes';
import {
  applicationSection,
  CHECK_IN_ENDED,
  CHECK_IN_NOT_YET,
  checkInSection,
  NO_TABLE_TODAY,
  scannedCodeRefusal,
  hasVendorPage,
  NO_APPLICATION_CLOSED,
  noVendorAtThisAddress,
  sharesVendorPage,
  statusHeadline,
  type VendorPageInfo,
  type VendorPageRead,
} from '@/utils/vendorPage';
import { EMPTY_ESSENTIAL_OPTIONS } from '@/utils/essentialFields';
import { calendarToday } from '@/utils/marketGuide';
import { normalizedDoorCode } from '@/utils/doorCode';
import { standsApart } from '@/utils/currentPlace';
import { api } from '@/utils/api';

const fetchVendorPage = vi.fn<(slug: string) => Promise<VendorPageRead>>();
vi.mock('@/utils/vendorPage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/vendorPage')>()),
  fetchVendorPage: (slug: string) => fetchVendorPage(slug),
}));

const fetchApplicantApplication = vi.fn();
const requestLoginCode = vi.fn();
const verifyLoginCode = vi.fn();
const saveApplicantApplication = vi.fn();
const resumeSignIn = vi.fn();
const endRememberedSignIn = vi.fn();
const checkInWithDoorCode = vi.fn();
const undoOwnCheckIn = vi.fn();
vi.mock('@/utils/applicantApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/applicantApi')>()),
  fetchApplicantApplication: (...args: unknown[]) => fetchApplicantApplication(...args),
  saveApplicantApplication: (...args: unknown[]) => saveApplicantApplication(...args),
  requestLoginCode: (...args: unknown[]) => requestLoginCode(...args),
  verifyLoginCode: (...args: unknown[]) => verifyLoginCode(...args),
  resumeSignIn: (...args: unknown[]) => resumeSignIn(...args),
  endRememberedSignIn: (...args: unknown[]) => endRememberedSignIn(...args),
  checkInWithDoorCode: (...args: unknown[]) => checkInWithDoorCode(...args),
  undoOwnCheckIn: (...args: unknown[]) => undoOwnCheckIn(...args),
}));

const fetchPublicApplicationForm = vi.fn();
vi.mock('@/utils/publicApplicationForm', () => ({
  fetchPublicApplicationForm: (slug: string) => fetchPublicApplicationForm(slug),
}));

const routing = vi.hoisted(() => {
  const at = { query: {} as Record<string, string> };
  return {
    at,
    route: null as unknown as { params: Record<string, string> },
    replace: vi.fn((to: { query: Record<string, string> }) => {
      at.query = to.query;
    }),
  };
});
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue');
  routing.route = reactive({
    name: 'vendor-page',
    params: { marketSlug: 'spring-market' } as Record<string, string>,
    get query() {
      return routing.at.query;
    },
    hash: '',
  });
  return {
    useRoute: () => routing.route,
    useRouter: () => ({ push: vi.fn(), replace: routing.replace }),
  };
});

const SESSION_KEY = 'conventioner.applicantSession';

enableAutoUnmount(afterEach);

function pageOf(overrides: Partial<VendorPageInfo> = {}): VendorPageRead {
  return {
    page: {
      marketName: 'Spring Market',
      intakeMode: IntakeMode.Form,
      phase: MarketPhase.Applications,
      takesApplications: true,
      resultsPublished: false,
      marketDates: ['2099-08-01'],
      ended: false,
      rememberUntil: '2099-08-01',
      mapOpen: false,
      look: null,
      ...overrides,
    },
    notFound: false,
    failed: false,
  };
}

const BUSINESS_NAME = {
  key: 'business_name',
  label: 'Business name',
  type: 'text',
  required: true,
  options: [],
  order: 0,
};

const NOT_FOUND: VendorPageRead = { page: null, notFound: true, failed: false };

function unauthorized(): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response = {
    data: { message: 'Sign in with a code.' },
    status: 401,
    statusText: 'UNAUTHORIZED',
    headers: {},
    config,
  };
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, {}, response);
}
const NEVER_ANSWERED: VendorPageRead = { page: null, notFound: false, failed: true };

function application(overrides: Partial<Application> = {}): Application {
  return {
    id: 'app-1',
    marketId: 'market-1',
    applicantEmail: 'vendor@example.com',
    formData: { essential_full_name: 'Riley Fixture' },
    status: 'open',
    applicationType: 'main',
    submittedAt: '2099-06-01T00:00:00+00:00',
    updatedAt: '2099-06-01T00:00:00+00:00',
    outcome: null,
    seats: [],
    vendorName: 'Riley Fixture',
    ...overrides,
  } as Application;
}

function signIn() {
  sessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      marketId: 'market-1',
      marketSlug: 'spring-market',
      applicantEmail: 'vendor@example.com',
      token: 'a-token',
    }),
  );
}

async function mountPage() {
  setActivePinia(createPinia());
  const wrapper = mount(VendorPage, { global: { stubs: { RouterLink: RouterLinkStub } } });
  await flushPromises();
  return wrapper;
}

const has = (wrapper: Awaited<ReturnType<typeof mountPage>>, testid: string) =>
  wrapper.find(`[data-testid="${testid}"]`).exists();

beforeEach(() => {
  sessionStorage.clear();
  routing.at.query = {};
  routing.route.params = { marketSlug: 'spring-market' };
  routing.replace.mockClear();
  checkInWithDoorCode.mockReset();
  undoOwnCheckIn.mockReset();
  requestLoginCode.mockReset();
  verifyLoginCode.mockReset();
  fetchVendorPage.mockReset();
  fetchApplicantApplication.mockReset();
  saveApplicantApplication.mockReset();
  resumeSignIn.mockReset();
  resumeSignIn.mockRejectedValue(unauthorized());
  endRememberedSignIn.mockReset();
  endRememberedSignIn.mockResolvedValue(undefined);
  fetchPublicApplicationForm.mockReset();
  fetchPublicApplicationForm.mockResolvedValue(formRead('version-1'));
});

function formRead(formVersion: string | null) {
  return {
    marketName: 'Spring Market',
    fields: [BUSINESS_NAME],
    essentialOptions: EMPTY_ESSENTIAL_OPTIONS,
    phaseLabel: 'Applications',
    isOpen: true,
    failed: false,
    notFound: false,
    formVersion,
  };
}

describe('what the application section shows (ADR 0022)', () => {
  const form = { intakeMode: IntakeMode.Form };
  it.each([
    ['taking, none yet', { ...form, takesApplications: true }, null, 'apply'],
    ['taking, applied', { ...form, takesApplications: true }, application(), 'edit'],
    ['stopped, applied', { ...form, takesApplications: false }, application(), 'answers'],
    ['stopped, none', { ...form, takesApplications: false }, null, 'closed'],
    [
      'a market that imports its vendors',
      { intakeMode: IntakeMode.Csv, takesApplications: false },
      application(),
      'none',
    ],
  ])('%s: %s', (_name, page, app, expected) => {
    expect(applicationSection(page, app)).toBe(expected);
  });
});

describe('whether a market has a vendor page, as the server decides (ADR 0022)', () => {
  const D = MarketPhase.Draft;
  const AP = MarketPhase.Applications;
  const AS = MarketPhase.Assignment;
  const MD = MarketPhase.MarketDays;
  const AR = MarketPhase.Archived;
  const ran = [D, AP, AS, MD, AR];
  const never = [D, AP, AS, AR];
  it.each([
    ['form, draft', IntakeMode.Form, D, false, [D], false, false],
    ['form, applications', IntakeMode.Form, AP, false, [D, AP], true, true],
    ['form, archived after it ran', IntakeMode.Form, AR, false, ran, true, true],
    ['form, archived without running', IntakeMode.Form, AR, false, never, true, false],
    ['csv, applications', IntakeMode.Csv, AP, false, [D, AP], false, false],
    ['csv, assignment', IntakeMode.Csv, AS, false, [D, AP, AS], false, false],
    ['csv, assignment, published', IntakeMode.Csv, AS, true, [D, AP, AS], true, true],
    ['csv, market days, never published', IntakeMode.Csv, MD, false, [D, MD], true, true],
    ['csv, archived after it ran', IntakeMode.Csv, AR, false, ran, true, true],
    ['csv, archived without running, published', IntakeMode.Csv, AR, true, never, true, false],
    ['csv, archived without running', IntakeMode.Csv, AR, false, never, false, false],
    ['csv, draft, published', IntakeMode.Csv, D, true, [D], false, false],
  ] as const)('%s', (_name, intakeMode, phase, resultsPublished, reached, has, shares) => {
    const market = { intakeMode, phase, resultsPublished, phasesReached: [...reached] };
    expect(hasVendorPage(market)).toBe(has);
    expect(sharesVendorPage(market)).toBe(shares);
  });
});

describe('the status a vendor reads', () => {
  it('reads Submitted until the results are out, whatever the review decided', () => {
    expect(statusHeadline(application({ outcome: null }))).toBe('Submitted');
  });

  it('reads the outcome once they are', () => {
    expect(statusHeadline(application({ outcome: 'has_a_table' }))).toBe('You have a table');
    expect(statusHeadline(application({ outcome: 'not_assigned' }))).toBe(
      'You did not get assigned',
    );
  });

  it('reads nothing without an application', () => {
    expect(statusHeadline(null)).toBeNull();
  });
});

describe('the page, signed out', () => {
  it('asks the server about the market rather than trusting the address', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    await mountPage();

    expect(fetchVendorPage).toHaveBeenCalledWith('spring-market');
  });

  it("shows the market's name and asks for an email address", async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-market-name"]').text()).toBe('Spring Market');
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(has(wrapper, 'vendor-page-sign-out-btn')).toBe(false);
  });

  it('reads as any page that is not there for a market without one', async () => {
    fetchVendorPage.mockResolvedValue(NOT_FOUND);
    const wrapper = await mountPage();

    expect(has(wrapper, 'page-not-found')).toBe(true);
    const text = wrapper.text().toLowerCase();
    expect(text).not.toContain('spring-market');
    expect(text).not.toContain('sign-in code');
  });

  it('never prints the slug back before it knows the market is real', async () => {
    fetchVendorPage.mockReturnValue(new Promise(() => {}));
    setActivePinia(createPinia());
    const wrapper = mount(VendorPage, { global: { stubs: { RouterLink: RouterLinkStub } } });

    expect(wrapper.text()).not.toContain('spring-market');
  });

  it('says the page could not be loaded when the request never answered, and tries again', async () => {
    fetchVendorPage.mockResolvedValue(NEVER_ANSWERED);
    const wrapper = await mountPage();

    expect(has(wrapper, 'page-not-found')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-load-failed"]').text()).toContain(
      'could not be loaded',
    );

    fetchVendorPage.mockResolvedValue(pageOf());
    await wrapper.get('[data-testid="vendor-page-retry-button"]').trigger('click');
    await flushPromises();

    expect(fetchVendorPage).toHaveBeenCalledTimes(2);
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
  });
});

describe('what the page tells the app bar', () => {
  const vendorPage = (marketSlug: string) =>
    standsApart({
      matched: [{ meta: { vendorFacing: true } }],
      params: { marketSlug },
    } as unknown as Parameters<typeof standsApart>[0]);

  it('says its slug answered "Page not found"', async () => {
    fetchVendorPage.mockResolvedValue(NOT_FOUND);
    const wrapper = await mountPage();

    expect(vendorPage('spring-market')).toBe(false);
    wrapper.unmount();
  });

  it('takes it back when it goes to another page, so that slug reads as a vendor page again', async () => {
    fetchVendorPage.mockResolvedValue(NOT_FOUND);
    const wrapper = await mountPage();

    routing.route.params = {};
    wrapper.unmount();

    expect(vendorPage('spring-market')).toBe(true);
  });

  it("takes it back on a move to another market's vendor page", async () => {
    fetchVendorPage.mockImplementation((slug) =>
      Promise.resolve(slug === 'spring-market' ? NOT_FOUND : pageOf({ marketName: 'Autumn Fair' })),
    );
    const wrapper = await mountPage();

    routing.route.params = { marketSlug: 'autumn-fair' };
    await flushPromises();

    expect(vendorPage('spring-market')).toBe(true);
    wrapper.unmount();
  });
});

describe("the market's dates and the way to its map (T469)", () => {
  const dates = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
    wrapper.get('[data-testid="vendor-page-dates"]');
  const mapLink = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
    wrapper.findComponent<typeof RouterLinkStub>('[data-testid="vendor-page-map-link"]');

  describe.each([
    ['signed out', () => {}],
    ['signed in', signIn],
  ])('%s', (_name, arrive) => {
    beforeEach(() => {
      arrive();
      fetchApplicantApplication.mockResolvedValue(application());
    });

    it("lists each of the market's dates in the long format, under its name", async () => {
      fetchVendorPage.mockResolvedValue(pageOf({ marketDates: ['2099-08-01', '2099-08-02'] }));
      const wrapper = await mountPage();

      expect(dates(wrapper).attributes('aria-label')).toBe('Market dates');
      expect(
        dates(wrapper)
          .findAll('li')
          .map((li) => li.text()),
      ).toEqual(['Saturday, August 1, 2099', 'Sunday, August 2, 2099']);
      const header = wrapper.get('header');
      expect(header.find('[data-testid="vendor-page-dates"]').exists()).toBe(true);
    });

    it('lists no dates for a market that has none', async () => {
      fetchVendorPage.mockResolvedValue(pageOf({ marketDates: [] }));
      const wrapper = await mountPage();

      expect(has(wrapper, 'vendor-page-market-name')).toBe(true);
      expect(has(wrapper, 'vendor-page-dates')).toBe(false);
    });

    it('links "See the market map" to the market\'s own address while the map is open', async () => {
      fetchVendorPage.mockResolvedValue(pageOf({ mapOpen: true }));
      const wrapper = await mountPage();

      expect(mapLink(wrapper).text()).toBe('See the market map');
      expect(mapLink(wrapper).props('to')).toBe('/spring-market');
    });

    it('has no map link while the map is not open', async () => {
      fetchVendorPage.mockResolvedValue(pageOf({ mapOpen: false }));
      const wrapper = await mountPage();

      expect(has(wrapper, 'vendor-page-dates')).toBe(true);
      expect(has(wrapper, 'vendor-page-map-link')).toBe(false);
    });
  });
});

describe('signing in', () => {
  it("reads the vendor's own page as soon as the code is right", async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-token',
    });
    fetchApplicantApplication.mockResolvedValue(application());
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
    await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    await wrapper.get('[data-testid="vendor-sign-in-code-input"]').setValue('123456');
    await wrapper.get('[data-testid="vendor-sign-in-code-step"]').trigger('submit');
    await flushPromises();

    expect(fetchApplicantApplication).toHaveBeenCalledWith('spring-market', 'a-token');
    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('Submitted');
    expect(has(wrapper, 'vendor-page-info')).toBe(false);
  });
});

function codeRefused(codeState: 'retry' | 'spent', message: string) {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  return new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config, null, {
    status: 401,
    statusText: 'UNAUTHORIZED',
    data: { message, codeState },
    headers: {},
    config,
  });
}

const RETRY = "That code isn't right. Check you typed the newest code and try again.";
const SPENT = 'That code no longer works. Send yourself a new code.';

describe('a code that does not pass (T191 F22)', () => {
  async function atTheCodeStep() {
    fetchVendorPage.mockResolvedValue(pageOf());
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    const wrapper = await mountPage();
    await wrapper.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
    await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    return wrapper;
  }

  async function enter(wrapper: Awaited<ReturnType<typeof mountPage>>, code: string) {
    await wrapper.get('[data-testid="vendor-sign-in-code-input"]').setValue(code);
    await wrapper.get('[data-testid="vendor-sign-in-code-step"]').trigger('submit');
    await flushPromises();
  }

  it('says only the newest code works, before any is typed', async () => {
    const wrapper = await atTheCodeStep();

    expect(wrapper.get('[data-testid="vendor-sign-in-code-step"]').text()).toContain(
      "We've sent a code to vendor@example.com. Only the newest one works.",
    );
  });

  it('clears the field and keeps it focused to try again, saying the code is not right', async () => {
    const wrapper = await atTheCodeStep();
    verifyLoginCode.mockRejectedValue(codeRefused('retry', RETRY));
    document.body.append(wrapper.element);

    await enter(wrapper, '000000');

    const field = wrapper.get('[data-testid="vendor-sign-in-code-input"]');
    expect(wrapper.get('[data-testid="vendor-sign-in-error"]').text()).toBe(RETRY);
    expect((field.element as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(field.element);
    expect(has(wrapper, 'vendor-sign-in-verify-btn')).toBe(true);
    wrapper.unmount();
  });

  it('offers only "Send a new code" once the code no longer works, after its wait', async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await atTheCodeStep();
      verifyLoginCode.mockRejectedValue(codeRefused('spent', SPENT));

      await enter(wrapper, '000005');

      expect(wrapper.get('[data-testid="vendor-sign-in-error"]').text()).toBe(SPENT);
      expect(has(wrapper, 'vendor-sign-in-code-input')).toBe(false);
      expect(has(wrapper, 'vendor-sign-in-verify-btn')).toBe(false);
      expect(has(wrapper, 'vendor-sign-in-resend-btn')).toBe(false);
      const send = wrapper.get('[data-testid="vendor-sign-in-send-new-code-btn"]');
      expect(send.classes()).toContain('btn--primary');
      expect(send.attributes('disabled')).toBeDefined();
      expect(send.text()).toMatch(/^Send a new code in \d+s$/);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(send.attributes('disabled')).toBeUndefined();
      expect(send.text()).toBe('Send a new code');

      await send.trigger('click');
      await flushPromises();

      expect(requestLoginCode).toHaveBeenCalledTimes(2);
      expect(has(wrapper, 'vendor-sign-in-error')).toBe(false);
      expect(has(wrapper, 'vendor-sign-in-code-input')).toBe(true);
      expect(has(wrapper, 'vendor-sign-in-verify-btn')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the field for a refusal that says nothing of the code, such as too many tries', async () => {
    const wrapper = await atTheCodeStep();
    const config = { headers: {} } as InternalAxiosRequestConfig;
    const tooMany = 'Too many sign-in attempts. Please try again in 15 minutes.';
    verifyLoginCode.mockRejectedValue(
      new AxiosError('429', 'ERR_BAD_REQUEST', config, null, {
        status: 429,
        statusText: 'TOO MANY REQUESTS',
        data: { message: tooMany },
        headers: {},
        config,
      }),
    );

    await enter(wrapper, '123456');

    expect(wrapper.get('[data-testid="vendor-sign-in-error"]').text()).toBe(tooMany);
    expect(has(wrapper, 'vendor-sign-in-code-input')).toBe(true);
  });
});

describe('the page, signed in', () => {
  beforeEach(signIn);

  it('reads Submitted, their answers and Edit while the market takes applications', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(application());
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('Submitted');
    expect(wrapper.get('[data-testid="vendor-page-submitted-at"]').text()).toBe(
      'Submitted Jun 1, 2099',
    );
    expect(has(wrapper, 'vendor-page-answers')).toBe(true);
    expect(has(wrapper, 'vendor-page-edit-btn')).toBe(true);
    expect(wrapper.get('[data-testid="vendor-page-signed-in-as"]').text()).toBe(
      'Signed in as Riley Fixture (vendor@example.com)',
    );
  });

  it('offers Apply to a vendor who has not applied while the market takes applications', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();

    expect(has(wrapper, 'vendor-page-apply-btn')).toBe(true);
    expect(has(wrapper, 'vendor-page-status')).toBe(false);
  });

  it('shows the answers read-only once the market stops taking applications', async () => {
    fetchVendorPage.mockResolvedValue(
      pageOf({ phase: MarketPhase.Assignment, takesApplications: false }),
    );
    fetchApplicantApplication.mockResolvedValue(application());
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('Submitted');
    expect(has(wrapper, 'vendor-page-answers')).toBe(true);
    expect(has(wrapper, 'vendor-page-edit-btn')).toBe(false);
    expect(has(wrapper, 'apply-form')).toBe(false);
  });

  it('says so to a vendor with no application at a market no longer taking any', async () => {
    fetchVendorPage.mockResolvedValue(pageOf({ takesApplications: false }));
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-info"]').text()).toBe(NO_APPLICATION_CLOSED);
  });

  it('reads the result and each seat once the results are out', async () => {
    fetchVendorPage.mockResolvedValue(
      pageOf({ phase: MarketPhase.Assignment, takesApplications: false, resultsPublished: true }),
    );
    fetchApplicantApplication.mockResolvedValue(
      application({
        outcome: 'has_a_table',
        seats: [
          {
            date: '2099-08-01',
            tableCode: 'A 1',
            tableChoice: 'Full Table',
            section: 'A',
            location: 'North Wing',
            checkedInAt: null,
          },
        ],
      }),
    );
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('You have a table');
    expect(wrapper.get('[data-testid="vendor-page-seats"]').text()).toContain('North Wing');
  });

  it('is asked for an email address again after Sign out', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(application());
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');
    await flushPromises();

    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    expect(useApplicationStore().application).toBeNull();
  });

  it('asks for sign-in again when the sign-in has ended', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockRejectedValue({ response: { status: 401 } });
    const wrapper = await mountPage();

    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(wrapper.get('[data-testid="vendor-sign-in-error"]').text()).toContain('expired');
  });

  it('says the page could not be loaded when their own read never answered', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockRejectedValue(new Error('Network Error'));
    const wrapper = await mountPage();

    expect(has(wrapper, 'vendor-page-load-failed')).toBe(true);
    expect(has(wrapper, 'vendor-page-info')).toBe(false);
  });
});

function refusal(status: number, error: string, code?: string): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const data = code === undefined ? { error } : { error, code };
  const response = { data, status, statusText: '', headers: {}, config };
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, {}, response);
}

describe("a Google Form market's page (ADR 0022)", () => {
  beforeEach(signIn);

  const imported = () =>
    pageOf({
      intakeMode: IntakeMode.Csv,
      phase: MarketPhase.Assignment,
      takesApplications: false,
      resultsPublished: true,
    });
  const SEAT = {
    date: '2099-08-01',
    tableCode: 'A 1',
    tableChoice: 'Full Table',
    section: 'A',
    location: 'North Wing',
    checkedInAt: null,
  };

  it('reads an imported vendor their table, and no application', async () => {
    fetchVendorPage.mockResolvedValue(imported());
    fetchApplicantApplication.mockResolvedValue(
      application({ formData: undefined, outcome: 'has_a_table', seats: [SEAT] }),
    );
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('You have a table');
    expect(wrapper.get('[data-testid="vendor-page-seats"]').text()).toContain('North Wing');
    expect(has(wrapper, 'vendor-page-answers')).toBe(false);
    expect(has(wrapper, 'vendor-page-apply-btn')).toBe(false);
    expect(has(wrapper, 'vendor-page-info')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).not.toContain('Submitted');
    expect(fetchPublicApplicationForm).not.toHaveBeenCalled();
  });

  it('reads one without a seat that they did not get assigned', async () => {
    fetchVendorPage.mockResolvedValue(imported());
    fetchApplicantApplication.mockResolvedValue(
      application({ formData: undefined, outcome: 'not_assigned' }),
    );
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain(
      'You did not get assigned',
    );
  });

  it('tells an address with no vendor there to use the one their form response gave', async () => {
    fetchVendorPage.mockResolvedValue(imported());
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-no-vendor"]').text()).toBe(
      "There's no application from this address at Spring Market. Use the address you gave on the market's form, or ask the organizer.",
    );
    expect(wrapper.get('[data-testid="vendor-page-no-vendor"]').text()).toBe(
      noVendorAtThisAddress('Spring Market'),
    );
    expect(has(wrapper, 'vendor-page-status')).toBe(false);
    expect(has(wrapper, 'vendor-page-sign-out-btn')).toBe(true);
  });

  it('never says it on a market whose vendors apply on its page', async () => {
    fetchVendorPage.mockResolvedValue(pageOf({ takesApplications: false }));
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();

    expect(has(wrapper, 'vendor-page-no-vendor')).toBe(false);
  });
});

const AFTER_SIGN_IN = 'Your session has expired. Sign in again, and your answers will be saved.';

async function signInWithACode(
  wrapper: Awaited<ReturnType<typeof mountPage>>,
  email = 'vendor@example.com',
) {
  await wrapper.get('[data-testid="vendor-sign-in-email-input"]').setValue(email);
  await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
  await flushPromises();
  await wrapper.get('[data-testid="vendor-sign-in-code-input"]').setValue('123456');
  await wrapper.get('[data-testid="vendor-sign-in-code-step"]').trigger('submit');
  await flushPromises();
}

describe('applying and editing on the page', () => {
  beforeEach(signIn);

  it('opens the form in place on Apply, saves it, and reads Submitted with the answers', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    const saved = application({
      formData: { essential_full_name: 'Ada Newcomer', business_name: 'Newcomer Prints' },
      vendorName: 'Ada Newcomer',
    });
    saveApplicantApplication.mockResolvedValue(saved);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    expect(has(wrapper, 'apply-form')).toBe(true);
    expect(has(wrapper, 'vendor-page-info')).toBe(false);

    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('Newcomer Prints');
    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(saveApplicantApplication).toHaveBeenCalledWith(
      'spring-market',
      'a-token',
      expect.objectContaining({
        essential_full_name: 'Ada Newcomer',
        business_name: 'Newcomer Prints',
      }),
      'version-1',
    );
    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('Submitted');
    expect(wrapper.get('[data-testid="vendor-page-answer-business_name"]').text()).toContain(
      'Newcomer Prints',
    );
    expect(has(wrapper, 'vendor-page-edit-btn')).toBe(true);
  });

  it('saves nothing while a required answer is missing, and says which', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(saveApplicantApplication).not.toHaveBeenCalled();
    expect(wrapper.get('[data-testid="apply-form"]').text()).toContain('Business name');
    expect(wrapper.text()).toContain('is required');
  });

  it('opens Edit on the answers the vendor saved (bug 21), and changes them', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(
      application({
        formData: { essential_full_name: 'Riley Fixture', business_name: 'Fixture Ceramics' },
      }),
    );
    saveApplicantApplication.mockImplementation(
      async (_slug: string, _token: string, formData: Record<string, unknown>) =>
        application({ formData }),
    );
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-edit-btn"]').trigger('click');
    const name = wrapper.get<HTMLInputElement>('[data-testid="apply-essential-full-name-input"]');
    const business = wrapper.get<HTMLInputElement>('[data-testid="apply-input-business_name"]');
    expect(name.element.value).toBe('Riley Fixture');
    expect(business.element.value).toBe('Fixture Ceramics');

    await business.setValue('Fixture Pottery');
    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(saveApplicantApplication).toHaveBeenCalledWith(
      'spring-market',
      'a-token',
      expect.objectContaining({ business_name: 'Fixture Pottery' }),
      'version-1',
    );
    expect(wrapper.get('[data-testid="vendor-page-answer-business_name"]').text()).toContain(
      'Fixture Pottery',
    );
  });

  describe('a one-choice answer the form no longer offers', () => {
    const sells = (required: boolean) => ({
      key: 'sells',
      label: 'What do you sell?',
      type: 'select',
      required,
      options: ['Prints', 'Stickers'],
      order: 1,
    });
    async function editWithAStaleAnswer(required: boolean) {
      fetchPublicApplicationForm.mockResolvedValue({
        marketName: 'Spring Market',
        fields: [BUSINESS_NAME, sells(required)],
        essentialOptions: EMPTY_ESSENTIAL_OPTIONS,
        phaseLabel: 'Applications',
        isOpen: true,
        failed: false,
        notFound: false,
      });
      fetchVendorPage.mockResolvedValue(pageOf());
      fetchApplicantApplication.mockResolvedValue(
        application({
          formData: {
            essential_full_name: 'Riley Fixture',
            business_name: 'Fixture Ceramics',
            sells: 'Candles',
          },
        }),
      );
      saveApplicantApplication.mockImplementation(
        async (_slug: string, _token: string, formData: Record<string, unknown>) =>
          application({ formData }),
      );
      const wrapper = await mountPage();
      await wrapper.get('[data-testid="vendor-page-edit-btn"]').trigger('click');
      await wrapper.get('[data-testid="apply-form"]').trigger('submit');
      await flushPromises();
      return wrapper;
    }

    it('is sent unanswered on an optional question, so the server takes the rest', async () => {
      await editWithAStaleAnswer(false);

      expect(saveApplicantApplication).toHaveBeenCalledTimes(1);
      const sent = saveApplicantApplication.mock.calls[0][2] as Record<string, unknown>;
      expect(sent.sells).toBe('');
      expect(sent.business_name).toBe('Fixture Ceramics');
    });

    it('is still refused on a required question, which says so', async () => {
      const wrapper = await editWithAStaleAnswer(true);

      expect(saveApplicantApplication).not.toHaveBeenCalled();
      expect(wrapper.get('[data-testid="apply-form"]').text()).toContain(
        '"What do you sell?" is required.',
      );
    });
  });

  it('leaves the saved answers as they were on Cancel', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(
      application({
        formData: { essential_full_name: 'Riley Fixture', business_name: 'Fixture Ceramics' },
      }),
    );
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-edit-btn"]').trigger('click');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('Never saved');
    await wrapper.get('[data-testid="apply-cancel-button"]').trigger('click');

    expect(saveApplicantApplication).not.toHaveBeenCalled();
    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-answer-business_name"]').text()).toContain(
      'Fixture Ceramics',
    );

    await wrapper.get('[data-testid="vendor-page-edit-btn"]').trigger('click');
    expect(
      wrapper.get<HTMLInputElement>('[data-testid="apply-input-business_name"]').element.value,
    ).toBe('Fixture Ceramics');
  });

  it("shows a refused save's message in the section and keeps what was typed", async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockRejectedValue(
      refusal(403, 'Applications are no longer open for this market.'),
    );
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('Newcomer Prints');
    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(wrapper.get('[data-testid="apply-error"]').text()).toBe(
      'Applications are no longer open for this market.',
    );
    expect(
      wrapper.get<HTMLInputElement>('[data-testid="apply-input-business_name"]').element.value,
    ).toBe('Newcomer Prints');
    expect(
      wrapper.get<HTMLInputElement>('[data-testid="apply-essential-full-name-input"]').element
        .value,
    ).toBe('Ada Newcomer');
    expect(has(wrapper, 'vendor-page-status')).toBe(false);
  });

  it('says a save was refused when the server gave no reason', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockRejectedValue(refusal(409, ''));
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('Newcomer Prints');
    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(wrapper.get('[data-testid="apply-error"]').text()).toBe(
      'Your application could not be saved. Please try again.',
    );
  });

  it('asks for sign-in again when the sign-in ended before the save, and sends it after', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockRejectedValueOnce(refusal(401, ''));
    saveApplicantApplication.mockImplementation(
      async (_slug: string, _token: string, formData: Record<string, unknown>) =>
        application({ formData, vendorName: 'Ada Newcomer' }),
    );
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-new-token',
    });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('Newcomer Prints');
    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(wrapper.get('[data-testid="vendor-sign-in-error"]').text()).toBe(AFTER_SIGN_IN);

    await signInWithACode(wrapper);

    expect(saveApplicantApplication).toHaveBeenCalledTimes(2);
    expect(saveApplicantApplication).toHaveBeenLastCalledWith(
      'spring-market',
      'a-new-token',
      expect.objectContaining({
        essential_full_name: 'Ada Newcomer',
        business_name: 'Newcomer Prints',
      }),
      'version-1',
    );
    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-answers"]').text()).toContain('Newcomer Prints');
    expect(keptDraft()).toBeNull();
  });

  it('says so when the market asks nothing yet', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    fetchPublicApplicationForm.mockResolvedValue({
      marketName: 'Spring Market',
      fields: [],
      essentialOptions: EMPTY_ESSENTIAL_OPTIONS,
      phaseLabel: 'Applications',
      isOpen: true,
      failed: false,
      notFound: false,
    });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');

    expect(wrapper.get('[data-testid="apply-no-form"]').text()).toContain(
      'does not have an application form yet',
    );
    expect(has(wrapper, 'apply-submit-button')).toBe(false);
  });
});

const DRAFT_KEY = 'conventioner.applicationDraft';
const RESTORED = 'Your unsaved answers are back. They reach the market when you save.';

function keptDraft(): Record<string, unknown> | null {
  return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as Record<string, unknown> | null;
}

function keepDraftFor(
  formData: Record<string, unknown>,
  {
    marketSlug = 'spring-market',
    applicantEmail = 'vendor@example.com',
    saveAfterSignIn = false,
    formVersion = undefined as string | null | undefined,
  } = {},
) {
  sessionStorage.setItem(
    DRAFT_KEY,
    JSON.stringify({ marketSlug, applicantEmail, formData, saveAfterSignIn, formVersion }),
  );
}

const valueOf = (wrapper: Awaited<ReturnType<typeof mountPage>>, testid: string) =>
  wrapper.get<HTMLInputElement>(`[data-testid="${testid}"]`).element.value;

describe('answers typed and not saved survive a reload (T271)', () => {
  beforeEach(signIn);

  it('keeps them in the tab as they are typed, and lets them go when they match again', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    expect(keptDraft()).toBeNull();

    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('Newcomer Prints');
    await flushPromises();
    expect(keptDraft()).toEqual({
      marketSlug: 'spring-market',
      applicantEmail: 'vendor@example.com',
      formData: expect.objectContaining({
        essential_full_name: 'Ada Newcomer',
        business_name: 'Newcomer Prints',
      }),
      saveAfterSignIn: false,
      formVersion: null,
    });

    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('');
    await flushPromises();
    expect(keptDraft()).toBeNull();
  });

  it('reopens Apply by itself on them after a reload, saying they are back', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    const first = await mountPage();
    await first.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    await first.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
    await first.get('[data-testid="apply-input-business_name"]').setValue('Newcomer Prints');
    await flushPromises();
    first.unmount();

    const wrapper = await mountPage();

    expect(has(wrapper, 'apply-form')).toBe(true);
    expect(has(wrapper, 'vendor-page-info')).toBe(false);
    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('Ada Newcomer');
    expect(valueOf(wrapper, 'apply-input-business_name')).toBe('Newcomer Prints');
    expect(wrapper.get('[data-testid="apply-draft-restored"]').text()).toBe(RESTORED);
  });

  it('reopens Edit on the change over the saved answers, the rest as saved', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(
      application({
        formData: { essential_full_name: 'Riley Fixture', business_name: 'Fixture Ceramics' },
      }),
    );
    keepDraftFor({ essential_full_name: 'Riley Fixture', business_name: 'Fixture Pottery' });

    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-page-form"] h2').text()).toBe('Edit your answers');
    expect(valueOf(wrapper, 'apply-input-business_name')).toBe('Fixture Pottery');
    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('Riley Fixture');
    expect(wrapper.get('[data-testid="apply-draft-restored"]').text()).toBe(RESTORED);
  });

  it('never shows the note on a form opened with nothing kept', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');

    expect(has(wrapper, 'apply-form')).toBe(true);
    expect(has(wrapper, 'apply-draft-restored')).toBe(false);
  });

  it('lets them go once the server takes the save', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockImplementation(
      async (_slug: string, _token: string, formData: Record<string, unknown>) =>
        application({ formData }),
    );
    keepDraftFor({ essential_full_name: 'Ada Newcomer', business_name: 'Newcomer Prints' });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(keptDraft()).toBeNull();
  });

  it('keeps them through a save the server refuses', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockRejectedValue(refusal(409, ''));
    keepDraftFor({ essential_full_name: 'Ada Newcomer', business_name: 'Newcomer Prints' });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(has(wrapper, 'apply-error')).toBe(true);
    expect(keptDraft()).not.toBeNull();
  });

  it('lets them go on Cancel, and Apply opens empty', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    keepDraftFor({ essential_full_name: 'Ada Newcomer' });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="apply-cancel-button"]').trigger('click');
    expect(keptDraft()).toBeNull();
    expect(has(wrapper, 'apply-form')).toBe(false);

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('');
    expect(has(wrapper, 'apply-draft-restored')).toBe(false);
  });

  it('lets them go on Sign out before its request, even one that never answers', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    keepDraftFor({ essential_full_name: 'Ada Newcomer' });
    let draftAtRequest: unknown = 'not asked';
    endRememberedSignIn.mockImplementation(async () => {
      draftAtRequest = keptDraft();
      throw new Error('Network Error');
    });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');
    await flushPromises();

    expect(draftAtRequest).toBeNull();
    expect(keptDraft()).toBeNull();
    expect(has(wrapper, 'vendor-page-sign-out-error')).toBe(true);
  });

  it('lets them go when the same tab signs in to their market as another address', async () => {
    sessionStorage.removeItem(SESSION_KEY);
    keepDraftFor({ essential_full_name: 'Someone Else' }, { applicantEmail: 'other@example.com' });
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-token',
    });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
    await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    await wrapper.get('[data-testid="vendor-sign-in-code-input"]').setValue('123456');
    await wrapper.get('[data-testid="vendor-sign-in-code-step"]').trigger('submit');
    await flushPromises();

    expect(keptDraft()).toBeNull();
    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-info"]').text()).toContain(
      'You have not applied to this market yet.',
    );
  });

  it('opens them when the same address signs in again on the tab', async () => {
    sessionStorage.removeItem(SESSION_KEY);
    keepDraftFor({ essential_full_name: 'Ada Newcomer' });
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    resumeSignIn.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-token',
    });
    const wrapper = await mountPage();

    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('Ada Newcomer');
    expect(has(wrapper, 'apply-draft-restored')).toBe(true);
  });

  it("never opens another address's on this tab's sign-in", async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    keepDraftFor({ essential_full_name: 'Someone Else' }, { applicantEmail: 'other@example.com' });
    const wrapper = await mountPage();

    expect(has(wrapper, 'apply-form')).toBe(false);
    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('');
    expect(has(wrapper, 'apply-draft-restored')).toBe(false);
  });

  it("never opens another market's, and leaves it kept", async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    keepDraftFor({ essential_full_name: 'Ada Elsewhere' }, { marketSlug: 'autumn-market' });
    const wrapper = await mountPage();

    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(has(wrapper, 'vendor-page-apply-btn')).toBe(true);

    await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
    await wrapper.get('[data-testid="apply-cancel-button"]').trigger('click');
    expect(keptDraft()).toMatchObject({ marketSlug: 'autumn-market' });
  });

  it('lets them go once the market no longer takes applications, which the section says', async () => {
    fetchVendorPage.mockResolvedValue(pageOf({ takesApplications: false }));
    fetchApplicantApplication.mockResolvedValue(null);
    keepDraftFor({ essential_full_name: 'Ada Newcomer' });
    const wrapper = await mountPage();

    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-info"]').text()).toBe(NO_APPLICATION_CLOSED);
    expect(keptDraft()).toBeNull();
  });

  it('lets them go for a vendor whose answers now read only', async () => {
    fetchVendorPage.mockResolvedValue(pageOf({ takesApplications: false }));
    fetchApplicantApplication.mockResolvedValue(application());
    keepDraftFor({ essential_full_name: 'Riley Changed' });
    const wrapper = await mountPage();

    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(has(wrapper, 'vendor-page-answers')).toBe(true);
    expect(has(wrapper, 'vendor-page-edit-btn')).toBe(false);
    expect(keptDraft()).toBeNull();
  });

  it('keeps the form working, for the page, when the tab cannot store anything', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    const wrapper = await mountPage();
    const setItem = vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      await wrapper.get('[data-testid="vendor-page-apply-btn"]').trigger('click');
      await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Newcomer');
      await flushPromises();

      expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('Ada Newcomer');
      expect(keptDraft()).toBeNull();
    } finally {
      setItem.mockRestore();
    }
  });
});

describe('a save that met an ended sign-in is sent after the next sign-in (T271)', () => {
  beforeEach(signIn);

  const ANSWERS = { essential_full_name: 'Ada Newcomer', business_name: 'Newcomer Prints' };

  it('keeps the answers to send, and clears the sign-in, when the device cannot renew it', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockRejectedValue(refusal(401, ''));
    keepDraftFor(ANSWERS);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(resumeSignIn).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    expect(keptDraft()).toEqual({
      marketSlug: 'spring-market',
      applicantEmail: 'vendor@example.com',
      formData: expect.objectContaining(ANSWERS),
      saveAfterSignIn: true,
      formVersion: 'version-1',
    });
    expect(wrapper.get('[data-testid="vendor-sign-in-error"]').text()).toBe(AFTER_SIGN_IN);
  });

  it('keeps the answers sent even when none were kept, as an Edit saved unchanged is', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(application({ formData: ANSWERS }));
    saveApplicantApplication.mockRejectedValue(refusal(401, ''));
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-edit-btn"]').trigger('click');
    expect(keptDraft()).toBeNull();
    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(keptDraft()).toMatchObject({ formData: ANSWERS, saveAfterSignIn: true });
  });

  it('sends nothing more after a save a remembered device renewed', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    resumeSignIn.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-renewed-token',
    });
    saveApplicantApplication.mockRejectedValueOnce(refusal(401, ''));
    saveApplicantApplication.mockImplementation(
      async (_slug: string, _token: string, formData: Record<string, unknown>) =>
        application({ formData }),
    );
    keepDraftFor(ANSWERS);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(saveApplicantApplication).toHaveBeenCalledTimes(2);
    expect(saveApplicantApplication).toHaveBeenLastCalledWith(
      'spring-market',
      'a-renewed-token',
      expect.objectContaining(ANSWERS),
      'version-1',
    );
    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(keptDraft()).toBeNull();
  });

  it('reads nothing again, and keeps what was typed, when a renewed save is then refused', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    resumeSignIn.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-renewed-token',
    });
    saveApplicantApplication.mockRejectedValueOnce(refusal(401, ''));
    saveApplicantApplication.mockRejectedValueOnce(
      refusal(403, 'Applications are closed for this market.'),
    );
    keepDraftFor(ANSWERS);
    const wrapper = await mountPage();
    await wrapper.get('[data-testid="apply-essential-full-name-input"]').setValue('Ada Typed');

    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();

    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? '{}').token).toBe('a-renewed-token');
    expect(fetchApplicantApplication).toHaveBeenCalledTimes(1);
    expect(has(wrapper, 'vendor-page-loading')).toBe(false);
    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('Ada Typed');
  });

  it('opens the form on them after the sign-in and sends the save once by itself', async () => {
    sessionStorage.removeItem(SESSION_KEY);
    keepDraftFor(ANSWERS, { saveAfterSignIn: true, formVersion: 'version-1' });
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockImplementation(
      async (_slug: string, _token: string, formData: Record<string, unknown>) =>
        application({ formData }),
    );
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-token',
    });
    const wrapper = await mountPage();
    expect(saveApplicantApplication).not.toHaveBeenCalled();

    await signInWithACode(wrapper);

    expect(saveApplicantApplication).toHaveBeenCalledTimes(1);
    expect(saveApplicantApplication).toHaveBeenCalledWith(
      'spring-market',
      'a-token',
      expect.objectContaining(ANSWERS),
      'version-1',
    );
    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-answers"]').text()).toContain('Newcomer Prints');
    expect(keptDraft()).toBeNull();
  });

  it('shows a refusal in the form, every answer kept, and never sends it again', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    let keptAtRequest: Record<string, unknown> | null = null;
    saveApplicantApplication.mockImplementation(async () => {
      keptAtRequest = keptDraft();
      throw refusal(409, 'Applications are closed for this market.');
    });
    keepDraftFor(ANSWERS, { saveAfterSignIn: true });
    const wrapper = await mountPage();

    expect(saveApplicantApplication).toHaveBeenCalledTimes(1);
    expect(keptAtRequest).toMatchObject({ formData: ANSWERS, saveAfterSignIn: false });
    expect(wrapper.get('[data-testid="apply-error"]').text()).toBe(
      'Applications are closed for this market.',
    );
    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('Ada Newcomer');
    expect(valueOf(wrapper, 'apply-input-business_name')).toBe('Newcomer Prints');
    expect(keptDraft()).toMatchObject({ formData: ANSWERS, saveAfterSignIn: false });

    wrapper.unmount();
    const again = await mountPage();
    expect(has(again, 'apply-form')).toBe(true);
    expect(valueOf(again, 'apply-input-business_name')).toBe('Newcomer Prints');
    expect(saveApplicantApplication).toHaveBeenCalledTimes(1);
  });

  it('shows a question left unanswered under it, and sends nothing', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    keepDraftFor({ essential_full_name: 'Ada Newcomer' }, { saveAfterSignIn: true });
    const wrapper = await mountPage();

    expect(saveApplicantApplication).not.toHaveBeenCalled();
    expect(has(wrapper, 'apply-form')).toBe(true);
    expect(wrapper.get('[data-testid="apply-error-business_name"]').text()).not.toBe('');
    expect(valueOf(wrapper, 'apply-essential-full-name-input')).toBe('Ada Newcomer');
    expect(keptDraft()).toMatchObject({ saveAfterSignIn: false });
  });

  it('never sends them for another address signing in on the tab, and drops them', async () => {
    sessionStorage.removeItem(SESSION_KEY);
    keepDraftFor(ANSWERS, { saveAfterSignIn: true });
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'other@example.com',
      token: 'a-token',
    });
    const wrapper = await mountPage();

    await signInWithACode(wrapper, 'other@example.com');

    expect(saveApplicantApplication).not.toHaveBeenCalled();
    expect(keptDraft()).toBeNull();
    expect(has(wrapper, 'apply-form')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-info"]').text()).toContain(
      'You have not applied to this market yet.',
    );
  });
});

describe('a save from a form that changed since the page read it (T507)', () => {
  beforeEach(signIn);

  const FORM_CHANGED = 'This form changed since you opened it. Reload to continue.';
  const ANSWERS = { essential_full_name: 'Ada Newcomer', business_name: 'Newcomer Prints' };

  async function saveRefused(...refusals: AxiosError[]) {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    for (const refused of refusals) saveApplicantApplication.mockRejectedValueOnce(refused);
    keepDraftFor(ANSWERS);
    const wrapper = await mountPage();
    for (let i = 0; i < refusals.length; i += 1) {
      await wrapper.get('[data-testid="apply-form"]').trigger('submit');
      await flushPromises();
    }
    return wrapper;
  }

  it('sends the version of the form the page read with the answers', async () => {
    fetchPublicApplicationForm.mockResolvedValue(formRead('version-7'));
    const wrapper = await saveRefused(refusal(403, 'Applications are closed for this market.'));

    expect(has(wrapper, 'apply-form')).toBe(true);
    expect(saveApplicantApplication).toHaveBeenCalledWith(
      'spring-market',
      'a-token',
      expect.objectContaining(ANSWERS),
      'version-7',
    );
  });

  it('says the form changed, with Reload beside it, which reloads the page', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    try {
      const wrapper = await saveRefused(refusal(409, FORM_CHANGED, 'form_changed'));

      const box = wrapper.get('[data-testid="apply-error"]');
      expect(box.attributes('role')).toBe('alert');
      expect(box.text()).toContain(FORM_CHANGED);
      const button = box.get<HTMLButtonElement>('[data-testid="apply-reload-button"]');
      expect(button.text()).toBe('Reload');
      expect(button.attributes('type')).toBe('button');
      expect(keptDraft()).toMatchObject({ formData: ANSWERS });
      expect(valueOf(wrapper, 'apply-input-business_name')).toBe('Newcomer Prints');

      await button.trigger('click');
      expect(reload).toHaveBeenCalledTimes(1);
      expect(saveApplicantApplication).toHaveBeenCalledTimes(1);
    } finally {
      reload.mockRestore();
    }
  });

  it.each([
    ['a closed market', refusal(403, 'Applications are closed for this market.')],
    ['another 409', refusal(409, 'Something else changed.', 'market_changed')],
    ['a 409 with no code', refusal(409, FORM_CHANGED)],
  ])('offers no Reload for %s', async (_name, refused) => {
    const wrapper = await saveRefused(refused);

    expect(has(wrapper, 'apply-error')).toBe(true);
    expect(has(wrapper, 'apply-reload-button')).toBe(false);
  });

  it('takes Reload away once the next save is refused for another reason', async () => {
    const wrapper = await saveRefused(
      refusal(409, FORM_CHANGED, 'form_changed'),
      refusal(403, 'Applications are closed for this market.'),
    );

    expect(wrapper.get('[data-testid="apply-error"]').text()).toBe(
      'Applications are closed for this market.',
    );
    expect(has(wrapper, 'apply-reload-button')).toBe(false);
  });

  it('takes Reload away with the sentence, whatever else replaces it', async () => {
    const wrapper = await saveRefused(refusal(409, FORM_CHANGED, 'form_changed'));
    expect(has(wrapper, 'apply-reload-button')).toBe(true);

    fetchApplicantApplication.mockRejectedValue(new Error('Network Error'));
    await useApplicationStore().fetchApplication();
    await flushPromises();

    expect(wrapper.get('[data-testid="apply-error"]').text()).not.toContain(FORM_CHANGED);
    expect(has(wrapper, 'apply-reload-button')).toBe(false);
  });

  it('sends the save after a sign-in with the version its answers were first sent with', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockRejectedValueOnce(refusal(401, ''));
    saveApplicantApplication.mockRejectedValueOnce(refusal(409, FORM_CHANGED, 'form_changed'));
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-new-token',
    });
    keepDraftFor(ANSWERS);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="apply-form"]').trigger('submit');
    await flushPromises();
    fetchPublicApplicationForm.mockResolvedValue(formRead('version-2'));
    await signInWithACode(wrapper);

    expect(saveApplicantApplication).toHaveBeenCalledTimes(2);
    expect(saveApplicantApplication).toHaveBeenLastCalledWith(
      'spring-market',
      'a-new-token',
      expect.objectContaining(ANSWERS),
      'version-1',
    );
    expect(wrapper.get('[data-testid="apply-error"]').text()).toContain(FORM_CHANGED);
    expect(has(wrapper, 'apply-reload-button')).toBe(true);
    expect(keptDraft()).toMatchObject({ formData: ANSWERS, saveAfterSignIn: false });
  });

  it('sends a save kept before the version existed with none, for the server to refuse', async () => {
    keepDraftFor(ANSWERS, { saveAfterSignIn: true });
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(null);
    saveApplicantApplication.mockRejectedValue(refusal(409, FORM_CHANGED, 'form_changed'));
    const wrapper = await mountPage();

    expect(saveApplicantApplication).toHaveBeenCalledTimes(1);
    expect(saveApplicantApplication.mock.calls[0][3]).toBeNull();
    expect(has(wrapper, 'apply-reload-button')).toBe(true);
  });
});

describe('Remember me on this device (ADR 0022)', () => {
  const SIGNED_IN = {
    success: true,
    marketId: 'market-1',
    applicantEmail: 'vendor@example.com',
    token: 'a-token',
  };

  async function atTheCodeStep(page = pageOf()) {
    fetchVendorPage.mockResolvedValue(page);
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    const wrapper = await mountPage();
    await wrapper.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
    await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    return wrapper;
  }

  async function enterTheCode(wrapper: Awaited<ReturnType<typeof mountPage>>) {
    await wrapper.get('[data-testid="vendor-sign-in-code-input"]').setValue('123456');
    await wrapper.get('[data-testid="vendor-sign-in-code-step"]').trigger('submit');
    await flushPromises();
  }

  it('is offered unticked beside the code, saying until when', async () => {
    const wrapper = await atTheCodeStep(pageOf({ rememberUntil: '2099-08-01' }));

    const box = wrapper.get<HTMLInputElement>('[data-testid="vendor-sign-in-remember-me"]');
    expect(box.element.checked).toBe(false);
    expect(wrapper.get('[data-testid="vendor-sign-in-code-step"]').text()).toContain(
      'Remember me on this device until Aug 1, 2099',
    );
  });

  it('is not offered once the market has no date left', async () => {
    const wrapper = await atTheCodeStep(pageOf({ rememberUntil: null }));

    expect(has(wrapper, 'vendor-sign-in-remember-me')).toBe(false);
  });

  it.each([
    [true, 'ticked'],
    [false, 'left unticked'],
  ])('sends the choice with the code when %s (%s)', async (ticked) => {
    const wrapper = await atTheCodeStep();
    verifyLoginCode.mockResolvedValue(SIGNED_IN);
    fetchApplicantApplication.mockResolvedValue(application());
    if (ticked) await wrapper.get('[data-testid="vendor-sign-in-remember-me"]').setValue(true);

    await enterTheCode(wrapper);

    expect(verifyLoginCode).toHaveBeenCalledWith(
      'spring-market',
      'vendor@example.com',
      '123456',
      ticked,
      'e2e-test-captcha-token',
    );
  });

  it('signs a remembered vendor straight in, with no code, and keeps it to this tab', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    resumeSignIn.mockResolvedValue({ ...SIGNED_IN, token: 'a-resumed-token' });
    fetchApplicantApplication.mockResolvedValue(application());

    const wrapper = await mountPage();

    expect(resumeSignIn).toHaveBeenCalledTimes(1);
    expect(resumeSignIn).toHaveBeenCalledWith('spring-market');
    expect(fetchApplicantApplication).toHaveBeenCalledWith('spring-market', 'a-resumed-token');
    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('Submitted');
    expect(has(wrapper, 'vendor-sign-in')).toBe(false);
    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? '{}').token).toBe('a-resumed-token');
  });

  it('shows a remembered vendor their application when their own code lands while it is read', async () => {
    const page = { global: { stubs: { RouterLink: RouterLinkStub } } };
    let landTheCode: (answer: typeof SIGNED_IN) => void = () => {};
    let landTheRead: (answer: Application) => void = () => {};
    fetchVendorPage.mockResolvedValue(pageOf());
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockReturnValue(new Promise((resolve) => (landTheCode = resolve)));
    resumeSignIn
      .mockRejectedValueOnce(unauthorized())
      .mockResolvedValueOnce({ ...SIGNED_IN, token: 'a-resumed-token' });
    fetchApplicantApplication
      .mockReturnValueOnce(new Promise((resolve) => (landTheRead = resolve)))
      .mockResolvedValue(application());
    setActivePinia(createPinia());

    const opened = mount(VendorPage, page);
    await flushPromises();
    await opened.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
    await opened.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    await enterTheCode(opened);
    opened.unmount();
    const openedAgain = mount(VendorPage, page);
    await flushPromises();
    landTheCode(SIGNED_IN);
    await flushPromises();
    landTheRead(application());
    await flushPromises();

    expect(openedAgain.get('[data-testid="vendor-page-status"]').text()).toContain('Submitted');
    expect(has(openedAgain, 'vendor-page-info')).toBe(false);
  });

  describe('a code that lands for another vendor than the one the page remembered', () => {
    const ANOTHER_VENDORS = application({
      id: 'app-2',
      applicantEmail: 'other@example.com',
      vendorName: 'Blake Other',
      formData: { essential_full_name: 'Blake Other' },
    });

    async function openedAgainForAnotherVendorWithTheCodeStillOut() {
      const page = { global: { stubs: { RouterLink: RouterLinkStub } } };
      let landTheCode: (answer: typeof SIGNED_IN) => void = () => {};
      fetchVendorPage.mockResolvedValue(pageOf());
      requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
      verifyLoginCode.mockReturnValue(new Promise((resolve) => (landTheCode = resolve)));
      resumeSignIn.mockRejectedValueOnce(unauthorized()).mockResolvedValueOnce({
        ...SIGNED_IN,
        applicantEmail: 'other@example.com',
        token: 'a-resumed-token',
      });
      setActivePinia(createPinia());

      const opened = mount(VendorPage, page);
      await flushPromises();
      await opened.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
      await opened.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
      await flushPromises();
      await enterTheCode(opened);
      opened.unmount();
      const openedAgain = mount(VendorPage, page);
      await flushPromises();
      return { openedAgain, landTheCode: () => landTheCode(SIGNED_IN) };
    }

    function expectTheirApplicationAlone(wrapper: Awaited<ReturnType<typeof mountPage>>) {
      expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('Submitted');
      expect(wrapper.get('[data-testid="vendor-page-signed-in-as"]').text()).toContain(
        'Riley Fixture (vendor@example.com)',
      );
      expect(wrapper.text()).not.toContain('Blake Other');
      expect(wrapper.text()).not.toContain('other@example.com');
      expect(has(wrapper, 'vendor-page-info')).toBe(false);
      expect(fetchApplicantApplication).toHaveBeenLastCalledWith('spring-market', 'a-token');
    }

    it('reads their application when the code lands while the other vendor is read', async () => {
      let landTheOtherVendorsRead: (answer: Application) => void = () => {};
      let landTheirRead: (answer: Application) => void = () => {};
      fetchApplicantApplication
        .mockReturnValueOnce(new Promise((resolve) => (landTheOtherVendorsRead = resolve)))
        .mockReturnValueOnce(new Promise((resolve) => (landTheirRead = resolve)))
        .mockResolvedValue(application());
      const { openedAgain, landTheCode } = await openedAgainForAnotherVendorWithTheCodeStillOut();

      landTheCode();
      await flushPromises();
      landTheOtherVendorsRead(ANOTHER_VENDORS);
      await flushPromises();

      expect(has(openedAgain, 'vendor-page-info')).toBe(false);
      expect(has(openedAgain, 'vendor-page-loading')).toBe(true);

      landTheirRead(application());
      await flushPromises();

      expectTheirApplicationAlone(openedAgain);
    });

    it('reads their application, over none of the other vendor, once that one was shown', async () => {
      let landTheirRead: (answer: Application) => void = () => {};
      fetchApplicantApplication
        .mockResolvedValueOnce(ANOTHER_VENDORS)
        .mockReturnValueOnce(new Promise((resolve) => (landTheirRead = resolve)))
        .mockResolvedValue(application());
      const { openedAgain, landTheCode } = await openedAgainForAnotherVendorWithTheCodeStillOut();
      expect(openedAgain.get('[data-testid="vendor-page-signed-in-as"]').text()).toContain(
        'Blake Other (other@example.com)',
      );

      landTheCode();
      await flushPromises();

      expect(openedAgain.text()).not.toContain('Blake Other');
      expect(has(openedAgain, 'vendor-page-loading')).toBe(true);

      landTheirRead(application());
      await flushPromises();

      expectTheirApplicationAlone(openedAgain);
    });
  });

  it.each([
    ['nothing to resume', () => unauthorized()],
    ['no answer at all', () => new AxiosError('Network Error', 'ERR_NETWORK')],
  ])('shows the sign-in on %s', async (_case, failure) => {
    fetchVendorPage.mockResolvedValue(pageOf());
    resumeSignIn.mockRejectedValue(failure());

    const wrapper = await mountPage();

    expect(resumeSignIn).toHaveBeenCalledTimes(1);
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(has(wrapper, 'vendor-sign-in-error')).toBe(false);
    expect(has(wrapper, 'vendor-page-load-failed')).toBe(false);
  });

  it('is not asked in a tab already signed in', async () => {
    signIn();
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(application());

    await mountPage();

    expect(resumeSignIn).not.toHaveBeenCalled();
  });

  it('is not asked where there is no vendor page', async () => {
    fetchVendorPage.mockResolvedValue(NOT_FOUND);

    await mountPage();

    expect(resumeSignIn).not.toHaveBeenCalled();
  });

  it('is ended on the server by Sign out', async () => {
    signIn();
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(application());
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');
    await flushPromises();

    expect(endRememberedSignIn).toHaveBeenCalledWith('spring-market');
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
  });

  it('keeps them signed in, and says so, when Sign out could not reach the server', async () => {
    signIn();
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockResolvedValue(application());
    endRememberedSignIn.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');
    await flushPromises();

    expect(has(wrapper, 'vendor-page-status')).toBe(true);
    expect(wrapper.get('[data-testid="vendor-page-sign-out-error"]').text()).toBe(
      'You could not be signed out. Check your connection and try again.',
    );
  });
});

const TODAY = calendarToday();
const ANOTHER_DAY = '2099-08-02';
const DOOR_CODE = 'K7M4QP';
const DOOR_KEY = 'conventioner.doorCode';

function seat(date: string, checkedInAt: string | null = null) {
  return {
    date,
    tableCode: 'A 1',
    tableChoice: 'Full Table',
    section: 'A',
    location: 'North Wing',
    checkedInAt,
  };
}

const onItsDays = (overrides: Partial<VendorPageInfo> = {}) =>
  pageOf({
    phase: MarketPhase.MarketDays,
    takesApplications: false,
    resultsPublished: true,
    marketDates: [TODAY, ANOTHER_DAY].sort(),
    selfCheckIn: true,
    ...overrides,
  });

const seated = (...seats: ReturnType<typeof seat>[]) =>
  application({ outcome: 'has_a_table', seats });

describe('what the check-in section shows', () => {
  const days = { phase: MarketPhase.MarketDays, ended: false };
  const app = { seats: [seat(ANOTHER_DAY), seat(TODAY)] };

  it("puts today's seat on top, and the other days below, on the market's days", () => {
    const section = checkInSection(days, app, TODAY);
    expect(section.mode).toBe('door');
    expect(section.today?.date).toBe(TODAY);
    expect(section.others.map((s) => s.date)).toEqual([ANOTHER_DAY]);
  });

  it('has no seat today for a vendor seated on other days only', () => {
    expect(checkInSection(days, { seats: [seat(ANOTHER_DAY)] }, TODAY).today).toBeNull();
  });

  it('is the record once the market has ended after running', () => {
    const section = checkInSection({ phase: MarketPhase.Archived, ended: true }, app, TODAY);
    expect(section.mode).toBe('record');
    expect(section.others).toHaveLength(2);
  });

  it.each([MarketPhase.Assignment, MarketPhase.Archived])('is nothing in %s', (phase) => {
    expect(checkInSection({ phase, ended: false }, app, TODAY).mode).toBe('none');
  });

  it('is nothing without a seat', () => {
    expect(checkInSection(days, { seats: [] }, TODAY).mode).toBe('none');
  });

  it.each([
    [MarketPhase.Assignment, [seat(TODAY)], CHECK_IN_NOT_YET],
    [MarketPhase.Archived, [seat(TODAY)], CHECK_IN_ENDED],
    [MarketPhase.MarketDays, [seat(ANOTHER_DAY)], NO_TABLE_TODAY],
    [MarketPhase.MarketDays, [seat(TODAY)], null],
  ])('answers a code scanned in %s with %s', (phase, seats, expected) => {
    expect(scannedCodeRefusal({ phase }, { seats }, TODAY)).toBe(expected);
  });

  it.each(['k7m4qp', 'K7M 4QP', 'k7m-4qp', ' K7M4QP '])(
    'reads %s as the poster prints it',
    (typed) => {
      expect(normalizedDoorCode(typed)).toBe(DOOR_CODE);
    },
  );
});

describe("checking in on the market's days", () => {
  beforeEach(signIn);

  it("offers today's seat with a field for the door code, and the other days below", async () => {
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY), seat(ANOTHER_DAY)));
    const wrapper = await mountPage();

    const today = wrapper.get('[data-testid="vendor-check-in-today"]');
    expect(today.text()).toContain('Today');
    expect(today.text()).toContain('North Wing');
    expect(has(wrapper, 'vendor-check-in-code-input')).toBe(true);
    expect(wrapper.get('[data-testid="vendor-check-in-other-days"]').text()).toContain(
      'August 2, 2099',
    );
    expect(has(wrapper, 'vendor-page-seats')).toBe(false);
    expect(wrapper.get('[data-testid="vendor-page-status"]').text()).toContain('You have a table');
  });

  it('checks them in with a typed code, then offers Undo', async () => {
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    checkInWithDoorCode.mockResolvedValue({ checkedInAt: `${TODAY}T09:41:00+00:00` });
    const wrapper = await mountPage();

    const button = wrapper.get('[data-testid="vendor-check-in-btn"]');
    expect(button.attributes('disabled')).toBeDefined();
    await wrapper.get('[data-testid="vendor-check-in-code-input"]').setValue('k7m 4qp');
    expect(button.attributes('disabled')).toBeUndefined();
    await wrapper.get('[data-testid="vendor-check-in-form"]').trigger('submit');
    await flushPromises();

    expect(checkInWithDoorCode).toHaveBeenCalledWith('spring-market', 'a-token', TODAY, 'k7m 4qp');
    expect(wrapper.get('[data-testid="vendor-check-in-done"]').text()).toContain('Checked in at');
    expect(has(wrapper, 'vendor-check-in-form')).toBe(false);

    undoOwnCheckIn.mockResolvedValue(undefined);
    await wrapper.get('[data-testid="vendor-check-in-undo-btn"]').trigger('click');
    await flushPromises();

    expect(undoOwnCheckIn).toHaveBeenCalledWith('spring-market', 'a-token', TODAY);
    expect(has(wrapper, 'vendor-check-in-form')).toBe(true);
  });

  it('says a wrong door code is wrong, and keeps the field', async () => {
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    const wrong = "That isn't this market's door code. Check it, or ask at the door.";
    checkInWithDoorCode.mockRejectedValue(refusal(403, wrong));
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-check-in-code-input"]').setValue('ZZZZZZ');
    await wrapper.get('[data-testid="vendor-check-in-form"]').trigger('submit');
    await flushPromises();

    expect(wrapper.get('[data-testid="vendor-check-in-error"]').text()).toBe(wrong);
    expect(has(wrapper, 'vendor-check-in-code-input')).toBe(true);
  });

  it('works on a Google Form market too', async () => {
    fetchVendorPage.mockResolvedValue(onItsDays({ intakeMode: IntakeMode.Csv }));
    fetchApplicantApplication.mockResolvedValue({ ...seated(seat(TODAY)), formData: undefined });
    checkInWithDoorCode.mockResolvedValue({ checkedInAt: `${TODAY}T09:41:00+00:00` });
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-check-in-code-input"]').setValue(DOOR_CODE);
    await wrapper.get('[data-testid="vendor-check-in-form"]').trigger('submit');
    await flushPromises();

    expect(has(wrapper, 'vendor-check-in-done')).toBe(true);
  });

  it("says they have no table today, and offers no check-in, when they don't", async () => {
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(ANOTHER_DAY)));
    const wrapper = await mountPage();

    expect(has(wrapper, 'vendor-check-in-today')).toBe(false);
    expect(has(wrapper, 'vendor-check-in-other-days')).toBe(true);
  });
});

describe('the door code scanned at the entrance', () => {
  it('is kept through the sign-in, taken off the address, and checks them in for today', async () => {
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(onItsDays());
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-token',
    });
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    checkInWithDoorCode.mockResolvedValue({ checkedInAt: `${TODAY}T09:41:00+00:00` });
    const wrapper = await mountPage();

    expect(routing.replace).toHaveBeenCalledWith({ query: {}, hash: '' });
    expect(wrapper.get('[data-testid="vendor-page-door-held"]').text()).toContain(
      "you'll be checked in for today",
    );
    expect(checkInWithDoorCode).not.toHaveBeenCalled();

    await wrapper.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
    await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    await wrapper.get('[data-testid="vendor-sign-in-code-input"]').setValue('123456');
    await wrapper.get('[data-testid="vendor-sign-in-code-step"]').trigger('submit');
    await flushPromises();

    expect(checkInWithDoorCode).toHaveBeenCalledTimes(1);
    expect(checkInWithDoorCode).toHaveBeenCalledWith('spring-market', 'a-token', TODAY, DOOR_CODE);
    expect(has(wrapper, 'vendor-check-in-done')).toBe(true);
    expect(sessionStorage.getItem(DOOR_KEY)).toBeNull();
  });

  it('checks a signed-in vendor straight in', async () => {
    signIn();
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    checkInWithDoorCode.mockResolvedValue({ checkedInAt: `${TODAY}T09:41:00+00:00` });
    const wrapper = await mountPage();

    expect(checkInWithDoorCode).toHaveBeenCalledWith('spring-market', 'a-token', TODAY, DOOR_CODE);
    expect(has(wrapper, 'vendor-check-in-done')).toBe(true);
  });

  it.each([
    ['with no table today', onItsDays(), [seat(ANOTHER_DAY)], NO_TABLE_TODAY],
    [
      "before the market's days",
      pageOf({ phase: MarketPhase.Assignment, takesApplications: false, resultsPublished: true }),
      [seat(TODAY)],
      CHECK_IN_NOT_YET,
    ],
  ])('says so, and checks nobody in, %s', async (_name, read, seats, sentence) => {
    signIn();
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(read);
    fetchApplicantApplication.mockResolvedValue(seated(...seats));
    const wrapper = await mountPage();

    expect(wrapper.get('[data-testid="vendor-check-in-notice"]').text()).toBe(sentence);
    expect(checkInWithDoorCode).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(DOOR_KEY)).toBeNull();
  });

  it('sends nothing for a seat already checked in to', async () => {
    signIn();
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY, `${TODAY}T09:41:00+00:00`)));
    const wrapper = await mountPage();

    expect(checkInWithDoorCode).not.toHaveBeenCalled();
    expect(has(wrapper, 'vendor-check-in-done')).toBe(true);
  });

  it('waits through a sign-in that ran out, and checks that vendor in after their next', async () => {
    signIn();
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    checkInWithDoorCode.mockRejectedValueOnce(unauthorized());
    const wrapper = await mountPage();

    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(has(wrapper, 'vendor-page-door-held')).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(DOOR_KEY) ?? 'null')).toEqual({
      marketSlug: 'spring-market',
      code: DOOR_CODE,
      applicantEmail: 'vendor@example.com',
    });

    signsInAs();
    checkInWithDoorCode.mockResolvedValue({ checkedInAt: `${TODAY}T09:41:00+00:00` });
    await signInWithACode(wrapper, 'vendor@example.com');

    expect(checkInWithDoorCode).toHaveBeenCalledTimes(2);
    expect(checkInWithDoorCode).toHaveBeenLastCalledWith(
      'spring-market',
      'a-token',
      TODAY,
      DOOR_CODE,
    );
    expect(has(wrapper, 'vendor-check-in-done')).toBe(true);
    expect(sessionStorage.getItem(DOOR_KEY)).toBeNull();
  });

  it('held through a sign-in that ran out, checks in no other vendor who signs in', async () => {
    signIn();
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    checkInWithDoorCode.mockRejectedValueOnce(unauthorized());
    const wrapper = await mountPage();
    expect(checkInWithDoorCode).toHaveBeenCalledTimes(1);

    signsInAs();
    await signInWithACode(wrapper, 'next@example.com');

    expect(wrapper.get('[data-testid="vendor-page-signed-in-as"]').text()).toContain(
      'next@example.com',
    );
    expect(has(wrapper, 'vendor-check-in-code-input')).toBe(true);
    expect(checkInWithDoorCode).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(DOOR_KEY)).toBeNull();
  });

  it('is for the first address the sign-in sends a code to, and checks in no other', async () => {
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(onItsDays());
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    signsInAs();
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-sign-in-email-input"]').setValue('vendor@example.com');
    await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    await wrapper.get('[data-testid="vendor-sign-in-back-btn"]').trigger('click');
    await flushPromises();
    expect(has(wrapper, 'vendor-page-door-held')).toBe(true);
    await signInWithACode(wrapper, 'next@example.com');

    expect(has(wrapper, 'vendor-check-in-code-input')).toBe(true);
    expect(checkInWithDoorCode).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(DOOR_KEY)).toBeNull();
  });

  it('is kept for a code that could not be sent, and checks in the address that signs in', async () => {
    routing.at.query = { door: DOOR_CODE };
    fetchVendorPage.mockResolvedValue(onItsDays());
    requestLoginCode
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockResolvedValue({ message: "We've sent a code to this address." });
    signsInAs();
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    checkInWithDoorCode.mockResolvedValue({ checkedInAt: `${TODAY}T09:41:00+00:00` });
    const wrapper = await mountPage();

    await wrapper
      .get('[data-testid="vendor-sign-in-email-input"]')
      .setValue('mistyped@example.com');
    await wrapper.get('[data-testid="vendor-sign-in-email-step"]').trigger('submit');
    await flushPromises();
    await signInWithACode(wrapper, 'vendor@example.com');

    expect(checkInWithDoorCode).toHaveBeenCalledWith('spring-market', 'a-token', TODAY, DOOR_CODE);
    expect(has(wrapper, 'vendor-check-in-done')).toBe(true);
  });
});

function signsInAs() {
  verifyLoginCode.mockImplementation((_slug: string, email: string) =>
    Promise.resolve({
      success: true,
      marketId: 'market-1',
      applicantEmail: email,
      token: 'a-token',
    }),
  );
}

describe('the record, once the market has ended', () => {
  beforeEach(signIn);

  it('shows each seat and when they checked in, and no check-in', async () => {
    fetchVendorPage.mockResolvedValue(
      pageOf({ phase: MarketPhase.Archived, ended: true, takesApplications: false }),
    );
    fetchApplicantApplication.mockResolvedValue(
      seated(seat('2099-08-01', '2099-08-01T09:41:00+00:00'), seat('2099-08-02')),
    );
    const wrapper = await mountPage();

    const rows = wrapper.findAll('[data-testid="vendor-check-in-record-seat"]');
    expect(rows.map((row) => row.text())).toEqual([
      expect.stringContaining('Checked in at'),
      expect.stringContaining('Not checked in'),
    ]);
    expect(has(wrapper, 'vendor-check-in-form')).toBe(false);
    expect(has(wrapper, 'vendor-check-in-btn')).toBe(false);
  });
});

describe('a remembered device whose sign-in in this tab has ended (ADR 0022)', () => {
  beforeEach(signIn);

  const RENEWED = {
    success: true,
    marketId: 'market-1',
    applicantEmail: 'vendor@example.com',
    token: 'a-new-token',
  };

  it('is signed straight back in when its own read finds the sign-in ended', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication
      .mockRejectedValueOnce({ response: { status: 401 } })
      .mockResolvedValue(application());
    resumeSignIn.mockResolvedValue(RENEWED);
    const wrapper = await mountPage();

    expect(resumeSignIn).toHaveBeenCalledTimes(1);
    expect(fetchApplicantApplication).toHaveBeenLastCalledWith('spring-market', 'a-new-token');
    expect(has(wrapper, 'vendor-page-answers')).toBe(true);
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(false);
  });

  it('checks in with the new sign-in when the check-in finds the old one ended', async () => {
    fetchVendorPage.mockResolvedValue(onItsDays());
    fetchApplicantApplication.mockResolvedValue(seated(seat(TODAY)));
    checkInWithDoorCode
      .mockRejectedValueOnce(unauthorized())
      .mockResolvedValue({ checkedInAt: `${TODAY}T09:41:00+00:00` });
    resumeSignIn.mockResolvedValue(RENEWED);
    const wrapper = await mountPage();

    await wrapper.get('[data-testid="vendor-check-in-code-input"]').setValue(DOOR_CODE);
    await wrapper.get('[data-testid="vendor-check-in-form"]').trigger('submit');
    await flushPromises();

    expect(resumeSignIn).toHaveBeenCalledTimes(1);
    expect(checkInWithDoorCode).toHaveBeenLastCalledWith(
      'spring-market',
      'a-new-token',
      TODAY,
      DOOR_CODE,
    );
    expect(has(wrapper, 'vendor-check-in-done')).toBe(true);
  });

  it('asks for a code, as before, when the device is not remembered', async () => {
    fetchVendorPage.mockResolvedValue(pageOf());
    fetchApplicantApplication.mockRejectedValue({ response: { status: 401 } });
    const wrapper = await mountPage();

    expect(resumeSignIn).toHaveBeenCalledTimes(1);
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(wrapper.get('[data-testid="vendor-sign-in-error"]').text()).toBe(
      'Your session has expired. Please sign in again.',
    );
  });
});

describe("a move to another market's vendor page leaves the last one's messages behind", () => {
  beforeEach(() => {
    signIn();
    fetchVendorPage.mockImplementation((slug) =>
      Promise.resolve(
        pageOf({ marketName: slug === 'spring-market' ? 'Spring Market' : 'Autumn Fair' }),
      ),
    );
    fetchApplicantApplication.mockResolvedValue(application());
  });

  async function moveToAutumnFair() {
    routing.route.params = { marketSlug: 'autumn-fair' };
    await flushPromises();
  }

  function rememberedAtAutumnFair() {
    resumeSignIn.mockImplementation((slug: string) =>
      slug === 'autumn-fair'
        ? Promise.resolve({
            success: true,
            marketId: 'market-2',
            applicantEmail: 'vendor@example.com',
            token: 'an-autumn-token',
          })
        : Promise.reject(unauthorized()),
    );
  }

  it('asks for an email address without the sentence of a sign-in that ended there', async () => {
    fetchApplicantApplication.mockRejectedValue(unauthorized());
    const wrapper = await mountPage();
    expect(has(wrapper, 'vendor-sign-in-error')).toBe(true);

    await moveToAutumnFair();

    expect(wrapper.get('[data-testid="vendor-page-market-name"]').text()).toBe('Autumn Fair');
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(has(wrapper, 'vendor-sign-in-error')).toBe(false);
  });

  it('says nothing of a sign-out that failed there', async () => {
    rememberedAtAutumnFair();
    endRememberedSignIn.mockRejectedValue(new AxiosError('Network Error', 'ERR_NETWORK'));
    const wrapper = await mountPage();
    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');
    await flushPromises();
    expect(has(wrapper, 'vendor-page-sign-out-error')).toBe(true);

    await moveToAutumnFair();

    expect(has(wrapper, 'vendor-page-status')).toBe(true);
    expect(has(wrapper, 'vendor-page-sign-out-error')).toBe(false);
  });

  it('says nothing of a sign-out from there that fails after the move', async () => {
    rememberedAtAutumnFair();
    let failTheSignOut: (error: AxiosError) => void = () => {};
    endRememberedSignIn.mockReturnValue(new Promise((_, reject) => (failTheSignOut = reject)));
    const wrapper = await mountPage();
    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');

    await moveToAutumnFair();
    failTheSignOut(new AxiosError('Network Error', 'ERR_NETWORK'));
    await flushPromises();

    expect(has(wrapper, 'vendor-page-status')).toBe(true);
    expect(has(wrapper, 'vendor-page-sign-out-error')).toBe(false);
  });

  it('keeps the next market signed in, its answers kept, when a sign-out from there lands after the move', async () => {
    rememberedAtAutumnFair();
    let landTheSignOut: () => void = () => {};
    endRememberedSignIn.mockReturnValue(new Promise<void>((resolve) => (landTheSignOut = resolve)));
    const wrapper = await mountPage();
    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');

    await moveToAutumnFair();
    await wrapper.get('[data-testid="vendor-page-edit-btn"]').trigger('click');
    await wrapper.get('[data-testid="apply-input-business_name"]').setValue('Autumn Prints');
    await flushPromises();
    expect(keptDraft()).toMatchObject({ marketSlug: 'autumn-fair' });
    landTheSignOut();
    await flushPromises();

    expect(has(wrapper, 'vendor-page-status')).toBe(true);
    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(false);
    expect(keptDraft()).toMatchObject({
      marketSlug: 'autumn-fair',
      formData: { business_name: 'Autumn Prints' },
    });
  });

  it('ends the sign-in left behind when its sign-out lands on a market not signed in to', async () => {
    let landTheSignOut: () => void = () => {};
    endRememberedSignIn.mockReturnValue(new Promise<void>((resolve) => (landTheSignOut = resolve)));
    const wrapper = await mountPage();
    await wrapper.get('[data-testid="vendor-page-sign-out-btn"]').trigger('click');

    await moveToAutumnFair();
    landTheSignOut();
    await flushPromises();

    expect(has(wrapper, 'vendor-sign-in-email-input')).toBe(true);
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it("offers the next market's own Sign out, which a sign-out from there never settles", async () => {
    rememberedAtAutumnFair();
    let landTheSignOut: () => void = () => {};
    endRememberedSignIn.mockImplementation((slug: string) =>
      slug === 'spring-market'
        ? new Promise<void>((resolve) => (landTheSignOut = resolve))
        : new Promise<void>(() => {}),
    );
    const wrapper = await mountPage();
    const signOutButton = () =>
      wrapper.get<HTMLButtonElement>('[data-testid="vendor-page-sign-out-btn"]');
    await signOutButton().trigger('click');
    expect(signOutButton().element.disabled).toBe(true);

    await moveToAutumnFair();
    expect(signOutButton().element.disabled).toBe(false);
    expect(signOutButton().text()).toBe('Sign out');

    await signOutButton().trigger('click');
    landTheSignOut();
    await flushPromises();

    expect(signOutButton().element.disabled).toBe(true);
  });
});

describe("the organization's band on the vendor page", () => {
  const RED = { organizationName: 'Night Market Co', colour: '#c8102e', logoVersion: '7' };
  const worn = () => document.documentElement.style.getPropertyValue('--brand-fill');
  const spyOnReads = () => vi.spyOn(api, 'get');
  let logoRead: ReturnType<typeof spyOnReads>;

  beforeEach(() => {
    logoRead = spyOnReads().mockResolvedValue({ data: new Blob(['a logo']) });
    fetchApplicantApplication.mockResolvedValue(application());
  });
  afterEach(() => logoRead.mockRestore());

  describe.each([
    ['signed out', () => {}],
    ['signed in', signIn],
  ])('%s', (_name, arrive) => {
    beforeEach(arrive);

    it('draws the lower band, with what the page says about the market under it', async () => {
      fetchVendorPage.mockResolvedValue(pageOf({ look: RED }));
      const wrapper = await mountPage();

      const band = wrapper.get('header');
      expect(band.classes()).toContain('organization-band--lower');
      expect(band.text()).toContain('Night Market Co');
      expect(band.get('h1').attributes('data-testid')).toBe('vendor-page-market-name');
      expect(band.find('[data-testid="organization-logo"]').exists()).toBe(true);
      expect(band.find('[data-testid="vendor-page-dates"]').exists()).toBe(false);
      expect(has(wrapper, 'vendor-page-dates')).toBe(true);
      expect(wrapper.findAll('h1')).toHaveLength(1);
      expect(logoRead).toHaveBeenCalledWith('/public/markets/spring-market/logo?v=7', {
        responseType: 'blob',
      });
      expect(worn()).toBe('#c8102e');

      wrapper.unmount();
      expect(worn()).toBe('');
    });

    it('keeps the facts in the header, and names no organization, where there is no look', async () => {
      fetchVendorPage.mockResolvedValue(pageOf());
      const wrapper = await mountPage();

      const header = wrapper.get('header');
      expect(header.find('[data-testid="vendor-page-dates"]').exists()).toBe(true);
      expect(header.text()).not.toContain('Night Market Co');
      expect(logoRead).not.toHaveBeenCalled();
      expect(worn()).toBe('');
      wrapper.unmount();
    });
  });

  it("changes the band with the address on a move to another market's vendor page", async () => {
    let answerTheMarketLeft: (read: VendorPageRead) => void = () => {};
    const sage = { organizationName: 'Harvest Hall', colour: '#36826f', logoVersion: null };
    fetchVendorPage.mockImplementation((slug) =>
      slug === 'spring-market'
        ? new Promise((resolve) => (answerTheMarketLeft = resolve))
        : Promise.resolve(pageOf({ marketName: 'Autumn Fair', look: sage })),
    );
    const wrapper = await mountPage();

    routing.route.params = { marketSlug: 'autumn-fair' };
    await flushPromises();
    answerTheMarketLeft(pageOf({ look: RED }));
    await flushPromises();

    expect(wrapper.get('header').text()).toContain('Autumn Fair');
    expect(wrapper.get('header').text()).toContain('Harvest Hall');
    expect(worn()).toBe('#36826f');
    wrapper.unmount();
  });

  it("keeps the band while the vendor's answers are read after signing in on the page", async () => {
    fetchVendorPage.mockResolvedValue(pageOf({ look: RED }));
    requestLoginCode.mockResolvedValue({ message: "We've sent a code to this address." });
    verifyLoginCode.mockResolvedValue({
      success: true,
      marketId: 'market-1',
      applicantEmail: 'vendor@example.com',
      token: 'a-token',
    });
    fetchApplicantApplication.mockReturnValue(new Promise(() => {}));
    const wrapper = await mountPage();
    const band = wrapper.get('header').element;

    await signInWithACode(wrapper);

    expect(has(wrapper, 'vendor-page-loading')).toBe(true);
    expect(wrapper.get('header').element).toBe(band);
    expect(worn()).toBe('#c8102e');
    expect(logoRead).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it.each<[string, VendorPageRead | Promise<VendorPageRead>]>([
    ['still loading', new Promise<VendorPageRead>(() => {})],
    ['that failed', NEVER_ANSWERED],
    ['not found', NOT_FOUND],
  ])('has no band and wears no colour on a page %s', async (_name, read) => {
    fetchVendorPage.mockReturnValue(Promise.resolve(read));
    const wrapper = await mountPage();

    expect(wrapper.find('header').exists()).toBe(false);
    expect(worn()).toBe('');
    wrapper.unmount();
  });
});

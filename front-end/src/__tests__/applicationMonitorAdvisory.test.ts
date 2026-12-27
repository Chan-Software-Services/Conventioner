import { describe, expect, it, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import ApplicationMonitor from '@/components/application/ApplicationMonitor.vue';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import { servedReview } from './support/servedReview';

const fetchMarketApplications = vi.fn();

vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  const answered = () => Promise.resolve({ data: {} });
  return { ...actual, api: { get: answered, post: answered, put: answered, delete: answered } };
});

vi.mock('@/utils/applicantApi', () => ({
  fetchMarketApplications: (id: string) => fetchMarketApplications(id),
  reviewApplication: vi.fn(),
  publishResults: vi.fn(),
}));

function application(email: string): Application {
  return {
    id: email,
    marketId: 'm1',
    applicantEmail: email,
    status: ApplicationStatus.Open,
    ...servedReview('open'),
    formData: {},
    submittedAt: '2026-09-15T14:20:18.000Z',
  } as unknown as Application;
}

const market = { id: 'm1', applicationForm: { fields: [] } } as unknown as Market;

async function advisory(): Promise<string> {
  const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
  await vi.waitFor(() => {
    expect(wrapper.find('[data-testid="app-monitor-advisory"]').exists()).toBe(true);
  });
  return wrapper.get('[data-testid="app-monitor-advisory"]').text().replace(/\s+/g, ' ');
}

describe('the triage advisory', () => {
  beforeEach(() => {
    fetchMarketApplications.mockResolvedValue([application('nadia@ember.test')]);
  });

  it('says the form is frozen, rather than advising an edit that would be refused', async () => {
    const text = await advisory();

    expect(text).toContain('frozen for this market');
    expect(text).not.toContain('Application Form tab');
  });

  it('describes the market in front of the reviewer', async () => {
    expect(await advisory()).toContain('asks only the essential questions');
  });
});

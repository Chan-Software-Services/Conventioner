import { describe, expect, it, vi } from 'vitest';
import { mount, RouterLinkStub } from '@vue/test-utils';

import PhaseRail from '@/components/PhaseRail.vue';
import {
  IntakeMode,
  MarketPhase,
  type Market,
  type PreconditionResult,
} from '@/assets/types/datatypes';
import {
  ADMIN_ANSWERS,
  answersRefusing,
  EDITOR_ANSWERS,
  VIEWER_ANSWERS,
} from './support/servedAnswers';
import { MarketAction } from '@/utils/marketActions';

const here = vi.hoisted(() => ({
  path: '/markets/market-1/form',
  query: {} as Record<string, string>,
}));

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => here,
}));

const NO_LOCATION: PreconditionResult = {
  id: 'setup_has_a_location',
  passed: false,
  message: 'This market has no location. Add one on Market Setup.',
  resolutionLink: 'setup',
  resolutionLabel: 'Add a location',
  resolutionAction: MarketAction.ChangeSetup,
};

const ASKS_NOTHING: PreconditionResult = {
  id: 'form_has_fields',
  passed: false,
  message: 'The application form asks nothing.',
  resolutionLink: null,
  resolutionLabel: null,
};

function railFor(
  blockers: PreconditionResult[],
  overrides: Partial<Market> = {},
  at = '/markets/market-1/form',
) {
  const [path, query] = at.split('?');
  here.path = path;
  here.query = Object.fromEntries(new URLSearchParams(query ?? ''));
  return mount(PhaseRail, {
    props: {
      market: {
        id: 'market-1',
        name: 'Riverside',
        phase: MarketPhase.Draft,
        transitionBlockers: { [MarketPhase.Applications]: blockers },
        actionRefusals: answersRefusing(),
        ...overrides,
      } as Market,
    },
    global: { stubs: { Teleport: true, BlockerPanel: true, RouterLink: RouterLinkStub } },
  });
}

const move = '[data-testid="phase-transition-applications"]';
const fix = '[data-testid="phase-rail-fix"]';

describe('a refused move offers its fix', () => {
  it('as the main button, named by the guard, leading to its page', () => {
    const rail = railFor([NO_LOCATION]);

    const button = rail.get(fix);
    expect(button.text()).toBe('Add a location');
    expect(button.getComponent(RouterLinkStub).props('to')).toBe('/markets/market-1/setup');
    expect(button.classes()).toContain('rail-button--forward');
  });

  it('with the move waiting disabled beside it, saying why', () => {
    const rail = railFor([NO_LOCATION]);

    const waiting = rail.get(move);
    expect(waiting.attributes('disabled')).toBeDefined();
    expect(waiting.classes()).not.toContain('rail-button--forward');
    expect(waiting.classes()).toContain('btn--secondary');
    expect(waiting.attributes('aria-describedby')).toBe('phase-rail-next');
  });

  it('once, not again as a link in the sentence', () => {
    const rail = railFor([NO_LOCATION]);

    expect(rail.get('[data-testid="phase-rail-next"]').text()).toContain('no location');
    expect(rail.find('[data-testid="phase-rail-next-link"]').exists()).toBe(false);
  });

  it('and the move is the main button again once nothing refuses it', () => {
    const rail = railFor([]);

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.get(move).attributes('disabled')).toBeUndefined();
    expect(rail.get(move).classes()).toContain('rail-button--forward');
  });
});

const A_QUESTION = {
  applicationForm: { fields: [{ key: 'shop', label: 'Shop', type: 'text' }] },
} as unknown as Partial<Market>;

describe('a fix that names a step of a page', () => {
  const UNDECIDED: PreconditionResult = {
    id: 'review_highlights_decided',
    passed: false,
    message: 'Nothing says what a reviewer reads first.',
    resolutionLink: 'form?step=review',
    resolutionLabel: 'Decide what reviewers read first',
    resolutionAction: MarketAction.ChangeForm,
  };

  it('leads there from another step of the same page', () => {
    const rail = railFor([UNDECIDED], A_QUESTION, '/markets/market-1/form?step=questions');

    expect(rail.get(fix).getComponent(RouterLinkStub).props('to')).toBe(
      '/markets/market-1/form?step=review',
    );
  });

  it('leads there from the page with no step named, and from another page', () => {
    for (const at of ['/markets/market-1/form', '/markets/market-1/setup']) {
      const rail = railFor([UNDECIDED], A_QUESTION, at);

      expect(rail.get(fix).text()).toBe('Decide what reviewers read first');
    }
  });

  it('is not offered on the step itself', () => {
    const rail = railFor([UNDECIDED], A_QUESTION, '/markets/market-1/form?step=review');

    expect(rail.find(fix).exists()).toBe(false);
  });

  it('leaves a link that names no query here whatever view the page keeps in its own', () => {
    const UNREVIEWED: PreconditionResult = {
      id: 'all_applications_reviewed',
      passed: false,
      message: '2 applications are still open.',
      resolutionLink: 'applications',
      resolutionLabel: 'Finish deciding',
      resolutionAction: MarketAction.GiveVerdicts,
    };
    const rail = railFor([UNREVIEWED], {}, '/markets/market-1/applications?view=one');

    expect(rail.find(fix).exists()).toBe(false);
  });
});

describe('the form before Review setup', () => {
  const UNDECIDED: PreconditionResult = {
    id: 'review_highlights_decided',
    passed: false,
    message: 'Nothing says what a reviewer reads first.',
    resolutionLink: 'form?step=review',
    resolutionLabel: 'Decide what reviewers read first',
    resolutionAction: MarketAction.ChangeForm,
  };

  it('leads to Your questions, with the move waiting disabled beside it', () => {
    const rail = railFor([UNDECIDED], { intakeMode: IntakeMode.Form }, '/markets/market-1/setup');

    const button = rail.get(fix);
    expect(button.text()).toBe('Add your questions');
    expect(button.getComponent(RouterLinkStub).props('to')).toBe(
      '/markets/market-1/form?step=questions',
    );
    expect(rail.get(move).attributes('disabled')).toBeDefined();
  });

  it('leads a Google Form market to the start from its responses', () => {
    const rail = railFor([UNDECIDED], { intakeMode: IntakeMode.Csv }, '/markets/market-1/setup');

    const button = rail.get(fix);
    expect(button.text()).toBe('Draft from your Google Form');
    expect(button.getComponent(RouterLinkStub).props('to')).toBe(
      '/markets/market-1/start-from-csv',
    );
  });

  it('is not offered on Your questions itself', () => {
    const rail = railFor(
      [UNDECIDED],
      { intakeMode: IntakeMode.Form },
      '/markets/market-1/form?step=questions',
    );

    expect(rail.find(fix).exists()).toBe(false);
  });
});

describe('before a run', () => {
  const NOT_RUN: PreconditionResult = {
    id: 'assignment_computed',
    passed: false,
    message: 'No tables have been allocated for this market. Allocate tables first.',
    resolutionLink: 'settings',
    resolutionLabel: 'Allocate tables',
    resolutionAction: MarketAction.Assign,
  };

  it('Publish waits on allocating tables, offered from any other page', () => {
    const rail = railFor(
      [],
      {
        phase: MarketPhase.Assignment,
        transitionBlockers: { [MarketPhase.MarketDays]: [NOT_RUN] },
      },
      '/markets/market-1/applications',
    );

    const button = rail.get(fix);
    expect(button.text()).toBe('Allocate tables');
    expect(button.getComponent(RouterLinkStub).props('to')).toBe('/markets/market-1/settings');
    expect(
      rail.get('[data-testid="phase-transition-market_days"]').attributes('disabled'),
    ).toBeDefined();
  });
});

describe('no fix is offered', () => {
  it('for a reason no one page resolves: the sentence says it', () => {
    const rail = railFor([ASKS_NOTHING]);

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.get('[data-testid="phase-rail-next"]').text()).toContain('asks nothing');
  });

  it('on the page that holds the fix, which is already in front of the organizer', () => {
    const rail = railFor([NO_LOCATION], {}, '/markets/market-1/setup');

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.get(move).attributes('disabled')).toBeDefined();
  });

  it('to someone the move is not theirs to make, whose sentence still names where it is fixed', () => {
    const rail = railFor([NO_LOCATION], {
      actionRefusals: answersRefusing(MarketAction.MovePhase),
    });

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.get('[data-testid="phase-rail-next-link"]').text()).toBe('Add a location');
  });
});

describe('a remedy or a step is offered only to someone who may take it', () => {
  const NO_DATES: PreconditionResult = {
    id: 'setup_has_dates',
    passed: false,
    message: 'This market has no dates. Pick them on Market Setup.',
    resolutionLink: 'setup',
    resolutionLabel: 'Pick market dates',
    resolutionAction: MarketAction.ChangeSetup,
  };
  const next = '[data-testid="phase-rail-next"]';
  const nextLink = '[data-testid="phase-rail-next-link"]';
  const draftMissingDates = (actionRefusals: Record<string, string | null>) =>
    railFor([NO_DATES], { actionRefusals }, '/markets/market-1/tools');

  it('a Viewer reads what they may do in a draft missing dates, and is offered no fix', () => {
    const rail = draftMissingDates(VIEWER_ANSWERS);

    expect(rail.get(next).text()).toContain(
      'The market is being planned. Read its plan on Market Setup.',
    );
    expect(rail.get(next).text()).not.toContain('Pick them');
    expect(rail.find(fix).exists()).toBe(false);
    const link = rail.get(nextLink);
    expect(link.text()).toBe('Go there');
    expect(link.getComponent(RouterLinkStub).props('to')).toBe('/markets/market-1/setup');
  });

  it('an Editor, who may change the setup, is still led to pick the dates', () => {
    const rail = draftMissingDates(EDITOR_ANSWERS);

    expect(rail.find(fix).exists()).toBe(false);
    const link = rail.get(nextLink);
    expect(link.text()).toBe('Pick market dates');
    expect(link.getComponent(RouterLinkStub).props('to')).toBe('/markets/market-1/setup');
  });

  it('an Admin is offered the fix as before', () => {
    const rail = draftMissingDates(ADMIN_ANSWERS);

    expect(rail.get(fix).text()).toBe('Pick market dates');
    expect(rail.find(nextLink).exists()).toBe(false);
  });

  it('an Admin whose table refuses the setup is offered neither the fix nor its link', () => {
    const rail = draftMissingDates(answersRefusing(MarketAction.ChangeSetup));

    expect(rail.get(next).text()).not.toContain('Pick them');
    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.get(nextLink).text()).not.toBe('Pick market dates');
    expect(rail.get(move).attributes('disabled')).toBeDefined();
  });

  it('a blocker that names no action, from an older server, offers nothing', () => {
    const older = { ...NO_DATES, resolutionAction: undefined };
    const rail = railFor([older], { actionRefusals: ADMIN_ANSWERS }, '/markets/market-1/tools');

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.find(nextLink).exists()).toBe(false);
  });

  describe('at the door, from another tab', () => {
    const door = (actionRefusals: Record<string, string | null>) =>
      railFor(
        [],
        { phase: MarketPhase.MarketDays, transitionBlockers: {}, actionRefusals },
        '/markets/market-1/tools',
      );

    it('a Viewer, who may not check vendors in, is told to follow who has come, and led there', () => {
      const rail = door(VIEWER_ANSWERS);

      expect(rail.get(next).text()).toContain('Follow who has checked in at the door.');
      expect(rail.get(next).text()).not.toContain('Check vendors in');
      const link = rail.get(nextLink);
      expect(link.text()).toBe('Go there');
      expect(link.getComponent(RouterLinkStub).props('to')).toBe('/markets/market-1/attendance');
    });

    it('someone the table refuses even a read of the market is led nowhere', () => {
      const rail = door(answersRefusing(MarketAction.CheckIn, MarketAction.Read));

      expect(rail.find(nextLink).exists()).toBe(false);
    });

    it('an Editor, who may, is', () => {
      const rail = door(EDITOR_ANSWERS);

      const link = rail.get(nextLink);
      expect(link.text()).toBe('Go there');
      expect(link.getComponent(RouterLinkStub).props('to')).toBe('/markets/market-1/attendance');
    });
  });
});

describe('a remedy the server refuses is never offered', () => {
  const NOT_RUN: PreconditionResult = {
    id: 'assignment_computed',
    passed: false,
    message:
      'No tables have been allocated for this market, so its vendor page could not tell anyone where to stand. Allocate tables first.',
    resolutionLink: 'settings',
    resolutionLabel: 'Allocate tables',
    resolutionAction: MarketAction.Assign,
  };
  const UNTOLD: PreconditionResult = {
    id: 'results_published',
    passed: false,
    message: 'Vendors have not been told whether they have a table.',
    resolutionLink: 'applications',
    resolutionLabel: 'Publish results',
    resolutionAction: MarketAction.PublishResults,
  };
  const SETTLED =
    'The table allocation for this market is settled. Change a single assignment on the Assignments page instead of allocating tables again.';
  const OUTSIDE_ASSIGNMENT = 'Results are published from the assignment phase.';
  const nextLink = '[data-testid="phase-rail-next-link"]';
  const inOffers = (blockers: PreconditionResult[], overrides: Partial<Market> = {}) =>
    railFor(
      [],
      {
        phase: MarketPhase.Offers,
        allocation: 'none',
        assignRefusalReason: SETTLED,
        publishWaitsReason: OUTSIDE_ASSIGNMENT,
        transitionBlockers: { [MarketPhase.MarketDays]: blockers },
        ...overrides,
      },
      '/markets/market-1/assignments',
    );

  it('in Offers with nothing stored, no Allocate tables, as a button or as a link', () => {
    const rail = inOffers([NOT_RUN]);

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.find(nextLink).exists()).toBe(false);
    expect(
      rail.get('[data-testid="phase-transition-market_days"]').attributes('disabled'),
    ).toBeDefined();
  });

  it('in Offers with an allocation stored, no Publish results, as a button or as a link', () => {
    const rail = inOffers([UNTOLD], { allocation: 'current' });

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.find(nextLink).exists()).toBe(false);
  });

  it('in Assignment, where the server takes them, both are offered as before', () => {
    const inAssignment = (blocker: PreconditionResult, overrides: Partial<Market>) =>
      railFor(
        [],
        {
          phase: MarketPhase.Assignment,
          transitionBlockers: { [MarketPhase.MarketDays]: [blocker] },
          assignRefusalReason: null,
          publishWaitsReason: null,
          ...overrides,
        },
        '/markets/market-1/assignments',
      );

    expect(inAssignment(UNTOLD, { allocation: 'current' }).get(fix).text()).toBe('Publish results');
    expect(
      inAssignment({ ...NOT_RUN, id: 'assignment_after_review' }, { allocation: 'stale' })
        .get(fix)
        .text(),
    ).toBe('Allocate tables');
  });

  const OUT_OF_DATE =
    'The table allocation is out of date. Allocate tables again before publishing, so applicants are told what the market will hold.';
  const staleInAssignment = (overrides: Partial<Market> = {}) =>
    railFor(
      [],
      {
        phase: MarketPhase.Assignment,
        allocation: 'stale',
        transitionBlockers: { [MarketPhase.MarketDays]: [UNTOLD] },
        assignRefusalReason: null,
        publishWaitsReason: OUT_OF_DATE,
        ...overrides,
      },
      '/markets/market-1/assignments',
    );

  it('a stale run is offered a new one, in the words of why it may not be published', () => {
    const rail = staleInAssignment();

    const button = rail.get(fix);
    expect(button.text()).toBe('Allocate tables');
    expect(button.getComponent(RouterLinkStub).props('to')).toBe('/markets/market-1/settings');
    expect(rail.get('[data-testid="phase-rail-next"]').text()).toBe(
      `To publish market: ${OUT_OF_DATE}`,
    );
  });

  it('a stale run is offered nothing where the server refuses a run too', () => {
    const rail = staleInAssignment({ assignRefusalReason: 'Results are already published.' });

    expect(rail.find(fix).exists()).toBe(false);
    expect(rail.find(nextLink).exists()).toBe(false);
  });

  it('an unread answer leaves the remedy to the role, as an older server served it', () => {
    const rail = inOffers([NOT_RUN], {
      assignRefusalReason: undefined,
      publishWaitsReason: undefined,
    });

    expect(rail.get(fix).text()).toBe('Allocate tables');
  });
});

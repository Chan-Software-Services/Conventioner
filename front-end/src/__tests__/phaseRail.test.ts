/**
 * The rail: the lifecycle as a band below the market header (`E10/F01`).
 *
 * It replaces a strip of coloured pills that floated above the card, labelled "Current Phase:" in
 * white on a white page, and drew every transition as an advance - including the one
 * unambiguously backwards edge in the machine.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import PhaseRail from '@/components/PhaseRail.vue';
import { IntakeMode, MarketPhase, type Market } from '@/assets/types/datatypes';
import { movesServedFrom } from './support/servedMoves';
import { answersRefusing } from './support/servedAnswers';
import { MarketAction } from '@/utils/marketActions';

function railFor(phase: MarketPhase, overrides: Partial<Market> = {}) {
  return mount(PhaseRail, {
    props: {
      market: {
        id: 'market-1',
        name: 'Riverside',
        phase,
        transitionBlockers: movesServedFrom(phase),
        actionRefusals: answersRefusing(),
        ...overrides,
      } as Market,
    },
    global: { stubs: { Teleport: true, BlockerPanel: true } },
  });
}

describe('the spine', () => {
  it('draws every stage of the lifecycle, offers excluded', () => {
    const labels = railFor(MarketPhase.Draft, { intakeMode: IntakeMode.Form })
      .findAll('.phase-step')
      .map((step) => step.attributes('data-phase'));

    expect(labels).toEqual(['draft', 'applications', 'assignment', 'market_days', 'archived']);
  });

  it('marks where the market is, and fills what it has passed', () => {
    const steps = railFor(MarketPhase.Assignment, { intakeMode: IntakeMode.Form }).findAll(
      '.phase-step',
    );
    const states = Object.fromEntries(
      steps.map((s) => [s.attributes('data-phase'), s.attributes('data-state')]),
    );

    expect(states.draft).toBe('done');
    expect(states.applications).toBe('done');
    expect(states.assignment).toBe('current');
    expect(states.market_days).toBe('todo');
  });

  it('labels every stage in words a person reads', () => {
    const rail = railFor(MarketPhase.Draft, { intakeMode: IntakeMode.Form });

    expect(rail.get('[data-phase="applications"]').text()).toBe('Applications');
    expect(rail.text()).toContain('Market Days');
  });

  it("names a Google Form market's stage Review (E38/F04/S01)", () => {
    const rail = railFor(MarketPhase.Draft, { intakeMode: IntakeMode.Csv });

    expect(rail.get('[data-phase="applications"]').text()).toBe('Review');
    expect(rail.text()).not.toContain('Applications');
    expect(rail.get('[data-testid="phase-transition-applications"]').text()).toBe('Begin review');
  });
});

describe('the actions', () => {
  it('puts the one step onward on the rail itself', () => {
    const rail = railFor(MarketPhase.Applications);

    expect(rail.get('[data-testid="phase-transition-assignment"]').text()).toBe('Begin assignment');
  });

  it('does not present reopening for editing as an advance', async () => {
    // The hole in the special cases this replaces: the move back to draft fell through to
    // `advance` and was drawn as the way onward.
    const rail = railFor(MarketPhase.Applications);

    expect(rail.find('[data-testid="phase-transition-draft"]').exists()).toBe(false);

    await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');
    const reopen = rail.get('[data-testid="phase-transition-draft"]');
    expect(reopen.attributes('data-direction')).toBe('back');
    expect(reopen.text()).toBe('Reopen for editing');
  });

  it('names its moves and their confirmations in sentence case (T181)', async () => {
    const rail = railFor(MarketPhase.Assignment, { intakeMode: IntakeMode.Form });

    const publish = rail.get('[data-testid="phase-transition-market_days"]');
    expect(publish.text()).toBe('Publish market');
    await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');
    expect(rail.get('[data-testid="phase-transition-archived"]').text()).toBe('Archive market');

    await publish.trigger('click');
    await flushPromises();
    const confirm = rail.get('[data-testid="sweep-confirm-window"]');
    expect(confirm.get('h2').text()).toBe('Publish market?');
    expect(rail.get('[data-testid="sweep-confirm-submit-button"]').text()).toBe('Publish market');
  });

  it('ends the menu with archiving, after the moves back', async () => {
    const rail = railFor(MarketPhase.Applications);

    await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');
    const items = rail.findAll('[role="menuitem"]').map((item) => item.attributes('data-testid'));
    expect(items).toEqual([
      'phase-rail-action-redo-import',
      'phase-transition-draft',
      'phase-transition-archived',
    ]);
  });

  it('keeps archiving out of the forward action, in every phase', async () => {
    for (const phase of [MarketPhase.Draft, MarketPhase.Applications, MarketPhase.Assignment]) {
      const rail = railFor(phase);
      expect(rail.find('[data-testid="phase-transition-archived"]').exists()).toBe(false);

      await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');
      expect(
        rail.get('[data-testid="phase-transition-archived"]').attributes('data-direction'),
      ).toBe('end');
    }
  });

  it('gives focus back to the menu button when a move it opened a confirm for is cancelled', async () => {
    // The menu item that opened the confirm goes with the menu, so the dialog had nowhere to give
    // focus back to (T45).
    const rail = mount(PhaseRail, {
      props: {
        market: {
          id: 'market-1',
          name: 'Riverside',
          phase: MarketPhase.Draft,
          transitionBlockers: movesServedFrom(MarketPhase.Draft),
          actionRefusals: answersRefusing(),
        } as Market,
      },
      global: { stubs: { BlockerPanel: true } },
      attachTo: document.body,
    });
    const more = rail.get<HTMLButtonElement>('[data-testid="phase-rail-menu-button"]').element;
    more.focus();
    more.click();
    await flushPromises();
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');

    rail.get<HTMLButtonElement>('[data-testid="phase-transition-archived"]').element.click();
    await flushPromises();
    expect(document.querySelector('[data-testid="archive-confirm-window"]')).not.toBeNull();

    document
      .querySelector<HTMLButtonElement>('[data-testid="archive-confirm-cancel-button"]')!
      .click();
    await flushPromises();
    expect(document.querySelector('[data-testid="archive-confirm-window"]')).toBeNull();
    expect(document.activeElement).toBe(more);
    rail.unmount();
  });

  it('offers nothing onward from the end', () => {
    const rail = railFor(MarketPhase.Archived);

    expect(rail.find('.rail-button--forward').exists()).toBe(false);
  });

  it('offers no phase move to someone the table does not let move it (bug 37, E39/F01/S02)', () => {
    // Moving the phase is the table's row; an Editor or a Viewer was offered every move, and each
    // failed with a 403 in small red text under the rail.
    const rail = railFor(MarketPhase.Applications, {
      intakeMode: IntakeMode.Csv,
      actionRefusals: answersRefusing(
        MarketAction.MovePhase,
        MarketAction.ImportApplications,
        MarketAction.StopApplications,
      ),
    });

    expect(rail.find('.rail-button--forward').exists()).toBe(false);
    expect(rail.find('[data-testid="phase-rail-menu-button"]').exists()).toBe(false);
    // The rail still says where the market stands.
    expect(rail.find('[data-testid="phase-rail-current"]').text()).toContain('Review');
  });
});

describe('a market that left the spine', () => {
  it('says in words that it is over, rather than only striking the rail through', () => {
    // The prototype settled this: strikethrough alone reads as stopped, not as archived - a
    // reader cannot tell a deliberately-ended rail from a broken one.
    const rail = railFor(MarketPhase.Archived);

    expect(rail.get('[data-testid="phase-rail-frozen"]').text()).toContain(
      'This market is archived',
    );
  });

  function statesOf(rail: ReturnType<typeof railFor>) {
    return Object.fromEntries(
      rail
        .findAll('.phase-step')
        .map((s) => [s.attributes('data-phase'), s.attributes('data-state')]),
    );
  }

  function archivedHaving(phasesReached: string[], phaseRecordComplete = true) {
    return railFor(MarketPhase.Archived, { phasesReached, phaseRecordComplete });
  }

  it('freezes at the furthest stage its record reached, and says what became of it', () => {
    const assigned = archivedHaving(['draft', 'applications', 'assignment', 'archived']);

    expect(assigned.get('[data-testid="phase-rail-frozen"]').text()).toContain('never published');
    const states = statesOf(assigned);
    expect(states.assignment).toBe('done');
    expect(states.market_days).toBe('frozen');
  });

  it('says a market that ran ran, which evidence alone never could (bug 8)', () => {
    const ran = archivedHaving(['draft', 'assignment', 'market_days', 'archived']);

    expect(ran.get('[data-testid="phase-rail-frozen"]').text()).toContain(
      'It was published and ran its market days.',
    );
    expect(statesOf(ran).market_days).toBe('done');
  });

  it('says a market opened applications though it went back to draft after', () => {
    const reopened = archivedHaving(['draft', 'applications', 'archived']);

    expect(reopened.text()).toContain('It opened applications but never allocated tables.');
  });

  it('says it was abandoned when its record never left draft', () => {
    expect(archivedHaving(['draft', 'archived']).text()).toContain(
      'abandoned before it opened applications',
    );
  });

  describe('when the market predates its record', () => {
    it('says what it can prove and nothing about what it cannot', () => {
      const rail = archivedHaving(['draft', 'assignment', 'archived'], false);
      const note = rail.get('[data-testid="phase-rail-frozen"]').text();

      expect(note).toContain('Its tables were allocated.');
      expect(note).not.toContain('never');
    });

    it('strikes nothing through, since a stage it is not known to have reached is unknown', () => {
      const states = statesOf(archivedHaving(['draft', 'assignment', 'archived'], false));

      expect(states.assignment).toBe('done');
      expect(states.market_days).toBe('todo');
    });

    it('says only that it is archived when it can prove nothing', () => {
      const note = archivedHaving(['draft', 'archived'], false)
        .get('[data-testid="phase-rail-frozen"]')
        .text();

      expect(note.trim()).toBe('This market is archived.');
    });
  });
});

describe('the check-in page (ADR 0022)', () => {
  it('is gone from the rail in every phase: vendors check in on their vendor page', () => {
    for (const phase of [MarketPhase.MarketDays, MarketPhase.Archived]) {
      const rail = railFor(phase, {
        slug: 'riverside-market',
        intakeMode: 'form',
        phasesReached: [MarketPhase.MarketDays],
      } as Partial<Market>);
      expect(rail.find('[data-testid="phase-rail-checkin"]').exists()).toBe(false);
      expect(rail.text()).not.toContain('/riverside-market/check-in');
    }
  });
});

describe('an address on a phone (T142)', () => {
  /** A window that answers the phone break's media query as `phone` says. */
  function windowOf(phone: boolean) {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: phone && query === '(width <= 640px)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  }

  afterEach(() => vi.unstubAllGlobals());

  const running = { slug: 'riverside-market', intakeMode: 'form' } as Partial<Market>;

  it('keeps both addresses off the rail, so the page below starts a row higher', () => {
    windowOf(true);
    const rail = railFor(MarketPhase.MarketDays, running);

    expect(rail.findAll('.url-chip')).toHaveLength(0);
    expect(rail.find('.phase-rail-end--addresses').exists()).toBe(false);
    expect(rail.find('.phase-rail-end--both').exists()).toBe(false);
    expect(rail.find('[data-testid="phase-rail-menu"]').exists()).toBe(false);
  });

  it('names each address as a row of More…, whose link carries the whole address', async () => {
    windowOf(true);
    const rail = railFor(MarketPhase.MarketDays, running);
    await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');

    const menu = rail.get('[data-testid="phase-rail-menu"]');
    for (const [testId, name, end] of [
      ['phase-rail-market-page', 'Market page', '/riverside-market'],
      ['phase-rail-vendor-page', 'Vendor page', '/riverside-market/vendor'],
    ]) {
      const row = menu.get(`[data-testid="${testId}"]`);
      const links = row.findAll('a');
      expect(links.map((link) => link.text())).toEqual([name]);
      expect(links[0].attributes('role')).toBe('menuitem');
      expect(links[0].attributes('href')).toMatch(new RegExp(`${end}$`));
      expect(links[0].attributes('title')).toBe(links[0].attributes('href'));
      expect(row.text()).not.toContain('riverside-market');
      const copy = row.get(`[data-testid="${testId}-copy"]`);
      expect(copy.text()).toBe(`Copy ${name.toLowerCase()} address`);
      expect(copy.attributes('role')).toBe('menuitem');
    }
  });

  it('opens More… for a market with no move or action, since it holds the addresses', async () => {
    windowOf(true);
    const rail = railFor(MarketPhase.Archived, {
      ...running,
      phasesReached: [MarketPhase.MarketDays],
    } as Partial<Market>);
    await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');

    const rows = rail.get('[data-testid="phase-rail-menu"]').findAll('[role="menuitem"]');
    expect(rows.map((row) => row.text())).toEqual([
      'Market page',
      'Copy market page address',
      'Vendor page',
      'Copy vendor page address',
    ]);
  });

  it('copies a whole address from the menu and confirms on the row copied alone', async () => {
    windowOf(true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const rail = railFor(MarketPhase.MarketDays, running);
    await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');

    await rail.get('[data-testid="phase-rail-vendor-page-copy"]').trigger('click');
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/riverside-market/vendor`);
    // The item is named by its words, so the confirmation is what a screen reader hears too.
    const vendorCopy = rail.get('[data-testid="phase-rail-vendor-page-copy"]');
    expect(vendorCopy.attributes('aria-label')).toBeUndefined();
    expect(vendorCopy.text()).toBe('Copied vendor page address');
    expect(rail.get('[data-testid="phase-rail-market-page-copy"]').text()).toBe(
      'Copy market page address',
    );
  });

  it('walks the addresses by the arrow keys', async () => {
    windowOf(true);
    const rail = mount(PhaseRail, {
      props: {
        market: {
          id: 'market-1',
          name: 'Riverside',
          phase: MarketPhase.MarketDays,
          transitionBlockers: movesServedFrom(MarketPhase.MarketDays),
          actionRefusals: answersRefusing(),
          ...running,
        } as Market,
      },
      global: { stubs: { Teleport: true, BlockerPanel: true } },
      attachTo: document.body,
    });
    rail.get<HTMLButtonElement>('[data-testid="phase-rail-menu-button"]').element.click();
    await flushPromises();
    const focused = () => document.activeElement?.getAttribute('data-testid');
    expect(focused()).toBe('phase-rail-market-page-link');

    const menu = rail.get('[data-testid="phase-rail-menu"]');
    await menu.trigger('keydown', { key: 'ArrowDown' });
    expect(focused()).toBe('phase-rail-market-page-copy');
    await menu.trigger('keydown', { key: 'ArrowDown' });
    expect(focused()).toBe('phase-rail-vendor-page-link');
    rail.unmount();
  });

  it('shows the address itself past the break', () => {
    windowOf(false);
    const rail = railFor(MarketPhase.MarketDays, running);

    const market = rail.get('[data-testid="phase-rail-market-page"]');
    expect(market.get('a').text()).toMatch(/\/riverside-market$/);
    expect(market.text()).toContain('Market page');
    const vendor = rail.get('[data-testid="phase-rail-vendor-page"]');
    expect(vendor.get('a').text()).toMatch(/\/riverside-market\/vendor$/);
    expect(vendor.text()).toContain('Vendor page');
    expect(rail.find('[data-testid="phase-rail-menu"]').exists()).toBe(false);
  });
});

describe("an archived market's addresses (E30/F01/S03)", () => {
  const ran = {
    slug: 'riverside-market',
    intakeMode: 'form',
    phasesReached: [MarketPhase.Draft, MarketPhase.MarketDays, MarketPhase.Archived],
    phaseRecordComplete: true,
  } as Partial<Market>;

  it('keeps the pages of a market that ran: its vendor page is where its vendors read where they sat', () => {
    const rail = railFor(MarketPhase.Archived, ran);
    expect(rail.get('[data-testid="phase-rail-market-page"]').get('a').attributes('href')).toMatch(
      /\/riverside-market$/,
    );
    expect(rail.get('[data-testid="phase-rail-vendor-page"]').get('a').attributes('href')).toMatch(
      /\/riverside-market\/vendor$/,
    );
  });

  it('drops both pages of a market archived without running', () => {
    const never = { ...ran, phasesReached: [MarketPhase.Draft, MarketPhase.Archived] };
    const rail = railFor(MarketPhase.Archived, never);
    expect(rail.find('[data-testid="phase-rail-market-page"]').exists()).toBe(false);
    expect(rail.find('[data-testid="phase-rail-vendor-page"]').exists()).toBe(false);
  });
});

describe('a phase the lifecycle does not draw', () => {
  it('gets its stage back when a market is actually in it', () => {
    // `offers` is off the spine because nothing sets `assignment_sent`. A market that reached it
    // anyway must still be marked somewhere: a rail with no marker says nothing about where the
    // market stands.
    const rail = railFor(MarketPhase.Offers);
    const phases = rail.findAll('.phase-step').map((s) => s.attributes('data-phase'));

    expect(phases).toContain('offers');
    // At the place the transition table puts it - after the phase it is reached from.
    expect(phases.indexOf('offers')).toBe(phases.indexOf('assignment') + 1);
    expect(rail.get('[data-testid="phase-rail-current"]').attributes('data-phase')).toBe('offers');
  });

  it('is never offered as a move, since nothing can ever get a market there (E30/F01/S04)', async () => {
    // "Send offers" sat in the assignment menu on both paths and always refused: nothing moves an
    // application past approved.
    const rail = railFor(MarketPhase.Assignment);
    await rail.get('[data-testid="phase-rail-menu-button"]').trigger('click');
    expect(rail.find('[data-testid="phase-transition-offers"]').exists()).toBe(false);
    expect(rail.find('[data-testid="phase-transition-archived"]').exists()).toBe(true);
  });

  it('keeps its ways out for a market that is in it anyway', async () => {
    const rail = railFor(MarketPhase.Offers);
    expect(rail.find('[data-testid="phase-transition-market_days"]').exists()).toBe(true);
  });

  it('is absent from every market that is not in it', () => {
    for (const phase of [MarketPhase.Assignment, MarketPhase.MarketDays, MarketPhase.Archived]) {
      const phases = railFor(phase)
        .findAll('.phase-step')
        .map((s) => s.attributes('data-phase'));
      expect(phases).not.toContain('offers');
    }
  });
});

describe("the market page's and the vendor page's addresses (ADR 0022, T469)", () => {
  const form = { slug: 'riverside-market', intakeMode: 'form' } as Partial<Market>;

  it.each([
    [MarketPhase.Draft, false],
    [MarketPhase.Applications, true],
    [MarketPhase.Assignment, true],
    [MarketPhase.MarketDays, true],
  ])('in %s, on a market whose vendors apply on its page: %s', (phase, shown) => {
    const rail = railFor(phase, form);
    const market = rail.find('[data-testid="phase-rail-market-page"]');
    const vendor = rail.find('[data-testid="phase-rail-vendor-page"]');
    expect(market.exists()).toBe(shown);
    expect(vendor.exists()).toBe(shown);
    if (shown) {
      expect(market.text()).toContain('Market page');
      expect(market.get('a').attributes('href')).toBe(`${window.location.origin}/riverside-market`);
      expect(vendor.text()).toContain('Vendor page');
      expect(vendor.get('a').attributes('href')).toBe(
        `${window.location.origin}/riverside-market/vendor`,
      );
    }
  });

  it('puts the market page first, for the public, then the vendor page', () => {
    const chips = railFor(MarketPhase.Applications, form)
      .findAll('.url-chip')
      .map((chip) => chip.attributes('data-testid'));
    expect(chips).toEqual(['phase-rail-market-page', 'phase-rail-vendor-page']);
  });

  it('encodes the slug in both addresses', () => {
    const rail = railFor(MarketPhase.Applications, { ...form, slug: 'café market' });
    expect(rail.get('[data-testid="phase-rail-market-page-link"]').attributes('href')).toBe(
      `${window.location.origin}/caf%C3%A9%20market`,
    );
    expect(rail.get('[data-testid="phase-rail-vendor-page-link"]').attributes('href')).toBe(
      `${window.location.origin}/caf%C3%A9%20market/vendor`,
    );
  });

  const csv = { ...form, intakeMode: 'csv' } as Partial<Market>;
  /** Whether the rail shares the market's pages: both chips, or neither. */
  const chipOn = (phase: MarketPhase, market: Partial<Market>) => {
    const rail = railFor(phase, market);
    const both = ['phase-rail-market-page', 'phase-rail-vendor-page'].map((id) =>
      rail.find(`[data-testid="${id}"]`).exists(),
    );
    expect(both[0]).toBe(both[1]);
    return both[1];
  };

  it('is not shown on a Google Form market before its results', () => {
    expect(chipOn(MarketPhase.Applications, csv)).toBe(false);
    expect(chipOn(MarketPhase.Assignment, csv)).toBe(false);
  });

  it('is shown on a Google Form market once its results are published', () => {
    const chip = railFor(MarketPhase.Assignment, { ...csv, resultsPublished: true }).get(
      '[data-testid="phase-rail-vendor-page"]',
    );
    expect(chip.get('a').attributes('href')).toMatch(/\/riverside-market\/vendor$/);
  });

  it('is shown on a Google Form market in its market days, published or not', () => {
    expect(chipOn(MarketPhase.MarketDays, csv)).toBe(true);
  });

  it('stays on an archived Google Form market only if it ran', () => {
    const ran = { ...csv, resultsPublished: true, phasesReached: [MarketPhase.MarketDays] };
    expect(chipOn(MarketPhase.Archived, ran)).toBe(true);
    expect(chipOn(MarketPhase.Archived, { ...ran, phasesReached: [MarketPhase.Assignment] })).toBe(
      false,
    );
  });

  it('copies each whole address, and confirms on the chip copied alone', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    const rail = railFor(MarketPhase.Applications, form);
    await rail.get('[data-testid="phase-rail-vendor-page-copy"]').trigger('click');
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/riverside-market/vendor`);
    expect(rail.get('[data-testid="phase-rail-vendor-page-copy"]').text()).toBe('Copied');
    expect(rail.get('[data-testid="phase-rail-market-page-copy"]').text()).toBe('Copy');

    await rail.get('[data-testid="phase-rail-market-page-copy"]').trigger('click');
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(`${window.location.origin}/riverside-market`);
    expect(rail.get('[data-testid="phase-rail-market-page-copy"]').text()).toBe('Copied');
    expect(rail.get('[data-testid="phase-rail-vendor-page-copy"]').text()).toBe('Copy');
    vi.unstubAllGlobals();
  });
});

/**
 * The Pricing card on Market Setup (E43/F01/S01): a price per tier for a full table on one market
 * day, what a half table costs, and the market's currency.
 */
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import ElementPricing from '@/components/elements/ElementPricing.vue';
import type {
  PriceGroup,
  PricingObject,
  RejectionQuestion,
  SetupObject,
} from '@/assets/types/datatypes';

function plan(pricing?: PricingObject | null, tiers = ['Gold', 'Silver']): SetupObject {
  return {
    priority: [],
    marketDates: [],
    tiers: tiers.map((name, id) => ({ id, name })),
    locations: [],
    sections: [],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
    pricing,
  };
}

function card(setupObject: SetupObject) {
  return mount(ElementPricing, { props: { setupObject }, attachTo: document.body });
}

function lastPricing(wrapper: ReturnType<typeof card>): PricingObject | null | undefined {
  const emitted = wrapper.emitted('update:setupObject') as SetupObject[][] | undefined;
  return emitted?.at(-1)?.[0].pricing;
}

describe('the card', () => {
  it('has a column per tier and one row, Everyone else', () => {
    const wrapper = card(plan());

    const headers = wrapper.findAll('thead th').map((th) => th.text());
    expect(headers).toEqual(['Who', 'Gold', 'Silver']);
    expect(wrapper.get('tbody th').text()).toBe('Everyone else');
  });

  it('starts unpriced, in Canadian dollars, half off', () => {
    const wrapper = card(plan(null));

    expect((wrapper.get('[data-testid="pricing-price-0"]').element as HTMLInputElement).value).toBe(
      '',
    );
    expect(
      (wrapper.get('[data-testid="pricing-half-percent"]').element as HTMLInputElement).value,
    ).toBe('50');
    expect(
      (wrapper.get('[data-testid="pricing-currency"]').element as HTMLSelectElement).value,
    ).toBe('CAD');
  });

  it('names each cell by its row and its tier', () => {
    const wrapper = card(plan());

    const cell = wrapper.get('[data-testid="pricing-price-1"]');
    const ids = cell.attributes('aria-labelledby')!.split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent?.trim())).toEqual([
      'Everyone else',
      'Silver',
    ]);
  });

  it('is described by its caption, drawn above the scroller so it stays in view (T217)', () => {
    const wrapper = card(plan());

    const id = wrapper.get('[data-testid="pricing-table"]').attributes('aria-describedby')!;
    const caption = document.getElementById(id);
    expect(caption?.textContent?.trim()).toBe('A full table for one market day, in CAD');
    expect(caption?.closest('[data-testid="pricing-frame"]')).toBeNull();
    wrapper.unmount();
  });

  it('says to add a tier when the plan has none', () => {
    const wrapper = card(plan(null, []));

    expect(wrapper.find('[data-testid="pricing-no-tiers"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="pricing-table"]').exists()).toBe(false);
  });
});

describe('typing a price', () => {
  it('writes it in cents, in the tiers order', async () => {
    const wrapper = card(plan(null));

    await wrapper.get('[data-testid="pricing-price-1"]').setValue('30');
    await wrapper.setProps({ setupObject: plan(lastPricing(wrapper)) });
    await wrapper.get('[data-testid="pricing-price-0"]').setValue('35.50');

    expect(lastPricing(wrapper)).toEqual({
      currency: 'CAD',
      halfTablePercent: 50,
      groups: [],
      everyoneElse: [
        { tier: 'Gold', cents: 3550 },
        { tier: 'Silver', cents: 3000 },
      ],
    });
  });

  it('a cleared cell is no price', async () => {
    const wrapper = card(
      plan({
        currency: 'CAD',
        halfTablePercent: 50,
        everyoneElse: [{ tier: 'Gold', cents: 3500 }],
      }),
    );

    await wrapper.get('[data-testid="pricing-price-0"]').setValue('');

    expect(lastPricing(wrapper)?.everyoneElse).toEqual([]);
  });

  it('text that is not an amount is kept, flagged, and not written', async () => {
    const wrapper = card(plan(null));

    await wrapper.get('[data-testid="pricing-price-0"]').setValue('35.5x');

    expect(wrapper.emitted('update:setupObject')).toBeUndefined();
    expect(wrapper.get('[data-testid="pricing-price-0"]').attributes('aria-invalid')).toBe('true');
    expect(wrapper.get('[data-testid="pricing-error"]').text()).toContain('35.50');
  });
});

describe('the rest of the card', () => {
  it('a half table share from 0 to 100 is written', async () => {
    const wrapper = card(plan(null));

    await wrapper.get('[data-testid="pricing-half-percent"]').setValue('60');

    expect(lastPricing(wrapper)?.halfTablePercent).toBe(60);
  });

  it('a share past 100 is not', async () => {
    const wrapper = card(plan(null));

    await wrapper.get('[data-testid="pricing-half-percent"]').setValue('150');

    expect(wrapper.emitted('update:setupObject')).toBeUndefined();
  });

  it('the currency is the market one', async () => {
    const wrapper = card(plan(null));

    await wrapper.get('[data-testid="pricing-currency"]').setValue('USD');

    expect(lastPricing(wrapper)?.currency).toBe('USD');
  });
});

describe('a tier changing in Tier setup', () => {
  it('a renamed tier keeps its price', async () => {
    const setupObject = plan({
      currency: 'CAD',
      halfTablePercent: 50,
      everyoneElse: [{ tier: 'Gold', cents: 3500 }],
    });
    const wrapper = card(setupObject);

    setupObject.tiers[0].name = 'Golden';
    await wrapper.setProps({ setupObject: { ...setupObject, tiers: [...setupObject.tiers] } });

    expect(lastPricing(wrapper)?.everyoneElse).toEqual([{ tier: 'Golden', cents: 3500 }]);
  });
});

/**
 * The card as Market Setup holds it: every write comes straight back as the prop, as the plan's
 * working copy does, so a field is redrawn between keystrokes exactly as on the page.
 */
function heldCard(setupObject: SetupObject) {
  const held: boolean[] = [];
  const kept = ref(setupObject);
  const host = defineComponent({
    setup() {
      return () =>
        h(ElementPricing, {
          setupObject: kept.value,
          'onUpdate:setupObject': (value: SetupObject) => (kept.value = value),
          onHeld: (value: boolean) => held.push(value),
        });
    },
  });
  const wrapper = mount(host, { attachTo: document.body });
  /** What Tier setup does: the same plan with these tier names, in this order. */
  const renameTiers = async (names: string[]) => {
    kept.value = { ...kept.value, tiers: names.map((name, id) => ({ id, name })) };
    await nextTick();
  };
  return Object.assign(wrapper, { kept: () => kept.value.pricing, held, renameTiers });
}

async function typeKeys(input: ReturnType<ReturnType<typeof mount>['get']>, text: string) {
  const element = input.element as HTMLInputElement;
  await input.trigger('focus');
  for (let at = 1; at <= text.length; at += 1) {
    element.value = text.slice(0, at);
    await input.trigger('input');
  }
}

describe('typing key by key (review finding 1)', () => {
  it.each([
    ['12.05', 1205],
    ['30.01', 3001],
    ['35.5', 3550],
  ])('%s is kept as %d cents and shown as typed', async (text, cents) => {
    const wrapper = heldCard(plan(null));
    const cell = wrapper.get('[data-testid="pricing-price-0"]');

    await typeKeys(cell, text);

    expect(wrapper.kept()?.everyoneElse).toEqual([{ tier: 'Gold', cents }]);
    expect((cell.element as HTMLInputElement).value).toBe(text);
  });

  it('leaving the cell reads it as currency, from the cents', async () => {
    const wrapper = heldCard(plan(null));
    const cell = wrapper.get('[data-testid="pricing-price-0"]');

    await typeKeys(cell, '35.5');
    await cell.trigger('blur');

    expect((cell.element as HTMLInputElement).value).toBe('$35.50');
  });
});

const valueOf = (input: ReturnType<ReturnType<typeof mount>['get']>) =>
  (input.element as HTMLInputElement).value;

describe('a cell reads as currency once left, and the number while focused', () => {
  const gold = (cents: number, currency = 'CAD'): PricingObject => ({
    currency,
    halfTablePercent: 50,
    everyoneElse: [{ tier: 'Gold', cents }],
  });

  it('a priced cell not focused reads in the market currency; a blank one stays blank', () => {
    const wrapper = heldCard(plan(gold(5000)));

    expect(valueOf(wrapper.get('[data-testid="pricing-price-0"]'))).toBe('$50.00');
    expect(valueOf(wrapper.get('[data-testid="pricing-price-1"]'))).toBe('');
  });

  it('focused, it reads the plain number with the caret at its end; left, currency again', async () => {
    const wrapper = heldCard(plan(gold(123450)));
    const cell = wrapper.get('[data-testid="pricing-price-0"]');
    const element = cell.element as HTMLInputElement;

    element.focus();
    await nextTick();
    await nextTick();
    expect(element.value).toBe('1234.50');
    expect([element.selectionStart, element.selectionEnd]).toEqual([7, 7]);

    element.blur();
    await nextTick();
    expect(element.value).toBe('$1,234.50');
    expect(wrapper.emitted()).not.toHaveProperty('update:setupObject');
  });

  it.each([
    ['50', 5000, '$50.00'],
    ['50.5', 5050, '$50.50'],
    ['$50', 5000, '$50.00'],
    ['$1,234.50', 123450, '$1,234.50'],
  ])('%s is kept as %d cents and reads %s once left', async (text, cents, left) => {
    const wrapper = heldCard(plan(null));
    const cell = wrapper.get('[data-testid="pricing-price-0"]');

    await cell.trigger('focus');
    await cell.setValue(text);
    expect(valueOf(cell)).toBe(text);
    await cell.trigger('blur');

    expect(wrapper.kept()?.everyoneElse).toEqual([{ tier: 'Gold', cents }]);
    expect(valueOf(cell)).toBe(left);

    await cell.trigger('focus');
    expect(valueOf(cell)).toBe((cents / 100).toFixed(2));
  });

  it('text that is no amount keeps its text and its error, left and focused again', async () => {
    const wrapper = heldCard(plan(gold(3500)));
    const cell = wrapper.get('[data-testid="pricing-price-0"]');

    await cell.trigger('focus');
    await cell.setValue('3x');
    await cell.trigger('blur');

    expect(valueOf(cell)).toBe('3x');
    expect(cell.attributes('aria-invalid')).toBe('true');
    expect(wrapper.find('[data-testid="pricing-error"]').exists()).toBe(true);
    expect(wrapper.held.at(-1)).toBe(true);
    await cell.trigger('focus');
    expect(valueOf(cell)).toBe('3x');
  });

  it('a cell cleared and left stays blank', async () => {
    const wrapper = heldCard(plan(gold(3500)));
    const cell = wrapper.get('[data-testid="pricing-price-0"]');

    await cell.trigger('focus');
    await cell.setValue('');
    await cell.trigger('blur');

    expect(valueOf(cell)).toBe('');
    expect(wrapper.kept()?.everyoneElse).toEqual([]);
  });

  it('changing the currency re-reads every left cell at once', async () => {
    const wrapper = heldCard(plan(gold(5000)));

    await wrapper.get('[data-testid="pricing-currency"]').setValue('USD');

    expect(valueOf(wrapper.get('[data-testid="pricing-price-0"]'))).toBe('US$50.00');
  });

  it('a group cell reads as currency too, and the card settled reads every cell so', () => {
    const settled = groupCard(grouped([STUDENT_CLUB]), true);

    expect(valueOf(settled.get('[data-testid="pricing-group-0-price-0"]'))).toBe('$12.00');
    expect(valueOf(settled.get('[data-testid="pricing-price-1"]'))).toBe('$30.00');
  });
});

describe('text that ends as no value keeps the value from before (review note 2)', () => {
  it('a share typed past 100 keeps the share it had, and holds the plan', async () => {
    const wrapper = heldCard(plan(null));
    const share = wrapper.get('[data-testid="pricing-half-percent"]');

    await share.setValue('');
    await typeKeys(share, '150');

    expect(wrapper.kept()?.halfTablePercent).toBe(50);
    expect((share.element as HTMLInputElement).value).toBe('150');
    expect(wrapper.find('[data-testid="pricing-share-error"]').exists()).toBe(true);
    expect(wrapper.held.at(-1)).toBe(true);

    await share.setValue('60');
    expect(wrapper.kept()?.halfTablePercent).toBe(60);
    expect(wrapper.held.at(-1)).toBe(false);
  });

  it.each([
    ['a priced cell', [{ tier: 'Gold', cents: 3500 }]],
    ['a blank cell (rereview finding 8)', []],
  ])('a price that turns into no amount in %s keeps the price from before', async (_, before) => {
    const wrapper = heldCard(plan({ currency: 'CAD', halfTablePercent: 50, everyoneElse: before }));
    const cell = wrapper.get('[data-testid="pricing-price-0"]');

    await cell.trigger('focus');
    await typeKeys(cell, '3');
    await typeKeys(cell, '3x');

    expect(wrapper.kept()?.everyoneElse).toEqual(before);
    expect(wrapper.held.at(-1)).toBe(true);
    await cell.trigger('blur');
    expect((cell.element as HTMLInputElement).value).toBe('3x');
  });
});

describe('text that is no value, when Tier setup changes the tiers (rereview finding 9)', () => {
  const priced: PricingObject = {
    currency: 'CAD',
    halfTablePercent: 50,
    everyoneElse: [{ tier: 'Silver', cents: 3000 }],
  };

  it('moves with its tier when the tier is renamed', async () => {
    const wrapper = heldCard(plan(priced));
    await typeKeys(wrapper.get('[data-testid="pricing-price-1"]'), '30x');

    await wrapper.renameTiers(['Gold', 'Silvery']);

    const cell = wrapper.get('[data-testid="pricing-price-1"]');
    expect((cell.element as HTMLInputElement).value).toBe('30x');
    expect(cell.attributes('aria-invalid')).toBe('true');
    expect(wrapper.held.at(-1)).toBe(true);

    await cell.setValue('31');
    expect(wrapper.kept()?.everyoneElse).toEqual([{ tier: 'Silvery', cents: 3100 }]);
    expect(wrapper.find('[data-testid="pricing-error"]').exists()).toBe(false);
    expect(wrapper.held.at(-1)).toBe(false);
  });

  it('goes with its tier when the tier is removed', async () => {
    const wrapper = heldCard(plan(priced));
    await typeKeys(wrapper.get('[data-testid="pricing-price-1"]'), '30x');

    await wrapper.renameTiers(['Gold']);

    expect(wrapper.find('[data-testid="pricing-error"]').exists()).toBe(false);
    expect(wrapper.held.at(-1)).toBe(false);
  });

  it("the share's goes when the last tier is removed", async () => {
    const wrapper = heldCard(plan(priced));
    const share = wrapper.get('[data-testid="pricing-half-percent"]');
    await share.setValue('');
    await typeKeys(share, '150');

    await wrapper.renameTiers([]);

    expect(wrapper.find('[data-testid="pricing-share-error"]').exists()).toBe(false);
    expect(wrapper.held.at(-1)).toBe(false);
    expect(wrapper.kept()?.halfTablePercent).toBe(50);
  });
});

describe('a plan with no tiers', () => {
  it('offers no share or currency until there is a tier (review note 4)', () => {
    const wrapper = card(plan(null, []));

    expect(wrapper.find('[data-testid="pricing-half-percent"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pricing-currency"]').exists()).toBe(false);
  });
});

const QUESTIONS: RejectionQuestion[] = [
  {
    key: 'affiliation',
    label: 'Are you an Example College student or alumni?',
    answers: ['Current Example College student', 'Example College alumni/staff'].map((a) => ({
      value: a,
      label: a,
    })),
  },
  {
    key: 'clubs',
    label: 'Do you belong to any of these clubs?',
    answers: ['Art Club', 'Craft Club', 'No club'].map((a) => ({ value: a, label: a })),
  },
];

const STUDENT_CLUB: PriceGroup = {
  name: 'Example College student + club member',
  conditions: [
    { key: 'affiliation', answers: ['Current Example College student'] },
    { key: 'clubs', answers: ['Art Club', 'Craft Club'] },
  ],
  prices: [
    { tier: 'Gold', cents: 1200 },
    { tier: 'Silver', cents: 1000 },
  ],
};

function grouped(groups: PriceGroup[]): PricingObject {
  return {
    currency: 'CAD',
    halfTablePercent: 50,
    groups,
    everyoneElse: [
      { tier: 'Gold', cents: 3500 },
      { tier: 'Silver', cents: 3000 },
    ],
  };
}

/** The card with the market's choice questions, as Market Setup mounts it, every write kept. */
function groupCard(pricing: PricingObject | null, fixed = false) {
  const held: boolean[] = [];
  const kept = ref(plan(pricing));
  const host = defineComponent({
    setup() {
      return () =>
        h(ElementPricing, {
          setupObject: kept.value,
          questions: QUESTIONS,
          fixed,
          'onUpdate:setupObject': (value: SetupObject) => (kept.value = value),
          onHeld: (value: boolean) => held.push(value),
        });
    },
  });
  const wrapper = mount(host, { attachTo: document.body });
  return Object.assign(wrapper, { kept: () => kept.value.pricing, held });
}

describe('price groups (E43/F01/S02)', () => {
  it('each group is a row above Everyone else, which stays last', () => {
    const wrapper = groupCard(grouped([STUDENT_CLUB]));

    // Its conditions sit beside its prices, in a column of their own.
    expect(wrapper.findAll('thead th').map((th) => th.text())).toEqual([
      'Who',
      'Gold',
      'Silver',
      'In the group when',
    ]);

    const rows = wrapper.findAll('tbody tr th');
    expect(rows.map((th) => th.attributes('data-testid'))).toEqual([
      'pricing-group-0-who',
      'pricing-everyone-else',
    ]);
    expect(
      (wrapper.get('[data-testid="pricing-group-0-name"]').element as HTMLInputElement).value,
    ).toBe('Example College student + club member');
    expect(
      (wrapper.get('[data-testid="pricing-group-0-price-0"]').element as HTMLInputElement).value,
    ).toBe('$12.00');
    expect(wrapper.find('[data-testid="pricing-everyone-else-remove"]').exists()).toBe(false);
  });

  it("names a group's cell by its name and its tier", () => {
    const wrapper = groupCard(grouped([STUDENT_CLUB]));

    const ids = wrapper
      .get('[data-testid="pricing-group-0-price-1"]')
      .attributes('aria-labelledby')!
      .split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent?.trim())).toEqual([
      'Example College student + club member',
      'Silver',
    ]);
  });

  it('adding a group holds the plan until it is named, then writes it', async () => {
    const wrapper = groupCard(grouped([]));

    await wrapper.get('[data-testid="pricing-add-group"]').trigger('click');

    expect(wrapper.kept()?.groups).toEqual([{ name: '', conditions: [], prices: [] }]);
    expect(wrapper.held.at(-1)).toBe(true);
    // Not met with an error before anything is typed: only once the field is left empty.
    expect(wrapper.find('[data-testid="pricing-group-0-name-error"]').exists()).toBe(false);
    await wrapper.get('[data-testid="pricing-group-0-name"]').trigger('blur');
    expect(wrapper.get('[data-testid="pricing-group-0-name-error"]').text()).toBe(
      'Name this group.',
    );

    await wrapper
      .get('[data-testid="pricing-group-0-name"]')
      .setValue('Example College student only');
    await wrapper.get('[data-testid="pricing-group-0-price-0"]').setValue('15');

    expect(wrapper.held.at(-1)).toBe(false);
    expect(wrapper.kept()?.groups).toEqual([
      {
        name: 'Example College student only',
        conditions: [],
        prices: [{ tier: 'Gold', cents: 1500 }],
      },
    ]);
  });

  it('a second group with the same name holds the plan', async () => {
    const wrapper = groupCard(grouped([STUDENT_CLUB]));

    await wrapper.get('[data-testid="pricing-add-group"]').trigger('click');
    await wrapper
      .get('[data-testid="pricing-group-1-name"]')
      .setValue('example college student + club member');

    expect(wrapper.get('[data-testid="pricing-group-1-name-error"]').text()).toBe(
      'Another group is called this.',
    );
    expect(wrapper.held.at(-1)).toBe(true);
  });

  it("a group's conditions are built as the automatic rejections are", async () => {
    const wrapper = groupCard(grouped([{ ...STUDENT_CLUB, conditions: [] }]));

    await wrapper.get('[data-testid="pricing-group-0-rule-question"]').setValue('affiliation');
    await wrapper.get('[data-testid="pricing-group-0-rule-add"]').trigger('click');
    await wrapper
      .get(
        '[data-testid="pricing-group-0-answer-affiliation-Current Example College student"] input',
      )
      .setValue(true);

    expect(wrapper.kept()?.groups?.[0].conditions).toEqual([
      { key: 'affiliation', answers: ['Current Example College student'] },
    ]);
    expect(wrapper.get('[data-testid="pricing-group-0-rule-affiliation"]').text()).toContain(
      'includes any of',
    );
  });

  it('a condition on a question the form no longer asks is shown broken', () => {
    const gone = { ...STUDENT_CLUB, conditions: [{ key: 'year', answers: ['First'] }] };
    const wrapper = groupCard(grouped([gone]));

    expect(wrapper.get('[data-testid="pricing-group-0-broken-year"]').text()).toContain(
      'no longer asks',
    );
    // Headed by what it is, not by the slug its label left behind.
    expect(wrapper.get('[data-testid="pricing-group-0-rule-year"]').text()).toContain(
      'A question no longer on the form includes any of',
    );
    expect(wrapper.get('[data-testid="pricing-group-0-rule-year"]').text()).not.toContain('year');
    expect(wrapper.get('[data-testid="pricing-group-0-broken"]').text()).toContain('prices nobody');
  });

  it("a condition on a question of 13 answers is a field, named for its group, and writes the group's list", async () => {
    const answers = Array.from({ length: 13 }, (_, at) => ({
      value: `Answer ${at + 1}`,
      label: `Answer ${at + 1}`,
    }));
    const selling: RejectionQuestion = { key: 'selling', label: 'What you sell', answers };
    const twelve: RejectionQuestion = {
      key: 'twelve',
      label: 'Twelve',
      answers: answers.slice(0, 12),
    };
    const group = {
      ...STUDENT_CLUB,
      conditions: [
        { key: 'selling', answers: ['Answer 1'] },
        { key: 'twelve', answers: [] },
      ],
    };
    const wrapper = mount(ElementPricing, {
      props: { setupObject: plan(grouped([group])), questions: [selling, twelve] },
      attachTo: document.body,
    });
    const picker = wrapper.get('[data-testid="pricing-group-0-answers-selling"]');

    expect(picker.get('label').text()).toBe(`Answers to What you sell in ${STUDENT_CLUB.name}`);
    expect(
      wrapper.findAll('[data-testid="pricing-group-0-rule-selling"] [type="checkbox"]'),
    ).toHaveLength(0);
    expect(
      wrapper.findAll('[data-testid="pricing-group-0-rule-twelve"] [type="checkbox"]'),
    ).toHaveLength(12);

    await picker.get('input').setValue('Answer 13');
    await picker.get('[data-value="Answer 13"]').trigger('click');

    const pricing = (wrapper.emitted('update:setupObject') as SetupObject[][]).at(-1)?.[0].pricing;
    expect(pricing?.groups?.[0]?.conditions).toEqual([
      { key: 'selling', answers: ['Answer 1', 'Answer 13'] },
      { key: 'twelve', answers: [] },
    ]);
  });

  it('settled, a condition on a question of 13 answers reads as chips alone, with no field', () => {
    const answers = Array.from({ length: 13 }, (_, at) => ({
      value: `Answer ${at + 1}`,
      label: `Answer ${at + 1}`,
    }));
    const group = { ...STUDENT_CLUB, conditions: [{ key: 'selling', answers: ['Answer 2'] }] };
    const wrapper = mount(ElementPricing, {
      props: {
        setupObject: plan(grouped([group])),
        questions: [{ key: 'selling', label: 'What you sell', answers }],
        fixed: true,
      },
    });

    expect(wrapper.get('[data-testid="pricing-group-0-answers-selling-chip"]').text()).toContain(
      'Answer 2',
    );
    expect(wrapper.find('[data-testid="pricing-group-0-answers-selling-input"]').exists()).toBe(
      false,
    );
    expect(
      wrapper.find('[data-testid="pricing-group-0-answers-selling-chip-remove"]').exists(),
    ).toBe(false);
  });

  it('an answer the form no longer offers, on a question of 13, holds the group broken until its chip goes', () => {
    const answers = Array.from({ length: 13 }, (_, at) => ({
      value: `Answer ${at + 1}`,
      label: `Answer ${at + 1}`,
    }));
    const group = { ...STUDENT_CLUB, conditions: [{ key: 'selling', answers: ['Candles'] }] };
    const wrapper = mount(ElementPricing, {
      props: {
        setupObject: plan(grouped([group])),
        questions: [{ key: 'selling', label: 'What you sell', answers }],
      },
    });

    expect(wrapper.get('[data-testid="pricing-group-0-answers-selling-chip"]').text()).toContain(
      'Candles',
    );
    expect(wrapper.get('[data-testid="pricing-group-0-broken-selling"]').text()).toContain(
      'The form no longer offers "Candles". Remove its chip, or remove this condition.',
    );
    expect(wrapper.get('[data-testid="pricing-group-0-broken"]').text()).toContain('prices nobody');
  });

  it('removing a group takes its row away', async () => {
    const second = { ...STUDENT_CLUB, name: 'Example College student only' };
    const wrapper = groupCard(grouped([STUDENT_CLUB, second]));

    await wrapper.get('[data-testid="pricing-group-0-remove"]').trigger('click');

    expect(wrapper.kept()?.groups?.map((group) => group.name)).toEqual([
      'Example College student only',
    ]);
  });

  it('settled, a group is shown and cannot be added to or removed', () => {
    const wrapper = groupCard(grouped([STUDENT_CLUB]), true);

    expect(wrapper.find('[data-testid="pricing-add-group"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pricing-group-0-remove"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="pricing-group-0-rule-add"]').exists()).toBe(false);
  });

  it('a market whose form asks no choice question has no group to add', () => {
    const wrapper = mount(ElementPricing, {
      props: { setupObject: plan(grouped([])), questions: [] },
    });

    expect(wrapper.find('[data-testid="pricing-add-group"]').exists()).toBe(false);
    expect(wrapper.get('[data-testid="pricing-no-questions"]').text()).toContain('Everyone else');
  });
});

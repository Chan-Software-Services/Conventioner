import type { IntakeMode, RejectionQuestion } from '@/assets/types/datatypes';
import type { ChangedField } from '@/utils/marketHistory';
import { formatPrice } from '@/utils/pricing';
import { plural } from '@/utils/utils';
import {
  asDetail,
  changedFields,
  fieldName,
  listed,
  sentence,
  str,
  valueText,
  type Detail,
  type HistoryReaders,
} from './shared';

function turnedTrue(detail: unknown, flag: string): boolean {
  return asDetail(asDetail(detail).after)[flag] === true;
}

const SETUP_FIELDS: Record<string, string> = {
  market_dates: 'market dates',
  tiers: 'tiers',
  locations: 'locations',
  sections: 'sections',
  floorplans: 'floorplans',
  floorplan_ids: 'floorplans',
  intake_mode: 'how vendors apply',
  name: 'name',
};

const FLOORPLAN_COUNTS: Record<string, string> = {
  tables: 'Tables',
  walls: 'Walls',
  no_go_zones: 'Obstacle zones',
  table_types: 'Table types',
};

const LAYOUT_DIGEST = 'layout_digest';

function floorplanChanges(before: Detail, after: Detail, path: IntakeMode): ChangedField[] {
  const summary = new Set([...Object.keys(FLOORPLAN_COUNTS), LAYOUT_DIGEST]);
  const planOnly = (side: Detail) =>
    Object.fromEntries(Object.entries(side).filter(([key]) => !summary.has(key)));
  const rows = changedFields(planOnly(before), planOnly(after), path);
  for (const [key, field] of Object.entries(FLOORPLAN_COUNTS)) {
    if (key in before || key in after) {
      rows.push({ field, before: valueText(before[key]), after: valueText(after[key]) });
    }
  }
  if (LAYOUT_DIGEST in before || LAYOUT_DIGEST in after) {
    const drawnBefore = Boolean(before[LAYOUT_DIGEST]);
    rows.push({
      field: 'Layout',
      before: drawnBefore ? 'as saved before' : 'none',
      after: after[LAYOUT_DIGEST] ? (drawnBefore ? 'changed' : 'drawn') : 'none',
    });
  }
  return rows;
}

function metreDecimals(values: unknown[]): number {
  const numbers = values.filter((value): value is number => typeof value === 'number');
  for (const decimals of [1, 2]) {
    const step = 10 ** decimals;
    if (numbers.every((value) => Math.abs(Math.round(value * step) - value * step) < 1e-6)) {
      return decimals;
    }
  }
  return 3;
}

function metres(value: unknown, beside: unknown[] = []): string {
  return typeof value === 'number'
    ? `${value.toFixed(metreDecimals([value, ...beside]))} m`
    : 'none';
}

function isBetaFloorplanEntry(detail: Detail): boolean {
  return 'before' in detail || 'after' in detail;
}

function layoutClauses(detail: Detail, location: string): string[] {
  const whose = location ? `${location}'s` : 'a';
  const clauses: string[] = [];
  if (detail.started === true) clauses.push(`started ${whose} layout`);
  if (detail.image === 'replaced') clauses.push(`replaced ${whose} floorplan image`);
  const scale = asDetail(detail.scale);
  if (typeof scale.after === 'number') {
    const verb = typeof scale.before === 'number' ? 'recalibrated' : 'calibrated';
    clauses.push(`${verb} ${whose} layout to ${metres(scale.after)} across`);
  }
  const where = location ? ` in ${location}` : '';
  clauses.push(...tableClauses(detail.added, 'added', 'to', where));
  clauses.push(...tableClauses(detail.removed, 'removed', 'from', where));
  if (typeof detail.moved === 'number' && detail.moved > 0) {
    clauses.push(`moved ${plural(detail.moved, 'table', 'tables')}${where}`);
  }
  if (typeof detail.turned === 'number' && detail.turned > 0) {
    clauses.push(`turned ${plural(detail.turned, 'table', 'tables')}${where}`);
  }
  if (typeof detail.retyped === 'number' && detail.retyped > 0) {
    clauses.push(`changed the type of ${plural(detail.retyped, 'table', 'tables')}${where}`);
  }
  const renumbered = names(detail.renumbered);
  if (renumbered.length && !('added' in detail) && !('removed' in detail)) {
    clauses.push(`renumbered ${listed(renumbered)}${where}`);
  }
  clauses.push(...zoneClauses(detail.zones, where));
  clauses.push(...ofSections(detail.colours, 'changed', 'colour', 'colours', where));
  clauses.push(...ofSections(detail.labels, 'moved', 'label', 'labels', where));
  return clauses.length ? clauses : [`changed ${whose} layout`];
}

function zoneClauses(recorded: unknown, where: string): string[] {
  const zones = asDetail(recorded);
  const verbs: [string, string][] = [
    ['added', 'marked'],
    ['changed', 'changed'],
    ['removed', 'removed'],
  ];
  return verbs.flatMap(([key, verb]) => {
    const count = zones[key];
    if (typeof count !== 'number' || count <= 0) return [];
    return [`${verb} ${plural(count, 'no-table zone', 'no-table zones')}${where}`];
  });
}

interface TypeInWords {
  id: string;
  name: string;
  size: string;
}

function typesInWords(recorded: unknown): TypeInWords[] {
  return (Array.isArray(recorded) ? recorded : []).map((one) => {
    const type = asDetail(one);
    return { id: str(type.id), name: str(type.name), size: str(type.size) };
  });
}

function tableTypeClauses(detail: Detail): string[] {
  const before = typesInWords(asDetail(detail.before).table_types);
  const after = typesInWords(asDetail(detail.after).table_types);
  const was = new Map(before.map((type) => [type.id, type]));
  const now = new Set(after.map((type) => type.id));
  const clauses: string[] = [];
  for (const type of after) {
    const old = was.get(type.id);
    if (!old) {
      clauses.push(`added ${type.name} (${type.size})`);
      continue;
    }
    if (old.name !== type.name) clauses.push(`renamed ${old.name} to ${type.name}`);
    if (old.size !== type.size) clauses.push(`resized ${type.name} to ${type.size}`);
  }
  for (const type of before) {
    if (!now.has(type.id)) clauses.push(`removed ${type.name}`);
  }
  return clauses;
}

function names(recorded: unknown): string[] {
  return Array.isArray(recorded)
    ? recorded.filter((name): name is string => typeof name === 'string')
    : [];
}

function ofSections(
  recorded: unknown,
  verb: string,
  one: string,
  many: string,
  where: string,
): string[] {
  const sections = names(recorded);
  if (!sections.length) return [];
  return sections.length === 1
    ? [`${verb} ${sections[0]}'s ${one}${where}`]
    : [`${verb} the ${many} of ${listed(sections)}${where}`];
}

const IN_NO_SECTION = 'in no section';

function tableClauses(counts: unknown, verb: string, link: string, where: string): string[] {
  return Object.entries(asDetail(counts)).flatMap(([section, count]) => {
    if (typeof count !== 'number' || count <= 0) return [];
    const tables = plural(count, 'table', 'tables');
    return section === IN_NO_SECTION
      ? [`${verb} ${tables} ${IN_NO_SECTION}${where}`]
      : [`${verb} ${tables} ${link} ${section}${where}`];
  });
}

const PRICING_FIELDS: Record<string, string> = {
  groups: 'price groups',
  everyone_else: '"Everyone else"',
  half_table_percent: "half table's share",
  currency: 'currency',
};

function pricingKeys(...sides: Detail[]): string[] {
  const keys = new Set(sides.flatMap((side) => Object.keys(side)));
  return [
    ...Object.keys(PRICING_FIELDS).filter((key) => keys.has(key)),
    ...[...keys].filter((key) => !(key in PRICING_FIELDS)),
  ];
}

function tierPrices(value: unknown, currency: string): string {
  const prices = Array.isArray(value) ? value.map(asDetail) : [];
  return prices
    .map((price) => `${str(price.tier)} ${formatPrice(Number(price.cents), currency)}`)
    .join(', ');
}

function pricingValue(key: string, value: unknown, currency: string): string {
  if (value === null || value === undefined) return 'none';
  if (key === 'everyone_else') return tierPrices(value, currency) || 'none';
  if (key === 'half_table_percent') return `${str(value)}%`;
  return valueText(value);
}

function conditionText(value: unknown, questions: readonly RejectionQuestion[]): string {
  const condition = asDetail(value);
  const key = str(condition.key);
  const question = questions.find((q) => q.key === key);
  const label = question ? `“${question.label}”` : `“${key}” (no longer on the form)`;
  const answers = (Array.isArray(condition.answers) ? condition.answers : []).map((answer) => {
    const offered = question?.answers.find((a) => a.value === str(answer));
    return `“${offered ? offered.label : str(answer)}”`;
  });
  if (!answers.length) return `${label} has no answer ticked yet, so it prices nobody`;
  return `${label} includes ${answers.join(' or ')}`;
}

function groupText(value: unknown, currency: string, questions: readonly RejectionQuestion[]) {
  const group = asDetail(value);
  const conditions = (Array.isArray(group.conditions) ? group.conditions : []).map(
    (condition, i) => `${i ? 'and' : 'when'} ${conditionText(condition, questions)}`,
  );
  return [
    tierPrices(group.prices, currency) || 'no price',
    ...(conditions.length ? conditions : ['no condition yet, so it prices nobody']),
  ].join('\n');
}

function groupChanges(
  before: unknown,
  after: unknown,
  currencies: { before: string; after: string },
  questions: readonly RejectionQuestion[],
): ChangedField[] {
  const list = (value: unknown) => (Array.isArray(value) ? value.map(asDetail) : []);
  const [was, now] = [list(before), list(after)];
  const named = (groups: Detail[], name: string) => groups.find((g) => str(g.name) === name);
  const read = (group: Detail, currency: string) => groupText(group, currency, questions);
  const row = (name: string, before: string, after: string): ChangedField => ({
    field: `Group “${name}”`,
    before,
    after,
    hanging: true,
  });
  const rows: ChangedField[] = [];
  for (const group of now) {
    const name = str(group.name);
    const old = named(was, name);
    const text = read(group, currencies.after);
    if (!old) rows.push(row(name, 'not on the card', text));
    else if (read(old, currencies.before) !== text)
      rows.push(row(name, read(old, currencies.before), text));
  }
  for (const group of was) {
    const name = str(group.name);
    if (!named(now, name)) rows.push(row(name, read(group, currencies.before), 'removed'));
  }
  const names = (groups: Detail[]) => groups.map((g) => str(g.name));
  const kept = new Set(names(was).filter((name) => named(now, name)));
  const inOrder = (groups: Detail[]) => names(groups).filter((name) => kept.has(name));
  const places = (groups: Detail[]) => {
    const counts = new Map<number, number>();
    let keptBefore = 0;
    for (const name of names(groups)) {
      if (kept.has(name)) keptBefore += 1;
      else counts.set(keptBefore, (counts.get(keptBefore) ?? 0) + 1);
    }
    return counts;
  };
  const removed = places(was);
  const unmoved =
    inOrder(was).join('\n') === inOrder(now).join('\n') &&
    [...places(now)].every(([place, added]) => {
      const gone = removed.get(place) ?? 0;
      if (gone >= 2 && added >= 2) return false;
      return added <= gone || place === kept.size;
    });
  if (!unmoved) {
    rows.push({
      field: 'Order of the groups',
      before: names(was).join('\n'),
      after: names(now).join('\n'),
    });
  }
  return rows;
}

export const readers: HistoryReaders = {
  'change-setup/renamed': {
    parts(entry, context) {
      const { actor, text, before, after } = sentence(entry, context);
      return [actor, text(`renamed the market from "${str(before.name)}" to "${str(after.name)}"`)];
    },
  },
  'change-setup/plan': {
    parts(entry, context) {
      const { actor, text, after } = sentence(entry, context);
      const fields = Object.keys(after).map((key) => SETUP_FIELDS[key] ?? key);
      return [actor, text(`changed Market Setup${fields.length ? `: ${listed(fields)}` : ''}`)];
    },
  },
  'change-setup/pricing': {
    parts(entry, context) {
      const { actor, text, after } = sentence(entry, context);
      const fields = pricingKeys(after).map((key) => PRICING_FIELDS[key] ?? key);
      return [actor, text(`changed the prices${fields.length ? `: ${listed(fields)}` : ''}`)];
    },
    changes(entry, { questions }) {
      const detail = asDetail(entry.detail);
      const before = asDetail(detail.before);
      const after = asDetail(detail.after);
      const currency = str(entry.subject.currency) || 'CAD';
      const currencies = {
        before: str(before.currency) || currency,
        after: str(after.currency) || currency,
      };
      return {
        changed: pricingKeys(before, after).flatMap((key) =>
          key === 'groups'
            ? groupChanges(before.groups, after.groups, currencies, questions)
            : [
                {
                  field: fieldName(PRICING_FIELDS[key] ?? key),
                  before: pricingValue(key, before[key], currencies.before),
                  after: pricingValue(key, after[key], currencies.after),
                },
              ],
        ),
        recorded: [],
      };
    },
  },
  'change-setup/floorplan': {
    parts(entry, context) {
      const { actor, text, detail } = sentence(entry, context);
      if (isBetaFloorplanEntry(detail)) return [actor, text('saved a floorplan to the market')];
      return [actor, text(listed(layoutClauses(detail, str(entry.subject.location))))];
    },
    changes(entry, { path }) {
      const detail = asDetail(entry.detail);
      if (!isBetaFloorplanEntry(detail)) {
        const scale = asDetail(detail.scale);
        return {
          changed:
            'after' in scale
              ? [
                  {
                    field: 'Metres across',
                    before: metres(scale.before, [scale.after]),
                    after: metres(scale.after, [scale.before]),
                  },
                ]
              : [],
          recorded: [],
        };
      }
      return {
        changed: floorplanChanges(asDetail(detail.before), asDetail(detail.after), path),
        recorded: [],
      };
    },
  },
  'change-setup/floorplan_removed': {
    parts(entry, context) {
      const { actor, text, detail } = sentence(entry, context);
      const location = str(entry.subject.location);
      const tables = asDetail(detail.before).tables;
      const of =
        typeof tables === 'number' && tables > 0 ? ` of ${plural(tables, 'table', 'tables')}` : '';
      return [
        actor,
        text(`removed ${location ? `${location}'s` : 'a'} layout${of} with its location`),
      ];
    },
  },
  'change-setup/table_types': {
    parts(entry, context) {
      const { actor, text, detail } = sentence(entry, context);
      const clauses = tableTypeClauses(detail);
      return [
        actor,
        text(`changed the table types${clauses.length ? `: ${listed(clauses)}` : ''}`),
      ];
    },
    changes(entry) {
      const detail = asDetail(entry.detail);
      const words = (side: unknown) =>
        typesInWords(asDetail(side).table_types)
          .map((type) => `${type.name} (${type.size})`)
          .join('\n') || 'none';
      return {
        changed: [
          { field: 'Table types', before: words(detail.before), after: words(detail.after) },
        ],
        recorded: [],
      };
    },
  },
  'change-setup/floorplan_image_deleted': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text('deleted a floorplan image')];
    },
  },
  'change-form/form': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text('changed the application form')];
    },
  },
  'change-form/review_highlights': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [
        actor,
        text(
          turnedTrue(entry.detail, 'nothing_leads_the_card')
            ? 'decided nothing leads the card'
            : 'changed the review highlights',
        ),
      ];
    },
  },
  'change-form/rejection_rules': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [
        actor,
        text(
          turnedTrue(entry.detail, 'no_automatic_rejections')
            ? 'decided no automatic rejections'
            : 'changed the automatic rejections',
        ),
      ];
    },
  },
  'amend-form/': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text('amended the locked form')];
    },
  },
  'amend-form/resumed': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text('finished amending the locked form')];
    },
  },
};

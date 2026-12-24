import type { MarketHistoryEntry, MarketHistoryPart } from '@/utils/marketHistory';
import { plural } from '@/utils/utils';
import { statusLabel } from '@/utils/verdicts';
import {
  asDetail,
  changedFields,
  listed,
  recordedFields,
  sentence,
  str,
  valueText,
  type Detail,
  type EntryChanges,
  type HistoryArea,
  type HistoryReaders,
  type ReaderContext,
} from './shared';

interface DealtShare {
  vendor: string;
  before: string | null;
  after: string | null;
  followUp: { before: string | null; after: string | null } | null;
}

function dealtShares(entry: MarketHistoryEntry): DealtShare[] {
  const ids = Array.isArray(entry.subject.application_ids) ? entry.subject.application_ids : [];
  const detail = asDetail(entry.detail);
  const share = (side: unknown, id: unknown) => asDetail(asDetail(side)[str(id)]);
  return ids.map((id, index) => {
    const before = share(detail.before, id);
    const after = share(detail.after, id);
    return {
      vendor: str(entry.vendors[index]),
      before: str(before.reviewer) || null,
      after: str(after.reviewer) || null,
      followUp:
        'follow_up_owner' in after
          ? {
              before: str(before.follow_up_owner) || null,
              after: str(after.follow_up_owner) || null,
            }
          : null,
    };
  });
}

function counted(shares: DealtShare[]): { many: string; among: number } {
  const among = new Set(shares.map((share) => share.after).filter(Boolean)).size;
  const followUps = shares.filter((share) => share.followUp).length;
  const many =
    plural(shares.length - followUps, 'open application', 'open applications') +
    (followUps ? ` and ${plural(followUps, 'follow-up', 'follow-ups')}` : '');
  return { many, among };
}

const MIGRATED = 'review_state_migrated';

function havingWaited(
  shares: DealtShare[],
  one: DealtShare | undefined,
  mine: DealtShare | undefined,
  text: (words: string) => MarketHistoryPart,
  who: (email: unknown) => MarketHistoryPart,
): MarketHistoryPart[] {
  const from = ', having waited for the deal';
  if (one) {
    const what = one.followUp ? 'follow-up' : 'application';
    const named = mine ? [text(`The ${what}`)] : [text(`The ${what} of `), who(one.vendor)];
    return [...named, text(` was dealt to ${one.after ?? 'nobody'}${from}`)];
  }
  const { many, among } = counted(shares);
  return [text(`${many} were dealt among ${plural(among, 'reviewer', 'reviewers')}${from}`)];
}

function ownShare(entry: MarketHistoryEntry, own: string): DealtShare | undefined {
  const vendor = own.trim().toLowerCase();
  return vendor
    ? dealtShares(entry).find((share) => share.vendor.toLowerCase() === vendor)
    : undefined;
}

function addresses(value: unknown): string[] {
  return Array.isArray(value) ? value.map(str) : [];
}

function someoneElses(entry: MarketHistoryEntry, reviewer: unknown): string {
  const address = str(reviewer).trim();
  return address.toLowerCase() === str(entry.actor).trim().toLowerCase() ? '' : address;
}

function dealtTo(entry: MarketHistoryEntry, reviewer: unknown): string {
  const theirs = someoneElses(entry, reviewer);
  return theirs ? `, dealt to ${theirs}` : '';
}

interface SelectedVerdict {
  vendor: string;
  before: Detail;
  after: Detail;
  dealtTo: unknown;
}

function selectedVerdicts(entry: MarketHistoryEntry): SelectedVerdict[] {
  const ids = Array.isArray(entry.subject.application_ids) ? entry.subject.application_ids : [];
  const detail = asDetail(entry.detail);
  return ids.map((each, index) => {
    const id = str(each);
    return {
      vendor: str(entry.vendors[index]),
      before: asDetail(asDetail(detail.before)[id]),
      after: asDetail(asDetail(detail.after)[id]),
      dealtTo: asDetail(detail.dealt_to)[id],
    };
  });
}

function ownVerdict(entry: MarketHistoryEntry, own: string): SelectedVerdict | undefined {
  const vendor = own.trim().toLowerCase();
  return vendor
    ? selectedVerdicts(entry).find((each) => each.vendor.trim().toLowerCase() === vendor)
    : undefined;
}

function andOthers(entry: MarketHistoryEntry): string {
  const others = (entry.applicationCount ?? entry.vendors.length) - 1;
  return `the application${others > 0 ? ` and ${plural(others, 'other', 'others')}` : ''}`;
}

function verdictText(state: Detail): string {
  const owner = str(state.follow_up_owner);
  return `${statusLabel(str(state.status))}${owner ? ` (${owner})` : ''}`;
}

function verdictChanges(entry: MarketHistoryEntry, context: ReaderContext): EntryChanges {
  const mine = ownVerdict(entry, context.own);
  if (mine) {
    const detail = {
      before: mine.before,
      after: mine.after,
      ...(mine.dealtTo ? { dealt_to: mine.dealtTo } : {}),
    };
    return {
      changed: changedFields(mine.before, mine.after, context.path),
      recorded: recordedFields(entry, detail, context, true),
    };
  }
  return {
    changed: selectedVerdicts(entry).map((each) => ({
      field: each.vendor,
      before: verdictText(each.before),
      after: verdictText(each.after),
    })),
    recorded: recordedFields(entry, asDetail(entry.detail), context, true),
  };
}

function verdicts(entry: MarketHistoryEntry, context: ReaderContext): MarketHistoryPart[] {
  const { actor, text, who, detail, after } = sentence(entry, context);
  const mine = ownVerdict(entry, context.own);
  if (mine) {
    return [
      actor,
      text(
        `set ${andOthers(entry)} to ${statusLabel(str(mine.after.status))}` +
          dealtTo(entry, mine.dealtTo),
      ),
    ];
  }
  const statuses = Object.values(after).map((state) => statusLabel(str(asDetail(state).status)));
  const parts: MarketHistoryPart[] = [
    actor,
    text(`set ${plural(entry.vendors.length, 'application', 'applications')}`),
    text(statuses.length && new Set(statuses).size === 1 ? ` to ${statuses[0]}: ` : ': '),
  ];
  const ids = Array.isArray(entry.subject.application_ids) ? entry.subject.application_ids : [];
  const dealt = asDetail(detail.dealt_to);
  entry.vendors.forEach((email, index) => {
    if (index) parts.push(text(', '));
    parts.push(who(email));
    const theirs = someoneElses(entry, dealt[str(ids[index])]);
    if (theirs) parts.push(text(` (dealt to ${theirs})`));
  });
  return parts;
}

export const readers: HistoryReaders = {
  'import-applications/imported': {
    parts(entry, context) {
      const { actor, text, detail } = sentence(entry, context);
      return [
        actor,
        text(`imported ${plural(Number(detail.row_count ?? 0), 'row', 'rows')} of applications`),
      ];
    },
  },
  'import-applications/started': {
    parts(entry, context) {
      const { actor, text, detail } = sentence(entry, context);
      return [
        actor,
        text(
          `started the market from a CSV of ${plural(Number(detail.row_count ?? 0), 'row', 'rows')}`,
        ),
      ];
    },
  },
  'give-verdicts/verdict': {
    parts(entry, context) {
      const { actor, text, vendor, detail, after } = sentence(entry, context);
      return [
        actor,
        text('set '),
        vendor,
        text(` to ${statusLabel(str(after.status))}${dealtTo(entry, detail.dealt_to)}`),
      ];
    },
  },
  'change-verdicts/verdict': {
    parts(entry, context) {
      const { actor, text, vendor, detail, before, after } = sentence(entry, context);
      return [
        actor,
        text('changed '),
        vendor,
        text(
          ` from ${statusLabel(str(before.status))} to ${statusLabel(str(after.status))}` +
            dealtTo(entry, detail.dealt_to),
        ),
      ];
    },
  },
  'give-verdicts/verdicts': { parts: verdicts, changes: verdictChanges },
  'change-verdicts/verdicts': { parts: verdicts, changes: verdictChanges },
  'give-verdicts/verdict_undone': {
    parts(entry, context) {
      const { actor, text, vendor, detail, before, after } = sentence(entry, context);
      return [
        actor,
        text('undid their verdict on '),
        vendor,
        text(
          `: ${statusLabel(str(before.status))} back to ${statusLabel(str(after.status))}` +
            dealtTo(entry, detail.dealt_to),
        ),
      ];
    },
  },
  'give-verdicts/verdicts_undone': {
    parts(entry, context) {
      const { actor, text, who } = sentence(entry, context);
      const mine = ownVerdict(entry, context.own);
      if (mine) {
        return [
          actor,
          text(
            `undid their verdicts on ${andOthers(entry)}: ${statusLabel(str(mine.before.status))} ` +
              `back to ${statusLabel(str(mine.after.status))}${dealtTo(entry, mine.dealtTo)}`,
          ),
        ];
      }
      const parts: MarketHistoryPart[] = [
        actor,
        text(
          `undid their verdicts on ${plural(entry.vendors.length, 'application', 'applications')}: `,
        ),
      ];
      entry.vendors.forEach((email, index) => {
        if (index) parts.push(text(', '));
        parts.push(who(email));
      });
      return parts;
    },
    changes: verdictChanges,
  },
  'give-verdicts/follow_up_owner': {
    parts(entry, context) {
      const { actor, text, vendor, after } = sentence(entry, context);
      return [
        actor,
        text('handed the follow-up on '),
        vendor,
        text(` to ${str(after.follow_up_owner)}`),
      ];
    },
  },
  'choose-reviewers/reviewers': {
    parts(entry, context) {
      const { actor, text, before, after } = sentence(entry, context);
      const was = addresses(before.reviewers);
      const now = addresses(after.reviewers);
      if (!now.length) return [actor, text('removed every reviewer')];
      if (!was.length) return [actor, text(`chose the reviewers: ${listed(now)}`)];
      const added = now.filter((address) => !was.includes(address));
      const removed = was.filter((address) => !now.includes(address));
      const changes = [
        ...(added.length ? [`added ${listed(added)}`] : []),
        ...(removed.length ? [`removed ${listed(removed)}`] : []),
      ];
      return [actor, text(`changed the reviewers: ${changes.join(', ')}`)];
    },
    changes(entry) {
      const detail = asDetail(entry.detail);
      const team = (side: unknown) => valueText(addresses(asDetail(side).reviewers).join('\n'));
      return {
        changed: [{ field: 'Reviewers', before: team(detail.before), after: team(detail.after) }],
        recorded: [],
      };
    },
  },
  '*/dealt': {
    parts(entry, context) {
      const { own } = context;
      const { actor, text, who } = sentence(entry, context);
      const shares = dealtShares(entry);
      const mine = ownShare(entry, own);
      const one = mine ?? (shares.length === 1 ? shares[0] : undefined);
      if (entry.action === 'apply' && one?.after) {
        return mine
          ? [text(`The application was dealt to ${one.after} as it arrived`)]
          : [
              text('The application of '),
              who(one.vendor),
              text(` was dealt to ${one.after} as it arrived`),
            ];
      }
      if (entry.action === MIGRATED) return havingWaited(shares, one, mine, text, who);
      if (one?.followUp) {
        const followUp = mine
          ? [text('the follow-up')]
          : [text('the follow-up of '), who(one.vendor)];
        return [
          actor,
          text('dealt '),
          ...followUp,
          text(` from ${one.followUp.before ?? 'nobody'} to ${one.followUp.after ?? 'nobody'}`),
        ];
      }
      if (one) {
        const application = mine
          ? [text('the application')]
          : [text('the application of '), who(one.vendor)];
        return one.after
          ? [actor, text('dealt '), ...application, text(` to ${one.after}`)]
          : [actor, text('returned '), ...application, text(' to first come, first served')];
      }
      const { many, among } = counted(shares);
      return among
        ? [actor, text(`dealt ${many} among ${plural(among, 'reviewer', 'reviewers')}`)]
        : [actor, text(`returned ${many} to first come, first served`)];
    },
    changes(entry, { own }) {
      const mine = ownShare(entry, own);
      const reviewer = (share: DealtShare, field: string) => ({
        field,
        before: valueText(share.before),
        after: valueText(share.after),
      });
      return {
        changed: mine
          ? [
              reviewer(mine, 'Reviewer'),
              ...(mine.followUp
                ? [
                    {
                      field: 'Follow-up owner',
                      before: valueText(mine.followUp.before),
                      after: valueText(mine.followUp.after),
                    },
                  ]
                : []),
            ]
          : dealtShares(entry).map((share) => reviewer(share, share.vendor)),
        recorded: [],
      };
    },
  },
};

export const namedValues: HistoryArea['namedValues'] = {
  status: statusLabel,
};

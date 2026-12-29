import { getRoleDisplayName } from '@/utils/permissions';
import {
  asDetail,
  invitationDeclined,
  invitationWithdrawn,
  invited,
  listed,
  permissionRows,
  roleChanged,
  roleGiven,
  roleTaken,
  rowLabel,
  sentence,
  str,
  type HistoryArea,
  type HistoryReaders,
} from './shared';

const AISLES: Array<[string, string]> = [
  ['wallBufferMm', 'wall buffer'],
  ['tableSpacingMm', 'table spacing'],
  ['walkwayWidthMm', 'walkway'],
];

const APPROVED_WITHOUT_ACTOR: Record<string, string> = {
  site_admin: 'Conventioner approved the organization to create markets',
  created_by_site_admin: 'Conventioner approved the organization as it was made',
  existing: 'The organization was approved to create markets when approvals began',
  operator: 'Conventioner approved the organization for its test markets',
};

function colourClause(before: unknown, after: unknown): string {
  if (!str(after)) return "removed the organization's colour";
  if (!str(before)) return `set the organization's colour to ${str(after)}`;
  return `changed the organization's colour from ${str(before)} to ${str(after)}`;
}

function logoClause(before: unknown, after: unknown): string {
  if (!str(after)) return "removed the organization's logo";
  return `${str(before) ? 'changed' : 'added'} the organization's logo`;
}

export const readers: HistoryReaders = {
  'approve-organization/approved': {
    parts(entry, context) {
      const { actor, text, detail } = sentence(entry, context);
      const via = str(detail.via);
      if (via === 'link' && entry.actor) {
        return [actor, text('approved the organization to create markets with an approval link')];
      }
      return [
        text(
          APPROVED_WITHOUT_ACTOR[via] ?? 'Conventioner approved the organization to create markets',
        ),
      ];
    },
  },
  'approve-organization/revoked': {
    parts(entry, context) {
      const { text } = sentence(entry, context);
      return [text("Conventioner withdrew the organization's approval to create markets")];
    },
  },
  'change-organization/look_changed': {
    parts(entry, context) {
      const { actor, text, before, after } = sentence(entry, context);
      const clauses = [
        'colour' in after ? colourClause(before.colour, after.colour) : '',
        'logo' in after ? logoClause(before.logo, after.logo) : '',
      ];
      return [actor, text(clauses.filter(Boolean).join(' and '))];
    },
  },
  'change-organization/renamed': {
    parts(entry, context) {
      const { actor, text, before, after } = sentence(entry, context);
      return [
        actor,
        text(`renamed the organization from "${str(before.name)}" to "${str(after.name)}"`),
      ];
    },
  },
  'manage-organization-admins/role_given': { parts: roleGiven },
  'manage-organization-admins/role_changed': { parts: roleChanged },
  'manage-organization-admins/role_taken': { parts: roleTaken },
  'manage-organization-admins/invited': { parts: invited },
  'manage-organization-admins/invitation_withdrawn': { parts: invitationWithdrawn },
  'manage-organization-admins/invitation_declined': { parts: invitationDeclined },
  'manage-organization-members/role_given': { parts: roleGiven },
  'manage-organization-members/role_taken': { parts: roleTaken },
  'manage-organization-members/invited': { parts: invited },
  'manage-organization-members/invitation_withdrawn': { parts: invitationWithdrawn },
  'manage-organization-members/invitation_declined': { parts: invitationDeclined },
  'transfer-organization/': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [
        actor,
        text(`transferred ownership of the organization to ${str(entry.subject.email)}`),
      ];
    },
  },
  'create-market/': {
    parts(entry, context) {
      const { actor, text, after } = sentence(entry, context);
      return [actor, text(`created the market "${str(after.name)}"`)];
    },
  },
  'delete-market/': {
    parts(entry, context) {
      const { actor, text, before } = sentence(entry, context);
      return [actor, text(`deleted the market "${str(before.name)}"`)];
    },
  },
  'manage-floorplan-templates/template_added': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text(`added the floorplan template "${str(entry.subject.name)}"`)];
    },
  },
  'manage-floorplan-templates/template_changed': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text(`changed the floorplan template "${str(entry.subject.name)}"`)];
    },
  },
  'manage-floorplan-templates/template_removed': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text(`removed the floorplan template "${str(entry.subject.name)}"`)];
    },
  },
  'manage-floorplan-templates/template_moved_out': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [
        actor,
        text(`moved the floorplan template "${str(entry.subject.name)}" out of the organization`),
      ];
    },
  },
  'manage-floorplan-templates/template_moved_in': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [
        actor,
        text(`moved the floorplan template "${str(entry.subject.name)}" into the organization`),
      ];
    },
  },
  'change-the-default/permission_set': {
    parts(entry, context) {
      const { labels } = context;
      const { actor, text, before, after } = sentence(entry, context);
      return [
        actor,
        text(
          `changed ${rowLabel(entry, labels)} for new markets from ` +
            `${getRoleDisplayName(str(before.role))} to ${getRoleDisplayName(str(after.role))}`,
        ),
      ];
    },
  },
  'change-the-default/permission_reset': {
    parts(entry, context) {
      const { labels } = context;
      const { actor, text, after } = sentence(entry, context);
      return [
        actor,
        text(
          `set ${rowLabel(entry, labels)} for new markets back to its default, ` +
            getRoleDisplayName(str(after.role)),
        ),
      ];
    },
  },
  'change-the-default/permission_table_reset': {
    parts(entry, context) {
      const { labels } = context;
      const { actor, text, after } = sentence(entry, context);
      const rows = Object.keys(after).map((id) => labels[id] ?? id);
      return [
        actor,
        text(
          rows.length === 1
            ? `reset ${rows[0]} for new markets to its built-in default`
            : `reset ${listed(rows)} for new markets to their built-in defaults`,
        ),
      ];
    },
    changes: permissionRows,
  },
};

export const wordedValues: HistoryArea['wordedValues'] = {
  table_types: (value) =>
    Array.isArray(value) && value.length
      ? value
          .map(asDetail)
          .map((type) => `${str(type.name)} ${str(type.widthMm)} × ${str(type.heightMm)} mm`)
          .join(', ')
      : 'none',
  aisles: (value) => {
    const aisles = asDetail(value);
    const set = AISLES.filter(([key]) => aisles[key] !== undefined && aisles[key] !== null);
    return set.length
      ? set.map(([key, words]) => `${words} ${str(aisles[key])} mm`).join(', ')
      : 'none';
  },
};

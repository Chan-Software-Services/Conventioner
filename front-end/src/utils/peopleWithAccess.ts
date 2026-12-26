import type { MarketRole, PermissionTableRow, PersonWithAccess } from '@/assets/types/datatypes';
import { WHO_MAY_CHOICES } from '@/utils/permissionTable';
import { getRoleDisplayName } from '@/utils/permissions';

export function roleWords(person: PersonWithAccess, organizationName: string): string {
  const role = getRoleDisplayName(person.role);
  return person.fromOrganization ? `${role}, through ${organizationName}` : role;
}

export function roleAddingNothing(person: PersonWithAccess) {
  return person.fromOrganization ? person.marketRole : null;
}

export function alsoWords(person: PersonWithAccess, organizationName: string): string {
  const role = roleAddingNothing(person);
  if (!role) return '';
  const place = person.organizationRole === 'admin' ? 'an admin' : 'a member';
  return (
    `Also ${getRoleDisplayName(role)} on this market: this adds nothing while they ` +
    `are ${place} of ${organizationName}.`
  );
}

export function marketRemoval(
  person: PersonWithAccess,
  marketName: string,
  organizationName: string,
): { title: string; loses: string; keeps: string } {
  const role = getRoleDisplayName(person.marketRole ?? person.role);
  const keeps =
    person.organizationRole === 'admin'
      ? `They can still run it as an admin of ${organizationName}.`
      : person.organizationRole === 'member'
        ? `They can still view it as a member of ${organizationName}.`
        : '';
  return {
    title: `Remove ${person.email} from ${marketName}?`,
    loses: `They lose their ${role} role on it.`,
    keeps,
  };
}

function withArticle(role: MarketRole): string {
  const name = getRoleDisplayName(role);
  return `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`;
}

export function marketRoleChange(
  person: PersonWithAccess,
  role: MarketRole,
  marketName: string,
  table: PermissionTableRow[],
): { title: string; was: string; kind: 'gains' | 'loses' | 'alike'; lead: string; rows: string[] } {
  const rank = (of: MarketRole) => WHO_MAY_CHOICES.indexOf(of);
  const [low, high] = [rank(person.role), rank(role)].sort((a, b) => a - b);
  const rows = table
    .filter((row) => rank(row.role) > low && rank(row.role) <= high)
    .map((row) => row.label);
  const moving = rank(role) > rank(person.role) ? 'gains' : 'loses';
  return {
    title: `Make ${person.email} ${withArticle(role)}?`,
    was: `They are ${withArticle(person.role)} on ${marketName} now.`,
    kind: rows.length ? moving : 'alike',
    lead: !rows.length
      ? "This market's permissions treat the two roles alike, so nothing they may do changes."
      : moving === 'gains'
        ? `As ${withArticle(role)} they could also:`
        : `As ${withArticle(role)} they could no longer:`,
    rows,
  };
}

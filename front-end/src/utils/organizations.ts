import {
  type Organization,
  type OrganizationPerson,
  type OrganizationRoleType,
  type PermissionTableRow,
  type ThemeObject,
} from '@/assets/types/datatypes';
import { api } from '@/utils/api';

export type RawOrganization = {
  id: string;
  name: string;
  ownerEmail?: string;
  owner_email?: string;
  adminPeople?: OrganizationPerson[];
  memberPeople?: OrganizationPerson[];
  theme?: ThemeObject;
  userRole?: OrganizationRoleType;
  user_role?: OrganizationRoleType;
  defaultPermissionTable?: PermissionTableRow[];
  marketCount: number;
  marketsWithOwnRole: Record<string, number>;
  approved?: boolean;
};

export function parseOrgFromApi(org: RawOrganization): Organization {
  const userRole = org.userRole ?? org.user_role;
  return {
    id: org.id,
    name: org.name,
    ownerEmail: org.ownerEmail ?? org.owner_email,
    adminPeople: org.adminPeople ?? [],
    memberPeople: org.memberPeople ?? [],
    theme: org.theme,
    userRole: userRole ?? undefined,
    defaultPermissionTable: org.defaultPermissionTable,
    marketCount: org.marketCount,
    marketsWithOwnRole: org.marketsWithOwnRole,
    // Anything but true is not approved: the gate fails closed here as it does on the server.
    approved: org.approved === true,
  };
}

export async function fetchOrganizations(): Promise<Organization[]> {
  const response = await api.get('/organizations');
  return (response.data.organizations || []).map(parseOrgFromApi);
}

/** "11 markets", "1 market". */
function markets(count: number): string {
  return `${count} market${count === 1 ? '' : 's'}`;
}

/**
 * What Manage organization's Remove asks, and what the person loses (E38/F15/S01): its markets,
 * which they reach through it, less any they hold a role on of their own, which removing them
 * leaves. The counts are the organization read's.
 */
export function organizationRemoval(
  org: Organization,
  userId: string,
  email: string,
): { title: string; loses: string } {
  const title = `Remove ${email} from ${org.name}?`;
  const count = org.marketCount;
  if (count === 0) return { title, loses: 'It has no markets yet.' };
  const kept = Math.min(org.marketsWithOwnRole[userId] ?? 0, count);
  if (kept === 0) return { title, loses: `They lose access to its ${markets(count)}.` };
  if (kept === count) {
    return { title, loses: `They keep its ${markets(count)}, each through a role of their own.` };
  }
  return {
    title,
    loses:
      `They lose access to ${count - kept} of its ${markets(count)}, ` +
      `and keep the ${kept} they hold a role on of their own.`,
  };
}

/** The two places below the owner that the owner moves a person between. */
export type OrganizationPlace = 'admin' | 'member';

/**
 * What Manage organization's "Make member" and "Make admin" ask (T283), and what the person gains or
 * loses on the organization's markets: a member reads every one of them, an admin runs every one.
 */
export function organizationPlaceChange(
  org: Organization,
  email: string,
  to: OrganizationPlace,
): { title: string; text: string; confirmLabel: string } {
  if (to === 'member') {
    return {
      title: `Make ${email} a member?`,
      text:
        `They will read every market of ${org.name} instead of running it, ` +
        'unless a market gives them a role of its own.',
      confirmLabel: 'Make member',
    };
  }
  return {
    title: `Make ${email} an admin?`,
    text: `They will run every market of ${org.name} as its Admin.`,
    confirmLabel: 'Make admin',
  };
}

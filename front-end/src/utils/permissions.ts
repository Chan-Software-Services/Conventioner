import { type Market, MarketRole } from '@/assets/types/datatypes';
import { MarketAction, mayTake } from '@/utils/marketActions';

type Answered = Pick<Market, 'actionRefusals'> | null | undefined;

const ROW_OF_ROLE: Record<MarketRole, MarketAction | null> = {
  [MarketRole.Owner]: null,
  [MarketRole.Admin]: MarketAction.ManageAdmins,
  [MarketRole.Editor]: MarketAction.ManageEditorsAndViewers,
  [MarketRole.Viewer]: MarketAction.ManageEditorsAndViewers,
};

export const GIVEN_ROLES: MarketRole[] = [MarketRole.Admin, MarketRole.Editor, MarketRole.Viewer];

export function canManageRoles(market: Answered, role: MarketRole): boolean {
  const row = ROW_OF_ROLE[role];
  return row !== null && mayTake(market, row);
}

export function getRolesForChange(market: Answered, targetRole: MarketRole): MarketRole[] {
  if (!canManageRoles(market, targetRole)) return [];
  return GIVEN_ROLES.filter((role) => role !== targetRole && canManageRoles(market, role));
}

export function getRoleDisplayName(role: string): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

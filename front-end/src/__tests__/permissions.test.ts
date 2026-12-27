import { describe, expect, it } from 'vitest';
import { MarketRole } from '@/assets/types/datatypes';
import { MarketAction } from '@/utils/marketActions';
import { canManageRoles, getRolesForChange } from '@/utils/permissions';
import { answersRefusing, VIEWER_ANSWERS } from './support/servedAnswers';

const SERVED_TO_OWNER = { actionRefusals: answersRefusing() };
const SERVED_TO_ADMIN = { actionRefusals: answersRefusing(MarketAction.ManageAdmins) };
const SERVED_TO_EDITOR = {
  actionRefusals: answersRefusing(MarketAction.ManageAdmins, MarketAction.ManageEditorsAndViewers),
};
const SERVED_TO_VIEWER = { actionRefusals: VIEWER_ANSWERS };

describe('canManageRoles', () => {
  it("never offers to change or take an owner's role, which the server refuses", () => {
    expect(canManageRoles(SERVED_TO_OWNER, MarketRole.Owner)).toBe(false);
    expect(canManageRoles(SERVED_TO_ADMIN, MarketRole.Owner)).toBe(false);
  });

  it("lets an owner manage an admin's role, and an admin only an editor's or a viewer's", () => {
    expect(canManageRoles(SERVED_TO_OWNER, MarketRole.Admin)).toBe(true);
    expect(canManageRoles(SERVED_TO_ADMIN, MarketRole.Admin)).toBe(false);
    expect(canManageRoles(SERVED_TO_ADMIN, MarketRole.Editor)).toBe(true);
    expect(canManageRoles(SERVED_TO_EDITOR, MarketRole.Viewer)).toBe(false);
    expect(canManageRoles(SERVED_TO_VIEWER, MarketRole.Viewer)).toBe(false);
  });

  it('answers by the row, whoever holds it: a row the server changed is followed', () => {
    const editorGivingRoles = { actionRefusals: answersRefusing(MarketAction.ManageAdmins) };

    expect(canManageRoles(editorGivingRoles, MarketRole.Viewer)).toBe(true);
  });

  it('offers nothing on a read that carries no answer', () => {
    expect(canManageRoles({}, MarketRole.Viewer)).toBe(false);
    expect(canManageRoles(null, MarketRole.Viewer)).toBe(false);
  });
});

describe('getRolesForChange', () => {
  it('offers the roles this person may grant, other than the one already held', () => {
    expect(getRolesForChange(SERVED_TO_OWNER, MarketRole.Editor)).toEqual([
      MarketRole.Admin,
      MarketRole.Viewer,
    ]);
    expect(getRolesForChange(SERVED_TO_ADMIN, MarketRole.Editor)).toEqual([MarketRole.Viewer]);
    expect(getRolesForChange(SERVED_TO_ADMIN, MarketRole.Viewer)).toEqual([MarketRole.Editor]);
  });

  it('offers nothing for a role this person may not take', () => {
    expect(getRolesForChange(SERVED_TO_ADMIN, MarketRole.Admin)).toEqual([]);
    expect(getRolesForChange(SERVED_TO_OWNER, MarketRole.Owner)).toEqual([]);
  });

  it('offers nothing to someone who grants nothing', () => {
    expect(getRolesForChange(SERVED_TO_EDITOR, MarketRole.Viewer)).toEqual([]);
  });
});

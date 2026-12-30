from typing import Any, Dict, List, Optional

import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.users as UsersApi
import invitations as Invitations
import organization_people as OrganizationPeople
from client_errors import ConflictError
from utils.email_address import normalized_email


def waiting(requesting_user: str) -> List[Dict[str, Any]]:
    found = Invitations.waiting_for_address(normalized_email(requesting_user))

    def targets(kind: str) -> List[str]:
        return [invitation["target_id"] for invitation in found
                if invitation["target_kind"] == kind]
    names = {
        Invitations.MARKET: MarketsApi.live_market_names(targets(Invitations.MARKET)),
        Invitations.ORGANIZATION: OrgsApi.live_organization_names(
            targets(Invitations.ORGANIZATION)),
    }
    return [
        Invitations.invitee_served(
            invitation, names[invitation["target_kind"]][invitation["target_id"]])
        for invitation in found
        if invitation["target_id"] in names.get(invitation["target_kind"], {})
    ]


def accept(invitation_id: str, requesting_user: str) -> Dict[str, Any]:
    invitation = Invitations.addressed(invitation_id, normalized_email(requesting_user))
    invitee = UsersApi.get_user(requesting_user)
    if invitation["target_kind"] == Invitations.MARKET:
        return MarketsApi.give_role_by_invitation(invitation, invitee)
    if invitation["target_kind"] == Invitations.ORGANIZATION:
        return OrganizationPeople.place_by_invitation(invitation, invitee)
    raise Invitations.InvitationEnded()


def decline(invitation_id: str, sent_at: Optional[str], requesting_user: str) -> None:
    address = normalized_email(requesting_user)
    invitation = Invitations.addressed(invitation_id, address)
    if not Invitations.stands_at(invitation, sent_at):
        raise ConflictError(Invitations.CHANGED_BEFORE_DECLINE)
    if invitation["target_kind"] == Invitations.MARKET:
        MarketsApi.decline_market_invitation(invitation, address)
        return
    if invitation["target_kind"] == Invitations.ORGANIZATION:
        OrgsApi.decline_organization_invitation(invitation, address)
        return
    raise Invitations.InvitationEnded()

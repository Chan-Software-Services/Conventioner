from dataclasses import dataclass
from enum import Enum
from typing import AbstractSet, Dict, Iterable, List, Optional, Tuple

from essential_fields import TABLE_CHOICE_FULL
from utils.email_address import normalized_email


@dataclass(frozen=True)
class ShareRequest:
    email: str
    table_choice: Optional[str]
    partners: Tuple[str, ...] = ()
    taking_part: bool = True

    @property
    def wants_whole_table(self) -> bool:
        return self.table_choice == TABLE_CHOICE_FULL


class Reason(str, Enum):
    NO_ADDRESS = "no_address"
    NO_APPLICANT = "no_applicant"
    PARTNER_WANTS_FULL_TABLE = "partner_wants_full_table"
    PARTNER_NOT_ACCEPTED = "partner_not_accepted"
    PARTNER_ASKED_FOR_SOMEONE_ELSE = "partner_asked_for_someone_else"
    ANOTHER_NAMED_NOT_USED = "another_named_not_used"


@dataclass(frozen=True)
class Unpaired:
    reason: Reason
    address: Optional[str] = None

    def as_payload(self) -> Dict[str, str]:
        payload = {"reason": self.reason.value}
        if self.address is not None:
            payload["address"] = self.address
        return payload


class _Market:
    def __init__(self, requests: Iterable[ShareRequest]):
        self.by_address = {normalized_email(request.email): request for request in requests}

    def chosen(self, request: ShareRequest) -> Optional[str]:
        written = [normalized_email(address) for address in request.partners if normalized_email(address)]
        return next((a for a in written if a in self.by_address), written[0] if written else None)

    def named(self, request: ShareRequest) -> Optional[ShareRequest]:
        partner = self.by_address.get(self.chosen(request) or "")
        if request.wants_whole_table or partner is None or partner is request:
            return None
        return None if partner.wants_whole_table or not partner.taking_part else partner

    def in_force(self) -> Dict[str, ShareRequest]:
        stands: Dict[int, bool] = {}
        for request in self.by_address.values():
            self._resolve(request, stands)
        return {
            request.email: self.named(request)
            for request in self.by_address.values() if stands[id(request)]
        }

    def _resolve(self, start: ShareRequest, stands: Dict[int, bool]) -> None:
        path: List[ShareRequest] = []
        position: Dict[int, int] = {}
        request = start
        while id(request) not in stands:
            named = self.named(request)
            if named is None:
                stands[id(request)] = False
                break
            if self.named(named) is request:
                stands[id(request)] = stands[id(named)] = True
                break
            if id(request) in position:
                ring = path[position[id(request)]:]
                first = min(range(len(ring)), key=lambda i: normalized_email(ring[i].email))
                for step in range(len(ring)):
                    stands[id(ring[(first + step) % len(ring)])] = (
                        step % 2 == 0 and not (len(ring) % 2 and step == len(ring) - 1)
                    )
                break
            position[id(request)] = len(path)
            path.append(request)
            request = named
        for request in reversed(path):
            if id(request) not in stands:
                stands[id(request)] = not stands[id(self.named(request))]


def requests_in_force(requests: Iterable[ShareRequest]) -> Dict[str, str]:
    return {asker: named.email for asker, named in _Market(requests).in_force().items()}


def why_unpaired(
    requests: Iterable[ShareRequest], answered: AbstractSet[str],
) -> Dict[str, Optional[Unpaired]]:
    market = _Market(requests)
    in_force = market.in_force()
    asked = {normalized_email(email) for email in answered}

    def reason(request: ShareRequest) -> Optional[Unpaired]:
        if (request.wants_whole_table or not request.taking_part
                or normalized_email(request.email) not in asked):
            return None
        partner = market.chosen(request)
        if not partner:
            return Unpaired(Reason.NO_ADDRESS)
        named = market.by_address.get(partner)
        if named is None or named is request:
            return Unpaired(Reason.NO_APPLICANT, partner)
        if not named.taking_part:
            return Unpaired(Reason.PARTNER_NOT_ACCEPTED, partner)
        if named.wants_whole_table:
            return Unpaired(Reason.PARTNER_WANTS_FULL_TABLE, partner)
        if request.email not in in_force:
            return Unpaired(Reason.PARTNER_ASKED_FOR_SOMEONE_ELSE, partner)
        unused = next((
            normalized_email(a) for a in request.partners
            if normalized_email(a) != partner and normalized_email(a) in market.by_address
        ), None)
        return Unpaired(Reason.ANOTHER_NAMED_NOT_USED, unused) if unused else None

    return {request.email: reason(request) for request in market.by_address.values()}

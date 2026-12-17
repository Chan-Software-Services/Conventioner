import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Sequence

from pymongo.errors import PyMongoError

import application_status as ReviewState
from datatypes import (
    AnswerUpdate, Application, ApplicationStatus, ApplicationType, FormField, MarketPerson,
)
from db_config import get_database
import essential_fields as EssentialFields
from utils.email_address import normalized_email

logger = logging.getLogger(__name__)

APPLICATIONS_COLLECTION = "applications"
MARKET_ID_FIELD = "market_id"
APPLICANT_EMAIL_FIELD = "applicant_email"
APPLICATION_TYPE_FIELD = "application_type"
STATUS_FIELD = "status"
ANSWER_UPDATES_FIELD = "answer_updates"
APPLICANT_IDENTITY_INDEX = "market_applicant_type_unique"

db = get_database()
applications_collection = db[APPLICATIONS_COLLECTION]

_indexes_ready = False


class ApplicationIndexError(RuntimeError):
    pass


def ensure_application_indexes() -> None:
    global _indexes_ready
    if _indexes_ready:
        return
    try:
        applications_collection.create_index(
            [(MARKET_ID_FIELD, 1), (APPLICANT_EMAIL_FIELD, 1), (APPLICATION_TYPE_FIELD, 1)],
            unique=True,
            name=APPLICANT_IDENTITY_INDEX,
        )
    except PyMongoError as exc:
        message = (
            f"The unique index {APPLICANT_IDENTITY_INDEX} on "
            f"({MARKET_ID_FIELD}, {APPLICANT_EMAIL_FIELD}, {APPLICATION_TYPE_FIELD}) could not be "
            f"built ({type(exc).__name__}, code {getattr(exc, 'code', None)}), so nothing is "
            f"stopping one applicant from holding two applications at one market. If the "
            f"collection already holds duplicates, that is what is blocking the build, and they "
            f"have to be merged or removed before applications can be served. Applications "
            f"sharing an identity: {_duplicate_applications()}."
        )
        logger.critical("%s", message)
        raise ApplicationIndexError(message) from None
    _indexes_ready = True


def _duplicate_applications() -> str:
    try:
        stored = applications_collection.find(
            {}, {"id": 1, MARKET_ID_FIELD: 1, APPLICANT_EMAIL_FIELD: 1, APPLICATION_TYPE_FIELD: 1})
        by_identity: Dict[tuple, List[str]] = {}
        for doc in stored:
            identity = (doc.get(MARKET_ID_FIELD), doc.get(APPLICANT_EMAIL_FIELD),
                        doc.get(APPLICATION_TYPE_FIELD))
            by_identity.setdefault(identity, []).append(str(doc.get("id")))
    except PyMongoError as exc:
        return f"not read ({type(exc).__name__})"
    shared = [ids for ids in by_identity.values() if len(ids) > 1]
    return "; ".join(", ".join(ids) for ids in shared) or "none found"


def market_filter(market_id: str) -> Dict[str, Any]:
    return {MARKET_ID_FIELD: market_id}


def applicant_filter(market_id: str, email: str, application_type: str) -> Dict[str, Any]:
    return {
        MARKET_ID_FIELD: market_id,
        APPLICANT_EMAIL_FIELD: email,
        APPLICATION_TYPE_FIELD: application_type,
    }


def count_applications_for_market(market_id: str) -> int:
    return applications_collection.count_documents(market_filter(market_id))


def _newest_first(query: Dict[str, Any]) -> List[Dict[str, Any]]:
    ensure_application_indexes()
    documents = []
    for doc in applications_collection.find(query).sort("submitted_at", -1):
        doc.pop("_id", None)
        documents.append(doc)
    return documents


def list_applications_for_market(market_id: str) -> List[Dict[str, Any]]:
    return _newest_first(market_filter(market_id))


def vendor_names_for_market(market_id: str) -> Dict[str, str]:
    return _names_by_address(market_id, EssentialFields.display_name)


def vendor_full_names_for_market(market_id: str) -> Dict[str, str]:
    return _names_by_address(
        market_id,
        lambda form_data: str(form_data.get(EssentialFields.FULL_NAME_KEY) or "").strip(),
    )


def vendor_business_names_for_market(market_id: str) -> Dict[str, str]:
    return _names_by_address(
        market_id, EssentialFields.business_name, [EssentialFields.BUSINESS_NAME_KEY])


SEARCHED_ANSWER_TYPES = ("text", "email")

SEARCHED_ANSWER_LENGTH = 80


def vendor_search_terms_for_market(
    market_id: str, fields: List[FormField], placed: Iterable[str],
) -> Dict[str, List[str]]:
    asked = [field.key for field in fields if field.type in SEARCHED_ANSWER_TYPES]
    keys = [EssentialFields.PREFERRED_NAME_KEY, EssentialFields.FULL_NAME_KEY,
            EssentialFields.BUSINESS_NAME_KEY, *asked]
    at_a_table = {str(email).strip().lower() for email in placed}
    terms: Dict[str, List[str]] = {}
    for email, answers in _answers_by_address(market_id, keys).items():
        if email not in at_a_table:
            continue
        found = [str(answers[key]).strip() for key in keys if isinstance(answers.get(key), str)]
        found = [term for term in found if term and len(term) <= SEARCHED_ANSWER_LENGTH]
        if found:
            terms[email] = found
    return terms


def vendor_answers_for_market(market_id: str, keys: List[str]) -> Dict[str, Dict[str, Any]]:
    return _answers_by_address(market_id, keys)


def list_applications_with_answers(
    market_id: str, keys: List[str],
) -> List[Dict[str, Any]]:
    ensure_application_indexes()
    projection = {"_id": 0, "id": 1, **{
        f"{field}.{key}": 1 for key in keys for field in ("form_data", ANSWER_UPDATES_FIELD)}}
    return list(applications_collection.find(market_filter(market_id), projection))


_NAME_KEYS = (EssentialFields.FULL_NAME_KEY, EssentialFields.PREFERRED_NAME_KEY)


def _names_by_address(
    market_id: str, name_of, keys: Iterable[str] = _NAME_KEYS,
) -> Dict[str, str]:
    keys = list(keys)
    names = {
        email: name_of(answers) for email, answers in _answers_by_address(market_id, keys).items()
    }
    return {email: name for email, name in names.items() if name}


def _answers_by_address(market_id: str, keys: List[str]) -> Dict[str, Dict[str, Any]]:
    ensure_application_indexes()
    projection = {"_id": 0, APPLICANT_EMAIL_FIELD: 1, APPLICATION_TYPE_FIELD: 1, **{
        f"{field}.{key}": 1 for key in keys for field in ("form_data", ANSWER_UPDATES_FIELD)}}
    answers: Dict[str, Dict[str, Any]] = {}
    from_main: set = set()
    for doc in applications_collection.find(market_filter(market_id), projection):
        email = str(doc.get(APPLICANT_EMAIL_FIELD) or "").strip().lower()
        if not email or email in from_main:
            continue
        answers[email] = effective_answers(doc)
        if doc.get(APPLICATION_TYPE_FIELD, ApplicationType.MAIN.value) == ApplicationType.MAIN.value:
            from_main.add(email)
    return answers


def effective_answers(application: Any) -> Dict[str, Any]:
    if isinstance(application, Application):
        answers, updates = application.form_data, application.answer_updates
    else:
        answers = application.get("form_data")
        updates = application.get(ANSWER_UPDATES_FIELD)
    effective = dict(answers or {})
    for key, update in (updates or {}).items():
        effective[key] = update.value if isinstance(update, AnswerUpdate) else update.get("value")
    return effective


def find_application_by_id(app_id: str) -> Optional[Dict[str, Any]]:
    ensure_application_indexes()
    doc = applications_collection.find_one({"id": app_id})
    if doc:
        doc.pop("_id", None)
    return doc


def main_applications_from(market_id: str, addresses: Iterable[str]) -> List[Dict[str, Any]]:
    wanted = sorted(set(addresses))
    if not wanted:
        return []
    return _newest_first({
        **market_filter(market_id),
        APPLICANT_EMAIL_FIELD: {"$in": wanted},
        APPLICATION_TYPE_FIELD: ApplicationType.MAIN.value,
    })


def find_application_by_email(market_id: str, email: str) -> Optional[Dict[str, Any]]:
    ensure_application_indexes()
    doc = applications_collection.find_one(
        applicant_filter(market_id, email, ApplicationType.MAIN.value)
    )
    if doc:
        doc.pop("_id", None)
    return doc


def undecided_in_arrival_order(
    market_id: str, follow_ups_of: Iterable[str] = (),
) -> List[Dict[str, Any]]:
    owners = {str(address).strip().lower() for address in follow_ups_of}

    def dealable(doc: Dict[str, Any]) -> bool:
        if doc.get(STATUS_FIELD) in ReviewState.UNDECIDED_STATUSES:
            return True
        owner = str((doc.get("follow_up_owner") or {}).get("email") or "").strip().lower()
        return doc.get(STATUS_FIELD) == ApplicationStatus.NEEDS_FOLLOW_UP.value and owner in owners

    return _in_arrival_order([doc for doc in list_applications_for_market(market_id)
                              if dealable(doc)])


ARRIVING_FIELD = "arriving"


_ARRIVING_PROJECTION = {"_id": 0, "id": 1, "applicant_email": 1, "submitted_at": 1,
                        ARRIVING_FIELD: 1, STATUS_FIELD: 1, "verdict_by": 1, "added_by": 1,
                        "origin": 1, "reviewer": 1, "follow_up_owner": 1}


def _waiting_filter(market_id: str) -> Dict[str, Any]:
    return {MARKET_ID_FIELD: market_id, ARRIVING_FIELD: {"$type": "object"}}


def arriving_in_arrival_order(market_id: str) -> List[Dict[str, Any]]:
    ensure_application_indexes()
    return _in_arrival_order(list(applications_collection.find(
        _waiting_filter(market_id), _ARRIVING_PROJECTION)))


def any_arriving(market_id: str) -> bool:
    return applications_collection.find_one(
        _waiting_filter(market_id)) is not None


CLAIM_LEASE = timedelta(minutes=5)
CLAIM_UNSET = {"held_by": "", "held_until": ""}


def _now(now: Optional[datetime]) -> datetime:
    return now or datetime.now(timezone.utc)


def _submitted(doc: Dict[str, Any]) -> Optional[datetime]:
    raw = doc.get("submitted_at")
    if not raw:
        return None
    try:
        at = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
    except ValueError:
        return None
    return at if at.tzinfo else at.replace(tzinfo=timezone.utc)


def _in_arrival_order(docs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    keyed = [(_submitted(doc), index, doc) for index, doc in enumerate(docs)]
    keyed.sort(key=lambda k: (k[0] is None, k[0] or datetime.min.replace(tzinfo=timezone.utc), k[1]))
    return [doc for _, _, doc in keyed]


def holds(
    held_by: Optional[Dict[str, Any]], held_until: Optional[str], now: Optional[datetime] = None,
) -> Optional[Dict[str, Any]]:
    if not held_by or not held_until:
        return None
    try:
        until = datetime.fromisoformat(held_until)
    except ValueError:
        return None
    return held_by if until > _now(now) else None


def holder_of(doc: Dict[str, Any], now: Optional[datetime] = None) -> Optional[Dict[str, Any]]:
    return holds(doc.get("held_by"), doc.get("held_until"), now)


def claim_next_for_review(
    market_id: str, person: MarketPerson, after: Optional[str], include_follow_ups: bool,
    now: Optional[datetime] = None, want: Optional[str] = None, chosen: bool = False,
    mine_only: bool = False,
) -> Optional[Dict[str, Any]]:
    now = _now(now)
    statuses = ReviewState.UNDECIDED_STATUSES + (
        (ApplicationStatus.NEEDS_FOLLOW_UP.value,) if include_follow_ups else ())
    docs = list_applications_for_market(market_id)
    arrived = _in_arrival_order(docs)
    every = [doc["id"] for doc in arrived]
    start = every.index(after) + 1 if after in every else 0
    queue = [doc for doc in arrived[start:] + arrived[:start] if doc.get("status") in statuses]
    order = queue
    if chosen:
        share = [doc for doc in queue if _in_share_of(doc, person)]
        order = share if mine_only else share + [
            doc for doc in queue if not _in_share_of(doc, person)]
    wanted = [doc for doc in queue if doc["id"] == want]
    if wanted:
        order = wanted + [doc for doc in order if doc["id"] != want]
    mine = person.model_dump()
    for doc in order:
        holder = holder_of(doc, now)
        if holder is not None and holder != mine:
            continue
        taken = applications_collection.update_one(
            {"id": doc["id"], "held_until": {"$in": [doc.get("held_until")]},
             STATUS_FIELD: doc.get(STATUS_FIELD)},
            {"$set": {"held_by": mine,
                      "held_until": (now + CLAIM_LEASE).isoformat()}},
        )
        if taken.matched_count == 0:
            continue
        for other in docs:
            if other["id"] != doc["id"] and other.get("held_by") == mine:
                release_claim(other["id"], person)
        return find_application_by_id(doc["id"])
    return None


def _in_share_of(doc: Dict[str, Any], person: MarketPerson) -> bool:
    address = normalized_email(person.email)
    if normalized_email((doc.get("reviewer") or {}).get("email") or "") == address:
        return True
    return (doc.get("status") == ApplicationStatus.NEEDS_FOLLOW_UP.value
            and normalized_email((doc.get("follow_up_owner") or {}).get("email") or "") == address)


def renew_claim(app_id: str, person: MarketPerson, now: Optional[datetime] = None) -> bool:
    result = applications_collection.update_one(
        {"id": app_id, "held_by": person.model_dump()},
        {"$set": {"held_until": (_now(now) + CLAIM_LEASE).isoformat()}},
    )
    return result.matched_count > 0


def release_claim(app_id: str, person: MarketPerson) -> bool:
    result = applications_collection.update_one(
        {"id": app_id, "held_by": person.model_dump()}, {"$unset": CLAIM_UNSET},
    )
    return result.matched_count > 0


def judgeable_applications(
    market_id: str, application_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    if application_id is not None:
        doc = find_application_by_id(application_id)
        docs = [doc] if doc and doc.get("market_id") == market_id else []
    else:
        docs = list_applications_for_market(market_id)
    return [doc for doc in docs if ReviewState.is_judgeable(doc)]


def delete_applications_for_market(market_id: str) -> int:
    return applications_collection.delete_many(market_filter(market_id)).deleted_count


def delete_application(app_id: str) -> bool:
    ensure_application_indexes()
    return applications_collection.delete_one({"id": app_id}).deleted_count > 0


def list_applications_with_status(
    market_id: str, status: str, application_type: Optional[str] = None,
) -> List[Dict[str, Any]]:
    query: Dict[str, Any] = {**market_filter(market_id), STATUS_FIELD: status}
    if application_type is not None:
        query[APPLICATION_TYPE_FIELD] = application_type
    return _newest_first(query)


def count_applications_with_status(market_id: str, status: str) -> int:
    ensure_application_indexes()
    return applications_collection.count_documents({
        **market_filter(market_id),
        STATUS_FIELD: status,
    })


def count_applications_with_any_status(
    market_id: str, statuses: Sequence[Optional[str]],
) -> int:
    ensure_application_indexes()
    return applications_collection.count_documents({
        **market_filter(market_id),
        STATUS_FIELD: {"$in": list(statuses)},
    })

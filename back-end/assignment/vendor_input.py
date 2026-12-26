from dataclasses import dataclass, field
from typing import Any, Dict, FrozenSet, Iterable, List, Mapping, Optional, Tuple

import api.applications as ApplicationsApi
import application_status as ReviewState
import essential_fields as EF
from datatypes import (
    Application,
    ApplicationStatus,
    ApplicationType,
    EssentialFormOptions,
)


@dataclass(frozen=True)
class SolverVendor:
    application_id: str
    email: str
    available_dates: FrozenSet[str]
    max_dates: Optional[int]
    accepted_tiers_by_date: Mapping[str, FrozenSet[str]]
    table_choice: Optional[str]
    table_share_email: Optional[str]
    section_ranking: Tuple[str, ...]
    table_type_ranking: Tuple[str, ...]
    table_share_also: Tuple[str, ...] = ()
    custom_answers: Dict[str, Any] = field(default_factory=dict)
    submitted_at: Optional[str] = None
    application_type: Optional[str] = None

    def accepts_tier_on(self, date: str, tier_name: Optional[str]) -> bool:
        if tier_name is None or not self.accepted_tiers_by_date:
            return True
        return tier_name in self.accepted_tiers_by_date.get(date, frozenset())


@dataclass(frozen=True)
class IncompleteApplication:
    application_id: str
    applicant_email: str
    missing: Tuple[str, ...]

    @property
    def reasons(self) -> Tuple[str, ...]:
        return self.missing


def solver_vendors_from_applications(
    applications: Iterable[Application], options: EssentialFormOptions, lenient: bool = False,
) -> Tuple[List[SolverVendor], List[IncompleteApplication]]:
    vendors: List[SolverVendor] = []
    incomplete: List[IncompleteApplication] = []

    for application in applications:
        vendor, problem = _solver_vendor(application, options, lenient)
        if vendor is None:
            incomplete.append(problem)
        else:
            vendors.append(vendor)

    return vendors, incomplete


def approved_solver_vendors(
    market_id: str, options: EssentialFormOptions, lenient: bool = False,
) -> Tuple[List[SolverVendor], List[IncompleteApplication]]:
    documents = ApplicationsApi.list_applications_with_status(
        market_id,
        ApplicationStatus.REVIEWER_APPROVED.value,
        application_type=ApplicationType.MAIN.value,
    )
    return solver_vendors_from_applications(
        [Application(**document) for document in documents
         if not ReviewState.is_added(document)],
        options,
        lenient,
    )


def held_solver_vendors(
    market_id: str, options: EssentialFormOptions, addresses: Iterable[str],
) -> List[SolverVendor]:
    documents = ApplicationsApi.main_applications_from(market_id, addresses)
    return [
        vendor
        for vendor, _problem in (
            _solver_vendor(Application(**document), options, lenient=True)
            for document in documents
        )
        if vendor is not None
    ]


def outside_solver_vendors(
    market_id: str, options: EssentialFormOptions, in_the_run: Iterable[str],
) -> List[Tuple[SolverVendor, Application]]:
    run = set(in_the_run)
    outside: List[Tuple[SolverVendor, Application]] = []
    for document in ApplicationsApi.list_applications_for_market(market_id):
        application = Application(**document)
        if application.application_type not in (None, ApplicationType.MAIN):
            continue
        vendor, _problem = _solver_vendor(application, options, lenient=True)
        if vendor is not None and vendor.email not in run:
            outside.append((vendor, application))
    return outside


def _tiers_by_date(
    raw: Any,
    options: EssentialFormOptions,
    asked: FrozenSet[str],
    missing: List[str],
) -> Mapping[str, FrozenSet[str]]:
    if EF.TIER_PREFERENCE_KEY not in asked:
        return {}
    if not isinstance(raw, dict) or not raw:
        missing.append(EF.TIER_PREFERENCE_LABEL)
        return {}

    answered = {str(date): EF.normalized_names(names) for date, names in raw.items()}
    if not any(answered.values()):
        missing.append(EF.TIER_PREFERENCE_LABEL)
        return {}

    offered = set(options.tiers or [])
    return {
        date: frozenset(name for name in names if not offered or name in offered)
        for date, names in answered.items()
    }


def _solver_vendor(
    application: Application, options: EssentialFormOptions, lenient: bool = False,
) -> Tuple[Optional[SolverVendor], Optional[IncompleteApplication]]:
    answers: Dict[str, Any] = ApplicationsApi.effective_answers(application)
    asked = EF.asked_essential_keys(options)
    missing: List[str] = []

    email = _text(application.applicant_email)
    if not email:
        missing.append(EF.EMAIL_LABEL)

    def answer(key: str, label: str) -> List[str]:
        names = EF.normalized_names(answers.get(key))
        if key not in asked:
            return names
        if not names:
            missing.append(label)
            return names
        offered = EF.offering_for_key(key, options)
        return [name for name in names if name in offered] if offered else names

    available_dates = answer(EF.AVAILABLE_DATES_KEY, EF.AVAILABLE_DATES_LABEL)
    accepted_tiers_by_date = _tiers_by_date(
        answers.get(EF.TIER_PREFERENCE_KEY), options, asked, missing,
    )
    section_ranking = answer(EF.SECTION_RANKING_KEY, EF.SECTION_RANKING_LABEL)
    table_type_ranking = answer(EF.TABLE_TYPE_RANKING_KEY, EF.TABLE_TYPE_RANKING_LABEL)

    max_dates = _whole_number(answers.get(EF.MAX_DATES_KEY))

    table_choice = _text(answers.get(EF.TABLE_CHOICE_KEY)).lower()
    if EF.TABLE_CHOICE_KEY in asked and table_choice not in EF.TABLE_CHOICES:
        missing.append(EF.TABLE_CHOICE_LABEL)

    if missing and not lenient:
        return None, IncompleteApplication(
            application_id=application.id,
            applicant_email=email,
            missing=tuple(missing),
        )

    return (
        SolverVendor(
            application_id=application.id,
            email=email,
            available_dates=frozenset(available_dates),
            max_dates=max_dates,
            accepted_tiers_by_date=accepted_tiers_by_date,
            table_choice=table_choice or None,
            table_share_email=_text(answers.get(EF.TABLE_SHARE_EMAIL_KEY)) or None,
            table_share_also=tuple(
                _text(address) for address in answers.get(EF.TABLE_SHARE_ALSO_KEY) or []
                if _text(address)
            ),
            section_ranking=tuple(section_ranking),
            table_type_ranking=tuple(table_type_ranking),
            custom_answers={
                key: value for key, value in answers.items()
                if not key.startswith(EF.ESSENTIAL_KEY_PREFIX)
            },
            submitted_at=application.submitted_at,
            application_type=(
                application.application_type.value
                if application.application_type is not None else None
            ),
        ),
        None,
    )


def _text(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _whole_number(value: Any) -> Optional[int]:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        try:
            return int(value.strip())
        except ValueError:
            return None
    return None

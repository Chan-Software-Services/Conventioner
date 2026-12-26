from dataclasses import dataclass
from datetime import date
from typing import Any, Dict, List, Optional, Tuple

import api.applications as ApplicationsApi
import application_status as ReviewState
import essential_fields as EssentialFields
from client_errors import BadRequestError
from datatypes import AnswerCondition, Market, RejectionRule

TICKED = "ticked"
NOT_TICKED = "not ticked"
_CHECKBOX_ANSWERS = [{"value": TICKED, "label": "Ticked"}, {"value": NOT_TICKED, "label": "Not ticked"}]

CHOICE_TYPES = ("select", "multi_select", "checkbox")


def _day(iso: str) -> str:
    try:
        day = date.fromisoformat(iso)
    except ValueError:
        return iso
    return f"{day:%A}, {day:%B} {day.day}, {day.year}"


class Rulebook:
    def __init__(self, market: Market):
        form = market.application_form
        fields = sorted(form.fields if form else [], key=lambda f: f.order)
        self.labels = {f.key: f.label for f in fields}
        self.types = {f.key: f.type for f in fields}
        self.questions: List[Dict[str, Any]] = []
        for field in fields:
            if field.type not in CHOICE_TYPES:
                continue
            answers = (_CHECKBOX_ANSWERS if field.type == "checkbox"
                       else [{"value": option, "label": option} for option in field.options])
            self.questions.append({"key": field.key, "label": field.label, "answers": answers})
        options = EssentialFields.effective_essential_options_for_market(market)
        asked = EssentialFields.asked_essential_keys(options)
        if EssentialFields.TABLE_CHOICE_KEY in asked:
            self.types[EssentialFields.TABLE_CHOICE_KEY] = "select"
            self.questions.append({
                "key": EssentialFields.TABLE_CHOICE_KEY,
                "label": EssentialFields.TABLE_CHOICE_LABEL,
                "answers": [{"value": choice, "label": EssentialFields.TABLE_CHOICE_LABELS[choice]}
                            for choice in EssentialFields.TABLE_CHOICES],
            })
        if EssentialFields.AVAILABLE_DATES_KEY in asked:
            self.types[EssentialFields.AVAILABLE_DATES_KEY] = "multi_select"
            self.questions.append({
                "key": EssentialFields.AVAILABLE_DATES_KEY,
                "label": EssentialFields.AVAILABLE_DATES_LABEL,
                "answers": [{"value": day, "label": _day(day)} for day in options.dates],
            })
        self.by_key = {q["key"]: q for q in self.questions}
        self.rules: List[RejectionRule] = []
        for rule in market.rejection_rules or []:
            question = self.by_key.get(rule.key)
            if question is not None:
                offered = {a["value"] for a in question["answers"]}
                self.rules.append(RejectionRule(
                    key=rule.key, answers=[a for a in rule.answers if a in offered]))
        self.results_published = bool(market.results_published)
        self.no_automatic_rejections = market.no_automatic_rejections

    def decided(self) -> bool:
        return self.no_automatic_rejections or any(rule.answers for rule in self.rules)

    def served_rules(self) -> List[Dict[str, Any]]:
        return [rule.model_dump() for rule in self.rules]

    def prepared(self, raw: Any) -> List[Dict[str, Any]]:
        if not isinstance(raw, list):
            raise BadRequestError("rules must be a list.")
        rules: List[Dict[str, Any]] = []
        for rule in raw:
            key = str((rule or {}).get("key") or "").strip()
            question = self.by_key.get(key)
            if question is None:
                if key in self.labels:
                    raise BadRequestError(
                        f"'{self.labels[key]}' is answered in the applicant's own words, so no "
                        "answer to it can reject an application automatically.")
                raise BadRequestError(
                    f"This market's form has no question {key!r} with answers to choose.")
            if any(existing["key"] == key for existing in rules):
                raise BadRequestError(f"'{question['label']}' has one rule, which names every answer "
                                 "that rejects.")
            values = [a["value"] for a in question["answers"]]
            answers: List[str] = []
            for answer in (rule.get("answers") or []):
                answer = str(answer)
                if answer not in values:
                    raise BadRequestError(
                        f"'{question['label']}' does not offer the answer {answer!r}.")
                if answer not in answers:
                    answers.append(answer)
            rules.append({"key": key, "answers": answers})
        return rules

    def rejecting(self, form_data: Dict[str, Any]) -> Optional[Tuple[str, str]]:
        for rule in self.rules:
            met = self.met(rule, form_data)
            if not met:
                continue
            field_type = self.types[rule.key]
            question = self.by_key[rule.key]
            if field_type == "checkbox":
                verb = "Did not tick" if met[0] == NOT_TICKED else "Ticked"
                return rule.key, f"{verb} “{question['label']}”"
            labels = {a["value"]: a["label"] for a in question["answers"]}
            return rule.key, f"Answered “{labels.get(met[0], met[0])}” to “{question['label']}”"
        return None

    def met(self, condition: AnswerCondition, form_data: Dict[str, Any]) -> List[str]:
        if not condition.answers or condition.key not in self.by_key \
                or condition.key not in form_data:
            return []
        values = _answer_values(self.types[condition.key], form_data[condition.key])
        return [value for value in values if value in condition.answers]

    def broken(self, condition: AnswerCondition) -> bool:
        question = self.by_key.get(condition.key)
        if question is None:
            return True
        offered = {answer["value"] for answer in question["answers"]}
        return any(answer not in offered for answer in condition.answers)


def _answer_values(field_type: str, raw: Any) -> List[str]:
    if field_type == "checkbox":
        return [TICKED if raw is True else NOT_TICKED]
    if isinstance(raw, list):
        return [str(value) for value in raw]
    return [str(raw)] if raw not in (None, "") else []


@dataclass(frozen=True)
class Judged:
    rejected: int = 0
    returned: int = 0

    def counts(self) -> Dict[str, int]:
        return {"rejected": self.rejected, "returned": self.returned}


def judge(
    book: Rulebook, market_id: str, application_id: Optional[str] = None, overturns: bool = True,
    *, arrival: ReviewState.Arrival,
) -> Judged:
    rejected = returned = 0
    for doc in ApplicationsApi.judgeable_applications(market_id, application_id):
        met = book.rejecting(ApplicationsApi.effective_answers(doc))
        if met is None:
            if overturns and not book.results_published and ReviewState.rule_returns(doc, arrival):
                returned += 1
            continue
        rule_key, reason = met
        if ReviewState.rule_rejects(doc, rule_key, reason):
            rejected += 1
    return Judged(rejected=rejected, returned=returned)

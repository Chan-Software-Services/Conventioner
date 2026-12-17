from typing import Any, Dict, Tuple

import api.market_actions as Actions
import api.markets as MarketsApi
import application_status as ReviewState
import history as History
import market_deletion as MarketDeletion
import essential_fields as EssentialFields
import pricing as Pricing
from application_write import validated_answer
from assignment.utils import convert_keys_to_camel_case
from client_errors import BadRequestError, ConflictError
from datatypes import Market, MarketPerson
from utils.email_address import normalized_email


class AddVendorRefused(ConflictError):
    pass


class AddVendorInvalid(BadRequestError):
    pass


def add_vendor(
    market_id: str, data: Dict[str, Any], adder: MarketPerson,
) -> Tuple[Dict[str, Any], int]:
    change = MarketsApi._market_change(market_id, adder.email, Actions.ADD_VENDOR)
    market = change.market
    refused = MarketsApi.adding_refusal(market.phase)
    if refused:
        raise AddVendorRefused(refused)

    name = str(data.get("name") or "").strip()
    address = normalized_email(data.get("email"))
    if not name:
        raise AddVendorInvalid("Give the vendor's name.")
    if "@" not in address or " " in address:
        raise AddVendorInvalid("Give the vendor's email address.")
    answers = _price_answers(market, data.get("answers"))
    application = ReviewState.add(
        market_id, address, {EssentialFields.FULL_NAME_KEY: name, **answers}, adder)
    if application is None:
        raise AddVendorRefused(
            f"{address} already has an application in this market. Assign them on the Assignments page."
        )
    change.asked.record(
        vendors=[address],
        subject={"application_id": application.id},
        detail=lambda: History.changes(
            {}, {"name": name, "status": application.status.value, "answers": answers}),
    )
    MarketDeletion.kept_only_while_live(MarketsApi.markets_collection, market_id)
    return {"application": convert_keys_to_camel_case(application.model_dump())}, 201


def _price_answers(market: Market, raw: Any) -> Dict[str, Any]:
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise AddVendorInvalid("answers must be an object.")
    asked = Pricing.Groups(market).fields()
    if any(str(key) not in {field.key for field in asked} for key in raw):
        raise AddVendorInvalid("That question is not asked when adding a vendor.")
    answers: Dict[str, Any] = {}
    for field in asked:
        error, value = validated_answer(
            {**field.model_dump(), "required": field.type != "checkbox"}, raw.get(field.key))
        if error:
            raise AddVendorInvalid(error)
        answers[field.key] = value
    return answers

from typing import Any, Dict, Iterable, List, NamedTuple, Optional

import api.applications as ApplicationsApi
import essential_fields as EssentialFields
from datatypes import (
    FORM_FIELD_KEY_PATTERN, PRICING_CURRENCIES, FormField, Market, MarketTableRow, PriceGroup,
    PricingObject, SetupObject, TierPrice,
)
from rejection_rules import Rulebook

CURRENCIES = PRICING_CURRENCIES

EVERYONE_ELSE = "Everyone else"

CURRENCY_SIGNS = {"CAD": "$", "USD": "US$", "EUR": "€", "GBP": "£", "AUD": "A$", "NZD": "NZ$"}

DEFAULT_CURRENCY = "CAD"


def money_text(cents: int, currency: Optional[str]) -> str:
    sign = CURRENCY_SIGNS[currency or DEFAULT_CURRENCY]
    whole, part = divmod(abs(cents), 100)
    return f"{'-' if cents < 0 else ''}{sign}{whole:,}.{part:02d}"


def half_price(cents: int, percent: int) -> int:
    return (cents * percent + 50) // 100


def is_half(table_choice: str) -> bool:
    return "half" in (table_choice or "").lower()


def _at(prices: List[TierPrice], tier: str) -> Optional[int]:
    return next((price.cents for price in prices if price.tier == tier), None)


def tier_price(pricing: Optional[PricingObject], tier: str) -> Optional[int]:
    if pricing is None:
        return None
    return _at(pricing.everyone_else, tier)


def _share(pricing: PricingObject, full: int, table_choice: str) -> int:
    return half_price(full, pricing.half_table_percent) if is_half(table_choice) else full


def assignment_price(pricing: Optional[PricingObject], tier: str, table_choice: str) -> Optional[int]:
    full = tier_price(pricing, tier)
    return None if full is None else _share(pricing, full, table_choice)


class Price(NamedTuple):
    cents: int
    group: Optional[str]


class Groups:
    def __init__(self, market: Market):
        self.pricing = market.setup_object.pricing if market.setup_object else None
        self.list: List[PriceGroup] = self.pricing.groups if self.pricing else []
        self.book = Rulebook(market)
        self.form_fields = sorted(
            market.application_form.fields if market.application_form else [],
            key=lambda field: field.order)

    def keys(self) -> List[str]:
        return list(dict.fromkeys(c.key for group in self.list for c in group.conditions
                                  if not self.book.broken(c)))

    def fields(self) -> List[FormField]:
        read = set(self.keys())
        return [field for field in self.form_fields if field.key in read
                and not field.key.startswith(EssentialFields.ESSENTIAL_KEY_PREFIX)]

    def broken(self) -> List[str]:
        return [group.name for group in self.list
                if any(self.book.broken(condition) for condition in group.conditions)]

    def _holds(self, group: PriceGroup, answers: Dict[str, Any]) -> bool:
        return bool(group.conditions) and all(
            not self.book.broken(condition) and self.book.met(condition, answers)
            for condition in group.conditions)

    def price(self, answers: Dict[str, Any], tier: str, table_choice: str) -> Optional[Price]:
        if self.pricing is None:
            return None
        priced = [(cents, group.name) for group in self.list
                  if (cents := _at(group.prices, tier)) is not None and self._holds(group, answers)]
        if priced:
            cents, name = min(priced, key=lambda candidate: candidate[0])
            return Price(_share(self.pricing, cents, table_choice), name)
        full = tier_price(self.pricing, tier)
        if full is None:
            return None
        return Price(_share(self.pricing, full, table_choice),
                     EVERYONE_ELSE if self.list else None)


def vendor_answers(groups: Groups, market_id: str) -> Dict[str, Dict[str, Any]]:
    keys = groups.keys()
    return ApplicationsApi.vendor_answers_for_market(market_id, keys) if keys else {}


def row_prices(
    groups: Groups, row: MarketTableRow, answers: Dict[str, Dict[str, Any]],
) -> List[Dict[str, Any]]:
    occupants: Iterable[str] = dict.fromkeys(email for email in row.assignment if email)
    prices = []
    for email in occupants:
        price = groups.price(answers.get(email.strip().lower(), {}), row.tier, row.table_choice)
        if price is not None:
            prices.append({"email": email, "cents": price.cents, "group": price.group})
    return prices


def _prices_refusal(prices: List[TierPrice], tiers: set, row: str) -> Optional[str]:
    seen = set()
    for price in prices:
        if price.tier not in tiers:
            return f"{row} names a tier the plan does not have: {price.tier!r}."
        if price.tier in seen:
            return f"{row} gives the tier {price.tier!r} two prices."
        seen.add(price.tier)
    return None


def pricing_refusal(plan: SetupObject) -> Optional[str]:
    if plan.pricing is None:
        return None
    tiers = {tier.name for tier in plan.tiers}
    refused = _prices_refusal(plan.pricing.everyone_else, tiers, "The pricing")
    if refused:
        return refused
    names = {EVERYONE_ELSE.casefold()}
    for group in plan.pricing.groups:
        name = group.name.strip()
        if not name:
            return "Every price group needs a name."
        if name.casefold() in names:
            if name.casefold() == EVERYONE_ELSE.casefold():
                return f"A price group cannot be called {EVERYONE_ELSE!r}: that is the last row."
            return f"The pricing has two groups called {name!r}."
        names.add(name.casefold())
        keys = set()
        for condition in group.conditions:
            if not FORM_FIELD_KEY_PATTERN.match(condition.key):
                return f"A condition of the price group {name!r} names no question of a form."
            if condition.key in keys:
                return (f"The price group {name!r} has two conditions on one question; one names "
                        "every answer that meets it.")
            keys.add(condition.key)
        refused = _prices_refusal(group.prices, tiers, f"The price group {name!r}")
        if refused:
            return refused
    return None


def pricing_fields(plan: Optional[SetupObject]) -> Dict[str, Any]:
    pricing = plan.pricing if plan and plan.pricing else PricingObject()
    return pricing.model_dump()


def pricing_subject(plan: Optional[SetupObject]) -> Dict[str, Any]:
    return {"currency": pricing_fields(plan)["currency"]}

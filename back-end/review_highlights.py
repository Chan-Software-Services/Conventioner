from typing import List

import essential_fields as EssentialFields
from datatypes import Market


def live_highlights(market: Market) -> List[str]:
    form = market.application_form
    asked = {field.key for field in (form.fields if form else [])}
    asked |= EssentialFields.asked_essential_keys(
        EssentialFields.effective_essential_options_for_market(market))
    return [key for key in market.review_highlights or [] if key in asked]


def highlights_decided(market: Market) -> bool:
    return market.nothing_leads_the_card or bool(live_highlights(market))

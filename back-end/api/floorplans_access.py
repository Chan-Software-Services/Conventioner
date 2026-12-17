from typing import Any, Dict, Optional, Tuple

import api.markets as MarketsApi
import api.market_actions as Actions
from services.gridfs_service import get_image_market_id
from utils.identity import authenticated_email

Refusal = Tuple[Dict[str, Any], int]

Asking = Tuple[Optional[Actions.Asked], Optional[Refusal]]


def market_asking(
    market_id: Optional[str], action: Actions.Action, *, edits: bool
) -> Asking:
    if not market_id:
        return None, ({"error": "market_id is required"}, 400)

    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return None, ({"error": "Market not found"}, 404)
    if context.market is None:
        return None, ({"error": "Invalid market data"}, 400)

    asked = Actions.ask(action, authenticated_email(), context.market, context.organization)
    if asked.refused:
        return None, ({"error": asked.refused}, 403)

    if edits:
        archived = MarketsApi.archived_refusal(context.market)
        if archived:
            return None, ({"error": archived}, 403)
    return asked, None


def image_asking(
    gridfs_id: Optional[str], action: Actions.Action, *, edits: bool
) -> Asking:
    market_id = get_image_market_id(gridfs_id) if gridfs_id else None
    if market_id is None:
        return None, ({"error": "Image not found"}, 404)
    return market_asking(market_id, action, edits=edits)


def market_refusal(
    market_id: Optional[str], action: Actions.Action, *, edits: bool
) -> Optional[Refusal]:
    return market_asking(market_id, action, edits=edits)[1]


def image_refusal(
    gridfs_id: Optional[str], action: Actions.Action, *, edits: bool
) -> Optional[Refusal]:
    return image_asking(gridfs_id, action, edits=edits)[1]

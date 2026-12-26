from market_documents import market_from_document
from tests.conftest import stored_market


def test_a_market_carrying_the_removed_discord_keys_still_decodes():
    doc = stored_market(
        discordGuildId="123456789012345678",
        discordWebhookUrl="https://discord.com/api/webhooks/abc/xyz",
    )

    market = market_from_document(doc)

    assert market.name
    assert not hasattr(market, "discord_guild_id")
    assert not hasattr(market, "discord_webhook_url")
    assert [key for key in market.model_dump(by_alias=True) if "iscord" in key] == ["discord"]
    assert market.discord is None


def test_a_market_carrying_an_entirely_unknown_key_still_decodes():
    market = market_from_document(stored_market(somethingNobodyHasWrittenYet={"a": 1}))

    assert market.name

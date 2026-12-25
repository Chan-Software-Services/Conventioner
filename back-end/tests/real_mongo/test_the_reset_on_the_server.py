from pymongo.collection import Collection

import app as app_module
import reset_database as Reset
from real_mongo import harness

THE_CONNECTED_APPS_COLLECTIONS = {
    "connected_apps", "connected_app_tokens", "connected_app_requests", "client_documents"}


def _collections_the_back_end_holds() -> set:
    modules = harness.back_end_modules()
    assert app_module in modules
    return {value.name for module in modules
            for value in list(vars(module).values()) if isinstance(value, Collection)}


def _holding_a_document(real_db, names) -> set:
    return {name for name in names if real_db[name].count_documents({})}


def test_the_reset_empties_every_collection_a_back_end_module_holds(real_db, monkeypatch):
    held = _collections_the_back_end_holds()
    assert THE_CONNECTED_APPS_COLLECTIONS <= held
    for name in held:
        real_db[name].insert_one({"fixture": True})
    assert _holding_a_document(real_db, held) == held
    monkeypatch.setattr(Reset, "get_database", lambda: real_db)
    monkeypatch.setattr(Reset, "require_named_database", lambda: None)
    monkeypatch.delenv("MONGODB_URI", raising=False)

    Reset.reset_database()

    assert _holding_a_document(real_db, held) == set()

from api.applicant_auth import APPLICANT_LOGIN_CHALLENGES_COLLECTION
from lookup_indexes import LOOKUP_INDEXES
from organizer_sessions import SESSIONS_COLLECTION
from remembered_sign_ins import REMEMBERED_SIGN_INS_COLLECTION
from reset_database import APP_COLLECTIONS, GRIDFS_BUCKETS, PRESERVED


def test_every_collection_the_app_looks_documents_up_in_is_cleared():
    cleared = set(APP_COLLECTIONS) | {f"{bucket}.files" for bucket in GRIDFS_BUCKETS}
    assert set(LOOKUP_INDEXES) <= cleared


def test_applicant_sign_in_codes_are_cleared():
    assert APPLICANT_LOGIN_CHALLENGES_COLLECTION in APP_COLLECTIONS


def test_organizer_sign_ins_are_cleared():
    assert SESSIONS_COLLECTION in APP_COLLECTIONS


def test_vendor_remembered_sign_ins_are_cleared():
    assert REMEMBERED_SIGN_INS_COLLECTION in APP_COLLECTIONS


def test_the_invitations_are_cleared():
    from invitations import INVITATIONS_COLLECTION

    assert INVITATIONS_COLLECTION in APP_COLLECTIONS


def test_the_quota_reservations_are_cleared():
    from usage_limits import QUOTA_RESERVATIONS_COLLECTION

    assert QUOTA_RESERVATIONS_COLLECTION in APP_COLLECTIONS


def test_the_migration_markers_the_back_end_needs_to_boot_are_kept():
    assert "schema_migrations" in PRESERVED
    assert "schema_migrations" not in APP_COLLECTIONS


class _Collection:
    def __init__(self, log, name):
        self.log, self.name = log, name

    def delete_many(self, _filter):
        self.log.append(self.name)
        from types import SimpleNamespace
        return SimpleNamespace(deleted_count=0)

    def count_documents(self, _filter):
        return 0


class _Database:
    def __init__(self):
        self.deleted = []

    def list_collection_names(self):
        return []

    def __getitem__(self, name):
        return _Collection(self.deleted, name)


def test_a_hosted_database_is_never_reset(monkeypatch):
    import reset_database as Reset

    database = _Database()
    monkeypatch.setattr(Reset, "get_database", lambda: database)
    monkeypatch.setenv("MONGODB_URI", "mongodb+srv://someone:secret@cluster.example.net")

    import pytest

    with pytest.raises(SystemExit) as refused:
        Reset.reset_database()
    assert "MONGODB_URI" in str(refused.value)
    assert database.deleted == []


def test_the_local_stack_database_is_reset(monkeypatch):
    import reset_database as Reset

    database = _Database()
    monkeypatch.setattr(Reset, "get_database", lambda: database)
    monkeypatch.delenv("MONGODB_URI", raising=False)
    monkeypatch.setenv("MONGODB_HOST", "mongodb")

    Reset.reset_database()

    assert "markets" in database.deleted and "users" in database.deleted


def test_a_database_the_environment_does_not_name_is_never_reset(monkeypatch):
    import reset_database as Reset

    database = _Database()
    monkeypatch.setattr(Reset, "get_database", lambda: database)
    monkeypatch.delenv("MONGODB_URI", raising=False)
    monkeypatch.delenv("MONGODB_HOST", raising=False)

    import pytest

    with pytest.raises(SystemExit) as refused:
        Reset.reset_database()
    assert "MONGODB_HOST" in str(refused.value)
    assert database.deleted == []


def test_the_primary_stack_s_database_is_never_reset_by_a_stale_host(monkeypatch):
    import reset_database as Reset

    database = _Database()
    monkeypatch.setattr(Reset, "get_database", lambda: database)
    for name in ("MONGODB_URI", "MONGODB_PORT", "ALLOW_PRIMARY_STACK"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("MONGODB_HOST", "127.0.0.1")

    import pytest

    with pytest.raises(SystemExit) as refused:
        Reset.reset_database()
    assert "primary checkout's stack" in str(refused.value)
    assert database.deleted == []

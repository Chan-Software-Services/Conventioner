import pytest

import organization_look as OrganizationLook

ORG = "org-look"
FIRST = OrganizationLook.Drawing(b"the first logo", 4, 4)
SECOND = OrganizationLook.Drawing(b"the second logo", 8, 8)


@pytest.fixture
def organizations(real_db):
    return real_db["organizations"]


def _read(organizations):
    return organizations.find_one({"id": ORG}, {"_id": 0})


def _kept_logos(real_db):
    return [found["png"] for found in real_db["organization_logos"].find({"organization_id": ORG})]


@pytest.mark.parametrize("never_set", [{}, {"look": None}])
def test_a_first_look_is_written_where_none_was_stored(organizations, never_set):
    organizations.insert_one({"id": ORG, "name": "Look Markets", **never_set})

    written = OrganizationLook.write_look(
        organizations, _read(organizations), {"colour": "#1d3557"})

    assert written.after == {"colour": "#1d3557", "logo": None}
    assert _read(organizations)["look"] == {"colour": "#1d3557"}


def test_a_write_holds_the_look_it_read_and_the_loser_keeps_no_logo(organizations, real_db):
    organizations.insert_one({"id": ORG, "name": "Look Markets"})
    OrganizationLook.write_look(
        organizations, _read(organizations), {"colour": "#1d3557", "logo": FIRST})
    read_by_both = _read(organizations)

    won = OrganizationLook.write_look(organizations, read_by_both, {"colour": "#c8102e"})
    lost = OrganizationLook.write_look(organizations, read_by_both, {"logo": SECOND})

    assert won is not None and lost is None
    assert _read(organizations)["look"]["colour"] == "#c8102e"
    assert _read(organizations)["look"]["logo"]["version"] == FIRST.version
    assert _kept_logos(real_db) == [FIRST.png]


def test_a_replaced_logo_is_deleted_once_the_new_one_is_named(organizations, real_db):
    organizations.insert_one({"id": ORG, "name": "Look Markets"})
    OrganizationLook.write_look(organizations, _read(organizations), {"logo": FIRST})

    written = OrganizationLook.write_look(organizations, _read(organizations), {"logo": SECOND})

    assert written.after["logo"] == SECOND.version
    assert _read(organizations)["look"]["logo"]["version"] == SECOND.version
    assert _kept_logos(real_db) == [SECOND.png]

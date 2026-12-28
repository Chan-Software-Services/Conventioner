import copy
import json
import re

import pytest

from integrity_invariants import INVARIANTS_FILE, form_faults, stored_invariants

THE_PAGE = INVARIANTS_FILE.parents[2] / "docs/implementation/data/integrity-invariants.md"

SOUND = {
    "name": "application-market-exists",
    "description": "Every application names a market that exists.",
    "collection": "applications",
    "pipeline": [{"$match": {"market_id": None}}],
}


def _file(*pipeline, **changed):
    invariant = {**copy.deepcopy(SOUND), **changed}
    if pipeline:
        invariant["pipeline"] = list(pipeline)
    return {"version": 1, "invariants": [invariant]}


def test_the_integrity_check_finds_a_file_in_form():
    assert INVARIANTS_FILE.is_file()
    assert form_faults(INVARIANTS_FILE.read_text(encoding="utf-8")) == []


def test_a_file_in_form_has_no_fault():
    assert form_faults(json.dumps(_file())) == []


@pytest.mark.parametrize("wrong, said", [
    ({"version": 2, "invariants": [SOUND]}, "the version is 1"),
    ({"version": 1, "invariants": []}, "a list of 1 to 50"),
    ({"version": 1, "invariants": [
        {**SOUND, "name": f"rule-{place}"} for place in range(51)]}, "a list of 1 to 50"),
    ({"version": 1, "invariants": [SOUND], "owner": "someone"}, "keys invariants, version alone"),
    (_file(severity="high"), "keys collection, description, name, pipeline alone"),
    (_file(name="Application market"), "the name is out of form"),
    (_file(name="a" * 65), "the name is out of form"),
    (_file(description="one line\nand another"), "the description is out of form"),
    (_file(description="a" * 201), "the description is out of form"),
    (_file(description="   "), "the description is out of form"),
    (_file(description="one\tline"), "the description is out of form"),
    (_file(collection="system.users"), "the collection is out of form"),
    (_file(collection=".users"), "the collection is out of form"),
    (_file(collection="-users"), "the collection is out of form"),
    (_file(collection="a" * 121), "the collection is out of form"),
    ({"version": 1, "invariants": [SOUND, SOUND]}, "application-market-exists is given twice"),
    (_file(pipeline=[]), "a list of 1 to 48 stages"),
    (_file(*[{"$limit": 1}] * 49), "a list of 1 to 48 stages"),
    (_file({"$match": {}, "$limit": 1}), "an object of one key"),
    (_file({"$geoNear": {}}), "the stage $geoNear is not allowed"),
    (_file({"$out": "copies"}), "the stage $out is not allowed"),
    (_file({"$facet": {"one": [{"$merge": "copies"}]}}), "the stage $merge is not allowed"),
    (_file({"$lookup": {"from": "markets", "as": "m", "pipeline": [{"$indexStats": {}}]}}),
     "the stage $indexStats is not allowed"),
    (_file({"$unionWith": {"coll": "markets", "pipeline": [{"$out": "copies"}]}}),
     "the stage $out is not allowed"),
    (_file({"$match": {"$where": "true"}}), "$where is refused"),
    (_file({"$match": {"a": {"$code": "true"}}}), "$code is refused"),
    (_file({"$project": {"a": {"$function": {}}}}), "$function is refused"),
    (_file({"$group": {"_id": None, "a": {"$accumulator": {}}}}), "$accumulator is refused"),
    (_file({"$match": {"$_internalExprEq": 1}}), "$_internalExprEq is refused"),
    (_file({"$lookup": {"from": "system.users", "as": "u"}}), "$lookup reads no plain collection"),
    (_file({"$lookup": {"from": {"db": "other", "coll": "users"}, "as": "u"}}),
     "$lookup reads no plain collection"),
    (_file({"$unionWith": "system.users"}), "$unionWith reads no plain collection"),
    (_file({"$unionWith": {"db": "other"}}), "$unionWith reads no plain collection"),
    (_file({"$match": {"at": {"$date": "yesterday"}}}), "a value is not Extended JSON"),
])
def test_a_form_the_check_refuses_is_named(wrong, said):
    faults = form_faults(json.dumps(wrong))
    assert any(said in fault for fault in faults), faults


@pytest.mark.parametrize("text, said", [
    ("{", "the file is not read"),
    ('{"version": 1, "version": 1, "invariants": []}', "the key version is written twice"),
])
def test_a_file_that_does_not_read_as_one_object_is_named(text, said):
    assert said in form_faults(text)[0]


def test_the_page_names_each_invariant_and_its_source_in_the_files_order():
    lines = re.findall(r"^- `([a-z0-9-]+)`: .*\]\([^)]+\.md[^)]*\)",
                       THE_PAGE.read_text(encoding="utf-8"), re.MULTILINE)
    assert lines == [invariant["name"] for invariant in stored_invariants()]

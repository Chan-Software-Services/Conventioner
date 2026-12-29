import copy
import functools
import importlib.util
import os
import re
import sys
import types
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

BACK_END_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STUBBED_MODULES = set()

for path in (BACK_END_DIR, os.path.join(BACK_END_DIR, "migrations")):
    if path not in sys.path:
        sys.path.insert(0, path)

MONGO_ENV_KEYS = (
    "MONGODB_URI",
    "MONGODB_HOST",
    "MONGODB_PORT",
    "MONGODB_USER",
    "MONGODB_PASSWORD",
    "MONGODB_AUTH_DB",
)

UNREACHABLE_MONGODB_URI = "mongodb://127.0.0.1:1/"

for _key in MONGO_ENV_KEYS:
    os.environ.pop(_key, None)
os.environ["MONGODB_URI"] = UNREACHABLE_MONGODB_URI

os.environ.setdefault("ALLOW_INSECURE_LOCAL_DEV", "true")
from utils.deployment import INSECURE_LOCAL_DEV_VAR, LOCAL_SWITCHES

for _switch in LOCAL_SWITCHES:
    if _switch != INSECURE_LOCAL_DEV_VAR:
        os.environ.pop(_switch, None)
os.environ.pop("SENTRY_DSN", None)
os.environ.setdefault("SESSION_TYPE", "null")

TEST_BCRYPT_ROUNDS = 4

if importlib.util.find_spec("flask_bcrypt") is not None:
    import flask_bcrypt

    _init_bcrypt_for = flask_bcrypt.Bcrypt.init_app

    def _init_bcrypt_at_the_tests_cost(self, flask_app):
        _init_bcrypt_for(self, flask_app)
        self._log_rounds = TEST_BCRYPT_ROUNDS

    flask_bcrypt.Bcrypt._log_rounds = TEST_BCRYPT_ROUNDS
    flask_bcrypt.Bcrypt.init_app = _init_bcrypt_at_the_tests_cost


def _needs_stub(module_name: str) -> bool:
    if module_name in sys.modules:
        return False
    try:
        missing = importlib.util.find_spec(module_name) is None
    except (ImportError, ValueError):
        missing = True
    if missing:
        STUBBED_MODULES.add(module_name)
    return missing


def skip_without_real_dependencies():
    if STUBBED_MODULES:
        pytest.skip(
            "requires the real backend dependencies; running on stubs for "
            + ", ".join(sorted(STUBBED_MODULES)),
            allow_module_level=True,
        )


def sessions_load_through_get_user(monkeypatch):
    import api.users as UsersApi

    monkeypatch.setattr(UsersApi, "signed_in_account", lambda sign_in: UsersApi.get_user(sign_in))


def accounts_by_id(monkeypatch, account_of):
    import api.users as UsersApi

    monkeypatch.setattr(UsersApi, "get_user_by_id", account_of)
    monkeypatch.setattr(UsersApi, "get_users_by_ids", lambda user_ids: {
        user_id: account for user_id in dict.fromkeys(user_ids)
        if (account := account_of(user_id))})


if _needs_stub("pymongo"):
    fake_pymongo = types.ModuleType("pymongo")
    fake_pymongo_results = types.ModuleType("pymongo.results")

    class _FakeCollection:
        def find_one(self, *_args, **_kwargs):
            return None

        def find(self, *_args, **_kwargs):
            return iter([])

        def update_one(self, *_args, **_kwargs):
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)

        def update_many(self, *_args, **_kwargs):
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)

    class _FakeDatabase(dict):
        def __getitem__(self, _name):
            return _FakeCollection()

    class _FakeMongoClient:
        def __init__(self, *_args, **_kwargs):
            pass

        def __getitem__(self, _name):
            return _FakeDatabase()

    fake_pymongo_errors = types.ModuleType("pymongo.errors")

    class _FakePyMongoError(Exception):
        pass

    class _FakeDuplicateKeyError(_FakePyMongoError):
        pass

    fake_pymongo.MongoClient = _FakeMongoClient
    fake_pymongo.results = fake_pymongo_results
    fake_pymongo.errors = fake_pymongo_errors
    fake_pymongo.ReturnDocument = SimpleNamespace(BEFORE=False, AFTER=True)
    fake_pymongo_errors.PyMongoError = _FakePyMongoError
    fake_pymongo_errors.DuplicateKeyError = _FakeDuplicateKeyError
    fake_pymongo_results.InsertOneResult = object
    fake_pymongo_results.UpdateResult = object
    fake_pymongo_results.DeleteResult = object
    sys.modules["pymongo"] = fake_pymongo
    sys.modules["pymongo.results"] = fake_pymongo_results
    sys.modules["pymongo.errors"] = fake_pymongo_errors

if _needs_stub("bson"):
    fake_bson = types.ModuleType("bson")
    fake_bson.ObjectId = str
    sys.modules["bson"] = fake_bson

if _needs_stub("flask"):
    fake_flask = types.ModuleType("flask")
    fake_flask.request = SimpleNamespace()
    fake_flask.jsonify = lambda payload: payload
    fake_flask.send_file = lambda *args, **kwargs: None
    sys.modules["flask"] = fake_flask

if _needs_stub("flask_login"):
    fake_flask_login = types.ModuleType("flask_login")

    class _FakeUserMixin:
        pass

    fake_flask_login.UserMixin = _FakeUserMixin
    sys.modules["flask_login"] = fake_flask_login

if _needs_stub("resend"):
    fake_resend = types.ModuleType("resend")
    fake_resend.Emails = SimpleNamespace(send=lambda *_args, **_kwargs: {})
    sys.modules["resend"] = fake_resend

if _needs_stub("dotenv"):
    fake_dotenv = types.ModuleType("dotenv")
    fake_dotenv.load_dotenv = lambda *_args, **_kwargs: False
    fake_dotenv.dotenv_values = lambda *_args, **_kwargs: {}
    sys.modules["dotenv"] = fake_dotenv

import utils.env_file

utils.env_file.ENV_FILE = utils.env_file.BACK_END_DIR / ".env.the-test-suite-reads-no-env-file"


from datatypes import AssignmentObject, Market, MarketPhase, MarketRole, market_name_slug


def mongo_project(doc: dict, projection) -> dict:
    if not projection:
        return doc
    if not isinstance(projection, dict):
        _refuse(f"a projection that is not a document: {projection!r}")
    wanted: dict = {}
    for path, value in projection.items():
        if isinstance(value, bool) or (_is_number(value) and value in (0, 1)):
            wanted[path] = bool(value)
        else:
            _refuse(f"a projection of {path!r} by the value {value!r}")
        if any(not part or part.startswith("$") for part in path.split(".")):
            _refuse(f"the projection path {path!r}")
    fields = {path: keep for path, keep in wanted.items() if path != "_id"}
    including = any(fields.values()) if fields else wanted.get("_id", True)
    for path, keep in fields.items():
        if keep != including:
            _refuse(f"{path!r}: an inclusion beside an exclusion (the server refuses it)")
    if including and wanted.get("_id", True):
        fields = {"_id": True, **fields}
    elif not including and not wanted.get("_id", True):
        fields = {"_id": False, **fields}
    tree = _path_tree(fields)
    return _include(doc, tree) if including else _exclude(doc, tree)


def _path_tree(paths) -> dict:
    tree: dict = {}
    for path in sorted(paths, key=lambda path: path.count(".")):
        *parents, last = path.split(".")
        node = tree
        for part in parents:
            node = node.setdefault(part, {})
            if node is True:
                _refuse(f"{path!r} beside its parent (the server refuses the collision)")
        if last in node:
            _refuse(f"{path!r} beside its parent (the server refuses the collision)")
        node[last] = True
    return tree


_DROPPED = object()


def _include(value, tree):
    if isinstance(value, dict):
        kept = {}
        for key, item in value.items():
            if key in tree:
                part = copy.deepcopy(item) if tree[key] is True else _include(item, tree[key])
                if part is not _DROPPED:
                    kept[key] = part
        return kept
    if isinstance(value, list):
        return [_include(item, tree) for item in value if isinstance(item, (dict, list))]
    return _DROPPED


def _exclude(value, tree):
    if isinstance(value, dict):
        return {key: (copy.deepcopy(item) if key not in tree else _exclude(item, tree[key]))
                for key, item in value.items() if tree.get(key) is not True}
    if isinstance(value, list):
        return [_exclude(item, tree) for item in value]
    return copy.deepcopy(value)


def reject_malformed_update(update):
    if not isinstance(update, dict) or not update:
        raise ValueError(f"update document must be a non-empty dict, got {update!r}")

    operators = [key for key in update if key.startswith("$")]
    if operators and len(operators) != len(update):
        raise ValueError(f"update document mixes operators with plain fields: {sorted(update)}")

    for operator in operators:
        fields = update[operator]
        if not isinstance(fields, dict):
            raise ValueError(f"{operator} takes a field map, got {fields!r}")
        nested = [field for field in fields if field.startswith("$")]
        if nested:
            raise ValueError(
                f"The dollar ($) prefixed field {nested[0]!r} in {operator!r} is not allowed"
            )


def _write_first(docs: list, query, update):
    reject_malformed_update(update)
    mongo_matches({}, query)
    for index, doc in enumerate(docs):
        if doc is not None and mongo_matches(doc, query):
            after = mongo_update(doc, update)
            docs[index] = after
            return doc, after
    mongo_update({}, update)
    return None, None


def _update_first(docs: list, query, update) -> SimpleNamespace:
    before, after = _write_first(docs, query, update)
    if before is None:
        return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)
    return SimpleNamespace(matched_count=1, modified_count=int(not _identical(before, after)),
                           upserted_id=None)


def _find_one_and_update_first(docs: list, query, update, projection, return_document):
    before, after = _write_first(docs, query, update)
    returned = after if return_document else before
    return None if returned is None else mongo_project(copy.deepcopy(returned), projection)


class FakeMarketsCollection:
    def __init__(self, doc):
        self.doc = doc
        self.last_update = None
        self.inserted = None

    def find_one(self, query, projection=None):
        if self.doc is None or not mongo_matches(self.doc, query):
            return None
        return mongo_project(copy.deepcopy(self.doc), projection)

    def update_one(self, query, update):
        self.last_update = update
        docs = [self.doc]
        result = _update_first(docs, query, update)
        [self.doc] = docs
        return result

    def find_one_and_update(self, query, update, projection=None, return_document=False):
        self.last_update = update
        docs = [self.doc]
        found = _find_one_and_update_first(docs, query, update, projection, return_document)
        [self.doc] = docs
        return found

    def count_documents(self, query):
        return 0 if self.doc is None else int(mongo_matches(self.doc, query))

    def insert_one(self, document):
        self.inserted = document
        return SimpleNamespace(inserted_id="mongo-id")

    def delete_one(self, _filter):
        deleted = self.doc is not None
        self.doc = None
        return SimpleNamespace(deleted_count=1 if deleted else 0)


class FakeSlugMarketsCollection:
    def __init__(self, docs):
        self.docs = docs if isinstance(docs, list) else [docs]
        self.last_update = None
        self.last_projection = None

    def find_one(self, query, projection=None):
        return next(self.find(query, projection), None)

    def find(self, query, projection=None):
        self.last_projection = projection
        matched = [copy.deepcopy(d) for d in self.docs if mongo_matches(d, query)]
        return iter([mongo_project(d, projection) for d in matched])

    def count_documents(self, query):
        return sum(1 for d in self.docs if mongo_matches(d, query))

    def update_one(self, query, update):
        self.last_update = update
        return _update_first(self.docs, query, update)

    def find_one_and_update(self, query, update, projection=None, return_document=False):
        self.last_update = update
        return _find_one_and_update_first(self.docs, query, update, projection, return_document)

    def insert_one(self, _document):
        return SimpleNamespace(inserted_id="fake-id")


class UnmodelledQuery(AssertionError):
    pass


_MISSING = object()

_LOGICAL_OPERATORS = ("$and", "$or", "$nor")
_RANGE_OPERATORS = {
    "$gt": lambda value, bound: value > bound,
    "$gte": lambda value, bound: value >= bound,
    "$lt": lambda value, bound: value < bound,
    "$lte": lambda value, bound: value <= bound,
}


def _refuse(what: str):
    raise UnmodelledQuery(f"the shared matcher does not model {what}")


def mongo_matches(doc: dict, query: dict) -> bool:
    if not isinstance(query, dict):
        _refuse(f"a filter that is not a document: {query!r}")
    answers = [_holds(doc, key, condition) for key, condition in query.items()]
    return all(answers)


def _holds(doc: dict, key: str, condition) -> bool:
    if key in _LOGICAL_OPERATORS:
        if not isinstance(condition, list) or not condition:
            _refuse(f"{key!r} over anything but a non-empty list of filters")
        answers = [mongo_matches(doc, clause) for clause in condition]
        if key == "$and":
            return all(answers)
        if key == "$or":
            return any(answers)
        return not any(answers)
    if key.startswith("$"):
        _refuse(f"the query operator {key!r}")
    leaves = _leaves(doc, key.split("."))
    if isinstance(condition, dict) and condition and next(iter(condition)).startswith("$"):
        answers = [_meets(leaves, operator, operand) for operator, operand in condition.items()]
        return all(answers)
    return _equals_any(leaves, condition)


def _leaves(value, parts: list) -> list:
    if not parts:
        return [value]
    head, rest = parts[0], parts[1:]
    if isinstance(value, dict):
        return _leaves(value[head], rest) if head in value else [_MISSING]
    if isinstance(value, list):
        found = []
        if head.isascii() and head.isdigit() and int(head) < len(value):
            element = value[int(head)]
            if not rest or isinstance(element, (dict, list)):
                found += _leaves(element, rest)
        for element in value:
            if isinstance(element, dict):
                found += _leaves(element, parts)
        return found
    return [_MISSING]


def _candidates(leaves: list):
    for leaf in leaves:
        if leaf is _MISSING:
            continue
        yield leaf
        if isinstance(leaf, list):
            yield from leaf


def _meets(leaves: list, operator: str, operand) -> bool:
    if operator == "$eq":
        return _equals_any(leaves, operand)
    if operator == "$ne":
        return not _equals_any(leaves, operand)
    if operator in ("$in", "$nin"):
        if not isinstance(operand, list):
            _refuse(f"{operator!r} over anything but a list")
        answers = [_equals_any(leaves, value) for value in operand]
        return any(answers) if operator == "$in" else not any(answers)
    if operator == "$exists":
        return bool(operand) == any(leaf is not _MISSING for leaf in leaves)
    if operator == "$size":
        if not _is_number(operand) or operand != int(operand) or operand < 0:
            _refuse(f"'$size' of {operand!r}")
        return any(isinstance(leaf, list) and len(leaf) == operand for leaf in leaves)
    if operator == "$type":
        if operand != "object":
            _refuse(f"'$type' other than \"object\": {operand!r}")
        return any(isinstance(value, dict) for value in _candidates(leaves))
    if operator in _RANGE_OPERATORS:
        if operand is None:
            return operator in ("$gte", "$lte") and _equals_any(leaves, None)
        bound_type = _comparable_type(operand)
        if bound_type is None:
            _refuse(f"{operator!r} of {operand!r}")
        compare = _RANGE_OPERATORS[operator]
        return any(_comparable_type(value) == bound_type
                   and compare(_comparable(value), _comparable(operand))
                   for value in _candidates(leaves))
    if not operator.startswith("$"):
        _refuse(f"the field {operator!r} beside operators in one condition (the server refuses it)")
    _refuse(f"the query operator {operator!r}")


def _equals_any(leaves: list, value) -> bool:
    _refuse_unmodelled_value(value)
    if value is None:
        return any(leaf is _MISSING for leaf in leaves) or any(
            candidate is None for candidate in _candidates(leaves))
    return any(_bson_equal(candidate, value) for candidate in _candidates(leaves))


def _refuse_unmodelled_value(value):
    if isinstance(value, re.Pattern) or type(value).__name__ == "Regex":
        _refuse(f"a regular expression as a value: {value!r}")


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _bson_equal(stored, value) -> bool:
    if isinstance(stored, bool) or isinstance(value, bool):
        return isinstance(stored, bool) and isinstance(value, bool) and stored == value
    if _is_number(stored) and _is_number(value):
        return stored == value
    if isinstance(stored, dict) or isinstance(value, dict):
        return (isinstance(stored, dict) and isinstance(value, dict)
                and list(stored) == list(value)
                and all(_bson_equal(stored[key], value[key]) for key in stored))
    if isinstance(stored, list) or isinstance(value, list):
        return (isinstance(stored, list) and isinstance(value, list) and len(stored) == len(value)
                and all(_bson_equal(a, b) for a, b in zip(stored, value)))
    if isinstance(stored, datetime) and isinstance(value, datetime):
        return _utc(stored) == _utc(value)
    if stored is None or value is None:
        return stored is None and value is None
    return stored == value


def _comparable_type(value):
    if isinstance(value, bool):
        return bool
    if _is_number(value):
        return float
    if isinstance(value, str):
        return str
    if isinstance(value, datetime):
        return datetime
    if type(value).__name__ == "ObjectId":
        return "ObjectId"
    return None


def _comparable(value):
    return _utc(value) if isinstance(value, datetime) else value


def _identical(stored, value) -> bool:
    if _bson_kind(stored) is not _bson_kind(value):
        return False
    if isinstance(value, dict):
        return list(stored) == list(value) and all(
            _identical(stored[key], value[key]) for key in stored)
    if isinstance(value, list):
        return len(stored) == len(value) and all(map(_identical, stored, value))
    if isinstance(value, datetime):
        return _utc(stored) == _utc(value)
    return stored == value


def _bson_kind(value):
    for kind in (bool, int, float, str, dict, list, datetime):
        if isinstance(value, kind):
            return kind
    return type(value)


_UPDATE_OPERATORS = ("$set", "$unset", "$inc", "$push", "$addToSet", "$pull", "$setOnInsert")


def mongo_update(doc: dict, update: dict, inserting: bool = False) -> dict:
    reject_malformed_update(update)
    if not any(key.startswith("$") for key in update):
        raise ValueError("update only works with $ operators")
    steps = []
    for operator, fields in update.items():
        if operator not in _UPDATE_OPERATORS:
            _refuse(f"the update operator {operator!r}")
        for path, argument in fields.items():
            parts = path.split(".")
            if any(not part for part in parts):
                _refuse(f"the update path {path!r}, with an empty field name")
            if any(part.startswith("$") for part in parts):
                _refuse(f"the positional update path {path!r}")
            steps.append((parts, operator, argument, path))
    _refuse_conflicts([parts for parts, *_ in steps], [path for *_, path in steps])
    after = copy.deepcopy(doc)
    for parts, operator, argument, path in sorted(steps, key=lambda step: _path_order(step[0])):
        if operator == "$setOnInsert" and not inserting:
            continue
        _apply_one(after, parts, operator, argument, path)
    if "_id" in doc and not _identical(doc["_id"], after.get("_id")):
        _refuse(f"a change of the immutable '_id' (the server refuses it): {update!r}")
    return after


def _path_order(parts):
    return [(0, int(part), "") if part.isdigit() else (1, 0, part) for part in parts]


def _refuse_conflicts(paths, names):
    for index, parts in enumerate(paths):
        for other in paths[:index]:
            if parts[:len(other)] == other or other[:len(parts)] == parts:
                _refuse(f"the update path {names[index]!r}, which conflicts with "
                        f"{'.'.join(other)!r} (the server refuses it)")


def _apply_one(doc: dict, parts: list, operator: str, argument, path: str):
    creating = operator not in ("$unset", "$pull")
    parent = doc
    for part in parts[:-1]:
        parent = _step_into(parent, part, creating, path)
        if parent is None:
            return
    last = parts[-1]
    current = _child(parent, last)
    if operator in ("$set", "$setOnInsert"):
        _put(parent, last, copy.deepcopy(argument), path)
    elif operator == "$unset":
        if isinstance(parent, dict):
            parent.pop(last, None)
        elif last.isdigit() and int(last) < len(parent):
            parent[int(last)] = None
    elif operator == "$inc":
        if not _is_number(argument):
            _refuse(f"'$inc' of {path!r} by {argument!r}, not a number (the server refuses it)")
        if current is _MISSING:
            _put(parent, last, argument, path)
        elif _is_number(current):
            _put(parent, last, current + argument, path)
        else:
            _refuse(f"'$inc' of {path!r}, which holds {current!r} (the server refuses it)")
    elif operator in ("$push", "$addToSet"):
        values = _each(operator, argument)
        if current is _MISSING:
            current = []
        elif not isinstance(current, list):
            _refuse(f"{operator!r} onto {path!r}, which holds {current!r} (the server refuses it)")
        else:
            current = list(current)
        for value in values:
            if operator == "$push" or not any(_bson_equal(held, value) for held in current):
                current.append(copy.deepcopy(value))
        _put(parent, last, current, path)
    elif operator == "$pull":
        if current is _MISSING:
            return
        if not isinstance(current, list):
            _refuse(f"'$pull' from {path!r}, which holds {current!r} (the server refuses it)")
        _put(parent, last, [held for held in current if not _pulled(held, argument)], path)


def _step_into(parent, part: str, creating: bool, path: str):
    child = _child(parent, part)
    if isinstance(child, (dict, list)):
        return child
    if child is _MISSING and creating:
        _put(parent, part, {}, path)
        return _child(parent, part)
    if child is _MISSING or not creating:
        return None
    _refuse(f"the update path {path!r}, which runs into {child!r} (the server refuses it)")


def _child(parent, part: str):
    if isinstance(parent, dict):
        return parent.get(part, _MISSING)
    if part.isdigit() and int(part) < len(parent):
        return parent[int(part)]
    return _MISSING


def _put(parent, part: str, value, path: str):
    if isinstance(parent, dict):
        parent[part] = value
        return
    if not part.isdigit():
        _refuse(f"the update path {path!r}, a field by name in a list (the server refuses it)")
    index = int(part)
    parent.extend([None] * (index + 1 - len(parent)))
    parent[index] = value


def _each(operator: str, argument) -> list:
    if isinstance(argument, dict) and any(key.startswith("$") for key in argument):
        modifiers = [key for key in argument if key != "$each"]
        if modifiers:
            _refuse(f"{operator!r} with the modifier {modifiers[0]!r}")
        if not isinstance(argument["$each"], list):
            _refuse(f"{operator!r} with an '$each' that is not a list")
        return argument["$each"]
    return [argument]


def _pulled(held, argument) -> bool:
    if isinstance(argument, dict) and argument:
        first = next(iter(argument))
        if first.startswith("$"):
            _refuse(f"'$pull' of the operator condition {first!r}")
        return isinstance(held, dict) and mongo_matches(held, argument)
    return _bson_equal(held, argument)


def mongo_upsert_document(query: dict, update: dict) -> dict:
    made: dict = {}
    for key, condition in query.items():
        if key.startswith("$"):
            _refuse(f"an upsert whose filter holds {key!r}")
        if isinstance(condition, dict) and condition and next(iter(condition)).startswith("$"):
            if "$in" in condition:
                _refuse(f"an upsert whose filter holds '$in' on {key!r}")
            if "$eq" not in condition:
                continue
            condition = condition["$eq"]
        made = mongo_update(made, {"$set": {key: condition}})
    made = mongo_update(made, update, inserting=True)
    if "_id" not in made:
        made = {"_id": _new_object_id(), **made}
    return made


def _new_object_id():
    if "bson" in STUBBED_MODULES:
        return uuid.uuid4().hex[:24]
    from bson import ObjectId

    return ObjectId()


_SORT_BRACKETS = (
    (lambda value: value is None or value is _MISSING, 0),
    (_is_number, 1),
    (lambda value: isinstance(value, str), 2),
    (lambda value: type(value).__name__ == "ObjectId", 7),
    (lambda value: isinstance(value, bool), 8),
    (lambda value: isinstance(value, datetime), 9),
)


def _sort_value(doc: dict, path: str):
    value = doc
    for part in path.split("."):
        if isinstance(value, list):
            _refuse(f"a sort by {path!r} through a list")
        value = value.get(part, _MISSING) if isinstance(value, dict) else _MISSING
    if isinstance(value, list):
        _refuse(f"a sort by {path!r}, which holds a list")
    if isinstance(value, dict):
        _refuse(f"a sort by {path!r}, which holds a document")
    for holds, bracket in _SORT_BRACKETS:
        if holds(value):
            if bracket == 0:
                return (0, 0)
            return (bracket, _utc(value) if isinstance(value, datetime) else value)
    _refuse(f"a sort by {path!r}, which holds {value!r}")


def _sort_spec(key_or_list, direction=None) -> list:
    if isinstance(key_or_list, str):
        keys = [(key_or_list, 1 if direction is None else direction)]
    elif isinstance(key_or_list, (list, tuple)) and direction is None:
        keys = [tuple(pair) for pair in key_or_list]
    else:
        _refuse(f"the sort {key_or_list!r}, {direction!r}")
    for path, way in keys:
        if isinstance(way, bool) or way not in (1, -1):
            _refuse(f"the sort direction {way!r} of {path!r}")
    return keys


def mongo_sorted(docs: list, keys: list) -> list:
    def compare(left, right):
        for path, direction in keys:
            a, b = _sort_value(left, path), _sort_value(right, path)
            if a != b:
                return direction if a > b else -direction
        return 0

    for doc in docs:
        for path, _direction in keys:
            _sort_value(doc, path)
    return sorted(docs, key=functools.cmp_to_key(compare))


COMPLETE_PLAN = {
    "priority": [],
    "marketDates": [{"date": "2099-08-01"}],
    "tiers": [{"id": 0, "name": "Gold"}],
    "locations": [{"name": "Main Hall"}],
    "sections": [
        {"name": "Main Hall", "count": 4, "location": {"name": "Main Hall"},
         "tier": {"id": 0, "name": "Gold"}},
        {"name": "Garden", "count": 4, "location": {"name": "Main Hall"},
         "tier": {"id": 0, "name": "Gold"}},
    ],
    "assignmentOptions": {},
    "floorplans": [],
}


def complete_setup():
    from assignment.utils import convert_keys_to_snake_case
    from datatypes import SetupObject

    return SetupObject(**convert_keys_to_snake_case(COMPLETE_PLAN))


REVIEW_SETUP_DECIDED = {"nothingLeadsTheCard": True, "noAutomaticRejections": True}


def review_setup_decided() -> dict:
    from assignment.utils import convert_keys_to_snake_case

    return convert_keys_to_snake_case(REVIEW_SETUP_DECIDED)


def stored_market(phase: MarketPhase = MarketPhase.DRAFT, **overrides) -> dict:
    name = overrides.pop("name", "Test Market")
    doc = {
        "id": "market-123",
        "name": name,
        "creationDate": "2026-01-01T00:00:00Z",
        "roles": {"user-1": "owner"},
        "modificationList": [],
        "assignmentObject": stored_assignment("none"),
        "isDraft": phase == MarketPhase.DRAFT,
        "phase": phase.value,
        "slug": market_name_slug(name),
    }
    doc.update(overrides)
    return doc


def stored_assignment(
    state, rows=(), made_from=None, revision=0, published_revision=None,
) -> dict:
    from assignment.utils import convert_keys_to_camel_case
    from datatypes import AssignmentState, VendorAssignmentResult

    state = AssignmentState(state)
    stored_rows = [
        convert_keys_to_camel_case(row.model_dump())
        if isinstance(row, VendorAssignmentResult) else dict(row)
        for row in rows
    ]
    if state is AssignmentState.RUN and not made_from:
        raise ValueError("a run records what it was made from: pass made_from")
    if state is AssignmentState.PINNED and (
            not stored_rows or made_from
            or not all(row.get("handPlaced") for row in stored_rows)):
        raise ValueError("pinned is one or more rows, every one hand-placed, and no made_from")
    if state is AssignmentState.NONE and (stored_rows or made_from):
        raise ValueError("none is no row and no made_from")
    document = {
        "vendorAssignments": stored_rows,
        "assignmentStatistics": None,
        "state": state.value,
        "revision": revision,
    }
    if made_from:
        document["madeFrom"] = dict(made_from)
    if published_revision is not None:
        document["publishedRevision"] = published_revision
    return document


def made_from_now(doc: dict) -> dict:
    import assignment.made_from as MadeFrom
    from essential_fields import effective_essential_options_for_market
    from market_documents import market_from_document

    market = market_from_document(doc)
    vendors, _incomplete = MadeFrom.approved_solver_vendors(
        market.id, effective_essential_options_for_market(market))
    return MadeFrom.fingerprint(market.setup_object, vendors, market.phase_history)


def assignment_object(*args, **kwargs) -> AssignmentObject:
    from assignment.utils import convert_keys_to_snake_case

    stored = stored_assignment(*args, **kwargs)
    made_from = stored.pop("madeFrom", None)
    model = AssignmentObject(**convert_keys_to_snake_case(stored))
    return model.model_copy(update={"made_from": made_from})


def client_market(**overrides) -> Market:
    kwargs = {
        "id": "market-123",
        "name": "Test Market",
        "creation_date": "2026-01-01T00:00:00Z",
        "roles": {"user-1": MarketRole.OWNER},
        "modification_list": [],
        "assignment_object": AssignmentObject(),
        "is_draft": True,
    }
    kwargs.update(overrides)
    return Market(**kwargs)


def a_change_of(market, organization=None):
    import api.market_actions as Actions
    import api.markets as MarketsApi

    def change(_market_id, user, row):
        loaded = market() if callable(market) else market
        return MarketsApi.MarketChange(loaded, organization, Actions.Asked(row, loaded.id, user, None))
    return change


def assigning(market_id, actor):
    import api.market_actions as Actions
    return Actions.Asked(Actions.ASSIGN, market_id, actor, None)


def let_in(row, market_id, actor):
    import api.market_actions as Actions
    return Actions.Asked(row, market_id, actor, None)


def reviewing(market_id, actor, change_refused=None):
    import api.applicants as ApplicantsApi
    import api.market_actions as Actions
    return ApplicantsApi.Reviewing(
        giving=Actions.Asked(Actions.GIVE_VERDICTS, market_id, actor, None),
        changing=Actions.Asked(Actions.CHANGE_VERDICTS, market_id, actor, change_refused))


def at_the_door(market_id, actor=None):
    import api.market_actions as Actions
    import history as History
    if actor is None:
        return History.unasked(market_id, None, Actions.CHECK_IN,
                               because="a test's check-in of the vendor's own")
    return Actions.Asked(Actions.CHECK_IN, market_id, actor, None)


class _SortableCursor:
    def __init__(self, documents, projection=None):
        self._documents = documents
        self._projection = projection
        self._keys = None
        self._limit = 0
        self._read = None

    def sort(self, key_or_list, direction=None):
        self._keys = _sort_spec(key_or_list, direction)
        return self

    def limit(self, n):
        if isinstance(n, bool) or not isinstance(n, int) or n < 0:
            _refuse(f"the limit {n!r}")
        self._limit = n
        return self

    def __iter__(self):
        return self

    def __next__(self):
        if self._read is None:
            documents = self._documents
            if self._keys:
                documents = mongo_sorted(documents, self._keys)
            if self._limit:
                documents = documents[:self._limit]
            self._read = iter([mongo_project(copy.deepcopy(document), self._projection)
                               for document in documents])
        return next(self._read)


class FakeApplicationsCollection:
    def __init__(self, count: int = 0):
        self.count = count
        self.documents: list = []

    def create_index(self, *_args, **_kwargs):
        return "fake-index"

    def _matching(self, query) -> list:
        query = {} if query is None else query
        mongo_matches({}, query)
        return [doc for doc in self.documents if mongo_matches(doc, query)]

    def _first(self, query, sort=None):
        matching = self._matching(query)
        if sort is not None:
            matching = mongo_sorted(matching, _sort_spec(sort))
        return matching[0] if matching else None

    def find_one(self, query=None, projection=None, sort=None):
        doc = self._first(query, sort)
        return None if doc is None else mongo_project(copy.deepcopy(doc), projection)

    def find(self, query=None, projection=None):
        return _SortableCursor(self._matching(query), projection)

    def _store(self, document: dict):
        if "_id" in document and any(
                "_id" in held and _bson_equal(held["_id"], document["_id"])
                for held in self.documents):
            from pymongo.errors import DuplicateKeyError

            raise DuplicateKeyError(f"E11000 duplicate key error: _id {document['_id']!r}")
        self.documents.append(copy.deepcopy(document))

    def insert_one(self, document):
        if "_id" not in document:
            document["_id"] = _new_object_id()
        self._store(document)
        return SimpleNamespace(inserted_id=document["_id"], acknowledged=True)

    def _write(self, query, update, upsert, sort=None):
        doc = self._first(query, sort)
        if doc is None:
            mongo_update({}, update)
            if not upsert:
                return None, None, False
            made = mongo_upsert_document(query or {}, update)
            self._store(made)
            return None, made, True
        after = mongo_update(doc, update)
        before = copy.deepcopy(doc)
        doc.clear()
        doc.update(after)
        return before, doc, False

    def update_one(self, query, update, upsert=False):
        before, after, made = self._write(query, update, upsert)
        if made:
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=after["_id"])
        if before is None:
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)
        return SimpleNamespace(matched_count=1, modified_count=int(not _identical(before, after)),
                               upserted_id=None)

    def find_one_and_update(self, query, update, projection=None, sort=None, upsert=False,
                            return_document=False):
        before, after, _made = self._write(query, update, upsert, sort)
        returned = after if return_document else before
        return None if returned is None else mongo_project(copy.deepcopy(returned), projection)

    def _remove(self, doomed: list):
        self.documents[:] = [doc for doc in self.documents
                             if all(doc is not gone for gone in doomed)]

    def delete_one(self, query):
        doc = self._first(query)
        self._remove([] if doc is None else [doc])
        return SimpleNamespace(deleted_count=0 if doc is None else 1)

    def find_one_and_delete(self, query, projection=None):
        doc = self._first(query)
        self._remove([] if doc is None else [doc])
        return None if doc is None else mongo_project(copy.deepcopy(doc), projection)

    def delete_many(self, query):
        doomed = self._matching(query)
        self._remove(doomed)
        return SimpleNamespace(deleted_count=len(doomed))

    def count_documents(self, query):
        return self.count + len(self._matching(query))


def seen_as_stored(app_id: str) -> dict:
    import api.applications as ApplicationsApi

    doc = ApplicationsApi.applications_collection.find_one({"id": app_id}) or {}
    if not doc:
        return {}
    return {"status": doc.get("status"), "verdictAt": doc.get("verdict_at"),
            "updatedAt": doc.get("updated_at")}


def a_review_view(chosen=(), may_own=(), intake=None):
    import review_team as ReviewTeam

    return ReviewTeam.ReviewView(chosen=frozenset(chosen), may_own=frozenset(may_own),
                                 intake=intake)


def applicant_form_version_now(slug: str) -> str:
    import app as app_module

    response = app_module.app.test_client().get(f"/public/markets/{slug}/application-form")
    assert response.status_code == 200, response.get_json()
    return response.get_json()["formVersion"]


def seen_as_read(app_id: str) -> dict:
    import api.applicants as ApplicantsApi

    return ApplicantsApi.seen_from(seen_as_stored(app_id))


@pytest.fixture(autouse=True)
def applications(monkeypatch):
    import api.applications as ApplicationsApi

    fake = FakeApplicationsCollection()
    monkeypatch.setattr(ApplicationsApi, "applications_collection", fake)
    return fake


@pytest.fixture(autouse=True)
def market_records(monkeypatch):
    if STUBBED_MODULES:
        return None
    import api.applicant_auth as ApplicantAuth
    import api.attendance as AttendanceApi
    import approval_links as ApprovalLinks
    import deletion_trail as DeletionTrail
    import history as History
    import invitations as Invitations
    import organization_look as OrganizationLook
    import payments as Payments
    import remembered_sign_ins as RememberedSignIns
    import services.gridfs_service as GridfsService
    import vendor_notes as VendorNotes

    fakes = SimpleNamespace(
        invitations=FakeApplicationsCollection(), approval_links=FakeApplicationsCollection(),
        attendance=FakeApplicationsCollection(), challenges=FakeApplicationsCollection(),
        remembered=FakeApplicationsCollection(),
        history=FakeApplicationsCollection(), notes=FakeApplicationsCollection(),
        placement_history=FakeApplicationsCollection(), payments=FakeApplicationsCollection(),
        amounts_owed=FakeApplicationsCollection(), images=FakeGridFS(),
        trail=FakeApplicationsCollection(), logos=FakeApplicationsCollection(),
    )
    for built_at_boot in (fakes.attendance, fakes.payments, fakes.amounts_owed, fakes.invitations,
                          fakes.approval_links):
        built_at_boot.index_information = lambda: {}
    monkeypatch.setattr(GridfsService, "_fs", fakes.images)
    monkeypatch.setattr(Payments, "payments_collection", fakes.payments)
    monkeypatch.setattr(Payments, "amounts_owed_collection", fakes.amounts_owed)
    monkeypatch.setattr(VendorNotes, "vendor_notes_collection", fakes.notes)
    monkeypatch.setattr(AttendanceApi, "attendance_collection", fakes.attendance)
    monkeypatch.setattr(ApplicantAuth, "challenges_collection", fakes.challenges)
    monkeypatch.setattr(RememberedSignIns, "remembered_collection", fakes.remembered)
    monkeypatch.setattr(History, "history_collection", fakes.history)
    monkeypatch.setattr(OrganizationLook, "logos_collection", fakes.logos)
    monkeypatch.setattr(Invitations, "invitations_collection", fakes.invitations)
    monkeypatch.setattr(ApprovalLinks, "approval_links_collection", fakes.approval_links)
    monkeypatch.setattr(History, "legacy_placement_collection", fakes.placement_history)
    monkeypatch.setattr(DeletionTrail, "deletion_trail_collection", fakes.trail)
    return fakes


class FakeAttemptsCollection:
    def __init__(self):
        self.docs = {}
        self.indexes = []

    def create_index(self, keys, **kwargs):
        self.indexes.append((keys, kwargs))
        return kwargs.get("name", "fake-index")

    def find_one(self, query):
        doc = self.docs.get(query["_id"])
        return dict(doc) if doc else None

    def find_one_and_update(self, query, update, upsert=False, return_document=None):
        key = query["_id"]
        doc = self.docs.get(key)
        if doc is None:
            if not upsert:
                return None
            doc = {"_id": key, **update.get("$setOnInsert", {})}
            self.docs[key] = doc
        for field, amount in update.get("$inc", {}).items():
            doc[field] = doc.get(field, 0) + amount
        return dict(doc)

    def update_one(self, query, update):
        doc = self.docs.get(query["_id"])
        if doc is None or not mongo_matches(doc, query):
            return SimpleNamespace(matched_count=0, modified_count=0)
        for field, amount in update.get("$inc", {}).items():
            doc[field] = doc.get(field, 0) + amount
        return SimpleNamespace(matched_count=1, modified_count=1)


@pytest.fixture(autouse=True)
def sign_in_attempts(monkeypatch):
    if STUBBED_MODULES:
        return None
    import sign_in_limits

    fake = FakeAttemptsCollection()
    monkeypatch.setattr(sign_in_limits, "attempts_collection", fake)
    return fake


class FakeReservationsCollection:

    def __init__(self):
        self.docs = {}

    def find_one_and_update(self, query, update, upsert=False, return_document=None):
        key = query["_id"]
        doc = self.docs.get(key)
        if doc is None:
            if not upsert:
                return None
            doc = {"_id": key, "places": []}
            self.docs[key] = doc
        doc["places"].append(dict(update["$push"]["places"]))
        return {"_id": key, "places": [dict(place) for place in doc["places"]]}

    def update_one(self, query, update):
        doc = self.docs.get(query["_id"])
        if doc is None:
            return SimpleNamespace(matched_count=0, modified_count=0)
        pulled = update["$pull"]["places"]
        before = len(doc["places"])
        if "id" in pulled:
            doc["places"] = [place for place in doc["places"] if place["id"] != pulled["id"]]
        else:
            cutoff = pulled["expires"]["$lte"]
            doc["places"] = [place for place in doc["places"] if place["expires"] > cutoff]
        return SimpleNamespace(matched_count=1, modified_count=int(len(doc["places"]) != before))

    def delete_one(self, query):
        doc = self.docs.get(query["_id"])
        if doc is None or doc["places"]:
            return SimpleNamespace(deleted_count=0)
        del self.docs[query["_id"]]
        return SimpleNamespace(deleted_count=1)


@pytest.fixture(autouse=True)
def quota_reservations(monkeypatch):
    if STUBBED_MODULES:
        return None
    import usage_limits

    fake = FakeReservationsCollection()
    monkeypatch.setattr(usage_limits, "reservations_collection", fake)
    return fake


class HumanCheck:
    def __init__(self):
        self.actions: list = []
        self.refuse = False

    def __call__(self, token, action):
        self.actions.append(action)
        return bool(token) and not self.refuse


@pytest.fixture(autouse=True)
def human_check(request, monkeypatch):
    if STUBBED_MODULES or request.node.get_closest_marker("real_human_check"):
        return None
    import utils.captcha

    stand_in = HumanCheck()
    monkeypatch.setattr(utils.captcha, "captcha_passes", stand_in)
    return stand_in


@pytest.fixture(autouse=True)
def organizer_sessions(monkeypatch):
    if STUBBED_MODULES:
        return None
    import organizer_sessions as OrganizerSessions

    fake = FakeApplicationsCollection()
    monkeypatch.setattr(OrganizerSessions, "sessions_collection", fake)
    return fake


@pytest.fixture(autouse=True)
def client_documents_cache(monkeypatch):
    if STUBBED_MODULES:
        return None
    import connected_apps.client_documents as ClientDocuments

    fake = FakeApplicationsCollection()
    monkeypatch.setattr(ClientDocuments, "documents_collection", fake)
    return fake


@pytest.fixture(autouse=True)
def connected_app_requests(monkeypatch):
    if STUBBED_MODULES:
        return None
    import connected_apps.consent as Consent

    fake = FakeApplicationsCollection()
    monkeypatch.setattr(Consent, "requests_collection", fake)
    return fake


@pytest.fixture(autouse=True)
def connected_apps_held(monkeypatch):
    if STUBBED_MODULES:
        return None
    import connected_apps.store as Store

    connections, tokens = FakeApplicationsCollection(), FakeApplicationsCollection()
    monkeypatch.setattr(Store, "connections_collection", connections)
    monkeypatch.setattr(Store, "tokens_collection", tokens)
    return connections, tokens


class FakeGridFS:
    def __init__(self):
        self.files = {}

    def put(self, data, filename=None, metadata=None):
        from bson import ObjectId

        file_id = ObjectId()
        self.files[file_id] = {
            "data": data, "filename": filename, "metadata": metadata, "length": len(data)}
        return file_id

    def find_one(self, file_filter):
        stored = self.files.get(file_filter.get("_id"))
        if stored is None:
            return None
        return SimpleNamespace(_id=file_filter["_id"], **stored)

    def find(self, file_filter):
        return iter([
            SimpleNamespace(_id=file_id, **stored) for file_id, stored in list(self.files.items())
            if mongo_matches({"_id": file_id, **stored}, file_filter)
        ])

    def get(self, file_id):
        from gridfs.errors import NoFile

        stored = self.files.get(file_id)
        if stored is None:
            raise NoFile(file_id)
        return SimpleNamespace(read=lambda: stored["data"])

    def delete(self, file_id):
        from gridfs.errors import NoFile

        if file_id not in self.files:
            raise NoFile(file_id)
        del self.files[file_id]

    def metadata_of(self, gridfs_id):
        from bson import ObjectId

        return self.files[ObjectId(gridfs_id)]["metadata"]


class FakeTemplates:
    def __init__(self, *docs):
        self.docs = [dict(doc) for doc in docs]

    def _matches(self, doc, query):
        return all(doc.get(key) == value for key, value in query.items())

    def find_one(self, query):
        return next((dict(doc) for doc in self.docs if self._matches(doc, query)), None)

    def find(self, query):
        return [dict(doc) for doc in self.docs if self._matches(doc, query)]

    def insert_one(self, doc):
        self.docs.append(dict(doc))
        return SimpleNamespace(inserted_id="inserted")

    def update_one(self, query, update):
        for doc in self.docs:
            if self._matches(doc, query):
                doc.update(update["$set"])
                return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)

    def delete_one(self, query):
        before = len(self.docs)
        self.docs = [doc for doc in self.docs if not self._matches(doc, query)]
        return SimpleNamespace(deleted_count=before - len(self.docs))


class WriteCut(Exception):
    pass


class FakeOrganizations:
    def __init__(self, *docs, approved=True):
        self.docs = [copy.deepcopy(dict(doc)) for doc in docs]
        if approved:
            for doc in self.docs:
                doc.setdefault("approval", {
                    "at": "2026-01-01T00:00:00+00:00", "by": None, "via": "existing"})
        self.queries = []
        self.writes = []
        self.before_write = None
        self.cut_at = None

    @property
    def doc(self):
        [doc] = self.docs
        return doc

    def find_one(self, query, projection=None):
        return next(self.find(query, projection), None)

    def count_documents(self, query):
        self.queries.append(query)
        return sum(1 for doc in self.docs if mongo_matches(doc, query))

    def find(self, query, projection=None):
        self.queries.append(query)
        return iter([
            mongo_project(copy.deepcopy(doc), projection)
            for doc in self.docs if mongo_matches(doc, query)
        ])

    def _writing(self, query, update):
        if self.before_write:
            hook, self.before_write = self.before_write, None
            hook()
        self.writes.append((query, update))
        if self.cut_at == len(self.writes):
            raise WriteCut(f"the connection was lost at write {len(self.writes)}")

    def insert_one(self, doc):
        self._writing(None, doc)
        doc.setdefault("_id", _new_object_id())
        self.docs.append(copy.deepcopy(doc))
        return SimpleNamespace(inserted_id=doc["_id"])

    def update_one(self, query, update):
        reject_malformed_update(update)
        self._writing(query, update)
        return _update_first(self.docs, query, update)

    def update_many(self, query, update):
        reject_malformed_update(update)
        self._writing(query, update)
        mongo_matches({}, query)
        matched = modified = 0
        for index, doc in enumerate(self.docs):
            if mongo_matches(doc, query):
                after = mongo_update(doc, update)
                matched += 1
                modified += int(not _identical(doc, after))
                self.docs[index] = after
        if not matched:
            mongo_update({}, update)
        return SimpleNamespace(matched_count=matched, modified_count=modified, upserted_id=None)

    def delete_one(self, query):
        self._writing(query, None)
        for index, doc in enumerate(self.docs):
            if mongo_matches(doc, query):
                del self.docs[index]
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


def install_organizations(monkeypatch, organizations):
    import api.organizations as OrgsApi
    import organization_approval as OrganizationApproval
    import organization_people as OrganizationPeople

    for module in (OrgsApi, OrganizationPeople, OrganizationApproval):
        monkeypatch.setattr(module, "organizations_collection", organizations)
    return organizations


import db_config
from market_documents import MARKET_MIGRATION_IDS, MONGO_ID_KEY, SCHEMA_COLLECTION


class _MigratedProbeDatabase:
    client = SimpleNamespace(close=lambda: None)

    _markers = {marker: {MONGO_ID_KEY: marker} for marker in MARKET_MIGRATION_IDS}

    def __getitem__(self, name):
        assert name == SCHEMA_COLLECTION, "the probe reads the schema marker and nothing else"
        return SimpleNamespace(
            find_one=lambda query: _MigratedProbeDatabase._markers.get(
                query.get(MONGO_ID_KEY)
            )
        )


db_config.get_migration_probe_database = lambda *_args, **_kwargs: _MigratedProbeDatabase()


class _IndexOnlyCollection:
    def __init__(self):
        self._indexes = {"_id_": {"key": [("_id", 1)]}}

    def index_information(self):
        return dict(self._indexes)

    def create_index(self, keys, **_options):
        name = "_".join(f"{field}_{direction}" for field, direction in keys)
        self._indexes[name] = {"key": list(keys)}
        return name


class _IndexOnlyDatabase(dict):
    def __missing__(self, name):
        self[name] = _IndexOnlyCollection()
        return self[name]


IMPORT_TIME_STAND_INS: dict = {}


def _stand_in(module, attribute: str, stand_in) -> None:
    IMPORT_TIME_STAND_INS.setdefault((module.__name__, attribute), getattr(module, attribute))
    setattr(module, attribute, stand_in)


import lookup_indexes

_stand_in(lookup_indexes, "_boot_database", _IndexOnlyDatabase)

if not STUBBED_MODULES:
    import api.applications as _applications_module

    _stand_in(_applications_module, "applications_collection", FakeApplicationsCollection())

    import api.applicant_auth as _applicant_auth_module

    _stand_in(_applicant_auth_module, "challenges_collection", FakeApplicationsCollection())

    import sign_in_limits as _sign_in_limits_module

    _stand_in(_sign_in_limits_module, "attempts_collection", FakeAttemptsCollection())

    import remembered_sign_ins as _remembered_sign_ins_module

    _stand_in(_remembered_sign_ins_module, "remembered_collection", FakeApplicationsCollection())

    import organizer_sessions as _organizer_sessions_module

    _stand_in(_organizer_sessions_module, "sessions_collection", FakeApplicationsCollection())

    import connected_apps.client_documents as _client_documents_module

    _stand_in(_client_documents_module, "documents_collection", FakeApplicationsCollection())

    import connected_apps.consent as _consent_module

    _stand_in(_consent_module, "requests_collection", FakeApplicationsCollection())

    import connected_apps.store as _connected_store_module

    _stand_in(_connected_store_module, "connections_collection", FakeApplicationsCollection())
    _stand_in(_connected_store_module, "tokens_collection", FakeApplicationsCollection())

    import api.users as _users_module

    _users_fake = FakeApplicationsCollection()
    _users_fake.index_information = lambda: {}
    _stand_in(_users_module, "users_collection", _users_fake)

    import api.attendance as _attendance_module

    _attendance_fake = FakeApplicationsCollection()
    _attendance_fake.index_information = lambda: {}
    _stand_in(_attendance_module, "attendance_collection", _attendance_fake)

    import payments as _payments_module

    _amounts_owed_fake = FakeApplicationsCollection()
    _amounts_owed_fake.index_information = lambda: {}
    _stand_in(_payments_module, "amounts_owed_collection", _amounts_owed_fake)
    _payments_fake = FakeApplicationsCollection()
    _payments_fake.index_information = lambda: {}
    _stand_in(_payments_module, "payments_collection", _payments_fake)

    import invitations as _invitations_module

    _invitations_fake = FakeApplicationsCollection()
    _invitations_fake.index_information = lambda: {}
    _stand_in(_invitations_module, "invitations_collection", _invitations_fake)

    import approval_links as _approval_links_module

    _approval_links_fake = FakeApplicationsCollection()
    _approval_links_fake.index_information = lambda: {}
    _stand_in(_approval_links_module, "approval_links_collection", _approval_links_fake)

    import organization_look as _organization_look_module

    _stand_in(_organization_look_module, "logos_collection", FakeApplicationsCollection())


def a_solver_vendor(application_id: str = "app-1", **overrides):
    from assignment.vendor_input import SolverVendor

    fields = dict(
        application_id=application_id,
        email=f"{application_id}@example.com",
        available_dates=frozenset({"2026-08-01"}),
        max_dates=1,
        accepted_tiers_by_date={"2026-08-01": frozenset({"Gold"})},
        table_choice="Full Table",
        table_share_email=None,
        section_ranking=(),
        table_type_ranking=(),
    )
    fields.update(overrides)
    return SolverVendor(**fields)

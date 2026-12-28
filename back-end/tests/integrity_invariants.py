import json
import re
from pathlib import Path
from typing import Any, Dict, Iterator, List

from bson import json_util

INVARIANTS_FILE = Path(__file__).resolve().parents[1] / "integrity" / "invariants.json"

TOP_KEYS = {"version", "invariants"}
INVARIANT_KEYS = {"name", "description", "collection", "pipeline"}
MOST_INVARIANTS = 50
MOST_STAGES = 48
NAME = re.compile(r"[a-z0-9-]{1,64}")
DESCRIPTION = re.compile(r"(?=.*[^\s\ufeff])[^\x00-\x1f\x7f\u2028\u2029]{1,200}")
COLLECTION = re.compile(r"(?!system\.)[A-Za-z0-9_][A-Za-z0-9_.-]{0,119}")
ALLOWED_STAGES = {
    "$match", "$lookup", "$unwind", "$group", "$project", "$addFields", "$set", "$unset",
    "$count", "$sort", "$limit", "$skip", "$facet", "$unionWith", "$replaceRoot", "$replaceWith",
    "$sortByCount", "$bucket",
}
REFUSED_NAMES = {"$out", "$merge", "$function", "$accumulator", "$where", "$code"}
REFUSED_PREFIX = "$_internal"


class DoubledKey(ValueError):
    pass


def _each_key_once(pairs: List[Any]) -> Dict[str, Any]:
    keys = [key for key, _ in pairs]
    doubled = sorted({key for key in keys if keys.count(key) > 1})
    if doubled:
        raise DoubledKey(f"the key {doubled[0]} is written twice")
    return dict(pairs)


def _is_collection(name: Any) -> bool:
    return isinstance(name, str) and COLLECTION.fullmatch(name) is not None


def _pipeline_faults(where: str, pipeline: Any) -> Iterator[str]:
    if not isinstance(pipeline, list) or not 1 <= len(pipeline) <= MOST_STAGES:
        yield f"{where}: a pipeline is a list of 1 to {MOST_STAGES} stages"
        return
    for stage in pipeline:
        if not isinstance(stage, dict) or len(stage) != 1:
            yield f"{where}: a stage is an object of one key"
            continue
        [(name, body)] = stage.items()
        if name not in ALLOWED_STAGES:
            yield f"{where}: the stage {name} is not allowed"
        elif name == "$facet":
            for branch in body.values() if isinstance(body, dict) else [body]:
                yield from _pipeline_faults(f"{where} $facet", branch)
        elif name in ("$lookup", "$unionWith") and isinstance(body, dict) and "pipeline" in body:
            yield from _pipeline_faults(f"{where} {name}", body["pipeline"])


def _refused_anywhere(where: str, value: Any) -> Iterator[str]:
    if isinstance(value, list):
        for item in value:
            yield from _refused_anywhere(where, item)
    elif isinstance(value, dict):
        for key, inner in value.items():
            if key in REFUSED_NAMES or key.startswith(REFUSED_PREFIX):
                yield f"{where}: {key} is refused"
            if key == "$lookup" and not _is_collection(
                    inner.get("from") if isinstance(inner, dict) else None):
                yield f"{where}: $lookup reads no plain collection"
            if key == "$unionWith" and not _is_collection(
                    inner.get("coll") if isinstance(inner, dict) else inner):
                yield f"{where}: $unionWith reads no plain collection"
            yield from _refused_anywhere(where, inner)


def _invariant_faults(where: str, invariant: Any) -> Iterator[str]:
    if not isinstance(invariant, dict) or set(invariant) != INVARIANT_KEYS:
        yield f"{where}: an invariant has the keys {', '.join(sorted(INVARIANT_KEYS))} alone"
        return
    for key, form in (("name", NAME), ("description", DESCRIPTION), ("collection", COLLECTION)):
        value = invariant[key]
        if not isinstance(value, str) or form.fullmatch(value) is None:
            yield f"{where}: the {key} is out of form"
    yield from _pipeline_faults(where, invariant["pipeline"])
    yield from _refused_anywhere(where, invariant["pipeline"])


def form_faults(text: str) -> List[str]:
    try:
        document = json.loads(text, object_pairs_hook=_each_key_once)
    except ValueError as error:
        return [f"the file is not read: {error}"]
    if not isinstance(document, dict) or set(document) != TOP_KEYS:
        return [f"the file has the keys {', '.join(sorted(TOP_KEYS))} alone"]
    faults = []
    if type(document["version"]) is not int or document["version"] != 1:
        faults.append("the version is 1")
    invariants = document["invariants"]
    if not isinstance(invariants, list) or not 1 <= len(invariants) <= MOST_INVARIANTS:
        return faults + [f"invariants is a list of 1 to {MOST_INVARIANTS}"]
    for place, invariant in enumerate(invariants):
        faults += _invariant_faults(f"invariant {place}", invariant)
    names = [str(one.get("name")) for one in invariants if isinstance(one, dict)]
    faults += [f"the name {name} is given twice"
               for name in sorted({name for name in names if names.count(name) > 1})]
    try:
        json_util.loads(text)
    except Exception as error:
        faults.append(f"a value is not Extended JSON: {error}")
    return faults


def stored_invariants() -> List[Dict[str, Any]]:
    return json_util.loads(INVARIANTS_FILE.read_text(encoding="utf-8"))["invariants"]

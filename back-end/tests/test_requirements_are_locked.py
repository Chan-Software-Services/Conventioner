import re
from pathlib import Path

import pytest
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

BACK_END = Path(__file__).resolve().parent.parent
LOCKS = ["requirements.txt"] + sorted(
    source.with_suffix(".txt").name
    for source in BACK_END.glob("requirements-*.in")
)

HASH = re.compile(r"\s--hash=sha256:[0-9a-f]{64}")


def _source(lock):
    return lock.replace(".txt", ".in")


def _lock_entries(lock):
    text = (BACK_END / lock).read_text().replace("\\\n", " ")
    entries = []
    for line in text.splitlines():
        comment = line.strip().startswith("#")
        if comment and entries:
            body = line.strip()[1:].strip()
            if body.startswith("via"):
                body = body[len("via"):].strip()
            if body:
                entries[-1][2].append(body)
        elif not comment and line.strip():
            hashes = len(HASH.findall(" " + line))
            entries.append((Requirement(HASH.sub("", " " + line).strip()), hashes, []))
    return entries


def _pinned_version(req):
    specs = list(req.specifier)
    return specs[0].version if [spec.operator for spec in specs] == ["=="] else None


def _pins(lock):
    return {canonicalize_name(req.name): _pinned_version(req) for req, _, _ in _lock_entries(lock)}


def _sources(lock):
    text = (BACK_END / _source(lock)).read_text()
    lines = (line.split("#", 1)[0].strip() for line in text.splitlines())
    return [Requirement(line) for line in lines if line and not line.startswith("-")]


@pytest.mark.parametrize("lock", LOCKS)
def test_every_package_is_one_exact_version_with_its_hashes(lock):
    loose = [
        str(req)
        for req, hashes, _ in _lock_entries(lock)
        if hashes == 0 or _pinned_version(req) is None
    ]
    assert not loose, f"{lock} has lines that are not a pin with hashes: {loose}"


@pytest.mark.parametrize("lock", LOCKS)
def test_the_lock_takes_its_direct_requirements_from_its_source_alone(lock):
    direct = {
        canonicalize_name(req.name)
        for req, _, sources in _lock_entries(lock)
        if f"-r {_source(lock)}" in sources
    }
    wanted = {canonicalize_name(req.name) for req in _sources(lock)}
    assert direct == wanted, (
        f"{lock} locks {sorted(direct - wanted)} that {_source(lock)} no longer names and lacks "
        f"{sorted(wanted - direct)} that it does; run scripts/lock-backend-requirements.sh"
    )


@pytest.mark.parametrize("lock", LOCKS)
def test_the_lock_still_satisfies_what_its_source_asks_for(lock):
    pins = _pins(lock)
    stale = []
    for wanted in _sources(lock):
        version = pins.get(canonicalize_name(wanted.name))
        if version is None or not wanted.specifier.contains(version, prereleases=True):
            stale.append(str(wanted))
    assert not stale, (
        f"{lock} no longer matches {_source(lock)} for {stale}; "
        "run scripts/lock-backend-requirements.sh"
    )


def test_a_package_in_two_locks_has_the_same_pin_in_both():
    runtime = _pins("requirements.txt")
    drift = [
        f"{lock}: {name} {version} vs {runtime[name]}"
        for lock in LOCKS[1:]
        for name, version in _pins(lock).items()
        if name in runtime and version != runtime[name]
    ]
    assert not drift, drift

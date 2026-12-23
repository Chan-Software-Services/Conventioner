import os
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]

ORDINARY_DOCKER = "         0          0 4294967295\n"
ROOTLESS_DOCKER = "         0       1000          1\n         1     100000      65536\n"


@dataclass(frozen=True)
class Image:
    name: str
    drop: str
    appuser: int


BACK_END = Image("back-end", "gosu", 1000)
FRONT_END = Image("front-end", "su-exec", 1001)

STAT = """#!/bin/sh
case "$3" in
  */node_modules) echo "$MODULES_OWNER" ;;
  *) if [ "$2" = %u ]; then echo "$APP_OWNER"; else echo "$APP_GROUP"; fi ;;
esac
"""

ID = """#!/bin/sh
echo "$APPUSER"
"""

GETENT = """#!/bin/sh
case " $KNOWN_USERS " in *" $2 "*) exit 0 ;; esac
exit 2
"""

DROP = """#!/bin/sh
echo "as $1" >>"$CALLS"
shift
exec "$@"
"""

LOGGED = """#!/bin/sh
echo "{name} $*" >>"$CALLS"
"""

NODE_ENTRYPOINT = """#!/bin/sh
echo "node entrypoint" >>"$CALLS"
exec "$@"
"""

COMMAND = """#!/bin/sh
echo "ran HOME=$HOME $*" >>"$CALLS"
"""


@dataclass
class Start:
    calls: list
    app: Path

    def ran_as(self):
        return [call[3:] for call in self.calls if call.startswith("as ")]

    def command(self):
        [ran] = [call for call in self.calls if call.startswith("ran ")]
        return ran

    def owners_given(self):
        return [call for call in self.calls if call.startswith("chown ")]


def start(
    tmp_path,
    image,
    owner,
    group=None,
    uid_map=ORDINARY_DOCKER,
    modules_owner=None,
    known_users=(),
):
    app = tmp_path / "app"
    (app / "flask_session").mkdir(parents=True, exist_ok=True)
    (app / "node_modules" / "vite").mkdir(parents=True, exist_ok=True)
    stubs = tmp_path / "bin"
    stubs.mkdir(exist_ok=True)
    scripts = {
        "stat": STAT,
        "id": ID,
        "getent": GETENT,
        image.drop: DROP,
        "chown": LOGGED.format(name="chown"),
        "chmod": LOGGED.format(name="chmod"),
        "docker-entrypoint.sh": NODE_ENTRYPOINT,
        "the-command": COMMAND,
    }
    for name, body in scripts.items():
        (stubs / name).write_text(body)
        (stubs / name).chmod(0o755)
    calls = tmp_path / "calls.log"
    calls.write_text("")
    env = {
        "PATH": f"{stubs}{os.pathsep}{os.environ['PATH']}",
        "HOME": "/root",
        "CALLS": str(calls),
        "APP_DIR": str(app),
        "APP_OWNER": str(owner),
        "APP_GROUP": str(owner if group is None else group),
        "APPUSER": str(image.appuser),
        "KNOWN_USERS": " ".join(str(user) for user in (image.appuser, *known_users)),
        "MODULES_OWNER": str(image.appuser if modules_owner is None else modules_owner),
    }
    if uid_map is not None:
        (tmp_path / "uid_map").write_text(uid_map)
    env["UID_MAP_FILE"] = str(tmp_path / "uid_map")
    result = subprocess.run(
        ["sh", str(REPO / image.name / "docker-entrypoint.sh"), "the-command", "--flag"],
        env=env,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    return Start(calls.read_text().splitlines(), app)


@pytest.fixture(params=[BACK_END, FRONT_END], ids=lambda image: image.name)
def image(request):
    return request.param


def test_a_checkout_owned_by_1000_runs_the_command_as_1000(tmp_path, image):
    started = start(tmp_path, image, owner=1000, known_users=(1000,))

    assert started.ran_as() == ["1000:1000"]
    assert started.command().endswith(" --flag")


def test_a_checkout_owned_by_another_user_runs_the_command_as_that_user(tmp_path, image):
    started = start(tmp_path, image, owner=4242, group=4343)

    assert started.ran_as() == ["4242:4343"]
    assert started.command() == "ran HOME=/tmp --flag"


def test_an_owner_the_image_knows_keeps_its_home(tmp_path, image):
    started = start(tmp_path, image, owner=33, known_users=(33,))

    assert started.command() == "ran HOME=/root --flag"


def test_a_root_owned_checkout_under_rootless_docker_runs_the_command_as_root(tmp_path, image):
    started = start(tmp_path, image, owner=0, uid_map=ROOTLESS_DOCKER)

    assert started.ran_as() == []
    assert started.command() == "ran HOME=/root --flag"


@pytest.mark.parametrize("uid_map", [ORDINARY_DOCKER, "", None], ids=["ordinary", "empty", "absent"])
def test_a_root_owned_checkout_never_runs_the_command_as_the_machines_root(tmp_path, image, uid_map):
    started = start(tmp_path, image, owner=0, uid_map=uid_map)

    assert started.ran_as() == [f"{image.appuser}:{image.appuser}"]


def test_with_no_mounted_checkout_the_command_runs_as_appuser(tmp_path, image):
    dockerfile = (REPO / image.name / "Dockerfile").read_text()
    assert re.search(rf"-u {image.appuser}\b.*appuser", dockerfile)
    assert re.search(r"chown (-R )?appuser:appuser /app\b", dockerfile)

    started = start(tmp_path, image, owner=image.appuser)

    assert started.ran_as() == [f"{image.appuser}:{image.appuser}"]
    assert started.command() == "ran HOME=/root --flag"


@pytest.mark.parametrize(
    "owner, uid_map, given",
    [(4242, ORDINARY_DOCKER, "4242:4242"), (0, ROOTLESS_DOCKER, "0:0"), (0, ORDINARY_DOCKER, "1000:1000")],
    ids=["another owner", "rootless root", "ordinary root"],
)
def test_the_session_directory_is_the_running_users(tmp_path, owner, uid_map, given):
    started = start(tmp_path, BACK_END, owner=owner, uid_map=uid_map)

    assert f"chown -R {given} {started.app}/flask_session" in started.owners_given()


def test_node_modules_is_given_to_the_owner_its_top_directory_last(tmp_path):
    started = start(tmp_path, FRONT_END, owner=4242)

    modules = f"{started.app}/node_modules"
    inside, top = started.owners_given()
    assert inside == f"chown -h 4242:4242 {modules}/vite"
    assert top == f"chown 4242:4242 {modules}"


@pytest.mark.parametrize(
    "owner, uid_map, modules_owner",
    [(4242, ORDINARY_DOCKER, 4242), (1001, ORDINARY_DOCKER, 1001), (0, ROOTLESS_DOCKER, 1001)],
    ids=["already given", "the image's own owner", "staying root"],
)
def test_node_modules_is_left_alone_when_its_user_can_already_write_it(tmp_path, owner, uid_map, modules_owner):
    started = start(tmp_path, FRONT_END, owner=owner, uid_map=uid_map, modules_owner=modules_owner)

    assert started.owners_given() == []


def test_the_front_end_still_starts_through_the_node_images_entrypoint(tmp_path):
    started = start(tmp_path, FRONT_END, owner=4242)

    assert "node entrypoint" in started.calls

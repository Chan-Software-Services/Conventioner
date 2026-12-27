import json
import os
import re
import shutil
import subprocess

import pytest

from stacks import REPO, clean_env, slot_path

SCRIPT = REPO / "scripts" / "screenshots.sh"
SCREEN_LIST = "front-end/e2e/helpers/keyScreens.ts"
PIN = "front-end/e2e/pinned-browser.json"
PICTURES = "front-end/e2e/key-screens.spec.ts-snapshots"
NEW_DIGEST = "sha256:" + "ab" * 32
OWN_GIT = {"GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}

FAKE = """#!/usr/bin/env bash
name=$(basename "$0")
printf '%s %s\\n' "$name" "$*" >> "$CALL_LOG"
case "$name" in
  uname)
    case "$1" in -s) echo "${FAKE_SYSTEM:-Linux}" ;; -m) echo "${FAKE_MACHINE:-x86_64}" ;; esac
    ;;
  curl) exit "${FAKE_HEALTH:-0}" ;;
  docker)
    case "$1 $2" in
      "compose ps") echo "conventioner-${!#}-1" ;;
      "image inspect") echo "mcr.microsoft.com/playwright@${FAKE_DIGEST:-}" ;;
    esac
    ;;
  git)
    [[ " $* " != *" ${FAKE_GIT_FAILS:-none} "* ]] || exit 128
    case " $* " in
      *" diff "*) for file in ${FAKE_CHANGED:-}; do echo "$file"; done ;;
      *" ls-files "*) for file in ${FAKE_NEW:-}; do echo "$file"; done ;;
    esac
    ;;
  npx)
    for name in PWD FRONTEND_PORT BACKEND_URL E2E_MONGO_CONTAINER E2E_BACKEND_CONTAINER; do
      printf '%s=%s\\n' "$name" "${!name:-}" >> "$NPX_LOG"
    done
    case "$*" in
      *--repeat-each*)
        echo "${FAKE_REPEAT_OUTPUT:-}"
        exit "${FAKE_REPEAT:-0}"
        ;;
      *) exit "${FAKE_DRAW:-0}" ;;
    esac
    ;;
esac
exit 0
"""


class Checkout:
    def __init__(self, tmp_path, root=None):
        self.tmp_path = tmp_path
        self.root = root or slot_path(tmp_path, 3)
        self.call_log = tmp_path / "calls.log"
        self.npx_log = tmp_path / "npx.log"
        shutil.copytree(REPO / "scripts" / "lib", self.root / "scripts" / "lib")
        shutil.copy(SCRIPT, self.root / "scripts")
        for kept in (SCREEN_LIST, PIN, "front-end/package.json"):
            target = self.root / kept
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(REPO / kept, target)
        self.installs_playwright(self.pin()["playwright"])
        self.executable("scripts/th-compose.sh")
        for name in ("docker", "npx", "git", "curl", "uname"):
            self.executable(f"../bin/{name}")

    def pin(self):
        return json.loads((self.root / PIN).read_text())

    def installs_playwright(self, version):
        package = self.root / "front-end/node_modules/@playwright/test/package.json"
        package.parent.mkdir(parents=True, exist_ok=True)
        package.write_text(json.dumps({"name": "@playwright/test", "version": version}))

    def lists_screens(self, *names):
        listed = ", ".join(f"{{ name: '{name}' }}" for name in names)
        (self.root / SCREEN_LIST).write_text(
            f"export const keyScreens: readonly {{ name: string }}[] = [{listed}];\n"
        )

    def executable(self, path):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(FAKE)
        target.chmod(0o755)

    def run(self, *args, **env):
        self.call_log.write_text("")
        self.npx_log.write_text("")
        return subprocess.run(
            [str(self.root / "scripts" / "screenshots.sh"), *args],
            env=clean_env(
                PATH=f"{self.root.parent / 'bin'}:{os.environ['PATH']}",
                CALL_LOG=str(self.call_log),
                NPX_LOG=str(self.npx_log),
                **env,
            ),
            capture_output=True,
            text=True,
            timeout=60,
        )

    def npx_env(self):
        return dict(line.split("=", 1) for line in self.npx_log.read_text().splitlines())

    def calls(self, name):
        return [
            line.removeprefix(f"{name} ")
            for line in self.call_log.read_text().splitlines()
            if line.startswith(f"{name} ")
        ]


DRAW = "playwright test key-screens.spec.ts --project=chromium-serial --workers=1"
SCREENS = ("sign-in", "markets", "all-markets", "market-overview")


def screens_picked(call):
    pattern = call.split(" --grep ", 1)[1].split(" --")[0]
    return [name for name in SCREENS if re.search(pattern, f"chromium-serial key-screens.spec.ts {name}")]


def test_no_option_draws_every_screen_on_the_stacks_front_end(tmp_path):
    checkout = Checkout(tmp_path)

    result = checkout.run()

    assert result.returncode == 0, result.stderr
    assert checkout.calls("npx") == [DRAW]
    assert checkout.npx_env() == {
        "PWD": f"{checkout.root}/front-end",
        "FRONTEND_PORT": "5203",
        "BACKEND_URL": "https://127.0.0.1:5031",
        "E2E_MONGO_CONTAINER": "",
        "E2E_BACKEND_CONTAINER": "",
    }
    assert checkout.calls("curl")[0].endswith(" http://127.0.0.1:5203/api/healthz")
    assert len(checkout.calls("curl")) == 1


def test_screen_options_draw_the_named_screens_alone(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)

    result = checkout.run("--screen", "sign-in", "--screen", "markets")

    assert result.returncode == 0, result.stderr
    [call] = checkout.calls("npx")
    assert call.startswith(f"{DRAW} --grep ")
    assert screens_picked(call) == ["sign-in", "markets"]


def test_a_screen_of_the_repositorys_own_list_is_known(tmp_path):
    checkout = Checkout(tmp_path)

    result = checkout.run("--screen", "primitives")

    assert result.returncode == 0, result.stderr
    assert len(checkout.calls("npx")) == 1


@pytest.mark.parametrize(
    "args",
    [
        ("--screen", "settings"),
        ("--screen", ".*"),
        ("--screen", "sign-in markets"),
        ("--screen", ""),
        ("--screen",),
        ("--headed",),
        ("sign-in",),
    ],
)
def test_an_unknown_screen_or_argument_is_refused_with_the_usage(tmp_path, args):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)

    result = checkout.run(*args)

    assert result.returncode == 2
    assert (
        "usage: scripts/screenshots.sh [--primary] [--update-snapshots] [--screen <name>]..."
        in result.stderr
    )
    assert [checkout.calls(name) for name in ("npx", "docker", "curl", "git")] == [[]] * 4


def test_a_stack_named_by_the_environment_is_the_one_drawn(tmp_path):
    checkout = Checkout(tmp_path, root=tmp_path / "checkout")

    result = checkout.run(
        COMPOSE_PROJECT_NAME="named",
        TH_MONGO_PORT="40001",
        TH_BACKEND_PORT="40002",
        TH_FRONTEND_PORT="40003",
    )

    assert result.returncode == 0, result.stderr
    assert checkout.npx_env()["FRONTEND_PORT"] == "40003"
    assert checkout.npx_env()["BACKEND_URL"] == "https://127.0.0.1:40002"


@pytest.mark.parametrize("slotted", [True, False])
def test_containers_left_named_in_the_shell_are_not_the_drawn_stacks(tmp_path, slotted):
    checkout = Checkout(tmp_path, root=None if slotted else tmp_path / "checkout")
    named = {}
    if not slotted:
        named = {
            "COMPOSE_PROJECT_NAME": "named",
            "TH_MONGO_PORT": "40001",
            "TH_BACKEND_PORT": "40002",
            "TH_FRONTEND_PORT": "40003",
        }

    result = checkout.run(
        E2E_MONGO_CONTAINER="other-mongodb-1", E2E_BACKEND_CONTAINER="other-backend-1", **named
    )

    assert result.returncode == 0, result.stderr
    assert checkout.npx_env()["E2E_MONGO_CONTAINER"] == ""
    assert checkout.npx_env()["E2E_BACKEND_CONTAINER"] == ""


def test_primary_draws_the_default_stack_and_names_its_containers(tmp_path):
    checkout = Checkout(tmp_path, root=tmp_path / "checkout")

    result = checkout.run("--primary")

    assert result.returncode == 0, result.stderr
    assert checkout.npx_env() == {
        "PWD": f"{checkout.root}/front-end",
        "FRONTEND_PORT": "5173",
        "BACKEND_URL": "https://127.0.0.1:5001",
        "E2E_MONGO_CONTAINER": "conventioner-mongodb-1",
        "E2E_BACKEND_CONTAINER": "conventioner-backend-1",
    }


@pytest.mark.parametrize("slotted, args", [(False, []), (True, ["--primary"])])
def test_told_no_stack_it_refuses(tmp_path, slotted, args):
    checkout = Checkout(tmp_path, root=None if slotted else tmp_path / "checkout")

    result = checkout.run(*args)

    assert result.returncode == 2
    assert "refusing to guess which stack to draw" in result.stderr
    assert "~/agent-team/bin/team-stack env" in result.stderr
    assert checkout.calls("npx") == []
    assert checkout.calls("curl") == []


def test_with_no_stack_answering_it_names_how_to_start_one_and_starts_nothing(tmp_path):
    checkout = Checkout(tmp_path)

    result = checkout.run(FAKE_HEALTH="7")

    assert result.returncode != 0
    assert "~/agent-team/bin/team-stack up" in result.stderr
    assert "scripts/th-compose.sh up -d" in result.stderr
    assert "http://127.0.0.1:5203/api/healthz" in result.stderr
    assert checkout.calls("npx") == []
    assert checkout.calls("docker") == []
    assert checkout.calls("th-compose.sh") == []


@pytest.mark.parametrize("args", [(), ("--primary",)])
def test_it_starts_and_stops_no_stack(tmp_path, args):
    checkout = Checkout(tmp_path, root=tmp_path / "checkout" if args else None)

    result = checkout.run(*args)

    assert result.returncode == 0, result.stderr
    assert all(call.startswith("compose ps ") for call in checkout.calls("docker"))
    assert checkout.calls("th-compose.sh") == []


@pytest.mark.parametrize("system, machine", [("Darwin", "x86_64"), ("Linux", "aarch64")])
def test_off_linux_x64_it_refuses(tmp_path, system, machine):
    checkout = Checkout(tmp_path)

    result = checkout.run(FAKE_SYSTEM=system, FAKE_MACHINE=machine)

    assert result.returncode != 0
    assert (
        "The key screens' pictures are made and checked on Linux x64 alone; CI checks them."
        in result.stderr
    )
    assert checkout.calls("npx") == []
    assert checkout.calls("docker") == []


def picture(screen, width=1280):
    return f"{PICTURES}/{screen}-{width}.png"


@pytest.mark.parametrize("args", [(), ("--update-snapshots",)])
def test_a_failed_drawing_fails_the_command(tmp_path, args):
    checkout = Checkout(tmp_path)

    result = checkout.run(*args, FAKE_DRAW="1")

    assert result.returncode == 1


def test_a_remake_that_changes_no_picture_says_so_and_repeats_nothing(tmp_path):
    checkout = Checkout(tmp_path)

    result = checkout.run("--update-snapshots")

    assert result.returncode == 0, result.stderr
    assert "Every picture is the one already kept." in result.stdout
    assert checkout.calls("npx") == [f"{DRAW} --update-snapshots=changed"]


def test_a_remake_repeats_exactly_the_screens_whose_pictures_changed(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)
    changed = f"{picture('markets')} {picture('markets', 390)}"
    new = picture("market-overview", 390)

    result = checkout.run("--update-snapshots", FAKE_CHANGED=changed, FAKE_NEW=new)

    assert result.returncode == 0, result.stderr
    drawing, repeat = checkout.calls("npx")
    assert drawing == f"{DRAW} --update-snapshots=changed"
    assert repeat.startswith(f"{DRAW} ")
    assert " --repeat-each=20" in repeat
    assert "--update-snapshots" not in repeat
    assert screens_picked(repeat) == ["markets", "market-overview"]


def test_a_remake_ends_by_naming_each_changed_file_to_look_at(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)

    result = checkout.run(
        "--update-snapshots",
        FAKE_CHANGED=picture("markets"),
        FAKE_NEW=picture("sign-in", 390),
    )

    assert result.returncode == 0, result.stderr
    ending = result.stdout.split("Look at each of these before you commit it:")[1]
    assert ending.split() == [picture("markets"), picture("sign-in", 390)]


def reported_change():
    program = """
    import { pictureChanged } from './e2e/helpers/pictureChanged.ts';
    const size = { width: 1920, height: 1080 };
    const difference = { pixels: 12, expectedSize: size, actualSize: size };
    const box = { left: 1, top: 2, right: 3, bottom: 4 };
    console.log(pictureChanged('markets-1920.png', difference, box));
    """
    return subprocess.run(
        ["node", "--input-type=module", "-e", program],
        cwd=REPO / "front-end",
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    ).stdout.strip()


def test_a_picture_that_comes_and_goes_fails_the_remake(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)
    reported = f"Error: {reported_change()}"

    result = checkout.run(
        "--update-snapshots",
        FAKE_CHANGED=picture("markets"),
        FAKE_REPEAT="1",
        FAKE_REPEAT_OUTPUT=reported,
    )

    assert result.returncode == 1
    assert "differed between repeats" in result.stderr
    assert reported in result.stdout
    assert "Look at each" not in result.stdout


def test_a_repeat_that_fails_with_no_changed_picture_is_not_called_a_difference(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)
    reported = "Test timeout of 90000ms exceeded."

    result = checkout.run(
        "--update-snapshots",
        FAKE_CHANGED=picture("markets"),
        FAKE_REPEAT="1",
        FAKE_REPEAT_OUTPUT=reported,
    )

    assert result.returncode == 1
    assert "no picture was reported as changed" in result.stderr
    assert "differed between repeats" not in result.stderr
    assert reported in result.stdout
    assert "Look at each" not in result.stdout


def test_a_remake_of_named_screens_repeats_every_screen_whose_picture_differs(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)

    result = checkout.run(
        "--update-snapshots",
        "--screen",
        "sign-in",
        FAKE_CHANGED=f"{picture('markets')} {picture('sign-in')}",
    )

    assert result.returncode == 0, result.stderr
    drawing, repeat = checkout.calls("npx")
    assert screens_picked(drawing) == ["sign-in"]
    assert screens_picked(repeat) == ["sign-in", "markets"]
    ending = result.stdout.split("Look at each of these before you commit it:")[1]
    assert ending.split() == [picture("markets"), picture("sign-in")]


def test_a_remake_reads_what_differs_from_the_commit_in_its_pictures_and_pin(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)
    (checkout.root.parent / "bin" / "git").unlink()

    def write(path, content):
        target = checkout.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)

    def git(*args):
        subprocess.run(
            ["git", "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", *args],
            cwd=checkout.root,
            env=clean_env(**OWN_GIT),
            check=True,
            capture_output=True,
        )

    write(".gitignore", "*-actual.png\n")
    for screen in ("sign-in", "markets", "all-markets"):
        write(picture(screen), "kept")
    write("notes.txt", "kept")
    git("init", "-q")
    git("add", ".gitignore", "notes.txt", PICTURES, PIN)
    git("commit", "-q", "-m", "fixture")
    write(picture("markets"), "drawn again")
    git("add", picture("markets"))
    (checkout.root / picture("all-markets")).unlink()
    write(picture("market-overview"), "new")
    write(picture("sign-in").replace(".png", "-actual.png"), "a failed run's")
    write("notes.txt", "edited")
    write(PIN, (checkout.root / PIN).read_text() + "\n")

    result = checkout.run("--update-snapshots", **OWN_GIT)

    assert result.returncode == 0, result.stderr
    _, repeat = checkout.calls("npx")
    assert screens_picked(repeat) == ["markets", "all-markets", "market-overview"]
    ending = result.stdout.split("Look at each of these before you commit it:")[1]
    assert sorted(ending.split()) == sorted(
        [PIN, picture("all-markets"), picture("markets"), picture("market-overview")]
    )


def test_a_remake_that_moves_only_the_pin_still_asks_for_a_look_at_it(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.installs_playwright("9.8.7")

    result = checkout.run("--update-snapshots", FAKE_DIGEST=NEW_DIGEST, FAKE_CHANGED=PIN)

    assert result.returncode == 0, result.stderr
    assert "Every picture is the one already kept." in result.stdout
    ending = result.stdout.split("Look at each of these before you commit it:")[1]
    assert ending.split() == [PIN]
    assert len(checkout.calls("npx")) == 1


def test_a_moved_pin_is_put_back_when_the_pictures_are_not_drawn(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.installs_playwright("9.8.7")
    pinned = (checkout.root / PIN).read_text()

    result = checkout.run("--update-snapshots", FAKE_DIGEST=NEW_DIGEST, FAKE_DRAW="1")

    assert result.returncode == 1
    assert len(checkout.calls("npx")) == 1
    assert (checkout.root / PIN).read_text() == pinned


def test_a_moved_pin_stays_with_pictures_drawn_but_not_holding(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.lists_screens(*SCREENS)
    checkout.installs_playwright("9.8.7")

    result = checkout.run(
        "--update-snapshots",
        FAKE_DIGEST=NEW_DIGEST,
        FAKE_CHANGED=picture("markets"),
        FAKE_REPEAT="1",
    )

    assert result.returncode == 1
    assert checkout.pin() == {"playwright": "9.8.7", "digest": NEW_DIGEST}


def test_a_moved_playwright_pins_its_browser_and_draws_every_screen(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.installs_playwright("9.8.7")

    result = checkout.run("--update-snapshots", FAKE_DIGEST=NEW_DIGEST)

    assert result.returncode == 0, result.stderr
    image = "mcr.microsoft.com/playwright:v9.8.7-noble"
    assert checkout.calls("docker")[0] == f"pull {image}"
    assert checkout.calls("docker")[1].endswith(f" {image}")
    assert (checkout.root / PIN).read_text() == (
        f'{{\n  "playwright": "9.8.7",\n  "digest": "{NEW_DIGEST}"\n}}\n'
    )
    assert checkout.calls("npx") == [f"{DRAW} --update-snapshots=changed"]


@pytest.mark.parametrize(
    "args, env",
    [
        (("--update-snapshots", "--screen", "sign-in"), {"FAKE_DIGEST": NEW_DIGEST}),
        (("--update-snapshots",), {"FAKE_DIGEST": NEW_DIGEST, "FAKE_HEALTH": "7"}),
        (("--update-snapshots",), {"FAKE_DIGEST": ""}),
    ],
)
def test_a_refused_remake_leaves_the_pin_and_draws_nothing(tmp_path, args, env):
    checkout = Checkout(tmp_path)
    checkout.installs_playwright("9.8.7")
    pinned = (checkout.root / PIN).read_text()

    result = checkout.run(*args, **env)

    assert result.returncode != 0
    assert (checkout.root / PIN).read_text() == pinned
    assert checkout.calls("npx") == []


def test_a_plain_check_leaves_a_moved_pin_to_the_spec(tmp_path):
    checkout = Checkout(tmp_path)
    checkout.installs_playwright("9.8.7")
    pinned = (checkout.root / PIN).read_text()

    result = checkout.run()

    assert result.returncode == 0, result.stderr
    assert (checkout.root / PIN).read_text() == pinned
    assert checkout.calls("docker") == []


@pytest.mark.parametrize("failing", ["diff", "ls-files"])
def test_a_remake_that_cannot_ask_git_what_changed_fails(tmp_path, failing):
    checkout = Checkout(tmp_path)

    result = checkout.run("--update-snapshots", FAKE_GIT_FAILS=failing)

    assert result.returncode != 0
    assert "Every picture is the one already kept." not in result.stdout


def test_a_list_of_screens_that_node_cannot_read_stops_the_command(tmp_path):
    checkout = Checkout(tmp_path)
    (checkout.root / SCREEN_LIST).write_text("export const keyScreens = [\n")

    result = checkout.run()

    assert result.returncode != 0
    assert checkout.calls("npx") == []

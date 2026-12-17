#!/usr/bin/env python3
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

import github_runs

OWN_ADDRESS = re.compile(r"^https://[a-z0-9-]+\.vercel\.app$")
EXCERPT = 200
CURL_FLAGS = ["-sS", "--max-time", "20"]
CLI_TIMEOUT = 180


class NoCommit:
    pass


NO_COMMIT = NoCommit()


@dataclass
class Answer:
    status: Optional[int] = None
    headers: Dict[str, str] = field(default_factory=dict)
    body: bytes = b""

    @property
    def said(self) -> str:
        return "no answer" if self.status is None else str(self.status)

    def excerpt(self) -> str:
        text = " ".join(self.body.decode("utf-8", errors="replace").split())
        return text[:EXCERPT]

    def described(self) -> str:
        return "no answer" if self.status is None else f"{self.status}: {self.excerpt()}"

    def json(self) -> Optional[dict]:
        if self.status != 200:
            return None
        try:
            data = json.loads(self.body)
        except ValueError:
            return None
        return data if isinstance(data, dict) and "commit" in data else None


@dataclass(frozen=True)
class Project:
    name: str
    path: str
    serving: Callable[[dict], bool]
    headers: Tuple[str, ...]
    page: Optional[str] = None
    says: Callable[[dict], List[str]] = lambda data: []


def said(data: dict, key: str) -> str:
    return " ".join(json.dumps(data[key]).split())[:EXCERPT] if key in data else "absent"


def deployed_with_the_hatch_off(data: dict) -> List[str]:
    failures = []
    if data.get("localDev", None) is not False:
        failures.append(f"runs with ALLOW_INSECURE_LOCAL_DEV on (/healthz says localDev is {said(data, 'localDev')}).")
    if data.get("deployed", None) is not True:
        failures.append(
            f"does not see that it is deployed (/healthz says deployed is {said(data, 'deployed')}), so its refusal of "
            'local-development switches is not armed. Tick "Enable access to System Environment Variables" in the '
            "back-end project's Environment Variables settings on Vercel, then deploy again."
        )
    return failures


PROJECTS = {
    "backend": Project(
        name="back end",
        path="/healthz",
        serving=lambda data: data.get("status") == "ok",
        headers=("x-content-type-options", "referrer-policy", "strict-transport-security"),
        says=deployed_with_the_hatch_off,
    ),
    "frontend": Project(
        name="front end",
        path="/version.json",
        serving=lambda data: True,
        headers=(
            "content-security-policy",
            "x-content-type-options",
            "referrer-policy",
            "x-frame-options",
            "strict-transport-security",
        ),
        page="/markets",
    ),
}


def say(line: str) -> None:
    print(line, flush=True)


def refuse(sentence: str) -> int:
    say(f"::error::{sentence}")
    return 1


def short(sha: str) -> str:
    return sha[:12]


def shown(commit) -> str:
    if commit is None:
        return "null"
    text = commit if isinstance(commit, str) else json.dumps(commit)
    return " ".join(text.split())[:EXCERPT]


def read_answer(headers_file: Path, body_file: Path) -> Answer:
    try:
        text = headers_file.read_text("latin-1")
    except OSError:
        return Answer()
    status, headers = None, {}
    for line in text.splitlines():
        if line.startswith("HTTP/"):
            parts = line.split()
            status = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None
            headers = {}
        elif ":" in line:
            name, value = line.split(":", 1)
            headers[name.strip().lower()] = value.strip()
    if status is None:
        return Answer()
    body = body_file.read_bytes() if body_file.exists() else b""
    return Answer(status, headers, body)


def fetch_plain(url: str) -> Answer:
    with tempfile.TemporaryDirectory() as scratch:
        headers_file, body_file = Path(scratch, "headers"), Path(scratch, "body")
        subprocess.run(
            ["curl", *CURL_FLAGS, "-D", str(headers_file), "-o", str(body_file), url],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return read_answer(headers_file, body_file)


UNSAFE_LINE = re.compile(r"bypass|header|authorization|executing", re.IGNORECASE)
OPAQUE = re.compile(r"[A-Za-z0-9_]{20,}")
ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
REASON_LINES = 5


def cli_reason(stderr_file: Path, secrets: List[str]) -> List[str]:
    try:
        text = stderr_file.read_text("utf-8", errors="replace")
    except OSError:
        return []
    lines = []
    for raw in text.splitlines():
        line = " ".join("".join(c for c in ANSI.sub("", raw) if c.isprintable() or c.isspace()).split())
        if not line or UNSAFE_LINE.search(line):
            continue
        for secret in secrets:
            line = line.replace(secret, "***")
        lines.append(OPAQUE.sub("***", line)[:EXCERPT])
    return lines[-REASON_LINES:]


def vercel_fetch(cli: str, token: str) -> Callable[[str], Answer]:
    secrets = [value for value in (token, os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET")) if value]

    def fetch(url: str) -> Answer:
        with tempfile.TemporaryDirectory() as scratch:
            headers_file, body_file, stderr_file = Path(scratch, "headers"), Path(scratch, "body"), Path(scratch, "stderr")
            command = ["npx", "--yes", cli, "curl", url, "--yes",
                       "--", *CURL_FLAGS, "-D", str(headers_file), "-o", str(body_file)]
            with open(stderr_file, "wb") as stderr:
                try:
                    code = subprocess.run(
                        command,
                        env={**os.environ, "VERCEL_TOKEN": token},
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=stderr,
                        timeout=CLI_TIMEOUT,
                    ).returncode
                except subprocess.TimeoutExpired:
                    code = None
            if code == 0:
                return read_answer(headers_file, body_file)
            say(f"vercel curl did not finish within {CLI_TIMEOUT}s" if code is None else f"vercel curl exited {code}")
            for line in cli_reason(stderr_file, secrets):
                say(f"vercel curl: {line}")
            return Answer()

    return fetch


def wait(deadline: float, interval: float) -> bool:
    left = deadline - time.monotonic()
    if left <= 0:
        return False
    time.sleep(min(interval, left))
    return True


def seconds(value: float) -> str:
    return f"{value:g}s"


def prove_own(project: Project, address: str, sha: str, fetch, timeout: float, interval: float):
    staged = f"The staged {project.name} at {address}"
    deadline = time.monotonic() + timeout
    while True:
        answer = fetch(address + project.path)
        if answer.status is not None and 400 <= answer.status < 500:
            return refuse(f"{staged} answered {answer.status} ({answer.excerpt()}).")
        if answer.status is not None and answer.status < 500:
            data = answer.json()
            if data is None:
                return refuse(f"{staged} does not report its commit ({answer.described()}).")
            if data["commit"] != sha:
                return refuse(f"{staged} reports commit {shown(data['commit'])}, not {short(sha)}: it is not this build.")
            if project.serving(data):
                return answer
        if not wait(deadline, interval):
            return refuse(f"{staged} did not serve within {seconds(timeout)}; last answer: {answer.described()}.")
        say(f"{staged} answered {answer.said}, trying again")


def prove_domain(project: Project, address: str, host: str, sha: str, fetch, timeout: float, interval: float):
    deadline = time.monotonic() + timeout
    seen = NO_COMMIT
    while True:
        answer = fetch(address + project.path)
        data = answer.json()
        if data is not None:
            seen = data["commit"]
            if data["commit"] == sha and project.serving(data):
                return answer
        if not wait(deadline, interval):
            last = "none" if seen is NO_COMMIT else shown(seen)
            return refuse(
                f"{host} still served commit {last} after {seconds(timeout)}, not {short(sha)}; last answer: {answer.said}."
            )
        serves = shown(data["commit"]) if data is not None and data["commit"] != sha else answer.said
        say(f"{host} serves {serves}, waiting for {short(sha)}")


def check(project: Project, address: str, host: str, answer: Answer, fetch) -> List[str]:
    failures = [f"{host} {sentence}" for sentence in project.says(answer.json())]
    if project.page is not None:
        answer = fetch(address + project.page)
        if answer.status != 200 or b'<div id="app">' not in answer.body:
            failures.append(f"{host} serves no app at {project.page} ({answer.said})")
        if answer.status is None:
            return failures
    for name in project.headers:
        if name not in answer.headers:
            failures.append(f"{host} sends no {name}")
    return failures


def green(sha: str, api: str, repository: str, token: str) -> int:
    newest, reason = github_runs.newest_run(sha, "main", api, repository, token)
    if reason is not None:
        return refuse(f"Could not read the Test runs for {short(sha)} from GitHub ({reason}), so nothing was deployed.")
    if newest is None:
        return refuse(f"No Test run on main at {short(sha)}. Deploy only a commit on main whose Test run has passed.")
    url = newest.get("html_url")
    if newest["status"] != "completed":
        return refuse(f"Test is still running on main at {short(sha)} ({url}). Run Deploy again once it has passed.")
    if newest["conclusion"] != "success":
        return refuse(
            f"Test {newest['conclusion']} on main at {short(sha)} ({url}). Deploy only a commit whose Test run has passed."
        )
    say(f"Test passed on main at {short(sha)}: {url}")
    return 0


def duration(text: str) -> float:
    value = float(text)
    if not value > 0:
        raise argparse.ArgumentTypeError("must be a number of seconds above 0")
    return value


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(description="The Deploy workflow's checks (scripts/deploy_proof.py).")
    commands = root.add_subparsers(dest="command", required=True)

    green_command = commands.add_parser("green", help="whether the Test workflow passed on main at a commit")
    green_command.add_argument("--commit", required=True)

    prove_command = commands.add_parser("prove", help="whether an address serves a commit, then its checks")
    prove_command.add_argument("--project", required=True, choices=sorted(PROJECTS))
    prove_command.add_argument("--url", required=True)
    prove_command.add_argument("--commit", required=True)
    where = prove_command.add_mutually_exclusive_group(required=True)
    where.add_argument("--own", action="store_true", help="a staged deployment's https://<name>.vercel.app address")
    where.add_argument("--domain", action="store_true", help="a production domain")
    prove_command.add_argument("--timeout", type=duration)
    prove_command.add_argument("--interval", type=duration)
    return root


def required(command: argparse.ArgumentParser, name: str) -> str:
    value = os.environ.get(name, "")
    if not value:
        command.error(f"{name} is not set")
    return value


def main(argv: Optional[List[str]] = None) -> int:
    root = parser()
    args = root.parse_args(argv)
    if args.command == "green":
        repository = required(root, "GITHUB_REPOSITORY")
        token = required(root, "GITHUB_TOKEN")
        api = os.environ.get("GITHUB_API_URL") or "https://api.github.com"
        return green(args.commit, api, repository, token)

    project = PROJECTS[args.project]
    if args.own:
        if not OWN_ADDRESS.match(args.url):
            root.error(f"--own takes a deployment's generated https://<name>.vercel.app address, not {args.url}")
        fetch = vercel_fetch(required(root, "VERCEL_CLI"), required(root, "VERCEL_TOKEN"))
        address = args.url
    else:
        fetch = fetch_plain
        address = args.url.rstrip("/")
    host = urllib.parse.urlsplit(address).netloc or address
    timeout = args.timeout or (120 if args.own else 300)
    interval = args.interval or (10 if args.own else 5)

    if args.own:
        proven = prove_own(project, address, args.commit, fetch, timeout, interval)
    else:
        proven = prove_domain(project, address, host, args.commit, fetch, timeout, interval)
    if isinstance(proven, int):
        return proven
    failures = check(project, address, host, proven, fetch)
    for failure in failures:
        refuse(failure)
    if failures:
        return 1
    say(f"{host} serves {short(args.commit)} and its checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())

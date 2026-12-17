#!/usr/bin/env python3
import argparse
import os
import re
import sys
from typing import List, Optional, Tuple

import github_runs

FULL_SHA = re.compile(r"^[0-9a-f]{40}$")
SHOWN = 80
JOB_PASSED = {"success", "skipped"}
MAPPERS = {"schedule", "workflow_dispatch"}


def short(sha: str) -> str:
    return sha[:12]


def say(word: str, sentence: str) -> int:
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as out:
            out.write(f"{sentence}\n")
    print(sentence, file=sys.stderr, flush=True)
    print(word, flush=True)
    return 0


def queue_run(runs: list) -> Optional[dict]:
    newest = max((run for run in runs if run["event"] == "merge_group"), key=lambda run: run["run_number"], default=None)
    if newest is None:
        return None
    facts = {key: newest[key] for key in ("status", "conclusion", "html_url")}
    if not isinstance(facts["status"], str) or not isinstance(facts["html_url"], str):
        raise TypeError("run")
    if facts["status"] != "completed":
        facts["id"] = newest["id"]
        if not isinstance(facts["id"], int):
            raise TypeError("id")
    return facts


def every_job_passed(data) -> bool:
    listed, total = data["jobs"], data["total_count"]
    if not isinstance(listed, list) or not isinstance(total, int):
        raise TypeError("jobs")
    ended = [(job["status"], job["conclusion"]) for job in listed]
    whole = bool(listed) and total <= len(listed)
    return whole and all(status == "completed" and conclusion in JOB_PASSED for status, conclusion in ended)


def queue_passed(sha: str, api: str, repository: str, token: str) -> Tuple[Optional[str], Optional[dict], Optional[str]]:
    runs, reason = github_runs.dev_runs(sha, api, repository, token)
    if reason is not None:
        return None, None, reason
    try:
        run = queue_run(runs)
    except github_runs.UNREADABLE as error:
        return None, None, type(error).__name__
    if run is None:
        return None, None, None
    if run["status"] == "completed":
        return ("passed" if run["conclusion"] == "success" else "ended"), run, None
    passed, reason = github_runs.read(
        api, f"/repos/{repository}/actions/runs/{run['id']}/jobs", token, every_job_passed,
        {"filter": "latest", "per_page": 100},
    )
    if reason is not None:
        return None, None, reason
    return ("passed" if passed else "going"), run, None


def on_push(sha: str, api: str, repository: str, token: str) -> int:
    verdict, run, reason = queue_passed(sha, api, repository, token)
    if reason is not None:
        return say(
            "full",
            f"Could not read the merge queue's Test run for {short(sha)} from GitHub ({reason}),"
            " so this push runs the whole suite.",
        )
    if run is None:
        return say("full", f"No merge queue Test run on {short(sha)}, so this push runs the whole suite.")
    url = run["html_url"]
    if verdict == "passed":
        return say("warm", f"The merge queue's Test run passed on {short(sha)} ({url}), so this push only warms the caches.")
    if verdict == "ended":
        return say(
            "full",
            f"The merge queue's Test run on {short(sha)} ended {run['conclusion']} ({url}), so this push runs the whole suite.",
        )
    return say(
        "full", f"The merge queue's Test run on {short(sha)} has not passed yet ({url}), so this push runs the whole suite."
    )


def map_run(sha: str):
    def parse(data):
        listed = data["artifacts"]
        if not isinstance(listed, list):
            raise TypeError("artifacts")
        for item in listed:
            if item["name"] != "test-map":
                continue
            expired, made_by = item["expired"], item["workflow_run"]
            if (
                not isinstance(expired, bool)
                or not isinstance(made_by["id"], int)
                or not isinstance(made_by["head_branch"], str)
            ):
                raise TypeError("artifact")
            if not expired and made_by["head_sha"] == sha and made_by["head_branch"] == "dev":
                return made_by["id"]
        return None

    return parse


def on_map(sha: str, api: str, server: str, repository: str, token: str) -> int:
    run_id, reason = github_runs.read(
        api, f"/repos/{repository}/actions/artifacts", token, map_run(sha), {"name": "test-map", "per_page": 100}
    )
    if reason is not None:
        return say("map", f"Could not read the test maps from GitHub ({reason}), so this run records one.")
    if run_id is None:
        return say("map", f"No test map has been made at {short(sha)}, so this run records one.")
    link = f"{server.rstrip('/')}/{repository}/actions/runs/{run_id}"
    return say("none", f"A test map was already made at {short(sha)} ({link}), so this run makes none.")


def required(command: argparse.ArgumentParser, name: str) -> str:
    value = os.environ.get(name, "")
    if not value:
        command.error(f"{name} is not set")
    return value


def main(argv: Optional[List[str]] = None) -> int:
    root = argparse.ArgumentParser(description="Which suite a Test run runs (scripts/ci_suite.py).")
    root.add_argument("--event", required=True, help="the run's github.event_name")
    root.add_argument("--commit", required=True, help="the full 40-character sha the run tests")
    args = root.parse_args(argv)
    sha = args.commit.lower()
    if not FULL_SHA.match(sha):
        root.error(f"--commit takes a commit's full 40-character sha, not {args.commit[:SHOWN]}")
    repository = required(root, "GITHUB_REPOSITORY")
    token = required(root, "GITHUB_TOKEN")
    api = os.environ.get("GITHUB_API_URL") or "https://api.github.com"
    if args.event == "push":
        return on_push(sha, api, repository, token)
    if args.event in MAPPERS:
        server = os.environ.get("GITHUB_SERVER_URL") or "https://github.com"
        return on_map(sha, api, server, repository, token)
    return say("full", f"A {args.event[:SHOWN]} run runs the whole suite.")


if __name__ == "__main__":
    sys.exit(main())

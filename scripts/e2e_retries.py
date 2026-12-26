#!/usr/bin/env python3
import argparse
import json
import os
import re
import sys
from typing import Dict, List, Optional, Tuple

import github_runs

DEFAULT_RUNS = 20
STOPS = {
    "403": "GitHub answered 403, its rate limit or a token that may not read Actions",
    "429": "GitHub answered 429, its rate limit",
}
PER_PAGE = 100
MAX_PAGES = 10
RESULTS = "results.json"
SHARD_ARTIFACT = re.compile(r"^e2e-results-shard-\d+$")
PLAYWRIGHT_TITLE_JOIN = " › "
ON_DEV = {"push": "push to dev", "schedule": "nightly", "workflow_dispatch": "by hand"}
QUEUE_PR = re.compile(r"/pr-(\d+)-")
HEADING = "### E2E tests that passed only on a retry"


def on_dev(run: dict) -> bool:
    if run["status"] != "completed":
        return False
    if run["event"] in ON_DEV:
        return run["head_branch"] == "dev"
    if run["event"] == "merge_group":
        if not isinstance(run["head_branch"], str):
            raise TypeError("head_branch")
        return run["head_branch"].startswith(github_runs.DEV_QUEUE)
    return False


def kind(run: dict) -> str:
    if run["event"] == "merge_group":
        pr = QUEUE_PR.search(run["head_branch"])
        return f"merge queue, PR {pr.group(1)}" if pr else "merge queue"
    return ON_DEV[run["event"]]


def link(run: dict) -> str:
    return f"[{kind(run)}]({run['html_url']})"


def runs_on_dev(api: str, repository: str, token: str):
    seen = set()
    for page in range(1, MAX_PAGES + 1):

        def parse(data):
            listed = data["workflow_runs"]
            if not isinstance(listed, list):
                raise TypeError("workflow_runs")
            return listed, [run for run in listed if on_dev(run)]

        answer, reason = github_runs.read(
            api,
            f"/repos/{repository}/actions/workflows/test.yml/runs",
            token,
            parse,
            {"status": "completed", "per_page": PER_PAGE, "page": page},
        )
        if reason:
            yield None, reason, page
            return
        listed, kept = answer
        for run in kept:
            if run["id"] in seen:
                continue
            seen.add(run["id"])
            yield run, None, page
        if len(listed) < PER_PAGE:
            return


def shard_artifacts(api: str, repository: str, run: dict, token: str) -> Tuple[Optional[list], Optional[str]]:
    def parse(data):
        found = [
            artifact for artifact in data["artifacts"]
            if SHARD_ARTIFACT.match(artifact["name"]) and not artifact["expired"]
        ]
        if any(not isinstance(artifact["id"], int) for artifact in found):
            raise TypeError("id")
        return sorted(found, key=lambda artifact: artifact["name"])

    return github_runs.read(
        api, f"/repos/{repository}/actions/runs/{run['id']}/artifacts", token, parse, {"per_page": PER_PAGE}
    )


def retried(report: dict) -> List[Tuple[str, str]]:
    found = []

    def walk(suite: dict, file: str, titles: List[str]) -> None:
        for spec in suite.get("specs", []):
            if any(test.get("status") == "flaky" for test in spec.get("tests", [])):
                found.append((file, PLAYWRIGHT_TITLE_JOIN.join([*titles, spec["title"]])))
        for inner in suite.get("suites", []):
            walk(inner, file, [*titles, inner["title"]])

    for suite in report.get("suites", []):
        walk(suite, suite["file"], [])
    return found


def cell(text: str) -> str:
    return text.replace("|", "\\|")


def plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def render(
    asked: int,
    read: List[dict],
    tests: Dict[Tuple[str, str], List[dict]],
    unread: List[Tuple[dict, List[str]]],
    stopped: Optional[str],
) -> str:
    lines = [HEADING, ""]
    if not read and stopped:
        lines.append(f"Stopped at {stopped}, before any Test run that ran the e2e shards was read.")
    elif not read:
        lines.append("No Test run on `dev` or its merge queue that GitHub still lists ran the e2e shards.")
    else:
        dates = sorted(run["created_at"][:10] for run in read)
        counted = plural(len(read), "Test run", "Test runs")
        found = (
            f"{plural(len(tests), 'test', 'tests')} passed only on a retry, in "
            f"{len({run['id'] for runs in tests.values() for run in runs})} of them."
            if tests else "no test passed only on a retry."
        )
        lines.append(
            f"The last {counted} on `dev` and its merge queue that ran the e2e shards, "
            f"{dates[0]} to {dates[-1]}: {found}"
        )
        if len(read) < asked and not stopped:
            verb = "was" if len(read) == 1 else "were"
            lines.append(f"Only {len(read)} of the {asked} asked for {verb} found.")
        if tests:
            lines += ["", "| Spec file | Test | Runs | Which |", "| --- | --- | --- | --- |"]
            order = sorted(tests, key=lambda key: (-len(tests[key]), key))
            for file, title in order:
                runs = tests[(file, title)]
                lines.append(f"| `{cell(file)}` | {cell(title)} | {len(runs)} | {', '.join(link(run) for run in runs)} |")
    if unread:
        named = "; ".join(f"{link(run)}, {', '.join(parts)}" for run, parts in unread)
        lines += ["", f"Not wholly read, so a test may be missing: {named}."]
    if stopped and read:
        lines += ["", f"Stopped at {stopped}, so the report holds only the runs before it."]
    return "\n".join(lines) + "\n"


def report(asked: int, api: str, repository: str, token: str) -> Tuple[Optional[str], Optional[str]]:
    read: List[dict] = []
    tests: Dict[Tuple[str, str], List[dict]] = {}
    unread: List[Tuple[dict, List[str]]] = []
    stopped = None
    for run, reason, page in runs_on_dev(api, repository, token):
        if reason:
            if page > 1 and reason in STOPS:
                stopped = f"page {page} of GitHub's list of runs: {STOPS[reason]}"
                break
            return None, reason
        artifacts, reason = shard_artifacts(api, repository, run, token)
        if reason in STOPS:
            stopped = f"{link(run)}: {STOPS[reason]}"
            break
        if reason:
            unread.append((run, [f"its artifacts ({reason})"]))
            continue
        if not artifacts:
            continue
        missed = []
        found: List[Tuple[str, str]] = []
        for artifact in artifacts:
            data, reason = github_runs.artifact_file(api, repository, artifact["id"], RESULTS, token)
            if reason in STOPS:
                break
            if reason is None:
                try:
                    found += retried(json.loads(data))
                except (ValueError, KeyError, TypeError, AttributeError) as error:
                    reason = type(error).__name__
            if reason:
                missed.append(f"`{artifact['name']}` ({reason})")
        if reason in STOPS:
            stopped = f"{link(run)}: {STOPS[reason]}"
            break
        for key in found:
            if run not in tests.setdefault(key, []):
                tests[key].append(run)
        if missed:
            unread.append((run, missed))
        read.append(run)
        if len(read) == asked:
            break
    return render(asked, read, tests, unread, stopped), None


def whole_number(text: str) -> int:
    if not re.fullmatch(r"[0-9]+", text) or int(text) < 1:
        raise argparse.ArgumentTypeError(f"a whole number of at least 1, not {text!r}")
    return int(text)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="The e2e tests that passed only on a retry over dev's last Test runs.")
    parser.add_argument("--runs", type=whole_number, default=DEFAULT_RUNS, help=f"how many runs that ran the shards (default {DEFAULT_RUNS})")
    args = parser.parse_args(argv)
    for name in ("GITHUB_REPOSITORY", "GITHUB_TOKEN"):
        if not os.environ.get(name):
            parser.error(f"{name} is not set")
    api = os.environ.get("GITHUB_API_URL", "https://api.github.com")
    text, reason = report(args.runs, api, os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_TOKEN"])
    if reason:
        text = f"GitHub's list of the Test runs could not be read ({reason}).\n"
        print(text, end="", file=sys.stderr, flush=True)
    else:
        print(text, end="", flush=True)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as out:
            out.write(text)
    return 1 if reason else 0


if __name__ == "__main__":
    sys.exit(main())

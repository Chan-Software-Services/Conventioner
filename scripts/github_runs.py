import http.client
import io
import json
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from typing import Any, Callable, Optional, Tuple

TIMEOUT = 30

UNREADABLE = (OSError, http.client.HTTPException, ValueError, KeyError, TypeError, zipfile.BadZipFile)


class _TokenStaysOnTheHost(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        follow = super().redirect_request(req, fp, code, msg, headers, newurl)
        if follow is not None and urllib.parse.urlsplit(newurl).netloc != urllib.parse.urlsplit(req.full_url).netloc:
            follow.remove_header("Authorization")
        return follow


_OPENER = urllib.request.build_opener(_TokenStaysOnTheHost)


def read(
    api: str,
    path: str,
    token: str,
    parse: Callable[[Any], Any] = lambda data: data,
    query=None,
    body: Callable[[bytes], Any] = json.loads,
):
    address = f"{api.rstrip('/')}{path}"
    if query:
        address += "?" + urllib.parse.urlencode(query)
    request = urllib.request.Request(
        address,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with _OPENER.open(request, timeout=TIMEOUT) as response:
            return parse(body(response.read())), None
    except urllib.error.HTTPError as error:
        error.close()
        host = urllib.parse.urlsplit(error.filename or address).netloc
        if host != urllib.parse.urlsplit(address).netloc:
            return None, f"{error.code} from {host}"
        return None, str(error.code)
    except UNREADABLE as error:
        return None, type(error).__name__


def newest_run(sha: str, branch: str, api: str, repository: str, token: str) -> Tuple[Optional[dict], Optional[str]]:
    def newest(data):
        runs = [
            run for run in data["workflow_runs"]
            if run["head_sha"] == sha and run["event"] == "push" and run["head_branch"] == branch
        ]
        return max(runs, key=lambda run: run["run_number"], default=None)

    query = {"head_sha": sha, "event": "push", "branch": branch, "per_page": 100}
    return read(api, f"/repos/{repository}/actions/workflows/test.yml/runs", token, newest, query)


DEV_QUEUE = "gh-readonly-queue/dev/"


def dev_runs(sha: str, api: str, repository: str, token: str) -> Tuple[Optional[list], Optional[str]]:
    def judged_as_dev(run):
        if run["head_sha"] != sha:
            return False
        if run["event"] == "push":
            return run["head_branch"] == "dev"
        if run["event"] == "merge_group":
            if not isinstance(run["head_branch"], str):
                raise TypeError("head_branch")
            return run["head_branch"].startswith(DEV_QUEUE)
        return False

    def kept(data):
        counted = [run for run in data["workflow_runs"] if judged_as_dev(run)]
        if any(not isinstance(run["run_number"], int) for run in counted):
            raise TypeError("run_number")
        return counted

    query = {"head_sha": sha, "per_page": 100}
    return read(api, f"/repos/{repository}/actions/workflows/test.yml/runs", token, kept, query)


def artifact_file(api: str, repository: str, artifact_id: int, name: str, token: str) -> Tuple[Optional[bytes], Optional[str]]:
    def member(data: bytes) -> bytes:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return archive.read(name)

    return read(api, f"/repos/{repository}/actions/artifacts/{artifact_id}/zip", token, body=member)

#!/usr/bin/env python3
"""Check Conventioner's knowledge graph: the Markdown nodes under docs/ and the links between them.

    python scripts/knowledge_graph.py check
    python scripts/knowledge_graph.py drift --base REF [--head REF]
    python scripts/knowledge_graph.py records [PATH...] [--base REF]
    python scripts/knowledge_graph.py trailers (--message-file FILE | --base REF [--head REF])
    python scripts/knowledge_graph.py stale [--days N]
    python scripts/knowledge_graph.py ids

`docs/README.md` states the graph's contract; this script is its enforcement. One parser reads the
tracked files, their frontmatter, links, headings and the symbols nodes describe, and the
commands read what it built. Standard library only, Python 3.11+.
"""

import argparse
import ast
import datetime
import os
import posixpath
import re
import subprocess
import sys
from collections import Counter
from dataclasses import dataclass, field
from urllib.parse import unquote

# ── The contract ─────────────────────────────────────────────────────────────

KEYS = ("layer", "kind", "describes", "sources", "status")
# A key the contract once had: refused by its own message, not as an unknown key, so a branch cut
# before the change is told what to do.
REMOVED_KEYS = ("verified",)
LIST_KEYS = {"describes", "sources"}

LAYER_OF = {
    "concept": "business",
    "flow": "business",
    "rule": "business",
    "intent": "business",
    "module": "implementation",
    "data": "implementation",
    "convention": "implementation",
    "adr": "implementation",
    "runbook": "implementation",
    "testing": "implementation",
    "record": "implementation",
}

REQUIRED, OPTIONAL, FORBIDDEN = "required", "optional", "forbidden"


def _rules(describes, status):
    return {"describes": describes, "status": status}


KEY_RULES = {
    "concept": _rules(FORBIDDEN, FORBIDDEN),
    "intent": _rules(FORBIDDEN, FORBIDDEN),
    "flow": _rules(OPTIONAL, FORBIDDEN),
    "rule": _rules(OPTIONAL, FORBIDDEN),
    "module": _rules(REQUIRED, FORBIDDEN),
    "data": _rules(REQUIRED, FORBIDDEN),
    "convention": _rules(REQUIRED, FORBIDDEN),
    "testing": _rules(REQUIRED, FORBIDDEN),
    "runbook": _rules(OPTIONAL, FORBIDDEN),
    "adr": _rules(OPTIONAL, REQUIRED),
    "record": _rules(FORBIDDEN, FORBIDDEN),
}

GRAPH_FOLDERS = {
    "docs/business/concepts": "concept",
    "docs/business/flows": "flow",
    "docs/business/rules": "rule",
    "docs/business/intents": "intent",
    "docs/implementation/modules": "module",
    "docs/implementation/data": "data",
    "docs/implementation/conventions": "convention",
    "docs/implementation/testing": "testing",
    "docs/records": "record",
    "docs/adr": "adr",
}
LAYER_FOLDERS = ("docs/business", "docs/implementation")
ENTRY_HUB = "docs/README.md"
HUBS = {ENTRY_HUB, "CONTEXT.md", "docs/USER_FLOWS.md"} | {f"{d}/README.md" for d in GRAPH_FOLDERS}
STARTS = ("README.md", "AGENTS.md")
SKIPPED_FILES = {"CHANGELOG.md"}
# Files whose front matter is another format's (DESIGN.md's tokens): their links are checked, their
# front matter never read as a node's.
FOREIGN_FRONTMATTER = {"DESIGN.md"}
SCRATCH = ".scratch/"

KEBAB = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*\.md$")
ADR_NAME = re.compile(r"^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$")
ADR_STATUS = re.compile(r"^(?:proposed|accepted|superseded by \d{4})$")
SOURCE = re.compile(
    r"^(?:E\d{2}(?:/F\d{2}(?:/S\d{2})?)?"
    r"|wayfinding/[a-z0-9]+(?:-[a-z0-9]+)*/(?:\d{2}|map)"
    r"|brain-dump/\d{4}-\d{2}-\d{2}(?:#\d+)?"
    r"|qc/2026-09-21"
    r"|bug/\d+"
    r"|known-gap/\d+"
    r"|decision/\d{4}-\d{2}-\d{2})$"
)
TASK_ID = re.compile(r"^T\d+$")
WORK_ITEM = re.compile(r"\bE\d{2}(?:/F\d{2}(?:/S\d{2})?)?\b")
COVERED_BY = "Covered by:"  # in a flow, a list follows: one test a line, sorted by file name
COVERED_BY_ITEM = re.compile(r"^- (?:`([^`]+)`|\[`([^`]+)`\]\([^)]*\))")  # its file name, or a link's

# ── git ──────────────────────────────────────────────────────────────────────


def git(*args, cwd=None, check=True):
    result = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if check and result.returncode != 0:
        raise SystemExit(f"knowledge_graph: git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout


def tracked_files(root):
    """Every tracked path, and the set of those that are symlinks (mode 120000)."""
    paths, links = set(), set()
    for line in git("ls-files", "-s", "-z", cwd=root).split("\0"):
        if not line:
            continue
        meta, path = line.split("\t", 1)
        paths.add(path)
        if meta.startswith("120000"):
            links.add(path)
    return paths, links


# ── Markdown ─────────────────────────────────────────────────────────────────

FENCE = re.compile(r"^\s*(`{3,}|~{3,})")
ATX = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$")
CODE_SPAN = re.compile(r"(`+)(?:(?!\n\s*\n).)+?\1", re.S)
TEXT = r"\[((?:[^\[\]\\]|\\.|\[(?:[^\[\]\\]|\\.)*\])*)\]"
DESTINATION = r"(<[^<>\n]*>|(?:[^\s()<]|\((?:[^\s()])*\))+)"
TITLE = r"(?:\s+(?:\"[^\"]*\"|'[^']*'|\([^)]*\)))?"
INLINE_LINK = re.compile(r"(!?)" + TEXT + r"\(\s*" + DESTINATION + TITLE + r"\s*\)")
REFERENCE = re.compile(r"^ {0,3}\[[^\]]+\]:[ \t]*(<[^<>\n]*>|\S+)", re.M)
ANCHOR = re.compile(r"<a\s[^>]*?\b(?:id|name)\s*=\s*[\"']([^\"']+)[\"']", re.I)
SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.-]*:")


@dataclass
class Link:
    line: int
    target: str  # as written
    path: str | None  # resolved repo path, None for a same-file fragment
    fragment: str | None


@dataclass
class Doc:
    path: str
    text: str
    meta: dict = field(default_factory=dict)  # key -> (value, line); list values are [(item, line)]
    meta_errors: list = field(default_factory=list)
    has_frontmatter: bool = False
    body_start: int = 1
    links: list = field(default_factory=list)
    anchors: set = field(default_factory=set)

    @property
    def is_node(self):
        return "layer" in self.meta or "kind" in self.meta

    @property
    def layer(self):
        return self.meta.get("layer", (None,))[0]

    @property
    def kind(self):
        return self.meta.get("kind", (None,))[0]


def _strip_comment(value):
    match = re.search(r"\s#", value)
    return (value[: match.start()] if match else value).strip()


def _unquote(value):
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        return value[1:-1]
    return value


def _frontmatter_end(doc):
    """The index of the line closing the front matter, else None (and an error if it never closes)."""
    lines = doc.text.split("\n")
    if not lines or lines[0].rstrip() != "---":
        return None
    try:
        return next(i for i in range(1, len(lines)) if lines[i].rstrip() == "---")
    except StopIteration:
        doc.meta_errors.append((1, "frontmatter has no closing ---"))
        return None


def skip_frontmatter(doc):
    """Start the body after another format's front matter, which is not read: its lines are no links."""
    end = _frontmatter_end(doc)
    if end is not None:
        doc.body_start = end + 2


def parse_frontmatter(doc):
    end = _frontmatter_end(doc)
    if end is None:
        return
    lines = doc.text.split("\n")
    doc.has_frontmatter = True
    doc.body_start = end + 2
    current = None
    for index in range(1, end):
        number, raw = index + 1, lines[index]
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        item = re.match(r"^\s+-\s+(.*)$", raw)
        if item:
            if current is None or not isinstance(doc.meta[current][0], list):
                doc.meta_errors.append((number, "a list item belongs under a key"))
                continue
            doc.meta[current][0].append((_unquote(_strip_comment(item.group(1))), number))
            continue
        pair = re.match(r"^([A-Za-z_][\w-]*):(?:\s+(.*))?$", raw)
        if not pair:
            doc.meta_errors.append((number, f"frontmatter line not understood: {raw.strip()}"))
            current = None
            continue
        key, value = pair.group(1), _strip_comment(pair.group(2) or "")
        if key in doc.meta:
            doc.meta_errors.append((number, f"duplicate key: {key}"))
        if value == "":
            doc.meta[key] = ([], number)
        elif value.startswith("[") and value.endswith("]"):
            items = [_unquote(v.strip()) for v in value[1:-1].split(",") if v.strip()]
            doc.meta[key] = ([(v, number) for v in items], number)
        else:
            doc.meta[key] = (_unquote(value), number)
        current = key


def _masked(text, start_line):
    """The text with fenced code blocks, inline code and frontmatter blanked, keeping offsets."""
    out = []
    fence = None
    for number, line in enumerate(text.split("\n"), start=1):
        if number < start_line:
            out.append(" " * len(line))
            continue
        match = FENCE.match(line)
        if fence:
            if match and match.group(1)[0] == fence[0] and len(match.group(1)) >= len(fence):
                fence = None
            out.append(" " * len(line))
        elif match:
            fence = match.group(1)
            out.append(" " * len(line))
        else:
            out.append(line)
    masked = "\n".join(out)
    return CODE_SPAN.sub(lambda m: re.sub(r"[^\n]", " ", m.group(0)), masked)


def _line_at(text, offset):
    return text.count("\n", 0, offset) + 1


def slug(heading):
    """GitHub's anchor for a heading: rendered text, lowercased, punctuation dropped, spaces to -."""
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", heading)  # links and images -> their text
    text = re.sub(r"<[^>]+>", "", text)  # inline HTML
    text = text.replace("`", "")
    text = text.replace("*", "")
    text = re.sub(r"(?<![^\W_])_+|_+(?![^\W_])", "", text)  # emphasis underscores, not snake_case
    text = text.strip().lower()
    text = re.sub(r"[^\w\- ]", "", text)
    return text.replace(" ", "-")


def parse_markdown(doc):
    masked = _masked(doc.text, doc.body_start)
    seen = Counter()
    for raw, line in zip(doc.text.split("\n"), masked.split("\n")):
        heading = ATX.match(raw) if ATX.match(line) else None  # masked finds it, raw keeps its code
        if heading:
            base = slug(heading.group(2) or "")
            doc.anchors.add(base if not seen[base] else f"{base}-{seen[base]}")
            seen[base] += 1
    doc.anchors.update(m.group(1) for m in ANCHOR.finditer(masked))

    def add(offset, target):
        target = target.strip()
        if target.startswith("<") and target.endswith(">"):
            target = target[1:-1]
        doc.links.append(_resolve(doc.path, _line_at(masked, offset), target))

    def scan(text, base):
        for match in INLINE_LINK.finditer(text):
            add(base + match.start(3), match.group(3))
            scan(match.group(2), base + match.start(2))  # an image inside a link's text

    scan(masked, 0)
    for match in REFERENCE.finditer(masked):
        add(match.start(1), match.group(1))


def _resolve(source, line, target):
    if SCHEME.match(target) or target.startswith("//"):
        return Link(line, target, None, None)  # external: not checked
    path, _, fragment = target.partition("#")
    path = unquote(path.split("?", 1)[0])
    fragment = unquote(fragment) if "#" in target else None
    if not path:
        return Link(line, target, None, fragment)
    if path.startswith("/"):
        joined = posixpath.normpath(path.lstrip("/"))
    else:
        joined = posixpath.normpath(posixpath.join(posixpath.dirname(source), path))
    return Link(line, target, joined, fragment)


def is_external(link):
    return link.path is None and link.fragment is None


# ── Symbols ──────────────────────────────────────────────────────────────────

TS_DECLARATION = re.compile(
    r"^(?:(?:export|default|declare|async|abstract)\s+)*"
    r"(?:function\*?|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)"
)
TS_SUFFIXES = (".ts", ".tsx", ".js", ".mjs", ".vue")


def symbol_spans(path, text):
    """{name: (first line, last line)} for the symbols a `describes` entry may name, or None."""
    if path.endswith(".py"):
        try:
            tree = ast.parse(text)
        except SyntaxError:
            return {}
        spans = {}

        def span(item):
            first = min([item.lineno] + [d.lineno for d in getattr(item, "decorator_list", [])])
            return first, item.end_lineno

        def names(item):
            if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                return [item.name]
            targets = item.targets if isinstance(item, ast.Assign) else [getattr(item, "target", None)]
            if isinstance(item, (ast.Assign, ast.AnnAssign)):
                return [t.id for t in targets if isinstance(t, ast.Name)]
            return []

        for item in tree.body:
            for name in names(item):
                spans[name] = span(item)
            if isinstance(item, ast.ClassDef):
                for member in item.body:
                    for name in names(member):
                        spans[f"{item.name}.{name}"] = span(member)
        return spans
    if path.endswith(TS_SUFFIXES):
        lines = text.split("\n")
        starts = [(i + 1, m.group(1)) for i, line in enumerate(lines) if (m := TS_DECLARATION.match(line))]
        spans = {}
        for index, (start, name) in enumerate(starts):
            end = starts[index + 1][0] - 1 if index + 1 < len(starts) else len(lines)
            spans.setdefault(name, (start, end))
        return spans
    return None


# ── The repository, parsed once ──────────────────────────────────────────────


class Repo:
    def __init__(self):
        self.root = git("rev-parse", "--show-toplevel").strip()
        self.paths, self.links = tracked_files(self.root)
        self.dirs = set()
        for path in self.paths:
            parts = path.split("/")
            for i in range(1, len(parts)):
                self.dirs.add("/".join(parts[:i]))
        self.docs = {}
        for path in sorted(self.paths):
            if not self.is_checked(path):
                continue
            text = self.read(path)
            if text is None:
                continue
            doc = Doc(path, text)
            if path in FOREIGN_FRONTMATTER:
                skip_frontmatter(doc)
            else:
                parse_frontmatter(doc)
            parse_markdown(doc)
            self.docs[path] = doc

    def git(self, *args, check=True):
        return git(*args, cwd=self.root, check=check)

    def is_checked(self, path):
        return (
            path.endswith(".md")
            and not path.startswith(SCRATCH)
            and path not in self.links
            and path not in SKIPPED_FILES
        )

    def read(self, path):
        try:
            with open(f"{self.root}/{path}", encoding="utf-8") as handle:
                return handle.read()
        except (OSError, UnicodeDecodeError):
            return None

    @property
    def nodes(self):
        return {p: d for p, d in self.docs.items() if d.is_node}

    def hubs(self):
        return {p: d for p, d in self.docs.items() if p in HUBS}

    def exists(self, path):
        return path in self.paths or path in self.dirs

    def doc_for(self, path):
        """The checked Markdown file a link to `path` lands on (a directory lands on its README)."""
        if path in self.docs:
            return self.docs[path]
        return self.docs.get(f"{path}/README.md") if path in self.dirs else None


# ── check ────────────────────────────────────────────────────────────────────


def check(repo):
    problems = []

    def report(path, line, message):
        problems.append((path, line, message))

    for path, doc in repo.docs.items():
        check_links(repo, doc, report)
        if path in HUBS and doc.has_frontmatter:
            report(path, 1, "a hub must not carry frontmatter")
        elif doc.is_node:
            check_schema(repo, doc, report)
            check_covered_by(doc, report)
        for line, message in doc.meta_errors:
            report(path, line, message)
    check_folders(repo, report)
    check_reachability(repo, report)
    check_back_links(repo, report)

    for path, line, message in sorted(problems, key=lambda p: (p[0], p[1], p[2])):
        print(f"{path}:{line}: {message}")
    nodes, hubs = len(repo.nodes), len(repo.hubs())
    links = sum(len(d.links) for d in repo.docs.values())
    print(
        f"knowledge graph: {len(repo.docs)} files, {nodes} nodes, {hubs} hubs, {links} links; "
        f"{len(problems)} error{'s' if len(problems) != 1 else ''}"
    )
    return 1 if problems else 0


def check_links(repo, doc, report):
    in_graph = doc.is_node or doc.path in HUBS
    for link in doc.links:
        if is_external(link):
            continue
        if link.path is None:
            if link.fragment and not _has_anchor(doc, link.fragment):
                report(doc.path, link.line, f"broken fragment: {link.target}")
            continue
        if in_graph and (link.path + "/").startswith(SCRATCH):
            report(doc.path, link.line, f"a graph file never links into .scratch/: {link.target}")
            continue
        if link.path.startswith("..") or not repo.exists(link.path):
            report(doc.path, link.line, f"broken link: {link.target}")
            continue
        if link.fragment and link.path.endswith(".md"):
            target = repo.docs.get(link.path)
            if target is None:
                target_text = repo.read(link.path)
                if target_text is None:
                    continue
                target = Doc(link.path, target_text)
                parse_frontmatter(target)
                parse_markdown(target)
            if not _has_anchor(target, link.fragment):
                report(doc.path, link.line, f"broken fragment: {link.target}")


def _has_anchor(doc, fragment):
    return fragment in doc.anchors or fragment.lower() in doc.anchors


VERIFIED_REMOVED = (
    'a node carries no verified: its day is its newest commit, and a commit trailer "Verified: <path>" '
    "records a read that changed nothing"
)


def check_schema(repo, doc, report):
    meta, path = doc.meta, doc.path
    order = [k for k in meta if k in KEYS]
    for key in meta:
        if key in REMOVED_KEYS:
            report(path, meta[key][1], VERIFIED_REMOVED.replace("<path>", path))
        elif key not in KEYS:
            report(path, meta[key][1], f"unknown frontmatter key: {key}")
    if order != sorted(order, key=KEYS.index):
        report(path, 1, f"frontmatter keys out of order; the order is {', '.join(KEYS)}")
    for key in ("layer", "kind"):
        if key not in meta:
            report(path, 1, f"missing required key: {key}")
    for key, (value, line) in meta.items():
        if key in KEYS and (key in LIST_KEYS) != isinstance(value, list):
            report(path, line, f"{key} must be {'a list' if key in LIST_KEYS else 'one value'}")
    kind, layer = doc.kind, doc.layer
    if "kind" in meta and kind not in LAYER_OF:
        report(path, meta["kind"][1], f"unknown kind: {kind}")
        return
    if "layer" in meta and layer not in ("business", "implementation"):
        report(path, meta["layer"][1], f"unknown layer: {layer}")
    elif kind and layer and LAYER_OF[kind] != layer:
        report(path, meta["layer"][1], f"a {kind} is in the {LAYER_OF[kind]} layer, not {layer}")
    if not kind:
        return
    for key, rule in KEY_RULES[kind].items():
        if rule == REQUIRED and key not in meta:
            report(path, 1, f"a {kind} requires {key}")
        if rule == FORBIDDEN and key in meta:
            report(path, meta[key][1], f"a {kind} has no {key}")
    if "status" in meta and isinstance(meta["status"][0], str) and not ADR_STATUS.match(meta["status"][0]):
        report(path, meta["status"][1], f"status is proposed, accepted or superseded by NNNN: {meta['status'][0]}")
    if isinstance(meta.get("sources", (None,))[0], list):
        if not meta["sources"][0]:
            report(path, meta["sources"][1], "sources is empty: drop the key")
        for value, line in meta["sources"][0]:
            if TASK_ID.match(value):
                report(path, line, f"a task id is not a source: {value} (git log and the pull request name the task)")
            elif not SOURCE.match(value):
                report(path, line, f"not a source string: {value}")
    if isinstance(meta.get("describes", (None,))[0], list):
        entries = meta["describes"][0]
        for (above, _), (value, line) in zip(entries, entries[1:]):
            if value < above:
                report(path, line, f"describes out of order: {value} sorts before {above}")
                break
        if KEY_RULES[kind]["describes"] == REQUIRED and not entries:
            report(path, meta["describes"][1], f"a {kind} describes at least one path")
        linked = {link.path for link in doc.links if link.path}
        for value, line in entries:
            check_describes(repo, path, value, line, linked, report)


def check_covered_by(doc, report):
    """A flow's every `Covered by:` ends its line, and a list follows, after at most one blank line (as
    Prettier writes it), one test a line, each item opening with the test's file name as a code span (or
    a link whose text is one), sorted by that name ignoring case: a new spec is then one line in its
    sorted place, apart from another lane's."""
    if doc.kind != "flow":
        return
    lines = doc.text.split("\n")

    def first_wrong(index):
        """The index of the first wrong line of the `Covered by:` at `index` and its list, or None."""
        if lines[index].rstrip() != COVERED_BY:
            return index
        names = []
        first = index + 1
        if first < len(lines) and not lines[first].strip():
            first += 1  # Prettier's one blank line between a paragraph and its list
        for number in range(first, len(lines)):
            item = lines[number]
            if item.startswith("  ") and names:
                continue  # an item's note, carried on to the next line
            if not item.startswith("- "):
                if not names:
                    return index
                return number if item.strip() else None  # a line run on would join the last item
            named = COVERED_BY_ITEM.match(item)
            name = named and (named.group(1) or named.group(2)).casefold()
            if not name or (names and name < names[-1]):
                return number
            names.append(name)
        return None if names else index  # the list ends the file

    fence = None
    for index in range(doc.body_start - 1, len(lines)):
        match = FENCE.match(lines[index])
        if fence:
            if match and match.group(1)[0] == fence[0] and len(match.group(1)) >= len(fence):
                fence = None
        elif match:
            fence = match.group(1)
        elif lines[index].startswith(COVERED_BY):
            wrong = first_wrong(index)
            if wrong is not None:
                report(doc.path, wrong + 1, "a Covered by is a list, one test a line, sorted by file name")


def check_describes(repo, path, value, line, linked, report):
    file, _, symbol = value.partition("#")
    if file.endswith("/"):
        if file.rstrip("/") not in repo.dirs:
            report(path, line, f"describes a directory that is not tracked: {value}")
            return
    elif file in repo.dirs:
        report(path, line, f"a described directory ends in /: {value}")
        return
    elif file not in repo.paths:
        report(path, line, f"describes a file that is not tracked: {value}")
        return
    if symbol:
        spans = symbol_spans(file, repo.read(file) or "")
        if spans is None:
            report(path, line, f"symbols are named only in Python, TypeScript and Vue: {value}")
        elif symbol not in spans:
            report(path, line, f"describes a symbol not found: {value}")
    if file.rstrip("/") not in {p.rstrip("/") for p in linked}:
        report(path, line, f"the body never links described file: {file}")


def check_folders(repo, report):
    if ENTRY_HUB not in repo.docs:
        return  # the folders join the graph with its entry, as the hubs do
    for folder, kind in GRAPH_FOLDERS.items():
        if folder in repo.dirs and f"{folder}/README.md" not in repo.paths:
            report(f"{folder}/README.md", 1, "a graph folder has a README.md hub")
    for path, doc in repo.docs.items():
        name = posixpath.basename(path)
        folder = next((f for f in GRAPH_FOLDERS if path.startswith(f + "/")), None)
        if folder:
            if name == "README.md":
                continue
            kind = GRAPH_FOLDERS[folder]
            if doc.kind != kind:
                report(path, 1, f"{folder}/ holds only nodes of kind {kind}")
            if folder == "docs/adr" and not ADR_NAME.match(name):
                report(path, 1, "an ADR is named NNNN-kebab-title.md")
            elif folder.startswith(LAYER_FOLDERS) and not KEBAB.match(name):
                report(path, 1, "a node's file name is kebab-case")
        elif path.startswith(tuple(f + "/" for f in LAYER_FOLDERS)):
            report(path, 1, "a file under docs/business/ or docs/implementation/ belongs in a kind folder")


def check_reachability(repo, report):
    reached, queue = set(), [s for s in STARTS if s in repo.docs]
    while queue:
        path = queue.pop()
        if path in reached:
            continue
        reached.add(path)
        for link in repo.docs[path].links:
            target = repo.doc_for(link.path) if link.path else None
            if target and target.path not in reached:
                queue.append(target.path)
    # The hubs join the graph with its entry: until docs/README.md exists there is no graph to reach.
    hubs_count = ENTRY_HUB in repo.docs
    for path, doc in repo.docs.items():
        if path in reached:
            continue
        if doc.is_node or (hubs_count and path in HUBS):
            report(path, 1, "not reachable from README.md or AGENTS.md")


def check_back_links(repo, report):
    for path, doc in repo.nodes.items():
        for link in doc.links:
            target = repo.doc_for(link.path) if link.path else None
            if not target or not target.is_node or target.path == path:
                continue
            if target.layer == doc.layer or not target.layer or not doc.layer:
                continue
            if not any(repo.doc_for(back.path) is doc for back in target.links if back.path):
                report(path, link.line, f"{target.path} does not link back to this {doc.layer} node")


# ── drift ────────────────────────────────────────────────────────────────────

HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", re.M)


def changed_lines(repo, base, head, path):
    """The new-side line ranges a diff touches; a pure deletion spans the two lines it fell between."""
    diff = repo.git("diff", "-U0", "--no-renames", f"{base}...{head}", "--", path)
    ranges = []
    for start, count in HUNK.findall(diff):
        start, count = int(start), 1 if count == "" else int(count)
        ranges.append((start, start + count - 1) if count else (start, start + 1))
    return ranges


TRAILER = "Verified"
REWORD = (
    "reword the message of each commit named above before the push; "
    "a later commit that names the node does not clear it"
)


def history(repo, head):
    """Every commit reachable from `head`, newest first: (sha, committer's day, the paths its
    `Verified:` trailers name). The trailers come from git's own trailer parser, never from a pattern
    over the message, so only a real trailer block counts."""
    out = repo.git("log", head, f"--format=%x1e%H%x1f%cs%x1f%(trailers:key={TRAILER},valueonly)")
    commits = []
    for record in out.split("\x1e")[1:]:
        sha, day, trailers = record.split("\x1f", 2)
        paths = [line.strip() for line in trailers.splitlines() if line.strip()]
        commits.append((sha, datetime.date.fromisoformat(day), paths))
    return commits


def node_days(repo, head, commits, nodes):
    """{node path: its day}: the committer's own day of the newest commit in `head`'s history that
    changes the node (a merge commit does not: its parents carry the change) or names it in a trailer
    (any commit). A node with neither has no day."""
    days = {}

    def seen(path, day):
        if path in nodes and day > days.get(path, day):
            days[path] = day
        elif path in nodes:
            days.setdefault(path, day)

    for _, day, paths in commits:
        for path in paths:
            seen(path, day)
    if nodes:
        log = repo.git(
            "log", head, "--no-merges", "--no-renames", "--name-only", "--format=%x1e%cs", "--", *sorted(nodes)
        )
        for record in log.split("\x1e")[1:]:
            day, *files = record.split("\n")
            for path in filter(None, files):
                seen(path, datetime.date.fromisoformat(day))
    return days


def describes_match(value, path, spans=None, touched=None):
    """Whether a `describes` entry (`file`, `file#symbol` or `dir/`) covers `path`: the one matcher `drift`
    and `records` share. A `file#symbol` covers its file wherever `touched` is None (a lookup asks about the
    whole file); with `touched` it covers only a change inside that symbol's span, and a symbol missing at
    the head counts as changed. `spans` and `touched` are called with the file, and only for a symbol entry."""
    file, _, symbol = value.partition("#")
    if file.endswith("/"):
        return path.startswith(file)
    if path != file:
        return False
    if touched is None or not symbol or symbol not in spans(file):
        return True
    first, last = spans(file)[symbol]
    return any(a <= last and b >= first for a, b in touched(file))


def describing(repo, path):
    """[(node path, the `describes` entries that cover `path`)], by `describes_match`: the one lookup
    `records` and a refused trailer's advice share."""
    found = []
    for node_path, doc in sorted(repo.nodes.items()):
        describes = doc.meta.get("describes", (None,))[0]
        if not isinstance(describes, list):
            continue
        entries = [value for value, _ in describes if describes_match(value, path)]
        if entries:
            found.append((node_path, entries))
    return found


def names_no_node(repo, path):
    """What a `Verified:` trailer that names no node is told, which `drift`, `trailers`, the commit-msg
    hook and the gate's lint step all print: the trailer names the doc node's own path, so it says which
    node describes the file a trailer named by mistake, to leave the trailer out of a tracked file no node
    describes, and to correct the path of one that names no tracked file (a typo, or a node since moved)."""
    found = describing(repo, path)
    if not found:
        if path in repo.paths:
            answer = "no node describes it, so leave the trailer out"
        else:
            answer = "it names no tracked file either, so correct it to the node's path"
    else:
        listed = ", ".join(f"{node_path} (describes {', '.join(entries)})" for node_path, entries in found)
        answer = f"the node{'s' if len(found) > 1 else ''} that describe{'' if len(found) > 1 else 's'} it: {listed}"
    return f"{TRAILER}: {path} names no node; a trailer names the doc node's own path, never the code file's; {answer}"


def branch_trailers(repo, base, head, commits):
    """The `Verified:` trailers of the commits of `base..head`, oldest first, as (the paths that name a
    node, [(sha, path) of each that names none]): the one place `drift` and `trailers` both read which
    trailers of the branch are refused."""
    nodes = repo.nodes
    in_range = set(repo.git("rev-list", f"{base}..{head}").split())
    named, unnamed = set(), []
    for sha, _, paths in reversed(commits):
        for path in paths if sha in in_range else ():
            if path in nodes:
                named.add(path)
            else:
                unnamed.append((sha, path))
    return named, unnamed


def drift(repo, base, head):
    changed = set(repo.git("diff", "--name-only", "--no-renames", f"{base}...{head}").split("\n")) - {""}
    spans_at_head, hunks, last_changed = {}, {}, {}
    nodes = repo.nodes
    commits = history(repo, head)
    named, unnamed = branch_trailers(repo, base, head, commits)
    days = None

    def touched(file):
        if file not in hunks:
            hunks[file] = changed_lines(repo, base, head, file)
        return hunks[file]

    def spans(file):
        if file not in spans_at_head:
            text = repo.git("show", f"{head}:{file}", check=False)
            spans_at_head[file] = symbol_spans(file, text) or {}
        return spans_at_head[file]

    def newest_day(file):
        """The day the range last touched the file: its own commits, not a merge carrying them, each
        dated by its committer's own calendar day, as a node's day is. The committer date, because a
        rebase, cherry-pick or amend moves it to the day the change reached this code, while the
        author date stays on the day it was first written."""
        if file not in last_changed:
            stamps = repo.git("log", "--format=%cs", "--no-merges", f"{base}..{head}", "--", file).split()
            last_changed[file] = max(map(datetime.date.fromisoformat, stamps), default=None)
        return last_changed[file]

    warnings = []
    for path, doc in sorted(nodes.items()):
        if path in changed or path in named or not isinstance(doc.meta.get("describes", (None,))[0], list):
            continue
        for value, line in doc.meta["describes"][0]:
            for hit in sorted(changed):
                if not describes_match(value, hit, spans, touched):
                    continue
                if days is None:
                    days = node_days(repo, head, commits, set(nodes))
                day = days.get(path)
                if day is None or newest_day(hit) is None or day < newest_day(hit):
                    warnings.append((path, line, value, hit))
    for path, line, value, hit in warnings:
        print(
            f"{path}:{line}: {hit} changed, and this node describes {value}; "
            f're-read it, then change the node or add the trailer "Verified: {path}" '
            "(the node's own path, never the code file's) to a commit"
        )
    for sha, path in unnamed:
        print(f"{sha}: {names_no_node(repo, path)}")
    count = len(warnings) + len(unnamed)
    print(f"knowledge graph drift against {base}: {count} warning{'s' if count != 1 else ''}")
    return 1 if count else 0


# ── records ──────────────────────────────────────────────────────────────────


def records(repo, paths, base):
    """For each path, the nodes whose `describes` covers it, by `describes_match`; a tracked directory is
    answered "a directory: give a file in it", since a list for a directory would be partial; with no path, the files
    changed since this branch left `base`, committed or not. A relative path is read from the working directory, as a shell gives it; an absolute one from the checkout root."""
    if paths:
        root = os.path.realpath(repo.root)
        prefix = os.path.relpath(os.path.realpath(os.getcwd()), root)
        paths = [
            os.path.relpath(os.path.join(os.path.realpath(os.path.dirname(path)), os.path.basename(path)), root).replace(os.sep, "/")
            if os.path.isabs(path)
            else posixpath.normpath(posixpath.join("" if prefix == "." else prefix, path))
            for path in paths
        ]
    else:
        fork = repo.git("merge-base", base, "HEAD").strip()
        changed = repo.git("diff", "--name-only", "--no-renames", fork).split("\n")
        untracked = repo.git("ls-files", "--others", "--exclude-standard", "--full-name").split("\n")
        paths = sorted(set(changed + untracked) - {""})
        if not paths:
            print(f"no file changed against {base}")
            return 0
    for path in paths:
        print(path)
        if path == "." or path in repo.dirs:
            print("  a directory: give a file in it")
            continue
        found = describing(repo, path)
        for node_path, entries in found:
            print(f"  {node_path}  (describes {', '.join(entries)})")
        if not found:
            print("  no record describes it")
    return 0


# ── trailers ─────────────────────────────────────────────────────────────────


def trailers(repo, message_file, base, head):
    """Refuses each `Verified:` trailer that names no node: those of one commit message (the commit-msg
    hook, which runs before the commit exists) or of each commit of `base..head` (the gate's lint step,
    before the push). It is `drift`'s own refusal, said before the branch is pushed, since a pushed
    commit is cured only by rewriting history: the branch's refusal says so, since a new commit naming the
    node leaves the named commit's own trailer as it was."""
    if message_file:
        parsed = repo.git("interpret-trailers", "--parse", "--no-divider", message_file)
        refused = [
            ("", path)
            for path in (
                line.partition(":")[2].strip()
                for line in parsed.splitlines()
                if line.partition(":")[0].strip().lower() == TRAILER.lower()
            )
            if path not in repo.nodes
        ]
    else:
        _, unnamed = branch_trailers(repo, base, head, history(repo, head))
        refused = [(f"{sha}: ", path) for sha, path in unnamed]
    for label, path in refused:
        print(f"{label}{names_no_node(repo, path)}")
    if refused and not message_file:
        print(REWORD)
    return 1 if refused else 0


# ── stale ────────────────────────────────────────────────────────────────────


def stale(repo, days):
    cutoff = datetime.date.today() - datetime.timedelta(days=days)
    described = {
        path: doc
        for path, doc in repo.nodes.items()
        if isinstance(doc.meta.get("describes", (None,))[0], list) and doc.meta["describes"][0]
    }
    day_of = node_days(repo, "HEAD", history(repo, "HEAD"), set(described))
    found = []
    for path, doc in sorted(described.items()):
        day = day_of.get(path)
        if day is None or day >= cutoff:
            continue
        files = sorted({value.partition("#")[0] for value, _ in doc.meta["describes"][0]})
        since = (day + datetime.timedelta(days=1)).isoformat()
        commits = repo.git("log", f"--since={since}T00:00:00", "--format=%H", "--", *files).split()
        if commits:
            found.append((path, day, len(commits)))
    for path, day, count in found:
        print(f"{path}: last verified {day}, {count} commit{'s' if count != 1 else ''} to its described files since")
    print(f"knowledge graph: {len(found)} stale node{'s' if len(found) != 1 else ''} (last verified over {days} days ago)")
    return 0


# ── ids ──────────────────────────────────────────────────────────────────────


def ids(repo):
    covered = set()
    for doc in repo.nodes.values():
        sources = doc.meta.get("sources", (None,))[0]
        if isinstance(sources, list):
            covered.update(value for value, _ in sources)
    cited = Counter()
    for path in repo.paths:
        if path.startswith(SCRATCH) or path in repo.links or path in SKIPPED_FILES:
            continue
        if path in repo.docs and repo.docs[path].is_node:
            continue
        text = repo.read(path)
        if text is None or "\0" in text:
            continue
        cited.update(WORK_ITEM.findall(text))

    def is_covered(item):
        parts = item.split("/")
        return any("/".join(parts[:i]) in covered for i in range(1, len(parts) + 1))

    uncovered = {item: n for item, n in cited.items() if not is_covered(item)}
    for item in sorted(uncovered, key=lambda i: (-uncovered[i], i)):
        print(f"{uncovered[item]:5d} {item}")
    print(
        f"knowledge graph: {len(uncovered)} work-item ids cited outside the graph that no node's sources cover "
        f"({sum(uncovered.values())} citations)"
    )
    return 0


# ── CLI ──────────────────────────────────────────────────────────────────────


def main(argv=None):
    parser = argparse.ArgumentParser(prog="knowledge_graph.py", description=__doc__.split("\n\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check", help="schema, links, fragments, reachability, back-links, folders, a flow's Covered by")
    drift_parser = commands.add_parser("drift", help="nodes whose described code changed without them")
    drift_parser.add_argument("--base", required=True)
    drift_parser.add_argument("--head", default="HEAD")
    records_parser = commands.add_parser(
        "records", help="the nodes whose describes cover each path (default: the files changed since --base)"
    )
    records_parser.add_argument("paths", nargs="*")
    records_parser.add_argument("--base", default="origin/dev")
    trailers_parser = commands.add_parser(
        "trailers", help="a Verified: trailer that names no node, in a message or in the branch's commits"
    )
    source = trailers_parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--message-file", help="one commit message, as a commit-msg hook is given it")
    source.add_argument("--base", help="each commit of BASE..HEAD")
    trailers_parser.add_argument("--head", default="HEAD")
    stale_parser = commands.add_parser("stale", help="nodes last verified long ago whose code has moved since")
    stale_parser.add_argument("--days", type=int, default=60)
    commands.add_parser("ids", help="work-item ids in the code that no node's sources cover")
    args = parser.parse_args(argv)

    repo = Repo()
    if args.command == "check":
        return check(repo)
    if args.command == "drift":
        return drift(repo, args.base, args.head)
    if args.command == "records":
        return records(repo, args.paths, args.base)
    if args.command == "trailers":
        return trailers(repo, args.message_file, args.base, args.head)
    if args.command == "stale":
        return stale(repo, args.days)
    return ids(repo)


if __name__ == "__main__":
    sys.exit(main())

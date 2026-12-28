#!/usr/bin/env python3
import argparse
import ast
import difflib
import json
import subprocess
import sys
from collections import deque
from pathlib import Path

LIST = "back-end/import-gate-baseline.json"
PAGE = "docs/implementation/conventions/which-module-may-import-which.md"
SHARED_MODULES_IN_API = {"api.applications", "api.market_actions", "api.permissions"}
ROUTE_MODULES_OUTSIDE_API = {"connected_apps.routes"}
TYPE_ONLY = ("TYPE_CHECKING", "typing.TYPE_CHECKING")
HELP_TEXT = f"""Refuses an import that tangles the back end's modules further than origin/dev's.

    import_gate.py [--update]

It reads every import of the Python files under back-end/ but its tests, those inside functions
included and those under `if TYPE_CHECKING:` left out, and refuses two things:

- a shared module that imports a route module;
- a module that joins a circle, a group of modules that all reach each other by imports, and two
  circles that become one.

What {LIST} held where the branch left origin/dev is allowed, under a file's new
name when git sees the file renamed. The list has to be what the modules hold, so one no longer
needed fails too: --update rewrites it, and refuses while anything is refused, so it only shrinks.

{PAGE} says which modules are which,
and what to do instead of a refused import.

Exit status: 0 when nothing is refused and the list is right, 1 when not, 2 when git cannot say
where the branch left origin/dev.
"""


def module_name(path):
    return path.removeprefix("back-end/").removesuffix(".py").removesuffix("/__init__").replace("/", ".")


def is_route_module(module):
    return module in ROUTE_MODULES_OUTSIDE_API or (
        module.startswith("api.") and module not in SHARED_MODULES_IN_API)


def import_statements(tree):
    waiting = list(tree.body)
    while waiting:
        node = waiting.pop()
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            yield node
        elif isinstance(node, ast.If) and ast.unparse(node.test) in TYPE_ONLY:
            waiting += node.orelse
        else:
            for field in ("body", "orelse", "finalbody", "handlers", "cases"):
                waiting += getattr(node, field, [])


def imported_names(node, path):
    if isinstance(node, ast.Import):
        return [alias.name for alias in node.names]
    base = [node.module] if node.module else []
    if node.level:
        base = list(Path(path).relative_to("back-end").parts[:-node.level]) + base
    return [".".join([*base, alias.name]) for alias in node.names]


def git(root, *args, check=True):
    return subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, check=check)


def read_imports(root):
    known = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "back-end").stdout
    paths = {
        module_name(path): path for path in sorted(set(known.split("\0")))
        if path.endswith(".py") and not path.startswith("back-end/tests/") and (root / path).exists()
    }
    imports = {module: {} for module in paths}
    for module, path in paths.items():
        for node in import_statements(ast.parse((root / path).read_bytes(), path)):
            for name in imported_names(node, path):
                while name and name not in paths:
                    name = name.rpartition(".")[0]
                if name and name != module:
                    imports[module][name] = min(node.lineno, imports[module].get(name, node.lineno))
    return paths, imports


def reached_from(imports, start):
    reached, waiting = set(), [start]
    while waiting:
        new = set(imports[waiting.pop()]) - reached
        reached |= new
        waiting += new
    return reached


def without(imports, set_aside):
    return {
        module: {target: line for target, line in targets.items() if [module, target] not in set_aside}
        for module, targets in imports.items()
    }


def circles_of(imports):
    reach = {module: reached_from(imports, module) for module in imports}
    return sorted(map(list, {
        tuple(sorted(other for other in reach[module] if module in reach[other]))
        for module in imports if module in reach[module]
    }))


def imports_into_routes(imports):
    imported = {target for targets in imports.values() for target in targets}
    return sorted(
        [module, target] for module in imported if not is_route_module(module)
        for target in imports[module] if is_route_module(target)
    )


def shortest_way(imports, sources, goals):
    came_from, waiting = dict.fromkeys(sources), deque(sorted(sources))
    while waiting:
        module = waiting.popleft()
        for target in sorted(imports[module]):
            if target in goals:
                steps = [(module, target)]
                while came_from[steps[0][0]]:
                    steps.insert(0, (came_from[steps[0][0]], steps[0][0]))
                return steps
            if target not in came_from:
                came_from[target] = module
                waiting.append(target)
    raise AssertionError(f"{sorted(sources)} reach none of {sorted(goals)}")


def way_out_and_back(imports, part, others):
    return min((
        shortest_way(imports, part, {other}) + shortest_way(imports, {other}, part) for other in sorted(others)
    ), key=len)


def where_the_branch_left_dev(root):
    found = git(root, "merge-base", "HEAD", "origin/dev", check=False)
    if found.returncode:
        print(
            "import_gate: git cannot say where this branch left origin/dev: run `git fetch origin dev`\n"
            + found.stderr, file=sys.stderr)
        sys.exit(2)
    return found.stdout.strip()


def list_at(root, commit):
    if not git(root, "ls-tree", commit, "--", LIST).stdout:
        return None
    kept = git(root, "show", f"{commit}:{LIST}").stdout
    renames = git(root, "diff", "-M", "-z", "--name-status", "--diff-filter=R", commit, "--", "back-end").stdout
    fields = renames.split("\0")
    now = {module_name(old): module_name(new) for old, new in zip(fields[1::3], fields[2::3])}
    return {
        kind: [[now.get(module, module) for module in entry] for entry in entries]
        for kind, entries in json.loads(kept).items()
    }


def refusals(paths, imports, found, allowed):
    def said(module, target):
        return f"{paths[module]}:{imports[module][target]} imports {target}"

    into_routes = [
        said(module, target) for module, target in found["into_routes"]
        if [module, target] not in allowed["into_routes"]
    ]
    counted = without(imports, found["set_aside"])
    joins = []
    for circle in map(set, found["circles"]):
        were_circles = sorted(filter(None, (circle & set(old) for old in allowed["circles"])), key=len, reverse=True)
        joining = were_circles[1:] + [{module} for module in sorted(circle.difference(*were_circles))]
        if joining:
            who = sorted(set().union(*joining))
            joined = were_circles[0] if were_circles else circle
            way = min((way_out_and_back(counted, part, joined - part) for part in joining), key=len)
            joins.append(
                f"{', '.join(who)} {'join' if len(who) > 1 else 'joins'} a circle, now of {len(circle)} modules:"
                + "".join(f"\n    {said(*step)}" for step in way))
    return into_routes, joins


def written(entries):
    return json.dumps(entries, indent=2) + "\n"


def main():
    parser = argparse.ArgumentParser(description=HELP_TEXT, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1], help=argparse.SUPPRESS)
    parser.add_argument("--update", action="store_true", help="rewrite the list, once nothing is refused")
    args = parser.parse_args()

    paths, imports = read_imports(args.root)
    file = args.root / LIST
    listed = file.read_text() if file.exists() else ""
    base = list_at(args.root, where_the_branch_left_dev(args.root))
    set_aside = (base or json.loads(listed or "{}")).get("set_aside", [])
    set_aside = sorted([module, target] for module, target in set_aside if target in imports.get(module, {}))
    found = {
        "into_routes": imports_into_routes(imports),
        "circles": circles_of(without(imports, set_aside)),
        "set_aside": set_aside,
    }
    allowed = base or found
    into_routes, joins = refusals(paths, imports, found, allowed)
    if into_routes:
        print("\n".join(into_routes))
        print(
            "import_gate: a shared module may not import a route module, inside a function either: take what it "
            "needs as an argument, or move what both need into a shared module; a module that answers requests "
            f"belongs in back-end/api/ ({PAGE})")
    if joins:
        print("\n".join(joins))
        print(
            "import_gate: no module may join a circle of imports: undo one import of each circle above; the "
            "caller passes what the module needs, or what both need moves into a module that imports nothing "
            "that leads back into the circle "
            f"({PAGE})")
    if into_routes or joins:
        return 1

    if args.update:
        file.write_text(written(found))
    elif listed != written(found):
        print("".join(difflib.unified_diff(
            listed.splitlines(True), written(found).splitlines(True), "listed", "in the code", n=0)), end="")
        print(
            f"import_gate: {LIST} is not what the modules hold: run `python3 scripts/import_gate.py --update` "
            "and commit it")
        return 1
    print(
        f"import_gate: OK ({len(imports)} modules; on the list: {len(found['into_routes'])} imports into route "
        f"modules, {sum(map(len, found['circles']))} modules in circles)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

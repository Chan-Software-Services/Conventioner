import ast
from pathlib import Path

BACK_END = Path(__file__).resolve().parent.parent

LOG_METHODS = {"debug", "info", "warning", "warn", "error", "exception", "critical", "fatal", "log"}

NAMING_CALLS = {"type", "parse_failure_detail", "traceback_without_messages"}

ALLOWED_ATTRIBUTES = {
    "code": "a status code our code or the provider set, never a quoted input",
    "status_code": "an HTTP status code",
}

TRACEBACK_CALLS = {"format_exc", "format_exception", "format_exception_only", "print_exc"}

ALLOWED = {
    ("csv_import.py", "csv.Error"):
        "the reader's own words name a limit (\"field larger than field limit\"), never a cell",
}


def _modules(root):
    for path in sorted(root.rglob("*.py")):
        relative = path.relative_to(root)
        if relative.parts[0] == "tests":
            continue
        if any(part.startswith(".") or part in ("venv", "__pycache__") for part in relative.parts):
            continue
        yield path, relative.as_posix()


def _last_name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return node.attr
    return None


def _caught(handler):
    if handler.type is None:
        return []
    names = handler.type.elts if isinstance(handler.type, ast.Tuple) else [handler.type]
    return list(names)


def _is_log_call(node):
    return (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
            and node.func.attr in LOG_METHODS)


def _parents(tree):
    parents = {}
    for node in ast.walk(tree):
        for child in ast.iter_child_nodes(node):
            parents[child] = node
    return parents


def _handler_body(handler):
    pending = list(handler.body)
    while pending:
        node = pending.pop()
        yield node
        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.ExceptHandler) and handler.name and child.name == handler.name:
                continue
            pending.append(child)


def _names_only_its_type(use, parents):
    parent = parents.get(use)
    if (isinstance(parent, ast.Call) and use in parent.args
            and _last_name(parent.func) in NAMING_CALLS):
        return True
    return isinstance(parent, ast.Attribute) and parent.attr in ALLOWED_ATTRIBUTES


def _formats_the_exception(call, name, parents):
    arguments = [*call.args, *(keyword.value for keyword in call.keywords)]
    for argument in arguments:
        for node in ast.walk(argument):
            if (name and isinstance(node, ast.Name) and node.id == name
                    and not _names_only_its_type(node, parents)):
                return True
            if (isinstance(node, ast.Call) and _last_name(node.func) in TRACEBACK_CALLS
                    and isinstance(node.func, ast.Attribute)
                    and _last_name(node.func.value) == "traceback"):
                return True
    return False


def findings(root, allowed=ALLOWED):
    parsed = [(relative, ast.parse(path.read_text(encoding="utf-8"), filename=str(path)))
              for path, relative in _modules(root)]
    own_classes = {node.name for _relative, tree in parsed for node in ast.walk(tree)
                   if isinstance(node, ast.ClassDef)}
    found = []
    for relative, tree in parsed:
        parents = _parents(tree)
        for handler in ast.walk(tree):
            if not isinstance(handler, ast.ExceptHandler):
                continue
            caught = _caught(handler)
            if caught and all(_last_name(cls) in own_classes for cls in caught):
                continue
            if caught and all((relative, ast.unparse(cls)) in allowed for cls in caught):
                continue
            for node in _handler_body(handler):
                if _is_log_call(node) and _formats_the_exception(node, handler.name, parents):
                    found.append((relative, node.lineno, ast.unparse(node)))
    return [f"{relative}:{line}: {call}" for relative, line, call in sorted(found)]


def test_no_log_line_formats_a_caught_exception():
    assert findings(BACK_END) == []


def test_every_allowed_pair_is_still_caught_where_it_is_named():
    handlers = set()
    for path, relative in _modules(BACK_END):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.ExceptHandler):
                handlers.update((relative, ast.unparse(cls)) for cls in _caught(node))

    assert set(ALLOWED) <= handlers


def _scan(tmp_path, source, name="module.py"):
    (tmp_path / name).write_text(source)
    return findings(tmp_path)


def test_the_scan_flags_an_f_string(tmp_path):
    assert _scan(tmp_path, (
        "try:\n"
        "    pass\n"
        "except ValueError as exc:\n"
        "    logger.error(f'Error creating template: {exc}')\n"
    )) == ["module.py:4: logger.error(f'Error creating template: {exc}')"]


def test_the_scan_flags_a_percent_argument(tmp_path):
    assert _scan(tmp_path, (
        "try:\n"
        "    pass\n"
        "except Exception as exc:\n"
        "    logging.warning('Skipping invalid obstacle %s: %s', 1, exc)\n"
    )) == ["module.py:4: logging.warning('Skipping invalid obstacle %s: %s', 1, exc)"]


def test_the_scan_flags_str_repr_and_args(tmp_path):
    assert _scan(tmp_path, (
        "try:\n"
        "    pass\n"
        "except (KeyError, mod.Failure) as e:\n"
        "    logger.info('one %s', str(e))\n"
        "    logger.info('two %r', repr(e))\n"
        "    logger.info('three %s', e.args)\n"
        "    logger.log(30, 'four %s', 'x' + str(e))\n"
    )) == [
        "module.py:4: logger.info('one %s', str(e))",
        "module.py:5: logger.info('two %r', repr(e))",
        "module.py:6: logger.info('three %s', e.args)",
        "module.py:7: logger.log(30, 'four %s', 'x' + str(e))",
    ]


def test_the_scan_flags_a_printed_traceback(tmp_path):
    assert _scan(tmp_path, (
        "try:\n"
        "    pass\n"
        "except Exception:\n"
        "    logger.error(traceback.format_exc())\n"
    )) == ["module.py:4: logger.error(traceback.format_exc())"]


def test_the_scan_allows_the_type_and_what_reads_no_message(tmp_path):
    assert _scan(tmp_path, (
        "try:\n"
        "    pass\n"
        "except Exception as e:\n"
        "    logger.warning('Could not reach Discord: %s', type(e).__name__)\n"
        "    logger.error('status %s', e.code)\n"
        "    logger.warning('Refused: %s', parse_failure_detail(e))\n"
        "    logger.error('Failed\\n%s', traceback_without_messages(e))\n"
        "    raise ValueError(str(e))\n"
    )) == []


def test_the_scan_allows_a_class_of_this_repository(tmp_path):
    (tmp_path / "errors.py").write_text("class UnreadablePdf(Exception):\n    pass\n")

    assert _scan(tmp_path, (
        "try:\n"
        "    pass\n"
        "except errors.UnreadablePdf as exc:\n"
        "    logger.info('Refused an unreadable PDF: %s', exc)\n"
        "try:\n"
        "    pass\n"
        "except (errors.UnreadablePdf, OSError) as exc:\n"
        "    logger.info('Refused: %s', exc)\n"
    )) == ["module.py:8: logger.info('Refused: %s', exc)"]


def test_the_scan_allows_the_allowed_pair_only_where_it_is_named(tmp_path):
    source = (
        "try:\n"
        "    pass\n"
        "except csv.Error as exc:\n"
        "    logger.warning('A CSV could not be parsed: %s', exc)\n"
    )

    assert _scan(tmp_path, source, name="csv_import.py") == []
    assert _scan(tmp_path, source, name="elsewhere.py") == [
        "elsewhere.py:4: logger.warning('A CSV could not be parsed: %s', exc)"]


def test_the_scan_reads_no_test_module(tmp_path):
    (tmp_path / "tests").mkdir()

    assert _scan(tmp_path, (
        "try:\n"
        "    pass\n"
        "except Exception as exc:\n"
        "    logger.error('%s', exc)\n"
    ), name="tests/test_module.py") == []

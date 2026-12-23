import importlib.util
import os

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "fixtures", "synthetic_form_exports.py")

_spec = importlib.util.spec_from_file_location("synthetic_form_exports", SCRIPT)
generator = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(generator)

FORMS = {form.file: form for form in generator.FORMS}


@pytest.mark.parametrize("name", FORMS)
def test_the_committed_file_is_the_generators_output(name):
    with open(os.path.join(generator.CORPUS, name), "rb") as handle:
        committed = handle.read()
    assert committed == FORMS[name].bytes(), (
        f"{name} is not what tests/fixtures/synthetic_form_exports.py makes: change the form's "
        "description there and run the generator, never the file")


@pytest.mark.parametrize("name", FORMS)
def test_it_is_written_as_google_sheets_exports_it(name):
    data = FORMS[name].bytes()
    assert not data.startswith(b"\xef\xbb\xbf")
    assert data.endswith(b"\r\n")
    header = data[:data.index(b"\r\n")]
    multi_line = any("\n" in text for text, _kind in FORMS[name].columns)
    assert (b"\n" in header) == multi_line and b"\r" not in header

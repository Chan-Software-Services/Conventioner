---
layer: implementation
kind: convention
describes:
  - back-end/tests/test_a_body_sets_only_its_fields.py
  - back-end/tests/test_a_request_value_is_a_string.py
  - back-end/utils/request_body.py
---

# A request value is a string before it reaches a query

**A value read from a request body reaches a MongoDB filter only as a string, read with `string_field()`** ([`back-end/utils/request_body.py`](../../../back-end/utils/request_body.py)).
A JSON body may hold an object, a list, a number or a boolean wherever a string belongs, and Flask hands each through as the Python value it is.
PyMongo puts a value into the filter as it is given, and the database reads an object there as query syntax.
It is the per-request half of the [security invariants](security-invariants.md), which keep the process itself from booting unsafe.

## The one spelling

`string_field(body, key)` returns the body's `key` when it is a string, and None otherwise: for a missing key, for a value of any other type, and for a body that is not a JSON object at all.
It never raises, so each handler keeps its own words and status, and answers None as it answers a missing value:

- the account endpoints (`back-end/api/users.py`) answer their "required" 400, for every address, password, token and sign-in code they read;
- the applicant sign-in (`back-end/api/applicant_auth.py`) answers its one same 200 for a code request and its one same 401 for a verify, so a wrong type tells a caller nothing a missing value does not, and a human check token that is not a string is asked for as a missing one is;
- a vendor's own check-in and its undo (`back-end/api/vendor_check_in.py`) answer a date or a door code that is not a string as a missing one: no table on that date or not this market's door code, and, for the undo, `date is required`, 400;
- a vendor's own check-out and its undo, in the same module, read theirs the same way: a date that is not a string is a day out of reach, "Check-in is open on the day itself.", 409, a door code that is not one is not this market's, and, for the undo, `date is required`, 400;
- an organizer's check-in and check-out at the door, and the undo of each (`_door_write` in `back-end/app.py`), answer a `vendorEmail` or a `date` that is not a string as a missing one, `vendorEmail is required` or `date is required`, 400;
- creating and renaming an organization (`back-end/app.py`) answer 400 for a name that is not a string or is blank;
- transferring an organization's ownership, changing someone's market role, and inviting an address to a market or an organization (`back-end/app.py`) answer their "required" 400 for an address, a role or a place that is not a string;
- saving a floorplan to a market and placing its tables (`back-end/api/floorplans_save.py`, `back-end/api/floorplans_placement.py`) answer 400 for the market id they name;
- creating and updating a floorplan template (`back-end/api/floorplans_templates.py`) answer 400 for an `organizationId` that is neither a string nor null;
- saving a vendor's note (`back-end/app.py`) answers 400 for an `editedFrom` that is neither a string nor null; a null one is taken as a missing one is ([vendor notes](../modules/vendor-notes.md#a-save-names-the-note-it-was-edited-from)).

A reviewer's verdict reads the times its `seen` names, `verdictAt` and `updatedAt`, as a string or null in the review state's owner (`_as_seen` in [`back-end/application_status.py`](../../../back-end/application_status.py)), not through `string_field`: a missing `updatedAt` falls back to the one the server read, and a missing `verdictAt` reads as null, so a time of any other type is answered as a `seen` that matches nothing instead, 409 on one verdict and a skip with its reason in a selection.

The body itself is read with `json_object()` in [`back-end/utils/request_body.py`](../../../back-end/utils/request_body.py), which every route in `back-end/app.py` that reads its body in the view calls, and the vendor's own check-in too; it refuses one that is not a JSON object before any value is read from it ([an exception never reaches a client](an-exception-never-reaches-a-client.md)).
The floorplan templates' create and update read theirs with it too; saving a floorplan to a market refuses such a body in the same words, and registration answers it as a missing address and password.

A tick box is read with `flag_field(body, key)` from the same module, true only for JSON `true`, so the string `"true"` or a `1` reads as unticked: the organizer's "Remember me" at `/login` and `/login-otp` is one ([users and email](../data/users-and-email.md#a-sign-in-is-kept-on-the-server)).
It is strict so that a choice which widens what a request may do, as "Remember me" does a sign-in, is not taken from a truthy stand-in.

An address read this way still goes through `normalized_email()` ([users, and the one spelling of an address](../data/users-and-email.md)), which spells it as stored.

## What is not a body string

- A path parameter and a query-string value are strings already: Flask gives nothing else.
- A value that is a structure by design (an application form, a plan, a floorplan) is written, not looked up by, and is checked by the module that owns it.
- The organizer handlers in `back-end/app.py` that coerce with `str()` (a placement, a swap) are safe, since a string is never query syntax, but they turn a wrong type into text nobody sent; new code reads with `string_field()` instead.

## A write takes only its fields

A handler that writes what a body holds names the fields it takes, and reads each with its type.
Most ignore any other key; some refuse it with a 400 instead: [an organization's look](../data/organization-document.md#the-look), the plan, the table types, the public map's settings and a payment entry.
A new account starts in no organization, whatever its registration body says, and signing in answers its `id` and `email` alone.
An organization's update renames it and changes nothing else, since its people and markets change only through their own writes ([the organization document](../data/organization-document.md)).
A floorplan template's create and update (`back-end/api/floorplans_templates.py`) take its `name`, a string that is not blank, its `tableTypes`, a list of objects, its `aisles`, an object, and its `organizationId`, and answer 400 for any of them of another type; they read the body with `json_object()`.
[`test_a_body_sets_only_its_fields.py`](../../../back-end/tests/test_a_body_sets_only_its_fields.py) sends each of these writes keys it does not take, values of the wrong type and bodies that are not an object, a literal `null` among them, and checks nothing beyond its fields is written.
It also holds the removed `/register-user` route to a 404, so an account registered over HTTP is made through the sign-up that asks for a captcha; it spells that path in two pieces, so a search for the whole path finds only the docs.

## How it is enforced

[`test_a_request_value_is_a_string.py`](../../../back-end/tests/test_a_request_value_is_a_string.py) sends each of those endpoints an object, a list, a number and a boolean in place of each string it reads, and a list whose text holds an address where an address belongs.
Each is refused, and nothing changes: no password, no verified flag, no counted try, no check-in, no organization.
Its collections match as the database does, an operator included, so a lookup that let a non-string through would find what the database finds.
A reset, a verification and a sign-in with the right string still work.

CodeQL's `py/nosql-injection` is the automated backstop: it is in the default suite CodeQL's workflow runs on every pull request to `dev`, every push and trial commit there and weekly ([CI and the gate](../testing/ci-and-the-gate.md#codeql)), and it flags a request value that reaches a MongoDB filter unchecked.
The test is the net for the endpoints above; the rule catches the endpoint nobody listed.

What breaks it: `data.get(key)` handed to a filter, or to anything that builds one, without `string_field()`.

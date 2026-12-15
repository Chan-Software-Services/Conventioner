---
layer: implementation
kind: module
describes:
  - back-end/organization_approval.py
  - back-end/site_admin.py
  - back-end/api/site_admin_organizations.py
  - back-end/api/organizations.py#create_organization
  - back-end/api/organizations.py#get_organizations_for_user
  - back-end/api/markets.py#create_owned_market
  - back-end/api/users.py#check_session
  - back-end/migrations/migrate_approve_existing_organizations.py
  - back-end/seed_test_markets.py#_test_organization
  - back-end/tests/test_organization_approval.py
  - back-end/tests/test_migrate_approve_existing_organizations.py
verified: 2026-12-15
sources:
  - T832
---

# Organization approval

Only an approved organization creates markets ([the rule](../../business/rules/only-an-approved-organization-creates-markets.md), [ADR 0051](../../adr/0051-only-an-approved-organization-creates-markets.md)).
This node is how the back end keeps it: the field, its one writer, the gate, the site admin and the routes.

## The approval field

An organization is approved while its document holds `approval`, `{at, by, via, link_id?}` ([the organization document](../data/organization-document.md)).
`at` is an ISO 8601 UTC instant, `by` the approving person's address or `null`, and `via` one of `site_admin`, `link`, `created_by_site_admin`, `existing` (the migration) or `operator` (the test-market seeder).
Absent means not approved, so an organization made by code that does not say otherwise is unapproved: the gate fails closed.
[`datatypes.Organization`](../../../back-end/datatypes.py) carries it as `approval: Optional[OrganizationApproval]`.

[`organization_approval.py`](../../../back-end/organization_approval.py) is the one writer.

- `approve(org_id, via, by=None, link_id=None)` is one `update_one` on a live organization with `approval` absent, so approving an approved organization writes nothing.
- `revoke(org_id)` is one `update_one` that unsets `approval` on a live organization that holds it.
- Each answers whether it changed anything (`modified_count == 1`), and only a write that did records history, so a double press or a retry records once.
  A write is never a refusal: whether the organization exists is the caller's to say.
- `is_approved(document)` is the one reading, used by the gate, the list the user sees and the site admin's rows.
- `approval_of(by, via, link_id)` builds the document, so an organization is created already holding it (`create_organization` for a site admin) without a second write.

## The gate

`create_owned_market` in [`api/markets.py`](../../../back-end/api/markets.py) refuses a market in an organization that is not approved with 403 "Only approved organizations create markets." (`ONLY_APPROVED_CREATE_MARKETS`), after `organization_refusal`.
It is the one door every market passes (`POST /markets` and `seed_test_markets.py`), so no route checks it again, and `create_market` does not change.
Nothing else reads `approval`, so revoking leaves a market's uploads, imports and runs alone.

`create_organization` in [`api/organizations.py`](../../../back-end/api/organizations.py) approves the organization in the same insert when its creator is a site admin (`created_by_site_admin`).
[`seed_test_markets.py`](../../../back-end/seed_test_markets.py)'s `_test_organization` approves the organization it makes or finds (`operator`, `by` the operator's account), since an operator runs it on purpose.
`GET /organizations` (`get_organizations_for_user`) serves each organization with `approved: bool` and never the rest of `approval`.

## The site admin

An organization's people and their places are in [organization and roles](../../business/concepts/organization-and-roles.md); the site admin holds none of them.

[`site_admin.py`](../../../back-end/site_admin.py) is the one reader of `SITE_ADMIN_EMAILS`, addresses separated by commas, each compared as `normalized_email` spells it.
Unset or empty names nobody, so every `/site-admin/` route refuses everyone: it fails closed.
An entry that is not an address refuses the boot (`check_public_endpoint_defenses`), naming its position and never its text ([security invariants](../conventions/security-invariants.md)).
The site admin is not in the permission tables ([ADR 0019](../../adr/0019-a-markets-permissions-are-a-table.md) keeps it outside a market's table): it acts on organizations and never inside a market.

`GET /check-session` ([`api/users.py`](../../../back-end/api/users.py)) answers `{"email", "siteAdmin"}`; the flag only chooses what a screen draws, and the server judges every request.

## The routes

[`api/site_admin_organizations.py`](../../../back-end/api/site_admin_organizations.py), under `/site-admin/`, each asking `site_admin_refusal` first, so anyone else is refused (403 "Only Conventioner's site admin does this.") before anything is read:

| Route                                            | Does                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `GET /site-admin/organizations`                  | Every live organization, `{id, name, ownerEmail, marketCount, approved, approvedAt, approvedVia}`, by name. |
| `PUT /site-admin/organizations/<id>/approval`    | Approves (`site_admin`) and answers the row; a repeat changes nothing.                                      |
| `DELETE /site-admin/organizations/<id>/approval` | Revokes and answers the row; a repeat changes nothing.                                                      |

The list is three reads, never one per organization: the organizations, their owners' accounts (`get_users_by_ids`) and one aggregate of live markets by organization.
An organization that is not live answers 404 "Organization not found".

## History

Each change is one entry in the organization's [history](../data/history.md), action `approve-organization`, kind `approved` or `revoked`, detail `{"via": ...}`.
Its actor is the redeemer's address for `via: link` and `null` for every other way, so the site admin's address is never served to a club.

## The organizations that existed

[`migrations/migrate_approve_existing_organizations.py`](../../../back-end/migrations/migrate_approve_existing_organizations.py) approves every live organization with no `approval`, `via: existing`, `by` `null`, one conditional write and one history entry each; `--dry-run` lists the count and the ids, never names.
It is idempotent: a second run finds none.
It runs before the deploy ([releasing](../../RELEASING.md#migrate_approve_existing_organizationspy)).

## Tests

- [`test_organization_approval.py`](../../../back-end/tests/test_organization_approval.py): the writer's two conditional writes and their history, the gate, the site-admin routes (refusals before reads, 404, repeats), the session probe and the list's shape.
- [`test_migrate_approve_existing_organizations.py`](../../../back-end/tests/test_migrate_approve_existing_organizations.py): the migration, its dry run and its second run.
- `test_every_route_asks.py` lists the site-admin routes as their own class, outside the rule scoping.
- `FakeOrganizations(approved=True)` in `conftest.py` is the shared fake: tests that create markets get an approved organization unless one says otherwise.

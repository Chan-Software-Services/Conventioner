---
layer: implementation
kind: module
describes:
  - back-end/api/markets.py#create_owned_market
  - back-end/api/organizations.py#create_organization
  - back-end/api/organizations.py#get_organizations_for_user
  - back-end/api/organizations.py#judged_new_name
  - back-end/api/site_admin_organizations.py
  - back-end/api/users.py#check_session
  - back-end/approval_links.py
  - back-end/migrations/migrate_approve_existing_organizations.py
  - back-end/organization_approval.py
  - back-end/seed_test_markets.py#_test_organization
  - back-end/site_admin.py
  - back-end/tests/real_mongo/test_approval_links_on_the_server.py
  - back-end/tests/test_approval_links.py
  - back-end/tests/test_migrate_approve_existing_organizations.py
  - back-end/tests/test_organization_approval.py
---

# Organization approval

Only an approved organization creates markets ([the rule](../../business/rules/only-an-approved-organization-creates-markets.md), [ADR 0052](../../adr/0052-only-an-approved-organization-creates-markets.md)).
The screens that use it are [approving an organization](../../business/flows/approving-an-organization.md).
This node is how the back end keeps it: the field, its writers, the gate, the site admin and the routes.

## The approval field

An organization is approved while its document holds `approval`, `{at, by, via, link_id?}` ([the organization document](../data/organization-document.md)).
`at` is an ISO 8601 UTC instant, `by` the approving person's address or `null`, and `via` one of `site_admin`, `link`, `created_by_site_admin`, `existing` (the migration) or `operator` (the test-market seeder).
Absent means not approved, so an organization made by code that does not say otherwise is unapproved: the gate fails closed.
[`datatypes.Organization`](../../../back-end/datatypes.py) carries it as `approval: Optional[OrganizationApproval]`.

[`organization_approval.py`](../../../back-end/organization_approval.py) writes every change after creation.

- `approve(org_id, via, by=None, link_id=None)` is one `update_one` on a live organization with `approval` absent, so approving an approved organization writes nothing.
- `revoke(org_id)` is one `update_one` that unsets `approval` on a live organization that holds it.
  When the approval names a link (`link_id`), `revoke` first marks that link's claim finished, through `approval_links.finish_claim`, so the links collection keeps one writer.
  A cut between the two writes leaves the organization approved with a finished claim, never unapproved with a claim that reads unfinished, which the link's holder could finish and approve it again.
  An approval with no `link_id` (a site admin's, an existing organization's) has no claim to end.
- Each answers whether it changed anything (`modified_count == 1`), and only a write that did records history, so a double press or a retry records once.
  A write is never a refusal: whether the organization exists is the caller's to say.
- `is_approved(document)` is the one reading, used by the gate, the list the user sees and the site admin's rows.
- `approval_of(by, via, link_id)` builds the document, so an organization is created already holding it (`create_organization` for a site admin) without a second write.

## The gate

`create_owned_market` in [`api/markets.py`](../../../back-end/api/markets.py) refuses a market in an organization that is not approved with 403 "Only approved organizations create markets." (`ONLY_APPROVED_CREATE_MARKETS`), after `organization_refusal`.
It is the one door every market passes (`POST /markets` and `seed_test_markets.py`), so no route checks it again, and `create_market` does not change.
Nothing else reads `approval`, so revoking leaves a market's uploads, imports and runs alone.
Right after it, in the same function, the organization's market quota is asked ([usage limits](usage-limits.md), [what an organization may hold](../../business/rules/what-an-organization-may-hold.md)): an approved organization at its 50 markets is refused 400.

`create_organization` in [`api/organizations.py`](../../../back-end/api/organizations.py) approves the organization in the same insert when its creator is a site admin (`created_by_site_admin`), and records that approval in its history.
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

| Route                                            | Does                                                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /site-admin/organizations`                  | Every live organization, `{id, name, ownerEmail, marketCount, approved, approvedAt, approvedVia, approvedBy}`, by name. |
| `PUT /site-admin/organizations/<id>/approval`    | Approves (`site_admin`) and answers the row; a repeat changes nothing.                                                  |
| `DELETE /site-admin/organizations/<id>/approval` | Revokes and answers the row; a repeat changes nothing.                                                                  |

The list is three reads, never one per organization: the organizations, their owners' accounts (`get_users_by_ids`) and one aggregate of live markets by organization.
An organization that is not live answers 404 "Organization not found".

## Approval links

[`approval_links.py`](../../../back-end/approval_links.py) owns the `approval_links` collection: one record per link, `{id, token_hash, made_by, made_at, expires_at, redeemed?}`.
The site admin makes a link, and a club redeems it once to approve one organization of theirs ([the rule](../../business/rules/only-an-approved-organization-creates-markets.md), [ADR 0052](../../adr/0052-only-an-approved-organization-creates-markets.md)).

**The token is shown once and kept as a hash.**
`make` draws `secrets.token_urlsafe(32)`, stores only `account_secrets.hash_link(token)` and answers `{id, url, endsAt}` with the token in the url's fragment (`/organizations/approval#<token>`), so it reaches no server log.
The list never serves a token, and a token is read from a request's body, never its query.
A link lasts 14 days (`LINK_LIFETIME`): every read asks `expires_at > now()`, since the TTL monitor runs a minute late, and the TTL index removes it after.

**Two indexes, built at boot** by `ensure_approval_link_indexes`: the unique `approval_link_token_hash` on `token_hash` (through `unique_indexes`, naming records by `_id` and never the hash) and the TTL index `approval_link_ttl` on `expires_at`.
`app.py`'s `verify_approval_link_indexes` logs "Refusing to start: ..." and re-raises on either, so the app never runs without them ([lookup indexes](../data/lookup-indexes.md)).

| Route                                         | Does                                                                                                                         |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `POST /site-admin/approval-links`             | Makes a link and answers 201 `{link: {id, url, endsAt}}`: the one time the url is served.                                    |
| `GET /site-admin/approval-links`              | The waiting, unredeemed links, newest first, `{id, madeAt, endsAt}`, no token.                                               |
| `DELETE /site-admin/approval-links/<link_id>` | Withdraws a waiting, unredeemed link; any other answers 404 "That link has already been used or has ended."                  |
| `POST /approval-links/read`                   | The caller's organizations the link may approve, `{token}` in the body; uses nothing up.                                     |
| `POST /approval-links/redeem`                 | Approves one organization of the caller's (`organizationId`) or a new one (`organizationName`) and answers `{organization}`. |

The three `/site-admin/` routes ask `site_admin_refusal` first, so anyone else gets 403 before anything is read.
The two others are the redeemer's own: any signed-in account may call them, and the token is the permission.

**Redeeming is judged in the spec's order**, then claimed, then done:

1. A token that is not text, matches no link, is past its end, was withdrawn or was used by another account is one sentence, `LINK_ENDED` (404, code `approval_link_ended`), so a caller learns nothing about which.
2. A link this account already claimed is finished as a retry (below).
3. The target is judged before the claim, so a refusal uses nothing up: an existing organization must be live and held by the caller as owner or admin (404 "Organization not found" for a stranger or a deleted one, 403 for a member) and not yet approved (409 "<name> can already create markets."); a new one has its name judged as `create_organization` judges it (`OrgsApi.judged_new_name`: 400 blank, 409 a name the caller already holds), and is refused 400 with the organizations-per-account sentence when the caller already owns 10 ([usage limits](usage-limits.md)).
4. **The claim is one conditional write**: `find_one_and_update` on the link with `redeemed` absent and `expires_at` in the future, which sets `redeemed: {at, by_user_id, by_email, organization_id}`, and `new_organization: true` as well when the claim is for an organization still to be made.
   The loser of two redemptions finds no link to claim and is told `LINK_ENDED`.
5. A new organization is made with the claimed id, and `approve(..., via="link", by=<redeemer's address>, link_id=<link id>)` approves it.
6. Once the organization stands approved by the link, the claim is marked finished, `redeemed.approved_at`, by a conditional update of the claim.

**A cut between the claim and the approval is finished by a retry.**
The claim records the redeemer, the target id and whether the target was still to be made, so the same account's retry with the same link makes the organization when it is missing and the claim was for a new one (its name from the retry's `organizationName`) and approves it.
A claim for an existing organization that has since been deleted answers 404 "Organization not found" to any retry and makes nothing, so its id is never given to another organization.
A claim not yet finished is an interrupted redeem, and the same account's retry finishes it.
A retry by the same account that finds the organization approved by this link answers as the redeem did, so a redemption whose answer was lost still reads as done.
A finished claim whose organization is no longer approved by the link, revoked or gone, answers `LINK_ENDED`, so a used link never approves a revoked organization again.
A revoke finishes the claim of the link that approved the organization before it takes the approval, so a lost `approved_at` write and a revoke cannot be mistaken for each other.
Anyone else's retry, a retry that finds the organization approved some other way, and a link gone since are each `LINK_ENDED`.
A target deleted since the claim is 404 and leaves the link claimed.
**Reading a link the caller has claimed and not finished answers `{organizations, resuming: true}`, so a reload after a cut can finish it.**
`read` offers the claim's one organization, by its name, when it stands live, held by the caller as owner or admin and not approved by another way (one this link approved, whose `approved_at` write was lost, is offered, and the retry finishes it); a claim for a new organization not yet made answers `organizations: []`, and the page asks its name again.
The claim of another account, a finished one, a target approved another way, a target deleted (when it was an existing organization) and a target the caller no longer holds are each `LINK_ENDED`.
**One function judges the claim, `approval_links._claim_of`, and both answers act on it.**
It names the claim's state to the account that asks (another account's, finished and still approved by the link, finished and no longer, a new organization to be made, an existing one gone, to be approved, approved by the link and to be marked finished, approved some other way, and the two in which the caller holds no place to approve), reading the claimed organization and writing nothing.
`read`'s offer (`_resumed`) and `redeem`'s retry (`_finish`) branch on its answer alone, so the page's offer and the retry's answer cannot drift apart; `_finish` still checks the caller's place again through `_held` before it approves an unapproved organization, to answer 404 or 403.
An organization made with a fixed id is stored with it as `_id` too, so the same account's two attempts at once meet at the server's unique `_id` index and the second finds it made, where `organizations.id` alone is not unique and would store it twice.

## History

Each approve and revoke is one entry in the organization's [history](../data/history.md), action `approve-organization`, kind `approved` or `revoked`, detail `{"via": ...}`.
So is a site admin's new organization's approval (`via` `created_by_site_admin`, no actor), which `create_organization` records once the organization is stored.
Its actor is the redeemer's address for `via: link` and `null` for every other way, so the site admin's address is never served to a club.

## The organizations that existed

[`migrations/migrate_approve_existing_organizations.py`](../../../back-end/migrations/migrate_approve_existing_organizations.py) approves every live organization with no `approval`, `via: existing`, `by` `null`, one conditional write and one history entry each; `--dry-run` lists the count and the ids, never names.
It runs once: a completed run records its marker in `schema_migrations`, and a second run finds the marker and changes nothing, so a revocation is never undone by it.
It runs before the deploy ([releasing](../../RELEASING.md#migrate_approve_existing_organizationspy)).

## Tests

- [`test_organization_approval.py`](../../../back-end/tests/test_organization_approval.py): the writer's two conditional writes and their history, the gate, the site-admin routes (refusals before reads, 404, repeats), the session probe and the list's shape.
- [`test_approval_links.py`](../../../back-end/tests/test_approval_links.py): make, list and withdraw (site admin only), read and redeem for an existing and a new organization, who may, the order of the refusals, the one sentence, the stored hash never the token, the retry after a cut and the read of an unfinished claim, including a claimant who lost their place in the meantime (refused on the retry when the link had not approved yet, finished when it had), a table of every state `_claim_of` names that a test fails unless it holds a row for each `ClaimState`, and the boot's refusal without the indexes.
- [`real_mongo/test_approval_links_on_the_server.py`](../../../back-end/tests/real_mongo/test_approval_links_on_the_server.py): on a real server, two accounts and one account redeeming one link at once approve one organization, once.
- [`test_migrate_approve_existing_organizations.py`](../../../back-end/tests/test_migrate_approve_existing_organizations.py): the migration, its dry run and its second run.
- `test_every_route_asks.py` lists the site-admin routes as their own class, outside the rule scoping.
- `FakeOrganizations(approved=True)` in `conftest.py` is the shared fake: tests that create markets get an approved organization unless one says otherwise.

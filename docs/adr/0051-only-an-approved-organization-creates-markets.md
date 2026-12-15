---
layer: implementation
kind: adr
describes:
  - back-end/organization_approval.py
  - back-end/site_admin.py
verified: 2026-12-15
sources:
  - T832
status: accepted
---

# Only an approved organization creates markets

The rule it keeps: [only an approved organization creates markets](../business/rules/only-an-approved-organization-creates-markets.md); the node it constrains: [organization approval](../implementation/modules/organization-approval.md).

## Context

Conventioner is free for university clubs, on Vercel Hobby and one 5 GB database.
Anyone who verified an address could create organizations and markets, and so upload floorplans, import files and run the solver and TypeSafe, without end; one stranger could fill the database for every club.
Daniel, who runs Conventioner, decided that not everyone may create a market (H367, H368).

## Decision

**A market is created only in an approved organization.**
An organization is approved while its document holds `approval`, written by [`organization_approval.py`](../../back-end/organization_approval.py) or, for a site admin's new organization, in `create_organization`'s insert, and the check is in `create_owned_market`, the one door every market passes.
Absent is unapproved, so anything that makes an organization without saying otherwise makes an unapproved one.

- **The site admin is named by the deployment**, `SITE_ADMIN_EMAILS`, read by [`site_admin.py`](../../back-end/site_admin.py); unset, nobody is one.
  The site admin approves and revokes on the Approvals page, makes approval links, and an organization the site admin creates is approved as it is made.
- **An approval link approves one organization, once, within 14 days.**
  Its token is stored only as a hash, rides in the address's fragment, and is claimed by one conditional write, so two redemptions never approve two organizations.
  Its redeemer must own or administer the organization, or makes a new one with it.
- **Approval gates creation only.**
  Revoking stops new markets; the organization's markets, and everything done on them, go on, bounded by the usage limits that hold every organization alike.
- **The organizations that existed before are approved by a migration run before the deploy.**

## Alternatives considered

- **API keys given to clients**: rejected; a key names a program, not a person, a club would share one secret that leaks, and its organizers would still sign in as people.
- **The site admin as a role in the permission table**: rejected; it acts on organizations, never inside a market, and a row in the table would give it one on every market.
- **A flag on the site admin's account, set by a script against production**: rejected; it needs a production write to change, where a variable needs a redeploy.
- **An approval link bound to an address**: rejected; a club's organizer may not have an account yet, and single use, the 14 days, Withdraw and Revoke already bound a link that leaks.
  Unlike an invitation (ADR 0047), the link places nobody in anything: it approves an organization its redeemer already runs or makes.
- **Gating every costly action, not only creation**: rejected; a revoked club may be mid-market with vendors waiting, and the usage limits bound what any organization can store or run.

## Consequences

- An organizer with no approved organization sees "Only approved organizations create markets." where "New market" was, and every organization made after the deploy waits for Daniel.
- Every local and CI stack names the fixture organizer as site admin, so the E2E suite's organizations are approved as the fixture organizer makes them, and a spec approves one another account makes.
- The site admin's address never reaches a club: the history entries it makes have no actor.

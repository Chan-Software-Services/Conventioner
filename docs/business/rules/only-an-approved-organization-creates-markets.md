---
layer: business
kind: rule
describes:
  - back-end/organization_approval.py
  - back-end/api/markets.py#create_owned_market
  - back-end/api/markets.py#ONLY_APPROVED_CREATE_MARKETS
verified: 2026-12-15
sources:
  - T832
---

# Only an approved organization creates markets

An organization may create markets only while Conventioner's site admin has approved it; a market is refused in any other with "Only approved organizations create markets."
Revoking an approval stops new markets and nothing else: the organization's existing markets go on as they are.

## Why

Anyone with a verified address may make an organization, and a market lets them upload floorplans, import files and run the solver.
Without approval one stranger could fill Conventioner's one database for every club, so approval keeps it free for the clubs it is for and bounds what it holds.
Approval gates creation alone: a club mid-market with vendors waiting is never stopped.
An organization that is not approved still has its people, its invitations and its history.
An approval belongs to the organization: a transfer of ownership keeps it, and deleting the organization deletes it.

## Who may

- Conventioner's site admin, a person the deployment names, approves and revokes by hand, from the list of every organization.
- An organization a site admin creates is approved as it is made.
- The organizations that existed when approvals began were approved together by a migration, run before the deploy.
- An organization the test-market seeder makes is approved by it, since an operator runs it on purpose.
- The site admin acts on organizations and never inside a market, so it is not a role in [what each role may do](what-each-role-may-do.md).

## What is recorded

Each approval and each revocation, except an approval given as the site admin creates the organization, is one entry in the organization's [history](../../implementation/data/history.md): how it was approved, and, only when a club member approved it with an approval link, who.
The site admin's address is never shown to a club.

## Where it is kept

- [Organization approval](../../implementation/modules/organization-approval.md): the field, its writers, the gate and the routes.
- [The organization document](../../implementation/data/organization-document.md): the `approval` field it stores.
- [Guards](../../implementation/modules/guards.md): the gate in `create_owned_market`, beside the move guards.
- [Test data](../../implementation/testing/test-data.md): the seeder and the shared fake approve their organization.
- [`create_owned_market`](../../../back-end/api/markets.py), the one door every market passes, and [`organization_approval.py`](../../../back-end/organization_approval.py), which writes every change after creation.
- [ADR 0051](../../adr/0051-only-an-approved-organization-creates-markets.md), the decision and what was rejected.

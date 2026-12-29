---
layer: implementation
kind: adr
describes:
  - back-end/organization_look.py
status: accepted
---

# An organization's look lives on the organization alone, and every reader reads it live

The nodes it constrains: [the organization document](../implementation/data/organization-document.md) and [the market document](../implementation/data/market-document.md).

## Context

An organization sets one colour and a logo, to be drawn on its markets' pages, in the workspace and in the vendor's code email.
A `theme` field stood on every market and every organization, with nothing that set or applied it.
A market could copy the look as it is made, override it, or hold nothing.

## Decision

The look is one field, `look`, on the organization document, and a market holds nothing of it.
[`organization_look.py`](../../back-end/organization_look.py) is its only reader and writer, and every read that shows it asks at that moment, an archived market's included.
`theme` leaves both models; a stored one is ignored and never served.
The colour is stored as it was picked, its letters in lower case, and no computed colour is stored: the words on it, its hover, its edges and its shades are left to be computed by whatever draws them.

## Consequences

- A change reaches every market at once, and an archived market does not keep the look it ran with.
- A market cannot differ from its organization.
- Any colour is accepted, so whatever stands on it must be computed, never written as a fixed token.

## Considered and rejected

- **A copy on each market**: a change would have to be written to every market, and an old one would drift.
- **An override per market**: a second place to look for one answer, asked for by nobody.
- **Storing the computed colours**: a change of the rule would need a migration.
- **A second colour picked by the organizer**: two picked colours can clash or be unreadable on each other, and one left out gives a flat page; shades of the one colour always go together.

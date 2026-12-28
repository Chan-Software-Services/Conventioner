# Data

Part of the [knowledge graph](../../README.md), implementation layer.
Every file here but this one is a node of kind `data`, named in kebab-case.

A data node describes one stored shape: the collection, the spelling of its keys, each field that matters, its indexes and migrations, and the single module that owns it.
`describes` is required.

## Nodes

One line per node, sorted by file name.

- [The application document](application-document.md) - an application's answers and review state, stored snake_case, one per applicant per market
- [Connected apps' stored shapes](connected-apps.md) - a connected app's request for consent, answered once and kept as hashes, and the client documents fetched for it
- [The integrity invariants](integrity-invariants.md) - the facts the stored documents keep at rest, each a pipeline the production integrity check runs, with the page it comes from, and the rules that have none
- [Lookup indexes](lookup-indexes.md) - every field a document is looked up by, indexed at boot from one list, and the unique indexes owned elsewhere
- [The market document](market-document.md) - the canonical camelCase form, the stored slug, `phase` and `isDraft`, the boot refusal and the schema contract
- [The organization document, and roles](organization-document.md) - organizations, a market's roles map, and what membership gives
- [Payments, and what a vendor owes](payments.md) - each vendor's amount owed per table-day and the payments recorded, kept apart from the application for organizers alone
- [The market's history](history.md) - every change on a market and on an organization itself, who made it, and when; Assignment history is it narrowed to the `assign` action
- [Users, and the one spelling of an address](users-and-email.md) - organizer accounts, and one address as one account

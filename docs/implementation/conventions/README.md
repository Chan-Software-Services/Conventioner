# Conventions

Part of the [knowledge graph](../../README.md), implementation layer.
Every file here but this one is a node of kind `convention`, named in kebab-case.

A convention node states a rule for all code that no one module owns: the rule, why, how it is enforced (a test, a lint, a check), and what breaks it.
`describes` is required.
The design language is the convention node [`design-system.md`](../../design-system.md), where it stands.

## Nodes

One line per node, sorted by file name.

- [A request value is a string](a-request-value-is-a-string.md) - `string_field()`: a body value reaches a query only as a string, and any other type reads as absent
- [An exception never reaches a client](an-exception-never-reaches-a-client.md) - `client_errors`: a refusal raises its status and our copy, anything else is logged and answered a bare 500
- [Code holds no comments](code-holds-no-comments.md) - `comment-check` and its baseline in CI and the gate: what counts, the allowlist, how to lower it, where each kind of comment's knowledge goes
- [Copy carries no AI tells](copy-carries-no-ai-tells.md) - `smells/no-copy-tell`, `smells/sentence-case`, `smells/no-decorative-icon` and the eyebrow-class ban in `lint:check`: each tell and its message, where the rules apply, how an exception is written, where the word lists come from
- [Dialogs](dialogs.md) - `AppDialog`: a native form in a modal, Enter, focus, closing, and a dialog opened from a dialog
- [Every button wears a shared style](every-button-wears-a-shared-style.md) - `buttons/shared-style` in `lint:check`: which style is for what, how a kind of its own is named, the list that only shortens, what the rule cannot see
- [Every control is named](every-control-is-named.md) - a name for every control, the named-controls walk, no ring on a field, answers as links
- [Every market page has an address](every-market-page-has-an-address.md) - `/markets/:marketId/...`, `marketPath()`, the landing, the redirects
- [One market, from the server](one-market-from-the-server.md) - one store, a re-read after every write, nothing in the browser, facts served on the market
- [Security invariants](security-invariants.md) - no control keyed on an insecure default: the boot requirements, the one escape hatch, secrets read when asked
- [Two features never share a line](two-features-never-share-a-line.md) - a list features grow is one item a line in a stated order, a table whose rows they edit is one block per row, and where a new feature's row goes
- [Unsaved work asks before it is dropped](unsaved-work-asks-before-it-is-dropped.md) - `useUnsavedWork()`: the browser's question on unload, "Leave without saving?" or the screen's own question, with "Save it", on a move in the app, never to sign-in
- [Which module may import which](which-module-may-import-which.md) - in the back end, no shared module imports a route module and no module joins a circle of imports: the kinds of module, what to do instead, how to split one, the list that only shrinks

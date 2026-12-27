---
layer: implementation
kind: adr
describes:
  - front-end/e2e/helpers/pictureDifference.ts
  - front-end/e2e/helpers/pinnedBrowser.ts
  - front-end/e2e/pinned-browser.json
status: accepted
---

# The key screens' pictures are kept in git, drawn in a pinned container and compared exactly

The node it constrains: [the key screens' pictures](../implementation/testing/the-key-screens-pictures.md).

## Context

No check measured spacing, corners, shadows or a readable shift of colour, so an unplanned change of look was found by a person.
A browser draws text by its machine's fonts and settings: the same page came out different on a developer's Arch machine and on CI's Ubuntu, and byte for byte the same in one container on both.
Playwright's own comparison lets through what it takes for anti-aliasing, a 1 px corner among it, and at its default threshold a primary green 8% darker.

## Decision

**Ten key screens have their pictures committed beside the spec that draws them, and every pixel is compared.**
The spec connects to the browser of Playwright's own container image, pinned by version and digest in [`pinned-browser.json`](../../front-end/e2e/pinned-browser.json), at the installed `@playwright/test`'s version.
[`pinnedBrowser.ts`](../../front-end/e2e/helpers/pinnedBrowser.ts) starts the container for the spec alone and removes it, so the spec runs in the E2E suite, in its serial pass, and is chosen by the test map.
[`pictureDifference.ts`](../../front-end/e2e/helpers/pictureDifference.ts) compares and draws the difference.

## Consequences

- A change of look on a key screen fails until its pictures are made again in the same pull request, where old and new stand side by side.
- An upgrade of Playwright draws every picture again and replaces each that differs, in the same pull request.
- Each picture made again stays in the repository's history: 19 pictures are about 2 MB.
- The pictures are made on Linux x64 alone.

## Considered and rejected

- **The runner's own browser**: it matched the container in CI, but the developer's machine tried did not, and a runner update would turn the check red with no change of ours.
- **`toHaveScreenshot`**: it passes differences this check exists to catch.
- **A hosted service for comparing pictures**: an account and a bill for what the pull request's changed files show already.
- **A CI job of its own**: it would start the stack a second time and take one of the 20 jobs a run may hold.

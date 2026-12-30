---
layer: implementation
kind: convention
describes:
  - front-end/eslint-suppressions.json
  - front-end/eslint.config.ts
  - front-end/eslint/ownButtons.ts
  - front-end/eslint/sharedButton.ts
  - front-end/src/__tests__/everyButtonWearsASharedStyle.test.ts
---

# Every button wears a shared style

**Every button of the app wears one of the shared styles of `primitives.css`, is a kind named for its file with a reason, or is one of the places counted when the rule came, and `lint:check` refuses any other.**
A button styled where it stands looks close to the others and answers the pointer, a press and a phone's finger in its own way, so the app drifts one button at a time.

## The rules

**Take the style by what the button is.**
Each is drawn, in its states, at `/dev/components/primitives` ([the component library](../modules/component-library.md)), and [the primitive layer](../../design-system.md#the-primitive-layer) says how each behaves.

- `.btn` with an intent, `.btn--primary`, `.btn--secondary` or `.btn--destructive`: an action in a box.
  `.btn--sign` beside them is the square form, for a sign that stands as a control of its own, such as an arrow; it is no intent, so it needs one too.
- `.quiet-sign`: a sign that belongs to the thing it sits on, such as a cross that closes or clears, a row's three dots or a menu's opener.
- `.link-button`: a button that reads as a link.
- `.menu-row`: a row of a menu that opens.
- `.tab`: a tab, a button with `role="tab"`.
- `.add-row`: the button that adds a row to a plan card.

The screen's own class may stand beside the style to place the button (a margin, a grid place), never to draw it again.

**A bound class gives the style on every branch**, in words the rule can read: a string, a template with no expression, an array, or a choice between them by `? :`, `&&`, `||` or `??`.
A variable, an object or a template with an expression adds no name, so a button whose style comes only from one is refused, not passed; write the names out in the template.

**A kind of its own is named, with its reason.**
It is right when the button is a thing no shared style draws, such as a whole row that opens, a seat or a day of the calendar, and not when a shared style is nearly it.

1. Add the file, the class and the reason to [`ownButtons.ts`](../../../front-end/eslint/ownButtons.ts).
   The class is excused in that file only.
2. Add how many buttons of the file wear it to `WEARERS`, and raise the count of named classes, in [`everyButtonWearsASharedStyle.test.ts`](../../../front-end/src/__tests__/everyButtonWearsASharedStyle.test.ts).

Never turn the rule off with a comment, an `eslint-disable` one or an `eslint` one that sets it to `off` or `0`: the same test lints the Vue files under `src/` with every such comment ignored, and fails on a button one hides.

## The list of places that stand

[`eslint-suppressions.json`](../../../front-end/eslint-suppressions.json) counts, by file, the buttons that broke the rule when it came.
It is ESLint's own list of bulk suppressions and holds this rule alone, and it only gets shorter: never add to it.

**To shorten it**, in `front-end/`:

1. Give the button its shared style, and delete the rules that drew it.
2. Run `npx eslint . --prune-suppressions`, then `npm run format`.
3. Lower `MOST_PLACES_ON_THE_LIST` in the test to the list's new total.

**To settle a conflict in it**, take `dev`'s side of the file, then run the same two commands: the prune takes out what your branch moved.
Set `MOST_PLACES_ON_THE_LIST` to the total that leaves.

**A listed file can trade one button for another**: when one moves to a shared style and a new one comes in bare, the count is the same and lint passes.
So a review of a file on the list looks for a new button in it.

## How it is enforced

`buttons/shared-style` ([`sharedButton.ts`](../../../front-end/eslint/sharedButton.ts)) is an error in the object `app/buttons-wear-a-shared-style` of [`eslint.config.ts`](../../../front-end/eslint.config.ts), for every Vue file under `src/` but those of `src/__tests__/` and `src/dev/`, whose entries draw proposals.
It runs with `npm run lint:check`, in CI and in the gate ([CI and the gate](../testing/ci-and-the-gate.md#the-constructs-reviews-kept-finding)).

To the rule, a button is a `button` element, an element whose `role` is `button`, an `input` whose type is `button`, `submit`, `reset` or `image`, and a `<component :is>` that is `'button'`.
The value counts when the template writes it out, on any branch of an expression.

ESLint fails a file with more places than the list counts, and one with fewer, naming `--prune-suppressions`.
It passes an entry for a file that is gone and a button a comment hides, so the unit test holds that each listed file exists, that the list is no longer than its number, that each file has as many places as the list counts when ESLint ignores its comments, and that each named class is on as many buttons of its file as are counted.

## What the rule cannot see

- **A button drawn by a render function**: it reads templates only.
  The app has none.
- **A `role`, a `type` or an `is` the template does not write out**, one from a variable or a `v-bind` object: the element is taken for no button and passes, where a `button` whose classes cannot be read is refused.
- **A second button in a named class**: a named kind excuses its class for every button of its file, so the count in `WEARERS` is what fails when a new one borrows it.
- **What the CSS draws**: the shared styles sit in the `global` layer, so a component's own rule left on the button wins over them, and the button passes while it looks as it did.
- **Whether the style is the right one**, a `.link-button` on an action that should be a `.btn`: review reads it.

The sign-only `.btn` buttons of `DayMap.vue`, and the layout's zoom and shortcuts buttons, wear the shared outlined button already, so they stay as they are.

## What breaks it

- A `.btn` with no intent, or an intent with no `.btn`.
- A style given on one branch of a condition and not on the other.
- A class named in `ownButtons.ts` to pass lint, for a button a shared style draws.
- An entry added to the list, or its number raised.

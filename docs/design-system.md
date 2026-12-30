---
layer: implementation
kind: convention
describes:
  - DESIGN.md
  - front-end/e2e/a-closed-side-panel-draws-nothing.spec.ts
  - front-end/e2e/a-focused-button-moves-nothing.spec.ts
  - front-end/e2e/a-links-halo-appears-at-once.spec.ts
  - front-end/e2e/contrast-measure.spec.ts
  - front-end/e2e/focus-sweep-detectors.spec.ts
  - front-end/e2e/helpers/classicBars.ts
  - front-end/e2e/helpers/contrastSweep.ts
  - front-end/e2e/helpers/focusSweep.ts
  - front-end/e2e/helpers/layoutDetectors.ts
  - front-end/e2e/helpers/screenSweeps.ts
  - front-end/e2e/helpers/screens.ts
  - front-end/e2e/layout-detectors.spec.ts
  - front-end/e2e/no-in-app-scroll-bar.spec.ts
  - front-end/e2e/screen-sweeps-markets-to-assignments.spec.ts
  - front-end/e2e/screen-sweeps-plan.spec.ts
  - front-end/e2e/screen-sweeps-vendors-to-signed-out.spec.ts
  - front-end/e2e/sizing-model.spec.ts
  - front-end/e2e/the-brand-reaches-the-browser.spec.ts
  - front-end/e2e/the-code-field.spec.ts
  - front-end/e2e/the-component-library-components.spec.ts
  - front-end/e2e/the-component-library-export-vendors.spec.ts
  - front-end/e2e/the-component-library-primitives.spec.ts
  - front-end/e2e/the-door-on-a-phone.spec.ts
  - front-end/e2e/typography.spec.ts
  - front-end/index.html
  - front-end/public/manifest.webmanifest
  - front-end/scripts/brand-icons.ts
  - front-end/scripts/design-md-content.ts
  - front-end/scripts/design-md.ts
  - front-end/src/__tests__/designMd.test.ts
  - front-end/src/__tests__/designTokenGate.test.ts
  - front-end/src/__tests__/everyIconIsUsed.test.ts
  - front-end/src/__tests__/everyScrollerIsAScrollBox.test.ts
  - front-end/src/__tests__/noFieldOrButtonHeightIsTypedByHand.test.ts
  - front-end/src/__tests__/spacingScale.test.ts
  - front-end/src/__tests__/support/intersection.ts
  - front-end/src/__tests__/support/sfcStyles.ts
  - front-end/src/__tests__/theBrandHasOneFolder.test.ts
  - front-end/src/assets/base.css
  - front-end/src/assets/brand/
  - front-end/src/assets/main.css
  - front-end/src/assets/primitives.css
  - front-end/src/components/AuthCard.vue
  - front-end/src/components/BandedPage.vue
  - front-end/src/components/BarLedger.vue
  - front-end/src/components/ChoiceField.vue
  - front-end/src/components/CodeInput.vue
  - front-end/src/components/FileDropZone.vue
  - front-end/src/components/FilterToggles.vue
  - front-end/src/components/ListFrame.vue
  - front-end/src/components/MoveButtons.vue
  - front-end/src/components/NameList.vue
  - front-end/src/components/OrderedList.vue
  - front-end/src/components/OrganizationBand.vue
  - front-end/src/components/OrganizationLogo.vue
  - front-end/src/components/PagedList.vue
  - front-end/src/components/PhaseBadge.vue
  - front-end/src/components/PinnedTools.vue
  - front-end/src/components/RowGroup.vue
  - front-end/src/components/RowMenu.vue
  - front-end/src/components/SearchPicker.vue
  - front-end/src/components/SegmentedControl.vue
  - front-end/src/components/SidePanel.vue
  - front-end/src/components/StepHeader.vue
  - front-end/src/components/SummaryCard.vue
  - front-end/src/components/ToolGroup.vue
  - front-end/src/components/ToolRow.vue
  - front-end/src/components/application/LongQuestion.vue
  - front-end/src/components/charts/
  - front-end/src/components/elements/ElementSettingContainer.vue
  - front-end/src/components/icons/
  - front-end/src/utils/organizationLook.ts
  - front-end/src/utils/splitBar.ts
  - front-end/src/utils/useFold.ts
  - front-end/src/utils/useGroupFolds.ts
  - front-end/src/utils/useOrganizationLogo.ts
  - front-end/src/utils/useOrganizationLook.ts
  - front-end/src/utils/utils.ts#getDateRange
  - front-end/src/utils/utils.ts#getDatesInWords
  - front-end/src/utils/utils.ts#getFormattedDate
  - front-end/src/utils/utils.ts#getShortDate
  - front-end/src/utils/utils.ts#getTimestampTime
  - front-end/src/utils/utils.ts#oneLine
  - front-end/src/utils/verdicts.ts#statusChip
  - front-end/stylelint.config.js
sources:
  - wayfinding/claims-and-room/map
  - wayfinding/claims-and-room/01
  - wayfinding/claims-and-room/07
  - wayfinding/readable-journey/03
  - wayfinding/readable-journey/06
  - wayfinding/readable-journey/map
  - wayfinding/the-assignment-tab/02
  - wayfinding/the-plan-uses-its-space/01
  - wayfinding/the-market-frame/01
  - wayfinding/the-market-frame/map
  - wayfinding/the-order-of-the-work/map
  - wayfinding/the-plan-uses-its-space/map
  - E16
  - E15/F01/S01
  - E17/F01
  - E22/F04/S01
  - E26/F07
  - E26/F10/S01
  - E09/F01
  - E21/F04
  - E35/F03/S01
  - E21/F04/S01
  - E28/F03/S01
  - E28/F04/S02
  - E15/F01/S02
  - E38/F01/S01
  - E38/F08/S03
  - E38/F05/S01
  - E38/F15/S01
---

# Conventioner's design language

This file is the single statement of what Conventioner looks like.
[`DESIGN.md`](../DESIGN.md) is the short contract it stands behind, generated from the CSS for agents to read first ([below](#the-contract-agents-read-designmd)).
It exists because the product did not have one: 12,211 lines of CSS across 71 scoped `<style>` blocks, each re-deciding radius, spacing, type and colour from scratch.
The evidence is `.lavish/aesthetics-2026-09-20.html`; the decisions were taken on 2026-09-20.

A value not in this file does not belong in a component.
The product had no shared component layer, and that was the root cause of everything aesthetic: at the walk, 17 radius declarations, 24 font sizes, 32 spacing values, and 351 hardcoded hex colours against 704 token uses.
Do not add a 72nd set of local decisions: reach for the tokens and the primitives.
[`front-end/src/assets/base.css`](../front-end/src/assets/base.css) is where these become tokens, [`front-end/src/assets/primitives.css`](../front-end/src/assets/primitives.css) holds the primitives, and the checks in `E16/F01` and `E16/F02`, among them the Stylelint rules of [`front-end/stylelint.config.js`](../front-end/stylelint.config.js), are what keep them there.

## How this was decided

Two halves, decided differently, and it matters which is which.

- **The card idiom was extracted, not invented.** The screens `E09` through `E13` built had already converged on something coherent - 6px controls, 10px cards, a three-layer shadow, 12px gaps. That is written down below as it was found.
- **The type and spacing scales were authored.** There was nothing to extract: 24 font sizes using essentially every integer from 11px to 20px, and 32 spacing values, means no file ever chose a _step_ - they each chose a pixel.

That distinction matters when something looks off: a screen that disagrees with the card idiom is a bug, while one that disagrees with a scale is code not yet migrated.

Consequence, accepted when this was decided: **conforming to the scales changes screens that currently look fine.** Roughly 116 declarations at 13px and 15px were re-homed one at a time, by judgement, because a caption and a dense table cell both sat at 13px and want different answers.
None is left.

## Type

Two families, and only two, and the browser's own monospace for a key or a code.
Each is a token in `base.css`, and a rule names a family only through its token, never the face: outside `base.css` and `primitives.css`, Stylelint holds `font-family` to the three tokens or `inherit` ([what keeps this true](#what-keeps-this-true)).

| Role            | Family      | Token            | Notes                                            |
| --------------- | ----------- | ---------------- | ------------------------------------------------ |
| Headings        | `Merge One` | `--font-display` | Deep descenders; never give it a tight line box. |
| Everything else | `Outfit`    | `--font-ui`      | The product's real UI face.                      |
| A key or a code | `monospace` | `--font-code`    | The browser's own monospace.                     |

Both ship as WOFF2 from `front-end/public/fonts/`, converted losslessly from Google Fonts' TTFs with the variable `wght` axis kept; a new face ships as WOFF2 too.
Both fonts are under the SIL Open Font License; Outfit's copy of it sits beside the font in `public/fonts/Outfit/OFL.txt`, and Merge One's licence file does not ship yet.
Outfit's face declares `font-weight: 100 900`: without it the face claims `normal` alone, and every 600 is a smear the browser synthesises from the regular.

**A heading's space comes from a font file of the app's own.**
Merge One maps neither the space (U+0020) nor the no-break space (U+00A0), in the file the app ships and in the one Google Fonts publishes alike, so each device once drew a heading's gaps from its own fallback font and one heading was a different width on each.
`public/fonts/HeadingSpace.woff2`, 352 bytes, is a font named `Conventioner Heading Space` that holds none of Merge One's or Outfit's outlines and maps those two characters, and no other, to one empty glyph 0.278 em wide.
Its glyph 0, which the format requires and no character maps to, is a plain box.
A second `@font-face` rule of family `Merge One` in `main.css` takes that file as its source and holds `unicode-range: U+0020, U+00A0`, so a heading's letters come from Merge One and its spaces from the app's file.
The file holds Merge One's own ascent, descent, line gap, x-height and cap height (0.91, 0.267, 0, 0.493 and 0.679 em), so whichever of the two faces an engine measures a line by, its height, its baseline and its `ex` are the same.
No rule resizes a face or overrides a metric.
`npm run heading-space-font` in `front-end/` writes the file from [`front-end/scripts/heading-space-font.ts`](../front-end/scripts/heading-space-font.ts), with Node's own modules and no package.
The Merge One file itself is never edited to gain a space: its licence reserves the name "Merge" to the font as published, and [`everyFamilyDrawsItsOwnSpace.test.ts`](../front-end/src/__tests__/everyFamilyDrawsItsOwnSpace.test.ts) holds the shipped file to a fixed SHA-256, so an edit to it fails.
The same test reads the font files and fails when a family of `main.css` has no shipped face that maps its space or its no-break space, when the file of a family's space and the file of its letters differ in a metric a line is laid out by, when a `@font-face` rule resizes a face or overrides a metric, when a heading's space is not 0.278 em wide or draws anything, when its file maps another character, goes by a name not the app's own or does not hold the tables the script writes, and when the faces the exported layout image embeds are not the ones `main.css` declares.
Chromium asks for a face's file only when a page draws a character in its range, and for the space's file only once the letters' file has arrived, so with nothing more a heading's gaps move by a fraction of a pixel for the time of one request.
So [`main.ts`](../front-end/src/main.ts) calls `loadTheHeadingSpace` in [`front-end/src/utils/headingSpace.ts`](../front-end/src/utils/headingSpace.ts) once as the app boots, which calls `FontFace.load()` on the one face of `document.fonts` whose range admits a space and no letter.
In Chromium, where it was measured, that is one request for the 352-byte file as the app boots, before any heading is drawn, and none for the letters' file on a screen with no heading.
In Firefox and Safari `FontFace.load()` is specified to fetch the same one file, which was not seen in either.
Safari was not run at all: that a line there is the same height with a space as without is reasoned from the two files' equal metrics.
0.278 em is the space of Arial, Helvetica and Liberation Sans, so a device whose `sans-serif` was one of them, and which places text by the fraction of a pixel, draws a heading as wide as it did and wraps it where it did.
Two kinds of device draw the space wider than their fallback did, and on them a very long heading on a phone may take one more line, with nothing cut off.
The headless Chromium the E2E suite runs, measured on a Linux machine, draws a web font's advance in whole pixels and a system font's by the fraction, so there a 20px space went from 5.56px to 6px: the result view's table code, built from a section's name, takes a third line at 390px wide when the name is as long as the screens fixture's "Mezzanine and the long gallery by the loading doors".
Android's fallback, Roboto, drew a space of about 0.248 em, so each space of a heading grows about 0.03 em there.

**The family is `Outfit`, not `Outfit Regular`.** The old name put a _weight_ in the _family_ slot, which is why nobody added the other weights: static Medium, SemiBold and Bold files shipped alongside the variable Outfit, which covers the whole axis, and none of them were ever declared. The variable face (`public/fonts/Outfit-VariableFont_wght.woff2`) is the only Outfit that ships now; the unused statics are gone. 65 declarations asked for 500, 600 or bold and got a browser-synthesised smear of the regular.

`Inter` is retired. `body` declared it while 354 component rules named a face of their own - 274 Outfit, 80 Merge One - so Inter survived in 2 rules and in the one place nothing overrode it: form controls, which do not inherit `font-family` and fell through to the user agent's Arial instead.

**Form controls do not inherit `font-family`.**
The reset in [`front-end/src/assets/main.css`](../front-end/src/assets/main.css) gives `button`, `input`, `select` and `textarea` `font: inherit`, which lands on Outfit only because `body` names it: the same reset while `body` declared Inter would have made every control Inter and left the Outfit rules around them as they were, so `body` became Outfit first (E15/F01/S01).
`font` is a shorthand and carries `line-height` too, and a control's height is its line box, so the reset pairs it with `line-height: normal`.
[`everyControlRendersInOutfit.test.ts`](../front-end/src/__tests__/everyControlRendersInOutfit.test.ts) parses `base.css` and `main.css` as they ship, and holds that `body` names `--font-ui`, whose first family is Outfit, and that a rule of those two sheets gives each of the four controls `font: inherit`.
It asks for the shorthand, which brings the size and the weight with the family, since a control left at the browser's own 13.3333px is as wrong as one left in Arial.
It checks that the inheriting rule exists, not that nothing later overrides it, and for the controls it does not read a component's `<style>`: [`e2e/typography.spec.ts`](../front-end/e2e/typography.spec.ts) walks what the browser draws.
A computed `font-family` is what the page declared, not what the browser painted, so the walk also asks `document.fonts` that the faces a screen's elements name have loaded.
It asks only for those, since a browser loads a webfont when something uses it, and a declared face that nothing on a screen uses is never loaded there.
It fails on a user-agent default rather than holding a list of allowed faces, which whoever added a face would have to update: what it catches is a face nobody chose.
It reads a control with no text of its own too, since an empty `<input>` still draws its placeholder and its typed value in the face it inherited.
It also fails on the word `Inter` in any `.css`, `.vue` or `.ts` file under `src` but itself, outside `/* */` and whole-line `//` comments, which may name it to say why it went.

Of those 274 Outfit declarations, 273 only restated what `body` now says and are gone; the surviving one opts a chip back out of a heading that sets Merge One around it. `front-end/src` went from 363 `font-family` declarations to 92, and now names a face in CSS only in the three `@font-face` rules of `main.css` and two font tokens of `base.css`, `--font-ui` and `--font-display`.
The layout's SVG text (the map, its table and its row preview) and the printed layout's PNG name `Outfit` and `Merge One` in their own `font-family` attributes and font stacks, outside the CSS, and `textWidthPx` in [`front-end/src/components/layout/layoutDrawing.ts`](../front-end/src/components/layout/layoutDrawing.ts) defaults its `family` argument to `Outfit`, which measures the layout's words, the printed layout's among them.

### The scale

Six steps. Adjacent 1px steps are not distinguishable, so they carry no meaning - they only let two screens disagree.

| Step         | Size | Use                                                |
| ------------ | ---- | -------------------------------------------------- |
| `--text-xs`  | 12px | Captions, metadata, table labels, chips            |
| `--text-sm`  | 14px | Body, form fields, buttons, list rows              |
| `--text-md`  | 16px | Lead paragraphs, emphasis within body              |
| `--text-lg`  | 20px | Section headings, card titles                      |
| `--text-xl`  | 26px | Page and screen titles                             |
| `--text-2xl` | 32px | Display figures - the assignment summary's numbers |

Nothing below 12px, which is the readable minimum.
No `font-size` in `front-end/src` is smaller.

The public map's market name is its one display heading (T465): Outfit at 600, `--text-2xl` at a desk and `--text-xl` at 640px and under, the nearest steps to the 30px and 25px of the release walk's prototype, whose 700 the weight rule below refuses.

### Line height

`--leading` is running text's line height, 1.6 times the size, which `body` sets and every line box inherits.
A box placed on a line's middle is placed by it, never by a pixel written by hand: a dialog's close stands half of `--text-lg` times `--leading` below the title's top, on its first line ([dialogs](implementation/conventions/dialogs.md)), and the vendor drawer's close on its name's line the same way (T422).
Such a line sets `line-height: var(--leading)` itself, so a parent's line height cannot move it from under the box.

### Weight

`400` and `600` only, both as real loaded faces. `500` reads as 400 at these sizes and just doubles the number of things to keep in step; `700` is heavier than this type wants.
[`everyWeightIsALoadedFace.test.ts`](../front-end/src/__tests__/everyWeightIsALoadedFace.test.ts) fails on a `font-weight` written as a number, `normal` or `bold` in a `.css` or `.vue` file under `src` that no face `main.css` declares for its family covers, and on one other than 400 or 600.
Both checks are needed, since Outfit's variable face covers every weight, so another one would creep in with nothing looking broken.
It is read per family, since Merge One ships one weight and a bold Merge One heading is synthesised however many weights Outfit covers.
A rule that sets a weight and names no family, or `inherit`, is measured against the body face.
It does not see a weight set from TypeScript, by the `font` shorthand or by an SVG `font-weight` attribute, as the layout's text carries.

**Weight does not inherit here.**
The global reset in `base.css` gives every element `font-weight: 400`, so a span inside a 600 cell is 400 until it says otherwise.
The one exception is bold text: `base.css` gives `strong` and `b` 600 after the reset, so a bare `<strong>` is bold without a rule of its own.
A span that follows its parent's weight says so with `font-weight: inherit`, as a `FilterToggles` toggle's label and count take their button's, 600 when it is pressed.
A rule that makes a drawn name bold therefore reaches the elements that draw it: the placement dialog's occupant and swap names give every piece of an `EmailAddress`, which draws an address in spans of its own, 600 with `:deep(*)`, and a whole table's occupant on the Assignments page takes 600 on `VendorIdentity`'s name itself (`.vendor-identity-name`), since on the wrapper it reaches nothing.

**A CSV column's heading reads on one line.**
A Google Form writes each question as asked, line breaks and all, so the import's ledger and the proposal's ledger pass a heading through `oneLine` in [`utils.ts`](../front-end/src/utils/utils.ts), clamp it to two lines and give the whole of it as hover text.

## Spacing

A 4px grid, seven steps, plus one exception.

| Token        | Value |
| ------------ | ----- |
| `--space-1`  | 4px   |
| `--space-2`  | 8px   |
| `--space-3`  | 12px  |
| `--space-4`  | 16px  |
| `--space-6`  | 24px  |
| `--space-8`  | 32px  |
| `--space-12` | 48px  |

**The one exception is a 2px hairline**, for gaps between an icon and its label or between two lines of the same field. It is not a step and nothing should be laid out on it.

The largest migration cost was here: **10px was the second most-used spacing value in the product (87 uses)** and is on no grid, so each one went to 8 or 12 by judgement.
The migration was called done while `src` still declared raw 10px, 6px and 5px well over a hundred times, because nothing refused one; since T81 Stylelint does (below).
A badge or pill pads `--space-hairline` by `--space-2`, as the chip primitive does, and a notice pads `--space-2` by `--space-3`.
The space between two items of a list exceeds the space inside one, so the eye groups by proximity: the form builder's questions stand `--space-6` apart, over the `--space-2` between a question's rows (`.field-item` in [`FormBuilder.vue`](../front-end/src/components/application/FormBuilder.vue), over the gap of `.field-card` there and of `.field-editor` in `FormFieldEditor.vue`, E17/F03/S01).
A raw pixel that is not spacing, such as a tab's `-1px` margin over a border, carries a `stylelint-disable-next-line` that says so.

**What a margin, a padding or a gap may be**, as [`stylelint.config.js`](../front-end/stylelint.config.js) builds it (T81, tightened in T82):

- `0`, a `--space-*` token, `--space-hairline`, `--card-grid-gap` or `--banner-h`, each value set apart by whitespace.
- In `calc()`, a negated token (`calc(-1 * var(--space-2))`) or a sum of tokens (`calc(var(--space-12) + var(--space-12))`), and nothing else: a bare number makes a raw size, `calc(var(--space-1) * 1.5)` is 6px, or no size at all, as `calc(var(--space-2) + 3)` is.
- A phone's safe area, `env(safe-area-inset-*)`, on its own, in a sum (`calc(var(--space-4) + env(safe-area-inset-bottom))`), or as the larger of it and a token (`max(var(--space-4), env(safe-area-inset-left))`); `max()`, `min()` and `clamp()` take only these values.
- `auto` on a margin only, where it centres; on a padding or a gap it is invalid.
- A percentage on a padding only, which keeps a box's proportions as it scales.
- A CSS-wide keyword (`inherit`, `initial`, `unset`, `revert`, `revert-layer`) as the whole value.

A legitimate value it refuses widens the patterns in `stylelint.config.js`, with an example in `spacingScale.test.ts`, rather than a disable comment.
The floorplan beta was the one exception, its values off the scale each carrying a disable comment, until it went (T257); a layout's drawing measures in millimetres inside its SVG, which is not CSS, and its page keeps to the scale.

## Layout

Decided by claims-and-room ticket 01, which holds the measurements.

**A screen is a card of one of two widths that grows to its content while the page scrolls.**
No screen caps its own height, and no row carries a minimum height.
The market screen's `height: 80%`, which pinned it to most of the window and hid half of it, was scaffolding from that view's first commit, never a decision, and went with the rest.
`.app-container` used to be `position: absolute; height: 100vh`, which is why no screen could scroll the page and every tall screen grew nested scrollers of its own; do not reintroduce a viewport-height shell.
[`sizing-model.spec.ts`](../front-end/e2e/sizing-model.spec.ts) measures the widths of Market Setup, Tables and Markets against `--workspace-max` and `--list-max` rather than against numbers, so a token's value can change without it.
It reads what scrolls at a window 400px high, short enough that any plan overflows it, so the check does not depend on how much the seeded market holds, and it asks that a short screen starts at the top on a draft with no applications, the shortest there is.

**The organizer's screens are designed for 1920x1080**, and since T79 the [layout sweep](#what-keeps-this-true) also measures them at 1440x900; no other width is a layout requirement new work is held to (wayfinding/readable-journey/06), though the focus sweep walks every state at a phone's width but those marked `deskOnly` ([what keeps this true](#what-keeps-this-true)).
The vendor page, where vendors check in, and the market page are the carve-out: neither is an organizer screen, the vendor page is held in a hand at a door, and it works on a phone ([attendance and the door](implementation/modules/attendance-and-door.md#sharp-edges)).
The [account pages](business/flows/accounts.md) are the way to it, so they work on a phone too: sign in with its tabs, both password-reset pages and email verification stand in one [`AuthCard`](../front-end/src/components/AuthCard.vue), 600px wide at most, with a 16px page gutter at each side, and `sign-in-fits-a-phone.spec.ts` fails on any of them that scrolls sideways at 390px (T73).
`AuthCard` owns the card, its width, its `--radius-card` and its `--shadow-card` ([elevation](#elevation)), so an account page cannot choose a width of its own, and the page's `--space-4` padding is the gutter that keeps the card off a phone's edges.
It sets the `h1` a page puts in it to `--text-xl`, the scale's step for a page title, since an `h1` with no size of its own is the browser's `2em`, 28px on the 14px body, between the scale's 26 and 32.
`the-sign-in-fits-a-small-phone.spec.ts` holds the sign-in's tabs and fields inside their column and their boxes at 320px, at 390px and at a desk (T211).
The sign-in's three tabs are equal thirds wherever they fit and never wrap: on a phone a third is narrower than "Sign-in code", so the longest takes the room it needs, and their side padding is `--space-1`, which lets all three fit at 320px (T73, T211).
A sign-in's email or password field is a box that holds its input and, for a password but not its confirmation, the Show button, so it takes `.field`'s border, radius, text size and side padding (`--space-2` on the right beside a Show button) rather than the class; the code field wears the class (E16/F05).
The input inside is the target and is the box less its border: the box is `--control-height` tall at a desk, and on a phone the input reaches `--target-min`, so the box is 2px taller than it (T82).
The input and its Show button are stretched to the box's height, where centred they stood under the 24px a tap needs (WCAG 2.5.8, T79), and the input takes `min-width: 0`, since a flex item otherwise keeps an input's intrinsic width, about 207px where the box holds 198px at 320px wide, and pushes the Show button out past the box and the card (T211).
The reset page's two password fields are that same box, the first holding the one Show button, which shows both.
"Remember me" and its label are one target, only as wide as its words, so a tap beside it does not tick it.
On the vendor's sign-in, "until <date>" in that label wraps as one phrase on a narrow phone, never leaving the year alone.
The vendor's code step centres its line, as the title above it and the links under it are, and keeps the field's label left over its full-width field (T191 F21).
Its "Resend code" and "Use a different email" links (`.sign-in-link-btn`) are not dimmed while disabled, since the first says when a code can be sent again and a 50% fade reads below AA; they drop their underline, so neither reads as something to press yet.
The sign-in's line saying a session ended, or that every device is signed out, is a fact said before anything is asked, so it stands above the tabs in the attention chip's tint (`--mm-chip-attention`), not in a refusal's red.
A sign-in form's error and success lines are left-aligned with the form they belong to, each in a token's colour, `--mm-red` and `--mm-green`, which reach AA on the card's white.
"Forgot password?" in an error line is a link in the sentence, underlined in the link ink, which tells it from the red, and never breaks between its two words, so on a phone it moves to the next line whole.
"Send the link again" under a line is a compact secondary button only as wide as its words.
Each password-reset page says its error and its success in a paragraph, an alert and a status, where both were `h3`s, in the page's outline beside its title.
Each account page's submit is `.btn btn--primary` at the form's width, with only the room above it set beside that, which gives the page's primary action presence without a fourth button height (E16/F05).
Where the human check stands above a sign-in's button, the room above the button is above the two, and the check, once Cloudflare draws into it, keeps `--space-3` of its own to the button.
On the vendor's sign-in the two are one column, so the button keeps the step's full width.
Both password-reset pages and email verification lay their card out alike: a left-aligned heading over a left-aligned line, one primary action the form's width and the way back as a link beneath it (T79's review); a failed verification link asks for the address as the reset request does, in a labelled `.field` with the action under it, where it was a browser prompt (T181).
Some organizer places lift the desktop floor too, by `meta.fitsAPhone`, each with the dialogs, menus and drawers that open over it; listed in the router's order, one place a line:

- `/markets`, where sign-in lands on the way to the door, and the way to the market an organizer runs from it (T142, T148);
- Organizations, the app bar's other place (T148);
- Invitations, where an invited person accepts or declines from the email, on whatever is to hand, in the list column Markets and Organizations stand in (`--list-max`), its gutter narrowing to 16px as theirs does ([answering an invitation](business/flows/answering-an-invitation.md)) (T538);
- the Applications page, the one page of Market Setup's view that fits, with the vendor drawer and Update info over it, where a late application is decided from a phone ([the review](business/flows/review.md)) (T180);
- the Assignments page, where the vendor drawer's "Change assignment" at the door leads ([placements](implementation/modules/placements.md)) (T142);
- Vendors, with the [vendor drawer](business/flows/vendor-drawer.md), Update info and the payment dialogs, where a vendor is looked up, paid and corrected from the door ([vendors](business/flows/vendors.md)) (T180);
- Payments, where who still owes is read on market day ([payments](business/flows/payments.md)) (T180);
- Attendance, the door on market day ([attendance and the door](implementation/modules/attendance-and-door.md#sharp-edges));
- the Tools tab, where an organizer may connect Discord from a phone (Daniel, T113);
- Stats, where how the day stands is read at the market ([the market's statistics](business/flows/stats.md)) (T180);
- the page Discord sends them back to, an `AuthCard` measured with the account pages;
- a location's layout, read only there, at the venue, and edited at a desk ([the layout page](implementation/modules/floorplan-placement.md#the-layout-page)) (T257).

The setup screens keep the floor, since they are built at a desk before the market and the form builder is drawn for a pointer; one a line:

- Market Setup's plan, a page of the same view as the Applications page, which alone lifts the floor (`meta.fitsAPhone` names the page);
- the form builder;
- Settings, the assignment rules;
- the import;
- start-from-CSV.

`/markets` on a phone narrows its gutter to 16px, as the door does, and its finder's fields and phase toggles wrap; a market's card stacks its facts and Manage under its name, which keeps one line and its ellipsis.
Its "Previously opened" line stays one 44px row at every width, the words, the name cut with an ellipsis and a chevron, and drops its phase badge at 640px and below so the name keeps the room; the note that a remembered market has gone and the first-time message are a `.note`, wrapping to the column.
A summary card stacks so whenever it is narrower than its name, its facts and its Manage need side by side (45rem), so a card at 768px stacks too rather than pushing Manage past its edge (T148).
The Assignments page on a phone narrows its gutter to 16px too: its summary's figures stack, one to a 44px row, and its actions wrap under them; the filters stand in the page's flow rather than pinned, where their rows would take back the window the frame gave up, each filling its row and two sharing one where both fit; each count is a 44px target at `--text-sm`; a half table's two seats stand one under the other, each in a slot the row's width, each seat's Change a 44px target; and a dialog's buttons wrap rather than run past its window.
Vendors on a phone narrows its gutter to 16px too: the search takes its row with the "Show only" filters, Export and Add a vendor wrapping beneath it, and a vendor's row stacks the name over its chips, which wrap where the Discord state, the badge, "Added" and the date count are wider together than the row.
Its Discord row stacks as [the Vendors flow](business/flows/vendors.md) lays it out: the filter, then its actions, each from the line's start.
The Applications page on a phone narrows its gutter to 16px too: the All view's row is one column, read down, the applicant's name and address, the leading answers, then the status chip and its lines, each the row's width; each row's tick stands in a 44px square beside it, and "Mine" is its label's 44px row; the views switch's and the status filters' buttons are never narrower than the target's minimum, at every width, so 44px wide at least on a phone.
The row is one column there because its three columns at a phone's width squeeze the name to two characters a line and stand the status chip outside the row (T180).
One by one's "Include the N follow-ups" is pushed to the tally's side of its row (`margin-left: auto` on `.include-follow-ups`), so it stays put whatever the progress line beside it says, and its label is the 44px target, the tick box inside it.
One by one's card is the page's width, its verdict buttons wrapping inside it; "Show N reviewed" opens its list in a dialog, which leaves the card where it is; "Include the N follow-ups", "Show N reviewed", "Choose what leads the card" and each tick in the dialog it opens are 44px targets, and a reviewer's label in the reviewers picker is a 44px row.
Payments on a phone narrows its gutter to 16px too: the search takes its row with the "Show only" filters wrapping beneath it, the market's four figures stand two to a row, and each table lays its rows out as blocks, its row heading (the tier, the date or the vendor) on a line of its own and each value on a line beside its column's heading, since neither table's columns share 343px; the vendors' headings stay above as a row of sort buttons, each a 44px target.
Each table names a table's roles in its markup, since `display` drops a table's own semantics in some browsers, and the heading beside each value is hidden from a screen reader, which the table's own `th` tells.
Stats on a phone narrows its gutter to 16px too: its strip's tiles stand two to a row, a tile that is a link a target a thumb can hit, an amount and a tile it would leave alone taking a row of their own, since "$3,565.00" broke over two lines in half a 320px window (T201); the answer groups' switch's buttons are never narrower than the target's minimum, at every width, so 44px wide at least on a phone.
Its cards stand two to a row while the page's content is 48rem wide or more and one below it, by a container query on the content, so a lone card stays half the page at a desk and no bar runs the frame's width; a phone, 320px included, has one column (T201).
A location's layout on a phone narrows its gutter to 16px too and only reads: the map fills the column at the floorplan's shape, pinched and dragged inside its own box while the page keeps its zoom, the card of the table tapped under it, then the sections and the hint, and its location switch's links are 44px targets (T257).
[Organizations](business/flows/organizations.md) on a phone narrows its gutter to 16px, as `/markets` does, and "New organization" keeps one line, wrapping under the title only when the two cannot share the row; in Manage organization each person's address takes a line of its own with the role and Remove beneath it, and an invite row's email field takes the row with Send invitation and Cancel beneath it.
Beside the role and Remove a long address was squeezed into a column a few letters wide, as Manage market's was, and beside the two buttons the invite row's field was 141px wide, too narrow to read the address being typed; the rename row, a field and "Save", stays one row.

| Token             | Value  | Screens                                                                             |
| ----------------- | ------ | ----------------------------------------------------------------------------------- |
| `--workspace-max` | 1440px | Every market page and flow: Market Setup to Attendance, Import, a location's layout |
| `--list-max`      | 1100px | Markets, Organizations                                                              |

The applicant's own pages are a reading column, not a screen of cards: `--applicant-max` (640px), the vendor page, its application form included, and the market page's application call and notice.
The market page takes the vendor page's column, so the market's two pages read as one place, and each column is `width: 100%` under that maximum, its own width and not its content's, so a one-line notice does not narrow the page.
The form tab's preview is drawn at the same width, so it is the form as an applicant sees it (E33/F01/S01).
The vendor's sign-in is a column of at most 420px inside it, so it does not change width as its steps change words.

Two widths rather than one because the content clusters into two groups and **nothing wants the 1536 the workspace was given before**: the plan's widest row needs 1316, the statistics need 1129, and the single-column lists need ~1035. One width for both puts a 1,035px list in a 1,440px page.

**1440 rather than the content-only answer of 1360** because that is the phase rail's measured break - below it the rail wraps to a second row on a published market. `readable-journey` ticket 06 had already put that break "between 1366 and 1440"; it is exactly 1440.

**Every market screen is one width, and `MarketFrame` sets it** (E22/F04/S01, from the-assignment-tab ticket 02).
Tables, Vendors and Attendance used to be `--list-max`, so moving between a market's screens made the frame jump 340px, cut the market's name, and wrapped the rail to a second row on the narrow ones.
A screen that stands in the frame sets no width of its own.
The market's name stands in [the app bar](implementation/modules/app-bar.md#the-markets-name), in the logo's place, whole wherever it fits and cut with an ellipsis where it does not, its whole value as a `title` on hover.
The market bar under it holds the tabs alone, 44px high at every width, so on a phone the two end at 88px and the page has the rest of the window.
Where that bar is narrower than its tabs (under 49rem, which only the routes that fit a phone reach), the tabs scroll inside it, and the page never scrolls sideways (T142).
The app bar does not print, so a printed market screen names no market, but for the door's roster and the door code's poster, which each print the name themselves.
The tabs, the spine and the page row each stand in a `ScrollBox` with `axis="x"`, which is no scroller where its own rule says the strip fits, and the tabs' shade says `tone="bar"`, for the bar's own ground (T217).

**A screen of cards is a two-track grid** (E23/F01/S01, from the-plan-uses-its-space ticket 01).
It is `.card-grid` in `primitives.css`; a screen reaches for it rather than laying out its own rows.
It is one written rule rather than a rearrangement per screen: the design language named two widths and said nothing of how cards share a row, which is why every plan card once had a row to itself, and a local fix per card would leave the next card to decide again.

- **A card is half width unless it declares itself wide** (`.card-grid__wide`). One declaration per card, so the next card added decides nothing else.
- **A card ends at its own content.** Two cards in a row do not stretch to match, and the next row starts under the taller: blank space inside a card reads as something missing.
- **Below `--card-grid-one-track` (900px) of room it is one track**, in the cards' own order. The break follows the room the grid has, not the window.
  The plan never reaches it on an organizer's screen: at the app's 1000px floor it has 920px of room and keeps two tracks.
- **Cards are `--card-grid-gap` apart, and every card has the same inner gutter**, set by the card, never by what it holds.
- **A column divider inside a card is one 1px `--mm-border` line**, on the plan's Tier, Location and Section setup and its Pricing card, and on the Assignment tab's options and rules alike, so the two screens draw their tables the same way.

On the plan, Market dates, Section setup and Pricing are wide (Section setup's columns need 654px, and at half width its tier select truncated; Pricing's columns are the tiers and, once it has price groups, a column beside them for who is in each group, which takes the card's remaining width, so a group's conditions sit beside its prices rather than under them with the card's right half empty; with no group the table is as wide as its prices); Tier setup sits beside Location setup, and How vendors apply beside Application form ([planning the market](business/flows/planning.md)).
Two other rules were prototyped and rejected: two columns by purpose truncated the tier select at 1280, and packing cards by content width changed the screen's shape with the window.
The plan's grid is the root of `MarketPlanTab.vue`, so it takes a class of its own: a parent's scoped rule reaches a child's root, and `.settings-body`, which `MarketSetupView.vue` styles as a flex row, would outrank `.card-grid` there.
It takes the frame's `--space-6` gutter, so its cards line up with the rail and the frame's own note.
The grid is a `<fieldset>`, so it takes off the browser's border and margin and sets `min-inline-size: 0`: a fieldset's own minimum width, its content's, would hold the grid wider than its card.

**The plan's card is [`ElementSettingContainer.vue`](../front-end/src/components/elements/ElementSettingContainer.vue), and it styles what a screen slots into it.**
The card sets no height of its own, so it ends at its content: `height: 100%` in a grid resolves against the whole row, and a card of three tiers beside nine locations grows a blank box.
It styles the title slotted into its black bar, since a rule in the parent view's scoped style stops matching once the card's content moves into a component of its own, and the title then takes the body's dark ink, 1.42:1 on the bar.
A setup card's list of rows, the Assignment tab's options among them, never scrolls down on its own: a scroller sized to the card rather than to what it holds hides what lies below it under a bar nobody sees, so the page is the scroller.
A list of rows stands in `.rows`, whose `--space-2` padding is the room a row's shadow takes, so a row spans the list with no margin or `calc` width of its own.
A heading row is a label, not a field, so it has no box, shadow or radius, only a rule under it.
It is a sibling of `.rows`, so it takes the same inset as a margin rather than padding: the columns line up and the rule stops where the rows do.
A heading in `.column-titles` never wraps.
The Pricing card sets its text in `--mm-black`: unset, its labels take the body's `--color-text`, a slate beside the other cards' black.

**A list of rows under column headings in a card**, as Tier, Location and Section setup and the priority rules have, gives its heading row and its rows the same grid template, so a heading stands over its column; the Pricing card's is an HTML table.
Tier setup's rank track is a fixed 3.5rem, which clears "Priority": `max-content` resolves against each grid's own content, so the heading's grid and the rows' put the column edge in different places.
Section setup gives a section's name and its location the widest tracks, since they are the organizer's own words, gives a count and the remove icon narrow ones, and widens the count's track where a count is read from a layout and says so under it.
That two-line cell takes the height of a field, so a laid-out row is as tall as a typed one.
A field in a Section setup cell takes its column's width and its own height, so the cell centres it on the row's line.
A line under a table, such as Section setup's "Total tables", stands in the flow with the `.rows` inset, so it starts on the rows' left edge; positioned absolutely, it sits on the last row of a plan with no add button (bug 30).
The card centres a row's text, so where a column holds sentences, as the priority rules' do, its heading is left-aligned by the inset a cell has.
A row that grows starts its cells at the top, so what stands beside a tall cell stays level with its first line: a priority rule's rank, question and remove control, each one control tall, beside its first answer, and a price group's prices beside its name.
"Everyone else" on the Pricing card holds nothing taller than its prices, so its row stays centred.
The priority rules' remove column is 3rem, little wider than its 36px button, so its cell takes `--space-1` at each side, where a full inset squeezes the button under its size.
Their ordered answers are pulled out by each answer row's own padding, so the text keeps the cell's edge, level with "Add an answer", while a hovered row's band has room around its rank.
Each part of an answer row (handle, rank, answer, remove) names its grid track: a settled market draws no handle and no remove, and placed by order the rank and the answer fall into those two narrow tracks.
An answer's remove is quieter than its rule's, since taking one answer out is not taking the rule.
On the Assignment tab's options, a cell stacks its label over its help, which side by side wraps to a word a line, and its label is left-aligned as the priority rules' headings are: centring shows only on a label long enough to wrap, and leaves two options aligned differently.
With no price group, the Pricing card's table is as wide as its columns, since a price is a short field that a stretched column strands at one side.
A group's name field has a floor, so a name of a few words shows whole in a narrow card and a longer one scrolls in its field.

**The Market dates card** ([`ElementMarketDates.vue`](../front-end/src/components/elements/ElementMarketDates.vue)) draws its month steps' chevrons as SVG, not as a `‹` glyph, which sits on the font's baseline, low in the button, with thin ink.
In its list, the month the calendar shows is one beige band of heading and days, square, so it reads as one piece rather than a stack of pills.
A day under the pointer is outlined, not filled, since the fill already says which month is on show.
A month's name is a button only as wide as its words, so its focus border hugs them.

**A market screen's frame stays put** (E21/F04, from the-market-frame ticket 01).
`MarketFrame` pins the screen's bar and the whole phase rail directly under [the app bar](implementation/modules/app-bar.md), at `top: var(--banner-h)`, while the page scrolls; whatever the rail grows is pinned with it.
Up to 1023px only the market bar pins; from 1024px the whole frame does.
Up to that break, a phone or a portrait tablet, the rail scrolls away with the page, since the whole block took half a phone's window, and with Payments' toolbar 459px of a 720x900 tablet's ([the market frame](implementation/modules/market-frame.md#sharp-edges), T142, T263).
It is the frame's own break, beside the app's phone break at 640px, which every other phone rule keeps.
`--banner-h` (`44px`, at every window size) is the app bar's height as a token, so nothing measures the bar at run time.
What the frame pins is the one thing that is measured: on a desk it grows with whatever the rail shows, so no token could state it.
`MarketFrame` measures it, the bar alone up to 1023px, and publishes `--market-frame-h` on its card (declared as `0px` in `base.css`, which is what it is outside a frame), and a screen's own sticky column - the proposal ledger's rail - sits at `top: calc(var(--banner-h) + var(--market-frame-h))`.
A frame screen never scrolls inside its card: a sticky element inside an `overflow` ancestor stops sticking.

**The frame places itself** (E26/F10/S01).
The page gutter, the card's width and corners, and what is shown until the market arrives belong to `MarketFrame`, never to the screen inside it.
Each screen used to pad itself, so one market's frame sat at x 0, 16 or 32 depending on the page, and the page behind it was white on some and beige on others; it is white.
The root keeps the scrollbar's room (`scrollbar-gutter: stable`), so a page taller than the window is not 15px narrower than one that is not.
The public map and a vendor's page under a band drop that room through [`useFillsTheWindow`](../front-end/src/utils/useFillsTheWindow.ts), so that their sheet, band and ground reach the window's edge with no white strip beside them.
A banded page that grows past the window then shifts by half a scrollbar, the room it dropped being its one cost.
`documentElement.clientWidth` does not subtract that room, so a measure of the page's own width reads `body`'s box.
It keeps it while a modal holds the page's scroll (`html.holds-still`, [dialogs](implementation/conventions/dialogs.md)), so the page behind a dialog does not move sideways as it opens or closes.
Nothing fixed is drawn in that room, bar or no bar: a fixed box stops at its inside edge, 15px short of the window's where Chromium's bars take room, so a shadow that reaches back from past that edge is cut there and reads as the edge of a strip ([a closed panel is hidden](#the-primitive-layer)).
**Inside the card, every page insets its content `--space-6`**, the rail's own inset, so the rail, the frame's read-only note and the page's first card start on one line.
Market Setup's four tabs each padded themselves 40px, so there the frame's note sat 16px left of the cards it explained (T15).

**The rail is one row at the workspace width.**
Its public address is the one part that gives way: it shortens, and the link, its hover text and Copy keep it whole.
Where the row cannot hold the addresses and the actions beside the spine, they take the second row together, never one button alone (claims-and-room ticket 07).
Both addresses share that row with the actions, each shortening alike and never below 18rem: as wide as each whole address they took a row each, with More… beside an empty band at 1920 (T142).
An address breaks at any character, so its ellipsis meets Copy rather than stopping at the slug's last hyphen.
On a rail narrower than both addresses at that floor beside More… (under 45rem and above the phone break, a tablet's door), each address takes a row, with More… beside the second, never alone under them.
On a phone nothing gives way: the spine scrolls sideways, the addresses are not on the rail but rows of More…, each its page as a link beside Copy, each action wraps onto the next row only where it does not fit, and the next step's link is a 44px line of its own ([the phase rail](implementation/modules/phase-rail.md#sharp-edges), T142).

**Columns are sized by need, not by count.**
Three equal tracks (`repeat(3, minmax(0, 1fr))`) made the Tier select 65px wide and unable to display any of the three values it offers, while giving Location setup 1.7x what it needs.
The assignment tab's `.plan-row--asymmetric` is `3fr 2fr` for the same reason.

**A section that lists what happened unfolds in place; a section that changes something opens a dialog** (T263).
In a window of sections, as Manage market and Manage organization are, a History section's heading opens and closes it where it stands ([`HistorySection.vue`](../front-end/src/components/HistorySection.vue)), since it only reads, while Permissions is a heading, one line and a Show button opening its rows in a dialog of their own ([`MarketPermissions.vue`](../front-end/src/components/MarketPermissions.vue)), since its owner sets them there.
The next such section takes the side of what it does.

## Radius

Three values extracted from the newer screens, and two the public map added (T465).

| Token              | Value | Use                                               |
| ------------------ | ----- | ------------------------------------------------- |
| `--radius-control` | 6px   | Buttons, inputs, selects, small chips             |
| `--radius-card`    | 10px  | Cards, panels, dialogs                            |
| `--radius-pill`    | 999px | Pills and fully-rounded badges                    |
| `--radius-sheet`   | 22px  | A window-filling sheet: the public map's          |
| `--radius-bubble`  | 18px  | A speech bubble: the public map's card, at a desk |

"Fully rounded" has one spelling, `--radius-pill`.
It was spelled four ways (`999px`, `100px`, `30px`, `20px`); none is left, the floorplan beta's last `20px` having moved to `--radius-pill`.

## Elevation

Two elevation shadows.
The card's was extracted from the newer screens, where it is already used 77 times on a single screen.

```css
--shadow-card:
  0 0 0 1px rgba(0, 0, 0, 0.07), 0 2px 4px rgba(0, 0, 0, 0.07), 0 6px 14px rgba(0, 0, 0, 0.08);
```

**What floats over a map takes the second, `--shadow-float`** (T465): the public map's sheet, its day and hall dropdowns, its zoom and legend pills and its bubble.
The card's shadow, with its 1px ring, reads heavy over a pale map, so this one is softer and wider, and what it lifts draws its own edge in `--mm-border-soft`.

```css
--shadow-float: 0 1px 2px rgba(39, 35, 35, 0.06), 0 8px 24px rgba(39, 35, 35, 0.08);
```

**A card that informs is flat**, where the cards worked in are lifted: on the [layout's page](implementation/modules/floorplan-placement.md#the-editor) the Sections card stands on `--mm-beige` with a 1px `--mm-border` edge and no shadow, so the white, lifted card of the selection or the tool under it reads as the one in hand (T422, the QC walk of 2026-11-16); its quiet lines take `--mm-text-muted-on-beige`, since `--mm-text-muted` is 4.23:1 there.

**The legacy halo is retired**: `0 0 4px 5px rgba(0,0,0,.25)` and its inset twin. A shadow with no offset has no light source, and a spread larger than its blur is a ring, not a shadow - which is why the older cards read as outlined in grey fog. The inset variant is what makes the setup fields look pressed and skeuomorphic. That rule is elevation's; the focus halo below is a focus indicator, deliberately a flat ring that hugs the control.

**A scroller's edge shade** is `--edge-shade` fading to nothing over `--edge-shade-depth` (12px, Daniel's choice), drawn by [`ScrollBox`](#the-primitive-layer) at each edge that has more beyond it, so a scroller with no bar still says it scrolls ([dialogs](implementation/conventions/dialogs.md)).
On the market bar, where a dark shade is lost, it is `--bar-shade`: `--edge-shade-on-dark`, white at 25%, until a look replaces the bar's ground.

## Colour

`base.css` is the owner: **a token whose name says it carries text must reach WCAG AA (4.5:1) on the grounds it appears on**, and `src/__tests__/contrast.test.ts` asserts it.
WCAG AA is the product's stated standard, held over the whole palette rather than the colours someone happened to measure; raising the muted grey changed the texture of every screen, and that was accepted (wayfinding/readable-journey/map).
The product has one theme, light: nothing in `front-end/src` answers `prefers-color-scheme`, so a pair is held on the grounds it is drawn on, white and the beige of a hovered row among them, and a dark theme, when there is one, is a palette of its own to check.

**A refusal reads in red (`--mm-red`), whatever the card.**
A line saying why something was not done, a save the server refused or a check that failed, takes the red the Vendors row's refusal reads in; yellow is a warning, as the Discord card's role above the bot's is, and never a refusal (T263).
`aRefusalReadsRed.test.ts` holds the Discord card's refusals and Market Setup's failed plan save to the Vendors row's red.
It reads each ink from the styles as written, since a component mounted under happy-dom wears none of them.
A warning that stands all through a draft, as Tier setup's "No tables" does (`.tier-no-tables` in [`ElementTierSetup.vue`](../front-end/src/components/elements/ElementTierSetup.vue)), is a small yellow chip at `--text-xs`, the size of a note, and never an error's red.

### The contrast contract

**A colour token's name is its declaration**: a token named as text (`--mm-text-*`, `--mm-black`, `--color-text`) is ink, held to AA on each ground it is set on, and a token that only paints a line or a fill is exempt.
The roles are told apart by name rather than by a sidecar map, which could disagree with the CSS, or a lint rule, which would have to infer which ground each usage sits on.
So a colour used both ways is two tokens: the old `--mm-grey` (alpha 0.25) is `--mm-border` for lines and `--mm-text-muted` (alpha 0.63, 4.63:1 on white) for secondary text.
The contract says which values are text and holds those to AA; it does not raise every value, and a border keeps its 0.25.
One more paints no text (T465): `--mm-border-soft` (alpha 0.16) is the finer edge of what floats over the public map, its sheet, its pills, its bubble and its vendor panel's rules, a line as `--mm-border` is.

**Ink on light and ink on dark are separate families** (`--mm-text-muted` and `--mm-text-muted-on-dark`), because contrast belongs to a pair: one muted grey cannot serve white and the near-black bar both, and two families make white text on a white page unwritable.
Where the beige card needs a darker ink than white does, that is a token of its own (`--mm-text-muted-on-beige`).
An import's preview row heading is beige under the pointer, so its caret, email and row number take that ink at rest too ([`ImportRowList.vue`](../front-end/src/components/csvImport/ImportRowList.vue)).
The × on a chosen market day (`.dates-remove` in [`ElementMarketDates.vue`](../front-end/src/components/elements/ElementMarketDates.vue)) takes it as well, since the rows of the month the calendar shows are beige, where `--mm-text-muted` reads 4.23.
An application's answers take it for their labels and their fold's `summary` (`ApplicationAnswers.vue`), since the review card they stand on is beige; on white it reads darker still.
These quiet lines of the card take it too ([`ApplicationMonitor.vue`](../front-end/src/components/application/ApplicationMonitor.vue)), since `--mm-text-muted` reads 4.23 on that beige: the submitted date, the reviewer's line, who has the card open, the owner a reader of a follow-up is shown, and "Choose what leads the card"; who gave a verdict takes it on the reviewed list's white rows, and on the card, where it stands only in the refused band, that band's `--mm-text-yellow-on-tint`; the card's "This application carries no answers." (`.no-answers`) takes `--mm-text-muted` still.
Why a verdict is not the reader's to change takes `--mm-text-muted` over the reviewed list, on white, and `--mm-text-muted-on-beige` on the card, and the "Followed up by" chooser's label takes `--mm-black` there, where a field label's own `--mm-text-muted` falls below AA.
It also serves the Assignments page's muted text inside a table row, which can sit on an empty table's yellow ground (`--mm-tint-attention`, `.table-row--empty`) or a hovered seat's beige: there `--mm-text-muted` reads 4.38 and 4.23, and `--mm-text-muted-on-beige` 5.42 and 5.19, and the import's value fixes' row counts on their red ground, `--mm-chip-destructive`, 4.24 and 5.21, so a change to the yellow, the beige, that ground or the token is measured on those grounds too.
The import's ledger tints the row of a question spread over several columns `--mm-green` at 16% over the white card, the colour of `--mm-chip-positive`, where `--mm-green` reads 3.75 and `--mm-text-muted` 4.27: the row's shape label takes `--mm-text-green`, its "Not one question - split" takes `--mm-text-muted-on-beige`, and its restored-mapping chip stands on `--mm-white`, since the chip's own ground is the row's tint.
The import's "Required questions" rail is `--mm-beige`, where `--mm-text-muted` reads 4.23, `--mm-green` 3.68 and `--mm-red` 4.37: an unserved question's mark takes `--mm-text-muted-on-beige`, a served one's and "All required questions are mapped." take `--mm-text-green`, and the rail's warnings `--mm-text-red-on-tint`.
A beige note on the import's preview or done step sets `--mm-text-muted` to `--mm-text-muted-on-beige` for all it holds, so a list inside it draws its find field's label and its count line in that ink.
The form builder's question editor is `--mm-beige` too (`.field-editor` in [`FormFieldEditor.vue`](../front-end/src/components/application/FormFieldEditor.vue)), so its notes of what the file gave a field (`.file-note`) take `--mm-text-muted-on-beige`.
The applicant form's line under the sign-in address (`.essential-email-note` in [`EssentialApplicationFields.vue`](../front-end/src/components/application/EssentialApplicationFields.vue)) stands on `--mm-beige` as well, so it does not take `--mm-text-muted`: it is `--mm-black` at `opacity: 0.75`, 6.04:1 there.
The vendor's status card (`.status-card` in `VendorStatus.vue`) is drawn in the informational and positive chips' pairs, each ink measured on its own ground (`contrast.test.ts`), and its date takes the card's ink, since dimmed by `opacity` it read 3.3:1.
`--mm-border` is no ground for text either, since `--mm-text-muted` reads 3.73:1 on it over white: the form tab's type badges (`.essential-type-badge` in [`EssentialFieldsPanel.vue`](../front-end/src/components/application/EssentialFieldsPanel.vue), `.field-type-badge` in `FormBuilder.vue`) stand on `--mm-beige` in `--mm-black`, the neutral chip's tone.
A control under the pointer on the dark bar takes `--mm-text-hover-on-dark`, brighter than the resting label and never brighter than the active one, which is white: the market tabs once took `--mm-border`, a 25% near-black and so 1:1 on that ground, and a label vanished as it was pointed at (E21/F01/S01).

**A row or card that needs attention is tinted yellow, never edged** (T936).
Two opaque grounds say it, `--mm-tint-attention` (`#faefd8`, `--mm-yellow` at 18% over white) for an empty table's row on Results and `--mm-tint-attention-light` (`#fdf8ee`, 8%) for a partly filled row, a date card in the vendor drawer whose placement overrides an answer or names a table the plan no longer has, and an import row worth a check; a full row, a placed date and an unplaced one stay white.
The two tints and white stand at least 5 apart by CIE76, so the three read apart at a glance.
An attention chip stands on the row too (`.chip--attention`, the orphaned seat's note on a partly filled row), so its ground, `--mm-chip-attention` (`--mm-yellow` at 30% over white), is deeper than the row's and stands at least 5 from both tints by CIE76: two tokens of one literal would leave the chip no edge against the row.
`--mm-text-yellow-on-tint` reads 5.20 on that ground.
A state of the page that asks for something and is no error is said in that ground and ink inside a 1px `--mm-yellow` border, never in a refusal's red: Review setup's notice that a decision is still open (`.decision-undecided` in [`ReviewSetupDecision.vue`](../front-end/src/components/application/ReviewSetupDecision.vue)) is drawn as the block that says why the automatic rejections are locked (`.rejections-locked` in [`AutomaticRejections.vue`](../front-end/src/components/application/AutomaticRejections.vue)).
Their inks are `--mm-black`, `--mm-text-muted-on-beige`, `--mm-text-link`, `--mm-text-yellow-on-tint` and `--mm-text-green`, each 4.5 or more on both; `--mm-text-muted` is 4.38 on the full tint and takes `--mm-text-muted-on-beige` there, and `--mm-text-yellow` and `--mm-green` as ink fall below 4.5 on both and take `--mm-text-yellow-on-tint` and `--mm-text-green`.
`contrast.test.ts` holds each of these.

**A note stands on a faint green ground, never beside a rule** (T936).
`.note` takes `--mm-tint-note` (`#eff5f3`, `--mm-green` at 8% over white), opaque so it reads the same on a white page and on a beige card, with no radius, as the import's tinted callouts take none.
A note is a fact the page states about itself, neither an error nor a control.
A caption under a row of a list is not one: [`PermissionRows.vue`](../front-end/src/components/PermissionRows.vue) styles its own `.caption`, since `.note` would put a ground behind a line on every row.
A link in one is underlined, since colour alone does not set a link apart from the sentence around it (WCAG 1.4.1, axe's `link-in-text-block`).
The market page's "Sign in" after "Already applied?" is underlined for the same reason.
A table-share notice stands on `--mm-tint-attention-light` instead, over the note's green.
The inks on it are `--mm-black` (14.08), `--mm-text-link` (5.16) and `--mm-text-muted-on-beige` (5.51); `--mm-text-muted` is 4.43 there, so the approval link's two muted notes take `--mm-text-muted-on-beige`.
`contrast.test.ts` holds each of these.

**Fills carry the reciprocal check**: each fill declares the ink it is legible under, white on `--mm-green`, `--mm-grey`, `--mm-red` and `--mm-blue`, `--mm-black` on `--mm-yellow` and `--mm-beige`.
That check is what made the brand green darker rather than leaving each button to a judgement call.

**A button under the pointer and pressed is a fill of its own, never a dimmed one** (T229): each fill takes a step darker on `:hover` and another on `:active`, and the words keep their ink, so they only gain on their ground.
The pairs are `--mm-green-hover` and `--mm-green-pressed` (white on them 5.23 and 5.91:1), `--mm-grey-hover` and `--mm-grey-pressed` for the destructive one (5.30 and 5.97), `--mm-white-hover` and `--mm-white-pressed` for the secondary button and a row's destructive one (`--mm-black` 14.38 and 13.30), and `--on-fill-hover` and `--on-fill-pressed` for a toggle that is on (`--mm-black` 10.49 and 8.92).
They were `opacity` 0.9 and 0.8, which faded the words with the fill: white on green read 3.81 and 3.21:1.
`contrast.test.ts` holds each to every ink its button sets on it, opaque, and each a step further from rest than the one before, at least 1.04:1 from it, so a hover never matches rest and a press never matches the hover; [`the-component-library-primitives.spec.ts`](../front-end/e2e/the-component-library-primitives.spec.ts) hovers and holds down every live button of the primitives entry and runs the contrast sweep in each state.
The floor is 1.04:1, just under the faintest step the buttons ship, the secondary button's hover from its rest at 1.08:1, and a token nudged nearer its neighbour than the floor would leave the step unseen.
On a touch screen, where the browser's tap highlight is off ([the primitive layer](#the-primitive-layer)), a hover that matched rest, or a press that matched the hover, would leave a tap unseen.
A button drawn by a component of its own takes the same fills where it shares the colour, the Markets and Organizations pages' New buttons among them, and none of them dims.
The other fills such a control is drawn in step once, on hover: `--mm-yellow-hover` for the partial pill of [the Assignments page's counts](business/flows/assignment-and-result.md#j4-read-the-result) (`--mm-black` 6.16), and `--mm-beige-hover`, which `--on-fill-hover` names too, for the empty pill and a layout's location links (10.49); `--mm-black-hover` went with the floorplan beta's black Load (T257).
The deep focus border reads less on a darker fill: 3.17:1 on `--mm-green-hover`, 3.13 on `--mm-grey-hover`, 2.80 on `--mm-green-pressed` and 2.78 on `--mm-grey-pressed`.
The test holds it at 3:1 at rest and under the pointer, and to no figure while the button is held down.

**A mark that carries no text is held to the non-text bar, 3:1**: the bar's current-tab dot, `--mm-green` on `--mm-black`, measures 3.39:1, and the test pins it, so a bar retinted darker or a green lightened for a light ground cannot take it under unnoticed.
The grey that marks a control, `--mark`, is 4.63:1 on white, 3.72 on beige, which is also the on toggle's ground, and 3.36 on `--mm-black`.
A chart's marks are held to the same 3:1 on the white card they are drawn on (T201): the review's split bar, whose parts each name their fill ([`splitBar.ts`](../front-end/src/utils/splitBar.ts)), fills Open, Needs follow-up, Approved and Rejected with `--mm-blue`, `--mm-chart-yellow`, `--mm-green` and `--mm-red`, every application in one of the four, each part set apart by a 2px white gap so neighbouring fills need no contrast with each other.
`--mm-yellow` is 2.15:1 on white, too faint for a mark, so a chart's yellow is its own token, `--mm-chart-yellow` (`#bd8619`, 3.19:1), darker and never under text; `contrast.test.ts` lists the chart marks and holds each to 3:1 on white.
The list names the marks that are also button fills or ink, `--mm-blue`, `--mm-green` and `--mm-red`, so a token retinted for one of those uses cannot fade a chart unseen.
A meter bar (`MeterBar`, the Stats tab's room, money and check-in) fills its value in `--mm-green` up to its mark and in `--mm-chart-yellow`, the charts' attention fill, past it, on a `--mm-beige` track; the mark is a 2px `--mm-black` line standing a hairline over and under the track, so it reads on a full bar too, centred on its point over a ground inset by half its width at each end, so it stays inside the track at 0 and at the whole, and a row's bars in one card share one scale, the card's largest value or mark.
Room marks the tables on every row; Money marks owed only when more was paid, and Check-in a day's expected only when that day is short of the card's largest, since a mark at the track's end says nothing the end does not.
What its caller puts beside a row's figures, Check-in's "6 not checked in" link, stays with them at the row's end, wrapping under them there on a narrow card, and a reader hears it after a comma.
The How full table (`FillGrid`, the Stats tab's sections against days) shades each cell by how full it is in four fills that carry its figures, `--mm-fill-third`, `--mm-fill-two-thirds`, `--mm-fill-nearly` and `--mm-fill-full`, `--mm-green` laid over white at 14%, 32%, 52% and 75% (`--mm-black` on them 13.10, 10.26, 7.64 and 5.26:1), an empty cell keeping the card's white with its edge drawn; the cells are set apart by 2px white gaps, and each cell's step is also said in words, so a shade carries nothing alone.
`contrast.test.ts` lists them as fills under `--mm-black` and holds each a step darker than the one before, from white.

[`src/__tests__/contrast.test.ts`](../front-end/src/__tests__/contrast.test.ts) parses the real `base.css`, so the file that ships is the file under test, and lists every colour token, a `var()` alias as much as a literal, as ink, fill, chip ground or line; a colour token in none of those lists fails it, so a new colour must declare itself.
Beige is a card fill rather than a page ground, so of the text tokens in its light-ground loop `contrast.test.ts` holds only `--mm-black`, `--mm-text-muted-on-beige` and `--mm-text-link` to beige, and the rest to white alone.

**A colour is one literal, and every other name for it is a `var()` alias.**
The test reads an alias through to its literal, so the contracts above hold for it as they do for the colour it names, and refuses two literals that are one colour.
Two literal colour tokens may not hold the same value, and no two opaque ones may stand closer than a CIE76 distance of 2, which is under the faintest step the palette ships on purpose, the secondary button's pressed fill from its hover, at 3.08.
A pair under it is made one literal with an alias, or is named in the test with the reason the two stand: a list of pairs the test holds to the pairs that really are that near, so a pair that is moved apart or aliased has to leave it.
These groups stand so today: `--mm-text-link` and the section palette's blue edge are `--mm-blue`; the green edge, `--bar-sign` and the brand's fill, line, words and sign are `--mm-green`; `--mark` and, through it, `--focus-border` are `--mm-grey`; `--on-fill` is `--mm-beige`; the attention chip's ground and the gold fill are `--mm-gold-tint`; the positive chip's ground and the green fill are `--mm-green-tint`; and `--color-background`, `--brand-ink`, `--bar-ink` and `--look-ground` are `--mm-white`.
The other `--brand-*`, `--bar-*` and `--look-*` colours and `--on-fill-hover` each alias the colour they draw today, but `--brand-edge`, `--brand-strip` and `--bar-edge`, which are `transparent`; `--on-fill-pressed` is a value of its own ([a colour is asked for by its role](#a-colour-is-asked-for-by-its-role)).
**A colour a section fill shares with a chip is a primitive named for the colour, and each of the two aliases it.**
`--mm-gold-tint` and `--mm-green-tint` name no use, so moving a chip's ground means pointing the chip at another colour, and the section palette keeps its own; a section fill that aliased the chip's token would be retinted by that move with no edit to the palette, and the figures stated beside it would go stale unseen.
`contrast.test.ts` holds each of the four to its primitive and every section fill to a literal or one of the two.

### Added

Both are desaturated, which is what lets them sit beside `--mm-green`. Every saturated candidate (the Material reds, the two badge blues) looks borrowed next to it.

| Token       | Value     | White text on it | Replaces                                         |
| ----------- | --------- | ---------------- | ------------------------------------------------ |
| `--mm-red`  | `#c0392b` | 5.44:1           | nine hardcoded reds, 77 occurrences              |
| `--mm-blue` | `#1a6f8b` | 5.69:1           | two badge blues; `--mm-text-link` is this colour |

`--mm-red` and `--mm-text-red` were both **referenced but never defined** - see `E16/F01`. `var(--mm-red, #cc0000)` carried 24 usages on its fallback, which is how `#cc0000` became the most-used red in the product without anyone choosing it.

Three of the reds being retired cannot carry white text at all: `#e74c3c` (3.82), `#f44336` (3.68, the Reject button) and `#e53935` (4.23).
A hardcoded colour has no name to hold to the contrast contract, which is how that went unnoticed, so `--mm-red` and `--mm-blue` are tokens that `contrast.test.ts` lists as fills.

### The section palette

**A layout draws each section in one of eight colours** (T257), `--layout-section-1-fill` and `--layout-section-1-edge` to `-8-` in `base.css`: a table is filled with its section's tint and edged in its hue, and its number is `--mm-black` on the tint.

| Colour | Hue        | Fill      | `--mm-black` on it | Edge      | On the floor | On white |
| ------ | ---------- | --------- | ------------------ | --------- | ------------ | -------- |
| 1      | gold       | `#f7e4bf` | 12.44:1            | `#a97a1b` | 3.42:1       | 3.83:1   |
| 2      | blue       | `#dce9ee` | 12.53:1            | `#1a6f8b` | 5.09:1       | 5.69:1   |
| 3      | terracotta | `#f3ddd8` | 11.95:1            | `#b0503f` | 4.62:1       | 5.17:1   |
| 4      | green      | `#dfebe8` | 12.72:1            | `#36826f` | 4.10:1       | 4.59:1   |
| 5      | violet     | `#e6e0f3` | 12.08:1            | `#6b54a8` | 5.43:1       | 6.07:1   |
| 6      | teal       | `#cfeeee` | 12.67:1            | `#0e8a8f` | 3.72:1       | 4.16:1   |
| 7      | rose       | `#f5dde8` | 12.13:1            | `#b0457a` | 4.72:1       | 5.28:1   |
| 8      | olive      | `#e8ebd0` | 12.75:1            | `#6f7a25` | 4.19:1       | 4.68:1   |

Each fill carries `--mm-black` past 7:1, since a number on a table drawn small is small type, and each edge stands past 3:1 against the floor (`--layout-floor`) and against white, the ground of a section's name pill; `contrast.test.ts` holds every pair to those floors and the palette to eight colours, and reads each figure of the table above, of the out shade table below and of the eight colours' comments in `base.css` back from the tokens, so a figure that no longer holds fails it.
A section's style stores its colour as the number here, so the order is stored data: a ninth colour goes after these, never between.
A section with no style takes the next colour unused in its layout, in the plan's order, and once all eight are used the palette starts again, so a ninth section takes the first (`sectionColors` in [`layoutGeometry.ts`](../front-end/src/components/layout/layoutGeometry.ts)).
**Each colour has an out shade**, `--layout-section-1-out` to `-8-out` (T501): the fill of a vendor's seat on Attendance's map once they have checked out, the colour's tint mixed toward its hue until `--mm-black` reads at least 7.5:1 on it.

| Colour | Hue        | Out shade | `--mm-black` on it | Against the tint |
| ------ | ---------- | --------- | ------------------ | ---------------- |
| 1      | gold       | `#d1b270` | 7.63:1             | 1.63:1           |
| 2      | blue       | `#92bbc8` | 7.52:1             | 1.67:1           |
| 3      | terracotta | `#daa99f` | 7.52:1             | 1.59:1           |
| 4      | green      | `#95bdb3` | 7.56:1             | 1.68:1           |
| 5      | violet     | `#baaed8` | 7.50:1             | 1.61:1           |
| 6      | teal       | `#78c1c3` | 7.56:1             | 1.68:1           |
| 7      | rose       | `#dba5bf` | 7.51:1             | 1.62:1           |
| 8      | olive      | `#b3b985` | 7.55:1             | 1.69:1           |

`contrast.test.ts` holds each to 7:1 under `--mm-black` and to 1.5:1 against its tint, a step in lightness as plain as the tint's from white, so a checked-out table is told from a checked-in one by more than its hue.
A table in no section holds no seat, so it has no out shade.
A table in no section is grey, `--layout-no-section-fill` and `-edge` (12.36:1, 4.03 and 4.50), and a no-table zone is hatched in `--layout-zone-fill` and `--layout-zone-hatch` (`--mm-black` 13.30 and 9.05 on them) inside a dashed `--layout-zone-edge` (3.66 and 4.09).

**How a layout is drawn** ([`LayoutMap.vue`](../front-end/src/components/layout/LayoutMap.vue), [the drawing](implementation/modules/floorplan-placement.md#the-drawing)):

- the floor is `--layout-floor`, and on a screen the venue's floorplan lies on it at half strength and in grey, so the tables stand out over a busy plan and the sections' colours are the only colours, unless the person viewing unticks Greyscale or Faded (`imageInGrey`, `imageFaded`), which draw it in its own colours or at full strength;
- a table is a rectangle at its true size with a 40 mm corner, its edge 1.5px, its number in Outfit 600 at 14px (`--text-sm`) where the table has the room, smaller to fit, and left out below 6px; the number turns with the table and never reads upside down;
- a section's name is `--text-xs` at 600 in a white pill 22px tall, edged 1.5px in the section's edge, 6px from its tables;
- a no-table zone is hatched at 45°, 10px apart, inside a 1.5px dashed edge with a 4px corner, its label at 14px where it fits; a turned zone is drawn turned about its centre, its label upright;
- a selected table is outlined 1.5px in `--mm-black`, the outline's inner side on the outer side of the table's edge with no floor between them (T422), and an alignment guide is 1px of `--mm-blue`, dashed;
- a table picked up by keyboard is drawn lifted: its outline dashed, 6px on and 4px off, and a shadow of `--mm-black` at 30%, 3px under it, straight down the screen however it is turned;
- the selection stands in a frame, 1px of `--mm-black` 6px outside the tables' edges, clear of their outlines: one table's turned with it, several's square to the page; on each of its corners a turn knob, a 10px white circle edged 1.5px in `--mm-black`, with a 28px reach for a thumb and a turning arrow for its cursor, drawn as an inline image rather than an icon, since a cursor is no component (T422);
- a no-table zone drawn and not added yet is a draft (T422, item 19): the zone's fill at 70% inside a 1.5px edge of `--mm-blue`, solid, square to its own sides however it is turned; on its corners four 10px white squares and on its edges' middles four white handles 16 by 8px with a 2px corner, each edged 1.5px in `--mm-blue` and each edge a 12px target its whole length, each showing the resize cursor nearest the way it sizes as the draft stands; and a turn knob above its own top, a 12px white circle edged 1.5px in `--mm-blue` with a 28px reach, 24px out on a 17px stem of it, with the selection's turning arrow for its cursor;
- while the keys are on the editor's map, the stage round it wears the halo, and the focused table its own border;
- a row being drawn is its path, 2px of `--mm-blue`, each point laid a 5px white dot edged 2px in it, the first ringed at 11px in 2px of it while a click on it would close the path, as the place a line drawn by hand began is while letting go there would close it, the tables it would place in their section's tint at 75% with a dashed edge, 5px on and 3px off, their count in white at 12px on a `--mm-black` chip 22px tall, 14px from the pointer, over those tables, the tables a point at the pointer would lay, less those of the row it keeps where they stand, as ghosts, never placed, with no fill and a 1px edge of the section's hue at 60%, dashed 3px on and 3px off, so a table the point would move shows over the row where it would go, the chip then reading "3 tables (7 with a point here)" (T422, item 17), and the keys' crosshair two 24px arms of `--mm-black` over white;
- an area being drawn for Fill an area is its outline, 2px of `--mm-blue`, each corner a 5px white dot edged 2px in it, the first ringed at 11px while a click on it would close the shape; a shape whose sides cross is drawn in `--mm-text-red-on-tint` instead, since it cannot be closed; a box in hand and an area closed are `--mm-blue` at 10% with a dashed edge of 1.5px, 5px on and 3px off;
- every one of those pixel sizes holds at any zoom, and a table's millimetres are what zoom: 100% is 1px to 25 mm, at which a 6 ft table is 73 by 30px.

**A day's map draws each table by who holds it** (T422, D40, D41; [`DayMap.vue`](../front-end/src/components/daymap/DayMap.vue)), never by colour alone:

| Tone         | Means                                           | Fill                    | Edge                                              | Number       |
| ------------ | ----------------------------------------------- | ----------------------- | ------------------------------------------------- | ------------ |
| `filled`     | checked in at the door; taken on the public map | the section's tint      | the section's hue                                 | `--mm-black` |
| `checkedOut` | checked out at the door (T501)                  | the section's out shade | the section's hue                                 | `--mm-black` |
| `outlined`   | not checked in at the door                      | white                   | the section's hue                                 | `--mm-black` |
| free         | no vendor at it                                 | `--layout-floor`        | `--layout-no-section-edge`, dashed 4px on 3px off | `--mm-black` |

Attendance tells its three states apart by the steps in lightness, white, the tint and the out shade, and by each seat's name to a screen reader, the vendor's and their state ("Ana Rivera, checked out"), never by the hue alone.
Every tone's number is `--mm-black`, held to the 7:1 a table's number is held to on each of the four fills (15.54 on white, 13.90 on the floor, 7.50 or more on an out shade); a section's hue as the number on white would be as low as 3.83 (gold) and the muted ink on the floor 4.40, so neither is used.
A free table's dashed edge is the grey of a table in no section, 4.03 on the floor, where `--mm-border` would be about 1.6; `contrast.test.ts` holds each tone for each of the eight colours.

- a table shared by two vendors is two halves split across its longer side, each its own shape with its outer corners round and the split square, so the two edges meet as the line between them; left is the half on the reader's left as the number reads, a table turned a quarter having its left half at the top; each half is labelled with the number and "L" or "R" ("12L") at the size a number takes for the half's box, left out where it does not fit, and drawn in its own tone, a half with nobody at it free;
- a seat or table marked, as a search marks it or a press picks it, takes the selection's outline: round the table, or round the half its seat holds;
- the legend under the map is one line of swatches, each 24 by 14px drawn in its tone in the open location's first section's colours, with the page's word for it at `--text-sm`; on Attendance, "Checked in", "Checked out" and "Not checked in" in that order at every time of day, whether or not the day has a vendor in each, and "No vendor" only on a day the open location's map draws a free table or half, and a no-table zone has no item; a day map that fills its box draws none, and its caller's legend stands in its slot: the public map's is a pill naming each section of the open hall in its colours and "Free table" on a day the hall has one, each with a 14px swatch at `--text-xs` (T465);
- the zoom stands on the map's bottom-right corner, as the editor's does: Zoom out, Zoom in and Fit as compact secondary buttons on a white card with the card's shadow; each press zooms by half again or a third less about the map's middle, Ctrl and the wheel zoom about the pointer at a desk, a mouse drag pans once zoomed, a plain wheel scrolls the page, and a phone pinches and drags; in a box narrower than 30rem the zoom stands under the map at the legend's end instead, with no card, so it covers none of a phone's small map, and the phone keeps the buttons as the one-finger way to zoom a pinch needs beside it (WCAG 2.5.1); a day map that fills its box, the public map's (T465), draws the zoom as a floating white pill with `--shadow-float` and borderless buttons over the map's bottom-right corner, its caller's legend pill over the bottom-left, standing as tall as the zoom, and in a box narrower than 30rem both pills in one row under the map, with the bubble's corners;
- two locations or more are switched by a row of filter toggles above the map, the open one pressed, unless its caller draws the choice: the public map's hall select, for a map that fills its box, and Attendance's location select in its toolbar (T466);
- a location's tables and its floorplan appear together (T501): while the floorplan loads the map draws the floor alone at its own size, so nothing moves when they come, for at most two seconds, then the tables on the floor until the image joins them, and with "Show the floorplan" unticked the tables at once, with nothing said; on Attendance a line under the map says "Loading the floorplan…" then, or "The floorplan could not be loaded. The tables are drawn without it.", at `--text-sm` in `--mm-black`, and the public map says nothing;
- on Attendance the floorplan is drawn as on the layout page, in grey and at half strength unless the person unticks them, and under the legend stand the layout page's three ticks, "Show the floorplan", "Greyscale" and "Faded", one wrapping line of the app's checkbox and its words at `--text-sm`, `--space-4` apart and drawn `--space-2` up toward the legend, each label a `--target-min` target (44px on a phone), Greyscale and Faded disabled while the floorplan is hidden, shown only where the open location has a floorplan;
- on the public map the floorplan is the original, in its own colours and at full strength, with no control over it: a visitor sees the venue as the organizer drew it.

### The brand green is `--mm-green` (`#36826f`)

The wordmark painted `#00DC82` while every primary button painted `#36826f`. `#00DC82` gives white text 1.8:1, so it can never be a button or a link - a brand colour the product would be forbidden from using on any control. The logo's mark is `--mm-green`; its wordmark is black ([brand files and icons](#brand-files-and-icons)).
`--mm-green` was darkened from `#49b096`, on which a white label read 2.65:1 on every primary button, the one a vendor taps at a market entrance among them.
It doubles as ink on white at the same 4.59:1, so the brand is one colour whether it is ink or paint.
Yellow cannot do both: it is a black-text fill (`--mm-black` 7.24:1 on it, white 2.15:1, so white is never put on it), and yellow as text is a token of its own, `--mm-text-yellow`.

### A colour is asked for by its role

One green did three jobs, so a rule now names the job, and each role is a token of its own that `base.css` points at a colour.

- **Brand**: a fill that acts, or a sign of where you are.
  `--brand-fill` with its hover, pressed, ink, edge and focus line draws the primary button, `--brand-line`, `--brand-words` and `--brand-sign` are its line, words and small signs, and the `--bar-*` and `--look-*` tokens are the dark bar's and the page ground's.
  Only these may ever be replaced by an organization's own colour.
- **Mark**: what is ticked, chosen, on, hovered or focused.
  The on toggle's ground is `--on-fill`, beige, a step darker under the pointer (`--on-fill-hover`) and held down (`--on-fill-pressed`).
  `--mark` is `--mm-grey` (`#777474`) for every organization, and draws, among others, in alphabetical order:
  - the edge of a chosen card
  - the edge of a row, card or drop zone under the pointer
  - the edge of a toggle that is on
  - the edge of the row whose drawer is open
  - the focus ring
  - the numbers of a ranked answer
  - the tick in a menu
  - the ticks and radio dots (`accent-color`)
- **Good**: a status, a success, a chart or a figure.
  It is `--mm-green` and its tints by name, and nothing replaces it.

A destructive button is filled with the same `--mm-grey`, with white words at 4.63:1, so it is never read as an organization's own colour; red fills no button, and is for a refusal, an error, a warning, what is required, a chip, a chart and the cross that removes a question's option.
A menu's removing item, such as Remove, is written in the menu's own black like its other items, and a removal that stands alone is a plain compact button.
`theGreenSaysOneThing.test.ts` lists each file that may name `--mm-green` outside the style sheets, with what it says there, and fails on any other.

### An organization's colour

An organization may pick one colour, and its markets' pages wear it in place of Conventioner's green.

- **One function computes it**: `lookTokens(colour)` in [`organizationLook.ts`](../front-end/src/utils/organizationLook.ts) answers every brand, bar and look token from the colour, and nothing else in the front end computes one.
  The fill is the colour as picked; the ink on it, hover, pressed, the edge, the words and the signs are worked out from contrast, the page's ground and its line and the strip from luminance, and `theColourRule.test.ts` holds the result for twelve colours.
- **A colour too faint for 3 to 1 against the ground** takes the thin dark edge `--mm-border` on its fill and draws its signs in `--mm-black`.
- **The tokens are set on the document's root**, since dialogs are drawn outside the page's own element, by [`useOrganizationLook`](../front-end/src/utils/useOrganizationLook.ts).
  It takes them off only for the caller that set them, because Vue sets the next screen up before it tears the last one down.
- **The workspace wears it**: `useOpenMarket`, through which every workspace screen opens its market, calls it, so no screen calls it itself.
  Markets, Organizations, Invitations, Approvals and sign-in never call it and stay green, and Conventioner's top bar wears the colour only in a market's workspace ([the app bar](implementation/modules/app-bar.md)).
- **With no colour, a logo alone included, no token is set.**
- **A logo** is drawn by [`OrganizationLogo`](../front-end/src/components/OrganizationLogo.vue), in a market's workspace before the market's name in [the top bar](implementation/modules/app-bar.md#the-markets-name), and at the head of a page that wears a look by [`OrganizationBand`](../front-end/src/components/OrganizationBand.vue), with a strip of `--brand-strip` along the foot when there is a colour and a thin `--mm-border` line when there is a logo alone.
  Its picture is read by [`useOrganizationLogo`](../front-end/src/utils/useOrganizationLogo.ts) into an object URL that is revoked when the logo goes, and a picture that cannot be read or drawn gives the place up.
- **The vendor's pages**, the market page and the vendor page, call `useOrganizationLook` and draw their head through [`BandedPage`](../front-end/src/components/BandedPage.vue): the band spans the window, with a colour the page under it takes `--look-ground` down to the window's end and its content stands on one white card, and with a logo alone the band and the page are white.
  The market page sets no token while it draws the public map, so the map stays green.
- **The chosen tradeoffs**:
  - Hover and pressed step the colour away from the words on it.
    On a nearly black or a light colour, bright yellows included, they step toward the words, since no step can be seen the other way.
  - On a coloured button or bar the focus ring is a white or black line, in place of the green look's near-black ring on a button and translucent white one on the bar.
    Elsewhere on a page, ticks, chosen edges and focus stay grey.
  - On a middle tone the open tab is told by its line alone.

### Two grounds, not one

`--mm-green` measures 4.59:1 on white and **4.43:1 on the off-white `#FBFBFA`**, and it is the current-phase label on every market screen that wears no [organization colour](#an-organizations-colour).
A token is only AA on the grounds it was measured against, so the phase rail's ground is white (E16/F01/S03).

So a chip carries its own ground: the `--mm-chip-*` tokens are opaque, the tint already laid over white, and `contrast.test.ts` asserts each with its ink.
Translucent tints took on the beige review card beneath them and fell below AA there (E26/F10/S01).
Nor does an ink carry over from white to a tone's own tint: `--mm-green` reads 3.75:1 on `--mm-chip-positive` and `--mm-red` 4.40:1 on `--mm-chip-destructive`, which no walked screen showed until the reviewed list put a "Rejected" chip on it (bug 43), so those chips take inks of their own, `--mm-text-green` and `--mm-text-red-on-tint`.
The attention chip takes `--mm-text-yellow-on-tint` for the same reason: `--mm-text-yellow` is 4.52:1 on white and 3.62:1 on `--mm-chip-attention`.
The panel of a refused move's blockers (`BlockerPanel.vue`) is drawn on the destructive chip's ground, `--mm-chip-destructive`, with `--mm-text-red-on-tint` as the ink of its heading, blockers and links for the same reason, and its border and the lines between its blockers are `--mm-red` at 14% over that ground.
The import's value fixes still waiting stand on that ground too ([`ValueFixes.vue`](../front-end/src/components/ValueFixes.vue)), opaque so that a tinted ledger row under them does not darken it, with `--mm-text-red-on-tint` as their title's ink.

## Brand files and icons

The brand has one folder, [`front-end/src/assets/brand/`](../front-end/src/assets/brand/):

| File                                 | What it is for                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| `conventioner-logo.svg`              | The full logo, mark and wordmark; [the app bar](implementation/modules/app-bar.md) draws it. |
| `conventioner-mark.svg`              | The mark alone, in its colour, for wherever the logo does not fit.                           |
| `conventioner-mark-currentcolor.svg` | The mark in `currentColor`, for a dark ground or a coloured control.                         |
| `conventioner-wordmark.svg`          | The wordmark alone.                                                                          |

The mark is `#36826F`, which is `--mm-green`, and the wordmark is black.
An `<img>` does not inherit colour, so the `currentColor` copy only takes the colour around it when it is inlined.
The mark and the wordmark are the logo's own two paths, unchanged, and [`theBrandHasOneFolder.test.ts`](../front-end/src/__tests__/theBrandHasOneFolder.test.ts) fails when either drifts from the logo, since a copy of a path is free to become a different drawing with nothing on screen to show it.

The favicon set in [`front-end/public/`](../front-end/public/) is generated from the mark, and [`front-end/index.html`](../front-end/index.html) links it:

| File                           | Size       | Ground                 | For                                                                                                                       |
| ------------------------------ | ---------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `favicon.svg`                  | vector     | transparent            | Every browser that takes an SVG favicon; a byte-for-byte copy of the mark.                                                |
| `favicon.ico`                  | 16, 32, 48 | transparent            | A browser that does not.                                                                                                  |
| `apple-touch-icon.png`         | 180        | white, the mark at 140 | iOS, which fills transparency with black.                                                                                 |
| `icon-192.png`, `icon-512.png` | 192, 512   | transparent            | The manifest's `any` icons.                                                                                               |
| `icon-maskable-512.png`        | 512        | white, the mark at 384 | The manifest's `maskable` icon: a launcher crops it to its own shape, and the mark stays inside the central 409px circle. |

When the mark changes, run `npm run brand-icons` in `front-end/` and commit what it writes.
[`scripts/brand-icons.ts`](../front-end/scripts/brand-icons.ts) renders with the Chromium `@playwright/test` installs and writes the ICO itself, so it adds no dependency, and neither CI nor the build runs it, so a deploy's build needs no browser.
`theBrandHasOneFolder.test.ts` asserts what the committed icon files hold and compares no PNG with a fresh render, since a render's bytes depend on the Chromium that draws it.
`index.html`'s ICO link says `sizes="32x32"` on purpose: without it Chrome may choose the ICO over the SVG, and `sizes="any"` makes it download both.
[`manifest.webmanifest`](../front-end/public/manifest.webmanifest) is written by hand, the icon sizes it names are the ones the script writes, and its `display` asks for `browser`, since an organizer copies a market's link from the address bar.
What an icon on a home screen then opens is the phone's to decide: on iOS 26 the "Open as Web App" toggle in the Add to Home Screen dialog decides it, and no phone has tried this yet.
[`the-brand-reaches-the-browser.spec.ts`](../front-end/e2e/the-brand-reaches-the-browser.spec.ts) fetches every icon as a browser would and holds its content type, since a missing file falls through to `index.html` with a 200.

An icon lives in [`front-end/src/components/icons/`](../front-end/src/components/icons/) as `Icon<Name>.vue`, a local SVG drawing in `currentColor` ([ADR 0015](adr/0015-the-app-owns-its-components.md)).
An icon copied from Lucide draws at `1em`, hidden from assistive technology, so the `font-size` and `color` around it size and colour it (`theLucideIconDrawsLikeTheText.test.ts`).
An icon is added when a screen uses it, and [`everyIconIsUsed.test.ts`](../front-end/src/__tests__/everyIconIsUsed.test.ts) fails, naming the icon, for one that no source file outside the tests, the icons folder and the dev-only component library in `src/dev/` imports.
It reads what a file imports, never a name, so an icon named only in a comment, or imported only by a line commented out, still fails.

## The primitive layer

Tokens alone cannot fix what is actually wrong. A `--radius-control` does not stop a file writing `height: 45px`, and the concentrated damage is exactly there: five control heights on the login screen, ten on Market Setup, four disabled treatments, sixty button-ish class names, two designs for the same `Manage` button.

`.btn` and `.field` own height, padding, radius, type and the disabled state, `.chip` its padding, radius and type, and `primitives.css` holds the shared focus rules, a border for a button and a halo for a link, a `summary` and any other keyboard stop but a field, which a component's own rule may redraw, as set out below.
They live in `front-end/src/assets/primitives.css`, and `src/__tests__/primitives.test.ts` is the reference a migration checks against.
It parses the sheets that ship rather than mounting components, since a component mounted under happy-dom wears none of the global ones.
It wears none of its own `<style>` blocks there either, so a unit test of a component's border or breakpoint reads them from the file, through [`support/sfcStyles.ts`](../front-end/src/__tests__/support/sfcStyles.ts).
Paddings, radii, type sizes and gaps in `primitives.css` come from the scale's tokens, never a literal pixel, so a primitive is restyled from one place.
A field's wrapper, such as `.input-container` in [`ElementAssignmentOptions.vue`](../front-end/src/components/elements/ElementAssignmentOptions.vue), holds the field and nothing else: the `.field` inside draws the box and sets its height, where an input stripped of every style renders as a blank white area with no edge (bug 13).

**Every rule of the global sheets is in one cascade layer, `global`**: `main.css` imports `base.css` and `primitives.css` into it and holds its own rules in it, so a component's own rule, which is in no layer, outranks each of theirs whatever its specificity or the order the sheets arrive in.
The order is not the same everywhere: the dev server injects `main.css` before each component's style, while a production build links a shared chunk's CSS before the entry's.
Without the layer a component rule in a shared chunk that tied a global one on specificity won on the dev server and lost in production, as every `ScrollBox` scroller that is a Tab stop did: it drew the outer halo of the `[tabindex='0']` rule, which the dialog or panel around it cut off, in place of its own inset one.
A global sheet names no layer of its own, and `primitives.test.ts` fails on a rule of `main.css` outside `global`.
Every primitive and reusable component is drawn in its variants and states on the [component library](implementation/modules/component-library.md)'s page, `/dev/components` in a development build, which is where one is looked at and critiqued; the test, not the page, holds the contract, since a test fails when the contract drifts.
Reach for a primitive rather than deciding again.
For a button, lint holds this: [every button wears a shared style](implementation/conventions/every-button-wears-a-shared-style.md), is a kind named with its reason, or is on the list of places that stood when the rule came.
They and `AppDialog` are the app's components: it installs no component library, and a widget too hard to own starts from a headless one styled with these tokens ([ADR 0015](adr/0015-the-app-owns-its-components.md)).
The searchable picker is the app's own, and the ADR records why that combobox did not take a headless one.
Two smaller controls had no owner either, each re-decided per file, and are primitives of their own: `.add-row`, the button that adds a row to a plan card (it was an icon with a click handler, unreachable from a keyboard), and `.drag-handle`, the control that reorders a row (E17/F01).
`.add-row`'s plus is sized in `em`, so it follows the control's type, and is drawn with a 1.25 stroke, since the icon's 1px stroke on its 24px viewBox thins as it is scaled down.
`.drag-handle` draws its icon in `currentColor`, so the handle's own colour and hover reach it, and sets no height, which is each consumer's to decide.
A consumer keeps the handle inside its row, as the tier card's 24px grip in a row at least 32px tall does (`.click-drag` in [`ElementTierSetup.vue`](../front-end/src/components/elements/ElementTierSetup.vue)): taller than the row, its grip is painted outside it and reads as a rendering error rather than a handle.
Its grip, `IconClickDrag.vue`, is a grid of six dots rather than two strokes, since two parallel lines read as a rule and a grid of dots as something to grip (E17/F01/S02), and it sets no colour or opacity of its own.
A new button that shows a sign and no word is one of two kinds, and always has an accessible name; the app's older ones have not moved to them yet (T1194).
`.btn--sign` is the square form of a `.btn`, for a sign that stands as a control of its own: a new pair of arrows that moves a thing up or down takes `btn btn--secondary btn--compact btn--sign`.
It is a form and not a fourth intent, so it takes its intent's hover, held-down, focus and disabled looks.
`.quiet-sign` draws no outline, for a sign that belongs to the thing it sits on: a cross that closes or clears, a row's three dots, the phone's menu button.
It is `--control-height` square, or `--control-height-compact` with `.quiet-sign--compact`; a shade of black comes behind it under the pointer, stays while what it opens is open (`aria-expanded`), and deepens while it is held down.
`.quiet-sign--on-dark` draws the sign, its shades and its focus border in white, for a dark ground.
A disabled `.quiet-sign` does not take the shared disabled state: it draws no box, so it has no ground to turn beige, and only its sign goes faint, in `--mm-border`.
That is its look on a light ground alone: on a dark one that ink cannot be seen, and `.quiet-sign--on-dark` has no disabled look of its own, so one that can be disabled needs one first.
A row's remove control in the plan's Tier, Location and Section setup cards is quiet rather than hidden: `.hidden-icon` in `main.css` draws it at 35% opacity until the pointer is over its row, where `visibility: hidden` had each of those screens read as though only the row under the pointer could be removed.
A row's remove control, in those cards and in the priority rules, is a `<button>` with an accessible name, at least 24px each way (WCAG 2.5.8), never an icon with a click handler, which a keyboard cannot reach and nothing names (bug 44).
Its icon in those cards is a fixed square (`.icon-close-round`), never a percentage of its cell, which draws it 8px by 20px in a narrow column.
The rows of those cards take their least height, their padding and their remove control's box from one rule, `.setup-row` and `.row-remove-button` in [`ElementSettingContainer.vue`](../front-end/src/components/elements/ElementSettingContainer.vue), so two lists that sit side by side match, with their remove controls shown or not.
`.visually-hidden` is a utility rather than a primitive, words for assistive technology alone, such as the address after an invitation's "Withdraw": out of sight but in the accessibility tree, which `display: none` would take them out of.
`PaymentsView.vue` copies its rule for its figures' headings on a phone, so the two change together.
A choice between a few ways of doing something is a `.choice-card`, each with its label and a line of help (E24/F04): how vendors apply, asked as a market is created and on Market Setup.
A frozen choice still says which it is (E28/F04/S03): every card but the chosen one goes beige, and since a disabled radio takes no accent colour, the chosen card keeps the white ground, with a grey ring inside its border and a bold label.
The help takes `--mm-text-muted-on-beige`, since it sits on white and on beige, where `--mm-text-muted` reads 4.23:1.
A link on a line of its own is `.link-alone`, a target `--target-min` tall in the link ink, underlined under the pointer: "Forgot password?" under sign-in and "Back to sign in" under the password and verification pages, which each carried a copy of the rule as their own `.link` (T181).
`primitives.test.ts` fails on a rule in any of those four views that names `.link` or `.link-alone`, so the copies do not come back.
A control that changes the form and goes nowhere is a button, even in that look: "Use a different email" under the code sign-in is a `.link-alone` button with its own ground, border and padding taken off (T263).
A link inside a sentence is not one, since it sits on the sentence's line.
"Forgot password?" goes somewhere, so it is a link, which can be opened in a new tab and whose address is read out (T181).
A button that reads as a link is a `.link-button`: no box, the link ink, `--target-min` tall, underlined under the pointer and while held down (T1194).
`.link-button--small` stands beside small type, and `.link-button--in-text` sits inside a sentence, on the sentence's line and underlined at rest, since only its colour would tell it from the words around it.
A word follows it there, never a comma or a full stop, which can wrap to the next line alone, since a button is one box to the line.
Disabled, by `disabled` or, when it must keep the focus, by `aria-disabled`, it is muted and never underlined.
Its focus border stands just outside its words, since it has no edge to draw one inside.
A row of a menu that opens is a `.menu-row`, a button or a link, `--target-min` tall: beige under the pointer or the keyboard's focus alike, and darker while held down.
A row that cannot be chosen is `aria-disabled` and not `disabled`, so the keyboard still reaches it; it stays white, in muted words.
A link that is one draws its halo inside its edge, since the menu's list clips a halo outside it.
The style for a tab of a screen is `.tab`, for a `role="tab"` button whose look follows `aria-selected` alone: muted words that go black under the pointer, and when open, bold black words over a `--brand-line`, the token kept for an organization's colour to replace, while the words stay black.
It has no disabled look, and the strip it sits in, its line and its scrolling, is each screen's own.
A choice among many, found by typing, is [`SearchPicker.vue`](../front-end/src/components/SearchPicker.vue) (E38/F08/S03): a field over a grouped list that it narrows as it is typed in, worked by the arrow keys, Enter and Escape, its list opening in the flow under the field so a dialog's scroller cannot clip it; it narrows a group and never hides one, a named group with nothing matching saying so and one with no name drawing nothing, unless the caller gives `hidesEmptiedGroups`, as `ChoiceField` does, and then a group the words emptied is not drawn and words that find nothing say so once, in a line under the listbox and outside it, since a listbox holds options and groups only; the caller says what the words find.
In a short scroller that list can lie past the foot, so opening it and typing bring the list and the field into view, the field first where both do not fit, unless the caller gives `listOver`.
Chips above them may then lie past the top.
The list and then the field are each brought into view by a call of their own, since the whole picker, holding many chips, can stand past both edges of its scroller, where `scrollIntoView`'s `nearest` moves nothing.
Each opening makes those calls, not only a change of the active row: reopened, the active row is the one it already was, so nothing else would show the list.
[`the-component-library-export-vendors.spec.ts`](../front-end/e2e/the-component-library-export-vendors.spec.ts) opens the picker a second time to hold that.
In a dialog, only its body scrolls for it: the frame around the body holds the list whole, so the title stays where it is.
Reopened on a choice, it selects that choice's label, so typing replaces it and searches afresh rather than running on from the label; left untouched, the choice stays.
A picker with no choices at all never opens its list, so the note beside it says why there is nothing to choose; in a picker with choices, "Nobody matches" (the caller's `noneWord` in place of "Nobody", where the choices are not people) shows under the rows once the words find none, no `Use "<words>"` row is offered and no more than one group is drawn, there being no group to say so in; where several are drawn, each named group the words empty says "None match" under its name.
A group with no choices at all is not drawn.
Given a `cap`, it draws at most that many matches, counted across the groups in order, over a line "N more, type to narrow" that stands under what scrolls, since a list cut short says so where it is read, and that the keys skip; a group the cap alone leaves out is not drawn, and one choice held while the matches pass the cap is drawn first, as several are, and is the active row, so Enter keeps it (T263).
A group the `cap` leaves out has matches, so "None match" under its name would be false.
Without a `cap` it draws every match.
The list is a frame holding a `ScrollBox` and that line, so the bottom shade lies above the line and never over it; the arrow keys bring the active row into view clear of a shade, by its `scroll-margin-block`, and a row under the pointer is not moved, or the pointer would be left on the next row in the shade's depth.
The frame clips, so the rows and the shades keep to its round corners.
Where a line stands under the rows, "N more" or the one saying the words find nothing, the rows drop their bottom padding, and the second line adds it to its own, `--space-3` under it in place of `--space-2`.
Every row is a `--target-min` target at least, its one line centred in it and its tick on that line, on a phone's 44px too for every picker (`--row-inset`); a row that wraps grows down from there.
The active row stands on `--mm-beige` and is never focused itself, the field keeping the focus and naming it by `aria-activedescendant`; an option's `detail` takes `--mm-text-muted-on-beige` on every row, since `--mm-text-muted` reads 4.23 on that beige.
Given `multiple` it holds several choices as `.chip--neutral` chips above the field, each as tall as its remove button's target, its words the option's `chip` where they differ from its label, Backspace in the empty field taking the last; a chosen row the list draws is ticked, the list and the words stay after a choice, and choosing a row again removes it.
A chosen option stays in the list, so no row moves under the pointer, and the words left after a choice are selected, so the next word replaces them.
With `multiple` every row keeps the tick's room at its left, chosen or not, so the labels line up and none moves as it is chosen.
Only a fresh press of Backspace takes a chip: a held one, which the browser repeats, takes none, so clearing the words stops at the empty field.
A pointer that removes a chip leaves the field its focus, its words and its open list, since the chips' list prevents `mousedown`'s default; removed by the keyboard, whose focus was on the chip's button, the focus goes to the chip that takes its place, else to the one before it, else to the field.
A chip is never wider than the picker: a long name or address wraps inside it.
An option's `address` says its label and chip hold an address, drawn by `EmailAddress.vue`, so a row or chip narrower than it wraps it; `personOption` sets it, and "Assigned to" sets it on its reviewers, so every chooser of a market's team has it; `vendorOption` sets it too, so the placement dialog's vendor pickers have it.
With a `cap` the matches pass, every chosen match is drawn first, so every choice opens ticked at the top and the rest fill what is left of the `cap`; who leads is settled as the list opens and as the words change, so no row moves under the pointer.
They are drawn in the options' order, and all of them even where they alone pass the `cap`, since each has its chip already.
Given `acceptsTyped`, trimmed words that are no option's label, capitals aside, are offered as `Use "<words>"`, which leads the list outside the `cap`, so the keys reach it first; choosing it makes the words the value, shown by the field or a chip, and the list opens for words even with no options.
Reopened on such a value no row is active, so Enter keeps it, and words that differ from an option only in capitals take that option, so "stickers" never stands beside "Stickers": it is the active row, drawn first if the `cap` would leave it out; among several, words a typed chip holds in other capitals are that chip, so they make no second one.
Where two options differ only in capitals, as two answers in a vendor file can, the words take the one spelt exactly as they are, else the first that matches capitals aside.
Words left when the field is left, or when Enter goes on to the form, are kept with `acceptsTyped`, as the option they name or as typed (`wordsAreValue` has written them already as typed, so only an option they name in other capitals is written then), and otherwise cleared.
A press of the main button past its open list leaves the field only as the press ends, since changing the list as the focus goes would move what lies below it from under the pointer and lose the click; a free-text field's words are written before that click, which may read them and whose target is settled by then.
Only the main button's press is counted, since a context menu can take the end of any other's.
A key pressed in the field ends a press still counted, one that never got its end, as a press on a scroll bar may not.
The field is left on a timer set as the press ends, since the click that press makes lands before a timer does.
The list prevents `mousedown`'s default, so the field keeps the focus while a choice is clicked and its blur does not close the list before the click lands.
Reached with a choice in it, by any path, the field has that choice selected, so what is typed next searches by itself rather than running on from the label.
It selects as it takes the focus and not only on a click, since a dialog can open on such a field with no click, and a script's focus leaves the caret at the words' end.
Given `holdsChoice`, one choice holds until another is taken, as a filter or a card that writes on a choice needs: typing emits nothing, and on leaving the field or on Escape the field names the choice again; without it the first word lets the choice go, as a dialog that acts on Save needs, which then never acts on a choice its field does not show.
A choice so let go no longer leads a list its `cap` cuts short.
On one choice, while the field holds words, a new value takes their place and the field names it, except the trimmed words themselves under `wordsAreValue`, or an empty value otherwise, which leave the words as typed.
Given `wordsAreValue` with `acceptsTyped` on one choice, as a screen that writes as it is typed needs, every keystroke emits the trimmed words as the value, so no empty value comes between a filled one and the words replacing it; the field keeps the words as typed until it is left, then names the value, an option's label or the trimmed words, and Escape closes the list and keeps the words.
Escape keeps them as a plain input does, undoing nothing, and a list reopened on words still being typed selects nothing, so a click places the caret in them.
Given `disabled`, its field and chips take nothing and its list closes, as while the choice is being saved; `describedBy` names words beside it that describe its field, such as a hint.
It is a primitive, so it knows nothing of vendors.
The placement dialog's pickers are its first use, with no `cap`; Choose reviewers is the first of several, in [`ReviewerPicker.vue`](../front-end/src/components/market/ReviewerPicker.vue); "Who will follow up" and the review card's "Followed up by" choose one person, the card with `holdsChoice`.
The card's chooser is at most 28rem wide (`.follow-up-owner-picker`), as wide as a long address needs and no wider than the card.
The All view's "Assigned to" and the market history's "Who" hold their choice too, as filters.
Given `listOver`, its list lies over what follows and moves nothing, as those two need: in the flow, "Assigned to" would push the rows down beside a wide empty band, and "Who" would push the filters below it down beside an empty half of its row.
On the All view ([`ApplicationsAll.vue`](../front-end/src/components/application/ApplicationsAll.vue)) "Assigned to" takes 22rem of the filters' line and at most 28rem, a width that holds an address and stays put as the choice changes, since the list it opens is as wide; its label stands beside the field until the field would be under 14rem, too short to read an address, and then over it.
That list is as wide as the picker, unless its screen's own rule sizes it.
"Who" gives its list the width of both its columns, so a phone reads an address on one line; in a dialog, what passes the scroller's edge takes a scroll.
Given `hideLabel`, its label is `.visually-hidden`, for a row that says what the field is; given `invalid`, its field is `aria-invalid="true"` and ringed in `--mm-red`, as Pricing rings a field, and the words saying why are the caller's, through `describedBy`.
Given `compact`, its field is `.field--compact`, as tall as the compact controls beside it in a toolbar's row.
An option whose value is `''` is a real row under `holdsChoice`, chosen while the value is `''`, as "Ignore this column" needs.
Given `leads`, those options are drawn first whatever the words, outside the `cap` and its count and ahead of `Use "<words>"`, as a way out that must stay in reach needs ("Ignore this value"), and the line saying the words find nothing still shows under them; opened with no words and nothing held the keys start on the first, while words start them on what the words find, a lead only where the words find it too, so Enter never sets a value aside for words that meant something else (T263).
An option that is `disabled` may not be taken, as a target another column holds: drawn in `--mm-text-muted` with `aria-disabled="true"`, its `detail` saying why, passed by the keys and as the first active row, taken by neither a click, Enter nor words naming it; words still find it and the cap still counts it, so nobody wonders where it went.
Held as the choice, such an option is named by the field and no row is active as the list opens, so Enter keeps it.
Given `clearsOnChoice`, on one choice, each choice is added elsewhere, as a ranked list's next answer: after emitting, the field empties, the list closes and the focus stays, ready for the next word, and the value stays `''`.
Given `fieldId`, its field has that id, for a link elsewhere on the screen to name.
Its exposed `show()` takes the focus and opens the list, for a link elsewhere on the screen, and answers whether the list is open; its `showChoice()` has the field name the choice that holds again, for a screen whose server refused the one just taken, leaving words being typed.
A disabled picker's `show()` takes neither the focus nor the list and answers false, and one with no rows to list takes the focus and opens none.
A choice from a set that can grow is [`ChoiceField.vue`](../front-end/src/components/ChoiceField.vue) (T223): a native select at 12 choices or fewer, the same to its screen as the `SearchPicker` it mounts past that, so no screen writes the threshold, the cap or the two markups.
**The threshold is one number**: its `COMBOBOX_PAST` is `ListFrame`'s `LIST_FIND_FROM`, 12, the length past which a list has its find field too, and a screen drawing its own small form compares against that export, with `COMBOBOX_CAP` and `labelHolds` for the `SearchPicker` it mounts past that, as `ChoiceConditions` does: a choice of several has no `ChoiceField`.
It counts the whole set, `wholeCount` where the screen gives it, else the options drawn, so a set that shrinks as it is used never turns into the other control under the caret; the import's value fixes give it the question's answers, leaving "Ignore this value" out of the count, and pass that choice as `leads`, the select's first row after "Choose…" and the picker's `leads`, so neither the cap nor the words hide it; `leads` count toward no threshold (T263).
At 12 or fewer the select carries the `testid` and the `name`, a group with a label is an `optgroup`, and `placeholder` is its empty row.
Past 12 the picker's root carries the `testid`, it draws 50 of what the words find, its words find by the label unless the screen gives `finds`, and its list lies over what follows, at least 22rem wide, or the window's width less twice `--space-8` where that is narrower, with its right edge on the field's, so a long answer reads on a line or two in a narrow column.
That rule is `ChoiceField`'s own, written on two of the root's classes (`.choice-field-picker.search-picker--list-over`), so it out-ranks the picker's own `left: 0` whichever of the two stylesheets loads first.
A card's body scrolls nothing and clips nothing ([`ElementSettingContainer.vue`](../front-end/src/components/elements/ElementSettingContainer.vue)), so such a list passes a card's foot whole.
A host that clips or scrolls, as the frame of Pricing's table does, gives `listInFlow`, so the list pushes what follows down rather than being cut off; `ChoiceConditions` does, on either card.
Its add row (`.condition-add`, "Add a rule on" or "Add a condition on") holds the label, the choice and the button packed to the start and wraps where the column is narrow, as a price group's is beside its prices on a 1000px screen, rather than squeezing the choice to a sliver: the choice grows to 24rem and never shrinks below 12rem.
The row aligns on the baseline, so the label and the button stay on the line of the field's words however tall its open list makes the field's column.
An option that is `disabled` is an `option` that is `disabled` in the select, its `detail` on its line, since a select's row has one, and in the field a row as above.
It never keeps typed words, so a fix can only name what the question offers; a free-text field is `SearchPicker` itself.
`writes` is the picker's `holdsChoice`, for a choice acted on as it is taken; `noneRow` is for a choice that may go back to none, as the Discord card's: while one holds, its words are the field's first row, whose value is `''`, as the select's empty row is, counting toward no threshold, and the picker's first lead, so it stands above the choice held and is drawn whatever the words (T263); `adds` says each choice is added elsewhere, as a rule's "Add an answer" and "Add from your file" do: the value stays `''`, the select goes back to its empty row and the field is the picker's `clearsOnChoice`, and the screen gives `wholeCount`, since such a set shrinks as it is used; its `open()` opens the list from elsewhere on the screen, and answers false where nothing opened, on a browser with no `HTMLSelectElement.showPicker` or one that refused it; its `showHeld()` shows what `modelValue` holds again, for a screen whose server refused the choice just taken; and `fieldId` is the control's id, the select's or the field's, for a link elsewhere on the screen to name.
The applicant's form compares a question's options against the same number ([`LongQuestion.vue`](../front-end/src/components/application/LongQuestion.vue), T223): past 12 a `select` is a `SearchPicker` capped at 50 and a `multi_select` the same with `multiple`, in the page's flow, and at 12 or fewer each stays the select or the checkboxes it was.
The question's words stay where every question has them, hidden from a reader and tied to no control, a press on them putting the caret in the field, and the field takes those words as its name, required mark and all, so the question is heard once.
It is never `holdsChoice`, as a form acts on Save: the first word lets a choice go, and words not chosen clear on leaving the field.
A locked question is `disabled`, a question in error is `invalid` and described by its error, and a stored answer no option offers is a chip among several; on one choice the field is empty, and the form's required check counts it as no answer, at either size.
`FormPreview` mounts the same component disabled and `compact`, as tall as the preview's other fields, so the organizer sees what an applicant will get ([applying online](business/flows/applying-online.md#h3a-a-new-vendor-applies)).
The form takes the field past 12 so that an applicant on a phone does not scroll through a question's 60 checkboxes.
The preview passes `previewing` too, which keeps the placeholder an applicant reads, "Find an answer"; any other disabled `LongQuestion` with no answer says "No answer chosen", since a field that takes no typing has nothing to find.
The emailed six-digit sign-in code has one field, [`CodeInput.vue`](../front-end/src/components/CodeInput.vue), which both sign-ins use: the vendor page's code step and the organizer's "Sign-in code" step (T191 F21).
It is a `.field` 48px tall at `--text-xl`, the one field read at a glance and the one height [the check of typed heights](#what-keeps-this-true) lists, with tabular figures, and the one field whose text is centred: its `letter-spacing` and `text-indent` take one custom property, `--code-spacing`, since a browser adds the spacing after the last digit too and a centred run without the matching indent sat half a space left of centre.
Its placeholder, `000000`, clears on focus, so the empty field's caret, drawn at the box's centre, is never drawn inside the digit group; the label over it names it, as every label does.
[`the-code-field.spec.ts`](../front-end/e2e/the-code-field.spec.ts) holds both sign-ins' field inside its card with its digits centred within 1px, at 1280, 390 and 320 wide.
An input's text has no range to measure, so the spec computes the run of the digits from the field's own font, spacing, indent and alignment, with a canvas's `measureText`.
A row of pressed buttons that filters a list or switches a view is [`FilterToggles.vue`](../front-end/src/components/FilterToggles.vue) (T200): compact secondary `.btn`s in a named `role="group"`, one choice by default or several with `multiple`, each named by the words it shows, its label then an optional count.
The row wraps and a long label wraps inside its toggle, so it never scrolls sideways, and on a phone a toggle is at least 44px each way.
One rule holds in every row, Daniel's choice on 2026-11-04: pressing the chosen toggle again lets it go, and nothing pressed means all, so a row needs no All toggle, and Markets' phase filter has none.
With one choice, letting go empties the value, unless the row names in `rest` an option to return to: its default, or the All toggle a row still draws, which stays pressed when it is pressed again.
Several emit in the options' order, and an id in the value that no option offers goes with the next press, since no toggle could let it go.
A toggle given a `count` draws it after its label, 0 as 0, in tabular figures, so a row of counts keeps its width, and muted until the toggle is pressed; a toggle given none draws none.
Export vendors' Status and Discord filters mount it, with `multiple`; the library's `filter-toggles` entry lists the eight rows it would replace.

**A screen's toolbar is built from four shared parts** (T466, release walk F5 and F7), and the library's `toolbars` entry draws each.
[`ToolRow.vue`](../front-end/src/components/ToolRow.vue) is one row as wide as the card it stands in: its controls the compact height, 28px at a desk and 44px on a phone, `--space-3` (12px) over and under them and the gutter, `--space-6`, on its sides (`--space-4` at 640px and under), white, over a 1px `--mm-border` rule that runs edge to edge.
No height is written: the row is its controls and its padding.
Its default slot is its start, which grows to take the room left, so a search in it fills the row; its `end` slot, drawn only when given, stands at the row's inline end and does not wrap above 640px, so when the row is too narrow the whole end moves under the start as one; at 640px and under the end starts its own line at the start edge and wraps.
The start comes first in the markup, so the Tab order follows the row as drawn.
[`ToolGroup.vue`](../front-end/src/components/ToolGroup.vue) groups controls at a row's end (List and Map; Print roster and Door code; Refresh): above 640px a group after another stands `--space-3` apart behind a 1px `--mm-border` rule, and at 640px and under groups drop the rule and their controls wrap as the row's own, so no rule is left at a wrapped line's start.
[`SegmentedControl.vue`](../front-end/src/components/SegmentedControl.vue) is a choice of one among a few (List and Map, All and One by one, the review's statuses), drawn as one joined box: compact secondary `.btn`s with `aria-pressed` in a named `role="group"`, optionally `aria-describedby` its hint, each test id `<testid>-<id>`.
One option is always on, so pressing the pressed one emits nothing, where a `FilterToggles` row lets it go.
Every option keeps its own 1px border and one after the first gives up its start edge, so no border overlaps and no negative margin is needed; only the box's four outer corners, the first option's start corners and the last option's end corners, take `--radius-control`; the pressed option draws the on toggle's look, and the option before it colours its end edge `--mark` (`:has(+ [aria-pressed='true'])`), so the pressed option is edged in grey on all four sides.
A label never wraps inside the box, and each option is at least `--target-min` wide, so a short label is still a whole target.
With `wrapsOnAPhone`, at 640px and under the options wrap `--space-1` apart, each with its whole border and four round corners; without it the box stays joined, as two short options fit a phone.
Wrapped apart, the option before the pressed one keeps its end edge `--mm-border`, since the pressed option there draws its own start edge.
[`PinnedTools.vue`](../front-end/src/components/PinnedTools.vue) pins a screen's toolbar rows, its `tools` slot, over the screen, its default slot, both inside one root, so the block stays pinned to the screen's end.
From 1024px, the market frame's own break, the block is `position: sticky` at `calc(var(--banner-h) + var(--market-frame-h))`, white, at `z-index` 10, under the frame's 20 and over the rows, so it never moves as the page scrolls and only the list or the map passes under it; under 1024px it scrolls away with the page, as the frame's rail does.
It draws no rule: its last row's is the block's bottom rule.
A screen puts it where it spans the card's whole width with nothing between it and the frame, so at rest it already stands where it pins.
It pads nothing: the rows inside pad themselves.
It measures the block with a `ResizeObserver`, as `MarketFrame` measures itself, and publishes the height, unrounded as the frame's is, as `--pinned-tools-h` on its root (`0px` before the first measure and with no observer, and outside a block, where `base.css` defines it), so a second sticky row in the screen stands under it at `calc(var(--banner-h) + var(--market-frame-h) + var(--pinned-tools-h))`, read only inside its own `width >= 1024px` rule; the block grows with a failed refresh's line or a wrapped row, and the height follows.
A field in a toolbar, a select, a text field or a search, takes `.field--compact`, which gives it `--control-height-compact`, so it stands as tall as the `.btn--compact` beside it; its text stays the field's `--text-sm`.
The form tab's two columns of small fields take it too: at `--text-xs`, a question's fields in [`FormFieldEditor.vue`](../front-end/src/components/application/FormFieldEditor.vue), whose captions and remove buttons take the same token to stand on their line, and the organizer's own questions in [`FormPreview.vue`](../front-end/src/components/application/FormPreview.vue), drawn disabled; and over those, at their own text size, the essential questions' typed fields, by the `compact` the preview alone passes to [`EssentialApplicationFields.vue`](../front-end/src/components/application/EssentialApplicationFields.vue), so every typed or select field of the preview but the request's text area is one height (T1028).
A caption in `FormFieldEditor.vue` stands beside its control, not above it, so its own `.field-label` rule gives it the control's height as its least, `--control-height-compact`, centres its words in that height and sets its line height to `normal`, so the caption's words and the control's stand on one line, a `select`'s included (E17/F03/S01).
It sets the margin beneath to 0, since it shares its class name with the primitive `.field-label`, a label above its field, whose `--space-1` beneath would centre the caption 2px above its control.
A caption over a stack, the Options and a kept Key with the line under it, aligns to the stack's first row (`align-items: flex-start`) rather than its middle, and an option's row aligns to its top the same way, since its list of answers opens under its field, so the remove button stays on the field's line.

[`StepHeader.vue`](../front-end/src/components/StepHeader.vue) draws the steps of a piece of work in order, the form builder's: an ordered list of `.step-button`s in a `nav` named by `label`, each a number and its words, the current one marked `aria-current="step"`, so assistive technology hears which step is open as well as where the others are.
It holds no step of its own: the screen gives it `current` and moves that on `select`.
A 1px `--mm-border` rule, `--space-6` long, stands before each step after the first, so the header reads as one sequence and not as separate buttons.
The first step's button has no left padding, so its number starts at the header's edge, in line with the card below, with no negative margin, which once left the list 8px outside its header (T79).

[`SummaryCard.vue`](../front-end/src/components/SummaryCard.vue) is one row in a list of things, a market on Markets and an organization on Organizations: a name with its badge, a column of facts and its actions, on one grid.
The name's column is 28rem wherever the card has the room and never under 200px, and each fact's label takes a fixed 7.5rem, so the labels share one left edge down the list however long the names are; laid after the name, they started wherever each name ended, and at 20rem an ordinary name wrapped while the facts beside it stood in half their room.
Until the card stacks, under 45rem, the facts keep 22rem at least, their label, its gap and room for the longest date a row says ("Dec 30, 2026 - Jan 2, 2027 (4 days)"), so on a narrower card the name's column gives way before a date breaks.
The grid is on a body inside the card, since the card is the container its stacking is measured against ([layout](#layout)) and a container query cannot style the element it measures.
The name is one line, so the cards of a list are one height, cut with an ellipsis where it is longer than its column, and the list gives its heading the whole name as a `title` (bug 14); the badge stands at the column's end and not after the name, so badges share an edge too.
With `selectable` the whole card is a click target for the pointer alone: the keyboard and assistive technology open it by a real button in the name slot, classed `summary-card-open`, whose click bubbles up to the card ([every control is named](implementation/conventions/every-control-is-named.md)), and a press on an action stops there, so it never also opens the row.
That button is drawn as the name, with no border, ground or outline of its own, and is `--target-min` tall at least, 44px on a phone (T142), where a desk's line is taller than its target already, its line centred in that height.
A fact's value takes `tabular-nums` (E15/F01/S03), since Outfit's figures are not all one width and a column of them would read ragged down the list.

A list that can grow with a market is [`ListFrame.vue`](../front-end/src/components/ListFrame.vue) (T200), generic over the row: a find field once the whole list passes `findFrom` rows (12), the screen's own filters beside it, a count line, the first `pageSize` rows (50) and "Show N more".
The screen narrows `items` by its filters and brings `finds`, `itemKey` and the `row` slot; the frame does the finding and the paging on what is already read.
The field also stays while it holds words, which would otherwise narrow the rows with no way to clear them, and once focused it stays until `items` next change while the focus is elsewhere: leaving as the focus left would move what follows it under the press that took the focus, and leaving as it was cleared would drop the caret.
The field shows its text as typed, so a space can be typed on the way to a second word, and the frame finds by that text trimmed; with `findKey`, text that is only spaces drops the key from the query.
The count line is a `role="status"` line, so a reader who stays in the field hears it as the rows change under it.
A screen whose rows are its own gives the `rows` slot instead, its `ul` or `table` over the rows on screen, each row carrying `data-list-row` and `tabindex="-1"`, which is how "Show N more" hands the focus on in either slot.
It hands the focus to the first new row, since the button goes once the last page is drawn.
`aboveRows` stands between the tools and the count line in every state, for what acts on the rows, and `drawn` says the rows on screen at mount and whenever they change, none while `state` draws none, with how many the cap leaves off, for a screen that acts on exactly those.
A screen with filters gives `wholeCount`, so a narrow filter never takes the field away and the count line names the whole, "Showing 50 of 110 (359 in all)" or "110 of 359 applications", and `filterKey`, its filters as one string.
On a page, `findKey` puts the words in the route's query, written with `router.replace`; a dialog gives none, since they would outlive it, and a screen that sets the words itself holds them with `v-model:words`.
In the query the words survive a refresh, a link and coming Back, and since `router.replace` writes them, Back leaves the page rather than stepping through each word.
The shown count goes back to one page only when the words or `filterKey` change, so a read again or a verdict that changes the rows holds the place.
`state` draws loading and failed (`ReadFailed`, unless the `failed` slot replaces it), the `empty` slot says why there are no `items`, and the count line says when the words find nothing.
A screen whose own field stands elsewhere gives no `finds`: the frame draws no field, `items` are final, so `filterKey` must carry the screen's words too, and the count line shows only while the cap leaves rows off, "Showing 50 of 120", since the screen's own line counts the rest.
The screen's own count line takes the frame count line's size, `--text-sm`, since past 50 the two stand one over the other, as Markets' "N markets" stands over the frame's "Showing 50 of N" (T223).
A list read whole by asking gives `showAll`, its `pageSize` the first page: the button reads "Show all N" and draws every row the words find, handing the focus to the first new one, then "Show fewer", which goes back to one page, keeps the focus and brings itself into view, as `useFold` does; the count line shows only with the field or while rows are cut, since a list that short is read at a glance, often under a heading that counts it.
The frame's button is one element through "Show all N" and "Show fewer", or the fold would drop the focus.
Manage market's "Users with access", Manage organization's Admins and Members, Applications All, One by one's reviewed applications and Organizations are its screens, and the Discord role report's dialog, which gives `finds` only past 12 vendors, so a short report draws no count line.
Vendors and Payments, whose searches stay pinned in `MarketFrame`, and [Markets](business/flows/finding-a-market.md#c2-the-markets-list), whose finder stands above its cards and draws its search only past 12 markets or while it holds words, are on it with no `finds`.
The import's four lists of rows and each question's answers on the proposal are on it with `showAll` and a first page of 20.
The library's `list-frame` entry shows it on Applications All, the people with access, the import's refused rows and a search standing elsewhere.
Inside a `scroll="body"` dialog it needs nothing of its own, since the dialog's body scrolls it; the library's `summaries` entry shows it there, with no `findKey`, so the words go with the dialog.
Enter in its field does nothing, so in a dialog's form it never saves what the person was only looking through.
Two opt-in props set its tools on one compact line under a screen's toolbar (T466), as Applications All takes them; with neither, a frame is as above.
`labelAsPlaceholder` keeps the field's label for a screen reader alone (`visually-hidden`) and shows its words as the field's placeholder.
`pinnedTools` draws the field and the filters as a [`ToolRow`](#the-primitive-layer)'s start, the field `.field--compact`, the row bled across the market screen's gutter (`margin-inline: calc(-1 * var(--space-6))`, `--space-4` at 640px and under) so its rule runs edge to edge; from 1024px it is sticky at `calc(var(--banner-h) + var(--market-frame-h) + var(--pinned-tools-h))`, `z-index: 9`, flush under the `PinnedTools` block it stands inside, so neither moves as the rows scroll.
Its count line is then `--text-xs`, the frame's 12px under the row's rule and 4px over the first row (`margin-block-end: calc(-1 * var(--space-2))`), reading as the list's.

**A list is `ListFrame` when its rows are already read whole, and [`PagedList.vue`](../front-end/src/components/PagedList.vue) when the server pages them** (T224), since a list the server pages knows no total and cannot find among rows it has not read.
`PagedList` holds any rows, its default slot, and knows nothing of what they are: the screen gives `hasMore`, `loading` and `error`, and reads the next page on `more`.
`box="own"`, the default, stands them in a [`ScrollBox`](#the-primitive-layer) at most `min(28rem, 45dvh)` tall, with a hairline border, and names it `label` while it scrolls; a scroll past its end carries on to what is around it, where a `ScrollBox` alone would stop it.
The height is a maximum, so a short list is only as tall as it is, and low enough that what stands above the box in a dialog's body stays in sight at a laptop's height; the box's rounded corners clip its shades, as a table's do, and in print it has no maximum, so all that was read prints.
A `ScrollBox` stops a scroll at its end so that a dialog's body never moves the page behind it, but this box stands inside such a body, and a reader on a phone must be able to scroll on past it (`overscroll-behavior-y: auto`).
`box="parent"` has no scroller, for rows in the flow of a dialog's body or the drawer's, so no scroller stands inside another with nothing beside it.
It asks as an `aria-hidden` sentinel over the last 12rem of the rows, about two or three entries of reach, comes into view through every scroller around it, so it asks before the reader reaches the end and a keyboard reaches it too, and it observes the sentinel again whenever the rows change, so a page too short to fill the box leads on to the next.
The sentinel lies over the last rows and never past them, so it adds nothing to what scrolls, and takes no pointer, so the rows under it still answer; and since it lies over them, focusing the last control brings the next page, where a thin line beneath that control would stay just out of view past its `scroll-margin`.
Its observer keeps the default root, which clips by every scroller on the way up, so one observer serves both boxes and a closed `v-show` section asks for nothing.
An observer does not fire while its target stays in view, which is why the sentinel is observed again, and that fires once at once: when the rows change, and when `loading` does, since a page can land with no new row.
Where there is no `IntersectionObserver` it makes none, and only "Try again" asks.
happy-dom, under which the unit tests run, has one that never calls its callback, so a unit test asks for a next page with [`support/intersection.ts`](../front-end/src/__tests__/support/intersection.ts), installed before it mounts the list.
At the end of the rows it says "Loading…" in a `role="status"` line, or `ReadFailed` on `error`, whose "Try again" also emits `more` and moves focus to the first control of what landed; a failed page brings that line into view only for a reader already at the end of the rows.
The `role="status"` line is in the page before it speaks, so a screen reader hears the words arrive.
Whether the reader is at the end is read before the failed line is drawn, since it is where they stood that counts and the line lands below the rows; the line's `scroll-margin-block-end` of `--space-6` brings it past the padding of whichever scroller it stands in, so that end's shade goes and does not lie over it, and may be larger than any scroller's padding, since a scroll stops at the end of what scrolls.
"Try again" takes its own button away, so the focus waits on the rows' box, which is `tabindex="-1"`, no Tab stop, and inside the scroller so the keys still scroll it; from there it goes to the first control that was not there at the press, or back to "Try again" should the page fail again, and a reader who moved the focus meanwhile keeps it where they put it.
Manage market's History, the organization's History, the vendor drawer's History tab and the Assignment history dialog are its screens, read through [`useHistoryPages`](../front-end/src/utils/useHistoryPages.ts).
[`pagedList.test.ts`](../front-end/src/__tests__/pagedList.test.ts) holds when `PagedList` asks for a page; its height and its shades exist only in a real browser, so [`the-markets-history.spec.ts`](../front-end/e2e/the-markets-history.spec.ts) proves those.
The permission changes stand in it too, showing rows their screen read whole 25 at a time, since the box is what keeps a long record from pushing the rest of the dialog away.
The library's `list-frame` entry shows it in each box mode, with a page that fails.

People named above the work rather than listed are [`NameList.vue`](../front-end/src/components/NameList.vue) (T200): one paragraph, so it reads as a sentence, "12 reviewers: Ana, Ben, Cai and 9 more", naming `named` (3), and its text button, "and 9 more", which a `.visually-hidden` noun names on its own, emits `more` for the screen to open the whole list.
With `named` or fewer names it says them all and draws no button, so a screen keeps its own way to that list.
Its `name` slot draws a name the screen's way and its `end` slot ends the sentence after the button.
The button never wraps, so it stays whole on the sentence's last line, and is `--target-min` tall, a target of its own on a phone.
The Reviewers panel on the Applications tab is its screen ([`ReviewersPanel.vue`](../front-end/src/components/market/ReviewersPanel.vue)), which the library's `summaries` entry also draws.

A long list a screen keeps grouped folds by group, in [`RowGroup.vue`](../front-end/src/components/RowGroup.vue) (T200): a heading, the first `fold` (20) rows of `items`, and "Show all 31 in North Wing", which unfolds the rest in place and becomes "Show fewer"; at `fold` rows or fewer it draws no button.
Its `heading` slot draws more beside the name, as a section's location and tier, and the `heading` prop still names the group on the button.
What a row is belongs to the screen, in the `row` slot, and `level` (3) sets the heading at the level the page's outline needs.
It is generic over the row, which `rowGroup.test.ts` names by mounting `RowGroup<Seat>`, since a mount has no template to name it in.
It is a plain block and no named region: a page repeats the same groups date after date, and a landmark's name must be its own.
"Show fewer" ends in `.visually-hidden` words, " in North Wing", since a page has one such button a group and a reader must hear which.
The button names the heading however long that is, so it wraps inside itself, never off the page.
A page that must keep a group's fold while the group is off the page, as when a filter takes it away and brings it back, or unfold its groups together, holds the folds with [`useGroupFolds`](../front-end/src/utils/useGroupFolds.ts) and each group's `v-model:unfolded` (T223): one "Show all 59 tables" above the groups, drawn only while one on the page passes the fold, which keeps the focus and stays where it stood, says "Show fewer" once all of them are unfolded however they came to be, and leaves a group a filter has hidden as it was.
It keeps each fold by the group's key, on the Assignments page `date|section`, until a press changes it or the page calls `reset`, as that page does on a move to another market.
[`BarLedger.vue`](../front-end/src/components/BarLedger.vue) folds the same way with `fold`: the rows by count, largest first and rows of one count in the order they came, the first `fold`, then "N more answers"; without it the rows are drawn in the order they came, all of them.
In a card wider than 32rem, a container query on the card, each `BarLedger` row is one line (T201), so a label is not a card's width from its count: the label, the bar, then the count and its share, every row on the list's one grid (a subgrid each), so the label's column is at most 40% of the card, the bars start and end together, and the figures stand as wide as the widest; in a narrower card the count sits beside the label and the bar under both.
In either card the markup keeps one order, the label, the count, the share, then the bar, which is `aria-hidden`: only the grid moves the bar and the figures.
A `BarLedger` row is named by the words it shows, with `.visually-hidden` words between and after them: what its share is of (`whole`) and, on a row that leads somewhere, what choosing it does (`action`).
A row given `to` is a link, as each row of the Assignments page's statistics leads to the grid filtered to its answer, and a row without one is a `div` that is only read, as the Stats tab's answers are.
A linked row's hover is `--mm-beige` inside a `--mm-border` line, where its share takes `--mm-text-muted-on-beige`, since `--mm-text-muted` reads 4.23 there.
A `BarLedger`'s fold button ends in hidden words that name the card, "N more answers to" and "Show fewer answers to" the card's title, since a tab of questions has one such button a card.
Both take the fold from [`useFold`](../front-end/src/utils/useFold.ts): unfolding by a group's own button hands the focus to the first new row, and folding keeps it on the button and brings the button back into view.
The button is one element at the list's foot through both states, so the fold settles where the focus and the eye go: without the move to the first new row, Tab would go on past every row just shown, and the button is brought back to the middle of the window because a phone's sticky header would cover it at the top edge.
The focus moves only on a press of the list's own button, and a fold stays as it was when the rows change, where a list frame goes back to one page on new words or filters.
A component puts the returned `list` ref on the rows' parent, whose first children are the rows, `button` on the button, and `rowTabindex(index)` on each row, which gives `tabindex="-1"` to the one row the fold hands the focus to, so it can take the focus and Tab still passes it by.
`toggle` reads which way it goes before it writes, since a fold the page holds through `v-model:unfolded` reads as written only once the page has drawn it.
The Assignments page's sections are `RowGroup`s; the Stats tab folds each question's answers past 8 with `BarLedger` ([the market's statistics](business/flows/stats.md#n7-see-what-they-answered)); the library's `folds` entry shows both, and its `charts` entry the Stats tab's one-line rows.
A question's options on the form builder take the same fold in [`FormFieldEditor.vue`](../front-end/src/components/application/FormFieldEditor.vue), past 20, and "Add option" unfolds them, so a new row is never behind it.
On a question that has a label, its fold button ends in a hidden "for <label>", since a form can hold several such questions and a screen reader must hear which question's options it folds.
Its option rows stand first in their list, before the fold's button and "Add option", since `useFold` finds the row to focus by its place among the list's children.

A list someone puts in order is [`OrderedList.vue`](../front-end/src/components/OrderedList.vue) (T200), generic over the item: each row has the `.drag-handle` and its own move up and move down buttons, named by `itemLabel`, so the keyboard can do what the mouse can, the first's up and the last's down disabled.
The two buttons are [`MoveButtons.vue`](../front-end/src/components/MoveButtons.vue), which emits the step and keeps the focus on the moved row's button, or on its other button once that one is disabled, so whoever mounts it keys its rows by the item and only moves the item.
A row takes its container's width, its words wrapping and its buttons never shrinking, so nothing is clipped on the right inside a dialog's scrolling body or tray; its words are the `row` slot's when given.
It holds nothing itself: `modelValue` is the order, and each change emits a new array.
A move button is drawn as the application form's order arrows are ([`RankedChoiceInput.vue`](../front-end/src/components/application/RankedChoiceInput.vue)), and disabled it is the one disabled state, `--mm-beige`.
The first and last rows take the list's corners, since a row is filled white and would square them, and an empty list draws nothing, its box being a border around no row.
The form builder's question cards take its buttons without the list: a list row is one line of words beside its buttons, and a card holds a question's whole editor.
The assignment priority and the tier setup mount neither: their rows are ordered by drag alone.
Export vendors' cart mounts it, and the library's `export-vendors` entry shows it alone.

A row's few actions stand behind one button in [`RowMenu.vue`](../front-end/src/components/RowMenu.vue), so a list of lines does not repeat a row of buttons on each: three dots named by `label`, which open a `role="menu"` list of the same name.
It is a menu button as the phase rail's "More…" is: opening it focuses the first item, the arrow keys, Home and End walk the items, which are no Tab stops, Tab closes it, and Escape closes it and gives the focus back to the button.
It takes Escape for itself (`preventDefault`), so a handler under it that reads `defaultPrevented`, as the layout editor's keys do, does nothing with the same press.
A press anywhere else closes it; that press then moves the focus to what it landed on, and where that takes no focus the button takes it back as the press ends, so the keys carry on from the row and a mouse's press draws no halo there (T209), while a thumb's drag, which ends in `pointercancel`, moves no focus, so nothing waits on after it.
[`the-component-library-components.spec.ts`](../front-end/e2e/the-component-library-components.spec.ts) presses away from an open menu to hold that.
A choice gives the focus back to the button before the menu closes and `select` is emitted, so a dialog the choice opens returns the focus to the button when it closes.
The `trigger` slot puts words on the button in place of the dots, with the same keys, presses and focus, as [the app bar](implementation/modules/app-bar.md)'s account menu does: the words then name the button and `label` names the open menu alone.
`disabled` draws the dots as the one disabled state, `--mm-beige` inside a `--mm-border` line, for a row whose actions may not be taken now; the dots carry that line at rest, transparent, so nothing moves when it shows.
`held` draws them the same while a write is out, but the button is `aria-disabled` rather than `disabled`: it keeps the focus it has, a press opens nothing, and a menu open as the hold begins shuts and gives its button the focus.
A button with words and no `buttonClass` draws no line, so its box is its words' own size: no screen disables one, and the contrast sweep fails a disabled box that draws no line.
An item with `checked` is a choice that stays chosen, a `menuitemcheckbox` with its tick before its label: choosing it keeps the menu open with the focus on it, so the next choice is a key away, and a menu of them is a small card of ticks, as wide as its words.
An item `disabled` is walked by the arrows, as a menu's disabled items are, and does nothing.
`opens="above"` hangs the list above the button, for a menu at the foot of what it stands on, and `buttonClass` gives the button another look in place of the row's, as a toolbar's button.
The Payment tab's lines and entries, the app bar's account menu, the layout panel's sections, table types and selection, and the layout map's Floorplan menu are its screens, and [the component library](implementation/modules/component-library.md) draws it.

**No in-app scroller draws a bar, on any browser** (T217): one rule in `base.css` hides it on everything under `body`, and a box that scrolls is a [`ScrollBox`](../front-end/src/components/ScrollBox.vue), whose shades say there is more.
Two things keep their bars: the page, since `html` is outside the rule and its bar says how long the page is, along with its `scrollbar-gutter` (while a modal holds the page still, its bar is gone and its gutter kept); and a `textarea`, a field with no room for a shade.
A component writes no `scrollbar-width` or `::-webkit-scrollbar` of its own.
`base.css` hides the bar by `scrollbar-width`, and by `::-webkit-scrollbar` too for Safari before 18.2, which has no `scrollbar-width`.
A rule with `overflow: auto` or `scroll` that never scrolls is deleted rather than wrapped, since it only makes a scroll container that stops a sticky child sticking.
[`everyScrollerIsAScrollBox.test.ts`](../front-end/src/__tests__/everyScrollerIsAScrollBox.test.ts) fails on `overflow: auto` or `scroll`, or any rule on a bar, in a `.vue` or `.css` file outside `ScrollBox` and `base.css`; the layout sweep's gating [`scroller-without-a-shade`](#what-keeps-this-true) fails on what really scrolls in a browser and is not a `ScrollBox`, which sees what that test cannot, a scroller made by a binding or a script; [`no-in-app-scroll-bar.spec.ts`](../front-end/e2e/no-in-app-scroll-bar.spec.ts) launches a browser that draws classic bars, which headless Chromium otherwise hides, opens two dialogs, the vendor drawer and a picker's list, and finds no room given to a bar under `body`: behind the picker's list the page's own bar is still drawn, and behind the dialogs and the drawer the page is held, its bar gone and its width kept. [`helpers/classicBars.ts`](../front-end/e2e/helpers/classicBars.ts) launches that browser itself, since a `describe` cannot change `launchOptions` without forcing a new worker, and first proves it draws bars on a box outside `body`, where the app's rule does not reach, so that finding none later means the app hid it.

A box that scrolls is [`ScrollBox.vue`](../front-end/src/components/ScrollBox.vue) (T217): `axis` (`y`, `x` or `both`), `tone` (`light`, or `bar` on the market bar), `testid` (`shadeTestid` for the shades' prefix of its own, as a dialog keeps), and `label`, which names the scroller as a region while it scrolls or is a stop, for a table a keyboard scrolls sideways.
It is a region only then, so a strip that fits at a desk adds no landmark there.
While it overflows with nothing inside it to take focus it carries `tabindex="0"`, since Safari gives a scroller no Tab stop of its own and the bar is gone; otherwise it carries none, since a focusable child already takes the keys.
A text entry (a field, a select, a text area) keeps the arrows, Page Down and Space for itself, which a strip of fields can, as Tab brings each field's column into view, but a find field over rows nothing else focuses cannot: so a box that may hold one says `fieldsLeaveTheStop`, and keeps its stop beside a text entry, one Shift+Tab before the field; a dialog's scrollers say it (T223).
A radio is read as a text entry there (`TEXT_ENTRY`), since its arrows move the choice.
A stop holding focus stays one until focus leaves it, so a control arriving inside it cannot drop that focus to `<body>`, as a browser that gives a scroller no stop of its own may.
A stop carries `data-scroll-stop`, which is how a dialog tells it from a control.
It measures as it scrolls, as it or its content is resized, since content growing inside a box already at its cap resizes the content alone, and as a control comes or goes inside it, since a row's words swapped for a button change no size and move the Tab stop alone.
An edge has more beyond it only past a pixel of slack at the far edges, since a zoomed browser stops a scroll a fraction short.
`focusable` keeps that stop whatever it holds, for a panel that puts focus on its body as it opens.
`listbox` makes the scroller a combobox's listbox, named by its field and never a Tab stop: the field keeps the focus and keys it by `aria-activedescendant`, and its `tabindex="-1"` stops Chromium making a stop of the scroller by itself, which took a Tab press into a list that closes as its field is left and dropped focus to `<body>`.
It draws a shade at each edge that has more beyond it, only then, and none in print, where nothing clips, not even a screen's class on the root, which may clip its border's corners and which the print rule outranks with `!important`, and a sideways table takes the page's width; a class passed to it lands on its root, which is what a screen sizes and borders, and padding goes in the slot's content, so a shade lies at the box's edge and a control's focus halo has room inside.
A shade lies above whatever scrolls beneath it and takes no pointer, so what it lies over still answers.
The scroller is `position: relative`, or something absolute inside it, a chip's `.visually-hidden` words, would answer to a box around it, neither scrolling nor clipped with the scroller, and could run past a window's foot.
It exposes its `scroller` element for the few screens that move it themselves.
A sideways box brings the item that carries `data-keep-in-sight` to its middle, as far as its ends allow, when the box is first drawn, when another item takes the mark and when the box or its content is resized; it moves the scroller alone and at once, never the page.
Once a person has taken hold of the box, by a press, a wheel, a key or focus inside it, a resize leaves it where it is, until another item takes the mark.
The market bar's tabs mark the tab being looked at, the phase spine the current phase and the page row the page being looked at, so a phone never opens on a strip with the person's place out of sight.
Its content is a formatting context of its own (`display: flow-root`), so its height holds its children's margins and the observer sees them.
Sideways, its content is as wide as the box or as what cannot give way, so a table whose cells can wrap fits before it scrolls, and a table that outgrows the box resizes the content, which the observer sees; `max-content` would run such a table one line wide.
A strip that scrolls only under its own media or container rule sets `--scroll-box-overflow: visible` on the root where it does not scroll, since there a scroller only clips a child's outer halo, and `inherit` under the rule that lets it, to take the value in `base.css` back.
Only `axis="x"` reads that property, and it inherits, so a sideways `ScrollBox` nested in such a root takes it too.
Every dialog scrolls in one ([dialogs](implementation/conventions/dialogs.md)), a long dialog only its body at most 80% of the window's height at a desk, and a short one whole; the library's `components` entry shows each axis and tone.
A panel that slides in from a side is [`SidePanel.vue`](../front-end/src/components/SidePanel.vue) (T200), a proposal for the vendor drawer: `side` (right or left), `width` (narrow, 20rem, or wide, 30rem, each leaving a gutter of scrim), its title and close pinned and only its body scrolling, a `focusable` `ScrollBox` that takes focus as the panel opens.
Its width is a step and never a free width, as a dialog's size is, and the gutter is `--space-8` at least however narrow the window, so the scrim can always be pressed beside the panel.
Its window is a `div` with `role="dialog"`, named by its title ([dialogs](implementation/conventions/dialogs.md)).
It is modal as a dialog is, through the same composables: Escape and the scrim emit `close`, focus moves in to its body, so the keys scroll the panel and never the page behind, and goes back, and the page is inert.
Focus goes to the body and not to the panel's first control, so a stray Enter presses nothing and the panel does not open scrolled down to that control; its close is one Shift+Tab behind.
Its title, close and body are in the page only while it is open: taking them out as it closes drops focus to `<body>`, from where `useFocusGoesBack` gives it back to what opened the panel, so the panel slides out empty.
A dialog opened from it is mounted beside it, lies over it and takes Escape first.
No screen mounts it yet: the library's `proposals` entry shows it on a fixture application, with `.chip--small` and `.data-table`.
**A panel that slides out is hidden once it is closed, never only moved past the window's edge.**
Moved one width past the edge, its box is out of the window and its `--shadow-card` is not: about 12px of it reaches back in down the edge, on a phone as at a desk, and beside the room the root keeps for a scroll bar that reads as a 15px strip of the panel.
So a closed panel is `visibility: hidden`, taken after the 0.25s of its slide so the slide out is still seen, and given back at once as it opens, with no transition to wait out, since an element still hidden takes no focus.
Hidden, it also takes no focus and no pointer, and a screen reader does not meet it.
`SidePanel`'s root takes no pointer from the moment it closes (`pointer-events: none`), while its slide out is still in sight.
`SidePanel` hides its root, the scrim with the window, and the vendor drawer, which draws its own panel, keeps the same rule in [`VendorDrawer.vue`](../front-end/src/components/VendorDrawer.vue).
**Under `prefers-reduced-motion: reduce` neither slides.**
Each ends its sliding rules with a block for that preference that takes the transition off the panel, its scrim and `SidePanel`'s root, so a panel opens in place, its scrim does not fade, and a closed one is hidden at once.
It is a block in the component's own styles, as the public map's bubble has one for its animation.
[`a-closed-side-panel-draws-nothing.spec.ts`](../front-end/e2e/a-closed-side-panel-draws-nothing.spec.ts) holds both on a browser that draws classic bars: the 64px at the window's right edge are drawn the same with the closed panel as with it taken out of the page, on the review's All view in a window taller than the page and in one shorter, and on the library's `proposals` entry; and the drawer still opens flush with the page's right edge with focus on its close, and is hidden again once closed.
Its reduced-motion test opens and closes both with reduced motion on and then off, recording each transition of `transform`, `opacity` or `visibility` the browser starts on a panel, its scrim or an element that holds them: none with it on, and the slide of each with it off.

A screen takes a file on [`FileDropZone.vue`](../front-end/src/components/FileDropZone.vue), its one way to (T205): a dashed zone on the beige ground that a click anywhere opens the file chooser from, its main line naming the hidden input and a hint under it saying what files it takes.
It turns beige inside a grey edge under the pointer and while a file is over it, and its words take no pointer events, so crossing them does not fire `dragleave` and flicker the beige off.
Busy, while its caller reads or uploads a file, it takes no file and mutes its main line, never dimming it with opacity; a chosen file clears the input, so the same file chosen again is read again.
`FileDropZone.test.ts` gives the input a `value` of its own, as a real input holds the chosen file's name until it is cleared, so the test can see the zone clear it.
It judges no file: it hands the one chosen or dropped to its caller, which checks it and says any error.
The import and the start from a Google Form take their CSV on it, and a location's layout its floorplan image or PDF.

|               | Variants                                                                                | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.btn`        | `--primary`, `--secondary`, `--destructive`, `--compact`                                | One standard height (36px) and one compact (28px), and no third, both 44px on a phone. 36px was already the most-used height in the product; 34, 38 and 40 were the same button drawn by four people. `--secondary` with `--destructive` is a row's destructive action, below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `.field`      | `--select`, `--textarea`, `--compact`                                                   | Left-aligned always - 18 of 27 controls on Market Setup were centred - but for the sign-in code's field above. `--select` carries `min-width: 0`: a select fills its column and never pushes past it, in Firefox as in Chromium. A column that must fit a select's options sizes its own track. `--select` also draws the one chevron, 13px from the right edge as its text is from the left, with room so a long option ends in an ellipsis before it, muted when disabled: two files, `public/icons/select-chevron.svg` and `select-chevron-disabled.svg`, never a `data:` URI, which the Content-Security-Policy's `img-src 'self' blob:` would refuse. Under forced colours it keeps the browser's own arrow. A select's own class may size or place it and never sets `padding`, `background` or `appearance`. `every-select-draws-one-chevron.spec.ts` holds the look on the library's primitives entry and on the screens whose selects once drew their own, and `everySelectWearsThePrimitive.test.ts` holds, from the source, that every `<select>` wears it and that no class of its own draws it, nor any rule of its file that reaches it by `select` or `.field--select`. |
| `.chip`       | `--neutral`, `--positive`, `--attention`, `--informational`, `--destructive`; `--small` | One shape, one size, sentence case. Tint with coloured ink rather than a solid fill: a list of six solid pills competes with the content it labels. The tint is an opaque `--mm-chip-*` ground, so a chip reads the same on beige as on white. A status is a chip; the action beside it is a button. `--small` is a proposal (T200), a size step rather than a tone: the type is already the scale's floor, so it takes the padding in and takes `--radius-control`, and no screen wears it yet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `.data-table` | `--one-line`                                                                            | A proposal (T200) for the six tables that each draw their own, and only Export vendors' preview wears it yet: a muted header, a rule between rows and the cells' padding, in a `<table>` whose columns are the screen's own. In a `ScrollBox` with `axis="x"`, a `label` naming the region and `.data-table-scroll` on its root, it scrolls sideways alone and never moves the page: the root keeps the border, the radius and the corners, and the box is a Tab stop while the table scrolls. A cell wraps; `--one-line` keeps each on one line, for a table read across, and on paper lets them wrap to the page, with each word whole and sizing its column, so a table whose longest words outgrow the paper runs off it. An address drawn by `EmailAddress` stays in its pieces there too.                                                                                                                                                                                                                                                                                                                                                                                        |
| `.link-alone` | none                                                                                    | A link on a line of its own is a target: a line box `--target-min` tall, 44px on a phone, with no padding, so it still sits on its text.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

[`everySelectWearsThePrimitive.test.ts`](../front-end/src/__tests__/everySelectWearsThePrimitive.test.ts) reads the source since no E2E spec reaches every select cheaply.
It reads only `.vue` files, and only the rules of the select's own file, so a select drawn from a shared stylesheet or a parent's `:deep()` passes it.
Nor does it see one drawn by a `style` attribute, by a class that `:class` names only through a variable, or by a rule that reaches it only by an id, an attribute or a plain `.field`, which it leaves unread because such a rule reaches the file's inputs too and may well set their padding.

**A chip holds one line, its status and no more**: who made the status is not in it, but on a plain line after it at `--text-xs` in `--mm-text-muted`, beside the chip at a desk and under it, ending where it ends, on a phone, as Attendance's "Checked in 9:41 AM" and "by" an organizer's address (T501).
A pill made for one line ran its words into its rounded ends when an address wrapped it to two, and stretched across the row though its first line was short.
An application's status takes its chip and tone from `statusChip` in [`verdicts.ts`](../front-end/src/utils/verdicts.ts), never a solid fill, which once made a "Rejected" status and the "Approve instead" button beside it read as two pills of one kind, with nothing to say which was the verdict and which the action.
A market's phase on the Markets list takes its chip from [`PhaseBadge.vue`](../front-end/src/components/PhaseBadge.vue), in one of three tones for the state's character, its label saying which phase it is: neutral where the market is not running and nothing is asked of the organizer (draft, archived), attention where work waits on them (the applications stage, assignment, offers), and positive in its market days; a phase the build does not know is neutral.
Three tones, and no colour per phase, is a trade taken knowingly: on the Markets list, where the phase tells rows apart, the label does that alone, and the phase rail still shows the whole lifecycle; the tones stand in for eight solid fills, none of them a token, and a need for a colour per phase would be a follow-up, never a reason to bring those back.
The chip's words are semibold, the one thing a phase chip adds to `.chip`.
The [Vendors page](business/flows/vendors.md)'s "Assigned" and "Unassigned" badge is a chip's ground and ink in its own type (`.vendor-badge` in [`VendorsView.vue`](../front-end/src/views/VendorsView.vue), `--font-display` in a pill): the opaque `--mm-chip-positive` under `--mm-text-green`, 5.34:1, and `--mm-chip-attention` under `--mm-text-yellow-on-tint`, 5.20:1, the two pairs `contrast.test.ts` holds for a chip.
"Unassigned" once took `--mm-text-yellow`, which is 3.62:1 on that ground and was 3.96:1 on the paler one the badge had; the Vendors page's sweep had no unassigned vendor on screen to measure until one added by hand counted as one.

**A button or a menu item names its action in sentence case**, as a chip names its status (T181): the phase rail's moves ("Open applications", "Begin assignment", "Publish market"), its More… menu ("Reopen for editing", "Archive market"), "Publish results", and the titles and buttons of the confirmations they open.
A proper name keeps its capitals: "Connect Discord", "Back to Market Setup", where Market Setup is the tab's name.
ESLint's `smells/sentence-case` holds it: it refuses a Title Case run in the copy under `src/`, `src/__tests__/` and `src/dev/` aside, unless [`properNames.ts`](../front-end/eslint/properNames.ts) lists that exact run ([sentence case](implementation/conventions/copy-carries-no-ai-tells.md#sentence-case)).

**A row's destructive action is plain; the confirmation's is filled** (E38/F15/S01).
`.btn--secondary.btn--destructive` draws exactly as the secondary button in every state, black words on white at 400, not a fourth intent.
A list of people with a filled Remove on every row shouted the one action nobody came for; each such Remove now asks first, and the confirmation's own button is the filled `--destructive` one: Manage organization's and Manage market's people ([removing a person](business/flows/organizations.md#b3-remove-a-person), [managing who has access](business/flows/ending-and-managing-a-market.md#l3-manage-who-has-access)).
It keeps the `btn--destructive` class, so [a dialog](implementation/conventions/dialogs.md) still never opens on it.

**`.btn` has three intents and no more**, and weight reinforces the hierarchy the fill sets: `--primary` and `--destructive`, which ask for a decision, are 600, and `--secondary`, which steps out of the way, is 400.
`--destructive` is filled, in grey with white words, because a destructive action is no peer of an additive one: "Delete market" once had the exact visual weight of the invite button beside it, on a dialog where one of the two is irreversible.

**On a phone every target is 44px**, the size a thumb wants by Apple's and Material's guidance and by WCAG 2.5.5's AAA target (T82).
The heights are tokens in `base.css`: `--control-height` (36px) for `.btn`, `.field` and `.add-row`, `--control-height-compact` (28px) for `.btn--compact` and `.field--compact`, and `--target-min` (24px, WCAG 2.5.8's floor), the least any other target may be: a tab, a link on its own line, a Show toggle, a Copy button, a choice's label, a disclosure's `summary` (the Notes toggle, "N more answers").
At `width <= 640px`, the app's phone break, all three are 44px, the app bar's own height, so a control that takes its height from a token is a thumb's size there with nothing of its own; a bespoke control takes `min-height: var(--target-min)` (and `min-width` where it is narrow) rather than a phone rule of its own.
Three exceptions take their minimum in a phone rule, since on a desk a 24px box would move the rows: `.answer-link--alone`, an answer that is only a link, its height, since on a desk the same link sits in a review card's line; the All view's row tick (`.all-tick`), its width, since on a desk a 24px square would push every row 11px right; and One by one's "Choose what leads the card" (`.choose-highlights-open`), its height, since on a desk it would push the card's verdicts 9px down.
A desk keeps its denser 36px and 28px.
The one height `primitives.css` types in pixels is `.field--textarea`'s 72px, a minimum rather than a control height.

**One disabled state**, and it does not rely on text contrast: the control keeps a readable foreground and loses its affordance, so it reads as unavailable rather than as unreadable. The product had four, one of which put white on `--mm-border` at 1.74:1.
A `.btn` that must keep the keyboard's focus while its own write is out, as "Save form" on the application form tab does, takes `aria-disabled="true"` rather than `disabled`: it reads as the same disabled state, with no hover or pressed look, and its handler takes no press meanwhile.
A control drawn by a component of its own rather than a `.btn` takes the same values, `--mm-text-muted-on-beige` on `--mm-beige` inside a `--mm-border` line, and never opacity, which dims the words with the affordance: the floorplan wizard's Next, Save and Auto-Place and the application form's order arrows sat at 1.87 to 2.72:1 (T162).
A locked answer in Update info is drawn in the same state, whatever its control: a field, a tick list, the essential questions' choice rows and their ranking, each beige with muted ink, its chosen row marked by a `--mm-border` line rather than the applicant's grey one (`--mark`); the Form preview, which shows what a vendor sees, keeps the applicant's look ([essential fields](implementation/modules/essential-fields.md)).
Such a control drawn with no line of its own carries a transparent 1px one at rest, as `.btn` does, so the line appears when it is disabled and nothing moves: Publish results drawn with `border: none` was a beige patch beside the bar's Publish market, which had a line.
Its vertical padding is `--space-2` less that line's 1px (`.publish-button`), so the button stands as tall as it did with no line.
The contrast sweep fails a shown disabled control drawn as a box, with a fill, that draws no line; a control drawn as words with no fill ("Resend code in 30s" on the vendor's sign-in) has no box to line, and a control in a disabled `<fieldset>` is out of it, since a settled plan is read as it stands, its calendar and fields as written.
A disabled field sets `background-color`, never the `background` shorthand, which would out-rank `.field--select` and reset its chevron, and a disabled select sets `opacity: 1`, since Chromium's own sheet fades a disabled `appearance: none` select to 0.7.
The chevron's two files hold the tokens' colours as literal values, since a file cannot read a `var()`, and `primitives.test.ts` holds them to the tokens.
The files are in `public/`, whose absolute URL Vite leaves alone, so neither is inlined as a `data:` URI.
Under forced colours the select keeps the browser's arrow because the file's dark stroke would vanish on a dark canvas, and that rule names `.field--select:disabled` too, whose own image out-ranks a rule on `.field--select` alone.
Its `min-width: 0` is for Firefox, which alone takes a select's `min-content` from its widest option, and the suite runs no Firefox, so no spec would see a select run out of its column there.

**A field shows no focus at all**, by Daniel's decision on the 2026-10-29 walk (E38/F01/S01): no outline, ring, glow, or border or fill change on any `input`, `textarea` or `select`, by click or by Tab, and a text field shows its caret.
A browser treats a focused text field as `:focus-visible` whether it was clicked or tabbed into, so no rule could keep a ring for the keyboard alone, and Daniel chose this knowing a keyboard user loses it too; an accessibility pass does not put it back.
`primitives.css` sets `outline: none` on every focused field, so the browser's own outline does not appear either, and no component draws a ring around a field's box (`:focus-within`).

**A grey border on every button**, a border by Daniel's word on 2026-11-04 ("for focus for the buttons green border instead of the thick green ring"), over the soft halo the 2026-10-29 walk gave them, and grey since every mark is: `--focus-border`, `--mark`, `--focus-border-width` (2px) wide, in `base.css`.
`primitives.css` draws it on `:focus-visible` on every `button`, `.btn`, `[role='button']`, `.add-row`, `.drag-handle` and `.step-button`, so a menu's item, a button drawn as a tab and a link drawn as a `.btn` draw it too.
It is an outline on the inside of the edge rather than a `border`, so it takes no room whatever the button's own border is, a text button's none included: focus moves nothing, it lies over the button's own border and leaves a resting shadow alone, no box that clips can cut it off, and it stays in forced colours, which drop a shadow.
A button the grey would not show on sets `--focus-border` to `--focus-border-on-fill` in the rule that draws it, a deep green, 3.62:1 on `--mm-green`, 3.58 on `--mm-grey` and 13.32 on the on toggle's beige:

- the Assignments page's assigned and partial counts, which stand on `--mm-green` and `--mm-yellow`;
- the primary button, through `--brand-focus`, and each button a component draws on the brand's fill, on which the grey is under 3:1;
- the destructive button, whose fill is the grey itself;
- a toggle that is on, whose own edge is the grey, so that focus is told from on;
- the Vendors page's open row, whose own edge is the grey, so that focus is told from open.

On a dark ground, the vendor drawer's and the save dialog's close, it is the plain grey, 3.36:1 on `--mm-black`.
A text button, with no fill, no border and no padding, would have it lie over its words, so it sets `--focus-border-offset` to the border's width in its own rule, and the border runs 2px clear around its words: a vendor's name, a seat's Change, a history entry's toggle, Payments' sorts, the first of a form's steps, which starts at its header's edge.
A text button whose border would cross what lies around it takes room inside its edge instead, given back so the words stay put: Show on sign-in and the password reset, inside its field, by that much of the field's own padding, so its box stays inside the field's padding and the input keeps its width.
A market card draws it for its name, whose own box is only the name.
A button that is a shape of an SVG drawing, as a table of [a layout's map](#the-section-palette) is, draws the border itself (T257): a browser reads an outline's width there in the drawing's own units, a fraction of a pixel on a map in millimetres, so the table draws a shape over its own edge, turned with it, 2px on the screen at any zoom and never past the edge, in the deep green, since the edge it lies over is a section's colour, which the plain grey shows on only by chance.

**A soft halo on every other control**, Daniel's choice on the same walk (E38/F01/S01): `--focus-halo`, a white 2px gap then a translucent grey glow, in `base.css`.
`primitives.css` gives it to every link, `summary` and `[tabindex='0']` on `:focus-visible`, with no outline, so the browser's own ring is drawn nowhere.
Any other keyboard stop takes it from a zero-specificity rule beneath those.
A file input is drawn invisible inside the drop zone that stands for it, so the zone wears the halo while its input has keyboard focus (`:has(input:focus-visible)`): the zone marking its one control, not a ring around a field's box, and the focus sweep reads a file input as such a control.
A link's halo appears at once, corners and all: the global `a` rule in `main.css` eases `color` alone, where easing every property drew the halo square and rounded it over 0.4s (T181).
[`a-links-halo-appears-at-once.spec.ts`](../front-end/e2e/a-links-halo-appears-at-once.spec.ts) reaches each sign-in page's `.link-alone` by Tab at 390px and 1440px and reads its halo whole in the frame after focus.
The border and the halo hug what they mark: each takes `--radius-control` on any control that sets no radius of its own, through a `:where` rule that a control's own radius outranks, so a text link, a text button and a disclosure's `summary` wear it rounded rather than as a hard rectangle (T140); and a text control is as wide as its words, so what it wears is not the width of the row it sits in ("N more answers", a month's name in the dates card).
A tab whose underline is a bottom border curls that underline only while it is focused, as the vendor drawer's tabs do.
What a script focuses and Tab never reaches (`tabindex="-1"`), such as AppDialog's window when no control in it is ready, is not a control and draws nothing, the browser's ring included; a control among them, such as a menu's items, still shows its focus.
A box that clips what lies past its edge cuts a halo off, so a control that fills such a box wears `--focus-halo-inset`, the same halo drawn inside its edge: a [`ScrollBox`](#the-primitive-layer) when it is a stop, with `--radius-control`, since it clips what lies past its own edge and a dialog's window what lies past that.
Every control carries a `scroll-margin` of `--space-2`, so focus that scrolls it into view leaves its halo room inside the scroller, as a `ScrollBox` would otherwise cut off its last control's.
A tab of the market bar takes `--bar-halo-inset`, which is `--focus-halo-on-dark-inset`, white at 35%, and draws it inside its edge at every width, since the bar is as tall as the tab: outside it the white bar above and the card below would hide the ring's top and bottom.
A component rule that gives a control a resting `box-shadow` outranks the shared rule, so it says `var(--focus-halo), <its shadow>` itself.
Measured, the grey glow is 1.57:1 against white and 1.49:1 against beige, below the 3:1 WCAG asks of a focus indicator by Daniel's choice of look, since 3:1 takes a glow far too solid to be a soft halo; and the dark halo is 3.17:1 on `--mm-black`, raised from the prototype's 28% (2.53:1), which looked the same.
`contrast.test.ts` holds the 1.57, 1.49 and 3.17, reading each halo's colour out of its `box-shadow`, which is no colour token and so is read by none of the palette's checks, so a changed alpha fails there.

**A folded part shows that it opens** by a chevron before its `summary`'s words, `IconExpandDown` with the class `disclosure-caret`, which points right while the part is shut and down once it is open; `primitives.css` sizes and turns it, and takes the browser's own marker off a `summary` that has one, since a `summary` laid out as a flex box draws none and the review card's "Notes" then read as an empty heading.
The chevron turns over 0.12s, and at once under `prefers-reduced-motion: reduce`.

**A selected row is the on toggle's look**, so selection and focus never read alike (T123).
A toggle that is on (`.btn[aria-pressed='true']` in `primitives.css`) is beige inside a grey border, with black bold words: `--on-fill` inside `--mark`.
It is a state and not a fourth intent: the phase filter's toggles stay `.btn--secondary` when pressed.
A toggle carries its own words again in `data-words`, which `.btn` holds open unseen at both weights, so switching it never changes its width: most words are wider bold, some are wider plain.
A cross after the words of a filter that is on stands in the room held for it, so `data-words` ends in `×` there.
`primitives.test.ts` fails a `.btn` with `aria-pressed` and words of its own that lacks the attribute.
A disabled toggle that is on keeps its grey edge and bold words, in the disabled ink, so it is told from a disabled one that is off.
**A tool that is on is the on toggle too**: the layout editor's toolbar draws it by the same rule, with none of its own.
Each tool's key stands after its name in `--text-xs` and `--mm-text-muted`, and `data-words` ends in it, with the gap before it held as the cross's is.
The key of a tool that is on, or that cannot be used, takes the button's own ink, because `--mm-text-muted` reads 4.23 on that beige, and under it on the darker ones.
A menu's choice that stays chosen ([`RowMenu.vue`](../front-end/src/components/RowMenu.vue)'s ticked items, the layout map's Floorplan menu) draws its tick as a `--mark` square with a white check.
**A tap shows on the control, never as the browser's box** (T142): `base.css` turns off the tap highlight, which flashed a square light-blue box over a tapped control whatever its shape, and a `.btn` shows its press itself, its pressed fill under `:active`, a step past its hover's ([a fill of its own](#the-contrast-contract)).
No screenshot catches the browser's box, so [`the-door-on-a-phone.spec.ts`](../front-end/e2e/the-door-on-a-phone.spec.ts) reads the highlight's colour on the check-in control.
The [Vendors page](business/flows/vendors.md)'s open vendor takes `--on-fill` inside a `--mark` border (`.vendor-row--open` in [`VendorsView.vue`](../front-end/src/views/VendorsView.vue)), a step darker under the pointer (`--on-fill-hover`), and held down it keeps that ground and moves 1px, as every vendor's row does, since its muted lines read 4.36:1 on `--on-fill-pressed`; its words are black and keep their weight, its muted lines take `--mm-text-muted-on-beige`, and a focused row keeps its white ground and draws the grey border.
The Payments page's row whose drawer is open is drawn the same (`.payments-row--open` in [`PaymentsView.vue`](../front-end/src/views/PaymentsView.vue)), its edge an outline inside the row, so opening it moves nothing; a row there that is only under the pointer takes the same beige, `--mm-beige`, with no edge.
Inside either open row a chip keeps its ink on white, since that beige is the neutral chip's own ground, and the muted lines, the address under a name, the date count and a phone's cell labels, take `--mm-text-muted-on-beige`, since `--mm-text-muted` is 4.23:1 on the beige.
`contrast.test.ts` holds the muted lines to every ground the two rows' rules set.

They were built in `E16/F04`, deliberately **after** `E16/F03` rewrote Market Setup, so they had a real consumer rather than a layout about to be replaced. **Nothing migrated onto them in that feature**: `E16/F05`-`F08` move one surface at a time.

## Dates and times

[`utils.ts`](../front-end/src/utils/utils.ts) holds the forms a market date and a timestamp are written in, so a screen calls it rather than formatting its own: ten copies across the views once wrote one market date five ways, one of them without its year.
Some words are written elsewhere: the public map's `dayInWords` and `shortDay`, the labels of `calendarMonth.ts` and the chart over time's in `appliedOverTime.ts`, an invitation's end in `invitations.ts` and a connected app's date in `connectedApps.ts`.

**A market date and a timestamp are formatted apart.**
A market date is a calendar day, `YYYY-MM-DD`, that every viewer must read as the same day, so it is formatted by UTC arithmetic and never converted through a time zone ([E2E patterns](implementation/testing/e2e-patterns.md#market-dates-and-plans)).
A timestamp is an instant, such as when an application was submitted or a vendor checked in, and is written in the reader's own time zone, since it answers when that happened to them.

- `getFormattedDate` is a market date in full, "Saturday, November 21, 2026": `null` for an empty string, and a value not shaped `YYYY-MM-DD` as written, since a heading an organizer typed reads better than "Invalid Date".
- `getShortDate` is the short form, "Nov 21, 2026".
- `getDateRange` says when a market runs, as its row on the [Markets list](business/flows/finding-a-market.md#c2-the-markets-list) does: "Nov 21-22, 2026", the year always there and a shared month said once.
  A range says every day between its ends, so two days that are not consecutive are both named, "Oct 3 and 10, 2026", and three days or more say how many they are, "Nov 17-21, 2025 (5 days)", so a span with gaps does not read as a full run.
- `getDatesInWords` words the dates for the [printed layout](implementation/modules/floorplan-placement.md#the-layout-page): a month is said once for its days, a year only when the days cross from one to another, since a printed map is for the market at hand, and a market with no date gets nothing.
- `getTimestampTime` is a time of day, "7:20 AM", with no seconds, which nobody says and which invite reading precision into the number, and with a no-break space before "AM" or "PM", so a line that wraps never leaves it alone on the next.

## Charts

The Stats tab draws its figures as charts of the app's own, in HTML and CSS from these tokens, with no chart library ([ADR 0015](adr/0015-the-app-owns-its-components.md)), each in [`front-end/src/components/charts/`](../front-end/src/components/charts/) and drawn on the [component library](implementation/modules/component-library.md)'s `charts` entry at a desk and on a phone (T201).
They load with the Stats page's chunk, never the entry's.

| Component     | What it draws                                                                                         | Its text equivalent                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ColumnChart` | a column a bucket, a day or a week, from a baseline, an empty bucket a gap, a top line at the largest | one `role="img"` named by a sentence ("36 applications from Oct 1 to Nov 11, 2026, most on Oct 3: 12"), and a disclosure, "Numbers by day", opening a table of every bucket |
| `SplitBar`    | one bar of a whole split into parts in a fixed order, each its own fill, set apart by 2px white gaps  | the bar is hidden; its legend is the text, a line a part with its count and share, a link where the part has one and a count                                                |
| `MeterBar`    | one row, a label, a value against a mark, a bar with a black line at the mark                         | the bar is hidden; the row's words are the text ("42 asking, 30 tables"), and what the caller puts after them is heard after a comma                                        |
| `FillGrid`    | a `<table>` of sections against days, each cell "28/30" shaded by how full it is                      | a real table with a caption and row and column headers; the figures are hidden and each cell says itself in words ("28 of 30 used, more than two thirds full")              |

The answers' cards are [`BarLedger`](#the-primitive-layer)s, a row an answer with its count, share and bar, folded past 8.

**The column chart's columns are equal and share the width**, so 42 days, the most before a column is a week, are still a few pixels each on a 320px phone.
None is wider than 3rem, so a few weeks are not a few slabs across a desk: the room left spreads them, the first at the left edge and the last at the right, where the axis names them.
A lone column stands in the middle with its name under it, and a column with any count stands at least 2px, so a lone application shows.

**The split bar's parts are sized by `flex-grow` from nothing**, so the gaps come out of the parts and the shares hold, and a part with anything in it is at least 2px wide, so one application of hundreds still shows.
A bar with nothing in it is a beige track, so it still shows where the parts would stand.
A legend line that is a link is `--target-min` tall and one that only tells, a zero say, is a line of text; the lines are centred on their row, so a short one stands level with a link's text beside it.
A line is named by the words it shows, and shows its hover at once (`transition: none`), both as a `BarLedger` row does.

**A meter bar's words carry every figure its bar draws** (`words`), and stand with what follows them at the row's end, so every row's figures stand in one column, on the label's line or wrapped under it.

**The How full table fills a card wider than it**, as a phone's column is, so its cells end at the card's edge.
Its section names are held at the left past the table's spacing, their white running over the spacing on both sides, so no cell shows through beside them as the days scroll under.
That column is at least 7rem wide, room for a name of two words on its line where the days would squeeze it to one word each; a longer name wraps.

**One scale a card.**
Every bar in a card is drawn against one figure, the card's largest value or mark, so its rows compare: a `MeterBar` row is given the card's scale, a `BarLedger` draws against its largest answer, and a `ColumnChart` against its largest bucket, which its top line marks.
Two cards are not on one scale, and nothing on the page compares them by length.

**A mark is 3:1 on white, a fill under figures is legible under them.**
A mark that carries no text, a column, a part of the split bar, a meter's value, is held to 3:1 on the white card, so the chart's yellow is `--mm-chart-yellow` rather than the button's `--mm-yellow`, and a value past its mark is drawn in it as the charts' attention fill; the How full table's shades carry figures, so each is a fill legible under `--mm-black` ([the contrast contract](#the-contrast-contract) gives every token and its measure).
Neighbouring fills are set apart by a 2px white gap, so they need no contrast with each other.

**The shade is never the only carrier.**
Every chart's figures are text a screen reader hears, as the table above says, and a sighted reader can read them too: a meter's words, the legend's counts, the table's cells, and the numbers behind a column chart.
A figure is in `tabular-nums`, so a column of them lines up.

## The contract agents read: DESIGN.md

[`DESIGN.md`](../DESIGN.md), at the repository's root, is the design contract: the tokens and primitives of this file in [Google's DESIGN.md format](https://github.com/google-labs-code/design.md), short enough for an agent to read before it builds or reviews a screen (T582).
Its YAML front matter holds every colour, radius and spacing token of `base.css`, each named as its custom property without the `--` and carrying the note written beside it in the CSS (the comment starting on the line its declaration ends on, where there is one), three typography levels for each `--text-*` step, `primary`, the format's name for `--mm-green`, and every primitive of `primitives.css` with each of its states as one of the format's components.
Its body holds a few hand-kept lines for each of the format's sections, the tables of the tokens the format has no group for (the phone's values, the shadows, the focus halos), each primitive's selectors and the declarations the format has no sub-token for, every rule of `primitives.css` no entry ends on and every `@media` rule under its query, each written whole, the Do's and Don'ts, and a link from each other section to the section of this file that says why.
It keeps a reason to a clause: this file stays the long source, and `DESIGN.md` states the rules.

**It is generated, and never edited by hand.**
[`front-end/scripts/design-md.ts`](../front-end/scripts/design-md.ts) writes it from `base.css` and `primitives.css`, and reads `main.css` only to check that each family it names is a face the app loads.
A family a rule asks for through `var(--font-ui)`, `var(--font-display)` or `var(--font-code)` is read as the first family its token holds, so the typography levels still say "Outfit" and "Merge One".
Its words, the sections' lines, the Do's and Don'ts, the component groups and their entries' selectors, live in [`front-end/scripts/design-md-content.ts`](../front-end/scripts/design-md-content.ts), and the generator writes only the headings, the table heads, the line that opens each query's rows and the two comments that are its own; the test holds the counts and ranges they state of the radii, shadows, type sizes, section colours, spacing scale and phone tokens to `base.css`.
`npm run design-md` in `front-end/` rewrites the file; run it after changing either sheet or the words, and commit the file with them.
What it writes is a pure function of those sheets and words, with no date and every list in source order, so the byte-for-byte check below holds.
`npm run design-md:check` renders it again and fails when the committed file differs by a byte, naming the first line that differs and the command to run, and lints the committed file with the linter of `@google/design.md`, pinned exactly in `front-end/package.json`, since the format is alpha and its rules change between versions.
CI's required `frontend-lint-and-types` job runs the check right after Stylelint ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)), and `scripts/nm-test.sh` runs it in the same place.
Prettier leaves the file alone (`front-end/.prettierignore`), so the formatter and the check never disagree over it.

**The lint fails on every error and every warning but `orphaned-tokens`, and prints how many of those it allowed.**
That rule takes every colour to be a component's fill or ink, while most of Conventioner's colours draw a layout, a chart, a line or a shade, which no primitive uses; the contract keeps every token rather than dropping those to quiet it.
[`front-end/src/__tests__/designMd.test.ts`](../front-end/src/__tests__/designMd.test.ts) holds the allowance to exactly the colours no component uses, so it cannot hide another finding, and a bump of the pinned linter that finds a new error or warning fails its own pull request ([ADR 0048](adr/0048-the-design-contract-is-generated-from-the-css.md)).
A colour counts as used when a component references it, or when it is an alias of a used colour or a used colour is its alias, since the linter resolves an alias to the colour it names.

**The generator refuses, and writes nothing, rather than write a contract that is wrong.**
It refuses a token declared twice, a token whose value holds a backslash, which a table cell cannot show as written (a GFM table undoes a backslash escape inside a code span only before `|`), a family `main.css` does not load, a component's font size that is not a `--text-*` token, a component selector no rule of `primitives.css` has, a component whose group `design-md-content.ts` does not list, a rule of `primitives.css` that nests a rule or an at-rule, whose declarations no line would write, and words that name a token or class the CSS no longer has; each refusal says what is wrong.
The same test proves each refusal, and that every token of `base.css`, and every class, declaration and selector of `primitives.css`, reaches the file.
For that it looks for each declaration on its own rule's line, not anywhere in the file: on the line, or in a sub-token, as written or as a reference, of every entry that ends on the rule, else on the rule's line under "Rules no entry ends on".
It also has the linter's own parser read every colour and holds it to the hex the CSS value means.
Its smallest fixture (`FIXTURE`) declares only a few tokens and one primitive, so the words it gives the generator for it (`PLAIN`) name no token and no class, and their one component entry names that primitive, or the generator would refuse them.
An entry merges its selectors' rules as a state merges with its base, except that a selector inside an earlier one (`.note a` after `.note`) takes from it only what CSS inherits, its ink and type, never its box or fill.
A state's entry lists its base's selectors first, so the linter checks the state's ink on its own fill.
An element inside takes no weight either, and nothing from a `font` shorthand, which sets one, since `base.css`'s reset gives every element its own `font-weight: 400`.
The generator compares each selector with the one before it in the entry's list (`isInside`), so only the selectors before the last step inside are limited to what is inherited: a later selector on the same element, such as `.data-table tbody :is(th, td)` after `.data-table :is(th, td)`, is not inside it, so the cell's `padding` stays on the entry.
An entry's line shows only its last selector's own declarations, so a rule that an entry names earlier is listed whole unless some entry ends on it, and changing it is drift.
An entry with a font size whose rules ask for Merge One takes a `heading-*` level, which carries the family, so `font-family` is not on its line.
Only a 600 weight is carried by a level (`text-*-strong`), so any other `font-weight`, and a 600 on a Merge One entry, stays on the entry's line, where removing it is drift.
`--leading` is every level's `lineHeight` rather than a key or a row, and the Typography words name it.

## What keeps this true

A convention nothing enforces is how the product got here.
Nine checks, the first three in `E16/F01` and `E16/F02`:

1. **Stylelint** holds colour, border radius, box shadow, font size and spacing to the tokens and refuses a `var(--x)` that names no custom property, in every file but `base.css` and `primitives.css`.
   It ignores those two whole, so no rule below reaches them, and review reads them.
   Its configuration, [`stylelint.config.js`](../front-end/stylelint.config.js), is a JavaScript module rather than JSON so the spacing patterns are built once from named parts, not one 300-character regular expression written four times.
   `declaration-property-value-allowed-list` holds each property to the values it may take, and a raw one is an error:
   - A colour (`color`, `background`, `fill`, `stroke`, a `border` or `outline` shorthand, each side's `*-color`, `text-decoration`) is a `var(--*)` token, `currentColor`, `transparent`, `color-mix(in srgb, ...)` of those, or in a `background` or a `mask-image` a `linear-gradient(to <side>, ...)` between two of them; `none` where it names no paint.
     `white` is `--mm-white`, a dialog's shade is `--mm-scrim` and the vendor drawer's is `--mm-scrim-soft`, and a tint of a hue over what lies under it is `color-mix(in srgb, var(--mm-green) 16%, transparent)`.
   - A `border-radius`, or the radius of one corner, is `0`, `50%` for a circle, a `--radius-*` token or `calc()` of one over a number.
   - A `box-shadow` or `text-shadow` is `none` or a `--shadow-*` or `--focus-halo-*` token.
   - A CSS-wide keyword (`inherit`, `initial`, `unset`, `revert`, `revert-layer`) is the whole value of any of them, except that a `font-family` takes only `inherit`.
   - A `font-size` is a `--text-*` token; a print rule's size in `pt` is print's own unit, as its margin is, and carries a `stylelint-disable-next-line` with that reason on its line.
   - A `font-family` is `var(--font-ui)`, `var(--font-display)`, `var(--font-code)` or `inherit`, and a `font` shorthand is only a CSS-wide keyword such as `inherit`; the three `@font-face` rules of `main.css` name a face and carry a `stylelint-disable-next-line` that says so.
   - Each of these is refused with a message of its own, and the Don'ts of [`DESIGN.md`](../DESIGN.md) name each:
     - **A blur**, in `filter` or `backdrop-filter`, and `backdrop-filter` itself: a blurred layer is a glass the product does not use, and it costs a repaint on every scroll.
     - **A `radial-gradient`, a `conic-gradient` or a `repeating-` gradient**: the one gradient is the linear fade between two tokens, which the colour rule above already holds to `to <side>`.
     - **`text-transform: uppercase`, and `font-variant: small-caps`**: a label is written in its own case.
     - **A side stripe**: a `border-left` or `border-right` (and the logical `border-inline-*`) wider than 1px; a side's `-width`, or a `border-width` of several values, holding a width other than 0, 1px or `thin`; a `-style` that draws one; and any `border-image`.
       Stylelint does not read a width written inside a function, such as `var()`, `calc()` or `max()`, in a side's `-width` or in a `border-width`; review reads those.
       The colour and shadow rules already refuse a gradient with a hard stop and an inset `box-shadow`, which would draw one too.
       A stripe built from two declarations, a thick border with the other sides zeroed or `transparent`, or a pseudo-element's bar is left to Impeccable and review.
     - **A box that moves on `:hover`**: `transform`, `translate`, `scale`, `rotate`, `margin*`, `top`, `left` and the like, since a control that shifts under the pointer is missed by a click.
       Stylelint does not see a box moved by its size or its padding; review reads those.
     - **`transition: all`, or a `transition` with a time and no property name**: a transition names what it animates.
       Stylelint does not see the missing name in a part that holds a `var()` or `calc()`, nor in a `transition-duration` on its own; review reads those.
     - **A class named for an eyebrow, a kicker, an overline or a pretitle**: a heading names its part alone.
   - A `rgb()`, `hsl()` or another colour function is refused in any property, with `color-no-hex` for a hex colour and `color-named` for a colour's name (`white`, `black`) in any property, a custom property or a `filter` included.
     `csstools/value-no-unknown-custom-properties` reads the tokens from `base.css`, `main.css` and `primitives.css`, and a property the sheet sets for itself, and refuses a `var(--x)` of any other name; a property a template sets inline, or another component declares, carries a disable that says where it is set.
     It holds every `margin*`, `padding*`, `gap`, `row-gap` and `column-gap` to the spacing scale the same way, by the values the [Spacing](#spacing) section lists.
     [`spacingScale.test.ts`](../front-end/src/__tests__/spacingScale.test.ts) and [`designTokenGate.test.ts`](../front-end/src/__tests__/designTokenGate.test.ts) run the real config over what it allows and refuses.
     `npm run lint:css` is the design-language gate, and **every rule is an error in every file it reads**, with `--max-warnings 0` on the script as well: a warning CI let pass reached `dev`, and then landed on whichever later change touched the file (T221).
     Only a value that is not a token carries a `stylelint-disable`, with its reason on that declaration ([Spacing](#spacing)); the floorplan beta's own values did too, until it went (T257).
     The script refuses a disable with no reason, and one left with nothing to disable, as `reportDescriptionlessDisables` and `reportNeedlessDisables` in the config say.
     A legitimate value it refuses widens the patterns in `stylelint.config.js`, with an example in the test, rather than a disable comment.
2. **A custom-property resolution check**, `src/__tests__/everyTokenResolves.test.ts`, fails the build when any `var(--x)` in a `.css` or `.vue` file under `src` references a property nothing defines. This is the one that matters: `var(--mm-text-red)` is not a raw value, it is a well-formed reference to nothing, and it rendered the market-archive confirmation button as white text on a white dialog with no border for as long as it existed.
   Stylelint's `value-no-unknown-custom-properties` now refuses one in a style block too (T903), by the sheets it reads; this test stays the check of every reference, and of a fallback.
   A property defined outside `base.css` and `main.css` is named in the test's `LOCALLY_DEFINED` list, not found by scanning every file for definitions: a token defined next to its only use is a local variable, and one defined in a component but used across the product is the bug the check exists to catch.
   The same test fails when `base.css` and `main.css` define no token of a name in its `SCALE` list, which is written out in the test and not read from this file, so a step added here is added there too.
   **Never write `var(--mm-x, #fallback)`**, and the same test refuses one: a fallback on a defined token is a second definition waiting to drift, and on an undefined one it hides the bug.
3. **A rendered-usage contrast sweep**, the contrast check of the screen sweeps ([`e2e/helpers/screenSweeps.ts`](../front-end/e2e/helpers/screenSweeps.ts)), walks each screen and fails on any text node below its AA threshold. The token test stays as well - it fails in milliseconds with a precise message when `base.css` changes, where the sweep would only say "something on the Applications screen went dark".
   It measures text as it is drawn: the colour's own alpha times every opacity up the chain, laid over the ground, since a line dimmed with `opacity: 0.8` drew the Vendors page's 4.59:1 green counts at 3.2:1 and passed while the sweep read colours alone (T162).
   On each screen it also fails a disabled control drawn as a box that draws no line ([one disabled state](#the-primitive-layer)).
   The measures are in [`e2e/helpers/contrastSweep.ts`](../front-end/e2e/helpers/contrastSweep.ts), and [`e2e/contrast-measure.spec.ts`](../front-end/e2e/contrast-measure.spec.ts) shows them fixture pages, each defect they are meant to catch and its quiet twin.
   The sweep counts the text nodes it measured, and a state with one or none fails, since an empty failure list is also what a blank screen returns: the sparsest state walked, a market's public page, measures two, and a page still loading measures one.
   It composites each node's ground up through its ancestors, since a translucent fill over white is a different colour from the fill itself.
   A box painted with a gradient reports a transparent background colour, so the sweep takes the gradient's first stop as the ground, which errs on the safe side for the product's two-shade gradients; one between different colours would need the rendered pixel sampled.
   A `color-mix()` computes to `color(srgb r g b / a)`, whose channels run 0 to 1, and the sweep reads them as such.
   The disabled line check leaves out a checkbox, a radio, a range, a file and a colour input, which the browser draws, a control drawn as words with no fill, such as "Resend code in 30s", and a control in a disabled `<fieldset>`, since a settled plan is read as it stands.
   `contrast.test.ts` asserts tokens, not usages, and that gap has been occupied: a token exempt from the contract because it never carries text (`--mm-border`) was used as a button fill under white text at 1.74:1.
   The form tab's "Loading the application form…", whose `--mm-text-muted` was 4.23:1 on its beige and shows only while the form's read is in flight, has its ink held by the sweep in [`e2e/choices-at-scale.spec.ts`](../front-end/e2e/choices-at-scale.spec.ts), which holds the form's read open, not by `contrast.test.ts`, which asserts tokens, not usages (T315).
4. **An accessibility sweep**, the screen sweeps' accessibility check, runs axe (`@axe-core/playwright`) over the same states and fails on any WCAG 2.0, 2.1 or 2.2 A or AA violation it can see, naming each one's rule, impact and target.
   Its configuration is the `expectAccessible` fixture in `e2e/fixtures.ts`, which also holds the app to exactly one `main` landmark; axe's `color-contrast` rule is off there, since the contrast sweep owns contrast and one defect should fail one check.
   It landed with what it found fixed (T75): an empty `<html lang>`, no `main` landmark, a market row that was a `role="button"` around its own Manage button, a calendar marked as an ARIA grid with no rows, an unnamed close button on the navigation drawer, and buttons whose `aria-label` replaced the words on them ([every control is named](implementation/conventions/every-control-is-named.md#the-rules)).
   An automated check finds some WCAG failures, not all of them: a pass is a floor, not a verdict.
5. **A layout sweep**, the screen sweeps' layout check, measures every state at each size it ships at (1920x1080 and 1440x900 for an organizer's screen; 1920x1080 and 390x844 for a public page; all three for a screen that fits a phone, the `FITS_A_PHONE` list in [`e2e/helpers/screens.ts`](../front-end/e2e/helpers/screens.ts)) with the detectors in [`e2e/helpers/layoutDetectors.ts`](../front-end/e2e/helpers/layoutDetectors.ts) (T79, from T67's trial).
   It fails on the kinds that raised nothing false over the whole app: the page or an element past the window, a child outside its parent, unless its own negative margin pulls it there and it stays inside the nearest box padded on that side (a row bled across a gutter, T466), text clipped by its box, text or controls drawn over each other in one layer, text squeezed into a column (three or more lines of ten characters or fewer), type off the type scale, a scroller without a shade, and a tap target under 44px on a phone, a disclosure's `summary` among them, a control's visible label counting toward its target and a link or a button set as words, underlined or disabled, inside a run of text exempt, unless it is drawn as a block of its own (T142), is a button with a border of its own or is a disabled button with no underline that shows a sign and no words.
   Each failure names the state, the size, the element and the measurement.
   It also fails when the market bar stands at a different x or width on one market screen than on the others of its size, which no screen can see alone (bug 12), and when it found the bar on fewer than two market screens of one size, so a renamed test id cannot leave that check passing on nothing.
   On a phone it fails when a market screen pins more than its window's top 150px, naming the screen and the measurement: `pinnedBottom` scrolls the page by a window's height, or to its end, and takes the lowest bottom of the app bar and whatever is `sticky` or `fixed` at its `top`, a dialog, a drawer, a scrim or the app bar's open sheet aside, and the door pinned 409px of 844 until only [the market frame](implementation/modules/market-frame.md#sharp-edges)'s bar pinned there (T142).
   The sweep landed gating a phone target at WCAG 2.5.8's 24px, with about 75 phone controls under 44px (36px buttons and fields, 28px day buttons on phone attendance), and T82 raised them to 44px through the tokens above and the gate with them.
   The noisy kinds (spacing off the scale, uneven gaps, edges 1 to 4px apart, empty bands, truncated names, nested scrollers, small targets on a desktop, mostly hints inside larger buttons) are real drift mixed with what is by design, so each test attaches them as a `layout report` and never fails on them; the spacing scale is Stylelint's to hold.
   `scroller-without-a-shade` gates (T217): it names what really scrolls, other than the page and a text control, that draws a bar, is not a `ScrollBox`'s own scroller, or is a `ScrollBox` down that also scrolls sideways with no shade to say so, which sees what the source guard cannot, a scroller made by a binding or a script.
   `detectLayout` and `pinnedBottom` are passed to `page.evaluate`, which serialises them, so each declares every helper it uses inside its own body.
   Nothing moves while the detectors read, so each element's style and box is read once: reading them again for every pair and every ancestor made a long list take seconds.
   A state's failure lists at most 25 lines, since one overflow drags its whole subtree along.
   The market bar and pinned-area tests first measure any of the organizer's screens the walk never reached, the pinned-area test at phone widths alone, since a failure moves the run to a new worker, whose record starts empty.
   [`e2e/layout-detectors.spec.ts`](../front-end/e2e/layout-detectors.spec.ts) proves each gating detector fires on a fixture of its defect, and that none fires on a page that only looks broken: a stuck bar over scrolled content, screen-reader-only text, an ellipsis with its title, a closed `<details>`, a menu over the page.
   It proves a link, or a button set as words with no border (`.link-button--in-text`), underlined or disabled (`disabled` or `aria-disabled="true"`), in a sentence is exempt as a target, and one drawn on a line of its own, a button with a border, or a disabled one with no underline that shows only a sign, is not.
   It proves an overlap is measured on the part of each box that shows past its clipping ancestors, so a control scrolled half out of a dialog's body overlaps nothing past that body's edge.
   It proves a text scrolled past its box keeps its own edge for the edge check, so it slips against nothing once it is scrolled.
   It proves `scroller-without-a-shade` fires on each defect, a bar, a scroller outside a `ScrollBox` and a `ScrollBox` down that scrolls sideways, and on a bare scroller nested inside one, that it is quiet on a `ScrollBox`, the page and a text field, and that it gates.
   It proves `pinnedBottom` counts a pinned header and a block pinned under it, and not a block that scrolls away, one that sticks only sideways, or an open drawer or dialog.
   It holds the sweep's phone break to `base.css`'s by rendering sign-in on each side of it: at the widest width the sweep calls a phone, the sign-in button is 44px tall and `--target-min` 44px, and a pixel wider they are 36px and 24px.
   It landed with what it and the newly walked states found fixed: the form's step list hung 8px outside its header, a long web address in an answer ran 108px past a phone, the sign-in and reset fields and their Show buttons were 20px and 15px tall inside their 36px boxes, the standalone back links and the rail's addresses were 18px and 19px tall, and on states the other sweeps had never opened, role badges and "Results Published" on translucent tints, the import's hint on beige, the verification error in raw `red`, an unmarked link in a note, and the start page's coloured words on black.
6. **A focus sweep**, the screen sweeps' focus check, presses Tab through every state (E38/F01/S01), with [`e2e/helpers/focusSweep.ts`](../front-end/e2e/helpers/focusSweep.ts)'s judge, Tab walk and menu walk.
   A field it lands on must look as it did unfocused, it and the two boxes around it.
   It runs every finite transition to its end before it reads a focused element, so it reads the focused look and not a frame of it.
   A field drawn after it noted how the fields look unfocused has nothing to compare with, and must only draw no outline.
   A button must draw the grey border and no halo, inside its edge and not over its words, or 2px clear around them on a text button with no fill or border and inside the window, at the size it had at rest, in the deep green where the plain grey is under 3:1 with the fill beneath it or the button has a grey border of its own; a box up to four levels around it may draw the border for it.
   A button that is an SVG shape must instead show a shape of its own marked `data-focus-border`, its stroke 2px with `vector-effect: non-scaling-stroke` and in the deep green, at the size the button had at rest.
   An outline on such a shape is measured in the drawing's units, which on a table of a layout's map are far smaller than a pixel, so the app's 2px outline would not show.
   Any other control must draw no outline and the halo for its ground: white at 35% where the first ancestor with a fill is dark, the grey halo elsewhere.
   A file input is a control, not a field, since nothing is typed into it and the drop zone around it wears its halo.
   It reads each button's size at rest two frames after it took the focus away, once the page has drawn what losing it did, since the layout editor puts down a table the keys picked up as the focus leaves the map and a size read at once was the lifted table's (T422).
   It moves the pointer to the window's corner before it reads how the fields look unfocused, since a focus that scrolls a dialog's body can bring the box around the focused field under a pointer left there, and that box's hover fill read as a look focus drew (T180).
   Both must have rounded corners, no box that clips what lies past its edge may cut either off, and a text control with no fill or border may be no more than 24px wider than its words and its padding, room for a disclosure's marker.
   A text control held at a tap target's least width is not measured for that 24px, since it is that wide for the thumb and not the row.
   A [`SegmentedControl`](#the-primitive-layer)'s option (`.segmented__option`) may draw its border with square corners only on a side where another option stands flush, on the same row and with its facing edge meeting it (each within 0.5px): a neighbour on its left frees its two left corners, one on its right its two right corners, since the joined box is one control drawn in parts (T466).
   A lone option, options set apart (a box wrapped on a phone), an option's square corner away from its neighbours and any other square button are still caught, and a halo must still have rounded corners.
   A box clips only what is placed inside it, so the clip check climbs the chain of containing blocks: a positioned box holds what is placed absolutely, and a box with a `transform`, `translate`, `rotate`, `scale`, `perspective`, `filter` or `backdrop-filter`, a `will-change` naming one of them, a `contain` of `layout`, `paint`, `strict` or `content`, or a `container-type` of `size` or `inline-size` holds what is placed fixed or absolutely.
   A menu's items are no Tab stop, so in every state it opens each menu with Enter on its button (`aria-haspopup="menu"`) and judges each item it reaches with the arrow keys; Enter, and each arrow key that moves to the next item, must land focus on a `[role='menuitem']` of the menu it opened, or the sweep names the menu, its button and where focus is, so a menu that keeps focus on its button cannot pass.
   A menu's box clips what is drawn past its edge, which hid the phase rail's and the Payment tab's halos, and a menu behind an open dialog is inert, so it is left out.
   [`e2e/focus-sweep-detectors.spec.ts`](../front-end/e2e/focus-sweep-detectors.spec.ts) proves them on fixtures: a halo at the edge of a box that holds it through each of `transform`, `filter`, `will-change: transform` and `contain: paint`, placed absolutely and fixed, is caught, as is one in a static box around a transformed box that holds it, and one in a static box is not; a menu whose arrows leave focus on its button is caught, and a working one passes; and a drop zone that shows no focus for its file input is caught, and one that wears the halo passes; and a button that wears the halo, draws its border outside its edge or over its words, draws the plain grey on a filled button or its own grey border, draws the deep green where the plain shows, or is resized by focus is caught, one the page redraws a microtask after the focus left it passing, as is a text button whose border is cut off by a box or runs off the window, and a button, a text button clear of its words or a card around one drawing it rightly passes; and a drawn button, an SVG shape, with no border shape of its own, with one in the drawing's units or in the plain grey, or with one reaching past its edge is caught, and one drawing the deep green over its edge passes.
   Its fixtures draw the halo and the border on `:focus`, where the app draws them on `:focus-visible`, so that a script's focus draws them as well as Tab's.
   [`e2e/a-focused-button-moves-nothing.spec.ts`](../front-end/e2e/a-focused-button-moves-nothing.spec.ts) reads each button and the boxes around it focused and at rest, on the library's primitives and on Markets, at a desk and on a phone.
   [`e2e/screen-sweeps-plan.spec.ts`](../front-end/e2e/screen-sweeps-plan.spec.ts) proves that the phone it adds goes on a copy of a screen's sizes, so it never reaches the sizes the other checks walk, which screens share.
   It walks each state at a phone's width too, as well as at its first size: an organizer's screens ship at a desk, but a desk zoomed to 400% is that narrow, and there a table too wide for its box scrolls and becomes a keyboard stop of its own; a state that cannot be walked that narrow is marked `deskOnly`.
   Each dialog window a state shows is focused as a keyboard user's would be and must draw no outline, a window behind another dialog on top aside, since it is inert (T148), and a test opens Manage market from the keyboard, where the window takes focus while the market loads (T140).
   Where no window is on top, an inert one is a dialog that made itself inert, so it is checked and fails.
   Its phone walk found a dialog's buttons running out past the window's left edge where they were wider than it, and the actions row now wraps.
   It landed with what it found fixed: the seat buttons' and the drawer tabs' own rings, and the buttons whose own `box-shadow`, `none` included, outranked the halo they then wore: the start page's, New market, New organization, the vendor rows, and the floorplan's Save & Continue and Sections buttons.
   It needed the floorplan wizard walked at each step with a plan uploaded, which the other sweeps then walked too, and they found the beta's step labels below AA on their beige, its progress bar with no name and an invalid value, its empty table types in a 40% grey, and its Export PNG button named something other than its words; all are fixed.
7. **A check of typed heights**, [`noFieldOrButtonHeightIsTypedByHand.test.ts`](../front-end/src/__tests__/noFieldOrButtonHeightIsTypedByHand.test.ts), reads each component's template and styles together and fails on a height typed by hand that reaches a shared field or button (T1028).
   A shared control is an element whose `class`, or the words whose `:class` can give it, hold `field` or `btn`.
   It reads a `:class` as the expression it is: a string, each element of an array, each key of an object and either branch of a choice; a word the expression only compares or hands to a function is no class.
   A rule reaches one when the last part of its selector names `.field`, `.btn` or one of their modifiers, or a class such an element of the same file wears, inside `:deep()`, `:slotted()`, `:global()`, `:is()` and `:where()` too, and not inside `:not()` or `:has()`, nor when it ends in a pseudo-element, which is drawn beside the control.
   It reads `height`, `min-height`, `max-height` and their logical forms, and a value holding a number with a unit is typed by hand, a sum on a token included: `var(--control-height)`, `var(--control-height-compact)`, `auto`, a zero, a percentage and a keyword pass.
   Each failure names the file, the selector and the declaration.
   A typed height neither grows to 44px on a phone nor follows the token when it moves: the question editor's fields were 28px and the form preview's fields for the organizer's own questions 32px at every width, on a screen the layout sweep walks at no phone size.
   A text area is left alone, as `.field--textarea` has a minimum and no control height.
   A height that is right as it is goes in the test's list, `ALLOWED_HEIGHTS`, with its file, selector, declaration and reason, and an entry that matches nothing fails too; it holds one, the sign-in code's 48px.
   It does not see shapes such as these, which review reads:
   - a value with no number and unit of its own: a product of a token (`calc(var(--control-height) * 1.5)`), another token (`var(--space-8)`), or a custom property that holds the height, one of the two control tokens set again on the control's own rule included;
   - a rule that reaches the control by its tag (`.row input`), an id, an attribute or `*`;
   - a class of the control's own that another file styles, through `:deep()` or `:slotted()` or in a style block that is not scoped, and a class a parent hands to a child component's root;
   - a class a `:class` gives by a template string or a `+`, by `&&`, `||` or `??`, under `as`, `!` or `satisfies`, or by a variable or a function's answer;
   - a height set straight in an at-rule nested in a rule, such as a media or a container query, and a nested rule whose own selector names the control only by `&` (`&:hover`);
   - a control's `style` attribute, and a bound `:style`;
   - a sheet that is no component's.
8. **The key screens' pictures**, [`e2e/key-screens.spec.ts`](../front-end/e2e/key-screens.spec.ts), which compares the key screens, pixel for pixel, with [pictures kept in git](implementation/testing/the-key-screens-pictures.md).
   It is what fails on a changed space, corner, shadow or colour that no rule above measures.
9. **ESLint's `buttons/shared-style`** refuses a button that wears none of the shared styles, so a new button takes a look that exists or says why it has its own ([every button wears a shared style](implementation/conventions/every-button-wears-a-shared-style.md)).
   It reads the classes in the template and not what the CSS draws, so a component's own rule that restyles a shared button is for the pictures and for review.

The sweeps are only worth the states they walk. The invisible archive button was missed by a twenty-screen pass because nobody opened that dialog, and T67's layout trial missed a market row's squeezed dates until it opened a market first; **dialogs, menus, drawers, hover states, disabled controls, empty states and remembered state have to be walked deliberately.**
All four are checks of one walk, the screen sweeps ([`e2e/helpers/screenSweeps.ts`](../front-end/e2e/helpers/screenSweeps.ts)), over one list, `SCREENS` in [`e2e/helpers/screens.ts`](../front-end/e2e/helpers/screens.ts), so a state added for one is walked by all.
Opening a screen and letting it come to rest was 85% of the four sweeps' time when each walked the list itself, so the walk opens each screen once a size and runs there every check that size is for: layout at each size the screen ships at, accessibility and contrast at its first, focus at its first and at a phone (T349).
Each check is a step of the screen's test, `<check> at <width>x<height>`, whose findings fail softly, so a screen's test names every check that found something on it; the checks that only read the page run first, layout among them though on a phone it scrolls a market screen's page and back, and the focus walk, which moves focus and opens menus, last.
[`e2e/screen-sweeps-plan.spec.ts`](../front-end/e2e/screen-sweeps-plan.spec.ts) holds each check to the screens and sizes its own sweep walked before T349, and every screen to one group.
The list is cut into the groups of `SCREEN_GROUPS`, one spec file each, [`screen-sweeps-markets-to-assignments.spec.ts`](../front-end/e2e/screen-sweeps-markets-to-assignments.spec.ts) and [`screen-sweeps-vendors-to-signed-out.spec.ts`](../front-end/e2e/screen-sweeps-vendors-to-signed-out.spec.ts), since one file of the whole walk would outlast every other CI shard, which are dealt whole files ([the e2e shards](implementation/testing/ci-and-the-gate.md#the-e2e-shards)).
Each group's file runs the market bar's and the phone's pinned-area tests over its own screens and `BAR_ANCHOR`, a screen of the first group that the second group's file adds, so the groups' bars are held to one screen's.
The anchor fits a phone, so every group also measures a phone market screen's pinned area.
A state on the form tab opens once the form's own read has answered (`formAt`), since until then the tab draws the copy the market holds under its loading line, a moment nobody stays on, and a sweep in it measures a page that is gone the next instant.
A state in Manage organization likewise waits for the dialog's own read (`manageOrgAt`, `OrganizationsPage.waitForPeopleRead`, or a wait for a member's row), until which its Admins and Members say they are loading.
The list holds these states, one a line, each beside the state it is most like, so a new state is one line there, not at the list's end ([two features never share a line](implementation/conventions/two-features-never-share-a-line.md#the-design-language)):

- the router's routes
- the dialogs, menus and drawers
- `/markets` with a market remembered, one gone with others left and with none, and with no market yet
- every phase
- the phase rail at 390 in every phase the seed holds, both intake paths among them
- `/markets` and the Assignments page with their dialogs at 390
- Vendors and Payments with their dialogs and drawers at 390, Payments priced and unpriced
- the vendor drawer at the door on each of its tabs at 390
- Attendance as a map, a shared table in halves, at the door's three sizes (T422)
- an Editor's Update info with its essential questions locked
- settled rules
- the Public map card turned on, its address shown (T422)
- a location's layout past draft, at its upload step and calibrating
- a location's layout past Draft in its editor, a table selected, what would change a seat disabled
- a location's layout with a straight row's ghosts past its last point (T422)
- a location's layout with a grouped row waiting for Enter (T422)
- a location's layout with a no-table zone drawn and turned, waiting for Enter (T422)
- a location's layout drawn as its map, with 20 tables
- [Approvals](business/flows/approving-an-organization.md) with a link made and each confirmation asked, and the approval link's page signed out, ended, with no link and choosing an organization, at a desk and on a phone (T832)
- the consent screen for a connecting app, and Connected apps with one app connected
- the refused connection, and the Discord return page reached without a connection
- the signed-out pages
- the market page signed out, its application call and with applications closed (T469)
- the public map signed out, before a pick, with a shared table picked and with one half of it picked, at a desk and on a phone (T422, T465)

They are walked over a stress seed ([`e2e/helpers/seedTheScreens.ts`](../front-end/e2e/helpers/seedTheScreens.ts)) of long names, 40 applications in every review state, a review divided between two reviewers and 36 vendors over four dates and three sections, since a layout that holds on three short names breaks on a real market.
Contrast and axe measure each state at its first size, focus at its first size and a phone's width, and the layout sweep at every size.

The sweeps measure.
[The visual pass](implementation/testing/the-visual-pass.md) looks: it pictures the states of the same list and has them judged against `DESIGN.md`, for what no check measures.

## Evidence

The contrast contract rests on an audit that measured every colour on the grounds the product paints on (wayfinding/readable-journey/03): four text colours failed, `--mm-yellow` at 2.15:1, `--mm-grey` at 1.67, `--mm-green` at 2.65 and the hard-coded `#2196F3` link at 3.12, with `--vt-c-text-light-2` a near miss at 4.06; `--mm-grey` was text at 18 sites and a border or fill at 57, which is what made splitting it cheap.

## Superseded

- White text on `--mm-yellow` was to reach AA like every other fill (wayfinding/readable-journey/03); yellow is a black-text fill, and the contract asserts white is never put on it (E09/F01).
- `--list-max` was to hold a market's Tables, Vendors and Attendance (wayfinding/claims-and-room/01); every market screen is the workspace width, set by the frame (E22/F04/S01).
- A row's panels were to stay even by stretching to the tallest (`align-items: stretch`), which is why no minimum row height was needed (wayfinding/claims-and-room/01); a card ends at its own content in the card grid (E23/F01/S01).
- Every primitive was to show a 2px `--mm-black` focus ring at 2px of offset, fields included (E16/F04); a field shows no focus and a control the soft halo (E38/F01/S01).
- Every control, buttons among them, was to wear the soft halo (E38/F01/S01); by Daniel's word on 2026-11-04 a button draws a border, green then and grey since every mark is, and links and the other stops keep the halo.
- A `.btn` was to show hover and press by `opacity`, 0.9 and 0.8 (E16/F04, T142); it darkens its fill a step for each, since the opacity faded its words below AA (T229).

---
layer: implementation
kind: convention
describes:
  - front-end/e2e/a-layout-saves-once.spec.ts
  - front-end/e2e/a-note-not-saved-is-asked-about.spec.ts
  - front-end/e2e/the-import-asks-before-it-drops-a-mapping.spec.ts
  - front-end/e2e/unsaved-questions-ask-first.spec.ts
  - front-end/src/__tests__/aNoteNotSavedIsAskedAbout.test.ts
  - front-end/src/__tests__/aSignOutAsksAboutANote.test.ts
  - front-end/src/__tests__/theImportAsksBeforeItDropsAMapping.test.ts
  - front-end/src/__tests__/useUnsavedWork.test.ts
  - front-end/src/components/UnsavedWorkDialog.vue
  - front-end/src/utils/useUnsavedWork.ts
---

# Unsaved work asks before it is dropped

**A screen that holds work the server does not have yet asks before that work is dropped**, by one call, `useUnsavedWork()` ([`useUnsavedWork.ts`](../../../front-end/src/utils/useUnsavedWork.ts)).
It takes `unsaved`, with either the `sentence` the question says or an `ask` of the screen's own, `leaves` for a move within the page that drops the work, `notSaved` for what an ended session loses, and `inApp`.
A screen whose work an in-app move never drops passes `inApp: false` and no sentence, since only the browser asks for it, in its own words.
The form builder kept unsaved questions in the open tab, and opening Plan, a link or Back dropped them with no word (T271, from the T244 review).

## What counts as leaving

- **A reload or closing the tab**: a `beforeunload` listener, while the screen is mounted, calls `preventDefault()`, and sets `returnValue` (the older spelling of the same request, which some browsers still read), when `unsaved()` answers true, so the browser asks in its own words; nothing of the app's can be shown there.
- **A move in the app**, with `inApp` (the default): the router's `onBeforeRouteLeave`, and `onBeforeRouteUpdate` for a move to another path of the same route, since Market Setup's pages are one route with a `:page` param.
  It asks while `unsaved()` answers true, and the router reads the answer as "go on" or "stay".
- **A move the screen names**: `leaves(to, from)` adds moves to those above, such as one that changes only the query and takes what holds the work off the page.
  It never takes one away.
- **Never asked**: a move that changes only the query or the hash and that no `leaves` names, which stays on the work (the form's `?step=`), and a move to the sign-in page (route name `login`), whatever `leaves` answers: a sign-out, Sign out everywhere and an ended session forget the session before they move, so nothing could be saved from the page any more, and the first two [ask before that](#signing-out-and-a-session-that-ends).

`unsaved` is read when someone tries to leave, never cached, so the screen states its own rule once.
The guards only reach a component a routed view rendered, so a unit test of a screen using them mounts it under a `RouterView` on a real router, or adds `onBeforeRouteLeave` and `onBeforeRouteUpdate` to its `vue-router` mock.

## Signing out, and a session that ends

**Signing out asks while the work can still be saved.**
"Sign out" and "Sign out everywhere", from the account menu or the phone's sheet, first await `mayEndTheSession()`, which runs the `ask` of each screen on the page that has one and unsaved work, one screen after another.
The first "Stay" signs nobody out, and "Sign out everywhere" opens its dialog only once every question is answered.
It drops nothing itself: the move to sign-in takes the screen away, so words given up stay in their box should the person then cancel that dialog.
A screen that gives a `sentence`, such as the form builder, is not asked, and its sign-out asks nothing.

**A session that ends by itself cannot save, so it asks nothing and says what was lost.**
`endSession` calls `keepTheNamesNotSaved()` before it forgets the session, since forgetting the market takes screens off the page, and the sign-in page says "Your note on <name> was not saved before your session ended." under the line that the session ended, one line for each, from what each screen's `notSaved` answers: an id, so a vendor held by two screens is named once, and a name.
The names are held in the open tab's memory alone, never stored or put in the address, and `forgetTheNamesNotSaved()` drops them as the sign-in page is left.
The words themselves are not kept, since the next person to sign in may be another.

## The question

**One dialog, [`UnsavedWorkDialog.vue`](../../../front-end/src/components/UnsavedWorkDialog.vue), mounted once in `App.vue` beside the routed view**, since the move it answers may unmount the screen that asked.
It is a short [dialog](dialogs.md) on `AppDialog`, `testid` "unsaved-work", the narrow width, and it asks one of two questions.
Stay, the close control, Escape and the scrim answer "stay" to both, and both open on Stay.
Focus, the page held inert and focus given back to the control that started the move are the shell's.

**A screen that gives a `sentence` asks "Leave without saving?"**: the sentence as its body, "Stay" and a destructive "Leave", which answers "go".

**A screen with an `ask` puts its own question**, `askToLeave({ title, sentence, dropLabel, words?, save? })`, with "Stay", the destructive drop button and, where it has a `save`, the primary "Save it", which is the form's submit.

- The drop button goes on and saves nothing.
- `save` answers nothing once the work is stored, and then the move goes on; a [`Refusal`](../../../front-end/src/utils/useSubmit.ts) it throws is said in the dialog, which stays open with the move not made.
- "Save it" reads "Saving…" while it is out, and the dialog holds: every button and the close are disabled, and Escape and the scrim do nothing ([`useDialogSubmit`](../../../front-end/src/utils/useDialogSubmit.ts)).
- `words` are shown whole under the sentence, their lines kept and selectable, in a box of their own that scrolls them past 30% of the window's height, so the dialog is as tall as its content on a phone too.
- The title, the sentence, the words and `save` are read while the dialog is open, so a question given as getters changes as its screen does, and one whose `save` is withdrawn loses the button.

`askToLeave` holds one question in a module-level `shallowRef`, shallow so the question held is the very one its answer looks for.
A second question while one is open answers the first "stay" and takes its place, on Stay, and the first one's save landing late answers nothing.
**A question goes with the screen that asked it**: `useUnsavedWork()` returns `askFromThisScreen`, the screen's own `askToLeave`, whose open question is answered "stay" and closed when the screen unmounts, as at a move to sign-in, and which asks no more after that.
An `ask` calls that one, never the module's, so none of its questions is left over the sign-in page.
An `ask` answers false to stay, true to go, or what drops the work, which the guard runs only once the move has happened: another guard may still refuse it.

## Each screen using it

| Screen                                                                                               | `unsaved`                                                                      | `inApp` | Sentence                                                                                                |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------- |
| The form builder ([`MarketFormTab.vue`](../../../front-end/src/components/market/MarketFormTab.vue)) | the working copy's fields differ from the fields as last taken from the server | true    | "Your changes to the form's questions are not saved. Leaving drops them."                               |
| Market Setup's plan ([`MarketSetupView.vue`](../../../front-end/src/views/MarketSetupView.vue))      | the plan's autosave holds an edit the server does not, or a save is out        | false   | none: the browser asks in its own words                                                                 |
| A location's layout ([`LayoutView.vue`](../../../front-end/src/components/layout/LayoutView.vue))    | the layout's working copy holds a change no save has stored                    | true    | "This layout's last changes are not saved. Leaving drops them."                                         |
| The CSV import ([`CsvImportView.vue`](../../../front-end/src/views/CsvImportView.vue))               | the step is Map columns, or Preview with no import running                     | true    | "Nothing from this file is imported yet. Leaving drops the column mapping and every value you settled." |
| Vendor notes ([`vendorNotes.ts`](../../../front-end/src/utils/vendorNotes.ts))                       | a vendor's typed words differ from their note                                  | true    | its own, below                                                                                          |

The form builder's rule is its own ([building the application form](../../business/flows/form-tab.md#leaving-with-questions-not-yet-saved)): only the fields count, since "Ask this" saves itself as it is ticked and the key flags are intent, never sent; opening a step without an edit, or a form just saved, is not unsaved.
It also reports the flag to Market Setup, whose phase move refuses while it holds.

The CSV import's rule is its own ([importing a Google Form's responses](../../business/flows/import.md#h2a-first-import-everything-maps)): a file read and nothing of it written; Upload holds no file, the done step has written it, and an import running is not stopped by leaving, so none of those asks.
"Cancel import" leaves by the router, so it asks through the same guard.

Vendor notes, wherever they are written, ask a question of their own, "Your note on <name> is not saved", one vendor at a time, and before some acts that are no move ([the words being written](../modules/vendor-notes.md#leaving-words-not-saved)).

Market Setup's plan asks on unload alone ([the plan's autosave](../modules/plan-autosave.md#the-queue)): an in-app move unmounts the view, whose flush sends the edit, and nothing cancels it.
A location's layout saves before an in-app move too, in its own route guards, registered before the question's ([its editor](../modules/floorplan-placement.md#the-editor)): so the question ("This layout's last changes are not saved. Leaving drops them.") is asked in the app only when that save failed or was refused, and on unload whenever a change is unsaved.

## How it is enforced

- [`aSignOutAsksAboutANote.test.ts`](../../../front-end/src/__tests__/aSignOutAsksAboutANote.test.ts) holds signing out and an ended session to it from the app bar, on a screen the open market holds, as Market Setup holds the review card.
- [`useUnsavedWork.test.ts`](../../../front-end/src/__tests__/useUnsavedWork.test.ts) drives the guards through a real router and `RouterView` with the dialog beside it: the question on a move to another route and to another path of the same route, Stay, Escape, the close and the scrim staying, Leave going, no question on a query or hash change, a move to `login`, nothing unsaved or `inApp: false`; `beforeunload` prevented only while unsaved and never once the screen is gone; and one question at a time.
  It drives a screen's own question the same way: its buttons and focus, each way of staying, "Save it" landing, held and refused, the drop, the words, the sentence and `save` read while open, a second question opening on Stay, a question going with its screen, and `leaves`.
  A move held by its question comes back to a case boxed in an object, since an async function that returned the move's promise would wait for it, and so for the answer.
- [`planAutosave.test.ts`](../../../front-end/src/__tests__/planAutosave.test.ts) holds Market Setup's `beforeunload` prevented only while an edit is unsaved, a failed save included, and [`the-plan-saves-one-at-a-time.spec.ts`](../../../front-end/e2e/the-plan-saves-one-at-a-time.spec.ts) the browser's question on a reload inside the pause.
- [`theImportAsksBeforeItDropsAMapping.test.ts`](../../../front-end/src/__tests__/theImportAsksBeforeItDropsAMapping.test.ts) reads the import's guards and `beforeunload` at each step: none on Upload, on the done step, while an import runs or after the import's own Back; the question on Map columns, on Preview, after a failed import and on a jump to another market's import; none on a move to `login`.
  [`the-import-asks-before-it-drops-a-mapping.spec.ts`](../../../front-end/e2e/the-import-asks-before-it-drops-a-mapping.spec.ts) walks it in a browser: a tab, "Cancel import", Back and the app bar asking, Stay keeping the mapping and the values settled, Leave going and writing nothing, the browser's question on a reload, and Upload, an import running and the done step leaving without a question.
- [`a-layout-saves-once.spec.ts`](../../../front-end/e2e/a-layout-saves-once.spec.ts) walks a location's layout in a browser: a table whose save failed, a move to another location asking "Leave without saving?" and Stay keeping it, nothing asked once Retry stored it, and a reload inside the save's wait asked by the browser and the change sent as the page goes.
- [`unsaved-questions-ask-first.spec.ts`](../../../front-end/e2e/unsaved-questions-ask-first.spec.ts) walks the form builder in a browser: the question on a tab with focus on Stay and `expectAccessible`, each way of staying and Leave, the steps and a saved form asking nothing, Back asking, the browser's own question on a reload, Sign out never stopping on it, the move refused, and "Ask this" saving only its choice.

- [`aNoteNotSavedIsAskedAbout.test.ts`](../../../front-end/src/__tests__/aNoteNotSavedIsAskedAbout.test.ts) holds vendor notes to it on One by one, in the drawer and on Attendance, and [`a-note-not-saved-is-asked-about.spec.ts`](../../../front-end/e2e/a-note-not-saved-is-asked-about.spec.ts) walks a phone's Back over the drawer, a card's key and "Save it", and "Sign out" in a browser.

## What breaks it

- A screen holding unsaved work with no `useUnsavedWork` call, or a hand-rolled `beforeunload` or route guard beside it.
- A second leave dialog, or the dialog mounted inside a screen that a Leave unmounts.
- A screen that calls the module's `askToLeave` rather than the `askFromThisScreen` that `useUnsavedWork()` returns, whose question can outlive it.
- An `unsaved` that reads true with nothing to lose, which asks about nothing on every move.

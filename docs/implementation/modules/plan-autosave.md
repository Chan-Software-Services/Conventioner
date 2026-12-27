---
layer: implementation
kind: module
describes:
  - front-end/src/components/market/PlanSaveStatus.vue
  - front-end/src/utils/useAutosave.ts
  - front-end/src/views/MarketSetupView.vue
sources:
  - E21/F02/S02
  - E26/F04/S01
  - E43/F01/S01
  - bug/25
  - bug/30
---

# The autosave of the plan, a layout, the review lists and the form tab

Market Setup's plan saves itself as it is edited ([planning the market](../../business/flows/planning.md)).
[`front-end/src/utils/useAutosave.ts`](../../../front-end/src/utils/useAutosave.ts) owns the order of the saves of one working copy, and knows nothing of markets.
It serves the plan, a location's layout ([its editor](floorplan-placement.md#the-editor)), the review lists saved a click at a time, and the form tab's saves, each giving it its own write; this node describes it through the plan, its first screen.
[`front-end/src/views/MarketSetupView.vue`](../../../front-end/src/views/MarketSetupView.vue) gives it the write (`PUT /markets/<id>/plan` with `setupObject`, `intakeMode` and `planRevision`), the same write as a keepalive request for the way out of the page, the re-read after it (the [market store](market-store.md)'s `refresh`), and who may write (`mayTake(market, MarketAction.ChangeSetup)`).

## The queue

**The state is one phase, moved only by one table** ([ADR 0033](../../adr/0033-an-autosave-is-one-transition-table.md)).
The phases are `clean` (nothing unsaved and nothing out, with `saved` while "Plan saved" shows), `pausing` (an edit waits for its pause), `held` (an edit waits for the hold to end), `sending` (a save is out), `failed` and `refused`.
A `sending` phase says what follows the save out (`after`: `none`, no edit since it went; `pausing`, an edit since, its pause running; `wanted`, an edit since, whose pause ended or which the hold keeps), `drop`, set once the person may no longer write, so its answer drops everything, and `forgotten`, set once the screen forgot the copy that save carries (it took the server's, or rolled back a write made while nothing else was unsaved), so its answer speaks for no copy the screen holds.
The hold is a flag beside the phase, not a phase, since the Pricing card's hold outlives a failure, a refusal and a dropped edit; `held` is an edit waiting for it.
`transition(state, event)` is a pure function answering the next state and whether to start a save; for a pair not in the table it answers the same state object and no send, so a pair nobody designed changes nothing.
An edit during a pause therefore answers a new `pausing` state rather than the same one, which is what makes the composable start the pause again.
The status, its sentence and `unsaved` are read from the phase (`statusOf`, `messageOf`, `unsavedIn`), never stored beside it; the sentence also reads whether the screen keeps its copy on a refusal.
The composable around the table holds the state, the save out's promise, the pause and the 2 s timer of "Plan saved", and feeds it events: it runs the pause a state asks for, starts a save when the step says so, and asks who may write at each save's answer and where a send would go, feeding `lost` when the person no longer may.

In the table, `H` is the hold on, `-` a pair not in the table, and "send" starts a save of the working copy as it stands:

| From    | edit                                                                                               | pauseEnds             | ok                                                                                                                                                                                                                                                             | failed                                                                                                | refused                                                      | lost                            | holdOn                          | holdOff                            | flush                       | forget                                  | savedEnds                     |
| ------- | -------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------- | ------------------------------- | ---------------------------------- | --------------------------- | --------------------------------------- | ----------------------------- |
| clean   | pausing (H: held)                                                                                  | -                     | -                                                                                                                                                                                                                                                              | -                                                                                                     | -                                                            | -                               | clean, H                        | clean, no H                        | -                           | -                                       | clean, not saved (when saved) |
| pausing | pausing, pause restarts                                                                            | sending, send         | -                                                                                                                                                                                                                                                              | -                                                                                                     | -                                                            | clean                           | held, H                         | -                                  | sending, send               | clean                                   | -                             |
| held    | -                                                                                                  | -                     | -                                                                                                                                                                                                                                                              | -                                                                                                     | -                                                            | clean                           | -                               | pausing, no H                      | sending, send (H stays)     | clean                                   | -                             |
| sending | after none or pausing: sending, after pausing, pause restarts (H: after wanted); wanted or drop: - | after pausing: wanted | forgotten: clean, not saved, when drop or after none; pausing: pausing, its pause runs on; wanted: sending, send (H: held). Else drop: clean (saved when after none); none: clean, saved; pausing: pausing, its pause runs on; wanted: sending, send (H: held) | forgotten: as ok's. Else drop: clean; none: failed; pausing: pausing; wanted: sending, send (H: held) | forgotten: as ok's. Else refused, kept when keep and no drop | drop set (- when set)           | H, after pausing becomes wanted | no H, after wanted becomes pausing | after pausing: wanted       | forgotten, after none (- when it is so) | -                             |
| failed  | pausing (H: held)                                                                                  | -                     | -                                                                                                                                                                                                                                                              | -                                                                                                     | -                                                            | clean                           | failed, H                       | failed, no H                       | sending, send               | clean                                   | -                             |
| refused | pausing (H: held)                                                                                  | -                     | -                                                                                                                                                                                                                                                              | -                                                                                                     | -                                                            | kept: refused, not kept; else - | refused, H                      | refused, no H                      | kept: sending, send; else - | clean                                   | -                             |

**One save is out at a time.**
An edit starts a 600 ms pause; when it ends with no save out, the working copy is sent as it stands at that moment.
The pause is there because a plan card reports a keystroke in a text field, a section's name for one, as an edit.
A pause that ends while a save is out marks a save as wanted, and when the save out answers, the wanted save goes at once with the working copy as it then stands.
An edit whose pause is still running when the answer comes is sent by its pause.
The plan used to send a save at every pause whether or not one was out, and answers are not promised in order: a slow first save reaching the server last stored the older plan, and its re-read put that plan back on screen beside "Plan saved" (T271, `the-plan-saves-one-at-a-time.spec.ts`).

**`unsaved` is read from the phase**: true while an edit waits (`pausing`, `held`), a save is out, or a failure keeps the edits, and after a refusal only when the screen keeps its copy.
The status is `saving` only while a save is out, and `saved` ("Plan saved") only when an answer leaves no edit unsaved, for 2 s; the next edit hides it.
An answer that leaves an edit unsaved with no save sent after it (the edit's pause still running, or the plan held) sets the status back to `idle`, as an edit waiting before any save is; it used to leave "Saving…" with nothing out, for good once the screen dropped that edit (T271 round 2).
A wanted save is sent before the re-read of the answer that freed it, so that re-read lands while an edit is unsaved, and the view ignores it.

**A refusal and a failure are told apart** by the answer's status, in one function, `isRefusal`: an answer from 400 to 499 other than 401, 408 and 429 is the server saying no, and anything else (no answer, a 401, 408, 429 or 5xx) is the save not getting through.
A refusal would be refused again, so what it carried is dropped, unless the screen keeps its copy; a failure may go through next time, so its edits are kept for the next send.
The plan's write refuses with a 400 (an invalid plan, a price, the intake mode after draft, the setup settled on leaving draft, the rules settled), a 403 (archived, the person's role) or the 409 "market changed" (the copy came from an older revision: another tab or person saved first, or the market moved under the save, [the plan's revision](market-write.md#the-plans-revision)).

**A refusal drops every edit made so far** and takes the server's plan back: the plan is written whole, so every later edit builds on the refused one, and none of them is kept.
The status is `refused`, and the line (`market-setup-plan-refused`, in the error's red, with no Retry) says the server's sentence and then "The plan is back as it was last saved."
The next edit hides it, since the plan on screen is then no longer the one last saved.
A sentence the server left without a full stop ("Market not found", from a market deleted in another tab) is given one, so the two read as two sentences.
The view's `afterRefusal` re-reads the market and then adopts it itself, so the server's plan comes back even when the re-read failed or handed back the market the page already had, which leaves the market watch silent.
A screen that keeps its copy instead says so with `keepOnRefusal` (a location's layout, [its editor](floorplan-placement.md#the-editor)): the edits stay unsaved, the sentence (`message`) is the refusal's alone, also when the person may no longer write and the edits are dropped (the layout then shows no save line at all), the next edit, Retry or a flush (leaving the page's among them) sends the copy again, and `forget` drops what was unsaved once that screen takes the server's copy; the plan does not set it.
A location's layout keeps its copy because a save refused as "This layout changed elsewhere" is answered by Reload, when the person chooses; after any other refusal the next edit takes the refused save's line down, since it is not true of the new edit.
Such a screen's line never adds "The plan is back as it was last saved.", even once the copy is dropped, since it takes the server's copy back by its own re-read, not by the refusal.
`forget` drops the line that spoke of the edits with them, and leaves a save out to answer; the layout's editor calls it when it takes the server's layout in place of its own (its Reload, or another location's layout) and when it rolls back a refused write that was the only unsaved change.
A save out at a `forget` is of a copy the screen no longer holds (`forgotten`): whether it lands, fails or is refused, no line says so, "Plan saved" does not show, `afterRefusal` is not run, nothing of it stays unsaved, and a flush that waited for it is not stopped by its sentence.
An edit made after the `forget` is of the copy the screen took: it is sent by its pause, or at that answer when its pause has ended, as after any save that landed.
Before T1053 the answer was read as the new copy's: a failure or a refusal put its line and Retry beside the server's layout, kept that layout as unsaved, and a refusal as stale asked for a Reload of the layout just reloaded (`theAutosaveIsOneTransitionTable.test.ts`, `theLayoutPageKeepsOnlyWhatCanLand.test.ts`).
An edit made while the refused save was out is kept with the copy, but its pause no longer sends it: before T420 that pause sent the refused copy again on its own, which only took the line through "Saving…" and which the server refused again for a stale layout or a lost right to write; a move or undo made while the refused save was out may make the copy one the server takes, and it now waits for the next edit, Retry or leaving the page (`theLayoutPageKeepsOnlyWhatCanLand.test.ts`).
Nothing is unsaved after it, so later re-reads reach the screen again; until T271 a refused save left the page skipping every re-read, the refused plan on screen until a reload.

**A failure keeps the edits unsaved** and shows its sentence (`market-setup-plan-save-error`): the app's offline sentence for no answer, the server-fault sentence for a 5xx, and "The plan was not saved." for a failure with no sentence of its own.
A "Retry" button beside it (`market-setup-plan-retry-button`, `retry`) sends the whole working copy again; so do the next edit and a flush, and nothing retries on a timer.
The next edit hides the failed line, as it hides a refused one: that edit is sent within its pause, with every edit the failed save carried, and the line comes back if that save fails too (T420; the line used to stand through the edit's pause).
A failure of a save with an edit behind it sends a wanted edit at once, and lets a running pause run on, so the line shows only when nothing is left to send.
A 401 also ends the session through the app's interceptor.

**A person who may not write sends nothing, and their edits are not fed to the table**, so nothing stays unsaved for them and the server's re-reads still reach their screen (bug 30: a plan that cannot change is never sent).
An edit counted while they could write, which comes to be sent after a re-read says they no longer can (another person archived the market or took their role), is dropped as a refusal drops it, by the pause, the answer of the save out or a flush, and a failed line goes with it, since Retry could never send it.
The answer of a save asks who may write before it is stepped, whether or not a send would follow, so an edit the hold keeps behind that save is dropped then, not left waiting for the hold to end.
The view's market watch takes such a re-read even with the edit unsaved, so the screen shows the plan as the server holds it; the edit used to stay unsaved for good, the page skipping every later re-read and the browser asking at every reload (T271 review).
That watch also calls `forgetUnsendable`, for an edit no send is coming for: one a failed save left, whose failed line and Retry stood beside the server's plan, or one the hold keeps; with a save out it waits, and that save's answer drops what is still unsaved (T271 re-review).

**The hold** (`hold`): the Pricing card holds the autosave while a price or the half table's share shows text that is not a value, or a group's name is missing or another's ([a price follows the table](../../business/rules/a-price-follows-the-table.md), E43/F01/S01), so "Plan saved" never stands beside text that was not kept.
While held no pause runs; an edit made meanwhile, or a save wanted when an answer finds the plan held, waits, and is sent a pause after the hold ends.
A failed or refused line stays under the hold, since the plan is still not saved, and the hold ending sends nothing for a failure: only the next edit, Retry or a flush does.

**The flush** (`flush`) stops the pause, waits for a save out, and sends while anything is unsaved, a held edit as kept: the working copy holds the value from before the text that is not one.
It answers null once the server holds the last edit, or the sentence of the failure or refusal that stopped it, a save out it waited for included (a refusal's own sentence, without "The plan is back as it was last saved."); with nothing unsaved it answers null at once, sending nothing.
Market Setup flushes before a phase move (the frame's `beforeTransition`), before Allocate tables, before the start from a CSV and before a location's layout opens (`openLayout`), and each stops on a sentence:
the move posts nothing and the [phase rail](phase-rail.md) says "The market did not move, because the plan did not save. " and the sentence; [Allocate tables](../../business/flows/assignment-and-result.md#j3-allocate-tables) posts no run, and its error says "The tables were not allocated, because the plan did not save. " and the sentence; the start from a CSV and the layout's opening stay on the plan, whose status line says why.
Each of the four works on the plan as the server holds it: the server's phase guards, which would judge a move pressed inside an edit's pause against the plan as it stood before that edit; the run; the start's proposal, which reads the plan's dates and tiers; and the layout, whose location, just added or renamed, must be the server's when the layout starts (T257).
Before that, as it is pressed and before any of its dialogs opens, a phase move refuses while the form tab reports questions not yet saved (the frame's `refuseMove`), and sends nothing of the plan ([building the application form](../../business/flows/form-tab.md#leaving-with-questions-not-yet-saved)).
The intake mode is saved at once, an edit and a flush, so it goes through the same queue.
Allocate tables sends the plan only when an edit is unsaved: the server already holds the working copy otherwise.

**Two options serve screens that save a click at a time.**
`delay: 0` is no pause: an edit ends its pause in the same call, so it is sent at once, or, while a save is out, marks a save wanted, which goes when that save answers with the copy as it then stands; nothing passes 0 for the plan or a layout.
`takesBackOnFailure` (default false) reads every answer that is not ok as a refusal, for a screen with no Retry: `afterRefusal` runs with the sentence, the screen takes the server's copy back, and nothing is kept for a button the screen does not have; with `keepOnRefusal` the copy is kept as on a refusal.

**Leaving the view flushes without waiting**, on the view's unmount, and a save out when it unmounts still sends a later edit once it answers; when that save fails or is refused, the flush stops there and the later edit is not sent.

**Leaving the page tries once more, on `pagehide`** (a reload, a closed tab, a link out of the app), since none of these unmounts the view and an edit still in its pause was lost (T271).
It calls the view's `sendOnUnload` when an edit is unsaved and no save is out (in its pause, held by the Pricing card, or after a failure), and when a save is out and a later edit is not in it: the save out was sent first and most likely lands first, and waiting would lose the later edit for sure.
With a save out carrying every edit it sends nothing, and leaves that save to land.
`sendOnUnload` is a `fetch` `PUT` of the plan with `keepalive: true` and `credentials: 'include'`, since axios's browser adapter is XHR, which has no `keepalive`; it answers false when `fetch` throws (a body over the browser's 64 KiB keepalive limit does), and its answer is never read.
The try changes nothing of the autosave's own state: a page the browser keeps and shows again (its back-forward cache) still counts the edit unsaved, and sends it as it would have.

**The try is a best effort, and the browser's question is the guard.**
The view calls [`useUnsavedWork`](../conventions/unsaved-work-asks-before-it-is-dropped.md) with `inApp: false`, so a reload or a close asks in the browser's words while `unsaved` is true, and an in-app move asks nothing, since the unmount's flush sends the edit and an in-app move does not cancel it.
On a stack the keepalive write reaches the back end through the front end's `/api` proxy, on the page's own origin, which is where it is proven (`the-plan-saves-one-at-a-time.spec.ts`).
Production calls `https://api.conventioner.io` from `https://conventioner.io`, so the `PUT` needs a CORS preflight, and whether every browser sends a keepalive request that needs one is not settled by any source found: that path is unproven.

## The view's side

**The status line** is [`PlanSaveStatus.vue`](../../../front-end/src/components/market/PlanSaveStatus.vue), at the foot of the plan tab: "Saving…", "Plan saved", the failed line with Retry, or the refused line.
The refused line is set `text-wrap: pretty`, which asks the browser not to leave its last word alone, since the server's sentence runs to several lines.
There it is inset `--space-6` from the card's right and bottom edges (`.plan-actions`), the inset the plan's cards keep ([the design language](../../design-system.md#layout)): with no inset, "Plan saved" touched both edges of the card's bottom-right corner (E26 re-walk).
A screen reader is told "Saving…" and "Plan saved" by a polite live region the status line always draws, unseen, whose words change with the status; the failed and refused lines are alerts, so the region says nothing for them and each is said once (`aSaveIsSaidToAScreenReader.test.ts`).
On Settings, where the assignment rules ride in the plan, the failed and refused lines show too, through `MarketAssignmentTab`'s `planStatus` slot, above the allocation's own error, and in a row of their own when there is no allocation to offer.

**The working copy** is `setupObject` and `planIntakeMode`, taken from the market when it arrives and again whenever a re-read lands while nothing is `unsaved`, or while the person may no longer change the plan (`adoptPlan`).
`adoptPlan` replaces the working copy and does not merge into it: a key of `setupObject` that the market's plan lacks is deleted, so the next save does not write back a key the server no longer holds.

**The echo rule** (`serverPlan`, bug 25): the plan cards deep-watch the working copy and report every change to it, the page's own adoption of a re-read included, so a report that leaves the plan as the server sent it, while nothing is unsaved, is not an edit.
Without it one edit saved every 625 ms until the page was left (`plan-saves-once.spec.ts`).
`MarketSetupView.vue` does not watch the working copy, so a card's edit starts a save through the `update:setupObject` it emits (`handleUpdateSetupObject`), whether or not the card changed the working copy in place, and an edit that is not reported starts none.

**The revision** (`planRevision`, ADR 0024): the working copy's revision, taken with it from the market (`adoptPlan`, a market that never stored one reading as 0), sent with every save, the keepalive write's included, and replaced by the one each save answers, before the answer frees a wanted save.
The saves go one at a time, so each carries the revision the last one answered, and a page's own second save is never refused for its first; a save refused as the market changed drops the edits as every refusal does, and the page takes the store's plan and its revision, with the server's sentence on the refused line.
Allocate tables' flush of the plan before a run and a phase move's go through the same queue, so they send it too.
The keepalive write carries the revision the working copy came from, so an edit made while a save is out, with the page then going before that save answers, is refused when it arrives after it, and the save that was out is what the server keeps: that edit is lost, after the browser's question.
The keepalive never guesses the revision the save out will answer, since a save out refused over another person's save would then let the keepalive land over that person's plan unseen.

**The saves write to the market the working copy was taken from** (`planMarket`), never the store's market at the time of the write.
A save sent on leaving, or after a save out answers, can run once the store holds the next page's market, or none while it reads it, since a route's new view sets up before the old one's unmount hooks run.

`planAutosave.test.ts` mounts the view shallow and keeps the frame, the plan tab, the settings tab and the status line real, with a setting container that draws its slots, since a stub would draw neither the cards that report an edit nor the lines that say a save failed or was refused.
It unmounts each view after its test (`enableAutoUnmount`), since the autosave's `pagehide` listener and the `beforeunload` listener of the browser's question are on the window, where a view left mounted would answer the next test's events.

## Why

An organizer is told the plan is saved, and moves on: a "Plan saved" beside a plan the server does not hold is how an edit is lost with no word.
The plan saves itself and has no Save button: the wizard's Back and Next were once the only routine writes of the plan to the server, and they went with its paging (E10/F02/S01), which left no step to press a Save on, so the status line is what shows the write (E09/F03/S05).
The plan is the market's setup, which settles on leaving Draft ([planning the market](../../business/flows/planning.md#e7-edit-the-plan-after-draft)), so a date that silently did not save becomes a market that runs without it.

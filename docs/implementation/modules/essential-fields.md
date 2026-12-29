---
layer: implementation
kind: module
describes:
  - back-end/application_write.py#_asks_nothing
  - back-end/essential_fields.py
  - back-end/guards.py#FormHasFieldsGuard
  - front-end/src/assets/types/datatypes.ts#ApplicationForm
  - front-end/src/assets/types/datatypes.ts#EssentialFormOptions
  - front-end/src/assets/types/datatypes.ts#FormField
  - front-end/src/components/application/EssentialApplicationFields.vue
  - front-end/src/components/application/RankedChoiceInput.vue
  - front-end/src/utils/applicationForm.ts#applicationFormError
  - front-end/src/utils/applicationForm.ts#applicationFormRefusal
  - front-end/src/utils/essentialFields.ts
  - front-end/src/utils/planGate.ts
sources:
  - wayfinding/readable-journey/02
  - wayfinding/v0-1-0/map
  - wayfinding/v0-1-0/01
  - wayfinding/real-market-readiness/03
  - wayfinding/the-order-of-the-work/01
  - wayfinding/the-order-of-the-work/04
  - wayfinding/the-order-of-the-work/map
  - E01
  - E01/F06
  - E13/F01/S01
  - E19/F01/S02
  - E19/F02/S01
  - E27/F01/S01
  - E31/F04
  - E18
  - E19
  - E41/F01/S01
  - E41/F01/S02
  - E38/F03/S01
---

# Essential fields

The essential questions are the ones every application form asks whatever else the organizer builds, because the solver reads their answers.
[`back-end/essential_fields.py`](../../../back-end/essential_fields.py) is the single owner of that contract: the reserved `essential_*` answer keys in `Application.form_data`, what each question offers, the validation of an applicant's answers, and the freeze.
[`front-end/src/utils/essentialFields.ts`](../../../front-end/src/utils/essentialFields.ts) is its front-end mirror (the keys, the labels, the offering, the answer rows a reviewer reads) and must stay in step with it; the market's history reads a vendor's recorded answers through it too (`answerLabel`, `answerReading`, `inFormOrder`), so they read as the Application tab does.
Why the set is exactly what it is: [essential fields are exactly what the solver reads](../../adr/0001-essential-fields-are-the-solver-contract.md).

## The questions

`ESSENTIAL_QUESTIONS` lists the eleven in the order the form asks them: full name, preferred name, business name, available dates, number of dates wanted, table choice, table-share partner, tier preference, section preference, table-type preference, and the vendor's request.
The request stands last because it is about the day, not about which table.
The import lists its targets in that order and the CSV proposal its unanswered questions, so neither drifts from the form.

- **Asked** is `asked_essential_keys(options)`, the one statement of which questions an offering asks: the name, preferred name, business name and request always; the dates, the number wanted, the table choice and the partner when the plan has dates; the tiers when it has tiers; a ranking only over two or more options (`asks_ranking`), since a list of one has one order.
  The applicant validator, the solver's input translation ([the assignment solver](assignment-solver.md)), the import and the automatic rejections all read it, so the solver can never reject answers the form has just accepted.
- **Required** is `REQUIRED_ESSENTIAL_KEYS`, every essential question but the preferred name, the business name, the partner and the request, and only when asked ([an incomplete application refuses the run](../../business/rules/an-incomplete-application-refuses-the-run.md)); an import may leave the number of dates unanswered ([what an import may leave unasked](../../business/rules/what-an-import-may-leave-unasked.md)).
- **Length**: each text answer (the names, the request and the table-share words) is refused past 10,000 characters after it is trimmed, with `'<label>' can be at most 10,000 characters.`, by `answer_refusal` at the end of its step, so the applicant's save, an organizer's update and an import row's reasons share it ([usage limits](usage-limits.md)).
- **Solver-relevant** is `SOLVER_RELEVANT_KEYS`, the answers the solver reads; what any changed answer does to a verdict is the review state's, whichever answer it is ([the transition table](../data/application-document.md#the-transition-table)), and a reformatted answer is no change.
- **Updated by an organizer** ([an update of a vendor's answer](../../business/rules/an-update-is-kept-beside-the-vendors-answer.md)) through `validated_essential_update`, which runs the form's own steps over the update and the answers it leaves, judges only the steps the update touches, and returns the stored answers each updated question writes (`UPDATABLE_ESSENTIAL_QUESTIONS`: the table-share words write the addresses read out of them too).
  A question whose stored answers meet `SOLVER_RELEVANT_KEYS` also asks the row "Update info the assignment or price reads", an Admin's by default; the solver and the other readers read the update through `effective_answers`.
  The dialog asks them with the applicant's own component ([`EssentialApplicationFields.vue`](../../../front-end/src/components/application/EssentialApplicationFields.vue), its `locked` questions read-only and its `after` slot under each), on the offering `marketEssentialOptions` in `essentialFields.ts` mirrors from `effective_essential_options_for_market`.
  The day grid, which answers the dates and the tiers together, is one question to both: `TIER_PREFERENCE_KEY` in `locked` locks it, and its `after` slot is named by that key.
  The dialog passes `tableShareAcceptsWords`, which makes the table-share field a `text` input, since the dialog shows the vendor's own words there and an `email` input refuses to submit them; the applicant's form keeps the `email` input.
  It passes `maxDatesOptional` where an empty number of dates is accepted ([who may](../../business/rules/an-update-is-kept-beside-the-vendors-answer.md#who-may)), which takes the required mark off that question.
  A `locked` question is drawn in the `.field` primitive's one disabled state, as the dialog draws the market's own locked questions: its choice rows and its ranking ([`RankedChoiceInput.vue`](../../../front-end/src/components/application/RankedChoiceInput.vue)'s `locked`) beige with muted ink and a `not-allowed` cursor, the chosen row and the ranks marked by a line, where the applicant's are marked in `--mark`: the chosen row's edge, on white, and the ranks' numbers.
  A locked ranking draws no arrows, so it has no "Use the arrows ..." line above it either.
  `disabled`, which the Form preview passes, takes every input away and keeps the applicant's look and words, the arrows' line included, since the preview shows what a vendor sees; only `locked` changes the look ([`aLockedEssentialLooksLocked.test.ts`](../../../front-end/src/__tests__/aLockedEssentialLooksLocked.test.ts)).
  `compact`, which the Form preview alone passes, draws each typed field (the names, the number of dates and the table-share address) at the compact control's height, as the organizer's own questions under them, so every typed field of the preview is one height; the applicant's form and Update info keep the standard height, and the request's text area its own (the same test, T1028).
- **Switched off** is `unaskedEssentials` on the form: a market may declare the two rankings and the request unasked (`UNASKABLE_ESSENTIAL_KEYS`), and nothing else, since a ranking is a preference the solver never filters on and the solver never reads the request, while a default for a date, a tier or a table choice would answer for the vendor.

**Table type is stubbed to one type** (`STUB_TABLE_TYPE`, "Standard") in every market, whatever its `setupObject.tableTypes`, so the table-type ranking is never asked.
A table's type belongs to the table, not its section, so only a layout can describe it: the market's types now live in `setupObject.tableTypes` and each layout's table names one ([the layout](floorplan-placement.md)), but the form and the solver do not read them yet, and a follow-up makes them.
The stub is a decision, not a gap: the key, its validation and its mirror stay, only a real offering is missing.
A snapshot frozen before the stub is read as it stands (`essential_options_from_snapshot`), so it may hold more than one table type, and then its applicants are still asked to rank them.

**Dates and tiers are stored in one shape** however the form asked: `reconciled_dates_and_tiers` turns a per-date grid (the dates named are the dates available) or one flat list of tiers (those tiers on every available date) into a per-date tier answer and a list of dates.
It is the back end's one statement of that conversion, which the import calls (`csv_import.py` calls it rather than widening rows itself).
The form converts through the front-end mirror, `reconciledDatesAndTiers`, which must give the same shape, since the back end's validator and the solver read only that one.
The applicant form asks the two as one grid, a row per market date with its tiers and "Not available" (`EssentialApplicationFields.vue`), as a real Google Form does; with no tiers it asks the dates alone.
Asked as two questions, the tiers would wait on the dates, an order the applicant has to find, and the two answers could disagree.
With no tiers `setAvailable` writes each ticked day into the tier answer's per-date shape with no tier under it, beside the list of dates, so the form writes one shape either way.

**A ranking is put in order with up and down buttons, not by dragging** ([`RankedChoiceInput.vue`](../../../front-end/src/components/application/RankedChoiceInput.vue)): a drag shows no affordance on a phone, where a numbered list with arrows and "1st choice" explains itself.
A ranking is total, so the applicant only reorders: the `options` watch in `EssentialApplicationFields.vue` writes the plan's order as the answer of each ranking the form asks and has no answer to, as soon as it has the offering.
A `disabled` or `locked` ranking is never written that way; it is drawn from the answer it is given, else in the plan's order, and [`FormPreview.vue`](../../../front-end/src/components/application/FormPreview.vue) hands the preview the plan's order as its answers (`essentialPreviewData`).

**The name to call a vendor** is `display_name`: their preferred name, else their full name.
`VendorIdentity.vue` shows the name it is handed; the review card alone shows both, labelled, since deciding about a person is not scanning a list.
`applicantName` in `essentialFields.ts` is the same rule read from an application's answers, for a screen that holds the answers rather than the served names: the All view's rows and the import preview's.
The Vendors page and its drawer read it too, so a refused placement read still names every vendor, the served name winning where the server has one (T123).
The preferred name is asked of everyone, after the full name, and is never required, never solver-relevant and never switched off.
What every screen does with the name is [a vendor is called by their chosen name](../../business/rules/a-vendor-is-called-by-their-chosen-name.md).

**The business name is the name a vendor trades under**, asked of everyone right after the preferred name, and never required, never solver-relevant and never switched off ([ADR 0042](../../adr/0042-every-form-asks-a-built-in-business-name.md)).
It is never the name a vendor is called by: `display_name` does not read it.
**It is stored only when given, the one essential answer that is**: its step (`_store_business_name`) stores the answer stripped when it gives a business name, and no key at all when it is blank, missing or a none word, where the preferred name and the request store `""`.
An answer that is exactly a none word, in any capitals (`NONE_WORDS`, "N/A", "none" and the rest, the set the import reads a per-day grid's empty cell against), is no business name, stored as a blank is (`given_business_name`, T502): an organizer's update to one is `""`, and "N/A Studios" is a name.
An applicant's save and an import compare the whole stored `form_data` ([the transition table](../data/application-document.md#the-transition-table)), so a key every save wrote empty would make each application stored before the question read as changed, and send a person's verdict back to open on an unchanged file.
`business_name(form_data)`, and `businessName(formData)` in the mirror, read it as the stripped text, or `""` for an absent key, a blank one or a value that is not text; the door, the drawer, the export, the public map and the review search go through them.
The form's own field does not: `businessNameAnswer` in `EssentialApplicationFields.vue` shows the answer as it is held, untrimmed, since a field bound to the stripped text eats a space typed between two words as it is typed.
An organizer's update of it left blank, or to a none word, is the exception to "as the form stores them": `validated_essential_update` returns `""`, the update standing over the vendor's answer, since no key cannot say the organizer removed it, and `update_vendor_info` reads a blank one over a vendor who gave none as their own answer, which takes any update away.
The search on the results finds a vendor by it (`vendor_search_terms_for_market`), the review's find field too (`findsApplication`), and the vendors' export offers it as a column ([exporting vendors](../../business/flows/vendors.md)).
`back-end/tests/test_the_built_in_business_name.py` and `front-end/src/__tests__/theBuiltInBusinessName.test.ts` pin it.
The front-end test writes the back end's key and label out, so a mirror that drifts from them fails it.

A market that cannot ask a ranking, because its intake cannot answer it, declares it unasked (`unaskable_essential_error` enforces on write that only a ranking, or the request, may be): a ranking is a soft preference the solver never filters on, so a uniform default changes nothing but the tie-break, whereas a default for dates, tiers or table choice would invent a commitment the applicant never made.
`unaskedEssentials` is the organizer's and durable, unlike the offering, which is derived or frozen, so a declaration stored there would be lost.

## The offering, and the freeze

**The offering is the market plan, never a list of its own**: dates from `setupObject.marketDates`, sections from `setupObject.sections`, tiers from `setupObject.tiers`, and table types from the stub (`essential_options_from_setup`, mirrored by `essentialOptionsFromSetup`).

**It follows the plan live until the first accepted answer, then freezes.**
The first applicant save or imported row writes the offering it was validated against onto `applicationForm.essentialOptions` (camelCase, server-owned like `publishedAt`; no client payload can write it), before the answer itself is stored, so no answer ever lands against an unfrozen offering.
Every later read serves that snapshot (`effective_essential_options`), so no plan edit reaches the form afterwards, and there is deliberately no refresh path.
The freeze is one conditional update, first writer wins (`freeze_and_effective_essential_options`); a save that loses the race re-validates against the snapshot that won.
A stored application's `form_data` takes the custom answers first and the essential answers last, so no custom answer can shadow an essential one.
The form save never writes the snapshot: it sets the questions and the unasked essentials alone and holds `essentialOptions` as it read it, so a save crossing the first answer is refused rather than erasing the offering ([the form's revision](market-write.md#the-forms-revision)); a first save on a market with no form writes it with `essentialOptions: null`, so the freeze filter matches null-or-missing (`None` in a Mongo filter), never `$exists`.
The plan itself settles earlier still, on leaving draft.
The camelCase plan in `test_essential_fields.py` (`SETUP_CAMEL`) holds more than the offering reads, since the organizer's form endpoint (`get_application_form`) parses the whole market, and a thinner plan would not load.

## A form is custom fields plus asked essentials

**Either half alone is a form.**
Every layer that asks "does this market have a form?" counts the essential questions as well as the custom fields: `FormHasFieldsGuard` in [`back-end/guards.py`](../../../back-end/guards.py), which keeps a market from leaving draft on either intake path, and `_asks_nothing` in [`back-end/application_write.py`](../../../back-end/application_write.py), which refuses an application to a market that asks nothing.
When `_asks_nothing` counted custom fields alone, a market could open applications and then refuse every application it received, by import and by applicant alike.
Both read `plan_derived_asked_keys`, the asked questions less the name, preferred name, business name and request: those are asked unconditionally, so counting them would leave both unable to say no, and a market whose plan offers nothing to apply for is still refused.
The applicant's form reads its front-end mirror, `planDerivedAskedKeys`, so a market asking the essential questions alone offers its form and its Save; it once told vendors it had no form.
Market Setup's note under the plan (`plan-form-gate`) asks the same of the plan alone, before the organizer tries ([`planGate.ts`](../../../front-end/src/utils/planGate.ts)); like the server it counts neither the name, which is always asked, nor a custom field, or it could not say no.
A custom question counts as answered by its own type's test (`_is_answered`), never by being present in the body: an unticked mandatory consent checkbox arrives as `False` and an untouched mandatory multi-select as `[]`, both non-null, non-blank values that a null-or-blank test would wave through.
An empty list of custom fields is no error in `validate_application_answers`, since a market whose form is exactly the essential questions asks no custom question; whether the market asks anything at all is `_asks_nothing`'s question, since only it sees both halves.
`_normalized_application_form` stores a form with no custom fields ([the market document](../data/market-document.md#the-fields-that-matter)).
The form builder holds Save with a sentence of its own, guidance and not an error (`applicationFormHint` in [`applicationForm.ts`](../../../front-end/src/utils/applicationForm.ts)), while an added field is still empty, or while there is no custom field and the stored form has none either, though the form is still a form: with the last stored custom field removed it gives no sentence, so that removal can be saved.
Save is otherwise held only by an error that says why, or while a save is out.
The applicant's page checks before it sends them that every required question is answered, a select with an option it still offers (`formValidationErrors`); the back end's `form_data_errors` judges the rest.

## The reserved prefix

**A custom field's key may not start with `essential_`**: the essential answers live beside the custom ones in `form_data`, and a custom field that shadowed one would corrupt what the solver reads.
The server refuses it in `_normalized_application_form` ([`back-end/api/markets.py`](../../../back-end/api/markets.py)) before anything is written, which the amendment's dialog relies on, and the form builder says so first in `applicationFormError`, by `applicationFormRefusal` ([`front-end/src/utils/applicationForm.ts`](../../../front-end/src/utils/applicationForm.ts)), through `fieldKeyError`, which the amendment's dialog asks too.
The same check refuses the import's own targets as keys (`applicant_email`, `submitted_at`, `sheet_note`), each named with what the import reads it as ([the market document](../data/market-document.md#the-fields-that-matter)).

The front end declares `FormField`, `EssentialFormOptions` and `ApplicationForm` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

## What the module's constants and checks keep

The code holds no comment saying so, so each rule that its keys, lists and validation steps keep is here.

- **The full name is one field, never a first and a last name** (`FULL_NAME_KEY`): an organizer's own export holds whole names in both its legal-name and preferred-name columns, so a required first-name field would receive "Ana Rivera" for every row, and splitting on whitespace is a guess that is wrong on every "van der Berg", "Maria del Carmen" and mononym; identity is the one answer where being confidently wrong is worse than being incomplete.
  The name is asked with no condition, as the preferred name, the business name and the request are: every other question is gated on the plan offering something to answer about, and a market with no dates, no tiers and no sections still needs to know who is applying.
  `essentialFullName.test.ts` holds `FULL_NAME_KEY` and `FULL_NAME_LABEL` to literals, the back end's strings, so a front-end change that drifts from them fails it: under a differing key the server refuses a form the applicant filled in.
- **The preferred name is what a vendor is called, as against the legal one**, which is not a trading name (that is the business name, above): it is essential but not required, asked unconditionally after the full name, because identity does not depend on the plan.
- **`NONE_WORDS` is the one set of answers that mean none**: a per-day grid's cell for "not on this day" and a business name that is no business name, compared lowercased and stripped, and `csv_import` reads it from here.
- **`essential_table_share_answer` is the applicant's own words and `essential_table_share_also` the further addresses**: the question asks for an exact address and real answers wrap one in a sentence, so the address the solver pairs on is read out into `essential_table_share_email` and the words stay for the organizer; no import column or form field targets the words, since they are not a question of their own.
  Which of several addresses is the partner depends on who applied, so the pairing chooses, the first that belongs to an applicant ([table-share pairing](../../business/rules/table-share-pairing.md)).
  The pattern that finds an address in a sentence requires the domain to end in a label, so the full stop that ends "share with ana@example.com." is not part of it; an application written before the words were kept holds its answer, as typed, in the address field until the migration has run, which `answered_table_share` reads.
  Addresses are lowercased because applicant addresses are stored lowercased at import and the pairing compares the two.
- **`REQUEST_KEY` is what the vendor needs beyond their table, in their own words** (an extra chair, an outlet): asked of everyone unless the organizer switches it off, never required, never read by the solver, and kept apart from the organizer's own notes on a vendor, which the vendor never sees (vendor notes).
  Its step stores it stripped, and `""` when unasked or unanswered, so every reader sees one shape, as the preferred name has.
- **A table has one full-table vendor or two halves, so the three table choices are the whole space**: unlike the other offerings the organizer does not choose it, so it is not plan-derived.
  `TABLE_CHOICE_LABELS` is the sentence the applicant read beside each choice, mirrored by `TABLE_CHOICES` in `essentialFields.ts`, and storage keeps the code: the import needs the label, since a column exported from the form this product publishes holds "A whole table to myself", and matching only the code reported it as not matching the market and offered the correction `full`, a word the applicant never saw.
  `table_choice_for_label` accepts the code too, so a file that already holds `full` is not sent round the reconciliation screen to be told it means `full`.
  The choice is gated on the dates offering as the number of dates is, and required when asked, because the half-table machinery has no default that is safe to guess: seating someone at half a table they did not ask for, or holding a whole one for someone who would have shared, is worse than making them answer.
- **`SOLVER_RELEVANT_KEYS` are the answers a change to which invalidates a review**: an organizer approved a vendor on what they saw, and if the availability or a tier moves afterwards the approval is stale and the solver would place someone against constraints nobody accepted.
  It sits beside the contract so there is one list, not one per caller.
  The names, the business name, the request and every custom answer are absent on purpose: a corrected spelling or an Instagram handle changes nothing the solver reads, so updating one asks no assignment row and sends nobody back to review; that stops being true of a custom answer when priority rules can name a custom field, and a market's priority targets join the set then.
- **`REQUIRED_ESSENTIAL_KEYS` is stated in full, not derived from `SOLVER_RELEVANT_KEYS`**: it once was that list less the partner, which defined requiredness as solver-relevance minus one, and the full name broke it, since the name is required because identity is and it is not read by the solver, so correcting a spelling must not invalidate a review.
  The partner is optional by design: most applicants have nobody in mind, and one who names nobody is paired with whoever else wants a half table.
- **Only a ranking, or the request, may be declared unasked**: the solver gives a vendor their best-ranked option still open and never excludes anyone for a ranking, so declaring one unasked and storing a uniform default changes nothing but the tie-break, while the available dates, the tier and the table choice are constraints, and a default there places someone on a day they cannot attend or at a price they refused; the request qualifies trivially, since the solver never reads it.
  Adding a key to `UNASKABLE_ESSENTIAL_KEYS` asserts that property of it.
  `unaskable_essential_error` names the key, since the caller is an organizer mapping a spreadsheet and the key is what they chose.
  A declaration is the last word in `asked_essential_keys`, which is why the rule lives there and not in each caller, and only the rankings and the request can reach it, so removing a question can never drop a constraint the solver relies on.
  The declaration lives on the form, since it is the organizer's, and is carried onto the offering (`_with_unasked`), since `asked_essential_keys` takes only an offering, so every caller of that one rule sees it without knowing it exists.
  An unasked question takes the path `_validate_ranking` already takes for a question with nothing to offer, which stores the empty value and requires no answer, so "unasked" is not a second path and `asked_essential_keys` stays the one statement of requiredness.
- **`asks_ranking` applies to rankings only**: a single offered date or tier is still a real question, because the applicant may be unable or unwilling to take it, while a ranking of one has one order and asking for it reads as a bug.
- **`reconciled_dates_and_tiers` carries anything else through untouched**: a missing or unrecognised answer is the validator's to refuse, in the applicant's own words, not the function's to guess at.
  The two shapes are stored separately and still have to agree; the function makes them agree by construction, and it lived inline in the CSV import until the applicant form began producing the same shapes, since two copies of it, here and in the importer or in `essentialFields.ts`, would surface as the solver rejecting answers the form had just accepted.
- **`effective_essential_options` is handed the raw stored (camelCase) market document**, whose projection must include `applicationForm` and `setupObject`; `freeze_essential_options` needs the form to be an object already, since a dot-path `$set` onto a market with no form would conjure a fieldless one.
- **Validation of an applicant's answers is deliberately minimal on two points until the product owner rules**: rankings are total, so the stored list is a permutation of the offering and a partial ranking is not accepted, and `max_dates` is bounded by the number of offered dates only, its relation to the applicant's own available dates not being validated, so a consumer treats the effective cap as `min(max_dates, len(available_dates))`.
  `limit_required=False` accepts no answer to the number of dates and stores `None`, meaning no personal limit, for a row imported from a form that never asked, which most real forms did not (E26/F02/S03, bug 24); the online form always asks, so it always requires it, and an organizer's update may set it back to none where the answer already reads as empty or the vendor's own answer is empty.
- **`essential_answer_errors` returns every reason, not only the first**, for the import's report of a skipped row: naming one problem at a time meant an organizer who fixed it in the spreadsheet met the next on the next attempt (bug 40); it runs the same steps as the validator so the two cannot disagree, and does not judge the tiers when the dates themselves were refused.
- **An update judges the dates and the tiers together, and the two names apart** (`_JUDGED_TOGETHER`): the tiers on each date must agree with the dates, so changing either judges both, and an organizer's preferred-name-only update of a stored application with no full name is not refused for the name it did not touch.
  Only new saves are held to the full name: stored applications are not re-validated and the solver names the keys it reads, so an application written before the name existed still assigns, which is why it needed no migration.
- **Tiers are answered per date**, because tier is a hard filter and sets the price: one set for the market would let the solver place someone at a tier they offered on one day and charge them for it on another, which a real form promises, in writing, not to do.
  Availability is its own answer, so the two must agree, every available date needing tiers and no other date carrying any; disagreement is refused, not reconciled, since either reconciliation invents an answer, dropping a date the applicant ticked or adding one they did not.
- **A hard filter's answer is an accepted subset, a preference's a total ranking** (`_validate_accepted_subset`, `_validate_ranking`): accepting a subset is a complete answer, and what the applicant leaves out, they refuse; membership is exact over an explicit list of offered names, which the solver's old substring test over an answer string was not.
  An accepted subset, and each date's tiers, are stored in the plan's order, so every consumer reads one canonical ordering, and the per-date copies are fresh lists, since one shared list is one edit from changing every day at once.
- **What an application answered is rendered once** (`applicationAnswerRows`), for the vendor page and the organizer's review card, which order the rows differently, so ordering stays with each caller: two copies drifted within one change, a table choice reading back as `half` and a ranking losing its numbering.
  The vendor page lists the essential answers first and then the organizer's own, while the review card puts any highlighted answers first and lists the organizer's own before the essential ones.
  A blank answer is dropped, an answer whose question the form no longer names is shown under its key, and no number of dates on an application with available dates reads "No personal limit", an answer a reviewer needs rather than a blank.
  The table-share row reads the applicant's own words where they were kept, the address read out of them being no second answer.
  A ranking is listed numbered and a date's tiers unnumbered, a checkbox answer reads "Yes" or "No", `false` included since it is an answer, and a list's items, and a tier grid's dates, are joined with a middot (the tiers within a date with a comma), since a formatted date carries two commas of its own.
  A zero is listed as "0": a row is dropped for an empty text, never for a falsy value.
  A date shows in the product's one date format with nothing added to it (`formattedEssentialDate`): a second year was once appended to it.
  `essentialDate.test.ts` checks both that the text is `getFormattedDate`'s unchanged, which catches anything `formattedEssentialDate` adds, and that the year shows once, which catches a second year from `getFormattedDate` itself, a change the first check moves with.
  `reviewQueue.test.ts` compares the review card's whole date line for the same reason: a `toContain` of the year passes on a doubled one.
  `askedEssentialAnswers`, what an organizer marks a highlight from, is built from the order the review card renders, so the two lists are the same list.

## The generated schema

`docs/schema.d.ts` is generated from `MarketSchemaContract`; after changing a contract model, regenerate it as [the market document](../data/market-document.md#the-schema-contract) says.

## Why

- [Essential fields are exactly what the solver reads](../../adr/0001-essential-fields-are-the-solver-contract.md).
- [Every form asks a built-in business name](../../adr/0042-every-form-asks-a-built-in-business-name.md): why it is stored only when given.
- [An incomplete application refuses the run](../../business/rules/an-incomplete-application-refuses-the-run.md): requiredness is what the market asked.
- [What an import may leave unasked](../../business/rules/what-an-import-may-leave-unasked.md).
- [Table-share pairing](../../business/rules/table-share-pairing.md): how the partner's address is read out of the answer.
- [Tier filters, section prefers](../../business/rules/tier-filters-section-prefers.md): why tier is a set and section a ranking.
- [Building the application form](../../business/flows/form-tab.md): the essential questions as the organizer meets them, on the form tab's first step.

The glossary concepts it serves: [Essential question](../../business/concepts/essential-question.md) and [Table sharing](../../business/concepts/table-sharing.md).

---
layer: implementation
kind: testing
describes:
  - back-end/create_test_user.py
  - front-end/e2e/essential-fields.spec.ts
  - front-end/e2e/every-screen-asks-the-table.spec.ts
  - front-end/e2e/helpers/approveOrganization.ts
  - front-end/e2e/helpers/backendScript.ts
  - front-end/e2e/helpers/decideReviewSetup.ts
  - front-end/e2e/helpers/deleteUser.ts
  - front-end/e2e/helpers/exampleCollegeMarket.ts
  - front-end/e2e/helpers/grantMarketRole.ts
  - front-end/e2e/helpers/invitations.ts
  - front-end/e2e/helpers/organizationLook.ts
  - front-end/e2e/helpers/putVerdict.ts
  - front-end/e2e/helpers/saveApplicationForm.ts
  - front-end/e2e/helpers/savePlan.ts
  - front-end/e2e/helpers/seedAPricedVendor.ts
  - front-end/e2e/helpers/seedApplicantMarket.ts
  - front-end/e2e/helpers/seedApplication.ts#approvedVendorApplication
  - front-end/e2e/helpers/seedApplication.ts#insertApplications
  - front-end/e2e/helpers/seedApplication.ts#seedApprovedVendor
  - front-end/e2e/helpers/seedAssignedMarket.ts
  - front-end/e2e/helpers/seedDraftMarket.ts
  - front-end/e2e/helpers/seedMarketAtScale.ts
  - front-end/e2e/helpers/seedMarketDayMap.ts
  - front-end/e2e/helpers/seedPeopleAtScale.ts
  - front-end/e2e/helpers/seedPhaseMarket.ts
  - front-end/e2e/helpers/seedTheKeyScreens.ts
  - front-end/e2e/helpers/seedTheScreens.ts
  - front-end/e2e/helpers/seeds.ts#allocateThenFreeEverySeat
  - front-end/e2e/helpers/seeds.ts#ensureTestOrg
  - front-end/e2e/helpers/seeds.ts#ensureTestOrgAuthenticated
  - front-end/e2e/helpers/seeds.ts#ensureTestOrgs
  - front-end/e2e/helpers/seeds.ts#loginViaApi
  - front-end/e2e/helpers/seeds.ts#recordCheckIns
  - front-end/e2e/helpers/seeds.ts#removeFromOrganization
  - front-end/e2e/helpers/seeds.ts#seedLayout
  - front-end/e2e/helpers/seeds.ts#seedMarketWithVendors
  - front-end/e2e/helpers/seeds.ts#seedPublishedMarketWithAssignments
  - front-end/e2e/helpers/seeds.ts#seedSettledLayout
  - front-end/e2e/helpers/seeds.ts#startLayout
  - front-end/e2e/helpers/selfCheckIn.ts
  - front-end/e2e/helpers/verifiedUser.ts
  - front-end/e2e/needs-a-follow-up.spec.ts
  - front-end/e2e/new-market-org.spec.ts
  - front-end/e2e/seed-test-markets.spec.ts
  - front-end/e2e/the-closed-review-says-why.spec.ts
  - front-end/e2e/the-door-as-a-map.spec.ts
  - front-end/e2e/the-door-names-a-vendors-business.spec.ts
  - front-end/e2e/the-door-on-a-phone.spec.ts
  - front-end/e2e/the-door-on-market-day.spec.ts
  - front-end/e2e/the-market-on-a-phone.spec.ts
  - front-end/e2e/the-markets-history.spec.ts
  - front-end/e2e/the-organizations-history.spec.ts
  - front-end/e2e/the-stats-headlines.spec.ts
sources:
  - E02
  - E11/F01/S01
  - E21/F03/S06
  - E31/F01/S01
  - E35/F02/S02
  - E36/F04/S02
  - E41/F01/S01
  - E43/F01/S03
  - E38/F12/S01
---

# E2E seeds

The helpers that put a market, its vendors and its users in the state a spec starts from, so the spec spends its time on its own subject.
They live in `front-end/e2e/helpers/`; how a spec is written around them is [E2E patterns](e2e-patterns.md).

## Users

**Every seed needs a verified user, and only `back-end/create_test_user.py` makes one.**
The sign-up, `/register`, leaves its account unverified until the emailed link is opened, so a user it makes cannot log in; do not hand-roll the user document.
[`scripts/seed_fixture.sh`](../../../scripts/seed_fixture.sh) runs the script for two users: `TEST_EMAIL` (`e2e@example.com`, owner of `Seed Test Org`) and `NO_ORG_EMAIL` (`e2e-noorg@example.com`), deliberately in no organization so `new-market-org.spec.ts` can exercise the zero-organization fallback.
A spec needing more users calls `ensureVerifiedUser(email, password)` ([`helpers/verifiedUser.ts`](../../../front-end/e2e/helpers/verifiedUser.ts)) in `beforeAll`: it runs [`create_test_user.py`](../../../back-end/create_test_user.py) inside the back-end container ([`helpers/backendScript.ts`](../../../front-end/e2e/helpers/backendScript.ts); `E2E_BACKEND_CONTAINER` overrides the name) and is idempotent, also when two workers make one account at once: the unique email index refuses the second insert, and it runs the script once more and passes on its "already exists" ([E2E patterns](e2e-patterns.md#specs-that-need-the-stack-to-themselves)).
Any other failure of the run is thrown as it is, and `ensureVerifiedUser.test.ts` stubs the run to fail as `execFileSync` does, the stderr on the error and in its message, which is where the helper looks for the index's refusal.
The script exits 0 whether it created the user, found one, or its insert answered no id (an insert the database refuses, as the unique email index refuses a second, raises and exits non-zero, and it refuses outright, exiting non-zero, when `MONGODB_URI` is set, as it is to reach production, when neither `MONGODB_HOST` nor `MONGODB_URI` names a database, or when they name the primary checkout's MongoDB from the host, but every stack's back-end container sets `MONGODB_HOST=mongodb` alone), so the helper reads its output for one of the two outcomes that leave a usable user and throws otherwise: a seeding failure surfaces at the `beforeAll` that caused it, not later as a login timeout.
It refuses the unnamed case because a client given neither falls back to `127.0.0.1:27017`, which on a developer's machine is the primary checkout's stack, so a run on the host meant for another stack would seed that one.
The script hashes the password at bcrypt's lowest cost, 4, where the app hashes at 12: a hash carries its cost, so a fixture account's sign-in checks it in about a millisecond against about 0.16 s at 12, and the suite signs in thousands of times a run.
The account it makes holds every field the app's `User` model requires, `email_verified: true` so it signs in at once with no verification email, and an `id` set to the stored `_id` as a string.
A sign-up through `/register` still hashes at 12, and [`test_the_app_hashes_at_bcrypts_full_cost.py`](../../../back-end/tests/test_the_app_hashes_at_bcrypts_full_cost.py) holds the app to it.
A seed of many people makes them with one run of its bulk form, `create_test_user.py --bulk <password> <email>...`: each address made as the one-address form makes it, in one process with the password hashed once, an address already made left as it is.
It prints one line per address, `created <email> <id>` or `exists <email> <id>`, and never the password, so the seed reads every account's id from it.
An operator never uses that script for a real account: it prints the password ([OPERATIONS.md](../../OPERATIONS.md#making-an-account)).
[`seed-test-markets.spec.ts`](../../../front-end/e2e/seed-test-markets.spec.ts) has the seeder make its markets for an account of the spec's own, so the test organization never joins another spec's lists, and removes that organization and its markets first, so each run meets a database the seeder has never seen.
A spec that needs an account not yet verified signs up through the real route, `POST /api/register` with `captcha_token: 'e2e'`, which the stack's captcha bypass passes ([bypassing CAPTCHA and email](../../TESTING.md#bypassing-captcha-and-email-in-tests)), expects 201, and, when it opens the link, plants one whose token it knows with `plantAccountLink` ([`helpers/accountSecrets.ts`](../../../front-end/e2e/helpers/accountSecrets.ts)), since the database holds only the link's hash; `deleteUser` ([`helpers/deleteUser.ts`](../../../front-end/e2e/helpers/deleteUser.ts)) removes the account's document straight from Mongo, in its `finally`: `POST /delete-user` needs a session and deletes only that session's account, and an unverified account cannot sign in.

## Markets require an organization

`POST /markets` answers 400 to a payload with no `organizationId`, an unknown organization, or one the caller is not a member of ([the organization document](../data/organization-document.md)).
So anything that creates a market attaches one: [`helpers/seeds.ts`](../../../front-end/e2e/helpers/seeds.ts) exports `ensureTestOrgAuthenticated()` (for a request context already signed in, by `loginViaApi()` or, on `page.request`, by the page's own sign-in) and `ensureTestOrg()` (which logs in first), both reusing the user's first organization or creating `E2E Test Org`, under the stack's lock after reading again, so two workers that both find none make one ([E2E patterns](e2e-patterns.md#specs-that-need-the-stack-to-themselves)); the seed helpers return it as `orgId`.
A spec that creates a market through the UI calls `ensureTestOrg()` in `beforeAll`, or the create dialog's organization list is empty and its submit stays disabled.
`ensureTestOrgs(count)` is for a spec whose subject is a choice of organization, which a split run (CI shards) no longer guaranteed by accident; it reads the user's organizations and creates the rest under the stack's lock, so two workers that both find too few make the rest once.
With one organization the create-market dialog names it instead of offering a dropdown, so [`new-market-org.spec.ts`](../../../front-end/e2e/new-market-org.spec.ts), one of whose tests reads the dropdown, asks for two in its `beforeAll`.
`ensureOrganizationAdmin(orgId, person)` ([`helpers/grantMarketRole.ts`](../../../front-end/e2e/helpers/grantMarketRole.ts)) makes a verified user an admin of that organization, through the owner's session the request carries, and so Admin on every market it holds.
It is idempotent across runs, so it reads the organization first: an admin already is left as they are, a member is made an admin by the place change their row's "Make admin" sends, and anyone else is invited and accepts, as below.
Every spec using it adds its own account to the shared `E2E Test Org`, so that account is Admin on every market seeded there and no other spec signs in as it.
Such a spec takes the account off again with `removeFromOrganization(orgId, email)` in a teardown (`afterEach`, or `afterAll` for a grant made in `beforeAll`), which runs however the test ends: the CI shards are [dealt by time](ci-and-the-gate.md#the-e2e-shards), so any spec may run after it on the same database, and Manage market lists the organization's people, so one more of them moves what stands below the list.
[`needs-a-follow-up.spec.ts`](../../../front-end/e2e/needs-a-follow-up.spec.ts) takes its organization admin off in an `afterEach`.
A spec whose subject is that list, or the layout under it, seeds its market in an organization of its own, as `handing-a-market-on.spec.ts` and [`the-markets-history.spec.ts`](../../../front-end/e2e/the-markets-history.spec.ts) do.

**Only an approved organization creates a market, and only the site admin's own is approved as it is made.**
`POST /markets` answers 403 "Only approved organizations create markets." for an unapproved one ([ADR 0052](../../adr/0052-only-an-approved-organization-creates-markets.md)).
`docker-compose.yml` names `e2e@example.com`, `TEST_USER`, the site admin ([E2E on a stack](../../TESTING.md#the-site-admin-and-approved-organizations)), so every organization `TEST_USER` makes, the seed's included, is approved at once and its specs need nothing.
An organization any other account makes is not, so a spec that makes one as another account and creates a market in it calls `approveOrganization(orgId)` ([`helpers/approveOrganization.ts`](../../../front-end/e2e/helpers/approveOrganization.ts)) between the two.
It signs in as `TEST_USER` on a request context of its own, never the caller's (a sign-in ends the one that context held), sends `PUT /site-admin/organizations/<id>/approval`, and disposes of the context; approving twice changes nothing, so it is safe to repeat.
`ensureTestOrgAuthenticated()` and `ensureTestOrgs()` call it for the organizations they create, so a spec that gets its organization from them, as any account, needs no call of its own; one that posts `/organizations` itself does (`markets-opening-words.spec.ts`, `finding-a-market.spec.ts`, `dialog-idiom.spec.ts`).
A spec of the screens an unapproved organization changes (Markets without "New market", the card's "Not approved to create markets") leaves its organization unapproved on purpose, as `new-market-org.spec.ts`'s account with none does.

## A role or a place is given by an invitation accepted

No screen or route places a person on a market or in an organization without their acceptance ([invitations](../modules/invitations.md)), so a seed or a spec gives every role and every place by an invitation it accepts, through [`helpers/grantMarketRole.ts`](../../../front-end/e2e/helpers/grantMarketRole.ts).
`grantMarketRole(request, marketId, { email, password }, role)` invites the person to `admin`, `editor` or `viewer` as the session `request` carries, then accepts as them; `placeInOrganization(request, orgId, { email, password }, place)` does the same for an organization's `admin` or `member`.
The accept signs the person in on a request context of its own, disposed after it ([`helpers/invitations.ts`](../../../front-end/e2e/helpers/invitations.ts)), never on the inviter's, since a sign-in ends the one that context held, so the person needs a password: the one the spec made them with through `ensureVerifiedUser`.
A person who already has the role or the place is the spec's mistake, and the invitation's refusal fails the call with the server's words.
A seed giving many accepts each in turn, never all at once: an accept takes back the inviter's count, so the inviter stays far under its limit (`INVITATION_PER_INVITER`, [the one table of limits](../data/users-and-email.md#the-sign-in-is-bounded)).
A seed never leaves an invitation to `TEST_USER` waiting: the sweeps' state "the invitations, none waiting" is theirs, and a seed that means an invitation to wait sends it to an address of its own, as `seedTheScreens()` does to `SCREENS_INVITEE` and to the addresses it stamps for Manage market's and Manage organization's "Invited".
A spec whose invitations are never accepted sends them to addresses of its run's own, so a retry never meets the limit on invitations to one address, and deletes the organization they wait on after it, as `dialog-idiom.spec.ts` does.
[`the-organizations-history.spec.ts`](../../../front-end/e2e/the-organizations-history.spec.ts) invites two fixed addresses and accepts each invitation, so nothing is left waiting for either.

## The seed helpers

Every helper works over the API through Playwright's `APIRequestContext`, whose cookies carry the session, except where it says it writes to Mongo.
Each helper is one block, what it leaves and its notes, one note a line; a new helper is a block beside the helper it builds on, and a new item in its lists is one line beside the item it is most like, not at the list's end ([two features never share a line](../conventions/two-features-never-share-a-line.md)):

**`seedDraftMarket()`** ([file](../../../front-end/e2e/helpers/seedDraftMarket.ts))

- Leaves: a draft with no plan and no form
- Notes:
  - what an organizer has the moment the new-market dialog closes
  - its review setup undecided, as a new market's is

**`seedOrganizationMarket()`** ([file](../../../front-end/e2e/helpers/organizationLook.ts))

- Leaves: an approved organization wearing the look given, `colour`, `logoPath`, both or neither, and a `form` market of it in draft
- Notes:
  - makes an organization of its run's own, so the shared fixture organization never takes a look
  - makes an owner for it, or takes the one an earlier seed answered, for a second organization of theirs
  - answers the owner's sign-in, which the spec signs in with
  - writes the look, when it is given one, through `PUT /organizations/{id}/look`

**`seedPhaseMarket()`, `seedFormlessPhaseMarket()`** ([file](../../../front-end/e2e/helpers/seedPhaseMarket.ts))

- Leaves: a draft that may open applications: a complete plan, and a two-field form or none
- Notes:
  - does not move the phase
  - its review setup decided, unless `reviewSetupUndecided: true`
  - `orgId` puts it in that organization, which the signed-in user runs, rather than their first
  - `seedFormlessPhaseMarket()` saves no field of its own: with `withDates` its plan is complete, so the form asks the essential questions, and without it the market asks nothing, which is all that tells the two apart to the [guard](../modules/guards.md) that keeps a form asking nothing in Draft
  - `transitionMarket()` and `seedApplicationWithStatus()` beside them
  - `seedStoredAssignment()` beside them writes rows straight into Mongo as a run made before runs recorded what they were made from (`state: "run"` and the legacy `madeFrom` marker, T316), for the phase walks that reach market days by the legacy road through Offers, where no route publishes results

**`decideReviewSetup()`** ([file](../../../front-end/e2e/helpers/decideReviewSetup.ts))

- Leaves: a market's review setup decided through its own writes: nothing leads the card, and no automatic rejections (T206)
- Notes:
  - every seed here that leaves a draft ready for Review calls it, `seedDraftMarket()` alone excepted
  - a spec that takes a draft of its own making into Review by its own request calls it first
  - a spec about the decisions asks its seed for `reviewSetupUndecided: true` instead
  - Review waits on both decisions
  - `request` carries the session of someone who may change the form

**`saveApplicationForm()`** ([file](../../../front-end/e2e/helpers/saveApplicationForm.ts))

- Leaves: a market's form written through the form's own write, as the form tab saves it
- Notes:
  - reads the form's revision first and saves from it, since a save naming none or an older one is refused ([the form's revision](../modules/market-write.md#the-forms-revision))
  - every seed and spec that writes the form by request calls it; it throws with the server's words on a refusal, so a spec about a refusal expects that throw

**`putVerdict()`** ([file](../../../front-end/e2e/helpers/putVerdict.ts))

- Leaves: a verdict on one application, given through the review route
- Notes:
  - sends `seen`, the application as its card shows it, read from the list just before, since the route refuses a verdict that names nothing it saw
  - `api` is `BACKEND_URL` for a seed's session and `APP_API` for a browser's

**`savePlan()`** ([file](../../../front-end/e2e/helpers/savePlan.ts))

- Leaves: a market's plan, and while it is a draft its intake mode, written through the plan's own write, as Market Setup saves it
- Notes:
  - reads the market's `planRevision` first and saves from it, since a save naming none or an older one is refused ([the plan's revision](../modules/market-write.md#the-plans-revision)); answers the revision now stored
  - every seed and spec that writes the plan by request calls it, but `an-archive-is-read-only.spec.ts`, which sends its own request, from the revision it reads first, to see it refused with 403

**`seedMarketAtScale()`** ([file](../../../front-end/e2e/helpers/seedMarketAtScale.ts))

- Leaves: a `csv` market of a real size, for the specs of long lists, `lists-at-scale.spec.ts` (T223), its 120 applications read in through the real import at `market-at-scale.test`, ten families of twelve so words find a family across pages, and every tenth with a preferred name:
  - the last 10 rejected through the endpoint a selection's verdict uses
  - by default the other 110 approved, the market in `assignment`, and an assignment by the real solver over "Example Gold Hall" of 31 tables and "Example Silver Hall" of 28, on one date, so 51 go unplaced
  - with `assign: false`, those 110 still open and the review open, for a spec of giving verdicts
  - with `pays: true`, a plan with prices and a payment recorded by each of the 120, each a different amount, so the Payments page lists them all, with or without a table
- Notes:
  - answers the applicants in arrival order, each with what they pay with `pays`, the date, the sections and the counts, for a spec to assert against
  - it sets prices only with `pays`

**`seedPeopleAtScale()`** ([file](../../../front-end/e2e/helpers/seedPeopleAtScale.ts))

- Leaves: a `form` market in `applications` whose organization has 150 people, the case every people list and chooser must hold (T204):
  - 153 accounts, `person-001@people-at-scale.test` to `person-153@people-at-scale.test`, made by one `create_test_user.py --bulk` under the stack's lock, since every spec that seeds people at scale asks for the same addresses
  - an organization of its own, "Example People Org" and a unique number, owned by the seed owner, persons 001 to 003 its admins and 004 to 153 its members, each invited and accepting one at a time through `placeInOrganization()`
  - 5 open applications
  - Editor on the market for the first 20 members, invited and accepting through `grantMarketRole()`
  - the first 12 of those its chosen reviewers, through the endpoint Choose reviewers saves to, which deals the applications among them
- Notes:
  - built on `seedPhaseMarket()` with `orgId`
  - answers every person's id and address, each group, and the counts (154 with access, 3 admins, 150 members, 12 reviewers), which a spec asserts against rather than typing a number twice
  - makes a new organization and market on every call, some 700 requests, four for each invitation accepted, in about 14 seconds on a developer's stack, so a spec seeds it only in a test that needs it

**`seedMarketWithVendors()`**

- Leaves: a draft with a complete plan, a one-field form and two approved vendors
- Notes:
  - the vendors are written into Mongo
  - its review setup decided
  - `dates` gives it more than the one date
  - a CSV market unless `intakeMode` says `form`

**`seedAssignedMarket()`** ([file](../../../front-end/e2e/helpers/seedAssignedMarket.ts))

- Leaves: the above, walked to `assignment` and assigned
- Notes:
  - `run: false` stops before the run
  - `tables` sizes the room
  - `dates` gives it more than one date, a table on each
  - `intakeMode: 'form'` makes its vendors apply on its page, so it has results to publish
  - `laidOut` lays Main Hall out in Draft (`startLayout()`), Hall A's tables in a row across a hall 30 m wide, so the run places vendors at a layout's tables (T257)

**`seedAPricedVendor()`** ([file](../../../front-end/e2e/helpers/seedAPricedVendor.ts))

- Leaves: `seedMarketWithVendors()`'s market priced in CAD, walked to `assignment`, with alice (`PRICED_VENDOR`) on a Gold full table at $35 on its one date
- Notes:
  - her drawer's Payment tab owes $35 and records a payment, for a spec of Record payment's dialog

**`seedPublishedMarketWithAssignments()`**

- Leaves: the above, in `market_days`, with its slug
- Notes:
  - its results published, on either intake path
  - its review setup decided
  - `vendors` seeds others than alice and bob, a table each
  - `namePrefix` starts its name, and so its addresses, with a long one
  - `marketDates` runs it on several days in place of `marketDate`'s one, each vendor applying for and placed on every day
  - `sectionName` names its one section, and so begins every table's code, in place of "A": a long one gives a chip a long table code to hold

**`seedApplicantMarket()`** ([file](../../../front-end/e2e/helpers/seedApplicantMarket.ts))

- Leaves, one of:
  - a `form` market in `applications`
  - a `csv` one left a draft for its first import
  - a `form` one left a draft with `draft: true`, to be opened from the rail
- Notes:
  - `fields` gives its form its own questions
  - `orgId` puts it in that organization, which the signed-in user runs, rather than their first
  - its own two fields (`APPLICATION_FIELDS`) are required, so a save that skipped validation would be noticed
  - its review setup decided before it opens, the drafts' too, unless `reviewSetupUndecided: true`
  - it creates no application
  - `seedApplicationDoc()` and `createApplicantLoginChallenge()` write one for the address they are given and a known sign-in code into Mongo, the code planted after the request it stands in for, with none of its five tries used unless `attempts` says how many
    A spec that plants the code first and then asks for one in the browser fulfills that request itself, so the back end's own challenge never replaces the planted one ([`essential-fields.spec.ts`](../../../front-end/e2e/essential-fields.spec.ts)).
  - `anApplicantEmail()` makes an address no other test signs in on, under the per-address sign-in limits ([E2E patterns](e2e-patterns.md#sharp-edges))

**`seedExampleMarket()`** ([file](../../../front-end/e2e/helpers/exampleCollegeMarket.ts))

- Leaves: a draft on the vendors' own page, with two dates, Gold and Silver, and the Example College form's two choice questions
- Notes:
  - the Example College fixture both `price-groups.spec.ts` and `the-price-answers.spec.ts` share
  - its review setup decided
  - `EXAMPLE_PRICING` and `EXAMPLE_GROUPS` give its three groups and "Everyone else", and it writes no prices itself

**`seedApplication()`, `seedApprovedVendor()`** ([file](../../../front-end/e2e/helpers/seedApplication.ts))

- Leaves: one application, written into Mongo
- Notes: see below

**`seedTheScreens()`** ([file](../../../front-end/e2e/helpers/seedTheScreens.ts))

- Leaves: the stress markets the sweeps walk:
  - one in every phase
  - every market's review setup decided as it is made
  - names of about 70 characters
  - 40 applications in every review state
  - a review divided between the organizer and a Viewer (the organizer's share all decided)
  - every reviewer, verdict giver and follow-up owner it writes on an application carries their user's id, as the server writes them: the organizer's id from `loginViaApi`, the Viewer's read from their stored account
  - 36 vendors over four dates and three sections, they and the priced market's applications spread over 19 days ending on the seed's day, most in a late rush, so the sweep draws Stats' chart over time at size (T201)
  - `SCREENS_EDITOR` an Editor on that market, so a `SCREENS` state signed in as `'editor'` reads Update info with the answers the assignment reads locked
  - settled rules, on a priced market, so Payments draws the market's money and its tables by tier and by date (T180)
  - a section of 24 tables on a market in Assignment, past the Assignments page's fold of 20, so a sweep walks a section unfolded (T223)
  - a market connected to Discord with a long last run written on it, in every group of the role report and naming a vendor no longer listed, of its own since a connection changes the Vendors page and the Tools tab the others are walked on (T217)
  - a market on its days with both halls laid out and its public map on (`seedMarketDayMap()`), for the public map, Attendance's map and the Public map card turned on (T422)
  - an archive
  - the CSV markets the import screens serve: one taking applications, whose saved `importMapping` the `LATER_IMPORT` export reads, so Map columns opens with values waiting, a draft with no plan, and a draft with a plan and the Viewer on it, whose first import's preview offers the reviewers
  - an organization of the organizer's own:
    - its name 72 characters and its admin's and member's addresses 32 and 43, found by name on a later run, so Manage organization draws its people
    - holding a draft of its own, made anew on each run and dated after every other seeded market, its admin also Editor on it, so Manage market draws an organization's people and a market role that adds nothing (E38/F12/S01)
    - the organizer always has a second organization, and "the new-market dialog" always draws the organization select rather than naming one (T148)
    - it, its admin's and member's places, and the two invitations sent only when none waits are made under the stack's lock, so two workers seeding at once make them once ([E2E patterns](e2e-patterns.md#specs-that-need-the-stack-to-themselves))
    - an admin's invitation to a long address waiting on it, beside `SCREENS_INVITEE`'s member one, so Manage organization draws "Invited" with a row of each place (T538); sent only when no admin's invitation waits, since the organization is the same on every seed of a stack and an invitation waits 14 days
  - the review market's cards lead with two answers and fold the rest behind "N more answers"
  - the closed market's first application carries no answers (`clearApplicationAnswers()`), so the sweeps read the card's line that says so on the beige it stands on
  - a `seedLayout()` draft whose Upper Hall layout has its floorplan and no scale, which the sweeps walk calibrating (T257)
  - `SCREENS_INVITEE`, in no market and no organization, invited to the 36-vendor market `SCREENS_EDITOR` edits as an Editor and to the organization as a member, neither answered, so a `SCREENS` state signed in as `'invitee'` reads the Invitations page's two rows and the Markets list's line (T538); each invitation is sent only when none of its kind waits, since every sweep file seeds and an address's invitations are counted (`INVITATION_PER_ADDRESS`, [the one table of limits](../data/users-and-email.md#the-sign-in-is-bounded))
  - two invitations waiting on the 70-character draft, an Admin's to a long address and a Viewer's, to addresses each seed makes its own for that same limit, so Manage market draws "Invited" (T538)
  - `SCREENS_APP_OWNER`, a person of its own with the example app connected (`helpers/connectAnApp.ts`, the request and code exchange an app makes), so a `SCREENS` state signed in as `'app owner'` reads Connected apps with one row and no other state's account changes; connected under the stack's lock and only when none is listed, since each consent makes another connection, and with `offline_access`, so it lasts 30 days rather than an hour
  - a `seedLayout()` draft whose Upper Hall is laid out (`UPPER_HALL_TABLES`, `UPPER_HALL_ZONES`), which the sweeps walk as its map (T257)
  - a `seedSettledLayout()` market taking applications, its Upper Hall laid out in Draft, which the sweeps walk past Draft (T257)
- Notes:
  - for the [sweeps](../../design-system.md#what-keeps-this-true)
  - its applications go in with one `insertApplications()` per market, since a container round trip for each would cost a sweep more than walking the screens it seeds
  - the review divided with a Viewer is chosen in the draft, so no deal runs: its applications go in already dealt, every open or under-review one to the Viewer and the rest split between the two by their place in the list, so both shares have rows and the organizer's has nothing to hand out
  - the export the first import reads (`FIRST_IMPORT`) is in that market's own dates, tiers, sections and categories, so its preview is clean
  - the organizer's own organization is not the one the other markets are made in, which would make its admin an Admin on every one of them and change their people in every other state
  - the draft in that organization is dated last so that a list sorted by date keeps it after every market another state opens first

**`seedTheKeyScreens()`** ([file](../../../front-end/e2e/helpers/seedTheKeyScreens.ts))

- Leaves: what [the key screens' pictures](the-key-screens-pictures.md) draw, the same words on every run:
  - the organization `Harbour Makers Collective`, of an organizer of its own
  - `Harbour Spring Market`, taking applications, with five applications, one in each of five statuses
  - `Harbour Autumn Market`, in Market Days, assigned and published, with:
    - three approved vendors, one of them asking for half a table
    - two payments, one in full and one of 5000 cents
- Notes:
  - it deletes the two markets the last run left and makes them again
  - every date it writes is fixed, so nothing drawn moves with the day
  - it takes no stack lock: nothing else signs in as its organizer

**`seedLayout()`** ([file](../../../front-end/e2e/helpers/seeds.ts))

- Leaves: a draft with two locations to lay out (T257): Upper Hall with Gold row (13) and Silver aisle (6), Lower Hall with Bronze corner (4), their ids fixed (`UPPER_HALL`, `LOWER_HALL`), and a third location with no name, which offers no layout
- With `layout`, Upper Hall's layout started by `startLayout()`: `fixtures/test-floorplan.png` uploaded and saved through `POST /floorplans/save-to-market`, as the page saves it; with `metresAcross`, calibrated to that width
- With `intakeMode: 'form'`, a market taking applications on its own page, which may leave Draft without an import
- With `marketDate`, that one date in place of `SEED_MARKET_DATE`
- With `tables` and `zones`, on a calibrated layout only: a second save places them, each table a six-foot one of the market's first table type, its centre and turn as given and its number the next in its section, in the order given; `seedRow()` makes a row, and `UPPER_HALL_TABLES` with `UPPER_HALL_ZONES` is Upper Hall laid out in its 30 m by 22.5 m: Gold row's 13 (9 down the west wall, 4 along the top), Silver aisle's 6, one table in no section turned 30°, a stage and a pillar
- Notes: it returns the layout's id and stored revision, for a spec that saves over it; `storedLayoutTables()` reads that layout's tables back from the server, for a spec that asserts what a gesture stored

**`seedSettledLayout()`** ([file](../../../front-end/e2e/helpers/seeds.ts))

- Leaves: `seedLayout()`'s market taking applications on its page, Upper Hall laid out in Draft with every table in a section (`UPPER_HALL_SECTIONED_TABLES`, since a table in no section keeps a market in Draft) and `UPPER_HALL_ZONES`, its form saved and its review setup decided, moved on to `applications`, or on to `archived` when asked (T257)

**`startLayout()`** ([file](../../../front-end/e2e/helpers/seeds.ts))

- Leaves: a location's layout started on a market in Draft as the page starts it, calibrated to `metresAcross` when given, with `tables` (each naming its section by id) and `zones` (each turned by its `rotation`, none unless given) on it; `seedLayout()` and `seedAssignedMarket({ laidOut })` call it
- Notes: its tables' ids are `table-1` on, or `tablePrefix` and their place, which a market of two layouts sets for each, since a seat names its table by id alone
- With `image`, the floorplan uploaded is that PNG in place of `fixtures/test-floorplan.png` (`LAYOUT_FLOORPLAN_PATH`); `fixtures/test-floorplan-second.png` (`SECOND_FLOORPLAN_PATH`) is a second fixture hall of the same 4:3 shape at 960 by 720 pixels, of other bytes, so a map's two images are told apart (T501)

**`seedMarketDayMap()`** ([file](../../../front-end/e2e/helpers/seedMarketDayMap.ts))

- Leaves: a `form` market in `market_days`, today its first date and tomorrow its second, for every spec of the day map, the public map and Attendance's map (T422):
  - North Wing laid out in Draft with Aisle A's four tables in a row and a stage turned 30 degrees, and South Wing with Aisle B's three, each layout's tables with ids of its own, North Wing on `fixtures/test-floorplan.png` and South Wing on `fixtures/test-floorplan-second.png`, each hall 30 m by 22.5 m
  - seven vendors seated by hand today on an allocation (`allocateThenFreeEverySeat()`), two of them sharing Aisle A 3 as its left and right halves, and two seated tomorrow
  - the first vendor checked in today at the door, and an organizer's note on the second
  - the form's three short text questions, a business name, a website and an Instagram handle, answered by most vendors in the shapes the map cleans, one answering none and one giving an email address as their business name
- Reckons today and tomorrow from one instant, tomorrow as the next day on the calendar after it, and answers that instant as `seededAt`, at which a spec holds its pages' clock so they open on today; it once read the clock twice, so a seed that ran across midnight got days two apart
- With `publicMap: true`, the map turned on through the Public map card's own write, its three questions chosen
- With `orgId`, in that organization, which the signed-in user runs, rather than their first
- With `inAssignment: true`, it stops in `assignment` once today's and tomorrow's seats are given: no location laid out, its sections' counts as Section setup typed them, its results not out and nobody checked in, so a spec starts a layout past Draft and publishes itself (the phase's journey, `a-market-past-draft-gets-a-public-map.spec.ts`)
- Notes:
  - answers the vendors (`DAY_MAP_VENDORS`), their seats and answers, the halls and their ids, and `personalMarkers`, every name, address and note a public page must never show
  - every value is a fixture value, none from a real floorplan or export

**A vendor is seeded as an approved application**, which is what the solver reads ([ADR 0003](../../adr/0003-applications-are-the-solvers-only-input.md)).
`seedApprovedVendor()` writes the essential answers in the shapes `essential_fields.py` validates into (dates and tiers as the plan's own names, the count an integer, the table choice lower-cased).
The seeds once uploaded a fabricated CSV because the solver read a `source_data` collection; E02 deleted it.
A spec using `seedMarketWithVendors()` or anything built on it therefore exercises no review: the applications arrive approved.

`approvedVendorApplication()` builds the application `seedApprovedVendor()` writes without writing it, and `insertApplications()` writes many in one `insertMany`: every `mongoEval` is a round trip into the container, so a seed of dozens writes them together.

**`seedApplication()` writes one application straight into Mongo**, snake_case and keyed by `market_id` as [the application document](../data/application-document.md) is, with status `open` and arriving now, unless its options give a `status` or a `submittedAt`; `approvedVendorApplication()` takes a `submittedAt` among its answers too, so a spec of the Stats tab's chart over time can seed applications on the days it names (T201).
It is how a spec puts an application on a market without signing in as an applicant, in any phase, and so how it reaches [the form lock](../../business/rules/the-form-locks-at-the-first-application.md).

**Answers that change after a run leave it out of date** (T316), so a spec writes its vendors' answers before it allocates the tables.
[`the-market-on-a-phone.spec.ts`](../../../front-end/e2e/the-market-on-a-phone.spec.ts)'s `asks` writes them so, and writes the choice question itself into Mongo, since the form locked at the first application.

## Reaching a stored assignment

**An assignment is stored by `POST /markets/{id}/assignment`, and by nothing else** ([placements](../modules/placements.md)): that one call runs the solver and keeps what it produced.
It used to be `GET /markets/{id}/assignment`, which only computes, followed by a whole-market PUT carrying the result; `assignmentObject` is what check-in reads, so a stale client copy overwriting it moved vendors on market day (E11/F01/S01), and that PUT is gone (E21/F03/S06).

**A seed walks the market to `assignment` before it assigns** ([assign runs only in assignment](../../business/rules/assign-runs-only-in-assignment.md)): `applications`, then `assignment`, each through `POST /markets/{id}/transition`, its applications seeded first, since a `csv` market enters `applications` only holding some, the only thing that moves a phase; no request body sets `phase` or `isDraft`.

**Publishing is `assignment -> market_days`**, and that move's entry invariant is a table allocation with someone seated ([the guards](../modules/guards.md)), so `seedPublishedMarketWithAssignments()` allocates tables before it publishes.
A market must publish its results first, on either path ([publish results waits for the allocation](../../business/rules/publish-results-waits-for-the-allocation.md)), so the helper calls `POST /markets/{id}/publish-results` in between.
Publish results waits for a table allocation that was run (T316), so a spec that seats its vendors by hand and then publishes calls `allocateThenFreeEverySeat()` first ([`seeds.ts`](../../../front-end/e2e/helpers/seeds.ts)): it allocates tables and frees every seat the run gave, each free also removing the seat from what its vendor owes, so the seats the spec gives are hand edits of a run and its money is what it seats.
[`the-stats-headlines.spec.ts`](../../../front-end/e2e/the-stats-headlines.spec.ts) calls it before it seats its vendors in each test that publishes results.
It returns the `marketSlug` of the market's vendor page, where its vendors check in.

Publish results is taken in `assignment` only, so a spec whose market is already in `offers` with its results unpublished has no route that publishes them, and writes them into Mongo as Publish results stores them, `resultsPublished` beside `assignmentObject.publishedRevision` ([`phase-state-machine.spec.ts`](../../../front-end/e2e/phase-state-machine.spec.ts)'s `publishedBehindThePagesBack`).
No route reaches a market that went live before going live waited for results (ADR 0022) either, so [`the-closed-review-says-why.spec.ts`](../../../front-end/e2e/the-closed-review-says-why.spec.ts) writes one, `resultsPublished` and `assignmentObject.publishedRevision` both unset, since neither was ever written (T316).

## Checking a vendor in

**The door takes no check-in for a day that has not begun anywhere** (T318, [attendance and the door](../modules/attendance-and-door.md#sharp-edges)), and `SEED_MARKET_DATE` is in 2099, so a spec that checks a vendor in at the door seeds its market on `calendarToday()` (`marketDate`) and checks in through the door, where the page offers Check in.
[`the-door-on-a-phone.spec.ts`](../../../front-end/e2e/the-door-on-a-phone.spec.ts) and [`the-door-on-market-day.spec.ts`](../../../front-end/e2e/the-door-on-market-day.spec.ts) seed today for that reason.
A spec that also reads what a market on its day offers, such as the rail's More menu, seeds today and tomorrow (`marketDates`), as [`every-screen-asks-the-table.spec.ts`](../../../front-end/e2e/every-screen-asks-the-table.spec.ts) does: a run that passes midnight between its seed and its read finds the market's one day over, and the rail then offers archiving as its main button with no menu (T501's trial merge).
A second day does not hold a spec that checks vendors in and then reads the rail, since past midnight the door opens on that second day, where none of its check-ins stand.
Such a spec, and any that reads what else turns at the browser's midnight on a market seeded on today (the vendor page's today card, the day the public map opens on), keeps its days, reckons them from one instant, `calendarToday(seededAt)`, for the seed and every check-in, and holds each page's clock at that instant with `page.clock.setFixedTime(seededAt)` before the page opens, so the browser's today stays the market's day whatever the clock reads by its last step ([`an-archive-keeps-its-vendor-page.spec.ts`](../../../front-end/e2e/an-archive-keeps-its-vendor-page.spec.ts), [`a-viewer-at-the-door-reads-why.spec.ts`](../../../front-end/e2e/a-viewer-at-the-door-reads-why.spec.ts)).
A file that seeds once in `beforeAll` holds each test's page in a file-level `test.beforeEach`, at the seed's instant, such as `seedMarketDayMap()`'s `seededAt` ([`the-public-map.spec.ts`](../../../front-end/e2e/the-public-map.spec.ts)).
A page that reads its day from its address, the door's `?date=`, is given the seeded day there instead of a held clock when the spec does not read which day the page opens on by itself ([`the-door-as-a-map.spec.ts`](../../../front-end/e2e/the-door-as-a-map.spec.ts), [`the-door-names-a-vendors-business.spec.ts`](../../../front-end/e2e/the-door-names-a-vendors-business.spec.ts)), so a run past midnight does not open on the seed's next day, where the seats differ.
The address keeps that day across a reload, and it is named again after a phase move, which lands on the door with no day in its address.
A spec of what check-ins count, the Stats tab's, keeps its days to come and stores its check-ins with `recordCheckIns()` ([file](../../../front-end/e2e/helpers/seeds.ts)): one record per vendor's day, written as the door writes it, at the table the vendor holds that day, by the organizer it names, and with no history entry; it throws on a vendor with no seat that day.
`seedTheScreens()` checks half of its rules market's first day in this way, for the Stats tab's check-in rows.

**A vendor checks themselves in or out only at a market that turned its self check-in switch on** (T496, [attendance and the door](../modules/attendance-and-door.md#sharp-edges)), and every seeded market has it off, so a spec in which a vendor checks themselves in or out first calls `letVendorsCheckThemselvesIn(request, marketId)` ([file](../../../front-end/e2e/helpers/selfCheckIn.ts)), which turns it on through the switch's own `PUT`, with the session of someone who may check vendors in, on a market in its market days.
The layout sweep's vendor page states on a market day are walked signed out, so `asAVendorAt` in `helpers/screens.ts` sets the stored switch on `big` with `mongoEval` each time it opens, on, or off for the state checked in at the door, and holds the page's clock at the instant it builds the seats on.

## Sharp edges

**The vendor writes into Mongo assume the stack's container is up**, through `mongoEval` ([E2E patterns](e2e-patterns.md#opening-a-market-and-shelling-into-mongo)).

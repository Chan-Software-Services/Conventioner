# Conventioner

Conventioner helps a market organizer run a maker's market: collect vendor applications, review them, and assign the accepted vendors to physical tables across the market's days.

## Language

### Organizing

**Organization**:
The body that runs markets. Owns its markets and its members.
_Avoid_: Team, account, tenant
See [Organization and roles](docs/business/concepts/organization-and-roles.md).

**Look**:
An organization's colour and logo, either of which may be absent.
_Avoid_: Theme, branding
See [the organization document](docs/implementation/data/organization-document.md#the-look).

**Band**:
The block at the top of a vendor's page under a look, naming the market and its organization: in the organization's colour with the strip along its foot, or white when the look is a logo alone.

**Shade**:
A colour computed from the organization's one colour: the pale **ground** of a vendor's page, and the **strip** along the band's foot, deeper than the colour or, on a dark one such as navy, paler.

**Logo tile**:
The small white square the logo stands on in the band.

**Invitation**:
An offer, sent to an address, of a role on one market or a place in one organization.
It gives nothing until someone signed in with that address accepts it, and it ends after 14 days, on a decline or on a withdrawal; an accept finds it ended once its inviter can no longer give it.
_Avoid_: pending member, pending role
See [A person accepts before they join](docs/business/rules/a-person-accepts-before-they-join.md).

**Approved organization**:
An organization that may create markets; Conventioner's site admin approves it, by an approval link, by hand, or by creating it.
_Avoid_: Verified organization, licensed
See [Only an approved organization creates markets](docs/business/rules/only-an-approved-organization-creates-markets.md).

**Approval link**:
A one-time link, made by the site admin, that approves one organization its redeemer owns or administers, within 14 days.
_Avoid_: Invite link (an invitation's word), API key

**Site admin**:
The person who runs Conventioner itself, named by the deployment, who approves organizations and makes approval links.
_Avoid_: Superuser, operator (someone running a script)
See [Organization approval](docs/implementation/modules/organization-approval.md#the-site-admin).

**Usage limit**:
A cap on what a market may hold, such as its floorplans, the same for every organization.
_Avoid_: Rate limit (the sign-in's)

**Organizer**:
A person acting on behalf of an organization. The authenticated user of the main application.
_Avoid_: Admin, owner (both name specific roles within an organization, not the general actor)
See [Organization and roles](docs/business/concepts/organization-and-roles.md).

**Market**:
One event, run by an organization over one or more days.
_Avoid_: Event, show, convention
See [Market](docs/business/concepts/market.md).

**Market text**:
One of the three texts a market's organizers are to write for its vendors; no market holds one yet.

**Transfer ownership**:
The Owner of a market makes someone with access its Owner and stays on it as an Admin; an organization's owner does the same for one of its admins or members, by the API alone today.
_Avoid_: Hand on, hand over
See [Transfer ownership](docs/business/flows/ending-and-managing-a-market.md#l4a-transfer-ownership).

**Phase**:
Where a market is in its lifecycle: `draft`, `applications`, `assignment`, `offers`, `market_days`, `archived`. The single source of truth for a market's state. `applications` is the one stage where applications arrive and are reviewed at once, shown as Review on a Google Form market and Applications on one whose vendors apply on its page; whether it is taking applications is a fact about its form, not a phase.
_Avoid_: Status, stage, state (all used for other things; `isDraft` in particular is derived from phase, never set)
See [Phase](docs/business/concepts/phase.md).

**Publish**:
To open a market's check-in on its vendor page: the `assignment` -> `market_days` transition, taken once tables have been allocated and the results published. A published market is running, not finished.
_Avoid_: Archive (that is the opposite), go live, release

**Market days**:
The phase a market is in while it is running - published, and serving check-in. Not every market reaches it: one abandoned before it runs goes straight to `archived`.

**Archived**:
Finished. A market that has run and is over, or one abandoned before it ever ran. It means one thing, in one direction, whichever phase it came from; it used to double as "just published", which is what made `phase` ambiguous.
_Avoid_: Published, closed

**Intake mode**:
How a market receives its vendors - by importing a CSV, or through the public application form. Exactly one, chosen while the market is a draft and frozen thereafter. It decides whether vendors apply on the market's vendor page and when its market page and vendor page first answer (a CSV market's once its results are published or it reaches its market days), but never gates check-in, and never gates authoring the form itself: a CSV market still has an application form, because the essential questions define the offering the CSV maps onto.
See [Intake mode](docs/business/concepts/intake-mode.md).

**CSV import**:
Turning each row of a CSV the organizer already collected into an application, by saying which question each column answers. It fills in applications and never writes the form: a column with nowhere to go needs the form changed first.

**Form started from a CSV**:
An application form the product proposes from a CSV's columns, for the organizer to edit before it is theirs. Saying what each column is happens once: the same answer shapes the form and maps that file's later CSV import.
_Avoid_: Draft form, drafted form (Draft is a phase)

**Proposal**:
What the product suggests each column of a CSV becomes - a plan fact, an essential question, a question of the organizer's own, or left out - before the organizer confirms it. Written nowhere until confirmed; confirming writes the plan facts, the form and that file's import mapping at once.
_Avoid_: Draft (a phase), suggestion, guess

**Connected app**:
An AI app, such as Claude or ChatGPT, that an organizer let connect to their account through Conventioner's sign-in, granted to read their markets and, if allowed, change them, with exactly their rights.
Each is one connection on the Connected apps page, ended by Disconnect, a password reset, deleting the account, Sign out everywhere, a revoked or reused refresh token, a sign-in code reused within ten minutes of its allow, 30 days without a token refresh, or an hour after connecting when the app did not ask to stay signed in.
_Avoid_: integration, token, MCP client (the protocol's word for the app's side)
See [a connected app acts as its organizer](docs/business/rules/a-connected-app-acts-as-its-organizer.md).

### Applying

**Market page**:
A market's public page, at its own address `/<market>`, for anyone, signed in or out, in every stage.
It is the **application call** while the market takes applications, the **public map** while the map is open, and otherwise a notice of where the market stands: applications are closed, the map isn't published yet, or the market has ended.
Each leads to the **vendor page**; a market with no vendor page answers "Page not found" here, as an address naming nothing does.
_Avoid_: Market home, landing page, vendor page (that is the vendor's side)
See [ADR 0039](docs/adr/0039-a-markets-address-is-its-public-page.md).

**Application call**:
The **market page** while a market whose vendors apply on its page takes applications: its name, its dates, "Applications are open.", Apply and a sign-in for a vendor who already applied, both leading to the **vendor page**.
_Avoid_: Application page, application form (the form is on the vendor page)

**Vendor page**:
A market's page for its vendors, at `/<market>/vendor`, behind the emailed sign-in code: the sign-in, the application, the result, the seats and the door's check-in, with the market's dates and, while the map is open, a link to the **market page**.
The sign-in code email and the door's QR code open it, and the organizer shares it for vendors.
_Avoid_: Market page (that is the public one), applicant portal
See [ADR 0022](docs/adr/0022-the-vendor-page-is-signed-in.md).

**Applicant**:
A vendor-to-be who has applied to a market. Keyed by email and called by the name they chose, and authenticated separately from organizers via an emailed login code. The email is the identifier the system matches on; the name is what people read.
_Avoid_: User (means an organizer), vendor (means an applicant who has been assigned)

**Application**:
One applicant's submission to one market. The canonical vendor-intake record: both CSV import and the public form produce these, and the solver reads them.
_Avoid_: Submission, entry, registration
See [Application](docs/business/concepts/application.md).

**Origin**:
How an application came to the market: applied on its page, imported from a file, or added by hand by an organizer. Separate from its verdict: a vendor added by hand is approved by the adding, and once their answers arrive by an import or their own save they are imported or applied, read like any applicant and placed by the run.
_Avoid_: Source, intake (the market's way of taking vendors, not one application's)
See [the application document](docs/implementation/data/application-document.md#the-states-and-how-they-are-stored).

**Essential question**:
A question the product owns, that every application form asks. Purpose-built and non-removable. Most are read directly by the assignment solver, which is why they cannot be deleted - it would then have nothing to read. The vendor's names, their business name and their request are the exceptions, which the solver does not read: the name is essential because identity is, not because the solver needs it. Distinct from the custom fields an organizer adds freely.
_Avoid_: Required field (custom fields can be required too)
See [Essential question](docs/business/concepts/essential-question.md).

**Full name**:
The name on a vendor's identification, and what they are called unless they give a preferred name. One field, never split into first and last - the names organizers already collect arrive whole, and splitting them means guessing. Asked by every market, unconditionally: it does not depend on the market plan offering anything. A person's name, not a trading name.

**Offering**:
The set of choices an essential question presents, derived from the market's own plan - its dates, its sections, its table types. Frozen onto the form when the first applicant answers, so later plan edits cannot move the questions under them.

**Preferred name**:
The name a vendor chooses to be called. Asked of every vendor beside their full name and never required; where given, it is the name every screen leads with.

**Business name**:
The name a vendor trades under, asked of every applicant by a built-in optional question and shown under their name at the door; never the name a vendor is called by.
_Avoid_: Trading name, stall name, shop name (a market's own question may be worded so; the built-in one is the business name)
See [ADR 0042](docs/adr/0042-every-form-asks-a-built-in-business-name.md).

**Form version**:
The fingerprint of the application form as a vendor's page draws it, its own questions and the options its essential questions offer. The vendor's page reads it with the form and every save carries it, and a save from a page drawn from another version is refused.
_Avoid_: Form revision, which is the count of the writes of the form's questions
See [a vendor's save is held to the form they saw](docs/business/rules/a-vendors-save-is-held-to-the-form-they-saw.md).

**Required answer**:
An answer the applicant cannot submit the form without. A property of the question, enforced at the applicant's keyboard. Says nothing about whether anyone reads it afterwards.
_Avoid_: Essential (that is the product's own set of questions, and a custom field can be required too)

**Review highlight**:
An answer a reviewer reads first. The organizer marks a handful on the market, and the review card leads with them and folds the rest away behind a disclosure. A flag, not a rank.

It lives on the market rather than on the form because the form freezes at the first application, and an organizer only learns which answers they needed once they are reading real ones. Off the form it can also name essential answers, which are not form fields at all.
_Avoid_: Important field, priority (means the solver's ordering rules)
See [Review highlight](docs/business/concepts/review-highlight.md).

**Review state**:
Where an application stands in its review: open, follow-up, approved or rejected. The server reads it off the stored status and serves it on every application an organizer reads; screens read it, never the status, to decide anything.
_Avoid_: Status for the state (the stored status keeps old spellings: `under_review`, a missing status, the old offers flow's)
See [the served review state](docs/implementation/data/application-document.md#the-served-review-state).

**Reviewer**:
Someone chosen to review a market's applications, by an Admin or the owner. Chosen from the people with a role on the market or through its organization (only the market's own, to a chooser from outside the organization), and kept only for this review: being chosen is not a role. With none chosen, everyone reviews first come, first served.
_Avoid_: Assignee (an assignment is a table), the reviewer for whoever happens to have a card open (that is who holds it)
See [The review is dealt among chosen reviewers](docs/business/rules/the-review-is-dealt-among-chosen-reviewers.md).

**Share**:
The applications dealt to one reviewer, and the follow-ups they own wherever those were dealt. An application stays in the share it was dealt to after it is decided, as the record of whose it was. One that comes back to open or to a follow-up (a verdict undone, a rule's rejection returned, an applicant's edit or a re-import sending a verdict back to review) stays in that share only while its reviewer may still review, or, for a follow-up, while its owner still holds a role on the market; otherwise it is dealt again. A chosen reviewer who may no longer review here keeps their share until an Admin removes them, which deals it again; nothing removes it silently.

**Deal**:
Handing the open applications out among the reviewers, round robin in the order they arrived. Any change of reviewers deals the open applications again; a decided application stays where it is, and so does a follow-up, unless its owner is a reviewer the change removed. Every application that comes into open, or back into a follow-up by an undo, or whose follow-up is handed on, waits for the next deal, which keeps it with its reviewer while they may review, or a follow-up with its owner while they may still own one, deals it to the next reviewer in turn otherwise, and hands a follow-up on as its owner too.
_Avoid_: Assign (means giving a vendor a table)

**Waiting**:
An undecided application the next deal would move, while reviewers are chosen: open with a reviewer who is not one of the chosen reviewers (none, or a removed one), which is in nobody's share, or a follow-up whose owner holds no role on the market, which stays in its reviewer's share while they are chosen. Served on every application an organizer reads. The write that moves an application into open or back into a follow-up, or hands its follow-up on, marks it for the deal, so the next deal takes it: it keeps it with an able reviewer, or a follow-up with an owner who still holds a role here, or deals it to the next reviewer in turn. With nobody chosen able to review, a marked one keeps waiting until someone is, and a reviewer's next card deals it then. One stored waiting before every such write marked it is marked by the status migration, so the next deal takes it too.
_Avoid_: Unassigned, stranded (what waiting replaced: an application left in nobody's share for good)

**Solver-relevant answer**:
An answer the solver reads, so its change changes what the solver would do with the application; updating one is "Update info the assignment or price reads". Any changed answer, solver-relevant or not, sends a person's verdict back to open when the applicant or an import changes it. Named by `SOLVER_RELEVANT_KEYS` in `back-end/essential_fields.py`.

**These three are independent, and the glossary keeps them apart deliberately.** A required answer may be noise on a triage card; a review highlight may be optional; a solver-relevant answer may be neither. Blurring them is how the form builder grows two controls an organizer cannot tell apart.

**Vendor**:
An assigned applicant: one with an **assignment**, a table on at least one date.
_Avoid_: Vendor for an applicant who has no assignment

**Approved applicants**:
Everyone the review approved, assigned or not. There is no single word for them: say "approved applicants".
_Avoid_: Vendors (that is the assigned ones)

### Assigning

**Market date**:
One day the market runs. A **calendar day**, never an instant: a stored `YYYY-MM-DD` renders as the same day for every viewer regardless of timezone.

**Section**:
A named block of tables within the venue, carrying a tier, a location, and a count. Tables are generated from sections. A vendor ranks sections as a preference, and may be assigned outside their top choice.
Where its location has a **layout** started in Draft, its count is the number of the layout's tables in it, never typed; a **layout that follows the plan** leaves the typed count as it is.
_Avoid_: Area, zone, block

**Tier**:
A price band. **Determines what an applicant pays for a table on a given day**, which is why it is a hard filter: a vendor is never assigned at a tier they did not accept, even if that leaves them unassigned.
_Avoid_: Level, class, grade

**Location**:
Where a section sits in the venue. Descriptive; the solver does not filter on it.

**Layout**:
A location's floorplan, its scale, and the tables placed over it, each a real table of the plan: of a section, of a table type, with its number in its section. One per location; the code and the routes call it a floorplan.
A layout started in Draft decides its sections' counts; one started after Draft follows the plan.
_Avoid_: Floorplan (in anything an organizer reads), map (the drawing of a layout, not the layout)
See [Layout](docs/business/concepts/layout.md).

**Layout that follows the plan**:
A layout started after Draft: it draws the seats the plan already settled, each section holding at most its count of tables numbered 1 to that count, and never counts them.
_Avoid_: Settled layout (a layout started in Draft is settled too, once the market leaves Draft)

**Table**:
One physical table on one market date. Holds either one full-table vendor or two half-table vendors.
See [Placement and pin](docs/business/concepts/placement-and-pin.md).

**Table code**:
A table's name: its section, a space, then its number within that section - "Front Row 1".
Built in exactly one place (`table_code_for` in `back-end/datatypes.py`), because it is both the label an organizer reads and the key a stored assignment is matched against.
_Avoid_: Table number, table ID, "Front Row1"

**Table type**:
The physical kind of a table, such as its size. A property of an **individual table, not of its section** - any table in any section may be any type - so only a layout can describe it. A market's types are a name, a width and a depth, and a layout gives each of its tables one; the application form and the solver still read one stubbed type until a follow-up makes them read the market's.
_Avoid_: Table choice (a different concept, below)

**Table choice**:
Whether a vendor wants a full table, a half table, or either. Not a preference about table _type_.
Stored as a code (`full`, `half`, `either`) and read back to a human as the sentence the applicant chose: "A whole table to myself", "Half a table, shared", "Either is fine".
Those sentences are the name of the thing - the CSV importer matches an imported column against them, and the review queue prints them - so the pairing lives in one place per side (`TABLE_CHOICE_LABELS` in `back-end/essential_fields.py`, `TABLE_CHOICES` in `front-end/src/utils/essentialFields.ts`) and the two must stay in step.
_Avoid_: Table size, table preference, showing the stored code to anyone

**Assigned as**:
What a vendor actually got: "Full Table", "Half Table (Left)", "Half Table (Right)".
A different concept from **table choice**, which is what they asked for - an "Either is fine" applicant is assigned as one or the other.
_Avoid_: Using the applicant's sentence for an outcome, or "table choice" for either one alone
See [Placement and pin](docs/business/concepts/placement-and-pin.md).

**Table sharing**:
Two half-table vendors assigned to the same table. A vendor may name a preferred partner by email; one who names nobody may be paired with a stranger.
See [Table sharing](docs/business/concepts/table-sharing.md).

**Assignment**:
One applicant's table on one date: what they were given, by the solver or by hand.
Assigning by hand is assigning: an organizer who puts someone at a table, or moves or frees them, changes their assignments.
The Assignment phase and tab keep the name for the whole job; under the tab, the page where the **Assignment rules** are set and tables are allocated is **Settings** (headed "Assignment settings"), and its sibling page, where the assignments are read and changed, is **Assignments**.
_Avoid_: Assignment for the solver's whole output (that is the **table allocation**); placement, placed and placing (all now **assignment**, **assigned** and **assigning**)
See [Assignment](docs/business/concepts/assignment.md).

**Assigned / unassigned**:
An applicant is assigned when they have an assignment on at least one date, and unassigned when they have none.
Being assigned implies being approved; until approving on assigning lands, an applicant assigned by hand without approval is marked "Not approved".
_Avoid_: Placed, unplaced, seated

**Table allocation**:
What the solver produces for the whole market: every assignment it makes in one run. "Allocate tables" runs it; assignments made by hand are kept, and new **assignment rules** take effect only when tables are allocated again.
_Avoid_: Assignment, assignment results, "run the assignment"

**Pins only**:
An assignment made of tables assigned by hand, with no table allocation run yet; results cannot be published on it.
_Avoid_: "a run", "allocated"

**Changed since results**:
An assignment changed by hand after Publish results, so some vendor's page now says something other than it said when results were published.

**Assignment rules**:
The organizer's inputs to the solver: the **Priority**, the **Max assignments per vendor**, and how many of a section's tables may be split between half-table vendors. What the organizer sets before allocating tables, as distinct from the **table allocation** it produces.

**Priority**:
The organizer's ordered rules for who gets assigned first when demand exceeds tables. Each rule names a target - one of their own form questions, or a built-in fact about the application such as when it was submitted - and an ordering over that target's values.

**Max assignments per vendor**:
The organizer's ceiling on how many days any one vendor may be assigned, bounded by the market's own date count. A hard limit set by the market, distinct from the vendor's own `max dates` answer; the effective cap is the lower of the two.

### Paying

**Table-day**:
One vendor's one market date, the unit an amount owed is kept by.
_Avoid_: Booking, "line" for the stored record

**Amount owed**:
What a table-day owes: the seat's price by the pricing, unless an Admin set it.
_Avoid_: Fee, balance

**Set by hand**:
An amount owed an Admin chose, $0 being a waiver; it stays through a move and a free, and goes when a run drops the day.

**Freed line**:
A table-day whose table was freed, kept as the seat stood, still owed.

**Waived by the free**:
A freed line owing $0 because the free ticked "Also remove its ... from what they owe?"; seating the day again takes it back.

**Balance state**:
How what a vendor paid compares with what they owe: owes, paid in full, paid more than owed, or none; the server's to read.
See [Payments, and what a vendor owes](docs/implementation/data/payments.md).

### At the door

**Check-in**:
The record that a vendor came on one market date: when, who made it (an organizer at Attendance, or, where the **self check-in switch** is on, the vendor on their vendor page with the **door code**), and the **table code** of the seat they held when it was made.
One per vendor per date; undoing it deletes it, and a checked-out one is not undone until its **check-out** is. Made only in Market Days, and never for a date that has not begun anywhere.
_Avoid_: Attendance for one record (Attendance is the page), arrival
See [Attendance and the door](docs/implementation/modules/attendance-and-door.md).

**Check-out**:
The three fields on a **check-in**'s record that say the vendor left: when, and who made it (an organizer at Attendance, or the vendor on their vendor page with the **door code**).
Undoing it clears them and leaves the check-in. Attendance's map and its filters read it: the map draws a checked-out vendor's table in a darker shade, and the list shows them under "Checked out", not "Checked in"; a checked-out vendor still came, in every count and every **roster state**.
_Avoid_: departure, sign-out

**Door code**:
The market's one live code, shown at the entrance as a QR code and as six characters, that a vendor types or scans to check themselves in, and types to check themselves out: their proof that they are at the door. A new one ends the old one and every poster of it.
It works only while the **self check-in switch** is on, and is kept while it is off.
_Avoid_: Check-in code, PIN, password

**Self check-in switch**:
The market's one switch, "Vendors check themselves in and out", that lets vendors check themselves in and out on their vendor page. Off until someone who may check vendors in turns it on, on the door code's screen in Market Days; while it is off only organizers check vendors in and out.
_Avoid_: Self-service, kiosk mode, vendor check-in toggle

**Roster**:
Every vendor the stored assignment places on a market date, and where each stands at the door that day: what Attendance lists, and what the door's counts count.
_Avoid_: Guest list, attendance list (that was only who came)

**Roster state**:
Where one vendor stands at the door on one date: **expected** (a seat and no check-in), **here** (a check-in made at the seat they hold), **here at another table** (a check-in made at a table they no longer hold, after a move or a swap), or **here with no table** (a check-in and no seat that day, after a free).
_Avoid_: a row that reads "Checked in <time>" for here at another table with no "at table <code>" on the line after the chip, which hides where they went

**Day map**:
The drawing of a location's **layout** on one **market date**, each table drawn by who holds it that day.
_Avoid_: Floorplan, seating chart

**Public map**:
The **day map** the **market page** shows while the map is open, to anyone with no sign-in, showing only the answers the organizer chose to publish: a public name, a website and an Instagram handle.
Off until an Admin turns it on, and open only once results are out and until the market is archived.
Its address may name one table, and one half of a shared table, so a vendor's link or QR code opens their half alone.
_Avoid_: Vendor map, directory; "vendor map" is only the page's subtitle to visitors (Daniel's design), never a name for the page in code or docs
See [The public map](docs/implementation/modules/public-map.md).

**Vendor search**:
The "Find a vendor" search with a dropdown on the **public map**, over a vendor's public name, website, Instagram handle, table code and section name only; never over an email address or a person's name.
_Avoid_: Vendor filter, vendor lookup
See [The public map page](docs/implementation/modules/public-map-page.md#the-vendor-panel-and-its-search).

### Accounts

**Human check**:
The check that a person, not a script, is asking (Cloudflare Turnstile), asked on every vendor code request and organizer sign-up, and on a sign-in past its per-address limit.
Most people never see it; a person Cloudflare is unsure of ticks one box.
_Avoid_: captcha, Turnstile, in what a person reads (the request field `captcha_token` and the `captcha` modules keep their names)
See [ADR 0045](docs/adr/0045-turnstile-is-the-one-human-check.md).

**Sign-in limit**:
A count of tries in a fixed window, per caller, per caller and address, per address alone, or, for an invitation, per inviter, kept in the database and naming nobody.
A sign-in that checks a secret says to wait only for one caller's own tries at an address; past the address's own count it asks the **human check** instead.
_Avoid_: rate limit, throttle, lockout, in what a person reads
See [ADR 0046](docs/adr/0046-a-sign-in-limit-never-shuts-out-the-person-it-protects.md).

**Sign-in secret**:
What a mail carries to an organizer's account so they can sign in or settle the account: its sign-in code, reset link or verification link.
The server keeps one record of a sign-in secret, never the secret itself but its hash, in one of four states: being mailed, live, used or discarded.
_Avoid_: token, OTP, as names of the record
See [the sign-in secrets](docs/implementation/data/users-and-email.md#the-sign-in-secrets).

**Sign-in**:
One signed-in browser of an organizer, by password or by code, with "Remember me" or without it.
The server keeps a record of each sign-in, ended by Sign out, by a new sign-in in the same browser, by Sign out everywhere, by a password reset or by deleting the account, and at the end of its 12 hours or 30 days.
_Avoid_: session, for the product's term, since Flask's session is one carrier of it
See [a sign-in is kept on the server](docs/implementation/data/users-and-email.md#a-sign-in-is-kept-on-the-server).

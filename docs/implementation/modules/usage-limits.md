---
layer: implementation
kind: module
describes:
  - back-end/api/floorplans.py#_within_the_bytes_quota
  - back-end/api/markets.py#assignment_run_refusal
  - back-end/api/markets.py#create_owned_market
  - back-end/api/markets.py#organization_market_count
  - back-end/api/markets.py#organization_market_ids
  - back-end/api/organizations.py#_organizations_owned_by
  - back-end/api/organizations.py#create_organization
  - back-end/api/users.py#_SIGN_UP
  - back-end/app.py#check_public_endpoint_defenses
  - back-end/application_status.py#_holding_a_place_for
  - back-end/application_status.py#_refuse_past_the_limit
  - back-end/csv_proposal.py#_ask_typesafe
  - back-end/lookup_indexes.py
  - back-end/services/gridfs_service.py#bytes_held_for_markets
  - back-end/sign_in_limits.py#SIGN_UP_PER_CALLER_DAY
  - back-end/tests/real_mongo/test_the_quotas_hold_under_a_burst.py
  - back-end/tests/test_answer_and_note_lengths.py
  - back-end/tests/test_applications_per_market.py
  - back-end/tests/test_daily_caps.py
  - back-end/tests/test_usage_limits.py
  - back-end/usage_limits.py
  - docker-compose.yml
---

# Usage limits

What an organization or an account may hold ([the rule](../../business/rules/what-an-organization-may-hold.md)), and the runs it may ask of the solver ([assign runs only in assignment](../../business/rules/assign-runs-only-in-assignment.md#the-days-cap)).
[`usage_limits.py`](../../../back-end/usage_limits.py) holds every number and every sentence but the sign-up day count's, so a route only asks and says what it is told.
The module also holds the limits of a market's applications, the lengths of an answer and a note, and the daily caps on assignment runs and TypeSafe proposals, which the routes of those features call.

## The table

| Constant                                  | Value       | Counts                                                                                                                 | Asked by                                                                                                |
| ----------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `MARKETS_PER_ORGANIZATION`                | 50          | live markets of the organization, any phase (`organization_market_count`)                                              | `create_owned_market`, after the approval gate                                                          |
| `ORGANIZATIONS_OWNED_PER_ACCOUNT`         | 10          | live organizations whose `people` holds the account as `owner` (`_organizations_owned_by`)                             | `create_organization`, after the name check                                                             |
| `FLOORPLAN_BYTES_PER_ORGANIZATION`        | 200,000,000 | the sum of `length` of `floorplan_images.files` whose `metadata.marketId` is a live market of the organization         | the floorplan upload, before any image is stored                                                        |
| `SIGN_UP_PER_CALLER_DAY`                  | 100         | sign-ups from one caller in a UTC day, key `sign-up:caller-day`                                                        | `sign_in_limits.MailBounds.caller_refusal`, after the quarter's own limit                               |
| `APPLICATIONS_PER_MARKET`                 | 2,000       | the market's applications, any origin (`count_applications_for_market`)                                                | `application_status._upsert`, and the import's whole-file check                                         |
| `ANSWER_CHARACTERS`                       | 10,000      | the characters of one text answer, custom or essential, after it is trimmed                                            | the per-question validators of `application_write.py` and `essential_fields.py`                         |
| `NOTE_CHARACTERS`                         | 10,000      | the characters of an organizer's note, after it is trimmed                                                             | `vendor_notes.write_note`                                                                               |
| `ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY`    | 50          | solver runs of one organization in a UTC day, key `assignment-runs:organization-day`, a failed or refused run included | `api/placements.run_assignment` and `api/markets.get_assigned_market`, through `assignment_run_refusal` |
| `TYPESAFE_PROPOSALS_PER_ORGANIZATION_DAY` | 20          | Google Form proposals of one organization in a UTC day that asked TypeSafe, key `typesafe-proposals:organization-day`  | `csv_proposal._ask_typesafe`, through `propose`                                                         |

The sign-up count lives in [`sign_in_limits.py`](../../../back-end/sign_in_limits.py)'s `LIMITS`, with the others, so it is bounded, pruned and tested as they are ([users and the one spelling of an address](../data/users-and-email.md)).

## The daily caps

The two daily caps are `SignInLimit`s of one day, counted by `sign_in_limits.count_attempt` on the same TTL'd `sign_in_attempts` collection as the sign-up day count, one counter per organization and UTC day.
`daily_cap_refusal(limit, organization_id)` counts the attempt and answers the seconds to the next 00:00 UTC once the day's count is past the limit, or `None`; the attempt that is refused is counted too.
Nothing is read or counted while `limits_on()` is false.
An organization is counted by its id, so two organizations count apart, and a market with no organization counts under the empty id.

- Assignment runs: `assignment_run_refusal` answers the 429 `Retry-After` response, with "<organization> has run the assignment 50 times today, the most a day allows. It can run again in <wait>."
  `run_assignment` (`POST /markets/:id/assignment`) asks it after the permission and phase checks and before anything that can fail, so a run that fails still counts and a 403 or a 409 does not.
  `get_assigned_market` (`GET`) asks it before it reads the solver's input when its asker may allocate tables, and counts against the same day; a Viewer's `GET` is not counted.
  Both routes answer through `app.answered`, which sends a `Response` as it is and jsonifies anything else.
- TypeSafe proposals: `propose` in [`csv_proposal.py`](../../../back-end/csv_proposal.py) passes `_ask_typesafe` a `daily_cap` function, which `_ask_typesafe` calls only when a key is configured and there is a question to ask, before asking.
  A proposal with no key, or with nothing to ask, is not counted.
  Past the cap nothing is asked, so the proposal is made by the rules alone: every row TypeSafe would have asked about, and the plan check TypeSafe would have settled, carries `TYPESAFE_USED_CHECK`, "TypeSafe's checks for today are used", and the answer holds `typesafe: {asked: false, dailyUsed: true, retryAfter}`.
  The review step says the wait in words from `retryAfter` with the front end's own `waitInWords`.

## How a refusal is made

Each quota's and length's `*_refusal` function answers the sentence to say, or `None` when the limit is met, and the route turns it into its answer: a 400 `BadRequestError` for a market and an organization, `{"error": ...}` with 400 for the floorplan route, which does not raise.
A count is passed as a function, not a number, and is called only when `limits_on()`, so nothing is read while the quotas are off.
A quota is a refusal at the count: `held() < limit` passes, so the 50th market is made and the 51st refused.
A byte quota passes when `used + adding <= limit`, so an upload to exactly 200 MB passes.
A market's applications are refused at the count too: the 2,000th is kept and the 2,001st refused.
A text answer or a note passes at exactly 10,000 characters and is refused at 10,001, counted after it is trimmed.
A floorplan PDF is checked as the sum of its pages, before the first page is stored, so a refused PDF leaves nothing behind.
The sentence says whole megabytes, rounded down, with a thousands separator.

## The switch

`DISABLE_USAGE_LIMITS` turns the quotas and the daily caps off, so the E2E suite's many markets, uploads and runs are not counted.
It is in `deployment.LOCAL_SWITCHES`: a deployed host refuses to boot with it set, and a local boot warns of it (`warn_when_off`, called from `check_public_endpoint_defenses`).
Unlike `DISABLE_CAPTCHA` it is not gated by `ALLOW_INSECURE_LOCAL_DEV`, since it opens no way into an account.
`docker-compose.yml` sets it to `true` unless the caller passes `DISABLE_USAGE_LIMITS=false`; [testing](../../TESTING.md) says how to start a stack with the limits on.
The unit tests run with the limits on, since the conftest pops every local switch but the insecure-local-dev hatch, `DISABLE_USAGE_LIMITS` among them.
The answer and note lengths and the sign-up day count do not follow the switch: they bound what one request carries, and the sign-up count is a sign-in limit.

## How it is counted

- Markets: `count_documents` on the organization's live markets, by `organization_id`, which `lookup_indexes.py` already indexes.
- Organizations: `count_documents` on live organizations with `people.<account>` equal to `owner`.
  `create_organization` leaves out the organization a retried claim is making, so a retry is not refused for itself.
- Floorplan bytes: `organization_market_ids` lists the organization's live markets, and `bytes_held_for_markets` sums `length` over their images with one query on `metadata.marketId`.
  The index on `floorplan_images.files` for that field is built with the lookup indexes ([lookup indexes](../data/lookup-indexes.md)).
- Applications: `count_applications_for_market` on the market, which the applications' lookup indexes already serve.
  `_refuse_past_the_limit` in `application_status.py` asks it from `_upsert`, the one door of every new application, under a place from `_holding_a_place_for`, so the vendor's first save, an import row and an added vendor are all met by it: the refusal is a `MarketFull`, a 409 `ConflictError`, and an application the market already holds still saves.
  The import asks `import_refusal` once for the file, with the number of addresses it would add (new, distinct, from rows that are not refused), and a file that would pass the limit is refused 400 before the mapping or any row is written.
  A market that fills mid-import skips each later new row with the same sentence, and the rows already written stay.
- Answers and notes: `answer_refusal` is the last step of each text question's validator, for the vendor's save, an organizer's update of an answer and an import row's reasons alike, so one check serves all three; an answer an organizer never touched is not judged again.
  `write_note` asks `note_refusal` before it writes, a 400 `BadRequestError`.

## A quota holds exactly under a burst

A count read and then a write would let N requests at a quota's edge all pass, so each write of a quota takes a place first.
`usage_limits.reservation(key, weight)` is a context manager around the write: it queues the request on one document of the `quota_reservations` collection, and the write is made inside it.
The document's `_id` is the key of the quota's subject: `markets:<organization id>`, `organizations:<owner id>`, `floorplan-bytes:<organization id>` and `applications:<market id>`.
Taking a place is one atomic `find_one_and_update` that `$push`es `{id, weight, expires}`, with `upsert`, and answers the document after it; a first upsert that meets a `DuplicateKeyError` is retried once.
The request is told `ahead`, the summed weight of the unexpired places before its own, and asks its quota with `count() + ahead` in place of `count()`: the unchanged `*_refusal` functions admit when `count + ahead + weight` is within the limit.
Two requests never see each other behind them, so of any burst the first ones to take a place are admitted up to the limit and the rest are refused, and the collection is never past the limit.
Leaving the context `$pull`s the request's place, written or refused alike, and deletes the document when no place is left, so the collection is empty at rest and needs no index.
A place expires after `RESERVATION_SECONDS`, 300, and the next request to take a place on that key drops the expired ones, so a request that dies between taking a place and leaving it holds a place for five minutes at most.
While `limits_on()` is false the context yields 0 and touches no database.

- The one cost is over-refusal at the very edge of a burst: a request behind one that is then refused for another reason may be refused for the place that is already gone, and a retry is let through.
  A quota is never over-admitted.
- An upload's weight is its bytes: a PDF takes the sum of its pages in one place, before the first page is stored.
- A new application takes a place in `_upsert` through `_holding_a_place_for`, and an application the market already holds takes none, so an applicant's save, or a first save that loses a race to their own, never meets the limit.
- An import takes a place for each new row, through the same `_upsert`.
  Its whole-file `import_refusal` stays a first check that spares a file that cannot fit; a row that no longer fits is left out with the market-full sentence and the rows already written stay.
  One place for the whole file would sit ahead of the file's own rows and refuse them.

## Accepted

- An orphaned image counts: one uploaded and never attached to a layout holds its market's organization's bytes until the market is deleted, which removes every image by `metadata.marketId`.
  An image with no `marketId` counts for nobody and is deleted by nobody.

## Tests

[`test_usage_limits.py`](../../../back-end/tests/test_usage_limits.py) covers the switch, each quota at and past its limit, the byte sum over two markets of one organization and none of another's, and the sign-up day count.
It stores bytes directly, since one upload is capped at 4 MB.
[`test_daily_caps.py`](../../../back-end/tests/test_daily_caps.py) covers the 50th run and the 51st, the 429 with its `Retry-After` and sentence, a failed run and a refused one counting, a 403 and a 409 not counting, both routes sharing one count, two organizations counting apart, the 20th and the 21st proposal, the used check on the rows and the plan, an unconfigured TypeSafe and a proposal that asks nothing not counting, and the switch counting nothing.
[`test_the_quotas_hold_under_a_burst.py`](../../../back-end/tests/real_mongo/test_the_quotas_hold_under_a_burst.py) races ten threads at the last place of each quota on a real MongoDB, which the hermetic fakes cannot do, and `test_usage_limits.py` also covers the reservation's queue with a fake.
[`test_applications_per_market.py`](../../../back-end/tests/test_applications_per_market.py) covers the first save, an added vendor and the import at and past the limit, an existing application still saving, the whole-file refusal writing nothing, and two first saves racing at the edge.
[`test_answer_and_note_lengths.py`](../../../back-end/tests/test_answer_and_note_lengths.py) covers a custom answer, each essential text answer, an organizer's update, an import row and a note at 10,000 and 10,001 characters.

## Where it is kept

- [`api/markets.py`](../../../back-end/api/markets.py): `create_owned_market` asks the market quota under a place, `organization_market_count` counts and `organization_market_ids` lists the markets whose images are summed.
- [`api/organizations.py`](../../../back-end/api/organizations.py): `create_organization` asks the organization quota under a place and `_organizations_owned_by` counts.
- [`api/floorplans.py`](../../../back-end/api/floorplans.py): `_within_the_bytes_quota` asks the byte quota, under a place of the upload's bytes, before any image is stored.
- [`usage_limits.py`](../../../back-end/usage_limits.py): `reservation` and the four keys.
- [`services/gridfs_service.py`](../../../back-end/services/gridfs_service.py): `bytes_held_for_markets` sums the stored lengths.
- [`application_status.py`](../../../back-end/application_status.py): `_refuse_past_the_limit` asks the applications quota for every new application; [`csv_import.py`](../../../back-end/csv_import.py) asks it once for the whole file.
- [`application_write.py`](../../../back-end/application_write.py), [`essential_fields.py`](../../../back-end/essential_fields.py) and [`vendor_notes.py`](../../../back-end/vendor_notes.py): the answer and note lengths.
- [`api/users.py`](../../../back-end/api/users.py): `_SIGN_UP` gives the sign-up its day count.
- [`app.py`](../../../back-end/app.py): `check_public_endpoint_defenses` warns at boot when the limits are off.
- [`lookup_indexes.py`](../../../back-end/lookup_indexes.py): the index on `floorplan_images.files`.
- [`docker-compose.yml`](../../../docker-compose.yml): the local stack's default for the switch.
- [What an organization may hold](../../business/rules/what-an-organization-may-hold.md): the rule, in the organizer's terms.

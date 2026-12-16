---
layer: business
kind: rule
describes:
  - back-end/usage_limits.py
---

# What an organization may hold

An organization holds at most 50 live markets, in any phase, and an account owns at most 10 live organizations.
An organization stores at most 200 MB of floorplan images over its live markets, a megabyte being a million bytes.
One caller sends at most 100 sign-ups in a UTC day.
A market holds at most 2,000 applications, and a text answer or a vendor's note is at most 10,000 characters.
Each quota refuses with one sentence, and what was refused is not written; past the TypeSafe cap the proposal is made by the rules alone, and an import that fills its market skips the rows left.

## Why

Anyone with a verified address may make an organization, and an approved one may then make markets, upload floorplans and run the costly assignment and TypeSafe calls.
Without a ceiling one account, or one script, could fill Conventioner's one database for every club.
The limits sit far above a club's real use, so no organizer meets one, and below what a script reaches.
[Only an approved organization creates markets](only-an-approved-organization-creates-markets.md) keeps strangers out; these keep an approved organization, and an account, bounded.

## The limits

| What is limited                                    | Limit  | How it is refused                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live markets of an organization, in any phase      | 50     | 400, "{organization} holds 50 markets, the most an organization may hold. Delete a market it no longer needs to make room."                                                                                                                                                                                           |
| Live organizations an account owns                 | 10     | 400, "You own 10 organizations, the most one account may own. Delete one you no longer need to make room."                                                                                                                                                                                                            |
| Floorplan bytes of an organization's markets       | 200 MB | 400, "{organization}'s floorplans take {used} MB of the 200 MB an organization may store. Remove a floorplan it no longer needs, or send a smaller file."                                                                                                                                                             |
| Sign-ups from one caller in a UTC day              | 100    | the sign-up's own "too many" answer, 429 with `Retry-After`                                                                                                                                                                                                                                                           |
| Applications in a market, from any origin          | 2,000  | 409, "This market holds 2,000 applications, the most a market may hold. Take the rest in another market."; an import that would pass it is refused whole, 400, "This file would bring the market to {total} applications, past the 2,000 a market may hold. Send a smaller file, or take the rest in another market." |
| Characters of one text answer                      | 10,000 | 422 on the vendor's save and 400 on an organizer's update, "'{label}' can be at most 10,000 characters."; an import row is skipped with the same sentence                                                                                                                                                             |
| Characters of one vendor note                      | 10,000 | 400, "A note can be at most 10,000 characters."                                                                                                                                                                                                                                                                       |
| Assignment runs of an organization in a UTC day    | 50     | 429 with `Retry-After`, "{organization} has run the assignment 50 times today, the most a day allows. It can run again in {wait}."; a failed run counts                                                                                                                                                               |
| TypeSafe proposals of an organization in a UTC day | 20     | none refused: past 20 the proposal is made by the rules alone, its rows and plan saying "TypeSafe's checks for today are used"                                                                                                                                                                                        |

The 51st market, the 11th organization and an upload that takes the total past 200 MB are refused; the 50th, the 10th and an upload to exactly 200 MB are let through.
A 2,000th application is let through and the 2,001st refused, for the vendor's first save and a vendor added by hand alike; an application the market already holds still saves.
An answer or a note of exactly 10,000 characters is kept and one of 10,001 refused.
The 51st run of the assignment in a day is refused and the 21st Google Form proposal is made without TypeSafe; both days end at 00:00 UTC, and each organization counts apart.
A market or an organization that is deleted stops counting at once, so deleting one makes room.
Only organizations the account owns count towards its 10: one it is merely a member of does not.
A market's floorplan images count while the market is live, and stop counting when it is deleted, which deletes them.

## What stays unlimited

The limits count what a person keeps, and the two daily caps what a person asks of the costly calls; nothing else a person does in a market is counted, and a club with 50 markets may run them all at once.
Revoking an approval does not lower what an organization already holds; it only stops new markets.

## Accepted

- A concurrent burst of N requests at a quota's edge may all pass, leaving the limit plus N - 1: the count is read and the write follows with no lock between.
  A quota bounds one account only up to its concurrency; the two daily caps count atomically and hold exactly.
- An image uploaded and never attached to a layout counts against its market's organization until the market is deleted.
  An image with no market counts for nobody and is deleted by nobody.

## Where it is kept

- [Usage limits](../../implementation/modules/usage-limits.md): the numbers, the sentences, how each is counted and the switch that turns the quotas off locally.
- [Organization approval](../../implementation/modules/organization-approval.md): the gate these sit beside.
- [`usage_limits.py`](../../../back-end/usage_limits.py), which holds every number and every sentence but the sign-up day count's, kept in [`sign_in_limits.py`](../../../back-end/sign_in_limits.py).

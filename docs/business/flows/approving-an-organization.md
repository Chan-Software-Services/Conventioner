---
layer: business
kind: flow
describes:
  - front-end/e2e/an-approval-link-lets-a-club-create-markets.spec.ts
  - front-end/src/__tests__/ApprovalLinkView.test.ts
  - front-end/src/__tests__/ApprovalsView.test.ts
  - front-end/src/__tests__/theAppBarsApprovalsLink.test.ts
  - front-end/src/utils/siteAdmin.ts
  - front-end/src/views/ApprovalLinkView.vue
  - front-end/src/views/ApprovalsView.vue
---

# Approving an organization

**Who:** Conventioner's site admin, who approves; and a club's member, who uses the link the site admin sent them.
**Where they start:** the site admin, "Approvals" in the app bar, or `/organizations/approvals`; the club's member, the approval link they were sent, at `/organizations/approval`.
**Serves:** [only an approved organization creates markets](../rules/only-an-approved-organization-creates-markets.md).

An organization creates markets only while it is approved.
The site admin, a person the deployment names, approves an organization by hand from a page that lists every one, or sends a club a link with which one of its people approves their own organization.
How the back end keeps it is [organization approval](../../implementation/modules/organization-approval.md).
The site admin's page is [`ApprovalsView`](../../../front-end/src/views/ApprovalsView.vue) and the club's is [`ApprovalLinkView`](../../../front-end/src/views/ApprovalLinkView.vue); the bar shows the first's link while [`siteAdmin`](../../../front-end/src/utils/siteAdmin.ts) is true ([the app bar](../../implementation/modules/app-bar.md), [every address](../../implementation/conventions/every-market-page-has-an-address.md#the-addresses)).

## S1. The site admin approves, from the Approvals page

**Status:** Works (walked live).
**Task:** "Let this club create markets."

1. "Approvals" in the app bar, the last place in it, shown to the site admin alone.
   Nobody else sees the link, and the address answers an organizer who is not the site admin with "Only Conventioner's site admin does this." where the list would be.
2. The page, headed "Approvals", lists every organization, as the organizer's own list does ([B1](organizations.md#b1-create-an-organization)): a line counts them, past 12 a field, "Find an organization", finds by any part of a name or its owner's address, and the list shows 50 at a time.
   A row says the organization's name, its owner's address, how many markets it holds and where it stands: "Not approved", or "Approved" with how, "by you" to the site admin who approved it and by that admin's address to another, "by link", "as made", "before approvals" or "for test markets".
3. "Approve" on an unapproved row approves it at once and asks nothing, since an approval hurts nothing and is undone by Revoke.
4. "Revoke" on an approved row asks first, in a destructive dialog opening on Cancel: "Revoke <name>'s approval?", "It can no longer create markets. Its markets go on as they are."
   Revoking stops new markets and nothing else.
   An approved organization still holds at most 50 markets ([what an organization may hold](../rules/what-an-organization-may-hold.md)).
5. Each write holds its button while it sends, so two presses make one request, and the list is read again after it.
   A refusal is said in the row, or in the dialog for a revoke, and changes nothing.

A failed read of the list says why, with "Try again", and the page draws nothing else.

## S2. The site admin makes an approval link

**Status:** Works (walked live).
**Task:** "Let a club approve itself."

1. Under the list, "Approval links", "Make an approval link".
2. A dialog shows the link once, in a field of its own, with "Copy" and the words "Anyone with this link can approve one of their organizations, once, until <date>. It is shown only now."
   It is not kept anywhere, so closing the dialog drops it, and a lost link is withdrawn and made again.
   A link lasts 14 days.
3. Below the button, the links still waiting are listed with when each was made and when it ends, never their address.
   "Withdraw" asks first, "Withdraw this approval link?", "Nobody can use it any more.", and the list is read again after it.
   With none waiting the page says "No approval links are waiting."

## S3. A club's member uses the link

**Status:** Works (walked live).
**Task:** "Approve our club with the link we were sent."

1. The member opens the link.
   The token sits in the address after a `#`, so no server log holds it; the page moves it out of the address into the tab's session storage, so a refresh, and the round trip through sign-in, keep it.
2. Signed out, the page says "Sign in, or create an account, to use this approval link." and "After creating an account, open the link again.", with "Sign in", which returns to this page.
3. Signed in, the page reads the link without using it up and asks "Which organization can create markets?", offering each organization of theirs the link may approve, and "A new organization" with a name field, for a club with none yet.
4. "Approve" approves the one chosen, or makes the new one and approves it, once for two presses, and says "<name> can now create markets." with a link to Markets.
5. Once approved, the link is spent: whoever opens it again, or the same person a second time, reads "This approval link has been used, has run out, or was withdrawn. Ask for a new one." and never which of the three it was.

A refusal while approving, such as a new organization's name the member already holds, is said in the form and keeps the token, so the member changes the name and presses again.
A reload after the claim was made but not finished, by a cut between the two, reads the claim back: the one organization, chosen, with no "A new organization" (a new organization not yet made asks its name again), and "Approve" finishes it.
A failed read says why with "Try again".
Open with no token in the tab, the page says "Open the approval link you were sent."
A link opened in a tab that is already on this page only changes the address's fragment; the page takes that new token as it took the first, and reads it.

## Covered by

- [`ApprovalsView.test.ts`](../../../front-end/src/__tests__/ApprovalsView.test.ts) for the rows, the field past 12 and the pages of 50, the 403 sentence, Approve and Revoke once for two presses and a refusal said, the link shown once, the waiting links and Withdraw
- [`ApprovalLinkView.test.ts`](../../../front-end/src/__tests__/ApprovalLinkView.test.ts) for the token leaving the address, the signed-out sentences, the choices, Approve once for two presses, a refusal that keeps the token, an ended link, a reload that finishes an unfinished claim, a second link opened in the same tab and no token
- [`theAppBarsApprovalsLink.test.ts`](../../../front-end/src/__tests__/theAppBarsApprovalsLink.test.ts) for the link in the bar and the sheet for the site admin alone, and `siteAdmin` set by the session probe or a sign-in and cleared by sign-out
- [`an-approval-link-lets-a-club-create-markets.spec.ts`](../../../front-end/e2e/an-approval-link-lets-a-club-create-markets.spec.ts) for the whole of S2 and S3 with the real back end, at a desk and on a phone: the site admin makes a link and reads it from the dialog, a club told it may not create markets, the link opened signed out and again after sign-in, the club approving its organization and making a market, the link spent, and Revoke leaving the market listed
- [the screen sweeps](../../design-system.md#what-keeps-this-true) for Approvals with a link made, each confirmation asked, and the approval link's page signed out, ended, with no link and choosing an organization, at a desk and on a phone

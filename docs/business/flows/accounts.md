---
layer: business
kind: flow
describes:
  - front-end/src/components/SignInMessage.vue
  - front-end/src/views/EmailVerificationView.vue
  - front-end/src/views/LoginView.vue
sources:
  - E26/F01/S01
  - E32/F03/S04
  - bug/22
  - bug/44
  - E38/F11/S01
  - E38/F14/S01
  - E38/F14/S02
  - E47/F02/S01
---

# Accounts

**Who:** an organizer, or someone about to become one; vendors have no account (they sign in per market with a code, [H3](applying-online.md#h3-vendors-apply-online)).
**Where they start:** `/login` ([`LoginView.vue`](../../../front-end/src/views/LoginView.vue)), which has three tabs: Sign in, Register and Sign-in code.
The three are a tab list, not a row of buttons (bug 44): each has the tab role, the open one is the selected one, the Left and Right arrow keys open the one before or after, wrapping at the ends, Home and End open the first and the last, and the focus follows, since only the open tab is in the tab order.
The pages that get an organizer in fit a phone, since the door on market day sits behind sign-in, and so does the Markets list sign-in lands on ([C1](finding-a-market.md#c1-signing-in-lands-on-markets), T148; [the design language](../../design-system.md#layout); `sign-in-fits-a-phone.spec.ts`).
**Serves:** [A request can only do what its session may](../intents/a-request-can-only-do-what-its-session-may.md).

An account is one email address: an address differing only in case or spacing is the same account ([users, and the one spelling of an address](../../implementation/data/users-and-email.md#one-address-is-one-account)).

## A1. Register and verify an organizer account

**Status:** Works; a signed-out person sees the confirmation at step 4 since bug 22 was fixed (`auth.spec.ts`, `account-links.spec.ts`), and since E32/F03/S04 a double click makes one account and one email, and two sign-ups racing for one address make one account (`a-signup-is-sent-once.spec.ts`).
Steps 1 to 3 were walked live as far as reCAPTCHA, the human check before Turnstile, allowed (the slot-1 stack had real keys and refused automated browsers).
**Task:** "Create an account for yourself."

1. Go to `/login` and choose the Register tab.
2. Enter email, password (at least 8 characters) and the same password again; choose "Create account", which reads "Creating account…" and is disabled until the answer lands.
3. Expect a success message asking them to check their email to verify the account; the line under "Create account" already says sign-in waits until the emailed link is followed.
4. Open the emailed link, which lands on `/verify-email` ([`EmailVerificationView.vue`](../../../front-end/src/views/EmailVerificationView.vue)); expect confirmation and "Redirecting to sign in…"; three seconds later the page goes to sign in.
5. Sign in (A2).

The server keeps the link only as its hash, so a copy of the database holds no link that verifies ([the sign-in secrets](../../implementation/data/users-and-email.md#the-sign-in-secrets)).

Branches: mismatched passwords ("Passwords do not match"), short password, a password too long, an email already registered, an expired or reused link, asking too often.

- A link verifies once: opened again, it says "Invalid verification token"; past its hour, "Verification token has expired".

- An email already registered says what a new one says at step 3, after the same checks, and makes no account: the account's owner is emailed "You already have a Conventioner account", with a link to sign in and one to reset the password, and nothing about the account changes ([a sign-up answers alike](../../implementation/data/users-and-email.md#a-sign-up-answers-alike)).

- A password longer than 72 bytes, which may be fewer than 72 characters since an accented letter or an emoji takes more than one, says "That password is too long. Use 72 characters or fewer; an accented letter or an emoji counts as more than one." and makes no account ([a password longer than 72 bytes](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)).

- Past the sign-ups allowed from one caller, the next says "You have asked several times. Try again in N minutes." before the human check is asked; past those allowed from one caller for one address, or for one address in an hour whoever asks, the same, after it, the same for every address ([the limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)).

- A sign-up whose human check does not pass (Cloudflare Turnstile, shown only when Cloudflare needs the person to tick a box) is answered "Confirm you're a person, then try again." and makes no account and sends no mail; when the server cannot reach Cloudflare, the sign-up goes on under its limits.

- The Register form's error line, an alert, and its success line, a status, stay in the page, hidden while empty, as the sign-in forms' do (A2).

Depends on: Cloudflare Turnstile (bypassed locally), Resend.
Covered by:

- `a-signup-is-sent-once.spec.ts`
- `account-links.spec.ts`
- `auth.spec.ts` ("Register new user")
- `sign-in-fits-a-phone.spec.ts`
- `the-sign-in-fits-a-small-phone.spec.ts`

## A1a. Resend the verification email

**Status:** Works (`POST /resend-verification`; walked live, T181).

1. Open a link that fails (expired, used, or cut short); `/verify-email` says why.
2. Type the address in the page's Email field and choose "Send the link again".
3. Expect "If that address needs verifying, a new link is on its way.", whatever the address, and the page to stay where it is: only a link that worked goes on to sign in.
   The form goes, and focus moves to "Back to sign in", the one control left, so a keyboard is never left on the page itself.

The page asks for the address on the page itself, in a labelled field.
It says one line at a time, why the link failed and then what sending again did, the newer replacing the older.
Its error line and its line for a link on its way both stay in the page, hidden while empty, so a screen reader announces each as it changes, the first as an alert and the second as a status.
"Send the link again" with nothing typed says "Type your email address." under the field and sends nothing, the page's own words since its form is `novalidate`; a double click sends one link.
A server's fault or no answer says so, and keeps the form and the address to try again.
Each new link replaces the one sent before, which then says "Invalid verification token", and a new one can be asked for at once; a link that could not be mailed leaves none, the one before included, and asking again sends one at once ([a failed send leaves no wait armed](../../implementation/data/users-and-email.md#a-failed-send-leaves-no-wait-armed)).
Past the links allowed from one caller for one address, for one address in an hour whoever asks, or from one caller ([the limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)), the next says "You have asked several times. Try again in N minutes." in place of a link on its way, the same for every address, and keeps the form and the address.
"Back to sign in" under it is a link to `/login`.

A sign-in refused because the address is not verified yet offers "Send the link again" too (A2), which says the same sentences (E38/F14/S02); past the limit it offers the link no more.
It asks for the link for the address that was refused, whatever the Email field holds by then.
When the button goes with the newer line, the focus moves to that line, so a keyboard is not left on the page itself; a link not sent for want of an answer offers the button again, and the focus stays on it.
Covered by:

- `the-sign-in-says-what-to-do-next.spec.ts`
- `the-verification-page-asks-on-the-page.spec.ts`

## A2. Sign in and sign out

**Status:** Works (walked live).
**Task:** "Sign in, then sign out."

1. At `/login`, Sign in tab, enter email and password, choose "Sign in", which reads "Signing in…" and is disabled until the answer lands, so a double press is one try.
   "Remember me" under the password is unticked: the sign-in then ends when the browser closes, and at the latest 12 hours after it; ticked, it lasts 30 days from signing in, however the browser is used.
   What the choice does is said under it, "Keeps you signed in on this device for 30 days. Leave it unticked on a shared one.", since the laptop at a door is often a shared one.
   Either way it is held to the browser, not the network: a phone that moves from the venue's wifi to cellular stays signed in, and the same cookies in another browser are refused (T318, [the cookies](../../implementation/conventions/security-invariants.md#the-cookies)).
2. Expect the Markets list (`/markets`), or the page the address carried in `next` (E38/F11/S01).
3. Choose "Sign out" in the app bar ([C4](finding-a-market.md#c4-the-navigation-menu)); expect `/login`.
   With a vendor note typed and not saved, "Your note on <name> is not saved" is asked first, with "Stay", "Drop it" and, unless a newer note is waiting for a choice, "Save it" ([vendor notes](../rules/vendor-notes.md)): "Stay" signs nobody out, and "Sign out everywhere" asks the same before its own dialog opens.
   Sign out ends the sign-in on the server, so a copy of the browser's cookies taken before is signed out with it ([a sign-in is kept on the server](../../implementation/data/users-and-email.md#a-sign-in-is-kept-on-the-server)).
4. Or choose "Sign out everywhere", below Sign out, to end every sign-in of the account, on every device and browser, this one too, and every app connected to it ([connecting an app](connecting-an-app.md)).
   It asks first, "Sign out everywhere?", opening on Cancel; confirmed, expect `/login` saying "You are signed out on every device."
   Every other browser signed in to the account, remembered or not, lands on sign-in at its next page, saying "Your session has ended. Sign in again.", and signing in again works at once.
   When the request fails the dialog stays, saying "Could not sign out everywhere. Try again.", and every browser is still signed in.
   To end one app and keep the rest, choose "Connected apps", first in the account menu, and disconnect it there ([connecting an app](connecting-an-app.md#q6-the-connected-apps-page)).

Branches: wrong password, unverified account, too many tries, "Show" password toggle, visiting an organizer URL while signed out (redirects to `/login`, which returns there after signing in), visiting `/login` while signed in (redirects to that `next`, else the Markets list).
A market link opened while signed out returns there after sign-in, by password or by code, rather than to the Markets list.
A session that ends mid-work lands on sign-in saying "Your session has ended. Sign in again.", and signing in returns to the page it was on.
It says under that "Your note on <name> was not saved before your session ended." for each vendor note typed and not saved, until the page is left.
A browser closed and reopened is signed out unless "Remember me" was ticked, or, if it restores its session cookies with its tabs, 12 hours after signing in.
Signing in ends the sign-in the browser held before, whoever's it was, so a browser remembered for someone else, or remembered before an unticked sign-in, keeps no earlier sign-in on the server.
Every sign-in by password or by code starts a fresh session, so no session cookie the browser held before it carries the new sign-in; signing back in by "Remember me" starts a fresh session too.

Each form says one line at a time, the newer replacing the older, and says what to do next (E38/F14/S02):

- A wrong password and an address with no account say the same, "That email and password do not match.", with "Forgot password?" in it (A4); so does a password longer than 72 bytes.
- Past the tries allowed from one caller at one address, or from one caller ([the limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)), the next says "Too many sign-in attempts. Try again in N minutes, or reset your password.", with "Forgot password?" in it, the same for every address.
  A right password takes its own try back, so only wrong ones count, and a few mistyped passwords cost nothing ([the sign-in is bounded](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)).
  No one else's tries count against the organizer: past the wrong tries allowed at one address from every caller, which only many callers together reach, Sign in asks the human check, which shows above Sign in, often with nothing to tick, and sends once more; a person passes it and is signed in.
  Asked a second time it says "We couldn't confirm you're a person. Try again.", and a check that cannot load says "The check that you're a person didn't load. Check your connection, then reload the page.".
  Until the server asks, the sign-in loads no script of the check's.
- A right password on an account not yet verified says "Verify your email address first: we sent you a link when you registered.", with "Send the link again" (A1a).

The password form and the code form each say their line through [`SignInMessage.vue`](../../../front-end/src/components/SignInMessage.vue): its error line, an alert, and its success line, a status, both stay in the page, hidden while empty, so a screen reader announces each as it changes.
Tab never stops on either line (`tabindex="-1"`), and each can still take the focus when "Send the link again" goes (A1a).
Both forms hand it the one resend in flight, so only the form whose "Send the link again" was pressed moves the focus when the send ends.

Covered by:

- `a-changed-network-keeps-the-organizer-signed-in.spec.ts`
- `a-failure-says-what-to-do.spec.ts`
- `a-note-not-saved-is-asked-about.spec.ts`, which signs out over a note not saved
- `an-organizer-signs-in-past-others-wrong-tries.spec.ts`, which fills the address's count as many others' wrong tries would, for the password and the code
- `auth.spec.ts`
- `remember-me.spec.ts`
- `sign-in-fits-a-phone.spec.ts`
- `sign-out-everywhere.spec.ts`
- `smoke.spec.ts`
- `the-sign-in-fits-a-small-phone.spec.ts`
- `the-sign-in-says-what-to-do-next.spec.ts`
- `the-way-in-lines-up.spec.ts` ("every row of the sheet is one shape, Sign out and Sign out everywhere included")

## A3. Sign in with an emailed code

**Status:** Works as far as it can be walked without a mailer (walked live).

1. At `/login`, choose the "Sign-in code" tab, enter email, choose "Send code", which reads "Sending…" and is disabled until the answer lands: a double press sends one request, so "code sent" stays.
2. Enter the code from the email, tick "Remember me" or leave it, and choose "Sign in", which reads "Signing in…" while it is out; the choice is the Sign in tab's, kept between the two (A2).
3. "Use a different email", a button, returns to step 1 with the focus in the Email field.
   It and the way-in tabs stay enabled while a request is out, and an answer that lands after the move is dropped, so the screen moved to says nothing of the one left ([dialogs](../../implementation/conventions/dialogs.md), T411).

The server keeps the code only as a salted hash, so a copy of the database holds no code that signs in ([the sign-in secrets](../../implementation/data/users-and-email.md#the-sign-in-secrets)).

Branches: a wrong code ("That code is not right."), which replaces the line saying the code was sent, and which a code for an address with no account answers too, at every try; a right code that has expired; too many tries; asking for another code too soon; an account not yet verified, which says to verify first and offers "Send the link again", as A2 does.

- The fifth wrong code discards the code and says "That code is not right." as the others do, so the right code after it is refused alike.
- A right code that has expired says "That code has expired. You can ask for a new code in N minutes.": a new code can be asked for an hour after the last one expired, whether it expired or five wrong tries discarded it, and once that wait is over it says "Ask for a new one." instead.
- Asking for another code before then says "You can ask for a new code in N minutes.".
- Two requests for a code at once mail one code, the one that signs in, and the other is answered "You can ask for a new code in N minutes.".
- A code that could not be mailed says "Something went wrong on our side. Try again in a moment.", as any fault of the server does, and asking again sends one at once.
- Past the codes allowed from one caller for one address, for one address in an hour whoever asks, or from one caller ([the limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)), the next says "You have asked several times. Try again in N minutes.", the same for every address.
- Past the tries allowed from one caller at one address, or from one caller ([the limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)), the next says "Too many sign-in attempts. Try again in N minutes, or reset your password.", the same for every address; a right code takes its own try back, as a right password does.
- Past the wrong codes allowed at one address from every caller, Sign in asks the human check, as the password's does (A2), and sends once more.
- Anyone may ask for an organizer's code and use up its five tries; the code sign-in then waits out the hour, while the password and "Forgot password?" stay open (A2, A4).

Covered by:

- `a-failure-says-what-to-do.spec.ts`, which stubs the send and plants a code it knows as the mail would carry it (`plantSignInCode`), then signs in with it
- `a-sign-in-sends-once.spec.ts`, which holds the code request while Send code is double-clicked and counts one request
- `auth.spec.ts` ("shows error for invalid OTP code"), which stubs the send and walks only a wrong code
- `remember-me.spec.ts`, which stubs the send and plants a code it knows, then signs in with it
- `sign-in-fits-a-phone.spec.ts`
- `the-sign-in-fits-a-small-phone.spec.ts`
- `the-sign-in-says-what-to-do-next.spec.ts`, which stubs the send and walks only a wrong code

## A4. Reset a forgotten password

**Status:** Works; a signed-out person reaches the form at step 2 since bug 22 was fixed (`auth.spec.ts`, `account-links.spec.ts`).

1. At `/login`, choose "Forgot password?"; enter email on `/reset-password-request`.
2. Follow the emailed link to `/reset-password`, set a new password; every browser signed in to the account, remembered or not, is signed out.
   Following the link proves the mailbox, so the reset also marks the address verified, and a sign-in code asked for before it stops working ([the reset link used](../../implementation/data/users-and-email.md#the-sign-in-secrets)).
3. Sign in with the new password, an address never verified included.

Branches: asking for another link before an hour has passed since the last one expired ("You can ask for another reset link in N minutes."), asking too often, a new password too short or too long.

- A link that could not be mailed says "Failed to send password reset email", and asking again sends one at once ([a failed send leaves no wait armed](../../implementation/data/users-and-email.md#a-failed-send-leaves-no-wait-armed)).

- A link resets once: used again, or opened twice at once, the second says "Invalid reset token" and changes nothing.

- A new password longer than 72 bytes says "That password is too long. Use 72 characters or fewer; an accented letter or an emoji counts as more than one.", as at sign-up (A1), and leaves the password and the link as they were.

- Past the links allowed from one caller for one address, for one address in an hour whoever asks, or from one caller ([the limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)), the next says "You have asked several times. Try again in N minutes.", the same for every address.

Covered by:

- `account-links.spec.ts`
- `auth.spec.ts` ("Password reset")
- `sign-in-fits-a-phone.spec.ts`
- `the-sign-in-says-what-to-do-next.spec.ts` ("past its limit, asking for a reset link says how long to wait")
- `the-way-in-lines-up.spec.ts` ("asking for a reset reads like signing in")

## A4a. Change a password while signed in

**Status:** Works as far as it can be walked without a mailer: `account-links.spec.ts` walks it to the new password in one browser, planting a link it knows in place of the one mailed, since the server keeps only the link's hash (T209).
**Task:** "Change your password."

1. Choose "Change password" in [the bar's account menu, or its sheet on a phone](finding-a-market.md#c4-the-navigation-menu); it opens `/reset-password-request` with the address filled in.
2. Choose "Send reset link"; the address stays editable, and "Back to Markets" leaves without sending anything.
3. Follow the emailed link and set a new password, as in A4; every browser signed in to the account is signed out, this one with it, and a sign-in code asked for before stops working.
   A link for another account signs this browser out too, whoever it was signed in as.
4. Expect the password's confirmation, then sign-in with nothing said of a session ending; sign in with the new password.

A link that is refused, as expired or already used, changes nothing, and the person stays signed in.
How the bar and the two password pages do this is in [the app bar](../../implementation/modules/app-bar.md#change-password).
Covered by:

- `account-links.spec.ts`
- `the-app-bar.spec.ts` ("Change password, at a desk" and "on a phone")

## A5. Delete my account

**Status:** No screen (`POST /delete-user` exists; nothing in the front end calls it).

A person deletes only their own account.
While they own an organization or a market, it is refused and the refusal names each, so every organization and every market keeps an owner whose account exists: they transfer the organization's ownership, and transfer the market's ownership or delete it, first ([transferring a market's ownership](ending-and-managing-a-market.md#l4a-transfer-ownership)).
The market's sentence reads "Transfer or delete <market names> before deleting this account.".
A deleted account leaves every organization it was an admin or a member of; a role it held below Owner on a market stays in that market's roles.
How the request reads and answers is in [deleting an account](../../implementation/data/users-and-email.md#deleting-an-account).

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).

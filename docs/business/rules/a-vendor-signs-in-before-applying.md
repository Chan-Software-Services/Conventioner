---
layer: business
kind: rule
describes:
  - back-end/api/applicant_auth.py#_send_code_email
  - back-end/api/applicant_auth.py#request_login_code
  - back-end/api/applicant_auth.py#resume_sign_in
  - back-end/api/applicant_auth.py#sign_out
  - back-end/api/applicant_auth.py#verify_login_code
  - back-end/api/applicants.py#save_applicant_application
  - back-end/sign_in_limits.py
  - back-end/utils/application_token.py
sources:
  - E26/F07/S01
  - E32/F03/S02
  - bug/6
  - E38/F07/S03
---

# A vendor signs in before they have applied

A vendor applying on a market's page proves their address with an emailed code first, whether or not they have applied; their first save that the form accepts creates their application.
Every address that asks is sent a code, and the sign-in names the person and the market, never an application.

**Serves:** [Vendors apply on the market's own page](../intents/vendors-apply-on-the-markets-own-page.md) and [A request can only do what its session may](../intents/a-request-can-only-do-what-its-session-may.md).

## Why

Codes once went only to addresses with an application, and a token was issued only with one, while nothing created a first application before sign-in: together they made the "Vendors apply on this market's page" option unable to take a single new application (bug 6).
**Do not reintroduce "send only to known addresses" or "token only with an application".**

Sending to every address is also the strongest form of the login ruling, that requesting a code reads the same for everyone: the work is identical for all, not merely the response, so neither the answer nor its timing says whether an address has applied.
Telling the person who just read the code whether they have applied leaks nothing; the ruling is about strangers.

## Where it is kept

- **The sign-in is the vendor page's**, at `/<slug>/vendor`, and the code email links there (`_send_code_email`), calling it "your page for <market>" ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)).
- **Requesting a code** (`request_login_code` in [`back-end/api/applicant_auth.py`](../../../back-end/api/applicant_auth.py)) stores a challenge for every address at a market whose vendor page [the gate](a-gated-market-answers-as-absent.md) serves (`vendor_page_market_by_slug`) and sends it before the response goes out (E32/F03/S02): on serverless hosting a process may be frozen the moment its response is out, and no code sent from a thread afterwards was ever seen to arrive.
  A failed send, a send Resend has not answered within 10 seconds among them, is logged and answered as a sent one.
  The code is six digits, kept hashed in `applicant_login_challenges` keyed by market and address, and lasts ten minutes.
  Asking again replaces it, so only the newest code works, and its count of tries starts again.
  The challenge lives in its own collection, for any address that requests a code at a market with a vendor page, applicant or not; no endpoint of the sign-in creates an application, so signing in never counts toward [the lock](the-form-locks-at-the-first-application.md) a market's first application puts on its form.
  The unique index on market and address (`ensure_applicant_login_indexes`, [lookup indexes](../../implementation/data/lookup-indexes.md)) is what makes an address's challenge one, so the conditional updates that count its tries and mark it used act on the one code it was sent; a build of it that fails raises, and the process refuses to boot (Operations, "when the back end refuses to boot"), since one that served on without it would let a code be tried and replayed beyond its bounds.
- **Every code request asks the human check** ([ADR 0045](../../adr/0045-turnstile-is-the-one-human-check.md)), right after the caller's limit and before anything else is counted, stored or sent: the caller's limit, then the check, then the count per caller and address by the quarter hour and by the hour, then the address's count by the hour ([sign-in is bounded](#sign-in-is-bounded)), then the market.
  A request whose token is absent, refused or made for another action than `vendor-sign-in` answers one 403, `{"message": "Confirm you're a person, then try again.", "captcha": "required"}`, the same for every address and every market, real or not, and counts against the caller alone: no code is stored or sent and the address is not counted.
  The sign-in holds one check for both its steps and sends its token as `captcha_token` with Send code and with Sign in, resetting it after each answer; asked for the check, it sends the request once more with a new token, and asked again it says "We couldn't confirm you're a person. Try again.", keeping the step.
  Cloudflare shows its tick box only when it is unsure of the browser, so a vendor at the door usually meets no new step; a check that cannot load says so in the sign-in's error line, and a remembered vendor resumes with no check at all.
- **Each code email's subject carries its own number**, "Your sign-in code for <market> (#<n>)", and never the code; its body says only the newest code works.
  With one subject for all, a mail client threaded the emails and buried the newest code under an older one, which a vendor then typed (T191 F22).
  The number is the challenge's `sequence`, counted by the request's upsert; it starts again once the TTL index removes an expired challenge.
  The request's answer never carries it, since that would say how often someone asked for that address.
- **The market's name reaches the code email only as words**: its HTML holds the name escaped wherever it appears, and its subject and text hold it on one line, each run of whitespace or control characters read as one space.
  Anyone can name a market and ask for a code to any address, so a name holding a link or a header line would otherwise reach a stranger's inbox in its author's words from the product's own sender ([a mail carries a stranger's words only as words](../../implementation/conventions/security-invariants.md#a-mail-carries-a-strangers-words-only-as-words)).
- **Verifying a code** (`verify_login_code`) takes up to five tries at it (`MAX_CODE_ATTEMPTS`), counted on the challenge as `attempts` by one atomic conditional update that matches only an unconsumed, unexpired code with tries left; the code is then compared in constant time.
  A right code marks the challenge consumed with a write conditional on it being unconsumed still and still the same code, so a new request between the count and the write leaves its new code alone, and two right tries at once sign in once; the fifth wrong try marks it consumed too.
  It replaced "one code, one attempt", which burnt a code on one slip while the page went on offering "Sign in" for it ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)).
  A right code returns a token for whoever proved the address, applied or not.
- **Two refusals, both 401.** A wrong try at a live code with tries left answers "That code isn't right. Check you typed the newest code and try again." with `codeState: "retry"`, and the page clears the field and keeps it focused.
  Every other way a code cannot pass answers one body, byte for byte, "That code no longer works. Send yourself a new code." with `codeState: "spent"`: the fifth wrong try, an expired, used or never-requested code, a missing address or code, a code or address sent as anything but a string, and a gated or unknown market.
  The page then hides the field and "Sign in", and "Send a new code", after its wait, is the step's one action.
  A refusal with no `codeState`, a request that got no answer among them, leaves the step as it was.
  A "retry" says only that someone asked for a code for this address in the last ten minutes, which anyone can make true by asking: it says nothing of whether the address applied, so the login ruling holds.
  The count is on the code, which every address that asks is given alike, never on an application.
- **The token** ([`back-end/utils/application_token.py`](../../../back-end/utils/application_token.py)) names the market and the address, never an application, lasts 30 minutes and creates no session; it is signed with a key derived from the app's one signing secret for vendor tokens alone, so no organizer's session stands for one, and that secret has no fallback.
  An applicant's application is found by market and address, its identity; a vendor who has signed in but not yet applied has none, and that is an answer, not an error.
- **Remember me spares the code on one device** ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)): a right code sent with `remember: true` also leaves a remembered sign-in, whose cookie and stored hash are described at [the cookies](../../implementation/conventions/security-invariants.md#the-cookies).
  `resume_sign_in` answers a live one exactly as a right code does, with the same 30-minute token.
  Every way one cannot pass answers one 401, "Sign in with a code.": no cookie, a tampered or ended one, one signed out, another market's secret under this market's name, a market [the gate](a-gated-market-answers-as-absent.md) no longer serves, and an unknown slug; a cookie the browser sent is forgotten on the server and cleared, so it stays refused.
  `sign_out` ends it on the server and the device, 204 whether or not there was one.
  A right code without the tick ends the one the device held at that market, so a shared device signed in by someone else remembers nobody.
  A market whose last date has ended remembers nothing, and the page offers no "Remember me" then.
- **The vendor page reads one answer before anyone signs in** (`get_vendor_page` in [`back-end/api/applicants.py`](../../../back-end/api/applicants.py), [ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)): for a market the gate serves, and otherwise the same 404 a slug naming nothing gets.
  It says `ended` for an archived market that ran, whose page is the record of where its vendors sat; `rememberUntil`, the date "Remember me" would end (the market's last date where that is what ends it, not the day after, whose noon does), or null once the market's last date has passed; `mapOpen`, whether the public map is open (`public_map_is_open`, the gate the map's own read is built on); and `selfCheckIn`, whether the market lets its vendors check themselves in and out.
  The market page at `/<slug>` reads the same answer to choose its map, call or notice (ADR 0039).
  The public application form's read (`get_public_application_form`) is served in every phase but draft whether or not applications are open, on purpose: the vendor page renders stored answers against its field list, so a market that has closed still hands it over (bug 20).
- **The first valid save creates the application** (`save_applicant_application` in [`back-end/api/applicants.py`](../../../back-end/api/applicants.py)): the answers are checked before anything is made, and a save from a page drawn from an older form is refused before them ([a vendor's save is held to the form they saw](a-vendors-save-is-held-to-the-form-they-saw.md)), so a refused first try leaves nothing behind for the organizer to review as an empty application (the importer learned that as bug 5), and the application is created through the identity index of [the application document](../../implementation/data/application-document.md#indexes).
  Validation, the offering freeze, the write and the status are one write shared with the import, so an imported application and a submitted one cannot drift apart; a refusal that comes after a new application was made, which needs the offering to have frozen differently between the check and the write, deletes it again, since an application made for answers that were refused must not outlive them.
- **A save that leaves the application open is its arrival**: with reviewers chosen, it is dealt to the next reviewer in turn, after the rules judge it, and the market's history records that under the applicant's own address ([the review is dealt among chosen reviewers](the-review-is-dealt-among-chosen-reviewers.md)).
  The save is open only while the market is in `applications` and taking applications ([an applicant never reads a verdict early](an-applicant-never-reads-a-verdict-early.md)).
  Their first save, and each edit that changes an answer, is recorded in [the market's history](../../implementation/data/history.md) with their address as the actor.
- A market's outstanding codes and remembered sign-ins are deleted with it ([market deletion](../../implementation/modules/market-deletion.md)).
- [`test_applicant_auth.py`](../../../back-end/tests/test_applicant_auth.py) compares an applicant's answer and a stranger's byte for byte, to a code request and to a wrong code, and every way a code cannot pass, since an account oracle lives in the difference between two answers, not in a status code.
  Its stand-in for the challenges collection holds a lock on each write, as MongoDB applies one write to one document atomically, so a test that races two requests never races them inside a write.

## Sign-in is bounded

Each code request sends an email and each verify is a guess at a six-digit code, so an unbounded caller could use the product to flood any address with mail or keep guessing.
**Both endpoints are rate limited**: a code request per caller, per caller and address by the quarter hour and by the hour, and per address alone by the hour (`request-code:*`); a verify per caller, per caller and address, and per address alone, past whose count it asks the human check (`verify-code:*`).
Every limit is in [`back-end/sign_in_limits.py`](../../../back-end/sign_in_limits.py), and its number in [the one table of limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded), never copied here.
A caller is allowed far more than an address, since vendors on one venue's wifi share a caller.
A refused attempt still counts.
A code request is counted per caller and address, so in a quarter hour one caller's requests for an address leave every other caller's requests for it as they were; the same pair's count by the hour stops one caller short of the address's hour, and the address's own count by the hour bounds the codes one inbox is sent, whoever asks.
A request the pair refused, by the quarter or by the hour, is not counted on the address, so one caller adds to it at most the pair's count by the hour, and the rest of the address's hour is left for a vendor who asks from a second network.
Several callers together can fill the hour; one cannot ([ADR 0046](../../adr/0046-a-sign-in-limit-never-shuts-out-the-person-it-protects.md)).
A verify is counted the same two ways (`SecretBounds` in `sign_in_limits.py`), so no one else's wrong codes refuse a vendor's right one ([ADR 0046](../../adr/0046-a-sign-in-limit-never-shuts-out-the-person-it-protects.md)).
The pair's count bounds one caller's guesses at an address and is the only count that says to wait; the address's own count, which only many callers together reach, asks the human check instead, which the vendor's sign-in already sends with every Sign in, so a vendor sees nothing new.
A try refused for want of the check is taken back from the pair and the address, a try the pair refused is not counted on the address, and a right code is taken back from all three, so only wrong codes pile up.
So one caller's guesses at an address's six-digit code are at most the pair's count in a window, and past the address's count from every caller only tries that pass the human check reach it, however many codes are asked for; each code takes at most five of them.
A resume is counted per caller only (`resume:caller`), before the cookie is read: its secret is 32 random bytes, so the limit bounds the work a caller asks of the database, not a guess.
Past it the page asks for a code, as it does for no cookie.
A vendor's check-in or check-out with the door code is bounded differently: per signed-in address (`check-in:address`), right code or wrong, and nothing per caller, and the undo of either counts nothing ([attendance and the door](../../implementation/modules/attendance-and-door.md#sharp-edges)).
A venue's wifi is one caller for every vendor on it, so a per-caller count of wrong door codes, which this rule had until T318, refused a right code after strangers' wrong ones; with it gone, nothing one vendor types stops another, and a guess at the code is bounded by that vendor's own count, their sign-in for the market and a seat on a day in reach ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)).

- **The counters live in the database, never in a process**: a serverless deployment forgets memory.
  One document per limit, subject and fixed clock-aligned window in `sign_in_attempts`, counted by an atomic `$inc` upsert and removed by a TTL index ([lookup indexes](../../implementation/data/lookup-indexes.md)).
  Its key is a hash, so the collection names no address and no caller.
- **The caller is counted before the body or the slug is read**, then, for a code request, the human check is asked, then the caller and address together by the quarter hour and by the hour, then the address alone in the hour (`MailBounds` in `sign_in_limits.py`); for a verify, the caller and address together, then the address alone, past whose count the human check is asked (`SecretBounds`); so a refusal, and the check's 403, are the same for every address and every market, real or not.
  A limit is the same for every address, applicant or not, so it is not the attempt counter the login ruling forbids: that one existed only for addresses that had applied, and so answered whether they had.
  The caller is `request.remote_addr` as [`TRUSTED_PROXY_HOPS`](../../implementation/conventions/security-invariants.md#the-boot-check) resolves it, counted as a network (`sign_in_limits.caller()`): an IPv4 address as it is, an IPv6 address as its /64 network, and an IPv4-mapped IPv6 address as its IPv4 address.
  A line or a machine is handed a whole /64, so one machine is one caller on IPv6 as on IPv4, and vendors on a venue's IPv6 wifi share a caller as they do on IPv4.
  What is not an address is counted as given.
- **Past a limit the answer is a 429** with `Retry-After` and "Too many sign-in attempts. Please try again in N minutes.", N being what is left of the limit's window, up to 60 minutes for the hour's count, which the sign-in screen shows as it stands, the code field left as it was; nothing is stored, sent or counted against the code.
- **Past the address's own count a verify without a passing check is a 403** with "Confirm you're a person, then try again." and `captcha: required`, one answer for every address and market; the code is not tried, so it is left for the next try, and the sign-in screen gets a new token and sends the same try once more.
- The organizer's password and code sign-ins, and the requests that mail an organizer a code or a link, the sign-up among them, are bounded in the same list, by limits of their own ([the sign-in is bounded](../../implementation/data/users-and-email.md#the-sign-in-is-bounded)); the sign-up has a day's count too, 100 from one caller ([what an organization may hold](what-an-organization-may-hold.md)).
  Each sign-in is counted as the vendor's verify is: per caller, per caller and address, and past the address's own count of wrong tries the human check (`password:*`, `organizer-code:*`, action `sign-in`), so no one else's wrong tries refuse an organizer's right password or code; a right one, or one that answers that the address needs verifying, takes its try back from all three.
  The organizer's forms send no token until the server asks, then show the check and send once more, so an everyday sign-in loads no script of Cloudflare's.
  A request that mails is counted per caller, per caller and address by the quarter hour and by the hour, and per address in the hour, as the vendor's code request is, and takes nothing back.
  The organizer's one code an hour stays: anyone may ask for an organizer's code, which mails it to the organizer, and use up its five tries; the code sign-in then waits out the hour, while the password and the reset link stay open, and the wait bounds guesses at a six-digit code to five an hour ([ADR 0046](../../adr/0046-a-sign-in-limit-never-shuts-out-the-person-it-protects.md)).
- A connected app's request for consent is counted per caller alone, before its client document is fetched, by a limit of its own (`connect:authorize:caller`), and its exchange of a code or a refresh token the same way (`connect:token:caller`).
- A connected app's calls of its tools are counted per connection (`connect:calls:connection`, counted as [the table of limits](../../implementation/data/users-and-email.md#the-sign-in-is-bounded) says), and past the limit the app is told, in words it can read out, how long to wait ([the connector](../../implementation/modules/the-connector.md#what-a-request-meets-in-order)).
- The E2E suite clears the counters at the start of every run ([E2E patterns](../../implementation/testing/e2e-patterns.md#sharp-edges)).

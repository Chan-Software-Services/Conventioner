---
layer: business
kind: flow
describes:
  - back-end/tests/real_mongo/test_a_connected_app_sets_up_a_market_on_the_server.py
  - back-end/tests/test_a_connection_is_made_once.py
  - back-end/tests/test_an_authorization_request.py
  - back-end/tests/test_the_connected_apps_list.py
  - back-end/tests/test_what_ends_a_connection.py
  - front-end/e2e/an-organizer-connects-an-app.spec.ts
  - front-end/e2e/helpers/connectAnApp.ts
  - front-end/e2e/helpers/fakeClientDocument.ts
  - front-end/src/__tests__/theConnectedAppsPage.test.ts
  - front-end/src/__tests__/theConsentScreen.test.ts
  - front-end/src/utils/connectedApps.ts
  - front-end/src/views/ConnectAppView.vue
  - front-end/src/views/ConnectRefusedView.vue
  - front-end/src/views/ConnectedAppsView.vue
---

# Connecting an app

**Who:** an organizer with an account, who wants an AI app such as Claude or ChatGPT to read their markets and, if they allow it, set them up.
**Where they start:** the app, which sends their browser to Conventioner at the address it was given for the connector.
**Serves:** [A request can only do what its session may](../intents/a-request-can-only-do-what-its-session-may.md).

An app that wants to act as an organizer names itself by the address of its own document and sends the organizer's browser to Conventioner's authorization address.
The screen is [`ConnectAppView.vue`](../../../front-end/src/views/ConnectAppView.vue), the page it stops on [`ConnectRefusedView.vue`](../../../front-end/src/views/ConnectRefusedView.vue), and their words [`connectedApps.ts`](../../../front-end/src/utils/connectedApps.ts)'s.
Conventioner reads the document, checks that the address the app wants the answer sent to is one the document registered, keeps the request for ten minutes and sends the browser to the consent screen, `/connect/<id>`, one of the addresses [that are not a market's](../../implementation/conventions/every-market-page-has-an-address.md).
The organizer signs in as themselves, as for every page of the app, and answers once; the app gets a code and no password.
Nothing starts without `API_URL` set: a Conventioner without it answers the app that connected apps are not set up.
With the answer the app trades its code, once, for an access token, and for a refresh token too when it asked for the `offline_access` scope, and is connected: it acts as the organizer, and only while the organizer's account exists and holds the login id the connection was made under.
The organizer ends a connection by disconnecting it on [the Connected apps page](#q6-the-connected-apps-page), and every connection ends when they use Sign out everywhere, reset their password or delete their account ([accounts](accounts.md)); [the rule](../rules/a-connected-app-acts-as-its-organizer.md#what-ends-it) lists the other ways, such as a refresh token that is revoked or used again.
The back end's side of it is [the connected apps module](../../implementation/modules/connected-apps.md)'s, and what it keeps is [the stored shapes](../../implementation/data/connected-apps.md)'.

Covered by:

- [`an-organizer-connects-an-app.spec.ts`](../../../front-end/e2e/an-organizer-connects-an-app.spec.ts), the whole of it end to end: the request, sign-in, consent reading only, the code's exchange, and the disconnect, with the app a fake one written by [`fakeClientDocument.ts`](../../../front-end/e2e/helpers/fakeClientDocument.ts) ([a fake connected app's document](../../TESTING.md#a-fake-connected-apps-document)); its request for a consent address and its code exchange are [`connectAnApp.ts`](../../../front-end/e2e/helpers/connectAnApp.ts)'s, which the screens' seed and their consent state use too
- [`test_a_connected_app_sets_up_a_market_on_the_server.py`](../../../back-end/tests/real_mongo/test_a_connected_app_sets_up_a_market_on_the_server.py), an app's whole sign-in through the SDK's own client against a real server, then a market set up to Applications as the organizer, a second organizer's connection reaching nothing of the first's, and a read-only connection refused on every write tool ([how to add it in Claude and ChatGPT, and check it by hand](../../OPERATIONS.md#the-connector))
- [`test_a_connection_is_made_once.py`](../../../back-end/tests/test_a_connection_is_made_once.py), the code exchanged once for a connection and a refresh token used once
- [`test_an_authorization_request.py`](../../../back-end/tests/test_an_authorization_request.py), the request as the app sends it and each way it is refused
- [`test_consent_is_given_once.py`](../../../back-end/tests/test_consent_is_given_once.py), the screen's reads and the one answer each request takes
- [`test_the_connected_apps_list.py`](../../../back-end/tests/test_the_connected_apps_list.py), the organizer's list of their connections and the disconnect
- [`test_what_ends_a_connection.py`](../../../back-end/tests/test_what_ends_a_connection.py), the account events that end every connection
- [`theConnectedAppsPage.test.ts`](../../../front-end/src/__tests__/theConnectedAppsPage.test.ts), the Connected apps page's rows, Disconnect's dialog and re-read, and its none and off states
- [`theConsentScreen.test.ts`](../../../front-end/src/__tests__/theConsentScreen.test.ts), the consent screen's every state and answer, the refused page's sentences, and a signed-out organizer's way there and back

## Q1. Sign in and read what the app asks

**Status:** Works (`theConsentScreen.test.ts`).
**Task:** "I asked Claude to connect to Conventioner."

1. Signed out, the browser is sent to sign in first, and returns to `/connect/<id>` after ([accounts](accounts.md)).
2. Expect "Reading the connection request…", then the heading "Connect Claude to Conventioner" with the app's own name.
3. Under it, "Claude comes from claude.example and will return you to claude.example." with the host of the address its details came from and the host the answer returns to, so a lookalike can be told from the real app.
4. Then what it may do: "Read your markets: their setup, application form and where each stands", and, only when the app asked to change things, a ticked box "Make changes to your markets: create a market, set it up, write its form and open applications".
5. Then "It acts as you, wherever you have access:" and the organizations it will reach, by name in order, or, for an organizer in none, "It acts as you, and you are in no organization yet, so there is nothing for it to reach."; and "It never reads applicants' names, addresses or answers."
6. "Allow" and "Cancel".

The page fits a phone: nothing scrolls sideways, and each button is a 44px target.

## Q2. Allow

**Status:** Works (`theConsentScreen.test.ts`).

1. Take the box off to let the app read only, or leave it ticked, and press "Allow".
2. Both buttons are held while the answer is out, and the browser leaves for the app's own address with a code, the app's `state` and the issuer added to it.

An app that asked for no change is shown no box and is never given the right to change anything.
Only the scopes the app asked, and the organizer allowed, are given.

## Q3. Cancel

**Status:** Works (`theConsentScreen.test.ts`).

1. Press "Cancel".
2. The browser leaves for the app's own address with `error=access_denied`, so the app knows it was refused.

## Q4. A request that has ended

**Status:** Works (`theConsentScreen.test.ts`).

- A request already answered, left past ten minutes or never made says "This connection request has ended. Start again from the app." with "Go to your markets".
- A Conventioner without the connector says "Connected apps are not set up on this Conventioner." in the same place.
- An answer pressed on a request that ended meanwhile, as in a second tab, says the same where the buttons were.
- A request that cannot be read says "Could not read this connection request." with "Try again".
- An answer that cannot be sent says "Your answer was not sent." under the buttons, which stay to answer again.

## Q5. An app that is not trusted

**Status:** Works (`theConsentScreen.test.ts`, `test_an_authorization_request.py`).

When the app's details cannot be read, or it asks to be sent somewhere its details did not register, Conventioner does not send the browser on to the app.
It opens `/connect/refused`, a public page headed "Connection stopped", with one sentence: "This app's details could not be read, so Conventioner cannot connect it. Try again from the app later.", or "This app asked to send you somewhere it did not register, so Conventioner stopped here."
Any other reason reads "This connection could not be started. Try again from the app."
Every other fault in the request is answered to the app at its own registered address, never on this page.

## Q6. The Connected apps page

**Status:** Works (`theConnectedAppsPage.test.ts`, `the-app-bar.spec.ts`), the page being [`ConnectedAppsView.vue`](../../../front-end/src/views/ConnectedAppsView.vue).
**Task:** "I want to see which apps can act as me, and cut one off."

1. Choose "Connected apps", the first of [the app bar's](../../implementation/modules/app-bar.md) account menu (the sheet on a phone), to open `/account/connected-apps`.
2. Expect one card per connected app: its name, its host, "Reads your markets" or "Reads and changes your markets", "Connected <date>" and "Last used <date>" ("Not used yet" before its first use).
3. Choose "Disconnect" on a card; expect a dialog titled "Disconnect <name>?" saying "It loses access at once; connect it again from the app.", with "Disconnect" and "Cancel".
4. Confirm: the app loses access at once and the list is read again without it.
   If the server refuses, the dialog stays open and says why in its own line.
   An app already gone counts as disconnected.
5. With no connection the page says "No apps are connected."
6. On a Conventioner without `API_URL` the page says "Connected apps are not set up on this Conventioner."

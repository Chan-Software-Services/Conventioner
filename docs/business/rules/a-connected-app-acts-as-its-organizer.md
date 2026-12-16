---
layer: business
kind: rule
describes:
  - back-end/connected_apps/guide.py
  - back-end/connected_apps/tools.py
  - back-end/tests/test_the_tools_read_no_applicant.py
---

# A connected app acts as its organizer

A connected app is the organizer who connected it, with exactly that organizer's rights and no more: what the organizer may read or change in the app it may read or change through the connection, and what the app refuses the organizer it refuses the connection, in the app's own words.
It reads the market's setup and form, and no applicant: no applicant's address, name or answer reaches it.

## Why

An organizer lets an AI app act for them, so it must never reach further than they do.
Answering with the app's own refusals means a role, a phase or an archived market limits the connection exactly as it limits the organizer, with no second list of who may do what to keep in step.
Applicants gave their answers to the organizer's market, not to an AI app, so what they wrote stays in the app.

## Who may

- A connection reads what its organizer may read: the organizations they belong to, the markets they can see, and the setup, the form and the counts of a market.
  A stranger's market is the app's own 404 sentence, as it is for the organizer.
- A connection changes what its organizer may change, only when the organizer allowed changes (`markets:write`); otherwise it only reads.
- The setup tells the AI what its organizer may not do on that market (`yourRefusals`: change the setup, change the form, move the phase), from [what each role may do](what-each-role-may-do.md).
- The AI is told how to guide an organizer through a market's setup, in the app's own order and words, by the connector's instructions and its one prompt.

## What it never reads

- An applicant's address, name or answer, in any tool's answer.
- An example column's answers, an import's mapping, the people with access to a market, a review team, a placement or an assignment.
- Counts of applicants are served, and who they are is not.

Each tool's answer names its top-level fields, so a new top-level field reaches the AI only when a tool is changed to name it; the fields inside a question, a plan part or the room pass as stored.

## What ends it

- Disconnect on the Connected apps page, a password reset, deleting the account or Sign out everywhere ([connecting an app](../flows/connecting-an-app.md)).
- 30 days pass without a token refresh.
- An app connected without staying signed in (no `offline_access`) has nothing to refresh, so it loses its connection an hour after connecting.
- The app revokes its refresh token.
- The app's refresh token is used again after it was replaced, or its one-time sign-in code is used a second time within ten minutes of the organizer allowing the app: two holders of one secret mean it leaked, so the whole connection ends.

## Where it is kept

- [The connector](../../implementation/modules/the-connector.md) holds the tools, the guide and how a tool is the app's own request; [connected apps](../../implementation/modules/connected-apps.md) holds the connection.
- [`tools.py`](../../../back-end/connected_apps/tools.py) names each answer's fields, and [`guide.py`](../../../back-end/connected_apps/guide.py) is the instructions and the prompt.
- [`test_the_tools_read_no_applicant.py`](../../../back-end/tests/test_the_tools_read_no_applicant.py) holds that no read tool's answer carries an applicant, nor a key outside its allowlist, on a market with applications, example columns, an import mapping, people with access and a review team.

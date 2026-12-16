# Flows

Part of the [knowledge graph](../../README.md), business layer.
Every file here but this one is a node of kind `flow`, named in kebab-case.

A flow node says what a person does on a screen or across screens: who, where they start, numbered steps with what they see, its `**Status:**`, and links to the rules it obeys.
[`USER_FLOWS.md`](../../USER_FLOWS.md) is the index of flows and paths.
`describes` is optional.

## Nodes

One line per node, sorted by file name.

- [Accounts](accounts.md) - A: registering and verifying, signing in by password or code, resetting a password
- [Applying online](applying-online.md) - H3: a vendor signs in with a code, applies, edits, and reads their outcome
- [Answering an invitation](answering-an-invitation.md) - O1 to O4: the Invitations page, accepting, declining, and an invitation that has ended
- [Approving an organization](approving-an-organization.md) - S1 to S3: the site admin's Approvals page, an approval link made and withdrawn, and a club's member approving with it
- [The assignment and its result](assignment-and-result.md) - I7, J1 to J5, J14: the rules, the run, the result, publishing results
- [Connecting an app](connecting-an-app.md) - Q1 to Q6: an organizer signs in, reads what an AI app asks for and allows or cancels it, and sees and disconnects their connected apps
- [Creating a market](creating-a-market.md) - D: the create-market dialog, how vendors will apply, the organization and the name
- [Ending and managing a market](ending-and-managing-a-market.md) - P6, L1 to L5: archiving, access, renaming and deleting a market
- [Finding and opening markets](finding-a-market.md) - C: where sign-in lands, the Markets list and its finder, a market's addresses, the menu
- [Building the application form](form-tab.md) - F: the form tab's steps, the essential and custom questions, the review setup, the lock
- [Importing a Google Form's responses](import.md) - H2: the import's four steps and every branch of them
- [The market lifecycle at a glance](lifecycle.md) - the phases on both paths, the page each opens on, the moves and what refuses them
- [Publishing, and the door on market day](market-day-door.md) - K1 to K5: publishing, the door code, the vendor's check-in on their vendor page and Attendance
- [Organizations](organizations.md) - B: creating one, its people, renaming and deleting it, and reading its history
- [Payments](payments.md) - J17: the Payments page, the market's money by tier and by date, who owes and whose refund is due
- [Placing by hand](placing-by-hand.md) - J6 to J10, J13, J19: assigning, moving, swapping and freeing a seat, pins, the assignment history
- [Planning the market](planning.md) - E: Market Setup's dates, tiers, locations, sections, prices and intake, and the setup settling
- [Reading the market's history](reading-the-markets-history.md) - L6: Manage market's History section, its filters and its pages
- [Reviewing applications](review.md) - I1 to I6: one by one and All, follow-ups, two reviewers at once, the moves around review
- [Starting from a Google Form's responses](starting-from-a-google-form.md) - G: the upload, the proposal, confirm and cancel
- [The market's statistics](stats.md) - N1 to N7: the Stats tab's strip, who applied, the room, how full, the money, check-in and what they answered
- [Taking applications](taking-applications.md) - H1, H1a, H4, H5: opening applications, and stopping and taking them again on the online path
- [The Google Form path](the-google-form-path.md) - P1 and P2: a market whose vendors' responses are imported, from creation to the end
- [The market's map](the-markets-map.md) - K7 to K9: an Admin opens the public map, a visitor finds a vendor on it, an organizer directs a vendor from Attendance's map
- [The mixed path](the-mixed-path.md) - P4: an online form plus imported stragglers, not offered
- [The online path](the-online-path.md) - P3: a market whose vendors apply on its own page, from creation to the end
- [The vendor drawer](vendor-drawer.md) - one vendor's notes, application, assignments, payment and history, from wherever they appear
- [Vendors](vendors.md) - J11, J12, J15, J16, J18, J20: every applicant by vendor, adding one who never applied, why a date was not given, exporting them to a CSV, who is in the Discord server, giving the market's role and answering a possible match

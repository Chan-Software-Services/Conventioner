# Testing

Part of the [knowledge graph](../../README.md), implementation layer.
Every file here but this one is a node of kind `testing`, named in kebab-case.

A testing node says what is tested where, the helpers, and the test-only sharp edges.
[`TESTING.md`](../../TESTING.md) says how to run the suites, and the [Google Form corpus](../../../back-end/tests/test_data/README.md) is their realistic data; both are testing nodes where they stand.
`describes` is required.

## Nodes

One line per node, sorted by file name.

- [The assignment behaviour suite](assignment-behaviour-suite.md) - `test_assignment_behaviour.py`, the solver's behavioural suite; change placement against it
- [CI and the gate](ci-and-the-gate.md) - the CI jobs, CodeQL's workflow and the required checks (eleven on `dev`, six on `main`), the merge queue's trial commit, Dependabot's update pull requests, the no-mistakes gate and `nm-test.sh`, stack identity
- [E2E patterns](e2e-patterns.md) - testids, page objects, fixtures, a market opened by URL, `mongoEval`, market dates and plans
- [E2E seeds](e2e-seeds.md) - verified users, markets in an organization, the seed helpers, reaching a stored assignment
- [The layout's E2E](floorplan-e2e.md) - deterministic, no AI to mock; which canvas steps are real gestures, and the coverage gap
- [Impeccable's detector, report and judge](impeccable-detect.md) - `scripts/impeccable-detect.sh`: the pinned `detect` CLI over the source and against the dev server, what it downloads, running it, reading a finding, the rules that fail and how an exception is made
- [The real-MongoDB suite](real-mongo-suite.md) - `back-end/tests/real_mongo/`, pytest on a real MongoDB server: the server it takes and refuses, each test's own database, the bound handles, the fixtures
- [Test data](test-data.md) - where each kind of test data lives, the fictional "Example" vocabulary, the rule for adding more, and what the real-data check enforces
- [The key screens' pictures](the-key-screens-pictures.md) - the key screens compared pixel for pixel with pictures kept in git: the command, what a failure says and how a wanted change is accepted
- [The market journey spec](the-market-journey-spec.md) - the one spec that walks the whole journey; the slices; where a new test belongs
- [The test map](the-test-map.md) - which modules and endpoints each E2E spec reaches, and the back-end functions each endpoint runs; recorded by a nightly CI run on `dev`'s tip, its build, how old it can be, and the script that chooses a builder's specs from it
- [The visual pass](the-visual-pass.md) - the look at every screen as a picture against `DESIGN.md`; the commands that take, batch and check the pictures, the manifest, the sizes, and adding a state
- [Walking the flows](walking-the-flows.md) - the stack, accounts and fixtures a walk needs, the gaps the specs leave in each flow, the test data recipes

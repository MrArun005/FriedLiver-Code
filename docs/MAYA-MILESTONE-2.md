# Maya delivery and model readiness

Partial implementation of [items 04 and 05](MAYA-PERFORMANCE-PLAN.md) on feat/maya-foundation. These are local component checks. The 30-task planner benchmark remains open.

## Linux desktop

Debian Bookworm ARM64 under Docker with Xvfb, Openbox, AT-SPI, Mousepad and Firefox ESR. The container included file association utilities. No settings on the host were changed.

- [Desktop action results](maya-m2/desktop.csv) show 8 successful actions, 0 failures and 35 skips. Read the result rows because this coverage suite can exit successfully with failed actions. Before correcting the test targets, 6 of 8 worked in this environment. The suite now uses the unique registered Firefox owner for a pointer move, checks two individual server button counts and reads back the query from the editable child of Mousepad's combo box. Exact pointer ownership checks remain in force.
- [Firefox observations](maya-m2/firefox.csv) cover nine local requests per name in fresh profiles. With scripted history the baseline passed 6/9 for Firefox ESR and 0/9 for Firefox. After alias and permission fixes both passed 7/9. Neither back nor forward changed the scripted route.
- A separate fixture followed a link from /first to /second via Return and sampled page state every 150 ms as well as on events. Both names passed 9/9. This changed the fixture, so these runs cannot establish an improvement over the scripted baseline. Scroll position, device pixel ratio, pathname and loss of document focus were the checks. Focus loss alone cannot identify the address bar.
- Median dispatch times on linked pages were 365 ms for Firefox ESR and 324 ms for Firefox. Each timer covers MayaSession.take through local shortcut dispatch. The page was checked after an additional 700 ms. These single runs exclude speech recognition, model inference and human approval.

To repeat desktop coverage in an isolated Linux GUI session with the native helper installed, run from extensions/friedliver-agents:

```sh
CI=1 FRIEDLIVER_COVERAGE=1 FRIEDLIVER_COVERAGE_DIR=/tmp/maya-coverage node_modules/.bin/vitest run test/appControlCoverage.test.ts
```

## Voice and model selection

The [Linux voice run](https://github.com/MrArun005/FriedLiver-Code/actions/runs/52084678397) split a greeting and command. The isolated greeting missed the normal confidence threshold. Short speech now gets up to 750 ms of silence before segmentation, an additional 250 ms for a standalone name. Longer speech retains 500 ms. Synthetic audio with a 600 ms gap and a stub recognizer verified grouping. The confidence threshold is unchanged. Real Whisper recognition, reconnect and end-to-end editor delivery still need verification.

Maya checks live adapter choices before submitting a new turn. An unavailable selection gets an editor model picker and requires an explicit retry. No automatic model switch or resubmission occurs. Adapters without a choice list can still reject the prompt. Tests cover a stale cache, model refusal, manual selection, expired authentication, offline startup and cancellation during initialization. Live account access and changes during an active model turn remain unverified.

## Local regression checks

The extension suite passed 2,928 tests with 211 skipped. The root passed 1,056. The companion test runner passed. After preserving Maya's initial instructions across a blocked first attempt, the 34 session tests passed again.

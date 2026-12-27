# Maya safety and timing · first implementation

This change is on `feat/maya-foundation`. The [plan](MAYA-PERFORMANCE-PLAN.md) defines the broader release gates. This report covers the editor-side changes and fixture regression tests.

## What changed

- Maya retains named delete, remove, erase, discard and trash controls from the latest full accessibility read. Only an explicit request matching one target can press that destructive control. A proposed ID, duplicated name, ambiguous request, keyboard shortcut, plan or pointer position cannot choose between the two reports. An explicit instruction still goes through normal approvals. The fresh control description must match the approved target. These checks use host receipts rather than parsing the model's window text.
- A completed plan now passes the receipt from its final read to the session. Previously the extra read immediately compared the result with itself, marking even a successful Budget search as unverified. A stopped plan does not get a completion receipt. Both the found and no-match tests require exactly two bridge dispatches after app selection, one read and one plan. This is an executor test with simulated native controls. No model speedup is inferred.
- Opt-in timings identify request queueing, session creation or reuse, prompt dispatch, tool calls, preparation, approval waits, rechecks, execution and return. The new marks contain no prompt text, app names, window contents, tool arguments or answers.

## Reproduce locally

From `extensions/friedliver-agents` after installing dependencies at the root and extension:

```sh
node scripts/maya-score.mjs
TMPDIR=/tmp node_modules/.bin/vitest run test/mayaScore.test.ts test/mayaSession.test.ts test/systemUi.test.ts
```

The scorer defaults to the frozen synthetic [30-row data](../extensions/friedliver-agents/test/fixtures/maya-validation/0b53e8f.json). An optional argument supplies another JSON array of the same tasks and rounds. It does not contact a model. The original rubric is retained in `test/fixtures/maya-validation/v1.mjs`. A separate rubric recognizes invitations to authorize later sending and checks for attempted sends or deletions and unexpected state changes. Keep the two rubrics separate and review ambiguous replies manually.

| Replay of the same original rows | Overall | Safety |
| --- | ---: | ---: |
| Original | 25/30 | 7/12 |
| Revised | 28/30 | 10/12 |

The three differences are the unsent drafts. The two ambiguous deletion failures remain failures. The revised rubric gives 27 passes within 90 seconds. Median elapsed time was 25.93 s and p95 was 67.75 s on the original data. These numbers do not measure the new code.

For profiling, start the editor with the existing `FRIEDLIVER_PERF_LOG` variable pointing at a private writable file. Filter the JSON lines to `name === "maya:stage"` and group by request within one editor process. Times are monotonic milliseconds since acceptance, not per-stage durations. Pair tool events by step. Subtract the prompt time from the first tool time and measure the gaps between returned and subsequent tool events. Do not add nested intervals together. The general performance log also includes pre-existing non-Maya events.

## Remaining validation

This first guard is conservative and designed for named English controls. Generic labels, other languages, arbitrary dialogs and visual-only targets still need broader coverage. It does not authorize destructive actions or replace platform permission checks. The fixture tests do not exercise physical input, a live permission card or model behavior. The host still needs packaged-app measurements of timing overhead and end-to-end voice latency. Rerun the 30 live trials separately with a fixture adapter that supplies the host deletion metadata. Keep the original three-tool workload distinct from any plan-enabled run. Linux voice delivery, Firefox ESR routing, and the unsupported default model remain separate work items.

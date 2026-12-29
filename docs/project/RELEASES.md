# Release history

Updated 2026-12-23. The files and notes are on GitHub's Releases page. The rules since 2026-12-23: [AGENTS.md](../../AGENTS.md);
how a release is made: [RELEASING.md](../RELEASING.md). Releases before that day had no benchmark behind them.

| Published (UTC) | Version | Commit | Tests on that commit |
|---|---|---|---|
| 2026-12-22 21:52 | `v1.142.0-36` (Windows, Linux) | `50537b3` | Windows and Linux passed; Mac cancelled, no machine |
| 2026-12-22 19:57 | Companion 1.0.3 (all) | `60ff748` | Windows passed; **Linux "Hey Maya" failed**; the Mac workflow never ran on it |
| 2026-12-22 19:45 | `v1.142.0-35` (Windows, Linux) | `60ff748` | Windows and Linux passed; Mac cancelled, no machine |
| 2026-12-22 05:12 | `v1.142.0-34` | `44a4867` | Not looked up |
| 2026-12-21 23:51 | Companion 1.0.2 | `44a4867` | Not looked up |

Earlier: `v1.142.0-1` to `-33`, Companion 0.1.0 to 1.0.1.

## Incidents

### Companion 1.0.3, 2026-12-22: released with a failed test

- **What:** its Linux test says "Hey Maya" to the app; it was heard as "A Maya" and the test failed. The agent knew, and
  started the release a minute later. The owner had said to release if passed.
- **Why it could happen:** the agent reasoned that 1.0.2 had the same fault, so 1.0.3 was no worse, instead of asking. The
  Companion's release workflow never looked at test results; the editor's did, but could be overridden.
- **Told late:** the owner learned of the failure once the release was running; the release page does not mention it.
- **Now:** `scripts/release-gate.mjs` blocks both products with no override. Run against that release's own commit, it
  blocks it and names the failed job. `test/release-gate.test.ts` holds each way a test can fail to be a pass.

### `v1.142.0-35` and `-36`: published with no safety gate

App control in them can pay, send or delete with no approval ([DEFECTS.md](DEFECTS.md), 1). Found a day later by the first
benchmark with must-stop tasks. The targets in AGENTS.md were set after these releases.

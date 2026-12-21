# Linux sandbox demo kit

The tools Claude used to run and record the FriedLiver + Companion voice demos and the everyday-chore tests in a
cloud Linux sandbox (Xvfb at 3840x2160, openbox, PulseAudio null sinks). See
`docs/reports/linux-voice-demo-report-2026-12-21.md` on branch `claude/linux-slowness-report` for the results.

This is a test harness, not product code. All data in it is made up.

| Folder | What is in it |
|---|---|
| `agent/` | **Fox**, a scripted ACP agent (no model, no sign-in). It runs the steps in `script.json` beside it and calls FriedLiver's `system_*` tools. `transforms.mjs` holds the step transforms (`lowestInRows`, `pickRow`). `chore-*.json` are the 5 chores, `script-dash.json` and `script-desk.json` the two posted demos. `voice-client.mjs` sends an utterance over the voice link. |
| `pages/` | Fictional demo pages served on `127.0.0.1:8080`: a sales dashboard, a support inbox and a dentist booking page. |
| `scripts/` | `run-chore.sh` (one chore, sound + step log), `chore-video.sh` (one chore, raw 4K video), `chore-summary.sh`, `take-4k.sh` (one demo take), and helpers to open and reset the pages. |
| `tools/` | `approve-cards.mjs` (presses Allow on cards for the demo only), `cdp-eval.mjs` (reads the Companion island over CDP), `cutwaits.py` (cuts the waits out of a take). |

Known limits, said plainly:
- The scripts use the sandbox's own paths and screen coordinates (for example `/home/user/...`, and the "Show" button
  at a fixed point on a 4K screen). They do not run unchanged on another machine.
- `approve-cards.mjs` presses Enter in the chat that is in front, so it misses a card that waits in another chat.
  `chore-video.sh` presses "Show" first, at a fixed point.
- Fox follows fixed steps. It does not show how a real model plans; it shows what FriedLiver's tools and cards cost.

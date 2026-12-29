# Maya foundation audit and local benchmarks

Base commit `bcccb72`. The scope covers the Maya session, desktop tools and Companion entry point. This is a partial implementation of phases 1–4. The plan's 5/10 baseline was not independently reproduced. No end-to-end completion percentage follows from these tests.

## 1. Execution path

The Companion sends text or voice over the voice link. The session routes short commands locally and sends longer requests to the agent. AgentCore applies the Maya guard and BridgeRequests checks permissions before SystemControl invokes a platform helper. Results and optional window reads flow back through the session. The companion already has delivery acknowledgments and queued request cancellation.

The audit found three avoidable costs. The host slept through cancellation, retried small browser dialogs as though they were loading, and the hidden Electron character polled native pointer geometry every 50 ms. Another integration problem was trusting an observation number in window text. The host now supplies the observation through a request-local receipt. No new runtime dependencies were added. A full dependency removal audit and packaged startup profile remain open.

## 2. Computer control

- Existing support includes keyboard combinations, scroll, click, typing, window pinning, input takeover and permission checks. The session now rejects stale control references and racing reads. A failed or unchanged action blocks subsequent writes in that turn. The host can still check a pointer action on a canvas without accessible nodes.
- Explicit browser back, forward and address bar commands use browser-specific key combinations and reject unrelated targets in the shortcut path. Existing repeat limits still apply. A dispatched shortcut alone does not establish that navigation succeeded.
- The cross-platform Companion now fits the saved position to the current work area, including the input below the orb. Removing the monitor falls back to the primary display. The original preference survives reconnection.

## 3. Screen intelligence

Full accessibility reads and post-action reads share host receipts. OCR, menus, partial reads and instructions printed on screen cannot mint control observations. A covered read is reused. Otherwise the session requests a new read through the same permission gateway. Unchanged outlines and negative results stay unverified. A changed outline is evidence of change only. The agent must still check the specific requested result. An unrelated update can change the tree, and successful actions with no visible change can remain unverified.

Sparse browser dialogs, sheets, alerts and menu reads skip the two 700 ms retries. Sparse non-modal browser frames retain their bounded loading retries. Existing OCR and screenshots remain separate from the control tree. Linux OCR is unavailable in this path. General semantic error recognition, visual-only outcome verification and multi-app task scoring remain open.

## 4. Performance

Existing paths include the Windows UI host, the Mac screen helper, cached application data, concurrent app enumeration and warm voice support. Stop now interrupts idle, settle, launch, save and plan delays. Hidden character mode skips pointer and bounds queries on each 50 ms tick. This does not remove the timer. No additional cache of live screen contents was introduced.

## Measurements

Apple M2, 8 GiB, macOS 27.2.1. These are local component measurements.

| Check | Observed | Scope |
| --- | --- | --- |
| Abort to idle rejection | Median 240.398 → 0.054 ms, max 240.876 → 0.336 ms | Eight samples per revision, abort 10 ms into a 250 ms poll, injected input watcher. Excludes speech and subprocess shutdown. |
| Sparse browser modal | Three helper reads reduced to one, two scheduled delays removed | Mocked helper, timer delays disabled. An ordinary sparse window still took three reads. |
| Native Apple Vision OCR | Median 188 ms, range 181–480 ms, 12 isolated reads | Four 800×500 Chromium fixtures, light/dark and loading/error, each repeated three times. All four expected strings appeared on each read. Includes helper startup. |
| OCR under concurrent test load | First call 84.307 s, subsequent 11 calls 255–440 ms | Direct helper run. The first call exceeded the host's 60 s budget. Its cause is unresolved. |
| Electron idle before pointer change | Mean CPU 3.34%, summed working sets 362.5 MiB | Ten 1 s samples from five processes, orb only, voice off, clipboard and shortcuts stubbed. Shared memory can be counted twice. No post-change CPU claim. |
| Startup | No valid result | The temporary Electron profile triggered a macOS Keychain prompt. The benchmark was stopped. Do not reset Keychain to run this check. |

The native Swift debug build finished in 40.77 s. This measures compilation only. Root tests passed 1,056/1,056. Extension tests passed 2,900 with 211 skipped in 62.31 s. Companion logic checks, extension build, typecheck and lint of changed files passed.

## Repeat the automated checks

From the checkout root on macOS, use a short temporary directory for socket paths. The root dependencies supply the demo agent SDK.

```sh
npm ci
TMPDIR=/tmp npm test
(cd companion-cross && node test/run.js)
cd extensions/friedliver-agents
npm ci
npm run build
npm run typecheck
TMPDIR=/tmp npm test
node scripts/maya-foundation-bench.mjs
```

The included benchmark measures cancellation only. For the OCR fixture, render “Project settings”, an input containing “Design review”, a “Save changes” button and “Loading files” changing to “Save failed” on click. Use 26 px Arial, capture both themes before and after the click, and time the native helper on those fixture PNGs. The browser drove the form, not Maya.

## Remaining validation

The local accessibility probe reported untrusted. Real desktop clicks, typing, scroll, voice interruption, physical monitor changes and end-to-end tasks remain unverified. Windows and Linux were not run. For a release score, run a fixed task set per platform with an independent expected-state check, record timeouts and refusals separately, and count only verified outcomes as successes. Recheck idle use and startup in a packaged app with a normal profile.

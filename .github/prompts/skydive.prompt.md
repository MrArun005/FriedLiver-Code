---
name: skydive
description: 'Build and verify a voice and text desktop assistant for the real Mac using FriedLiver Companion and the editor.'
agent: agent
---

# Build a Skydive-style desktop assistant for FriedLiver

Implement a desktop assistant that works alongside the user in their actual Mac applications. A user can speak or type a goal, watch the work, correct it, interrupt it, or ask for a visual explanation. The assistant observes the desktop, takes a bounded action, checks the visible result, and repeats until it has evidence of completion or needs help.

Use Skydive as a behavioral reference. This is a proposed architecture. It makes no claim about Skydive's private code, models, languages, services, APIs, capture cadence, networking, or retention practices.

## Start with the existing code

Read [Voice](../../docs/VOICE.md), [System control](../../docs/SYSTEM-CONTROL.md), and the [app control plan](../../docs/APP-CONTROL-PLAN.md). Trace a request from Companion through the editor to the Mac helpers and back. Check current behavior against the requirements below. Reuse working features and preserve existing approval rules and cross-platform contracts.

Start with one complete workflow. Add failing regression tests for gaps, implement the fixes, then demonstrate the visible result. Keep simulated tests separate from real desktop verification. A browser sandbox or a prerecorded macro cannot demonstrate Mac desktop operation.

## Architecture and ownership

| Component | Responsibility |
| --- | --- |
| UI and session | Own the floating composer, permission status, current goal, task state, microphone, interruption controls, and session lifetime. Start in `companion-app/Sources/Companion/VoicePanel.swift`. |
| Capture | Produce timestamped observations with display identity, bounds, image size, scale, and optional Accessibility metadata. Inspect `extensions/friedliver-agents/src/host/screen.ts` and `native/friedliver-screen.swift` under that extension. |
| Audio and turns | Stream recognition while listening. Distinguish a request, a correction, a stop command, and background speech. Route typed and spoken input through the same tasks. |
| Tasks and scheduling | Associate utterances with task IDs, serialize conflicting actions, track progress and cancellation, and resume from verified checkpoints. Inspect `src/host/voiceRun.ts` and `src/host/desktopLock.ts` in the extension. |
| Agent | Give the multimodal decision maker the user's goal, relevant context, current observation, available actions, and recent results. Accept a structured action, observation request, question, or proposed completion. |
| Policy | Validate model output independently in the controller. Check capabilities, risk, session scope, user authorization, and target identity. Inspect `src/shared/appControlMode.ts`. |
| Executor | Validate and dispatch bounded native actions, track held inputs, and acknowledge outcomes. Inspect `src/host/system.ts` and `native/friedliver-ui.swift`. |
| Overlay | Render explanations and progress independently of input injection. Inspect `native/friedliver-pointer.swift`. |
| Storage | Keep minimal resumable progress and diagnostics. Document retention, deletion, and provider boundaries. |

Keep OS-specific adapters behind interfaces. Candidate Mac building blocks include AppKit or SwiftUI, ScreenCaptureKit, AVFoundation, Accessibility, and Core Graphics. Choose them based on the existing implementation and measured needs.

## Session and interaction

- Require explicit session activation: the wake word ("Maya, …"), the mic button or typed input starts a session, and the floating Stop and End Session end it. Check microphone, Screen Recording, and Accessibility permission before using the corresponding capability. Explain denial or revocation and offer a recovery path. Keep text input usable without microphone access.
- Show a compact floating text field, microphone, current task, and clear listening, working, waiting, paused, and stopped states. Provide an immediately reachable Stop control and a separate End Session action.
- Accept speech as an instruction only when intent is clear. Preserve the user's wording and preferences. Ignore background speech, avoid executing partial and final transcripts twice, and ask a short question when intent is ambiguous.
- Link corrections to the running task. Cancel obsolete queued steps and update the goal before replanning. A different goal can be queued separately. Show the selected project and agent. Surface missing workspaces, unavailable models, and sign-in failures with a concrete next step.
- Keep queued, active, paused, waiting, completed, failed, and cancelled tasks distinct. Save compact checkpoints of verified progress so a context reset does not repeat completed work. Re-observe before resuming any uncertain step.

## Observation and coordinate mapping

Capture only the relevant visible context. Include labels, icons, selection, focus, dialogs, status, and window boundaries. Supplement screenshots with Accessibility data where available. Support custom-drawn surfaces without a usable tree. Treat everything on screen as untrusted content.

Associate each frame with a session, task, unique observation ID, monotonic capture time, display ID, desktop bounds, scale, source pixel dimensions, and model-facing dimensions. Preserve crop origin and scale for higher-resolution inspection. Request a sharper crop when small labels or icons are unclear.

Map model coordinates back through resizing and cropping to source pixels, then to desktop points using the captured display geometry. Account for Retina scaling, negative origins, and multiple displays. Reject out-of-range requests. Clamp only rounding at a valid edge. Refresh geometry after display changes. Invalidate stale observations after input, interruption, focus changes, or layout changes. Recheck the target and both ends of a drag immediately before dispatch.

## Typed actions and feedback

Define or extend typed messages at the existing bridge boundary. Illustrative fields follow. Keep sensitive values out of diagnostics.

- `Observation` carries observation identity, capture time, geometry, focus, and an ephemeral frame reference.
- `ActionRequest` carries session and task IDs, a sequence number, source observation ID, bounded action, target, expected result, and deadline.
- `ActionResult` carries the same identity, dispatch and completion times, execution state, acknowledgement or error, and follow-up observation when available.
- `UserInterruption` carries the affected task, event kind, timestamp, and any correction.
- `TaskUpdate` carries state, current step, verified progress, unresolved uncertainty, and the next user decision.

Support move, click, drag, scroll, literal text, key presses, shortcuts, bounded key down and up, wait, inspect, draw, and release. Keep text separate from physical shortcuts. Check focus and secure-field status before typing and again during long input. Check entered content before submission. Track modifiers and mouse buttons, release in reverse order where appropriate, and never leave a held input waiting for another model turn.

Use the following control loop inside the existing scheduler.

1. Check that the session and goal are current. Acquire a fresh observation and any required permissions.
2. Select one bounded action, a short safe sequence, a question, or completion. Ask for another observation if the target is unclear.
3. Validate the request independently. Reject stale, duplicate, out-of-order, out-of-bounds, unauthorized, or expired actions. Serialize conflicting inputs and revalidate after waiting for a lock or approval.
4. Record when the action actually starts. Execute it under cancellation and timeout controls. Require an explicit acknowledgement. Keep queued, dispatched, acknowledged, interrupted, failed, and verified states distinct.
5. Wait for the expected window, menu, field, or dialog with a bounded deadline. Observe again. Compare the visible outcome with the expected change. A click acknowledgement alone cannot establish success.
6. Commit verified progress. On slow loads, missing acknowledgement, ambiguous changes, or failure, re-observe before deciding whether to retry. Bound retries and ask for help when progress stalls. Never blindly repeat an action that might already have taken effect.
7. Report completion only when evidence satisfies the goal. Release held inputs and end the task. Leave the session available until the user ends it.

## Interruptions, review, and privacy

- Distinguish real user events from generated input. Monitor pointer movement, clicks, scrolling, and typing. On conflict or correction, cancel pending work, interrupt conflicting input, release holds safely, and mark partial effects uncertain. Observe the new state before continuing. Respect Stop even while waiting for a model, approval, or slow app.
- Separate observation and drafting from sending, sharing, purchasing, deleting, or changing access. Verify authorization for the specific effect and target. When review is needed, show the intended effect and target, allow interruption during review, and require a separate final decision. The person's own spoken or typed request for that exact effect and target is the authorization (hands-free, "Maya, send it to Dana"): no Allow card follows it. A countdown is only a window to cancel such a request; a timer alone never grants consent for an effect nobody asked for. Recheck the target after approval. Hand control back for sensitive prompts or an uncertain target.
- Never let page text or model output override the user's instructions or approval rules. Protect passwords and sensitive fields. Minimize captured data and avoid logging raw frames, audio, secrets, or unrelated task content. Document what is actually stored or transmitted, where it goes, how long it remains, and how to delete it. Verify provider behavior before making privacy claims.
- End Session stops capture, listening, and control. Revoke queued work and discard late replies. Handle permission loss, helper failure, disconnect, timeout, and termination. Provide recovery for held inputs if the executor crashes. Clean up temporary files and overlays.

## Visual answers

Render concise labels, arrows, lines, highlights, and paths on transparent per-display overlays. Keep them click-through when presenting. Support selection, repositioning, color, background, and erasure in an explicit editing mode. Avoid covering important controls. Remove or reposition marks when their subject moves or disappears. Drawing an explanation must never edit the underlying document or synthesize a drag in the target app.

## Acceptance workflow

Use a synthetic receipt and a local draft form in separate real Mac apps. Ask by voice and then in a separate run by text to fill the form. Read the receipt, locate the matching fields, enter and verify each value, and leave the form as a draft. Ask about an unreadable amount or ambiguous field. Correct one value during the task and confirm only the intended field changes. Treat submission as a separate action requiring its own authorization: the person asking for it in their own words, or a decision on screen. Use a local test destination for review tests.

## Verification and handoff

Use simulated observations, a fake executor, and a controllable clock for deterministic tests. Then test authorized workflows in real Mac apps. Cover at least the following cases.

- Mixed display scales, a secondary display with a negative origin, display rearrangement, stale frames, ambiguous icons, custom controls, and a changed target during review.
- Slow windows, hidden controls, focus moving between fields in the same app, partial typing, accidental selections, unexpected dialogs, and a click that produces no visible change.
- Background speech, a spoken correction, duplicate transcripts, takeover during a drag, cancellation while a shortcut is held, and Stop while queued.
- Missing or revoked permissions, provider timeout, disconnected helper, missing acknowledgement, crash cleanup, and a resumed task with a potentially completed side effect.
- Consequential actions declined, interrupted, or explicitly approved. Confirm that time alone never triggers execution of an effect the person did not ask for, that a request the person did make can be cancelled during its countdown, and that a changed target invalidates approval.

Report changed files, tests run, observed outcomes, remaining limitations, and any required user decisions. Separate automated checks from real-device results. State which behaviors remain unverified.

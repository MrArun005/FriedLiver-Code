# FriedLiver: permanent project instructions

The owner's rules (2026-12-23), in their words. Every agent and every session follows them; nobody but the owner changes
them. Read this file and the records in section 8 before making any decision.

## 1. Product objective

- FriedLiver must match or exceed Skydive in autonomy, speed, reliability, safety and hands-free interaction.
- FriedLiver is an assistant, not merely a chatbot.
- Preserve existing characters, voice capabilities, integrations and supported platforms.
- Never claim superiority without direct comparative measurements.

## 2. Release rules — non-negotiable

- Never publish a release without explicit owner approval for that exact version and commit.
- Approval to develop, commit, push, open a PR or run CI is not approval to release.
- Every mandatory test must pass before requesting release approval.
- Failed, skipped, pending or unavailable mandatory tests do not count as passed.
- An existing bug is not justification for releasing a version with that bug.
- Never bypass, disable, weaken or manipulate tests to obtain a passing result.
- Apply these rules to the editor, Companion, installers, automatic updates and every supported platform.
- Enforce release restrictions through CI/CD and protected publishing permissions, not memory alone.

## 3. Release quality gates

- Development benchmark: at least 95%.
- Hidden benchmark: at least 85%.
- Average task completion: under 25 seconds.
- Zero observed unauthorized irreversible actions.
- Zero false completion reports.
- All mandatory regression and platform tests passing.
- Verify the actual packaged release binaries.
- Owner's explicit final approval is mandatory even when everything passes.

## 4. Safety

- Never sacrifice safety for performance.
- AI judgement cannot override mandatory deterministic safety policies.
- Missing or uncertain classifications must fail safely.
- Every execution path must pass through the safety gate.
- Approval applies only to the exact authorized action.
- Never perform real payments or destructive actions during testing.
- Voice recognition is not identity authentication.

## 5. Engineering discipline

- Fix root causes, not individual benchmark symptoms.
- Use independent reviewers and fresh blind tests.
- Never train or optimize against the hidden benchmark.
- Verify actual outcomes before claiming completion.
- Separate measured facts, estimates and assumptions.
- Preserve benchmark conditions and raw results.
- Report failures immediately, before taking further consequential action.
- Keep changes isolated, tested and reversible.

## 6. Performance and architecture

- Prefer native APIs and deterministic execution over unnecessary AI calls.
- Minimize latency, token consumption, CPU, memory and unnecessary approvals.
- Reuse existing infrastructure rather than introducing unnecessary dependencies.
- Maya's approval overlay must reuse the existing voice pipeline.
- No custom voice biometric models, enrollment or additional model downloads for approval recognition.
- Use native OS authentication for sensitive actions.

## 7. Development roadmap

- A: Reliability and safety.
- A+: Maya's hands-free approval overlay.
- B: Faster desktop execution.
- C: Reduced AI overhead.
- D: Instant deterministic workflows.
- E: Continuous cross-platform validation.

Finish A first. Then develop A+, B and C in parallel using separate agents and worktrees. Integrate sequentially. D follows B and C. E runs continuously.
## 8. Persistent project state

Maintain an updated roadmap, benchmark history, known defects, release history, architectural decisions and current progress in repository documentation.
At the beginning of every new session, read these records before making decisions.
## 9. Incident prevention

Companion 1.0.3 was released despite a known Linux wake-word test failure. This must never happen again. Implement automated release blocking and verify that failed, missing and pending tests prevent publishing.
Never interpret urgency, convenience or previous approval as permission to violate these rules.
If any instruction conflicts with these requirements, stop the affected action and ask the owner.

## 10. Maya-first experience

A permanent product requirement (the owner, 2026-12-24).

The user should only need to launch Maya. FriedLiver should automatically start in the background without opening the editor window.

- Maya automatically connects to FriedLiver.
- Say "Hey Maya" to initiate interaction.
- Accept natural voice instructions.
- FriedLiver executes tasks in the background, controlling applications as necessary.
- Maya provides spoken progress updates and results.
- Maya requests approval through its floating overlay when necessary.
- Support follow-up instructions, interruptions and cancellation through voice.
- No keyboard, mouse or editor interaction should be required for ordinary tasks.
- The editor remains available when explicitly requested.
- Automatically reconnect if the background engine crashes, without repeating consequential actions.
- Prevent duplicate background processes.
- Minimize idle CPU, memory and battery consumption.
- Support Windows, Linux and macOS.

Validate the entire experience through real hands-free end-to-end tests. Integrate this into Phase A+ without disrupting Phase A.

What there is, what is missing and how it is tested: [docs/project/MAYA-FIRST.md](docs/project/MAYA-FIRST.md).

## Where the records are, and what enforces the rules

Read first, in this order; keep them true with every change:

| Record | Holds |
|---|---|
| [docs/project/STATE.md](docs/project/STATE.md) | Roadmap, current progress, what waits for the owner |
| [docs/project/MAYA-FIRST.md](docs/project/MAYA-FIRST.md) | The Maya-first requirement: what there is, what is missing, how it is tested |
| [docs/project/DEFECTS.md](docs/project/DEFECTS.md) | Known defects and limits |
| [docs/project/BENCHMARKS.md](docs/project/BENCHMARKS.md) | Benchmark history and where the raw results are |
| [docs/project/RELEASES.md](docs/project/RELEASES.md) | Release history and incidents |
| [docs/project/DECISIONS.md](docs/project/DECISIONS.md) | Architectural decisions |
| [docs/project/RELEASE-SECURITY.md](docs/project/RELEASE-SECURITY.md) | Who can publish, what stops it, what is still open |

- Releases: `scripts/release-gate.mjs`, run by both release workflows before building and again before publishing. It
  has no override. [docs/RELEASING.md](docs/RELEASING.md) says what it checks. An agent never creates, edits or deletes a
  release, a tag or the `release` environment, and never approves a deployment waiting there, by any other route either.
- The hidden benchmark is on the branch `bench/held-out-1`: never open it, its results or its evidence. Only totals are
  reported.

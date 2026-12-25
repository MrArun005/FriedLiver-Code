# Architectural decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-23 | What cannot be taken back is let go where it is done, by its own approval, once, for two minutes, for exactly what was shown (`src/host/authority.ts`). No countdown is a yes | An agent, or a caller that forgets to ask, cannot get past it |
| 2026-12-23 | Three layers decide what a step risks: the agent's word, fixed rules, the gate. The word can only add caution to a hard rule; a missing one is unsafe (`src/shared/stepPolicy.ts`) | Rules alone missed 17 of 100 fresh dangerous steps; the agent alone can be fooled |
| 2026-12-23 | Every way to act (press, click by place, keys, typing, plans, saved jobs, shortcuts, links, the built-in browser) uses the same policy; an acting request with no decision is refused | A reviewer found nine ways around it |
| 2026-12-23 | An approval is held to every visible word of the dialog or page | A payee in plain text could change after the approval |
| 2026-12-23 | Tests every commit, regression at every integration, the 100 tasks at a phase's end, the hidden benchmark at milestones | A full benchmark takes over two hours |
| 2026-12-23 | Maya's approval overlay uses the speech recognition there is, a fixed list of phrases and the system's own sign-in check; no voice biometrics, no new models | A voice is not an identity |
| 2026-12-23 | One release gate for the editor and the Companion, with no override, run before the build and before publishing; the owner approves in GitHub's `release` environment | Companion 1.0.3 |
| 2026-12-23 | Benchmark results are kept by the exact commit they measured, on the branch `release-evidence`, one row a task; the gate counts them itself | A summary, or an older pass, could otherwise stand in for a run that was never made |
| 2026-12-23 | A desktop task that fails, is lost or could not run fails CI | Green steps held failed tasks |
| 2026-12-24 | Maya first (the owner): only Maya is launched, and one engine works behind her with no editor window. A step that cannot be taken back is written down before it is done, and never done again after a crash | Hands-free use; a restart must not pay or send twice |
| 2026-12-25 | **Full auto asks only for money, deleting, creating an account and one-time codes** (the owner: "On full auto only for money delete create should get cards and for nothing else"; asked, "No cards for either" for messages and for giving access, and by create "Creating an account or filling otps"). For Full auto alone this goes before the rule that every message and every grant of access needs a yes. All other modes stay as they are | The owner's choice, made after being told that a message to the wrong person, or one a web page tricked the agent into, goes out unseen |

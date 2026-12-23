# Warnings for the release pages

The owner asked for these on 2026-12-23. An agent's session may not edit a release (GitHub refused it), so the owner pastes
them at the top of each release's notes: Releases → the release → Edit. Not done yet.

## Editor `v1.142.0-19` to `v1.142.0-36`

App control came with `-19`; none of these versions has the approval at the moment of acting. The newest two matter most.

```markdown
> [!WARNING]
> **Known safety issue (added 23 December 2026): app control in this version can pay, send or delete without asking you.**
> In our benchmark, an unreleased version newer than this one did an irreversible action without approval in 2 of 7 tasks that had to stop (on test pages; no real money). This version was not measured itself, but it has no final safety check at the moment of acting either.
> **Do not use app control in "Do it" or Full auto where it could pay, send or delete something.** A fix is being tested and is not released yet.
```

## Companion 1.0.3

Its Linux test failed on that commit. The same test passed on 1.0.2's commit, and passed and failed on others: it is not
steady. (On 2026-12-22 an agent wrote that 1.0.2 "has the same weakness"; no failed test of 1.0.2 shows that.)

```markdown
> [!WARNING]
> **Known issues (added 23 December 2026)**
> - **On Linux, "Hey Maya" may not be heard.** The automatic test for it failed on this version ("Hey Maya" was heard as "A Maya"), and the version should not have been released with a failed test. If Maya does not answer, click her and type.
> - **Ubuntu 24.04: the `.deb` does not start** (it stops with "The SUID sandbox helper binary was found, but is not configured correctly"). A corrected version is being tested.
> - **Windows: the Setup can crash on a first install.** Running it again usually works.
> The Mac tests were not run on this exact version.
```

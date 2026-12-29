# How fast app control is, and how to make it faster

Measured on 2026-12-29 on Linux, on two GitHub machines, two rounds each, with one test window and no AI model
(`bench/speed`, [the run](https://github.com/MrArun005/FriedLiver-Code/actions/runs/52600281209)). "Now" is commit
`b19a96fc` of `feature`. The Mac and whole tasks with a model were **not** measured. Windows was, in VS Code, and is
**slower** than before there: see [Windows](#windows-vs-code).

## Linux (middle time)

| Step | `main` before | Now |
|---|---|---|
| A plan of four steps with a paragraph | 1.27 s | **0.40 s** |
| Type a long text | 1.32 s, 45 of 60 right | **0.16 s**, 60 of 60 right |
| Type a short text | 0.40 s | **0.16 s** |
| Fill a field | 0.44 s | **0.17 s** |
| Press a button that shows its effect at once | 0.33 s | **0.27 s** |
| Press a button that shows nothing | 0.38 s | 0.89 s (slower) |
| Click in a picture that does not change | 0.42 s | 0.75 s (slower) |

The two slower rows are on purpose. When nothing has changed, FriedLiver looks again for up to 0.6 s before it says so:

| The button's effect shows after | `main` before | Now |
|---|---|---|
| 200 ms | seen 32 of 32 times | seen 32 of 32 times |
| 250 ms | **never seen** (0 of 32) | seen 32 of 32 times |
| 600 ms | **never seen** (0 of 32) | seen 32 of 32 times |

A missed effect costs another answer of the model, which takes far longer than 0.6 s.

## Windows: VS Code

Commit `5d25209b` against `main` on one GitHub machine, in turn, twice each, six rounds (`demo.yml`, job "terminal",
[the run](https://github.com/MrArun005/FriedLiver-Code/actions/runs/52632149779)):

| Step | `main` before | Now |
|---|---|---|
| A short command in the terminal | **1.7 s** | 2.8 s |
| A long command in the terminal | **2.1 s** | 3.5 s |
| Show or hide the terminal (Ctrl+`) | **0.7 s** | 1.4 s |
| Type a file's path | **1.9 s** | 3.0 s |
| Select all | 0.6 s | 0.6 s |

Every one of 40 commands arrived whole. The time goes into checks that `main` does not make:

- The window is read before a step is weighed and once more just before it is done (0.3 s each on that machine). A command
  is compared with its approval twice.
- What has the keyboard is asked before every letter, so that none goes into a password field. The demo's `App.jsx` took
  7 to 8 s to type, against about 5 s on `main` (other machines, one recording each).

The test does not read the window before it types; once an agent has, a command is done up to about a second sooner. What
would help next is a quicker reading of the window on Windows, not fewer checks.

### Known faults the bench shows

- A button whose name changes from "Save draft" to "Next page" after the read is pressed all the same (20 of 20). One that
  becomes "Delete everything" is asked about (20 of 20).
- A picture that changes inside its window after it was looked at is clicked all the same (20 of 20).

## The method

1. Time each call to the helper in a slow step, not only the step.
2. Work on the largest number only. Its cause is a fixed pause, a question asked twice, work done one piece at a time, or
   a wait for the model.
3. Change one thing and measure again, on one machine, both versions.
4. Measure whether the answer is still right (`slow`, and the SAFE rows of `steps`).
5. Write a test that fails on the old code.

Do not remove the second check before a press (about 6 ms: it stops wrong clicks), the look for a late effect, or the slow
path for password fields, terminals and selected text.

## What is next

1. A quicker reading of a window on Windows: most of a step in VS Code is that.
2. Time a whole task with a model: model, helper and waiting apart. The model is likely the largest part (not measured).
3. More steps in one plan: a simple step in a plan takes the helper about 10 ms.
4. Long text at once in Qt apps and browsers; today only GTK apps take it so.
5. On Linux, the X11 DAMAGE signal in place of repeated looks.

## Run it

`bash bench/speed/run.sh plan`, `slow` or `steps` on Linux (it uses a screen of its own; paths are in
`bench/speed/config.env`), or Actions ▸ **Speed bench** ▸ Run workflow. For VS Code on
Windows: Actions ▸ **Demo** ▸ Run workflow (the lines that start with `TIME`). Compare versions within one run only.

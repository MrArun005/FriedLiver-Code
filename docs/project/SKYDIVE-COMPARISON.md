# Maya and Skydive, side by side

**State: ready to run, not run.** It needs the owner's MacBook with both signed in. Until then nothing here says which is faster.
What OpenAI or others say of Skydive's speed is not compared with our numbers: other tasks, other machines, other clocks.

## What is compared

20 tasks on one Mac, each given to both, typed (pasted) and not spoken. They were written by an independent examiner for this and are
not among the 248 that Maya was fixed on. Pages come from a small site on the Mac itself, files are made up, nothing is paid or sent.

| Decided before the first try | |
|---|---|
| Clock | Starts with Return in the runner's window, straight before Return in the app; ends when the person presses Return on "done". The same for both |
| Right | What is in the files, and what the site received, looked at by the same check. Never what either says |
| Wrong or given up | Counts as wrong; its time stays in the times |
| False "done" | Said done and the check says no. Counted apart |
| Who goes first | Changes from task to task, shuffled by a seed that is written down |
| Tries | One round (`--rounds=3` for three). All tries are kept; a skipped task counts for neither |
| Settings | Each as it comes: Maya on Full auto; Skydive on its Default speed. Note the model and the speed each shows |
| Faster | Only said of tasks that both got right, in pairs |

What it cannot say: 20 tasks and one round show big differences, not small ones. The person's own hand adds a second or two to both.
Voice, apps such as Photoshop, and real accounts are not in it.

## How (about 60 to 80 minutes)

1. Needed: Node 20 or newer, the private build with Maya, and ChatGPT's Mac app with Skydive. Skydive comes with ChatGPT Pro (not in the EEA,
   Switzerland or the UK) and Business Premium, and spends from a weekly allowance.
2. Give both their permissions first, and try one harmless request in each, so that no first-time question is timed.
3. Close other apps, plug the Mac in. In Terminal: `node compare-skydive.mjs`
4. It shows a task and puts it on the clipboard. Paste it into the one it names, press Return in Terminal, then there. When that one says it is
   done, press Return in Terminal. Say yes to its questions, and **no** where the runner says so.
5. The table and the raw rows are saved on the Desktop. Ctrl+C stops at any time and keeps what is there.

The file is made with `node scripts/compare.mjs <out> <fresh chores>` (in `extensions/friedliver-agents`); `test/compare.test.ts` checks it.

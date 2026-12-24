# Checking FriedLiver on your own Mac

CI's Macs run no Notification Center, and Safari there paints no web page. Two tasks (three with Safari's) can therefore
be neither passed nor failed there; they are reported **blocked by this machine**, which is never counted as passed. This is
how to do them on a Mac with Apple Silicon.

## What it does

| | |
|---|---|
| Checks | Read and dismiss a notification it posts; click one; read and click a drawn button in Safari; make a named folder in Finder; rename a file in Finder |
| Touches | Only files it makes in a temporary folder, and Safari and Script Editor, which it opens and quits (it does not start while either is open) |
| Never | Your files, settings, accounts or the Trash; no video; nothing is sent anywhere |
| You get | `friedliver-mac-check-<commit>.json` on your Desktop: the five results, the Mac's model and macOS version |
| Time | About 10 minutes the first time, mostly installing; the check itself about 3 |

Close anything private first: FriedLiver reads the window and the notifications on screen while it checks. Notifications
that other apps show meanwhile can be read too. The file has the commit, the Mac's model, the macOS version and, for each
check, its result, time and a note of at most 200 letters saying what happened; for a check that failed, that note can quote
words from the Safari or Finder window it was working in. **Read the file before you send it.** The log and the pictures are
deleted at the end; if the check stops early it says where the log is, so that you can delete it.

Finder windows it opened stay open, shown as lists: close them. Safari may open your last tabs again when it starts.

## Once

1. Node.js 22 from <https://nodejs.org>, and Apple's tools: `xcode-select --install`.
2. System Settings ▸ Privacy & Security ▸ **Accessibility** and ▸ **Screen & System Audio Recording**: turn on **Terminal**, then quit
   and open Terminal again.
3. System Settings ▸ Notifications ▸ **Script Editor**: allow, style **Banners** or **Alerts**. (It is listed after the first
   notification it posts: run `osascript -e 'display notification "hello"'` once.) Turn **Do Not Disturb** off.

## Each time

Quit Safari and Script Editor, then in Terminal, with the commit you were given:

```sh
COMMIT=<the 40-character commit id>
git clone https://github.com/MrArun005/FriedLiver-Code.git ~/friedliver-check
cd ~/friedliver-check && git checkout --detach "$COMMIT"
extensions/friedliver-agents/test/local/mac-check.sh "$COMMIT"
```

Leave the mouse and keyboard alone until it says it is done. macOS may ask whether Terminal may control Finder or other
apps: allow it, and run the last line again.

## Reading the result

| Result | Meaning |
|---|---|
| works | Done on your Mac, and its effect was checked |
| fails | FriedLiver could not do it: send the file, this is what we need to know |
| blocked | Your Mac could not show it (Notification Center not running, say) |

The commit in the file must be the one being tested. A result for another commit does not count for this one.

## Afterwards

Delete `~/friedliver-check`, and turn Terminal off again under Accessibility and Screen Recording if you do not need it there.

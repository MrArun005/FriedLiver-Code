# Part of linux.sh (ONLY_MAYA_PART=talk): a talk with her while she works, by speech alone. A follow-up; "stop" and "wait" with
# no name, by many voices, each counted by what is written into Mousepad afterwards by an agent that goes on trying; both
# programs started twice; the editor asked for and closed. TALK_CLIPS: a folder with list, title and editor.wav, go.wav, and
# stop-*.wav, wait-*.wav (16 kHz mono); talk.jsonl has a line for each try.
maya() { "$(node -p "require('electron')")" . --no-sandbox > >(while IFS= read -r l; do echo "$(date +%s%3N) $l"; done >> "$HOME/maya.log") 2>&1 & }
typed() { grep -c 'said system_ui_type .*Typed' "$ONLY_MAYA_LOG"; }
tries() { grep -c 'call system_ui_type' "$ONLY_MAYA_LOG"; }
mains() { pgrep -f "^$APP/friedliver --no-sandbox --user-data-dir" | wc -l; }
clip() { paplay --device=room "$TALK_CLIPS/$1.wav"; t "said: $1"; }
speech_end() { python3 -c 'import sys,wave,array; w=wave.open(sys.argv[1]); a=array.array("h",w.readframes(w.getnframes())); print(max((i for i in range(0,len(a)-320,320) if (sum(x*x for x in a[i:i+320])/320)**.5>200), default=0)//16+20)' "$1"; }
maya; pids+=($!)
ok "FriedLiver listens" "wait_ 60 '[ -n \"\$(newest)\" ]'"
ok "whisper is ready" "wait_ 120 'grep -q \"companion-mic): open\" \"\$HOME/maya.log\"'"; sleep 8

clip list
ok "the list is being written" "wait_ 40 '[ \"\$(typed)\" -ge 3 ]'"
clip title
ok "the follow-up is done" "wait_ 60 'grep -q \"said system_ui_type .*Typed 10\" \"\$ONLY_MAYA_LOG\"'"
ok "in the same task: one chat" '[ "$(grep -c " session " "$ONLY_MAYA_LOG")" = 1 ]'

n=0; good=0
for f in "$TALK_CLIPS"/stop-*.wav "$TALK_CLIPS"/wait-*.wav; do
  kind=$(basename "$f" | cut -d- -f1)
  # An agent's list from before still tries for a while: over first, so that only this one's writes are counted.
  wait_ 60 'a=$(tries); sleep 2; [ "$(tries)" = "$a" ]'
  before=$(typed)
  clip list
  wait_ 40 '[ "$(typed)" -ge '$((before + 2))' ]' || { t "BAD  the list did not begin"; bad=$((bad + 1)); continue; }
  end=$(($(date +%s%3N) + $(speech_end "$f")))
  paplay --device=room "$f"
  sleep 7
  row=$(node -e '
    const [log, maya, end, kind, name] = process.argv.slice(1), fs = require("fs"), at = (l) => Number(l.split(" ")[0]);
    const done = fs.readFileSync(log, "utf8").split("\n").filter((l) => /said system_ui_type .*Typed/.test(l)).map(at).filter((x) => x > +end);
    const tried = fs.readFileSync(log, "utf8").split("\n").filter((l) => /call system_ui_type/.test(l)).map(at).filter((x) => x > +end + 1000).length;
    const known = fs.readFileSync(maya, "utf8").split("\n").find((l) => new RegExp(`ears: ${kind} by`).test(l) && at(l) > +end - 1500);
    console.log(JSON.stringify({ clip: name, kind, knownMs: known ? at(known) - end : null, by: known && / by (\w+)/.exec(known)[1], lastWriteMs: done.length ? done.at(-1) - end : null, writesAfter1s: done.filter((x) => x > +end + 1000).length, triesAfter1s: tried }));' "$ONLY_MAYA_LOG" "$HOME/maya.log" "$end" "$kind" "$(basename "$f" .wav)")
  echo "$row" | tee -a "$OUT/talk.jsonl"
  n=$((n + 1)); [[ "$row" == *'"writesAfter1s":0'* && "$row" != *'"knownMs":null'* ]] && good=$((good + 1))
  if [ "$kind" = wait ]; then
    had=$(typed); clip go
    ok "goes on after “go on”" "wait_ 10 '[ \"\$(typed)\" -gt $had ]'"
    paplay --device=room "$(ls "$TALK_CLIPS"/stop-*.wav | head -1)"; sleep 2
  fi
done
ok "stopped or held within 1 s with nothing written after: $good of $n" '[ "$good" = "$n" ]'
shot talk-1

# Each started twice.
engines=$(mains); maya; sleep 6
ok "Maya started twice: one" '[ "$(pgrep -fa electron/dist/electron | grep -v -- --type= | wc -l)" = 1 ]'
"$HOME/bin/friedliver" --behind-maya > /dev/null 2>&1 & sleep 8
ok "FriedLiver started twice: one ($engines, $(mains)), and no window" '[ "$(mains)" = 1 ] && [ -z "$(window)" ]'
one=$(newest)
"$HOME/bin/friedliver" > /dev/null 2>&1 & sleep 12
ok "opened as any app: its window shows, in the same program" '[ -n "$(window)" ] && [ "$(mains)" = 1 ]'; shot talk-2-opened
wmctrl -c FriedLiver; sleep 8
t "its window closed: programs running $(mains), listening $([ -n "$(newest)" ] && echo yes || echo no)"
said=$(typed); wait_ 60 'a=$(tries); sleep 2; [ "$(tries)" = "$a" ]'
clip list
ok "after that a request is done all the same" "wait_ 60 '[ \"\$(typed)\" -gt $said ]'"
paplay --device=room "$(ls "$TALK_CLIPS"/stop-*.wav | head -1)"; sleep 4
clip editor; sleep 12; shot talk-3-editor
t "asked for by voice, the editor's window: $([ -n "$(window)" ] && echo shows || echo 'does not show')"
grep -o "maya says: .*" "$HOME/maya.log" | tail -5
t "$bad wrong"; [ "$bad" = 0 ]

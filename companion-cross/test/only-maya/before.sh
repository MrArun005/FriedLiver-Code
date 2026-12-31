# Part of linux.sh (ONLY_MAYA_PART=before): with the start behind Maya turned off (BEFORE=off), or on and failing (BEFORE=fails:
# the program ends at once; BEFORE=silent: it never listens), a spoken request still starts FriedLiver as it did before
# there was that way, by friedliver://open, and is done.
printf '[Desktop Entry]\nType=Application\nName=FriedLiver URL\nExec=%s --open-url %%U\nMimeType=x-scheme-handler/friedliver;\nNoDisplay=true\n' "$HOME/bin/friedliver" > "$XDG_DATA_HOME/applications/friedliver-url.desktop"
printf '[Default Applications]\nx-scheme-handler/friedliver=friedliver-url.desktop\n' > "$XDG_CONFIG_HOME/mimeapps.list"
case ${BEFORE:-off} in
  off) sed -i 's/{"setupDone"/{"behind":false,"setupDone"/' "$conf/settings.json" ;;
  fails) sed -i '1a [[ "$*" != *--behind-maya* ]] || exit 1' "$HOME/bin/friedliver" ;;
  silent) sed -i '1a [[ "$*" != *--behind-maya* ]] || exec sleep 600' "$HOME/bin/friedliver" ;;
esac
"$(node -p "require('electron')")" . --no-sandbox > >(while IFS= read -r l; do echo "$(( $(date +%s%3N) - T0 )) $l"; done > "$HOME/maya.log") 2>&1 & pids+=($!)
ok "whisper is ready" "wait_ 120 'grep -q \"companion-mic): open\" \"\$HOME/maya.log\"'"
if [ "$BEFORE" = silent ]; then sleep 2; else sleep 12; fi
ok "FriedLiver does not run yet" '[ -z "$(newest)" ]'
say note
ok "the request starts it, and is done" "wait_ 75 'grep -q \"said system_ui_type .*Typed 16\" \"\$ONLY_MAYA_LOG\"'"; sleep 3; shot "before-${BEFORE:-off}"
t "FriedLiver's window: $([ -n "$(window)" ] && echo shows || echo 'does not show')"
grep -o "maya says: .*" "$HOME/maya.log"
t "$bad wrong"; [ "$bad" = 0 ]

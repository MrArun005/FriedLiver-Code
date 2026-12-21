#!/bin/bash
# release-check.yml, macOS: answers the runner's own Local Network question (runnerPrompt.js) every 2 s for the whole
# job; the runner ends it with the job. Each answer goes to the log with the time, and so does each new error (once).
#
#   nohup bash test/release/runnerPrompt.sh <log> &
log=${1:?usage: runnerPrompt.sh <log file>}
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$(dirname "$log")"
echo "$(date -u +%FT%TZ) watching for the runner's Local Network question" >> "$log"
last_error=
end=$((SECONDS + 5 * 3600))
while [ "$SECONDS" -lt "$end" ]; do
  if said=$(osascript -l JavaScript "$here/runnerPrompt.js" 2>&1); then
    [ -n "$said" ] && echo "$(date -u +%FT%TZ) answered Allow: $said" >> "$log"
  elif [ "$said" != "$last_error" ]; then
    echo "$(date -u +%FT%TZ) could not look: $said" >> "$log"
    last_error=$said
  fi
  sleep 2
done

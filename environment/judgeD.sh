#!/bin/bash
# judge.sh LIST-of-evidence-dirs : four at a time
cd /tmp/claude-0/s/765838129018/scratchpad/treeD/extensions/friedliver-agents
printf '%s\n' "$@" | xargs -P 4 -I{} sh -c 'XDG_CONFIG_HOME=$(mktemp -d) node test/chores/judge.mjs {} sonnet > {}/../judge.log 2>&1; echo "$? {}"'
echo JUDGED

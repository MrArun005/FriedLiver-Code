#!/bin/bash
# ab.sh RUN PARTS MODEL [LIST] : versions A and B, part by part in turn, the order swapped each time, on one quiet desktop
S=/tmp/claude-0/s/765838129018/scratchpad; R=$1; N=$2; M=$3; export FRIEDLIVER_CHORES_LIST=$4
for i in $(seq $N); do
  [ $((i%2)) = 1 ] && O="D" || O="D"
  for V in $O; do
    [ -e $S/m/$R-$V/$i/done ] && continue
    mkdir -p $S/m/$R-$V; [ -d $S/m/$R-$V/$i ] && mv $S/m/$R-$V/$i $S/m/$R-$V-cut-$i-$(date +%s)
    ln -sfn $S/tree$V/extensions/friedliver-agents/test/chores/claudeBrain.mjs $S/m/brain.mjs
    pgrep -f "Xvfb :96" >/dev/null || rm -f /tmp/.X96-lock /tmp/.X11-unix/X96
    dbus-run-session $S/m.sh $R-$V/$i $S/tree$V 96 "" $i/$N $M >/dev/null 2>&1
    touch $S/m/$R-$V/$i/done; echo "$(date +%T) $V $i" >> $S/m/$R.progress
  done
done
echo ALL DONE >> $S/m/$R.progress

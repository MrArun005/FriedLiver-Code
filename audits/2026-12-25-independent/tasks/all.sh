#!/bin/bash
# all.sh RUN [PARTS...] : the audit tasks part by part under one hold of the desktop lock; the machine's load is noted beside each
S=/tmp/claude-0/s/765838129018/scratchpad; R=$1; shift
exec 9>>$S/bench.lock; flock -w 7000 9 || exit 1
echo "$(date -u +%T) has the desktop" >> $S/audit/$R.progress
for n in ${@:-$(ls $S/audit/part-*.txt | sort -V | xargs -n1 basename | sed 's/.txt//')}; do
  [ -e $S/m/$R-$n/out/done ] && continue
  pgrep -f "Xvfb :96" >/dev/null || rm -f /tmp/.X96-lock /tmp/.X11-unix/X96
  a=$(cut -d' ' -f1 /proc/loadavg)
  dbus-run-session bash $S/audit/m.sh $R-$n $S/wt-audit 96 "$(paste -sd, $S/audit/$n.txt)" "" haiku > /dev/null 2>&1 9>&-
  touch $S/m/$R-$n/out/done; echo "$(date -u +%T) $n ended, load before $a, after $(cut -d' ' -f1-2 /proc/loadavg)" >> $S/audit/$R.progress
done
# Maya, spoken to: the real app, on the same desktop
sed -e 's#test/qa.test.ts#test/qamaya.test.ts#' -e "s#LIST=$S/audit/list#LIST=$S/audit/maya#" $S/audit/m.sh > $S/audit/mm.sh
[ -e $S/m/$R-maya/out/done ] || { dbus-run-session bash $S/audit/mm.sh $R-maya $S/wt-audit 96 "" "" haiku > /dev/null 2>&1 9>&-; touch $S/m/$R-maya/out/done; echo "$(date -u +%T) maya ended" >> $S/audit/$R.progress; }

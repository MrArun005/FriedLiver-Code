S=/tmp/claude-0/s/765838129018/scratchpad; cd $S/wt-next/extensions/friedliver-agents; node esbuild.mjs >/dev/null 2>&1
for i in 1 2 3; do npx vitest run --shard=$i/3 --maxWorkers=3 > $S/m/suite-r8-$i.txt 2>&1; done; FL_ONLY="" bash $S/real5.sh 99 > $S/m/real-r8.txt 2>&1
grep -aE "^ *(FAIL|Tests|Test Files)|AssertionError" $S/m/suite-r8-*.txt $S/m/real-r8.txt | sort -u | cut -c1-240
cd $S/treeD && rm -f extensions/friedliver-agents/octave-workspace && git checkout -q --detach adfe0571177de9e417f9d98bc91be3116ce266cf && cd extensions/friedliver-agents && node esbuild.mjs >/dev/null 2>&1; git rev-parse --short HEAD; git status -s | head -3
pkill -f "Xvfb :96"; sleep 1; rm -f /tmp/.X96-lock /tmp/.X11-unix/X96
bash $S/ad.sh phB 10 haiku; grep -L FINISHED $S/m/phB-D/*/log; grep -l "NO WINDOW MANAGER" $S/m/phB-D/*/log; ls $S/m/phB-D/*/trace/*.json | wc -l

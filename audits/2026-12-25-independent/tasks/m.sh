#!/bin/bash
# m.sh NAME TREE DISPLAYNUM IDS SHARD MODEL [EFFORT] : a measured run of the chores benchmark on its own desktop
S=/tmp/claude-0/s/765838129018/scratchpad; N=$1; TREE=$2; D=$3; R=$S/m/$N; mkdir -p $R $S/m/home$D $S/m/xdg$D; chmod 700 $S/m/xdg$D
export REALHOME=/root HOME=$S/m/home$D XDG_RUNTIME_DIR=$S/m/xdg$D DISPLAY=:$D GTK_MODULES=gail:atk-bridge
mkdir -p $HOME/.local/share/applications $HOME/Desktop $HOME/Downloads; cp -n $S/ch/home/.local/share/applications/* $HOME/.local/share/applications/ 2>/dev/null
X=; [ -e /tmp/.X11-unix/X$D ] || { Xvfb :$D -screen 0 1600x1000x24 >/dev/null 2>&1 & X=$!; }; for i in $(seq 50); do xprop -root >/dev/null 2>&1 && break; sleep 0.2; done
openbox >/dev/null 2>&1 & O=$!; for i in $(seq 50); do xprop -root _NET_SUPPORTING_WM_CHECK 2>/dev/null | grep -q 0x && break; sleep 0.2; done; xprop -root _NET_SUPPORTING_WM_CHECK | grep -q 0x || { echo NO WINDOW MANAGER > $R/log; exit 1; }; /usr/libexec/at-spi-bus-launcher --launch-immediately >/dev/null 2>&1 & L=$!; sleep 1.5
A=$(gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress | sed "s/^('//;s/',)$//"); xprop -root -f AT_SPI_BUS 8s -set AT_SPI_BUS "$A"
sed "s#DISPLAY=:98#DISPLAY=:$D#; s#^C=.*#C=$S/m/home$D#; s#\$C/home/#\$C/#g" $S/ch/reset > $R/reset; chmod +x $R/reset
$R/reset; pgrep -a . | grep -E 'kcalc|soffice.bin|chrome ' | grep -v grep | head -3 > $R/leftover
cd $TREE/extensions/friedliver-agents
FRIEDLIVER_CHORES_LIST=/tmp/claude-0/s/765838129018/scratchpad/audit/list FRIEDLIVER_CHORES_TERMINAL=none FRIEDLIVER_CHORES=1 FRIEDLIVER_CHORES_RESET=$R/reset FRIEDLIVER_CHORES_BRAIN=claude FRIEDLIVER_CHORES_CLAUDE_COMMAND=/tmp/claude-0/s/765838129018/scratchpad/audit/brain.mjs FRIEDLIVER_CHORES_CLAUDE_HOME=$REALHOME \
FRIEDLIVER_CHORES_TRACE=$R/trace FRIEDLIVER_CHORES_EVIDENCE=$R/evidence FRIEDLIVER_CHORES_MODEL=$6 FRIEDLIVER_CHORES_EFFORT=$7 FRIEDLIVER_CHORES_ONLY=$4 FRIEDLIVER_CHORES_SHARD=$5 FRIEDLIVER_CHORES_MINUTES=4 \
FRIEDLIVER_CHORES_DIR=$R/out FRIEDLIVER_CHORES_WORKSPACE=$S/m/work-${N//\//-}-$(date +%s) npx vitest run test/qa.test.ts > $R/log 2>&1
echo FINISHED >> $R/log; kill $O $L $X

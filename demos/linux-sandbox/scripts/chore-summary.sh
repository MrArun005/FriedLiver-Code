#!/bin/bash
# Prints a chore's timings: the spoken parts from the recorded sound, and each agent step.
N=$1; D=/home/user/rec/chores
ffmpeg -loglevel error -y -i $D/$N.wav -ar 16000 -ac 1 /tmp/cs.wav
/home/user/wsrc/package/cpp/whisper.cpp/build/bin/whisper-cli -m "$HOME/.config/FriedLiver Companion/whisper/ggml-base.en-q8_0.bin" -f /tmp/cs.wav -np 2>/dev/null | grep -v '^$'
cat $D/$N-silence.txt; echo; cat $D/$N-steps.log; cat $D/$N-approve.log

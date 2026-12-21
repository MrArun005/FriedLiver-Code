#!/bin/bash
# Gets the desktop ready for a dashboard take: closes the demo apps, opens the dashboard fresh, hides FriedLiver.
/home/user/scripts/reset-demo.sh >/dev/null
/home/user/scripts/open-dash.sh "$1"
sleep 4
export DISPLAY=:99; xdotool mousemove 2400 1500

#!/usr/bin/env bash
# What the checks need on a bare Ubuntu: a screen, a window manager, hands, and what her .deb asks for.
set -euo pipefail
sudo apt-get update -qq
sudo apt-get install -y -qq xvfb openbox dbus-x11 xdotool x11-utils x11-xserver-utils wmctrl imagemagick xinput xclip xdg-utils libnotify-bin python3-gi python3-gi-cairo gir1.2-atspi-2.0 gir1.2-gtk-3.0 at-spi2-core

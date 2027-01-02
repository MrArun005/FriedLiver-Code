#!/bin/sh
# Puts the Linux app-control helper into ../../bin (or the folder given as $1) under the two names the extension
# runs: friedliver-ui (the system_ui_* tools) and friedliver-screen (the whole desktop). One Python script serves
# both; it reads which one it is from its own name. And friedliver-pointer, the pointer shown where it acts. It needs X11 tools at run time (xdotool, xprop, xwininfo,
# wmctrl, ImageMagick's import, xrandr, xinput) and, to read controls, AT-SPI (python3-gi, gir1.2-atspi-2.0); for the pointer python3-gi-cairo and gir1.2-gtk-3.0.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-"$here/../../bin"}
mkdir -p "$out"
for name in friedliver-ui friedliver-screen; do
	cp "$here/friedliver-linux.py" "$out/$name"
	chmod 755 "$out/$name"
	echo "installed $out/$name"
done
cp "$here/friedliver-pointer.py" "$out/friedliver-pointer"
chmod 755 "$out/friedliver-pointer"
echo "installed $out/friedliver-pointer"

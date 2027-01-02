#!/usr/bin/env bash
# Her packages, installed as a person installs them, then used as test/live.js does: the setup and the zip on Windows, the
# .deb and the AppImage on Linux. For a CI machine: it installs on the machine it runs on.
#   scripts/install-check.sh [dist] [pictures]
set -euo pipefail
cd "$(dirname "$0")/.."
dist=${1:-dist} shots=${2:-shots}
fail() { echo "::error::$*" >&2; exit 1; }
one() {
  [ "$#" -eq 1 ] && [ -f "$1" ] || fail "expected one package, found: $*"
  realpath "$1"
}
case "$(uname -s)" in
Linux)
  deb=$(one "$dist"/*.deb)
  image=$(one "$dist"/*.AppImage)
  sudo apt-get install -y -qq "$deb"
  dpkg -s maya | grep -E '^(Status|Version)'
  entry=/usr/share/applications/maya.desktop
  grep -q '^Name=Maya$' "$entry" || fail "no entry in the menu"
  cat "$entry"
  ls /usr/share/icons/hicolor/*/apps/maya.png > /dev/null || fail "no icon in the menu"
  scripts/desktop.sh node test/live.js "$shots/deb" "$(command -v maya)"
  sudo apt-get remove -y -qq maya
  ! command -v maya > /dev/null || fail "the .deb did not uninstall"
  chmod +x "$image"
  # A CI machine has no FUSE: it unpacks itself.
  APPIMAGE_EXTRACT_AND_RUN=1 scripts/desktop.sh node test/live.js "$shots/appimage" "$image"
  ;;
*)
  FL_SETUP=$(cygpath -w "$(one "$dist"/Maya-Setup-*.exe)") FL_ZIP=$(cygpath -w "$(one "$dist"/*win.zip)") powershell.exe -NoProfile -ExecutionPolicy Bypass -Command '
    $ErrorActionPreference = "Stop"
    $s = Start-Process $env:FL_SETUP -ArgumentList "/S" -Wait -PassThru
    if ($s.ExitCode -ne 0) { throw "the setup exited $($s.ExitCode)" }
    $entry = @(Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" | Where-Object { $_.DisplayName -like "Maya*" })
    if ($entry.Count -ne 1) { throw "the setup left $($entry.Count) entries in Installed apps" }
    Write-Host "Installed: $($entry[0].DisplayName)"
    if (-not (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Maya.lnk")) { throw "no Maya in the Start menu" }
    Get-Process | Where-Object { $_.ProcessName -eq "Maya" } | Stop-Process -Force
    Expand-Archive $env:FL_ZIP "$env:TEMP\maya-zip" -Force
  ' || fail "the setup did not install"
  installed="$LOCALAPPDATA\\Programs\\maya"
  node test/live.js "$shots/setup" "$installed\\Maya.exe"
  powershell.exe -NoProfile -Command "Start-Process '$installed\\Uninstall Maya.exe' -ArgumentList '/S' -Wait; foreach (\$i in 1..30) { if (-not (Test-Path '$installed\\Maya.exe')) { exit 0 }; Start-Sleep 1 }; exit 1" || fail "it did not uninstall"
  node test/live.js "$shots/zip" "$(cygpath -w "$TEMP/maya-zip/Maya.exe")"
  ;;
esac

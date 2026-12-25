#!/usr/bin/env bash
# The Companion's packages, installed as people install them, then started: it must still be running after 20 seconds,
# from where it was installed. Windows: the Setup .exe, silently, and the unpacked zip. Linux: the .deb and the AppImage.
# Run on a CI machine after `npm run dist:win` or `dist:linux`; it installs on the machine it runs on.
#   scripts/install-check.sh [dist dir]
set -euo pipefail
dist=${1:-dist}
fail() { echo "::error::$*" >&2; exit 1; }
one() { # the one file that matches, or a failure
  local files=("$@")
  [ "${#files[@]}" -eq 1 ] && [ -f "${files[0]}" ] || fail "expected one package, found: ${files[*]}"
  printf '%s' "${files[0]}"
}

case "$(uname -s)" in
Linux)
  stays_up() { # what, command…
    local what=$1 code=0
    shift
    timeout 20 xvfb-run -a "$@" || code=$?
    [ "$code" -eq 124 ] || fail "$what ended by itself (exit $code)"
    echo "$what: installed, started, still up after 20 s"
  }
  deb=$(one "$dist"/*.deb)
  image=$(one "$dist"/*.AppImage)
  sudo apt-get update -qq
  sudo apt-get install -y -qq xvfb "$(realpath "$deb")"
  dpkg -s friedliver-companion | grep -E '^(Status|Version)'
  stays_up "the .deb" friedliver-companion
  sudo apt-get remove -y -qq friedliver-companion
  ! command -v friedliver-companion > /dev/null || fail "the .deb did not uninstall"
  # The AppImage, unpacked by itself: a CI machine has no FUSE.
  chmod +x "$image"
  stays_up "the AppImage" env APPIMAGE_EXTRACT_AND_RUN=1 "$(realpath "$image")"
  ;;
MINGW* | MSYS* | CYGWIN*)
  setup=$(one "$dist"/*Setup*.exe)
  zip=$(one "$dist"/*win.zip)
  FL_SETUP=$(cygpath -w "$(realpath "$setup")") FL_ZIP=$(cygpath -w "$(realpath "$zip")") powershell.exe -NoProfile -ExecutionPolicy Bypass -Command '
    $ErrorActionPreference = "Stop"
    function StaysUp($what, $exe) {
      if (-not (Test-Path $exe)) { throw "${what}: $exe is missing" }
      $p = Start-Process $exe -PassThru
      Start-Sleep 20
      $mine = @(Get-Process | Where-Object { $_.Path -eq $exe })
      if ($p.HasExited -or $mine.Count -eq 0) { throw "${what} ended by itself (exit $($p.ExitCode))" }
      Write-Host "${what}: installed, started, still up after 20 s ($($mine.Count) processes)"
      $mine | Stop-Process -Force
      Start-Sleep 2
    }
    # Five fresh installs: the Setup of electron-builder 25 crashed on some first installs (0xC0000005), not on all.
    $exe = Join-Path $env:LOCALAPPDATA "Programs\friedliver-companion\FriedLiver Companion.exe"
    foreach ($n in 1..5) {
      $s = Start-Process $env:FL_SETUP -ArgumentList "/S" -Wait -PassThru
      if ($s.ExitCode -ne 0) { throw "the Setup exited $($s.ExitCode) on fresh install $n" }
      if (-not (Test-Path $exe)) { throw "fresh install $n left no $exe" }
      Write-Host "fresh install ${n}: ok"
      if ($n -eq 5) { break }
      Get-Process | Where-Object { $_.Path -eq $exe } | Stop-Process -Force
      Start-Sleep 1
      Start-Process (Join-Path (Split-Path $exe) "Uninstall FriedLiver Companion.exe") -ArgumentList "/S" -Wait
      foreach ($i in 1..30) { if (-not (Test-Path $exe)) { break }; Start-Sleep 1 }
      if (Test-Path $exe) { throw "it did not uninstall" }
    }
    $keys = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*", "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*"
    $entry = @(Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like "FriedLiver Companion*" })
    if ($entry.Count -ne 1) { throw "the Setup left $($entry.Count) entries in Installed apps" }
    Write-Host "Installed: $($entry[0].DisplayName) $($entry[0].DisplayVersion)"
    Get-Process | Where-Object { $_.ProcessName -eq "FriedLiver Companion" } | Stop-Process -Force
    Start-Sleep 2
    StaysUp "the Setup" $exe
    $dir = Join-Path $env:TEMP "fl-companion-zip"
    Expand-Archive $env:FL_ZIP $dir -Force
    StaysUp "the zip" (Join-Path $dir "FriedLiver Companion.exe")
  ' || fail "the Windows package did not install and stay up"
  ;;
*) fail "no packages for $(uname -s) here (the Mac: companion-app/scripts/install-check.sh)" ;;
esac

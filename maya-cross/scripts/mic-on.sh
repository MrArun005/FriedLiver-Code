#!/usr/bin/env bash
# Only for GitHub's Windows, a machine that is thrown away: its "Let desktop apps access your microphone" comes turned off.
# This turns it on as a person does in Settings. Her app never does; it says where the switch is.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_OS:-}" = Windows ] || { echo "Only for GitHub's Windows."; exit 1; }
key='Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone'
for k in "HKLM\\$key" "HKCU\\$key" "HKCU\\$key\\NonPackaged"; do
  MSYS2_ARG_CONV_EXCL='*' reg.exe query "$k" /v Value 2> /dev/null || echo "$k: not set"
  MSYS2_ARG_CONV_EXCL='*' reg.exe add "$k" /v Value /t REG_SZ /d Allow /f > /dev/null
done

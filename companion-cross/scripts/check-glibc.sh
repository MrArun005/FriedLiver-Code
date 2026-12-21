#!/bin/bash
# The newest GLIBC symbol version each Linux program or library needs, which must be no newer than the glibc of the
# oldest Linux the Companion is built for. A whisper-cli built on ubuntu-latest (Ubuntu 26.04 from late 2026) needed
# GLIBC 2.43 and did not run on Ubuntu 24.04 (a Linux test run, 2026-12-21): voice could not hear anything there.
# The Linux jobs build on ubuntu-24.04 (glibc 2.39); this keeps a newer runner from coming back unnoticed.
#   scripts/check-glibc.sh <newest allowed, e.g. 2.39> <file>...
set -euo pipefail
max="$1"
shift
status=0
for f in "$@"; do
  test -f "$f" || { echo "::error::$f is missing"; exit 1; }
  # objdump -T lists the dynamic symbols with the version each needs ("GLIBC_2.34"); a static program needs none.
  syms="$(objdump -T "$f")" || { echo "::error::objdump could not read $f"; exit 1; }
  need="$(printf '%s\n' "$syms" | grep -oE 'GLIBC_[0-9]+(\.[0-9]+)+' | sed 's/^GLIBC_//' | sort -uV | tail -1 || true)"
  if [ -z "$need" ]; then echo "$f: needs no versioned GLIBC symbol"; continue; fi
  echo "$f: needs GLIBC $need (at most $max)"
  if [ "$(printf '%s\n%s\n' "$need" "$max" | sort -V | tail -1)" != "$max" ]; then
    echo "::error::$f needs GLIBC $need, newer than $max: it would not run on the oldest Linux this build is for"
    status=1
  fi
done
exit "$status"

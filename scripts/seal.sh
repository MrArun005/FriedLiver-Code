#!/usr/bin/env bash
# Seals the files of a folder for one person (build.yml, sealed_to): seal.sh <folder> <out>
# SEALED_TO is that person's RSA public key (PEM, base64 in one line). Out come private.tar.enc (the files and their
# SHA256SUMS.txt) and private.key.enc (its key); nothing is left in the clear but the folder itself.
set -euo pipefail
from=$1 out=$2
sums() { if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi; }
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
rm -f "$from/SHA256SUMS.txt"
(cd "$from" && sums ./*) > "$work/sums"
mv "$work/sums" "$from/SHA256SUMS.txt"
cat "$from/SHA256SUMS.txt"
printf '%s' "$SEALED_TO" | base64 --decode > "$work/to.pem"
(umask 077 && openssl rand -hex 32 > "$work/key")
# By the environment: Git Bash on Windows rewrites some paths inside arguments, "file:/tmp/…" among them.
# Without the line end, which on Windows is two characters, and one of them stayed in the password.
KEY=$(tr -d '\r\n' < "$work/key") && export KEY
tar -cf - -C "$from" . | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:KEY -out "$out/private.tar.enc"
openssl pkeyutl -encrypt -pubin -inkey "$work/to.pem" -pkeyopt rsa_padding_mode:oaep -in "$work/key" -out "$out/private.key.enc"
sums "$out"/private.*

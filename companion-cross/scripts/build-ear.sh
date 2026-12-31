#!/bin/bash
# maya-ear (Telegram's TinyASR, Apache-2.0, https://github.com/dkaraush/tinyasr) for the Companion, built from source at a
# pinned commit, with its English pack (32 MB): what hears short requests at once, and every request until whisper's model
# is here (src/ear.js). Put in vendor/ear/, which electron-builder ships as resources/ear (package.json).
set -euo pipefail
cd "$(dirname "$0")/.."
commit=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
src=vendor/tinyasr
out=vendor/ear
if [ ! -d "$src/.git" ]; then
  git init -q "$src"
  git -C "$src" remote add origin https://github.com/dkaraush/tinyasr
  # Git Bash on Windows would make /src/ a folder of its own installation.
  MSYS_NO_PATHCONV=1 git -C "$src" sparse-checkout set --no-cone /src/ /Cargo.toml /README.md /LICENSE /models/en-es-it-pt.tzf.gz /models/hi-mr-ur.tzf.gz /models/silero_vad.onnx.gz
  git -C "$src" fetch -q --depth 1 --filter=blob:none origin "$commit"
  git -C "$src" checkout -q FETCH_HEAD
fi
test "$(git -C "$src" rev-parse HEAD)" = "$commit" || { echo "::error::TinyASR is not at the pinned commit"; exit 1; }
exe=maya-ear
case "$(uname -s)" in
  # No C++ runtime of its own to find beside it.
  MINGW*|MSYS*|CYGWIN*) exe=maya-ear.exe; export RUSTFLAGS='-C target-feature=+crt-static' ;;
esac
cargo build --release --locked --manifest-path test/tinyasr/Cargo.toml --bin maya-ear
mkdir -p "$out"
cp "test/tinyasr/target/release/$exe" "$out/$exe"
gunzip -c "$src/models/en-es-it-pt.tzf.gz" > "$out/en.tzf"
gunzip -c "$src/models/silero_vad.onnx.gz" > "$out/silero_vad.onnx"
cp "$src/LICENSE" "$out/LICENSE.txt"
printf 'TinyASR (commit %s), https://github.com/dkaraush/tinyasr, Apache-2.0. Built by scripts/build-ear.sh.\n' "$commit" > "$out/SOURCE.txt"
"$out/$exe" "$out/en.tzf" "$out/silero_vad.onnx" en 2 </dev/null | grep -qx ready || { echo "::error::the built maya-ear does not run"; exit 1; }
(sha256sum "$out/$exe" 2>/dev/null || shasum -a 256 "$out/$exe") | cut -c1-64 > "$out/$exe.sha256"
echo "maya-ear built: $out/$exe ($(wc -c < "$out/$exe") bytes), its English pack $(wc -c < "$out/en.tzf") bytes"

#!/bin/bash
# whisper-cli (whisper.cpp, MIT) for the Companion, built from source at a pinned commit: CPU only, one static program
# with no other DLLs, for any x86-64 CPU with AVX2 (2013 on). Put in vendor/whisper/, which electron-builder ships as
# resources/whisper (package.json). Used by CI (companion-cross.yml, companion-release.yml, voice-bench.yml).
#   scripts/build-whisper.sh [out dir, default vendor/whisper]
set -euo pipefail
cd "$(dirname "$0")/.."
WHISPER_TAG=v1.9.6
WHISPER_COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
out="${1:-vendor/whisper}"
src="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/whisper.cpp-$WHISPER_COMMIT"
if command -v cygpath >/dev/null 2>&1; then src="$(cygpath -u "$src")"; fi
if [ ! -d "$src/.git" ]; then
  git init -q "$src"
  git -C "$src" fetch -q --depth 1 https://github.com/ggml-org/whisper.cpp "$WHISPER_COMMIT"
  git -C "$src" checkout -q FETCH_HEAD
fi
test "$(git -C "$src" rev-parse HEAD)" = "$WHISPER_COMMIT" || { echo "::error::whisper.cpp is not at the pinned commit"; exit 1; }
flags=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DWHISPER_SDL2=OFF
  -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DGGML_BACKEND_DL=OFF)
case "$(uname -m)" in
  x86_64|AMD64|amd64) flags+=(-DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON) ;;
esac
exe=whisper-cli
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) flags+=(-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded); exe=whisper-cli.exe ;;
  Darwin) flags+=(-DGGML_METAL=OFF -DGGML_BLAS=OFF) ;;
esac
cmake -S "$src" -B "$src/build" "${flags[@]}" >/dev/null
cmake --build "$src/build" --config Release --target whisper-cli -j 4 >/dev/null
bin="$(find "$src/build" -name "$exe" -type f | head -1)"
test -n "$bin" || { echo "::error::whisper-cli was not built"; exit 1; }
mkdir -p "$out"
cp "$bin" "$out/$exe"
cp "$src/LICENSE" "$out/LICENSE.txt"
printf 'whisper.cpp %s (commit %s), https://github.com/ggml-org/whisper.cpp, MIT. Built by scripts/build-whisper.sh.\n' "$WHISPER_TAG" "$WHISPER_COMMIT" > "$out/SOURCE.txt"
"$out/$exe" --help >/dev/null 2>&1 || { echo "::error::the built whisper-cli does not run"; exit 1; }
sum="$( (sha256sum "$out/$exe" 2>/dev/null || shasum -a 256 "$out/$exe") | cut -c1-64)"
# Its checksum ships beside it: the app checks the program against it before running it (whisper.js findBinary).
printf '%s\n' "$sum" > "$out/$exe.sha256"
echo "whisper-cli $WHISPER_TAG built: $out/$exe ($(wc -c < "$out/$exe") bytes, sha256 $sum)"

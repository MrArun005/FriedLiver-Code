#!/bin/bash
# The three programs Maya runs beside herself on Windows and Linux, each built from source at a pinned commit, CPU only,
# for any x86-64 CPU with AVX2 (2013 on), into vendor/, which the package ships as its resources:
#   whisper/  whisper-cli (whisper.cpp, MIT): the exact words          scripts of companion-cross
#   ear/      maya-ear (TinyASR, Apache-2.0) and its English pack: the words as they are said
#   brain/    llama-server (llama.cpp, MIT): the small local brain (src/brain.js); its model is fetched on first use
# On Windows also Microsoft's C++ runtime, which onnxruntime needs beside the program (vendor/vcrt).
#   scripts/native.sh            what is there already, with its checksum, is not built again
set -euo pipefail
cd "$(dirname "$0")/.."
here="$PWD"
companion="$here/../companion-cross"
win=
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) win=.exe ;; esac

sum() { (sha256sum "$1" 2>/dev/null || shasum -a 256 "$1") | cut -c1-64; }
have() { [ -x "vendor/$1/$2$win" ] && [ "$(sum "vendor/$1/$2$win")" = "$(cut -c1-64 "vendor/$1/$2$win.sha256" 2>/dev/null)" ]; }

have whisper whisper-cli || "$companion/scripts/build-whisper.sh" "$here/vendor/whisper"
if ! have ear maya-ear; then
  have_there="$companion/vendor/ear"
  "$companion/scripts/build-ear.sh"
  mkdir -p vendor/ear
  cp -R "$have_there/." vendor/ear/
fi

if ! have brain llama-server; then
  tag=v1.3.0
  commit=f1abd29bce8675f9c57a8d970e8a520b37f87b2a
  src="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/llama.cpp-$commit"
  if command -v cygpath >/dev/null 2>&1; then src="$(cygpath -u "$src")"; fi
  if [ ! -d "$src/.git" ]; then
    git init -q "$src"
    git -C "$src" fetch -q --depth 1 https://github.com/ggml-org/llama.cpp "$commit"
    git -C "$src" checkout -q FETCH_HEAD
  fi
  test "$(git -C "$src" rev-parse HEAD)" = "$commit" || { echo "::error::llama.cpp is not at the pinned commit"; exit 1; }
  # No browser page of its own, no TLS and no downloads: it answers this computer and asks nobody.
  flags=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DGGML_BACKEND_DL=OFF
    -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DGGML_BMI2=ON
    -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_UI=OFF -DLLAMA_USE_PREBUILT_UI=OFF)
  if [ -n "$win" ]; then flags+=(-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded); fi
  cmake -S "$src" -B "$src/build" "${flags[@]}" >/dev/null
  cmake --build "$src/build" --config Release --target llama-server -j 4 >/dev/null
  bin="$(find "$src/build" -name "llama-server$win" -type f | head -1)"
  test -n "$bin" || { echo "::error::llama-server was not built"; exit 1; }
  mkdir -p vendor/brain
  cp "$bin" "vendor/brain/llama-server$win"
  if [ -z "$win" ]; then strip "vendor/brain/llama-server"; fi
  cp "$src/LICENSE" vendor/brain/LICENSE.txt
  printf 'llama.cpp %s (commit %s), https://github.com/ggml-org/llama.cpp, MIT. Built by maya-cross/scripts/native.sh.\nIts model, fetched on first use: Qwen3 0.6B (Alibaba Cloud, Apache-2.0), four bits to a weight (Unsloth).\n' "$tag" "$commit" > vendor/brain/SOURCE.txt
  "vendor/brain/llama-server$win" --version >/dev/null 2>&1 || { echo "::error::the built llama-server does not run"; exit 1; }
  sum "vendor/brain/llama-server$win" > "vendor/brain/llama-server$win.sha256"
fi

if [ -n "$win" ] && [ ! -d vendor/vcrt ]; then
  node "$companion/scripts/copy-vc-runtime.js"
  cp -R "$companion/vendor/vcrt" vendor/vcrt
fi
for p in whisper/whisper-cli ear/maya-ear brain/llama-server; do echo "$p$win $(wc -c < "vendor/$p$win") bytes, sha256 $(cut -c1-64 "vendor/$p$win.sha256")"; done

#!/bin/bash
# The small recognizer for "stop" and "wait" on this Mac (docs/VOICE.md): sherpa-onnx's libraries for this processor, from
# npm's own package of them at one version, kept only when they match their checksum. Into companion-app/vendor/keywords.
set -euo pipefail
cd "$(dirname "$0")/.."
version=2.0.4
case "$(uname -m)" in
  arm64) arch=arm64; want=s4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q== ;;
  *) arch=x64; want=5xy7EAeHETMxumpvH9XVNCu6ObK9SuSdqgYUoU73Ov3POAh7VM0axUGjPrfenRrdfkoomcs2jaTg48NvHama1Q== ;;
esac
out=vendor/keywords
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL -o "$work/p.tgz" "https://registry.npmjs.org/sherpa-onnx-darwin-$arch/-/sherpa-onnx-darwin-$arch-$version.tgz"
got=$(openssl dgst -sha512 -binary "$work/p.tgz" | openssl base64 -A)
[ "$got" = "$want" ] || { echo "sherpa-onnx-darwin-$arch $version does not match its checksum" >&2; exit 1; }
tar xzf "$work/p.tgz" -C "$work"
rm -rf "$out"
mkdir -p "$out"
cp "$work/package/libonnxruntime.dylib" "$work/package/libsherpa-onnx-c-api.dylib" "$out/"
printf 'sherpa-onnx %s (Apache License 2.0), https://github.com/k2-fsa/sherpa-onnx, with ONNX Runtime (MIT License), from npm sherpa-onnx-darwin-%s.\n' "$version" "$arch" > "$out/LIBRARIES.txt"
ls -l "$out"

# Third-party notices

FriedLiver includes code adapted from the projects below. Each file that holds such code keeps the project's notice
in its header.

## Freefall

Used in `extensions/friedliver-agents/src/shared/readText.ts` (invisible characters, lookalike letters, NFKC folding,
ids read as words, buttons that back out of a dialog), adapted from Freefall's `src/freefall/decide/local.py`.

```
MIT License

Copyright (c) 2026 Freefall contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## misaki

Used in `companion-app/Sources/CompanionCore/MayaLexicon.swift` (the dictionary lookup, stress and stems follow
misaki's `en.py` Lexicon, as `companion-cross/src/maya-g2p.js` does) and, on the Mac, misaki's US dictionaries
`us_gold.json` and `us_silver.json`, downloaded on first use at commit fba1236595f2d2bf21d414ba6e57d25256afada3
(https://github.com/hexgrad/misaki). Apache License 2.0; the full text is in
`companion-cross/src/maya/LICENSE-misaki.txt`. Kokoro-82M's weights (hexgrad), downloaded the same way, are under the
same licence.

## ONNX Runtime

Used on the Mac to run Maya's model (`companion-app/Sources/Companion/OnnxMaya.swift` calls its C API): Microsoft's
release archive `onnxruntime-osx-arm64-1.32.0.tgz` (https://github.com/microsoft/onnxruntime/releases/tag/v1.32.0),
downloaded on first use and checked by SHA-256; its `libonnxruntime.1.32.0.dylib` and `LICENSE` are kept in the
Companion's Application Support folder. The function places in `MayaRuntime.swift` were counted in that release's
`include/onnxruntime_c_api.h`. MIT License:

```
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

#!/usr/bin/env bash
# Download the prebuilt in-browser compiler binaries (~95 MB, not stored in git)
# from cppstudio-io/wasm-clang-runtime (Apache 2.0) into this folder.
# Run once before serving the site:  ./fetch-compiler.sh && python3 -m http.server 8000
set -euo pipefail
cd "$(dirname "$0")"
TAG="${TAG:-v0.1.0}"
for f in clang22 lld22 sysroot22.tar; do
  [ -s "$f" ] && { echo "have $f"; continue; }
  curl -fL --retry 3 -o "$f" \
    "https://github.com/cppstudio-io/wasm-clang-runtime/releases/download/$TAG/$f"
done
python3 patch-sysroot.py sysroot22.tar
ls -lh clang22 lld22 sysroot22.tar memfs

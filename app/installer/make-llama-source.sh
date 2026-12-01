#!/usr/bin/env bash
# Nov 26: the source of the engine in this Bob, shipped with each Bob release, so one release is enough to read or
# rebuild it. Dec 1 2026: the engine is Lamplight, in its own repo (MouseWurX/Lamplight: llama.cpp with each patch
# as its own commit), so everything comes from Lamplight at the release this Bob pins (bob.brainEngine.tag).
# Usage: bash installer/make-llama-source.sh [OUT_DIR]   (run in app/; default OUT_DIR: dist)
# Makes OUT_DIR/Bob-<version>-llama.cpp-<tag>-source.tar.gz and its .sha256:
#   llama.cpp-<tag>/                 llama.cpp at bob.bundledLlamaTag (commit bob.bundledLlamaSha), unchanged, MIT
#   llama.cpp-<tag>/BOB-CODE-MAP.md  Lamplight's lamplight/llama-cpp-map.md: what's where in llama.cpp
#   lamplight/ENGINE-MAP.md          each patch, its hooks, the rebase checklist
#   lamplight/PATCHES.md             each patch in a few lines, with its switch
#   lamplight/patches/               the patches themselves (git apply them in order), from export-patches.sh
#   lamplight/source/                Lamplight at the pinned release: llama.cpp-<tag> with every patch applied
# LAMPLIGHT_URL (a clone URL or a local Lamplight checkout) changes where it is fetched from, for tests.
set -euo pipefail
app=$(cd "$(dirname "$0")/.." && pwd)
cd "$app"
out=${1:-dist}
tag=$(node -p "require('./package.json').bob.bundledLlamaTag")
sha=$(node -p "require('./package.json').bob.bundledLlamaSha")
ver=$(node -p "require('./package.json').version")
ref=$(node -p "require('./package.json').bob.brainEngine.tag")
repo=$(node -p "require('./package.json').bob.brainEngine.repo || ''")
[ "$repo" = "MouseWurX/Lamplight" ] || { echo "this Bob doesn't pin a Lamplight release (bob.brainEngine.repo is '$repo')"; exit 1; }
url=${LAMPLIGHT_URL:-https://github.com/MouseWurX/Lamplight.git}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/stage/lamplight" "$out"
# the history from llama.cpp's commit to the release, without every old file's contents (blobless)
git -c advice.detachedHead=false clone -q --filter=blob:none --branch "$ref" "$url" "$work/ll"
base=$(cut -d' ' -f2 "$work/ll/lamplight/BASE")
[ "$base" = "$sha" ] || { echo "Lamplight $ref is built on llama.cpp $base, but this Bob pins $sha. Stopped."; exit 1; }
git -C "$work/ll" archive --format=tar --prefix="llama.cpp-$tag/" "$sha" | tar x -C "$work/stage"
src="$work/stage/llama.cpp-$tag"
[ -f "$src/CMakeLists.txt" ] && [ -f "$src/LICENSE" ] || { echo "the llama.cpp source is incomplete"; exit 1; }
cp "$work/ll/lamplight/llama-cpp-map.md" "$src/BOB-CODE-MAP.md"
cp "$work/ll/lamplight/ENGINE-MAP.md" "$work/ll/lamplight/PATCHES.md" "$work/stage/lamplight/"
( cd "$work/ll" && bash lamplight/export-patches.sh "$work/stage/lamplight/patches" >/dev/null )
git -C "$work/ll" archive --format=tar --prefix=source/ HEAD | tar x -C "$work/stage/lamplight"
# the patches go on the untouched source and give the same tree as the release (outside Lamplight's own folders)
cp -r "$src" "$work/check" && rm -f "$work/check/BOB-CODE-MAP.md"
( cd "$work/check" && git init -q && for p in "$work/stage/lamplight/patches"/*.patch; do git apply "$p" || { echo "$(basename "$p") doesn't apply"; exit 1; }; done && rm -rf .git )
diff -rq -x lamplight -x .github -x README.md -x README-llama.cpp.md "$work/check" "$work/stage/lamplight/source" >/dev/null \
  || { echo "the exported patches don't give Lamplight $ref's source"; exit 1; }
cat > "$work/stage/README.txt" <<EOF
The source of the engine in Bob $ver: Lamplight $ref (https://github.com/MouseWurX/Lamplight).

llama.cpp-$tag/   llama.cpp $tag (commit $sha) by the ggml authors, unchanged. MIT licence: llama.cpp-$tag/LICENSE.
                  https://github.com/ggml-org/llama.cpp
                  BOB-CODE-MAP.md inside it is our map of where things are in llama.cpp.
lamplight/        Lamplight, Bob's engine:
  patches/        the patches we put on llama.cpp, in order
  PATCHES.md      each patch in a few lines, with the switch that turns it on
  ENGINE-MAP.md   what each patch changes, where it hooks in, and why
  source/         Lamplight $ref: llama.cpp-$tag with every patch already applied, as we build it.
                  Compare it with llama.cpp-$tag/ (diff -ru llama.cpp-$tag lamplight/source) to see every change.

To build Lamplight: build lamplight/source/ like llama.cpp (cmake -B build && cmake --build build --config Release).
Bob itself is at https://github.com/MouseWurX/Bob (GPL-3.0-or-later).
EOF
name="Bob-$ver-llama.cpp-$tag-source.tar.gz"
tar czf "$out/$name" -C "$work/stage" .
(cd "$out" && sha256sum "$name" > "$name.sha256")
echo "made $out/$name ($(du -h "$out/$name" | cut -f1))"

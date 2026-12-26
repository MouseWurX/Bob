#!/usr/bin/env sh
# Gets the phone brain's engine: Lamplight (Bob's own build of llama.cpp, github.com/MouseWurX/Lamplight) at the exact
# commit in lamplight.pin, into android/third_party/lamplight. Its llama.cpp/ folder is what the app builds.
# The pin is the commit Lamplight checked on arm64 with the real Dory 2.0 file (Dec 26), so the phone runs what the
# computers run, Dory 2.0 included. Bob for iPhone builds the same one (ios/tools/build-engine.sh).
# Run once before opening android/ in Android Studio. GitHub's Android and iPhone builds run it too.
set -eu
cd "$(dirname "$0")/.."
PIN=$(tr -d ' \r\n' < lamplight.pin)
DIR=third_party/lamplight
mkdir -p "$DIR"
cd "$DIR"
[ -d .git ] || git init -q
git remote remove origin 2>/dev/null || true
git remote add origin https://github.com/MouseWurX/Lamplight
# Only the one commit (the whole history is llama.cpp's, over a gigabyte). Three tries, a little apart.
for try in 1 2 3; do
  git fetch -q --depth 1 origin "$PIN" && break
  [ "$try" = 3 ] && { echo "Couldn't get Lamplight $PIN from GitHub"; exit 1; }
  echo "Lamplight didn't come down; trying again in $((try * 20)) seconds"; sleep $((try * 20))
done
git checkout -q --force "$PIN"
echo "Lamplight at $(git rev-parse HEAD) (version $(tr -d ' \r\n' < lamplight/VERSION))"
[ "$(git rev-parse HEAD)" = "$PIN" ] || { echo "Got the wrong commit"; exit 1; }
[ -f llama.cpp/CMakeLists.txt ] || { echo "No llama.cpp folder in Lamplight $PIN"; exit 1; }

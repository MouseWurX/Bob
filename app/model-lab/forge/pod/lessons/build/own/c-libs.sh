#!/bin/bash
# the test libraries C and C++ projects fetch while they build, from their own repositories, for data/own/c/files/own/src
cd OWN/c; mkdir -p libs; while read n r t; do [ -d libs/$n ] && continue; git clone -q --depth 1 --branch $t https://github.com/$r libs/$n 2>/dev/null || echo "NO $n $t"; done <<'L'
googletest google/googletest v1.15.2
catch2 catchorg/Catch2 v3.7.1
catch2v2 catchorg/Catch2 v2.13.10
doctest doctest/doctest v2.4.11
fmt fmtlib/fmt 11.0.2
json nlohmann/json v3.11.3
benchmark google/benchmark v1.9.1
spdlog gabime/spdlog v1.14.1
cxxopts jarro2783/cxxopts v3.2.0
unity ThrowTheSwitch/Unity v2.6.0
cmocka clibs/cmocka cmocka-1.1.5
ut boost-ext/ut v2.1.0
L
rm -rf OWN/c/libs/*/.git; du -sm libs/*

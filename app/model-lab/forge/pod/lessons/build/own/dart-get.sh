#!/bin/bash
# get.sh REPO DIR: fill the shared package folder with what this project asks for
r=$1; p=$2; n=${r/\//__}; cd OWN/dart; [ -f get/$n.rc ] && exit
[ -d src/$n ] || GIT_TERMINAL_PROMPT=0 timeout 100 git clone -q https://github.com/$r src/$n 2>/dev/null || { echo clone > get/$n.rc; exit; }
[ $(du -sk src/$n/.git | cut -f1) -gt 6000 ] && { rm -rf "OWN/dart/src/${n:?}"; echo big > get/$n.rc; exit; }
timeout -k 5 200 docker run --rm --network host --name dg_$n -e PUB_CACHE=/cache -v $PWD/src/$n:/src:ro -v $PWD/cache:/cache $(cat image.txt) bash -c "cp -a /src /w && cd /w/$p && git config --global --add safe.directory '*' && dart pub get" > get/$n.log 2>&1; echo $? > get/$n.rc

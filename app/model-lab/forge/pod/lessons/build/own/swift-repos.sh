#!/bin/bash
# repos.sh: whole copies of the packages Swift projects ask for, one a line in want.txt (swift-packages.txt here) (first name = folder, others = links to it), so any version a project wants can be checked out with no network
cd OWN/swift/files/own/swift/repos
g(){ set -- $1; d=$1.git; [ -d $d ] || { mkdir -p $(dirname $d); GIT_TERMINAL_PROMPT=0 timeout 300 git clone -q --bare --single-branch https://github.com/$1 $d.tmp 2>/dev/null && git -C $d.tmp fetch -q --tags origin 2>/dev/null; [ -d $d.tmp ] || { echo NO $1; return; }; rm -rf $d.tmp/hooks; mv $d.tmp $d; }; m=$1; shift; for x in "$@"; do mkdir -p $(dirname $x); [ -e $x.git ] || ln -s ../$m.git $x.git; done; }
export -f g; xargs -P3 -d '\n' -n1 bash -c 'g "$0"' < OWN/swift/want.txt

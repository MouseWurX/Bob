#!/bin/bash
# mkkit.sh NAME PARTS...: a proving kit; each PART is LANG:JOBS.jsonl:TASKSDIR:BASEJSON:FILESDIR ; one SHARD each
set -e; cd WORK; K=/tmp/mk/$1/proofs-kit; rm -rf "/tmp/mk/${1:?}"; mkdir -p $K/data/tasks $K/data/own; for f in proofkit/*.py proofkit/*.sh proofkit/*.c proofkit/*.txt; do b=$(basename $f); cp $([ -f kitnext/$b ] && echo kitnext/$b || echo $f) $K/; done; cp proofkit/data/used.txt $K/data/; n=1; N=$1; shift
for p in "$@"; do IFS=: read l j t b f <<< "$p"; cp $j $K/data/prove-$n.jsonl; for k in $(python3 -c "import json,sys; [print(json.loads(x)['key']) for x in open('$j')]"); do cp -al $t/$k $K/data/tasks/; done; [ -d $K/data/own/$l ] || { mkdir -p $K/data/own/$l; cp -al $f $K/data/own/$l/files; cp $b $K/data/own/$l/base.json; }; n=$((n+1)); done
bash kitnext/kit-common/make-kit-zip.sh $K WORK/$N.zip; ls -la WORK/$N.zip; du -sh $K

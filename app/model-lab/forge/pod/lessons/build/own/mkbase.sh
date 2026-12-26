#!/bin/bash
# mkbase.sh LANG IMAGE JSONEXTRA: base folder for the prover here, and data/own/LANG for the kit, from own/LANG/files/own
set -e; cd WORK; l=$1; I=$2; F=own/$l/files; H=$( (echo $I; cd $F && find . -type f ! -path '*/compiled/*' ! -path '*/build/*' | LC_ALL=C sort | xargs -d '\n' sha256sum) | sha256sum | cut -d' ' -f1); d=prove/bases/${H:0:16}
python3 - "$l" "$I" "$H" "$3" <<'P'
import json,sys
l,i,h,x=sys.argv[1:]; json.dump({'language':l,'image':f'own/{l}@sha256:{h}',**json.loads(x),'from':'docker.io/'+i},open(f'OWN/{l}/base.json','w'))
P
mkdir -p $d; docker run --rm --network none --user 0 --entrypoint /bin/sh -v $PWD/$d:/zz_out ${TRIM:+--tmpfs $TRIM} $I -c 'for x in /* /.[!.]*; do case $x in /proc|/sys|/dev|/zz_out|"/.[!.]*") ;; *) cp -a $x /zz_out/;; esac; done; true'
cp -a $F/. $d/; mkdir -p $d/{dev/shm,proc,tmp,root,run}; chmod 1777 $d/tmp; touch $d/dev/{null,zero,random,urandom,full}; chmod -R a+rX $d 2>/dev/null || true; docker image inspect $I --format '{{json .Config}}' > $d.json; touch $d.ok; echo $d; du -sh $d; cat own/$l/base.json

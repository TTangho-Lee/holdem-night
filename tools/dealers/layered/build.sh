#!/bin/bash
# 딜러 하나 처음부터: build.sh <n> [단계부터]
set -e
n=$1; from=${2:-views}
cd /home/user/ly
steps="views face head neck body eyes cover skin hair acc cloth pack"
go=0
for s in $steps; do
  [ $s = $from ] && go=1
  [ $go = 1 ] || continue
  case $s in
    views) python3 views.py $n | tail -1;;
    face) bash face_geo.sh $n > /dev/null 2>&1;;
    head) python3 facefit.py $n | tail -1;;
    neck) [ -f d$n/neck.json ] || python3 neckmeas.py $n | tail -1;;
    body) python3 bodyfit.py $n | tail -1;;
    eyes) python3 eyefit.py $n | tail -1;;
    cover) grep -q white_trim d$n/cloth.json 2>/dev/null && python3 whitetrim.py $n | tail -1
           python3 coverage.py $n | tail -1;;
    skin) python3 skintex.py $n | grep -v 텍셀 | tail -1;;
    hair) python3 hairguide.py $n | tail -1;;
    acc) rm -f d$n/acc_*.npz
         t=$(python3 -c "import json;print(json.load(open('d$n/acc.json')).get('type','hull'))" 2>/dev/null || echo none)
         case $t in santa) python3 santa.py $n | tail -1;; bunny) python3 bunny.py $n | tail -1;; hull) python3 accessory.py $n | grep -v 텍셀 | tail -1;; esac
         [ -f d$n/acc_bun.npz ] && python3 pin.py $n | tail -1 || true;;
    cloth) python3 cloth.py $n | grep -v 텍셀 | tail -2
           grep -q straps d$n/cloth.json 2>/dev/null && python3 straps.py $n | tail -1 || true;;
    pack) python3 pack.py $n ${PACK:-/home/user/pack} | tail -1;;
  esac
done

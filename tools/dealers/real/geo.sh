#!/bin/bash
# 텍스처는 그대로 두고 모양 단계(dress → lid → body.bin)만 다시: bash geo.sh <n> <PACK>  (photo.sh 가 남긴 keep/d<n>/ 사용)
set -eo pipefail   # 중간 단계가 죽으면(메모리 등) 멈춤
n=$1; PACK=${2:-/home/user/facepack}; D=d$n; cd /home/user/rt
cp keep/$D/fit1w_ph.npz fit1w_ph.npz; cp keep/$D/clothv.npy clothv.npy; cp keep/$D/f08_hairtris2.npy f08_hairtris2.npy; cp fit2_f08.npz fit2.npz
python3 dress.py keep/$D/fit2_ph.npz fit2_phd.npz | tail -1
python3 lid.py fit2_phd.npz fit2_phd.npz ${LID:-0.25} | tail -1
GEO=/home/user/rt/fit2_phd.npz python3 build_real.py $PACK/$D/real | tail -1
[ "$ACC" = bunny ] && python3 acc_bunny.py $PACK/$D/real
echo "geo done: $PACK/$D"

#!/bin/bash
# build2.sh <skin.jpg> <lb.npz> <out pack> : 공개용 1번 딜러 (사진에서 온 텍스처 안 씀) — 대칭 머리, 새 옷 칸으로 겹친 옷·재질·높이 지도 다시
set -e; SK=$1; LB=$2; O=$3; T=/home/claude/holdem-night/tools/dealers/real; X=/home/claude/work/tx; H=/home/claude/work/uvredraw
rm -rf $O; mkdir -p $O; cp -r /tmp/c4/real $O/real; rm -f $O/real/skin_orig.jpg; cp $SK $O/real/skin.jpg; cp $LB $O/real/clothlb.npz
python3 $H/sym.py $O/real >/dev/null
python3 /home/claude/work/hair/dropacc.py $O/real >/dev/null
(cd $T && BAND_GAP=0.75 BAND_SMOOTH=8 BAND_END=78 HAIRPTS=/tmp/h2/_hairpos.npy python3 acc_bunny.py $O/real | tail -1)
python3 -c "import json;f='$O/real/body.json';j=json.load(open(f));j.pop('mat',None);json.dump(j,open(f,'w'))"
(cd $T && LBMH=$O/real/clothlb.npz python3 mat.py 1 $O/real/skin.jpg $O/real/mat.png $O/real/body.json | tail -1)
W=/tmp/mkdet_w2; rm -rf $W; mkdir -p $W; cp $X/uv.npz $X/mkdet.py $W/; cp $LB $W/clothlb_new.npz
python3 -c "import numpy as np,cv2; cv2.imwrite('$W/flat.png',np.full((2048,2048),128,np.uint8))"
(cd $W && python3 mkdet.py $O/real/det.png flat.png | tail -1)
python3 $X/mattweak.py $O/real 0.75 | tail -1
(cd $X && python3 layer.py $O/real 2>/dev/null | tail -1)
cp /tmp/h2/hair.* /tmp/h2/hair_s.png $O/real/
cp /tmp/g1/dealer.json $O/; cp /home/user/fix/pkpb20/opacity.webp /home/user/fix/pkpb20/opacity_s.webp $O/
python3 $H/maps.py $O/real /tmp/uvb/h.npz
python3 -c "
import cv2; s=cv2.imread('$O/real/skin.jpg'); cv2.imwrite('$O/real/skin_s.jpg',cv2.resize(s,(1024,1024),interpolation=cv2.INTER_AREA),[cv2.IMWRITE_JPEG_QUALITY,90])"
echo built $O

#!/bin/bash
# 딜러 얼굴 모양: 사진 얼굴 점(face.png) → F08 좌표 목표 → MH 얼굴 휨. 결과 /home/user/ly/d<n>/fit1w.npz
# AZ: 깊이 비율, OVALA: 얼굴 둘레 위쪽 옮김 비율 (머리카락을 따로 얹으므로 1 = 사진 그대로)
set -e
n=$1; O=/home/user/ly/d$n; mkdir -p $O
cd /home/user/rt
OVALA=${OVALA:-0.9} python3.11 phtarget.py /home/user/dz/in/$n/${FACE:-face}.png $O/ph.npy ${AZ:-0.85} 2>&1 | grep -E "ref err|cheek|jaw |face_h"
TARGET=$O/ph.npy python3 lmwarp.py | tail -1
cp fit1w.npz $O/fit1w.npz; cp fit1w_f08.npz fit1w.npz
python3.11 /home/user/ly/facelm.py /home/user/dz/in/$n/${FACE:-face}.png $O/face_lm.npy 2>/dev/null

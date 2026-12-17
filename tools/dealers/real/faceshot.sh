#!/bin/bash
# 얼굴 가까이 4방향: faceshot.sh <out dir>  (FACES= 얼굴 폴더)
OUT=$1; mkdir -p $OUT  # DID=<딜러 번호> (기본 8)
cd /home/user/rt && ADJ="W.dealer.leanGain=0; const D=W.dealer, f=D.idlePose.bind(D); D.idlePose=t=>{const P=f(t); P.headYaw=D.baseYaw||0; P.headPitch=0.04; P.headRoll=0; P.eyeYaw=0; P.eyePitch=0; return P;}; D.sac=null; D.attendW=0; D.dBlink=1e9;" OFFS="${OFFS:-[[0,1.3,0.75],[0.53,1.3,0.55],[0.75,1.3,0.08],[0,1.2,1.6]]}" AT="${AT:-[0,1.29,0.08]}" \
  timeout 500 node realshot.cjs /home/claude/holdem-night $OUT mid ${DID:-8} 2>&1 | grep -E "shot|pageerror|Error" | head

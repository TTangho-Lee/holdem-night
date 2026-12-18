#!/bin/bash
# build.sh <n...> : /home/user/fix/pk 에 얼굴 묶음 다시 만들기 (facepack4 → [1번 귀] → 몸통 → 옷 칸 → 두피 머리색 → 옷감 지도 → [9번 모자])
set -eo pipefail
T=/home/claude/holdem-night/tools/dealers/real; PK=${PK:-/home/user/fix/pk}; REPO=/home/claude/holdem-night/client/avatars/dealers
for n in "$@"; do
  D=$PK/d$n; rm -rf $D; mkdir -p $D; cp -r /home/user/facepack4/d$n/* $D/
  cp /home/user/facepack3/d$n/real/body.bin /home/user/facepack3/d$n/real/body.json /home/user/facepack3/d$n/real/skin.jpg $D/real/
  if [ $n = 1 ]; then  # 예전 귀를 떼고 새로 붙임
    python3 - $D/real <<'PY'
import sys, json, numpy as np
rd = sys.argv[1]; j = json.load(open(rd + '/body.json')); buf = open(rd + '/body.bin', 'rb').read(); N0, T0 = 14517, 26756
parts = []
for k, dt, w in (('pos', np.float32, 3), ('nrm', np.float32, 3), ('uv', np.float32, 2), ('sw', np.float32, 4), ('si', np.uint16, 4), ('ind', np.uint32, 3)):
    o, nb = j['layout'][k]; a = np.frombuffer(buf[o:o + nb], dt).reshape(-1, w); parts.append((k, a[:T0] if k == 'ind' else a[:N0]))
assert parts[-1][1].max() < N0
out = b''; lay = {}
for k, a in parts:
    bb = np.ascontiguousarray(a).tobytes(); lay[k] = [len(out), len(bb)]; out += bb; out += b'\0' * ((-len(out)) % 4)
j['layout'] = lay; j['count'] = N0; j['tris'] = T0; j.pop('acc', None); j.pop('mat', None)
open(rd + '/body.bin', 'wb').write(out); json.dump(j, open(rd + '/body.json', 'w')); print('귀 뗌')
PY
    python3 $T/acc_bunny.py $D/real | tail -1
  fi
  B="LOBE=3.2 LOBESX=5.3 LOBESY=5.0 LOBEX=9.0 UPPER=1.3"  # 가슴 크게: 앞 3.2cm(겉옷·티 2.7), 옆으로 넓게, 윗가슴 완만하게
  TE="$B"; case $n in 4|10) TE="$B UNDER=0 CLEAV=0.2 LOBE=2.7";; 5|6|9) TE="$B UNDER=0 CLEAV=0.2 LOBE=2.7 SHOULDER=1.0 NARROW=0";; esac
  env $TE python3 $T/torso.py $D/real $D/real $D/dealer.json | tail -1
  python3 $T/cloth.py $n $D/real | tail -1
  OP=$D/opacity.webp; [ -f $OP ] || OP=$REPO/d$n/opacity.webp
  mkdir -p /tmp/hop$n && cp $OP /tmp/hop$n/opacity.webp && { [ -f ${OP%.webp}_s.webp ] && cp ${OP%.webp}_s.webp /tmp/hop$n/opacity_s.webp || true; }
  python3 $T/hairtone.py $n /tmp/hop$n/opacity.webp $D; OP=$D/opacity.webp
  python3 $T/scalp.py $n $D/real $OP
  LBMH=$D/real/clothlb.npz python3 $T/mat.py $n $D/real/skin.jpg $D/real/mat.png $D/real/body.json $D/dealer.json | tail -1
  python3 $T/polish.py $n $D/real $D/dealer.json $REPO/d$n | grep -v '^$'
  [ $n = 9 ] && python3 $T/hatfit.py $D/real $D/dealer.json
  echo "built d$n"
done

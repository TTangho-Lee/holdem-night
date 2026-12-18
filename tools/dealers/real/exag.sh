#!/bin/bash
# 얼굴 차이 키우기 (photo.sh 뒤에): 10명 평균 얼굴에서 각자 다른 만큼을 EXAG 배로, 사진 구조 명암(SHADE)·잔결 대비(CONTR)
# 사용: bash exag.sh <PACK> <딜러 번호들...>   (keep/d<n>/ 와 ph<n>_cam.npz, dz/real/d<n>_clean.png 필요)
set -eo pipefail
PACK=$1; shift; cd /home/user/rt
export EXAG=${EXAG:-1.8} OVALA=${OVALA:-0.45}
if [ ! -f mean_face.npy ] || [ -n "$FRESHMEAN" ]; then
  for n in 1 2 3 4 5 6 7 8 9 10; do RAWOUT=keep/d$n/raw.npy python3 phtarget.py /home/user/dz/in/$n/face.png /tmp/_t.npy 2>/dev/null | grep -q "ref err"; done
  python3 -c "import numpy as np; np.save('mean_face.npy', np.nanmean([np.load(f'keep/d{n}/raw.npy') for n in range(1, 11)], 0)); print('mean face ok')"
fi
for n in "$@"; do
  D=d$n
  MEAN=mean_face.npy python3 phtarget.py /home/user/dz/in/$n/face.png keep/$D/phx.npy 2>/dev/null | grep "ref err"
  cp fit1w_f08.npz fit1w.npz; cp fit2_f08.npz fit2.npz
  TARGET=keep/$D/phx.npy python3 lmwarp.py | tail -1; python3 shrink.py | tail -1
  cp fit1w.npz keep/$D/fit1w_phx.npz; cp fit2.npz keep/$D/fit2_phx.npz; cp fit1w_f08.npz fit1w.npz; cp fit2_f08.npz fit2.npz
  # 텍스처 자리는 과장 전 모양(fit2_ph)으로 사진에서 찾음 → 과장된 모양에 그대로 입힘 (점 번호가 같아서 이목구비 자리가 맞음)
  CONTR=${CONTR:-1.2} SHADE=${SHADE:-0.6} python3 phproj.py /home/user/dz/in/$n/face.png ph${n}_cam.npz keep/$D/fit2_ph.npz /home/user/dz/real/${D}_clean.png /home/user/dz/real/${D}_photo2.png 2>/dev/null | grep -E "tint"
  cp keep/$D/clothv.npy clothv.npy; cp keep/$D/f08_hairtris2.npy f08_hairtris2.npy; cp keep/$D/fit1w_phx.npz fit1w_ph.npz
  python3 dress.py keep/$D/fit2_phx.npz fit2_phd.npz | tail -1
  python3 lid.py fit2_phd.npz fit2_phd.npz ${LID:-0.25} | tail -1
  mkdir -p $PACK/$D/real
  GEO=/home/user/rt/fit2_phd.npz python3 build_real.py $PACK/$D/real | tail -1
  python3 -c "from PIL import Image; Image.open('/home/user/dz/real/${D}_photo2.png').convert('RGB').save('$PACK/$D/real/skin.jpg', quality=90)"
  cp /home/user/facepack/$D/dealer.json $PACK/$D/dealer.json
  [ $n = 1 ] && python3 acc_bunny.py $PACK/$D/real
  echo "exag done: $D"
done

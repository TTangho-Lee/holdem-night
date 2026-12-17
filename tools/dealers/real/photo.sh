#!/bin/bash
# 실사풍 몸을 원본 사진 얼굴로 (공개 저장소에 넣지 않는 얼굴 묶음 전용). 결과: <PACK>/d<n>/real/{body.bin,body.json,skin.jpg}
# 사용: bash photo.sh <n> <PACK 폴더>   (setup-workspace.sh 뒤, in/<n>/ 에 front/side/back/face.png)
# 순서:
#  1) full.sh 앞부분: F08 얼굴 점 기준 맞춤(fit2_f08, 딜러 공통이라 한 번만. 다시: FRESH=1). 텍스처 자리·얼굴 뼈 가중치는 이 모양 기준
#  2) 사진 얼굴 텍스처(F08 UV): dealer.sh 의 얼굴 부분 (face.py → head.py → delight → seam)
#  3) 굽기·머리카락 구분(F08 머리카락 칸)·정리(그림체 몸 텍스처의 피부가 아닌 곳 = 옷: 그림체 색 + 사진 잔결. 8번은 CLOTH=red 로 사진 새틴 그대로)
#  4) 사진 얼굴 점 목표(phtarget.py)로 얼굴을 휨 → fit2_ph (모양만 바꿈)
#  5) 사진을 새 얼굴에 정면 투영해 눈썹·눈매·입술을 또렷하게 (phproj.py), 피부색 비율을 사진에 맞춤
#  6) 옷 덮인 곳은 F08(옷 입은 몸) 표면 쪽으로 당기고 평활(dress.py): 옷을 몸에 그린 것처럼 보이지 않게
#  7) 윗눈꺼풀을 아랫눈꺼풀 쪽으로 0.25 만큼 내림(lid.py, LID=)
#  8) body.bin: 모양은 fit2_ph, 뼈 가중치는 fit2_f08. 얼굴 묶음 dealer.json 에 "real" 을 더함(저장소 dealer.json + real)
set -eo pipefail   # 중간 단계가 죽으면(메모리 등) 멈춤
n=${1:-8}; PACK=${2:-/home/user/facepack}; D=d$n
export PYTHONUNBUFFERED=1
cd /home/user/rt
if [ -n "$FRESH" ] || [ ! -f fit2_f08.npz ]; then
  [ -f /home/user/dz/f08.json ] || node rx.cjs
  python3 fit.py | tail -1
  python3 mhshot.py fit1.npz /tmp/mhface_%d.png
  python3.11 detect.py /tmp/mhface_0.png /tmp/mhlm.json 2>/dev/null | tail -1
  python3 lmwarp.py | tail -1; python3 shrink.py | tail -1
  cp fit1w.npz fit1w_f08.npz; cp fit2.npz fit2_f08.npz
fi
cp fit1w_f08.npz fit1w.npz; cp fit2_f08.npz fit2.npz
KEEP=mask python3 keepfilt.py | tail -1
cd /home/user/dz
[ -f in/$n/front_cls.png ] || python3 tools/haircls.py in/$n   # segm.py 대신 (selfie_multiclass 모델이 없을 때)
[ -f bk/b08/uv_head_pos.f32 ] || node tools/bake1.cjs pos /dz/src/Female_Adult_08/ bk/b08/uv_head head > /dev/null 2>&1
mkdir -p out/$n; [ -f out/$n/body_color.jpg ] || cp old/${D}_body.jpg out/$n/body_color.jpg
python3 -I tools/face.py in/$n/face.png bk/f08_head src/Female_Adult_08/head_color.png bk/${D}_face.png 2>&1 | grep -E "skin shift|no face" || true
cp in/$n/face.png /tmp/face_for_iris.png
python3 -I tools/head.py bk/${D}_face.png in/$n out/$n/head_photo.jpg 1024 face 2>&1 | grep -E "^iris|^hair" || true
python3 -I tools/delight.py head out/$n/head_photo.jpg out/$n/head_photo.jpg > /dev/null
python3 -I tools/seam.py head out/$n/head_photo.jpg out/$n/body_color.jpg out/$n/head_photo.jpg | tail -1
cd /home/user/rt
HEAD=/home/user/dz/out/$n/head_photo.jpg python3 bake.py $D | tail -1
HAIRUV=1 python3 cls.py | tail -1
CLOTH=${CLOTH:-sty} FEATR_brow=0.9 FEATR_eye=0.55 python3 clean.py $D | tail -2
python3 phtarget.py /home/user/dz/in/$n/face.png /home/user/rt/ph$n.npy 2>&1 | grep "ref err"
TARGET=/home/user/rt/ph$n.npy python3 lmwarp.py | tail -1; python3 shrink.py | tail -1
cp fit1w.npz fit1w_ph.npz; cp fit2.npz fit2_ph.npz; cp fit1w_f08.npz fit1w.npz; cp fit2_f08.npz fit2.npz
mkdir -p keep/$D; cp fit1w_ph.npz fit2_ph.npz clothv.npy f08_hairtris2.npy keep/$D/   # 딜러별 중간 결과 (모양만 다시 만들 때: geo.sh)
python3 phproj.py /home/user/dz/in/$n/face.png ph${n}_cam.npz fit2_ph.npz /home/user/dz/real/${D}_clean.png /home/user/dz/real/${D}_photo.png 2>&1 | grep -E "projected|tint"
python3 dress.py fit2_ph.npz fit2_phd.npz | tail -1   # 옷 밑 맨몸 굴곡 펴기
python3 lid.py fit2_phd.npz fit2_phd.npz ${LID:-0.25} | tail -1   # 윗눈꺼풀 조금 내리기 (사진 그대로면 눈을 크게 뜬 것처럼 보임)
mkdir -p $PACK/$D/real
GEO=/home/user/rt/fit2_phd.npz python3 build_real.py $PACK/$D/real | tail -1
python3 -c "from PIL import Image; Image.open('/home/user/dz/real/${D}_photo.png').convert('RGB').save('$PACK/$D/real/skin.jpg', quality=90)"
[ "$ACC" = bunny ] && python3 acc_bunny.py $PACK/$D/real   # 1번: 산타 모자 대신 빨간 토끼귀 머리띠
python3 -c "
import json; d = json.load(open('/home/claude/holdem-night/client/avatars/dealers/$D/dealer.json')); d['real'] = 'real/'
if '$ACC' == 'bunny': d['hat'] = None  # 토끼귀를 쓰므로 산타 모자 껍데기는 뺌
json.dump(d, open('$PACK/$D/dealer.json', 'w'), ensure_ascii=False)"
echo "done: $PACK/$D"

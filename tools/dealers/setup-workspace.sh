#!/bin/bash
# 딜러 도구 작업 폴더 다시 만들기 (리눅스 또는 WSL, 우분투 기준)
# 도구들이 아래 고정 경로를 쓰므로 그대로 만듭니다. 경로를 바꾸려면 스크립트 안 경로 상수를 같이 바꾸세요.
#   /home/claude/holdem-night   이 저장소 (다른 곳에 받았으면 링크를 겁니다)
#   /home/user/dz               딜러 도구 작업 폴더 (tools, src, in, out, bk, models, old)
#   /home/user/rt               실사풍 8번 작업 폴더
#   /home/user/br               puppeteer-core + Chrome for Testing headless shell
#   /home/user/ext/3ddfa        3DDFA_V2 (얼굴 모양, 저장소에 넣지 않음)
#   /home/claude/ext/mh         MakeHuman 1.1 데이터 (CC0)
#   /home/claude/microsoft/microsoft-rocketbox   Rocketbox 원본 (MIT)
# 사용: sudo 권한이 있는 계정에서  bash tools/dealers/setup-workspace.sh
set -e
REPO=$(cd "$(dirname "$0")/../.." && pwd)
CHROME_VER=159.0.8154.59

say() { echo; echo "== $*"; }

say "폴더 만들기"
sudo mkdir -p /home/user /home/claude && sudo chown "$(id -u):$(id -g)" /home/user /home/claude
[ "$REPO" = /home/claude/holdem-night ] || [ -e /home/claude/holdem-night ] || ln -s "$REPO" /home/claude/holdem-night
mkdir -p /home/user/dz/{tools,src,in,out,bk,models,old,real} /home/user/rt /home/user/br /home/user/ext /home/claude/ext /home/claude/microsoft

say "시스템 패키지 (python3.11 은 mediapipe 용)"
sudo apt-get update -y
sudo apt-get install -y git curl unzip python3 python3-pip libegl1 libgles2 libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libxkbcommon0 libxcomposite1 libxdamage1 libxrandr2 libgbm1 libasound2t64 || \
sudo apt-get install -y libasound2
command -v python3.11 >/dev/null || { sudo apt-get install -y software-properties-common && sudo add-apt-repository -y ppa:deadsnakes/ppa && sudo apt-get install -y python3.11 python3.11-venv; }
command -v node >/dev/null || echo "!! Node.js 20 이상을 먼저 설치하세요 (https://nodejs.org)"

say "파이썬 라이브러리"
python3 -m pip install --user --break-system-packages numpy scipy pillow trimesh opencv-python-headless rtree || python3 -m pip install --user numpy scipy pillow trimesh opencv-python-headless rtree
python3.11 -m ensurepip --user 2>/dev/null || true
python3.11 -m pip install --user mediapipe opencv-python-headless numpy

say "저장소 의존성 (three 는 굽기 페이지가 씀)"
(cd "$REPO" && npm ci)

say "헤드리스 크롬 + puppeteer-core"
cd /home/user/br
[ -f package.json ] || npm init -y >/dev/null
npm install puppeteer-core@^26.1.0
if [ ! -x shell/chrome-headless-shell-linux64/chrome-headless-shell ]; then
  mkdir -p shell
  if curl -fL -o /tmp/chs.zip "https://storage.googleapis.com/chrome-for-testing-public/$CHROME_VER/linux64/chrome-headless-shell-linux64.zip"; then
    unzip -q -o /tmp/chs.zip -d shell && rm /tmp/chs.zip
  elif command -v google-chrome >/dev/null; then  # 받을 수 없으면(사내망 등) 설치된 크롬을 그 자리에 연결 (2026-12-17 클라우드, Chrome for Testing 158 로 확인)
    mkdir -p shell/chrome-headless-shell-linux64 && ln -sf "$(command -v google-chrome)" shell/chrome-headless-shell-linux64/chrome-headless-shell
  else echo "!! 헤드리스 크롬을 받지 못했어요"; exit 1; fi
fi

say "Rocketbox (F08 원본 텍스처, 기증 머리 F07/F14/F15)"
RB=/home/claude/microsoft/microsoft-rocketbox
if [ ! -d $RB/.git ]; then
  git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/microsoft-rocketbox $RB
  (cd $RB && git sparse-checkout set Assets/Avatars/Adults/Female_Adult_08 Assets/Avatars/Adults/Female_Adult_07 Assets/Avatars/Adults/Female_Adult_14 Assets/Avatars/Adults/Female_Adult_15)
fi
A=$RB/Assets/Avatars/Adults
cp "$REPO"/client/avatars/Female_Adult_08/* /home/user/dz/src/Female_Adult_08/ 2>/dev/null || { mkdir -p /home/user/dz/src/Female_Adult_08 && cp "$REPO"/client/avatars/Female_Adult_08/* /home/user/dz/src/Female_Adult_08/; }
python3 - <<EOF
from PIL import Image
import os, glob
A = '$A'; S = '/home/user/dz/src'
f8 = A + '/Female_Adult_08/Textures/f008_'
for k in ('head_color', 'body_color', 'opacity_color'):
    Image.open(f8 + k + '.tga').save(f'{S}/Female_Adult_08/{k}.png')
for n in ('07', '14', '15'):
    d = f'{S}/hair/F{n}'; os.makedirs(d, exist_ok=True)
    src = f'{A}/Female_Adult_{n}'
    os.system(f'cp "{src}/Export/Female_Adult_{n}.fbx" "{d}/model.fbx"')
    # 텍스처 번호가 모델 번호와 다름 (14 → f017, 15 → f018)
    tex = lambda k: glob.glob(f'{src}/Textures/f0*_{k}.tga')[0]
    Image.open(tex('opacity_color')).save(f'{d}/opacity.png')
    Image.open(tex('head_color')).save(f'{d}/head.png')
print('rocketbox textures ok')
EOF

say "MakeHuman 1.1 데이터 (실사풍 몸)"
[ -d /home/claude/ext/mh/makehuman/.git ] || git clone --depth 1 https://github.com/makehumancommunity/makehuman /home/claude/ext/mh/makehuman
# 도구는 /home/claude/ext/mh/makehuman/data 를 씀 (저장소 안에서는 makehuman/makehuman/data)
[ -e /home/claude/ext/mh/makehuman/data ] || ln -s makehuman/data /home/claude/ext/mh/makehuman/data

say "3DDFA_V2 (얼굴 모양 morph3d.py, BFM 기반 데이터라 저장소에 넣지 않음)"
[ -d /home/user/ext/3ddfa/.git ] || git clone --depth 1 https://github.com/cleardusk/3DDFA_V2 /home/user/ext/3ddfa
ls /home/user/ext/3ddfa/weights/mb1_120x120.pth /home/user/ext/3ddfa/configs/bfm_noneck_v3.pkl /home/user/ext/3ddfa/configs/param_mean_std_62d_120x120.pkl /home/user/ext/3ddfa/configs/tri.pkl \
  || echo "!! 3DDFA_V2 가중치나 configs 파일이 없으면 그 저장소 README 대로 받으세요"

say "MediaPipe 모델 (Apache 2.0)"
cd /home/user/dz/models
# 받을 수 없으면(사내망 등) 건너뜀: 몸 텍스처 투영(segm.py, pose.py)만 못 쓰고, 사진 얼굴 실사풍(real/photo.sh)은 haircls.py 로 대신함
[ -f pose_landmarker_full.task ] || curl -fLO https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task || echo "!! pose_landmarker 를 받지 못함"
[ -f selfie_multiclass.tflite ] || curl -fL -o selfie_multiclass.tflite https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite || echo "!! selfie_multiclass 를 받지 못함"
# 얼굴 점·머리 구분 모델은 저장소 client/vendor/mediapipe 에 있음

say "도구 복사"
cp -r "$REPO"/tools/dealers/. /home/user/dz/tools/
cp "$REPO"/tools/dealers/real/{f08.py,rx.cjs,rx.html,view.html} /home/user/dz/tools/
cp "$REPO"/tools/dealers/real/* /home/user/rt/
cp "$REPO"/tools/dealers/real/f08.json /home/user/dz/f08.json
# 그림체 이전 사진 텍스처 (실사풍 굽기 재료, PR #10 시점)
for n in 1 2 3 4 5 6 7 8 9 10; do for k in body head skirt; do
  git -C "$REPO" show 6b80790:client/avatars/dealers/d$n/$k.jpg > /home/user/dz/old/d${n}_$k.jpg 2>/dev/null || rm -f /home/user/dz/old/d${n}_$k.jpg
done; done

cat <<'EOF'

== 다 됐습니다. 손으로 할 일:
1) 딜러 사진(공개 저장소에 없음): Claude 프로젝트 파일 holdem-night/dealers-10/photos/<1~10>/ 을
   /home/user/dz/in/<1~10>/ 로 복사하고, 저장소 tools/dealers/shapes/<n>.json 을 in/<n>/shape.json,
   shapes/<n>.proj.json 이 있으면 in/<n>/proj.json 으로 복사.
2) 중간 결과(bk/) 다시 만들기, 앞의 두 줄은 2026-12-16 클라우드에서 돌려 확인함:
   cd /home/user/dz && mkdir -p bk/b08
   node tools/bake1.cjs head /dz/src/Female_Adult_08/ bk/f08_head /dz/src/Female_Adult_08/head_color.png
   node tools/bake1.cjs pos /dz/src/Female_Adult_08/ bk/b08/uv_body body
   node tools/headverts.cjs ; node tools/headgeo.cjs F08 F07 F14 F15 ; python3 tools/shell.py
3) 딜러 하나: bash tools/dealer.sh 8 → python3 tools/export.py 8
4) 실사풍 8번: bash /home/user/rt/full.sh
5) 실사풍 8번을 원본 사진 얼굴로(얼굴 묶음 전용): bash /home/user/rt/photo.sh 8 <얼굴 묶음 폴더>
EOF

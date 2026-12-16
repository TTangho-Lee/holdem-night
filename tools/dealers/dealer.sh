#!/bin/bash
# Build one dealer: tools/dealer.sh <n>   (photos in in/<n>/, output in out/<n>/)
set -e
n=$1; cd /home/user/dz
mkdir -p out/$n bk/d$n
python3 -I tools/shape.py $n > /dev/null
node tools/bake2.cjs /dz/src/Female_Adult_08/ /home/user/dz/bk/d$n in/$n/shape.json 2>&1 | grep -v "GL Dri" || true
python3 -I tools/project.py bk/d$n in/$n out/$n "$(cat in/$n/proj.json 2>/dev/null || echo '{}')" 2>&1 | tail -1
python3 -I tools/delight.py body out/$n/body_color.jpg out/$n/body_color.jpg > /dev/null  # 사진 그림자·광택 빼기
python3 -I tools/seam.py body out/$n/body_color.jpg out/$n/body_color.jpg  # 목 밑 경계: 줄 없애기
[ -f out/$n/hat_color_proj.jpg ] && python3 -I tools/hattex.py $n
for f in face face_alt; do
  [ -f in/$n/$f.png ] || continue
  python3 -I tools/face.py in/$n/$f.png bk/f08_head src/Female_Adult_08/head_color.png bk/d${n}_$f.png 2>&1 | grep -E "skin shift|no face" || true
  suf=$([ $f = face ] && echo "" || echo "_alt")
  cp in/$n/$f.png /tmp/face_for_iris.png
  python3 -I tools/head.py bk/d${n}_$f.png in/$n out/$n/head$suf.jpg 1024 $f 2>&1 | grep -E "iris|hair|neck" || true
  python3 -I tools/delight.py head out/$n/head$suf.jpg out/$n/head$suf.jpg > /dev/null
  python3 -I tools/seam.py head out/$n/head$suf.jpg out/$n/body_color.jpg out/$n/head$suf.jpg  # 목 피부색을 몸에 맞춤
done

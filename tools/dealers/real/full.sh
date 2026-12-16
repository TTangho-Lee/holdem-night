# 실사풍 8번을 처음부터 다시 만드는 순서 (리눅스/WSL, setup-workspace.sh 를 먼저 돌린 뒤)
# 작업 폴더: /home/user/rt (이 폴더 복사본), /home/user/dz (딜러 도구), MakeHuman 데이터 /home/claude/ext/mh
set -e
cd /home/user/rt
[ -f /home/user/dz/f08.json ] || node rx.cjs            # F08 메시 덤프 (저장소의 f08.json 을 복사해도 됨)
python3 fit.py                                          # MH 몸 -> F08 뼈 마디에 맞춤 -> fit1.npz
python3 mhshot.py fit1.npz /tmp/mhface_%d.png           # MH 얼굴 정면 렌더
python3.11 detect.py /tmp/mhface_0.png /tmp/mhlm.json   # MH 얼굴 점 (mediapipe)
python3 lmwarp.py                                       # 얼굴 점을 F08 얼굴 점(../uv_lm.json)에 맞춤 -> fit1w.npz
python3 shrink.py                                       # MH 머리를 F08 머리 표면 쪽으로 당김 -> fit2.npz
python3 keepfilt.py                                     # 남길 원래 머리 삼각형 -> f08_hairtris2.npy
bash all.sh                                             # 굽기, 옷/머리 구분, 정리, body.bin 쓰기, 저장소로 복사

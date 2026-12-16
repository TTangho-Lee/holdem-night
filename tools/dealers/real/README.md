# 실사풍 딜러 시험 (8번만, PC 화질 높음)

그림체 딜러 대신 사람 비율의 밀도 높은 몸 하나를 F08 뼈대에 입혀 보는 시험입니다. 게임 쪽은 `client/js/dealers.js` 의 `REAL`(화질 높음 + PC)과 `dealer.json` 의 `"real": "real/"` 이 켭니다.

- 몸: MakeHuman 1.1 기본 몸(`base.obj`, CC0) → 젊은 아시아 여성 값 → 뼈 마디별로 F08 뼈대에 맞춤(`fit.py`)
- 얼굴: MediaPipe 얼굴 점(`detect.py`, python3.11 + mediapipe)으로 MH 얼굴과 F08 얼굴(`../uv_lm.json`)의 눈·코·입 자리를 맞춰 휨(`lmwarp.py`)
- 텍스처: 예전(사진) 대체 얼굴·몸 텍스처를 새 몸 UV로 옮겨 굽고(`bake.py`, `f8filt.py` 가 입 안·눈알을 뺌), 옷/머리 구분(`cls.py`), 피부 톤 정리와 옷 선(`clean.py`, 어깨끈은 지금 그림체 몸 텍스처에서 따옴)
- 메시: `build_real.py` 가 `real/body.bin`·`body.json` 을 씀. 뼈 가중치는 MH 그룹 → F08 뼈 이름, 얼굴은 F08 머리 가중치를 섞음. `keep` 은 원래 머리 덩어리(긴 머리 모양) 중 남길 삼각형 번호(`f08_hairtris.npy` 에서 피부색 칸을 뺀 것, `keepfilt.py`)
- 처음부터: `full.sh` (fit → mhshot+detect → lmwarp → shrink → keepfilt → all.sh). `mhshot.py` 는 원래 쓴 렌더 명령이 남지 않아 `lmwarp.py` 카메라 값으로 다시 만든 것이라 얼굴 점이 원래와 평균 2px 정도 다름.
- `all.sh`: 굽기부터 저장소 복사까지. 작업 경로(`/home/user/rt`, `/home/user/dz`, MakeHuman 데이터 `/home/claude/ext/mh`)는 작업 PC 기준이라 바꿔서 씁니다. `f08.json` 은 `rx.cjs`(헤드리스 크롬, `rx.html`)로 F08 메시를 덤프한 것.
- 확인: `prev.py`(4방향 미리보기), `realshot.cjs`(motionshot 에 카메라 `OFFS`/`AT` 환경값을 더한 것, `ADJ='W.dealer.leanGain=0'` 이면 숙이지 않은 자세로 같은 조건 비교)

사진 얼굴 묶음(집 서버 얼굴 폴더)은 실사풍 몸에는 쓰지 않습니다. 실사풍 8번은 늘 저장소의 대체 얼굴로 나옵니다.

## 파일
- 순서에 쓰는 것: `rx.cjs`+`rx.html`(f08.json), `fit.py`, `mhshot.py`, `detect.py`, `lmwarp.py`, `shrink.py`, `keepfilt.py`, `bake.py`, `f8filt.py`, `cls.py`, `clean.py`, `build_real.py`, `mhlib.py`, `f08.py`, `view.py`+`view.cjs`+`view.html`(헤드리스 크롬 렌더)
- 확인용: `prev.py`, `show_fit.py`, `geo.py`, `grid.py`(사진 이어 붙이기), `realshot.cjs`, `build_mh.py`(MH 기본 몸만), `cc.py`(쓰지 않은 Catmull-Clark 시험)
- `f08.json`: `rx.cjs` 결과(Rocketbox F08, MIT). `/home/user/dz/f08.json` 으로 복사해서 씀
- `bake.py` 는 `/home/user/dz/old/d8_{body,head}.jpg` 를 씀: 그림체 이전 사진 텍스처라 `git show 6b80790:client/avatars/dealers/d8/body.jpg` (head.jpg 도 같게)로 꺼냄
- 중간 결과(`fit*.npz`, `bake_tex.npz` 188MB 등)는 다시 만들 수 있어 저장소에 없음

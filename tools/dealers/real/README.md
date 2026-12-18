# 실사풍 딜러 시험 (8번만, PC 화질 높음)

그림체 딜러 대신 사람 비율의 밀도 높은 몸 하나를 F08 뼈대에 입혀 보는 시험입니다. 게임 쪽은 `client/js/dealers.js` 의 `REAL`(화질 높음 + PC)과 `dealer.json` 의 `"real": "real/"` 이 켭니다.

- 몸: MakeHuman 1.1 기본 몸(`base.obj`, CC0) → 젊은 아시아 여성 값 → 뼈 마디별로 F08 뼈대에 맞춤(`fit.py`)
- 얼굴: MediaPipe 얼굴 점(`detect.py`, python3.11 + mediapipe)으로 MH 얼굴과 F08 얼굴(`../uv_lm.json`)의 눈·코·입 자리를 맞춰 휨(`lmwarp.py`)
- 텍스처: 예전(사진) 대체 얼굴·몸 텍스처를 새 몸 UV로 옮겨 굽고(`bake.py`, `f8filt.py` 가 입 안·눈알을 뺌), 옷/머리 구분(`cls.py`), 피부 톤 정리와 옷 선(`clean.py`, 어깨끈은 지금 그림체 몸 텍스처에서 따옴)
- 메시: `build_real.py` 가 `real/body.bin`·`body.json` 을 씀. 뼈 가중치는 MH 그룹 → F08 뼈 이름, 얼굴은 F08 머리 가중치를 섞음. `keep` 은 원래 머리 덩어리(긴 머리 모양) 중 남길 삼각형 번호(`f08_hairtris.npy` 에서 피부색 칸을 뺀 것, `keepfilt.py`)
- 처음부터: `full.sh` (fit → mhshot+detect → lmwarp → shrink → keepfilt → all.sh). `mhshot.py` 는 원래 쓴 렌더 명령이 남지 않아 `lmwarp.py` 카메라 값으로 다시 만든 것이라 얼굴 점이 원래와 평균 2px 정도 다름.
- `all.sh`: 굽기부터 저장소 복사까지. 작업 경로(`/home/user/rt`, `/home/user/dz`, MakeHuman 데이터 `/home/claude/ext/mh`)는 작업 PC 기준이라 바꿔서 씁니다. `f08.json` 은 `rx.cjs`(헤드리스 크롬, `rx.html`)로 F08 메시를 덤프한 것.
- 확인: `prev.py`(4방향 미리보기), `realshot.cjs`(motionshot 에 카메라 `OFFS`/`AT` 환경값을 더한 것, `ADJ='W.dealer.leanGain=0'` 이면 숙이지 않은 자세로 같은 조건 비교)

저장소의 실사풍 8번은 대체 얼굴입니다. 원본 사진 얼굴 실사풍은 아래 `photo.sh` 로 만들어 집 서버 얼굴 폴더에만 둡니다.

## 원본 사진 얼굴로 (얼굴 묶음 전용, 10명, 2026-12-17)
`bash photo.sh <n> <얼굴 묶음 폴더>` → `<폴더>/d<n>/real/{body.bin, body.json, skin.jpg}` 와 `<폴더>/d<n>/dealer.json`(저장소 dealer.json + `"real"`). 사진에서 나온 모양·텍스처라 **공개 저장소에 넣지 않습니다.** 8번은 `CLOTH=red`(사진 새틴 그대로), 1번은 `ACC=bunny`(산타 모자 대신 빨간 토끼귀 머리띠).
- 게임 코드는 바꾸지 않습니다. 서버가 얼굴 폴더를 `/avatars/dealers` 에 저장소보다 먼저 붙이므로(`server.js` `FACE_DIR`), 얼굴 폴더의 `d<n>/dealer.json`·`d<n>/real/` 이 저장소 것 대신 나갑니다. 끄려면 얼굴 폴더의 그 딜러 `dealer.json` 과 `real` 을 지웁니다(`FACE_SET='alt'` 로는 안 꺼짐). 저장소 dealer.json 을 바꾸면 얼굴 폴더 것도 다시 만들어야 함.
- 얼굴 모양: `phtarget.py` 가 사진(`in/<n>/face.png`)의 MediaPipe 3D 얼굴 점을 F08 좌표로 옮김. 눈꼬리·눈머리·콧등·이마 점으로 맞춰서 눈 위치(F08 눈알·눈 뼈)는 그대로이고, 턱·광대·코·입·얼굴 길이는 사진을 따름. 깊이는 0.7만, 코끝보다 위 얼굴 둘레는 0.25만 옮김(많이 옮기면 귀가 눌림). 이 점을 `lmwarp.py` 의 목표로 씀(`TARGET=`).
- 뼈 가중치·텍스처 자리: F08 점 기준 모양(`fit2_f08.npz`, 딜러 공통)으로 정하고 모양만 사진 쪽으로 바꿈(`build_real.py` 의 `GEO=`). 입·눈꺼풀 뼈가 제자리라 웃음·깜빡임이 따라옴.
- 텍스처: 사진 얼굴을 F08 UV에 옮긴 것(`face.py` → `head.py`, `bake.py` 의 `HEAD=`)을 바탕으로, `phproj.py` 가 사진을 새 얼굴에 정면 투영해 눈썹·눈매·코·입술의 잔결과 색을 얹음(사진의 큰 명암은 뺌, 이마 위 모자·장식 색은 뺌). 피부색 비율(밝기는 그대로)을 사진 뺨·이마 색에 맞춤.
- 옷(`clean.py` `CLOTH=sty`): 그림체 몸 텍스처에서 손과 같은 피부색이 아닌 곳을 옷으로 보고, 그림체의 깨끗한 옷 색 + 사진 잔결(천 결)을 씀. 머리카락(`cls.py` `HAIRUV=1`)은 색 대신 F08 머리카락 칸 + 정수리·뒤통수(기증 머리 틈으로 보이는 곳). 남길 머리 덩어리(`keepfilt.py` `KEEP=mask`)도 F08 머리카락 칸으로.
- 옷 밑 몸(`dress.py`): MH 몸은 맨몸 굴곡이 있어 옷 텍스처가 몸에 그린 것처럼 보임 → 옷 덮인 곳(구멍은 메움)을 F08(옷 입은 몸) 표면 쪽으로 당기고, 몸통 앞은 F08 표면에 거의 붙인 뒤 크게 편 면 위 높이만 섞어 둥글게, 가슴 끝(작은 면이 촘촘한 곳) 둘레 4cm 는 막처럼 평평하게.
- 눈(`lid.py`): 사진 점 그대로면 눈을 크게 뜬 것처럼 보여서 윗눈꺼풀을 아랫눈꺼풀 쪽으로 0.25 만큼(가운데일수록 많이) 내림. 눈알 둘레를 따라 미끄러지게 해서 눈꺼풀이 눈알을 덮지 않음(`LID=`).
- 토끼귀(`acc_bunny.py`): 머리 겉면(실사풍 머리 + F08 머리카락)에 맞춘 머리띠, 빨간 벨벳 귀(앞면 가운데는 밝은 안쪽 색, 끝은 앞으로 조금 굽힘), 금·흰 방울과 초록 잎 장식. 머리 뼈에 100%로 묶어 `body.bin` 에 덧붙이고 색은 `skin.jpg` 의 빈 칸에 칠함. 실사풍(PC 화질 높음)에서만 보이고, 휴대폰·낮음 화질은 모자 없이 나옴.
- `selfie_multiclass`·`pose_landmarker` 모델이 없으면 `../haircls.py`(저장소의 hair_segmenter)로 머리카락 구분을 대신 만듦. 몸 텍스처는 PR #10 시점 사진 텍스처(`old/d<n>_body.jpg`)를 씀.
- 확인: `DID=<n> FACES=<얼굴 묶음 폴더> bash faceshot.sh <out>` — 고개를 정면에 고정하고(쉴 때 둘러보기·시선·깜빡임 끔) 찍음.
- 모양만 다시(텍스처 그대로): `bash geo.sh <n> <얼굴 묶음 폴더>` — photo.sh 가 남긴 `keep/d<n>/` 로 dress → lid → body.bin (1번은 `ACC=bunny`). `OFFS` 에 `[x,y,z, 보는 곳 x,y,z]` 로 보기마다 보는 곳을 줄 수 있음.
- 남은 것: 머리카락은 F08·기증 머리 그대로(사진 머리 모양과 다름), 눈동자 색은 저장소 텍스처 또는 얼굴 폴더 `head_celeb.jpg`, 옆얼굴 턱선 옅은 꺾임, 옷 경계가 조금 들쭉날쭉.
- 옷감 재질(`mat.py`): `bodysty.py` 를 `LABELS=lb<n>.npz` 로 그림체 몸 텍스처(`body.jpg`)에 다시 돌려 옷감 칸을 얻고, `bake.py` 의 텍셀 ↔ F08 텍스처 좌표(`bake_tex.npz`)로 실사풍 몸 텍스처 자리에 옮겨 `real/mat.png`(R 거칠기, G 광택, B 옷감·천 결)를 만듦. 옷감 종류는 `bodysty.json` 의 딜러별 `fabric`(칸 이름 → satin·velvet·tulle·tweed …), 값은 `mat.py` 의 `FAB`. 처음 돌릴 때 옷 칸 법선을 3~4cm 폭으로 고름(가슴 끝 잔굴곡이 새틴 광택에 점으로 튀지 않게). 얼굴 묶음 `skin.jpg` 로 만든 `mat.png`(머리카락 칸이 사진 따라 다름)는 얼굴 묶음에만 둠.
  `python3 mat.py <n> <skin.jpg> <mat.png> <body.json> <dealer.json>`
- 다듬기(`refine.sh <n...>`, 얼굴 묶음 후처리): `torso.py` 몸통 앞(가슴 밑·허리를 넣고 가슴 둘을 둥글게, 쇄골 밑 채움, 어깨 내려앉게·조금 좁게) → `cloth.py` 옷·피부 경계를 몸 표면 1cm 다수결로 고르고, 작은 얼룩·구멍을 메우고, 딜러별 손질(7번 코르셋 윗선 올림, 9번 재킷 안 베이지 니트, 8번 끊긴 어깨끈 다시 그림), 경계 2cm 안의 칸과 안 맞는 색은 같은 칸 안쪽 색으로 채움 → `scalp.py` 두피 머리 칸 색을 머리카락 카드 색으로(정수리 회색 비침) → `mat.py`(LBMH=clothlb.npz) → 9번 `hatfit.py`(베레모 테두리를 이마 위로, 머리 둘레에 맞춤). 1번은 `acc_bunny.py` 로 토끼귀를 넓고 도톰하게(EAR_*) 다시 붙임. `clothlb.npz`·`skin_orig.jpg` 는 작업 파일이라 얼굴 폴더에 넣지 않음.

- polish.py (refine 마지막 단계): 겉옷 가슴 밑 채움, 위팔 가늘게, 옷 2mm 띄움·옷 옆 피부 그림자, 얼굴 그늘 밝힘·입술 채도, 눈 반사점·매끈(셰이더 투명 코팅), 검정 옷 바닥 밝기, 한복 치마 윗단 올림
- hairtone.py: 머리카락 텍스처 색 밝게·따뜻하게(알파 그대로). polish.py 3회차: 몸 피부를 얼굴색에, 얼굴 조명 평탄화, 높이 지도 det.png(옷 경계 턱·옷감 주름·직조, 게임에서 bump), 점 띄움 0, 옷 옆 그림자 따뜻하게, hairPuff

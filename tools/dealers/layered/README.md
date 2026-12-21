# 겹친 실사 딜러 (몸 → 머리카락 → 옷)

10명 딜러를 사진 기준으로 다시 만드는 도구입니다. 결과는 얼굴 묶음 폴더(`dealer-faces`)의 `d<n>/layers/` 와 `d<n>/dealer.json` 에만 들어가고,
저장소에는 이 코드와 손으로 정한 설정(`cfg/d<n>/*.json`)만 둡니다. 원본 사진과 사진에서 만든 텍스처·메시는 저장소에 넣지 않습니다.

## 구조
1. **맨몸**: MakeHuman 기본 몸(CC0)을 Rocketbox F08 뼈에 맞추고(`/home/user/rt` 의 fit 결과), 얼굴은 얼굴 사진의 MediaPipe 점으로(`facefit.py`), 몸 윤곽은 앞·옆·뒤 사진의 피부 칸으로(`bodyfit.py`) 맞춤. 피부는 얼굴 사진에서(`skintex.py`).
2. **머리카락** (`hairguide.py`): 정수리(가르마)에서 두피를 따라 내려와, 사진 머리 윤곽 안쪽의 안내 면을 타고 늘어지는 리본(카드) 3겹 + 두피 덮개. 어디까지 내려가는지는 그 자리를 가장 잘 보는 사진(얼굴·앞·옆·뒤)이 머리카락인지로 정함. 앞쪽 가닥은 이마에서 머리카락이 처음 나오는 곳(옆)으로 넘김. 텍스처는 카드마다 한 줄씩 사진 색 + 가닥 무늬 알파.
3. **장식**: `cfg/d<n>/acc.json` 의 `type` — `bunny`(1번 빨간 토끼귀 머리띠), `hull`(9번 베레모·4번 쪽머리: 사진들의 같은 칸이 모두 겹치는 공간에서 머리 속을 뺀 덩어리), `santa`(산타 모자 틀). 쪽머리가 있으면 `pin.py` 가 비녀를 꽂음.
4. **옷** (`cloth.py`): 사진의 옷 칸을 몸에 옮겨 0.5 등고선으로 자르고 몸에서 띄움(가슴 끝 등 작은 굴곡은 편 몸 기준), 가장자리 두께 띠, 치마는 사진 폭의 고리. 옷 밑 몸 삼각형은 숨김.
5. **묶기** (`pack.py`): 부위마다 `.bin`(F08 뼈 가중치) + 텍스처, `layers.json`, `dealer.json`(`layers`, `neck`). 게임은 `client/js/dealers.js` 의 `loadLayers`/`layeredBody` 로 읽고, 원래 F08 몸은 눈알·입안만 남김.

## 실행 (작업 컴퓨터, `setup-workspace.sh` 를 마친 뒤)
```
mkdir -p /home/user/ly && cp tools/dealers/layered/* /home/user/ly/
for n in $(seq 1 10); do mkdir -p /home/user/ly/d$n; cp tools/dealers/layered/cfg/d$n/*.json /home/user/ly/d$n/; done
# 사진: /home/user/dz/in/<n>/{front,side,back,face}.png 와 segm.py/pose.py 결과 (얼굴 묶음 폴더의 원본에서)
cd /home/user/ly && PACK=/home/user/pack bash build.sh <n>          # 처음부터
cd /home/user/ly && PACK=/home/user/pack bash build.sh <n> hair     # 머리카락부터
./shots.sh /tmp/shots 1,2,3 /home/user/pack                         # 게임 화면 (앞 가까이·3/4·옆·뒤·넓게 두 장)
```
`/home/user/pack/d<n>/` 로 집 서버 `dealer-faces/d<n>/` 폴더를 **통째로 바꿉니다** (예전 `body.jpg` 등이 남지 않게 먼저 지움).
고화질 확인: `./shots_hd.sh /tmp/hd 1,2,3` (1920×1080, 12방향: 얼굴 정면·45도·옆·뒤·위, 상반신 정면·45도, 좌석 시점, 손, 가슴, 목덜미, 얼굴 아주 가까이).

## 옷 설정 (`cfg/d<n>/cloth.json`)
- `lower` skirt/pants/none, `split` 치마 시작 높이 cm, `gap`·`gap_skirt` 몸과 간격 cm
- `fabric` [거칠기, 광택, 천다움] (예: 울 코트 [0.92,0.12,0.6], 새틴 [0.32,0.6,0.5]), `chest_smooth` 재킷 가슴 굴곡 펴기 횟수
- `no_sleeve` 민소매(팔에 겹친 옷 조각 버림), `arm_band` [t0,t1] 어깨 내린 옷의 팔 띠(윗팔 축 cm), `top_max_y` 목 옆으로 올라가는 자락 자름
- `white_trim` 흰 털 띠가 사진 구분에서 피부로 잡힐 때 옷으로 (`whitetrim.py`, 사진 구분 파일을 고침), `straps` [x cm, 폭 cm] + `strap_col` RGB 어깨끈(`straps.py`)
- 옷 밑 몸: 옷이 덮는 곳만 숨기고, 옷 밖으로 나오는 몸 점은 옷 안 0.3cm 로 밀어 넣음(`nipfix.npy`, `pack.py` 가 더함)
- 손: 겹친 몸의 손은 숨기고 원래 F08 손을 씀 (`handTint`: 피부색 비율, 게임은 `avatars/Female_Adult_08/body_color.jpg` 에 곱함). `F08HANDS=0` 이면 예전처럼.

## 품질·성능
- 중간 품질(PC·고사양 폰)에서만 씀. 낮은 품질은 예전 그림체 딜러 그대로.
- 딜러 하나 3~5 MB 내려받기, 삼각형 약 6만~9만 (머리카락 1.6만~3.9만).

### 12-21 고친 것
- 옷 밀어넣기(cloth.py 마지막 단계): 몸 점 법선과 옷 면 법선이 같은 쪽(내적 > 0.6)이고 1.5cm 안쪽일 때만. 목둘레 안쪽 접힌 면에 목 피부가 끌려가 접힌 삼각형(검은 쐐기)이 생겼음. `flipcheck.py <n>` 으로 목 근처 뒤집힌 삼각형 0 확인.
- 머리카락에 가린 몸(목 아래): 사진에서 안 보이므로 이웃 칸(피부/옷)으로 채움. 긴 머리 뒤 등이 맨살로 남던 것.
- bodyfit.py: 목 점은 목 피부(칸 2)에만 맞추고 목 위쪽(Neck 뼈 위)은 맞추지 않음. 귀·턱 윤곽에 끌려 목 옆·앞이 날개처럼 튀어나왔음.
- skintex.py: 머리 텍스처는 얼굴 사진 피부만 (얼굴 밖은 피부색과 가까운 픽셀만). 머리카락 칸을 구우면 귀 앞·목덜미에 머리 얼룩. 몸 사진은 밝기가 달라 볼에 경계가 생겨 안 씀. style.json `hair_in_head: true` 로 예전 방식.
- hairguide.py: 두피 덮개 경계를 머리 겉면에서 부드럽게 한 값으로 텍스처 알파에 (계단 머리선 → 둥근 선), 이마·관자 머리선에서 끝나는 카드는 끝 3cm 를 두피에 붙이고 가닥 끝을 고르게. style.json `offs` 로 카드 띄움(쪽진 머리 4번 [0.12,0.3,0.5]).

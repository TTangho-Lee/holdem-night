# Holdem Night 넘겨받기 문서

새 채팅(로컬 PC의 Claude)이 이 저장소의 main만 보고 이어서 작업할 수 있게 정리한 문서입니다. 2026-12-16 기준이고, 다음 계획은 [PLAN.md](PLAN.md)에 있습니다.

## 1. 지금 상태 한눈에
- 최신 공개 버전: **v1.0.17** (2026-12-16, main `b0b0ea4`, PR #13·#14 포함). Releases → "최신 설치 파일"에 윈도 exe, 맥 dmg 2개, 안드로이드 APK, SHA256SUMS.
- 안드로이드 최신 APK 고정 주소: `https://github.com/TTangho-Lee/holdem-night/releases/latest/download/HoldemNight.apk`
- 친구에게 주는 고정 링크: `https://ttangho-lee.github.io/holdem-night/` (GitHub Pages, `pages/`). 방 링크는 `?r=방코드`가 붙음.
- 실제 게임은 승호님 집 PC의 "상시 서버"(PC 앱의 "이 PC를 상시 서버로")가 돌림. 클라이언트 화면도 그 서버가 보내므로 **화면이 바뀌는 업데이트는 집 서버 PC 앱을 새 버전으로 올려야 반영**됩니다.
- 열린 PR 없음. 저장소는 **공개**입니다(아래 7절의 비공개 자료는 넣지 않음).

## 2. 폴더 구조
| 위치 | 내용 | 자세한 설명 |
|---|---|---|
| `engine.js` | 홀덤 규칙, 섞기 순서(`shufflePlan`, crypto) | README.md |
| `server.js`, `src/` | Socket.io 서버, 방·초대·보안(`src/security`), 프로토콜 번호(`src/protocol.js`), 주소 알림판(`src/board.cjs`), 앱 링크(`src/applink.cjs`) | README.md |
| `client/` | 게임 화면(three.js r187). `js/world.js` 테이블·딜링, `js/character.js` 동작 레이어, `js/avatar.js` Rocketbox 몸·IK, `js/dealers.js` 딜러 10명·텍스처·실사풍, `js/dealer-shell.js` 치마·모자 껍데기, `js/graphics.js` 후처리, `js/headtrack.js` 웹캠 시선 | README.md |
| `client/avatars/` | Rocketbox 모델(MIT), `dealers/d1~d10` 딜러별 텍스처·`dealer.json`, `dealers/hair/F07,F14,F15` 기증 머리, `dealers/d8/real` 실사풍 8번 | docs/dealers.md |
| `desktop/` | Electron PC 앱(방장 모드 + 집 서버 접속 + 상시 서버, Cloudflare 빠른 터널 포함) | desktop/README.md |
| `home-server/` | 집 PC 상시 서버 설치·실행 스크립트 | home-server/README.md |
| `android/` | Capacitor 안드로이드 참가자 앱 | android/README.md |
| `pages/` | 고정 링크 페이지(앱으로 열기/웹으로 계속) | README.md |
| `scripts/` | `set-version.cjs`(버전 넣기), `set-home.cjs`(알림판 번호 굽기), `build-client.js`, `build-pages.cjs` | |
| `test/` | `npm test`가 도는 23개 시험(`package.json`의 `test`)과 손으로 돌리는 화면 시험(`*.py`, `bot.js` 등) | |
| `tools/dealers/` | 딜러 텍스처·모양 만드는 파이썬·헤드리스 크롬 도구, `real/`은 실사풍 8번 | docs/dealers.md, tools/dealers/real/README.md |
| `docs/기록/` (`QA_플레이일지*.md`, `새채팅_*검수_프롬프트.md`, `Holdem_Night_배포계획.md`), `Claude outputs/` | 예전 검수 기록과 검수용 프롬프트, 그때 화면 | |

## 3. 실행과 시험
```bash
npm ci            # devDependencies(socket.io-client 등)까지 설치. 없으면 서버에 붙는 시험 11개가 실패
npm start         # http://localhost:3000
npm test          # 23개. 11개는 socket.io-client 가 필요
npm run app       # PC 앱 개발 실행
```
- 화면을 실제로 찍어 보는 도구는 헤드리스 크롬(Chrome for Testing headless shell)과 `puppeteer-core`가 필요합니다. 클라우드에서는 `/home/user/br`에 받아 썼습니다(5절 설치 스크립트).
- 헤드리스가 오래 멈춰 있으면 방장 연결이 끊기므로 화면 도구는 `tools/dealers/pingpatch.cjs`(도구 전용 ping 시간 늘림)와 `TURN_MS=900000`을 씁니다.
- 주소 뒤 `?q=low` 저사양, `?fx=full|lite|plain` 후처리 단계 고정.

## 4. 빌드와 릴리스
- **main에 푸시할 때마다** `.github/workflows/release.yml`이 돌아 윈도·맥 설치 파일과 APK를 만들고 시험한 뒤 Releases의 `latest`("최신 설치 파일 vX")를 바꿉니다.
- 버전: `version` 작업이 `v{앞자리}.*` 태그 중 가장 큰 끝자리 + 1. 앞자리(1.0)는 `package.json`을 따름. 1.1로 가려면 `package.json` 버전을 `1.1.0`으로.
- 릴리스 없이 main에 넣으려면 커밋 제목에 `[skip ci]` (PR #13, #9가 이렇게 들어감). 여러 PR을 합칠 때 앞의 것들은 `[skip ci]`, 마지막 하나만 일반 제목으로 하면 릴리스가 한 번만 나갑니다.
- 손으로 돌리기: Actions → "설치 파일 Releases 에 올리기" → Run workflow. `skip_net_check`를 켜면 PC 앱 시험 중 **Cloudflare 임시 주소가 밖에서 열리는지 확인만** 건너뜀(승호님이 "확인 없이 내보내"라고 했을 때만 씀).
- 자주 나는 실패와 대처(우리 코드 문제가 아님):
  - 윈도·맥 PC 앱 시험의 Cloudflare 빠른 터널 `ENOTFOUND`(DNS가 늦게 잡힘) 또는 `429`(요청 제한): 실패한 작업만 다시 돌리기. 몇 번 계속되면 승호님께 `skip_net_check` 실행을 물어봄.
  - 안드로이드 빌드의 Maven Central `429`: 다시 돌리면 통과.
  - 릴리스 올리기의 GitHub `502`: 실패한 작업 다시 돌리기.
  - 안드로이드 에뮬레이터 작업은 한 번도 끝까지 통과한 적 없음(카메라 단계에서 에뮬레이터가 죽음) → 릴리스에서는 건너뜀(`skipped`).
- 비밀값(값은 문서에 없음): Actions secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`(PKCS12 키를 base64로 넣은 값과 그 암호). 없으면 시험판 키로 서명되어 기존 앱 위에 업데이트 설치가 안 됨. 릴리스 로그의 "서명·버전 확인" 단계가 인증서 SHA-256 지문을 찍으니 매번 같은지 보면 됨.
- Actions 변수: `HN_BOARD_ID`(주소 알림판 gist 번호. 앱과 고정 링크 페이지에 구워짐). `pages.yml`("고정 링크 페이지")이 Pages를 배포.

## 5. 집 서버와 딜러 얼굴 묶음
- 집 서버 = PC 앱의 "이 PC를 상시 서버로"(로그인 자동 시작, 트레이, 절전 안 함). 앱 안에 cloudflared 포함, 가입 없는 빠른 터널이라 주소가 바뀌고, 바뀐 주소는 GitHub gist "주소 알림판"에 올려 앱·고정 링크가 따라감(알림판 토큰은 앱에 승호님이 직접 넣음).
- 업데이트: 새 버전 설치 파일로 집 PC 앱을 덮어 설치. 예전 서버에 새 화면이 붙으면 새 기능(딜러 교대, 맥주 던지기, 섞기 연출 등)이 빠지고 예전처럼 동작합니다.
- **딜러 얼굴 묶음(face-pack)**: 저장소에는 저작권 걱정 없는 대체 얼굴만 있고, 원래 사진 얼굴(`head_celeb.jpg`, `head_celeb_s.jpg`, `morph_celeb.json`)은 집 서버의 "딜러 얼굴 폴더"(`dealer-faces/d1/...`, PC 앱 메뉴 게임 > 딜러 얼굴 폴더 열기)에 승호님이 복사해 둡니다. 그 서버에 들어온 사람에게만 보입니다. `client/js/dealers.js`의 `FACE_SET`을 `'alt'`로 바꾸면 폴더가 있어도 대체 얼굴만.
- face-pack을 다시 만든 PR(#10, #11, #12) 뒤에는 다시 복사가 필요했고, #13·#14는 코드·저장소 파일만 바뀌어 **다시 복사할 필요 없음**. 실사풍 8번은 사진 얼굴 묶음을 쓰지 않음(늘 대체 얼굴).

## 6. 딜러
### 6.1 게임 쪽 구조
- 10명 모두 Rocketbox `Female_Adult_08`(F08, MIT) 몸과 Bip01 뼈(얼굴 뼈 포함)를 씀. 방을 만들면 무작위 1명, 10판마다 교대(일어나 걸어 나가고 새 딜러가 걸어 들어옴, 서버가 정함), 방장은 ☰ 메뉴 "딜러 고르기".
- `dealer.json`: `name`, `look`(저사양 도형 색), `skirt`/`hat`(껍데기 고리: 높이, 앞·옆·뒤 반지름, 기울기), `hairFrom`(기증 머리 F07/F14/F15), `trim`(산타 털 두께), `real`(실사풍 폴더).
- 화질: `QUALITY` `'low'`는 `*_s` 작은 텍스처·MeshStandardMaterial. `'mid'`(PC 화질 높음)는 물리 재질, 코드로 만든 환경광(RoomEnvironment), 얼굴 노멀·거칠기맵, 산타 털 껍데기, 실사풍 8번. 휴대폰은 화질 높음 기능 일부 제외.
- 움직임(PR #13): 숨쉬기, 2~5초 깜빡임, 시선 이동, 손가락 동작, 어깨 가중치 보정, 가장자리 빛(rim, `RIM`). 사진 딜러는 팔이 닿을 만큼 몸을 숙이는데 이것은 `leanGain`·`leanCap`·`reachComfort`로 조절(`world.js`).
  - 알아 둘 점: 쉴 때 숙이는 정도가 `C.stand`가 정확히 0인지(아주 작은 수가 남으면 안 숙임)에 따라 달라지는 기존 동작이 있음. 비교 사진은 `ADJ='W.dealer.leanGain=0'`으로 같은 자세에서 찍음.
- 그림체(PR #11, #12): 얼굴·몸·옷 텍스처를 사진 그대로가 아니라 평평한 게임 그림체로 다시 칠함. 승호님이 고른 방향입니다.
- 실사풍(PR #14): 8번만, PC 화질 높음만. MakeHuman 몸(CC0)을 F08 뼈에 맞춘 메시를 덧입히고 원래 몸·얼굴은 숨김. 끄려면 `d8/dealer.json`의 `"real"`을 지움. 자세한 건 `tools/dealers/real/README.md`, 처음부터 다시 만드는 순서는 `tools/dealers/real/full.sh`.

### 6.2 다시 만드는 과정
단계별 설명은 [docs/dealers.md](dealers.md) "다시 만들기"에 있습니다. 요약:
1. `segm.py`, `pose.py`: 사진 구분(머리·피부·옷)과 관절
2. `shape.py`: 치마·모자 고리(`shapes/<n>.json`)
3. `bake2.cjs`: F08을 사진 자세로 구워 위치 지도
4. `project.py`: 여러 장 사진을 몸·치마·모자 텍스처로 투영
5. `hattex.py`: 모자 천결
6. `face.py`, `head.py`: 얼굴 텍스처, 머리색, 목 이음새
7. `delight.py`(사진 조명 빼기), `seam.py`(목 밑 경계)
8. `export.py`: 게임 파일로 내보내기. 이 안에서 `stylize.py`(얼굴 그림체), `neckmatch.py`(목 색), `bodysty.py`+`bodysty.json`(몸·옷 그림체), `hairtex.py`(기증 머리 색), `morph.py`+`morph3d.py`(얼굴 모양, numpy 3DDFA_V2) → `eyelid.py`(눈꺼풀), `trim.py`(산타 털)
9. 머리 모양 새로 넣기: `hairx.cjs` → `headgeo.cjs` → `shell.py` → `shell2.py`
- `dealer.sh <n>`이 2~7단계를 돌림. 대체 얼굴(`face_alt.png`)과 사진 얼굴(`face.png`) 두 벌을 같이 만듦. `export.py`가 사진 얼굴 쪽 결과를 face-pack 폴더(`PACK`)로 씀.

### 6.3 작업 폴더와 외부 자료 (클라우드에서 쓰던 그대로)
도구들은 경로가 고정되어 있습니다. 리눅스나 WSL에서 아래 경로를 그대로 만들거나, 각 스크립트 맨 위 경로 상수를 바꿔서 씁니다. `tools/dealers/setup-workspace.sh`가 아래를 만들어 줍니다.
| 경로 | 내용 | 어디서 |
|---|---|---|
| `/home/claude/holdem-night` | 이 저장소 | git clone |
| `/home/user/dz/tools` | `tools/dealers` 복사본(스크립트가 여기서 서로를 부름) | 저장소 |
| `/home/user/dz/src/Female_Adult_08` | F08 `model.fbx`·텍스처 | 저장소 `client/avatars/Female_Adult_08` |
| `/home/user/dz/src/hair/F07,F14,F15` | 기증 머리 원본(`model.fbx`, `opacity.png`) | Rocketbox 저장소 `Assets/Avatars/Adults/Female_Adult_07,14,15` (opacity 텍스처는 png로 변환) |
| `/home/user/dz/in/<n>` | 딜러 사진(`front/side/back.png`, `face.png` 사진 얼굴, `face_alt.png` 대체 얼굴), `shape.json`, `proj.json` | **프로젝트 파일에만 있음**(7절) |
| `/home/user/dz/out/<n>`, `/home/user/dz/bk/` | 중간 결과(굽기 지도, F08 얼굴 렌더 `f08_head*`, `f08_headverts.json`, `hg_*.json`, `f08_hairmask.png`, `b08/uv_body_pos.f32` 등) | 도구로 다시 만듦: `bake1.cjs head …`(f08_head), `bake1.cjs pos …`(b08 위치 지도), `headverts.cjs`, `headgeo.cjs`, `shell.py`(f08_hairmask) |
| `/home/user/dz/old/d<n>_*.jpg` | 그림체로 바꾸기 전 사진 텍스처(실사풍 굽기의 재료) | git 기록: `git show 6b80790:client/avatars/dealers/d8/head.jpg` 처럼 PR #10 시점 파일 |
| `/home/user/dz/models` | MediaPipe `pose_landmarker_full.task`, `selfie_multiclass.tflite` | Google MediaPipe 모델(Apache 2.0) 다운로드 |
| `/home/user/ext/3ddfa` (`TDDFA_DIR`) | 3DDFA_V2 코드·가중치·`configs/*.pkl` | `git clone https://github.com/cleardusk/3DDFA_V2` (MIT 코드, BFM 기반 데이터라 저장소에 넣지 않음) |
| `/home/claude/ext/mh/makehuman` | MakeHuman 1.1 데이터(`data/3dobjs/base.obj`, targets) | `https://github.com/makehumancommunity/makehuman` (자산 CC0) |
| `/home/user/br` | `puppeteer-core`와 Chrome for Testing headless shell(159.0.8154.59 에서 확인) | npm, storage.googleapis.com/chrome-for-testing-public |
- 파이썬: 3.12에 `numpy scipy pillow trimesh opencv-python`, 얼굴 점은 python3.11 + `mediapipe`(클라우드는 pip 최신판) + `opencv-python`. 리눅스에서는 `libegl1 libgles2` 필요.
- 클라우드 작업 중에만 있던 몇몇 일회용 스크립트(1번 얼굴 손으로 칠하기 `paint1/paint.py`, 옷 색 바꾸기 `recolor.py`)는 컨테이너와 함께 사라져 저장소에 없습니다. 결과물(face-pack의 `head_celeb_painted*`)만 프로젝트 파일에 있습니다.

### 6.4 화면 찍는 도구 (`tools/dealers/`)
- `motionshot.cjs`: 실제 게임을 띄워 시간을 멈추고(`W.step`) 딜러 교대·섞기·걷기를 찍음. `realshot.cjs`(실사풍 폴더)는 여기에 카메라 `OFFS`·`AT`, 자세 조정 `ADJ` 환경값을 더한 것.
- `closeshot.cjs`: 얼굴·손·어깨 가까이. `neckshot.cjs`: 목·어깨. `diag.cjs`: 지금/재질/조명 비교, `FACES=`로 얼굴 폴더 바꿈. `gameshot.cjs`, `gameplay*.cjs`: 실제 플레이 화면. `prev.cjs`: 5방향 미리보기. `paintloop.cjs`: 얼굴 텍스처를 바꿔 가며 찍기.
- 모두 `run.cjs`(헤드리스 크롬, 파일을 직접 서빙)나 게임 서버(`HN_OPEN=1`, `pingpatch.cjs`)를 씁니다.

## 7. 저장소에 넣지 않은 것 (프로젝트 파일에만 있음)
저장소가 공개라서 넣지 않았습니다. Claude 앱 프로젝트 파일의 `holdem-night/` 아래에 있으니 로컬로 직접 받아 두세요. 저장소를 비공개로 바꾸면 그때 따로 넣을 수 있습니다.
- `android-signing/`: 안드로이드 서명 키(`holdemnight-release.p12`)와 GitHub secrets에 넣을 값 파일. **절대 공개 저장소에 올리지 말 것.**
- `dealers-10/photos/<1~10>/`: 딜러 원본 사진(`front.png`, `side.png`, `back.png`, `face.png`, `face_alt.png`, 일부 `*_pose.json`, `*_seg.png`). 승호님이 말하는 "8-2 원본 정면 전신"은 8번의 `front.png`에 해당.
- `dealers-10/face-pack/d1~d10/`: 사진 얼굴 묶음(`head_celeb.jpg`, `head_celeb_s.jpg`, `morph_celeb.json`, d1은 손으로 칠한 `head_celeb_painted*` 도 있음, 사용 안 함). 집 서버 `dealer-faces/`에 그대로 복사.
- `dealers-10/*.jpg`, `dealers-10/real/*.jpg`: 각 PR의 전후 비교 사진.
- `dealer-female/`: 처음 여자 딜러(PR #3) 사진.
- 기타 작업별 폴더(`android-app`, `desktop-app`, `deck-shuffle`, `seat-button-beer`, `motion-real` 등): 그 작업의 확인 화면.
- `.task-notes/*/working-notes.md`: 작업마다 남긴 메모(이 문서의 근거).

## 8. PR 기록 (#1 ~ #14)
| PR | 내용 | 버전 | 남은 한계 |
|---|---|---|---|
| (PR 전) | 화면 분리(`client/`), 초대 링크, 웹캠 시선·표정, PC 앱, 안드로이드 앱, 자동 릴리스·버전, 집 서버·방 목록, 고정 링크(Pages), 앱으로 열기, 동작 다듬기 여러 번 | v1.0.1~v1.0.9 | 실제 폰·PC에서 앱 링크 탭으로 열기 미확인 |
| #1 | 서버 보안 강화 | | |
| #2 | 앱을 켜면 집 서버로 바로 연결(`HN_BOARD_ID` 굽기), 서버 꺼짐 안내 | v1.0.10 | 링크 미리보기에 설명 없음 |
| #3 | 딜러를 Rocketbox 여자(F08)로, Gemini 얼굴 사진 입힘 | v1.0.10 | |
| #4 | 방장 강퇴(10분 재입장 막기) | v1.0.10 | |
| #5 | 딜러 버튼 위치, 맥주 던지기(서버 3초 제한), 내 차례 불빛 끄기, 칩 목록에 나 | v1.0.11 | 실제 폰 미확인 |
| #6 | 실제 딜러 순서 섞기(워시→리플 2→박스→리플→컷), 첫 카드 약 6초 뒤 | v1.0.12 | |
| #7 | 9번·1번 자리에서 딜러 쪽 볼 때 화면 깜빡임 | v1.0.13 | |
| #8 | 딜러 10명, 무작위·10판 교대·방장 선택, 저사양 작은 텍스처, 치마 테이블 밑 자르기 | v1.0.13 | |
| #9 | 릴리스 `skip_net_check` 수동 옵션 | v1.0.13 | |
| #10 | 딜러 모습: 보조등, 기증 머리, 얼굴 모양(3DDFA), 옷 다시 굽기, 조명 빼기, 물리 피부, 눈꺼풀, 목 경계, 산타 털 | v1.0.14 | 7번 금발 정수리 밝음, 눈썹이 모자 챙에 가림 |
| #11 | 얼굴 그림체로 다시 칠하기(방향 A) | v1.0.15 | 주근깨 빠짐 |
| #12 | 몸·옷도 그림체(`bodysty.py`) | v1.0.16 | d1 털 띠 네모꼴, d2 코르셋 레이스 옅음 |
| #13 | 딜러 숨·깜빡임·시선, 손가락, 어깨, 가장자리 빛 | v1.0.17 | 위에서 보면 윗팔에 옅은 선 |
| #14 | 실사풍 8번(PC 화질 높음) | v1.0.17 | 얼굴 골격이 사진과 다름(PLAN 참고), 모공 없음, 머리는 예전 모양, 관자놀이 머리선 옅은 자국 |

### 1.1.2 플레이 점검에서 고친 것
- **보드가 다시 깔리던 것**: 카드를 다 치운 뒤(`cardsCollected`) 상태가 또 오면(딜러 교대·리바인·입장) `applyState` 가 보드를 새로 깔았음 → 쇼다운에서는 막음. 교대는 치우기가 끝난 뒤 시작(`clearTable`).
- **이름표·행동 글자**: `World.over` 장면에 따로 그려 초점 흐림을 받지 않음. 자리는 `placeOver()` (머리 위 → 가슴 앞 → 테이블 → 화면 끝). 피할 곳은 main.js 가 `world.hudSafe` 로 알려 줌.
- **시간**: `dealMs`(server.js)·`newHandSequence`(world.js)·`SHUFFLE_MS`(engine.js)는 서로 맞춰야 함. 새 딜러의 첫 판만 전체 섞기, 그다음부터 `SHUFFLE_SHORT`(카드는 늘 완전 무작위).
- **검은 점**: 실사 몸에서도 도형 얼굴의 벌린 입이 다시 보이던 것 (`drawCartoonFace` 는 도형 몸만).
- **번쩍임**: 니스 레일에 램프가 비친 한 점이 빛번짐으로 터짐 → 조명을 받는 재질 밝기 상한 6 (`graphics.js`, `opaque_fragment`).
- **1인칭 팔**은 어깨까지 그림(`fpUpper`), **키커**는 `showdownLabels`, **리바인 창**은 서버의 `rebuyIn` 뒤에.
- **2번 딜러 윗옷**: 작은 화면에서 살색으로 보여 진한 분홍(`#cb5a88`)으로 바꿈. `tools/dealers/real/topcolor.py` 로 `skin.jpg`·`skin_s.jpg` 의 윗옷 칸만 고침 → 2번을 다시 구우면 이 단계도 다시.
- **딜러 가슴 모양**(10명): 키우기 전 기본 여성 몸(MakeHuman 기본 몸)의 크기·모양·높이로 되돌림. 크게 키우거나 물방울·물풍선 모양으로 바꿔 봤지만 어느 각도에서든 어색해 승호님이 되돌리기로 정함 → 다시 키우지 말 것. `body.bin`·`hair.bin` 의 점만 옮긴 것이라 다시 구우면 사라짐 → `revert.py`, 이어서 8번 `seam8.py`(허리 이음)·2·3·7·8번 `neck.py`(목둘레에 번진 옷 색)·5번 `hound.py`(재킷 옆판 무늬), 마지막에 `npm run slim`. 도구는 PC `딜러작업/12_가슴모양`.
- **아래팔 비틀림**: 뼈가 하나라 팔꿈치에서 통째로 돌던 것을, 덜 비틀린 뼈 둘을 더 두고 팔꿈치→손목으로 서서히 (`addForeTwist`, `avatar.js`. 딜러 실사 몸만).
- **폰·화질 낮음 머리카락**: 한 화소보다 가는 가닥은 셰이더에서 한 화소 남짓으로 넓혀 이어 그림 (`hairSides`·`strandHair`). 폰(lite)은 마지막 화면 처리에서 가장자리를 다듬음 (`smoothEdge`, `graphics.js`).
- **'차례' 손짓**(`onTurnSeat`): 옆자리를 가리킬 때 손목이 가슴 속에 들어가던 것 → 몸에서 떨어진 앞쪽·조금 위로.

## 9. 승호님이 정한 것과 일하는 방식
- 한국어로, 쉬운 말로 보고. 결과 먼저.
- **main 합치기와 릴리스는 승호님이 말할 때만**("합쳐", "main에 올려" 등). 그 전에는 브랜치 + PR까지. 여러 개를 합칠 때 릴리스는 마지막에 한 번.
- 저장소는 공개: 연예인 얼굴·원본 사진·서명 키·토큰은 넣지 않음.
- 딜러 방향: 그림체(방향 A)가 기본. 실사풍은 시험이고 **PC 화질 높음에서만**, 저사양·휴대폰 성능은 지킴.
- 피부 속 산란(SSS)이나 한 올 머리카락처럼 무거운 기능은 넣지 않기로 함(PR #13 요청).
- 집 서버는 클라우드(Oracle/VPS) 대신 집 PC로 정함.
- 바뀐 걸 보여 줄 때는 같은 조건의 전후 사진을 붙임.
- 개발용 부품은 작업 컴퓨터에 설치해도 된다고 했음(승호님 PC 설정을 바꾸는 건 따로 물어봄).

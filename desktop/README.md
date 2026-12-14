# Hold'em Night PC 앱

방장이 쓰는 윈도·맥 앱이에요. 앱을 켜면 이렇게 돼요.

1. 게임 서버가 이 PC에서 켜져요 (3000번 포트, 쓰고 있으면 빈 포트).
2. Cloudflare 무료 터널(cloudflared)로 `https://….trycloudflare.com` 인터넷 링크가 열려요. 계정도 설정도 필요 없어요.
3. 같은 와이파이용 주소(`http://192.168.x.x:3000`)도 같이 찾아요.
4. 창에 바로 게임 로비가 뜨고, 방을 만들면 초대 링크와 QR이 인터넷 링크로 나와요.
5. 앱을 끄면 서버와 터널도 같이 꺼져요. 다른 기기가 접속해 있으면 한 번 물어봐요.

친구들은 링크나 QR을 폰·태블릿·PC 브라우저로 열면 돼요. 폰에서 "홈 화면에 추가"를 하면 전체 화면 앱처럼 열려요.

## 알아 둘 점

- **인터넷 링크는 앱을 켤 때마다 바뀌어요.** 무료 터널이라 주소가 매번 새로 나와요. 그래서 친구 폰의 홈 화면 아이콘은 그날 게임에만 쓸 수 있고, 다음에는 새 링크로 다시 들어오면 돼요.
- 무료 터널은 Cloudflare가 보장하는 서비스가 아니에요. 잠깐 끊기면 앱이 알아서 다시 열고, 못 열면 로비에 "다시 시도" 버튼이 나와요. 그동안 같은 와이파이 친구들은 계속 할 수 있어요.
- **윈도**: 서명하지 않은 앱이라 처음 설치할 때 "Windows의 PC 보호" 창이 떠요. "추가 정보 → 실행"을 누르면 돼요. 처음 켤 때 방화벽 창이 뜨면 "개인 네트워크"를 허용해야 같은 와이파이 친구들이 들어올 수 있어요 (인터넷 링크는 허용하지 않아도 돼요).
- **맥**: 애플 개발자 서명이 없어서 처음 열 때 "확인되지 않은 개발자" 창이 떠요. 앱을 오른쪽 클릭 → 열기 를 하거나, 시스템 설정 → 개인정보 보호 및 보안 에서 "그래도 열기"를 누르면 돼요. 카메라(시선 추적)를 처음 켤 때 허용 창이 떠요.
- 카메라 영상은 이 PC 안에서만 쓰고 어디로도 보내지 않아요. 앱은 카메라만 허용하고 마이크는 막아 둬요.
- 기록 파일: 메뉴 게임 → 기록 폴더 열기 (`holdem-night.log`).

## 설치 파일 만들기

main 에 합칠 때마다 GitHub 가 설치 파일을 만들어 저장소의 **Releases → 최신 설치 파일** 에 올려요 (`.github/workflows/release.yml`). 보통은 거기서 받으면 돼요.

다른 브랜치를 시험할 때는 GitHub Actions 를 써요. `desktop-app` 브랜치에 올리거나 Actions 탭에서 "PC 앱 설치 파일"을 실행하면, 윈도·맥 컴퓨터에서 설치 파일을 만들고 진짜 인터넷 링크까지 켜 보는 확인을 해요. 결과의 Artifacts 에서 받으면 돼요.

내 컴퓨터에서 만들 때:

```bash
npm ci
npm run dist:win   # 윈도에서: dist/app/HoldemNight-1.0.0-win-x64.exe
npm run dist:mac   # 맥에서:   dist/app/HoldemNight-1.0.0-mac-arm64.dmg, …-mac-x64.dmg
```

`dist:*` 는 먼저 `desktop/scripts/fetch-cloudflared.cjs` 로 Cloudflare 공식 cloudflared(Apache-2.0)를 받아 sha256을 확인하고 설치 파일에 넣어요. 버전은 그 파일의 `VERSION` 에서 바꿔요.

개발 중에는 `npm run app` 으로 바로 켤 수 있어요. cloudflared 는 `desktop/bin/<os>-<arch>/` → 맥 Homebrew → PATH 순서로 찾고, `HN_CLOUDFLARED` 로 직접 지정할 수도 있어요.

## 구조

| 파일 | 하는 일 |
|---|---|
| `desktop/main.cjs` | 앱 시작: 서버를 별도 프로세스로 켜고, 터널을 열고, 창을 띄움. 권한(카메라만), 다른 사이트는 기본 브라우저로, 종료 처리 |
| `desktop/tunnel-manager.cjs` | cloudflared 실행·주소 읽기·실제 접속 확인·끊기면 다시 열기 |
| `server.js` (끝부분) | 앱과 주고받기: 터널 상태를 이 PC 화면에만 알림, 다른 기기 접속 수, 앱이 갑자기 죽으면 서버·터널도 끔 |
| `client/manifest.webmanifest` | 폰·태블릿 홈 화면 추가 |
| `desktop/scripts/smoke.cjs` | 진짜 cloudflared + 설치된 앱으로 확인 (Actions 에서 실행) |
| `test/desktop.js` | `npm test` 에 들어가는 PC 앱 테스트 (가짜 cloudflared 사용) |

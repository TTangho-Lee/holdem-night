// 이 화면이 접속할 게임 서버 주소.
// 비워 두면 화면을 보내 준 서버(지금 주소창의 사이트)에 접속합니다. 웹에서 할 때는 비워 두세요.
// 앱(Electron·Capacitor)에 화면을 넣을 때는 방장 서버 주소를 넣거나(npm run build:client -- --server https://...),
// 앱이 이 파일보다 먼저 window.HN_SERVER_URL 을 정해 두면 됩니다.
window.HN_SERVER_URL = window.HN_SERVER_URL || '';

// 서버 주소와 방 주소 처리
// - 웹(서버가 화면을 보내 줌): 같은 사이트에 접속, 방 주소는 /r/ABCD
// - 앱(화면을 앱에 넣고 방장 서버에 접속): window.HN_SERVER_URL 서버에 접속, 앱 안 방 주소는 ?room=ABCD
//   (앱은 file:// 이나 capacitor://localhost 에서 열리므로 /r/ABCD 경로가 없음)

function cleanServerUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.origin; // 경로·쿼리는 버림 (socket.io 기본 경로 /socket.io/ 사용)
  } catch (e) { return ''; }
}

export const SERVER_URL = cleanServerUrl(window.HN_SERVER_URL);
// 따로 지정한 서버가 화면을 보내 준 바로 그 서버면 웹과 똑같이 동작
export const REMOTE = !!SERVER_URL && SERVER_URL !== location.origin;

// 접속할 때 화면의 규격 번호를 보냄 → 서버와 다르면 서버가 거절하고 화면이 업데이트 안내
export function connect(auth) {
  return REMOTE ? io(SERVER_URL, { auth }) : io({ auth });
}

// 게임 서버의 웹 주소 (초대 링크의 앞부분. 받은 사람은 브라우저로 바로 들어올 수 있음)
export const SERVER_ORIGIN = REMOTE ? SERVER_URL : location.origin;
export function inviteUrl(code) {
  return SERVER_ORIGIN + '/r/' + code;
}

// 이 화면이 같은 PC에서만 열리는 주소인지 (localhost 로 연 방장)
export function isLoopbackPage() {
  return !REMOTE && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(location.hostname);
}

// 로비 주소 (방에서 완전히 나갈 때 새로 불러오기용)
export function lobbyUrl(quality) {
  return REMOTE ? appUrl(null, quality) : '/' + quality;
}

export function roomFromLocation() {
  const m = REMOTE ? null : location.pathname.match(/^\/r\/([A-Za-z0-9]{4})/);
  const c = (m && m[1]) || new URLSearchParams(location.search).get('room');
  return c && /^[A-Za-z0-9]{4}$/.test(c) ? c.toUpperCase() : null;
}

// quality: '' 또는 '?q=low' 같은 문자열 (화질 설정 유지)
function appUrl(code, quality) {
  const u = new URL(location.href);
  u.search = quality || '';
  u.hash = '';
  if (code) u.searchParams.set('room', code);
  return u.toString();
}

export function goToRoom(code, quality) {
  location.href = REMOTE ? appUrl(code, quality) : '/r/' + code + quality;
}

// 주소창만 바꿈 (새로고침해도 같은 방으로)
export function showRoom(code, quality) {
  if (REMOTE) {
    const u = appUrl(code, quality);
    if (u !== location.href) history.replaceState(null, '', u);
  } else if (location.pathname !== '/r/' + code) {
    history.replaceState(null, '', '/r/' + code + quality);
  }
}

export function showLobby(quality) {
  history.replaceState(null, '', REMOTE ? appUrl(null, quality) : '/' + quality);
}

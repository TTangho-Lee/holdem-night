// 초대 링크 만들기·읽기·검사 (배포계획서 3장·6장)
// 웹 초대 링크:   https://서버/r/ABCD#v=1&token=<초대 토큰>
// 앱용 고정 주소: https://초대도메인/join#v=1&server=<방장 서버 주소>&room=ABCD&token=<초대 토큰>
// 토큰은 주소의 # 뒤(fragment)에 둠 → 브라우저가 서버에 요청할 때 보내지 않아 접속 기록에 남지 않음
// 이 파일은 화면 요소를 쓰지 않음 (test/invite.js 가 그대로 불러 시험)

export const LINK_VERSION = 1;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const ROOM_RE = /^[A-Z0-9]{4}$/;
const MAX_LEN = 600;

export function makeInviteLink(base, code, token) {
  return `${base}/r/${code}#v=${LINK_VERSION}&token=${encodeURIComponent(token)}`;
}

// 링크의 서버 주소 허용 규칙: https, 정확히 <이름>.trycloudflare.com, 포트·아이디·경로·쿼리 없음.
// 그 밖에 지금 화면의 서버(self)와 앱에 넣어 둔 서버(extra)는 그대로 허용.
// 끝이 trycloudflare.com 인지 문자열로만 보지 않고 URL 로 풀어 호스트 전체를 확인 (trycloudflare.com.attacker.example 차단)
export function allowedServer(s, { self = '', extra = [] } = {}) {
  if (typeof s !== 'string' || !s || s.length > 200) return null;
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  const origin = u.origin;
  const clean = !u.username && !u.password && (u.pathname === '/' || u.pathname === '') && !u.search && !u.hash;
  if (!clean) return null;
  if ([self, ...extra].filter(Boolean).includes(origin)) return origin;
  if (u.protocol !== 'https:' || u.port) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com$/.test(u.hostname)) return null;
  return origin;
}

// 링크나 주소의 # 뒤를 읽음. 결과: { ok:true, room, token, server } 또는 { ok:false, error }
// error: 'bad'(잘못된 링크) | 'version'(지원하지 않는 링크 규격) | 'server'(허용되지 않은 서버 주소)
// server: 링크가 다른 서버를 가리키면 그 주소, 지금 서버면 ''
export function parseInvite(input, { self = '', extra = [], room: roomHint = null } = {}) {
  const s = String(input || '').trim();
  if (!s || s.length > MAX_LEN) return { ok: false, error: 'bad' };
  let hash = s, path = '';
  if (/^[a-z]+:\/\//i.test(s)) {
    let u; try { u = new URL(s); } catch (e) { return { ok: false, error: 'bad' }; }
    hash = u.hash; path = u.pathname;
    if (!roomHint) { const m = path.match(/^\/r\/([A-Za-z0-9]{4})\/?$/); if (m) roomHint = m[1]; }
    // 웹 링크(/r/ABCD)는 그 링크의 사이트가 곧 서버
    if (/^\/r\//.test(path) && u.origin !== self) {
      const srv = allowedServer(u.origin, { self, extra });
      if (!srv) return { ok: false, error: 'server' };
      const r = parseInvite(u.hash, { self, extra, room: roomHint });
      if (r.ok && !r.server) r.server = srv;
      return r;
    }
  }
  hash = hash.replace(/^#/, '');
  if (!hash) return { ok: false, error: 'bad' };
  let p;
  try { p = new URLSearchParams(hash); } catch (e) { return { ok: false, error: 'bad' }; }
  const v = p.get('v');
  if (v !== String(LINK_VERSION)) return { ok: false, error: v && /^\d+$/.test(v) ? 'version' : 'bad' };
  const token = p.get('token') || '';
  const room = String(p.get('room') || roomHint || '').toUpperCase();
  if (!TOKEN_RE.test(token) || !ROOM_RE.test(room)) return { ok: false, error: 'bad' };
  let server = '';
  if (p.has('server')) {
    server = allowedServer(p.get('server'), { self, extra });
    if (!server) return { ok: false, error: 'server' };
    if (server === self) server = '';
  }
  return { ok: true, room, token, server };
}

// 화면에 보일 서버 이름 (주소 그대로가 아니라 호스트만)
export function serverLabel(origin) {
  try { return new URL(origin).host; } catch (e) { return ''; }
}

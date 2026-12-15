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

// ---------- 같은 와이파이 주소 · 집 PC 서버의 주소 알림판 (안드로이드 앱 시작 화면과 PC 앱 로비가 같이 씀) ----------
const LAN_RE = /^http:\/\/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/;

// 내부 네트워크 주소(10.x, 172.16~31.x, 192.168.x)의 http 이면 true
export function isLanOrigin(origin) {
  const m = LAN_RE.exec(String(origin || ''));
  if (!m) return false;
  const o = m.slice(1, 5).map(Number);
  if (o.some(n => n > 255) || (m[5] && +m[5] > 65535)) return false;
  return o[0] === 10 || (o[0] === 192 && o[1] === 168) || (o[0] === 172 && o[1] >= 16 && o[1] <= 31);
}

// 집 PC 서버의 주소 알림판: https://gist.github.com/<아이디>/<번호> (번호는 16진수)
const BOARD_RE = /^https:\/\/gist\.github\.com\/(?:[A-Za-z0-9-]{1,39}\/)?([0-9a-f]{20,40})\/?$/;
// 고정 링크 (GitHub Pages, pages/ 폴더): https://ttangho-lee.github.io/holdem-night/  ← 번호 없는 링크 하나
//   열면 집 서버의 주소 알림판에서 지금 서버 주소를 읽어 그 로비로 넘겨 줌 (알림판 번호는 페이지의 board.json 에 미리 넣어 둠)
//   방 초대 링크는 그 뒤에 방 번호: https://ttangho-lee.github.io/holdem-night/?r=ABCD#v=1&token=<초대 토큰>
//   예전 모양(# 뒤에 알림판 번호)도 그대로 받음
export const PAGES_HOME = 'https://ttangho-lee.github.io/holdem-night/';
const PAGES_RE = /^https:\/\/[a-z0-9-]{1,39}\.github\.io\/[A-Za-z0-9._-]{1,100}\/?(?:index\.html)?#(?:b=)?([0-9a-f]{20,40})$/i;
export function boardId(url) {
  const s = String(url || '');
  const p = PAGES_RE.exec(s);
  if (p) return p[1].toLowerCase();
  const m = BOARD_RE.exec(s.split('#')[0]);
  return m ? m[1] : null;
}
// 번호 없는 고정 링크(또는 그 방 링크)인지: 결과 { base, room } 또는 null. base 는 페이지 주소(끝 /), room 은 ?r= 의 방 번호
export function pagesLink(url) {
  let u; try { u = new URL(String(url || '').trim()); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  if (!/^[a-z0-9-]{1,39}\.github\.io$/.test(u.hostname)) return null;
  const m = /^\/([A-Za-z0-9._-]{1,100})\/?(?:index\.html)?$/.exec(u.pathname);
  if (!m) return null;
  const q = new URLSearchParams(u.search);
  if ([...q.keys()].some(k => k !== 'r')) return null;
  const r = q.get('r');
  if (r !== null && !/^[A-Za-z0-9]{4}$/.test(r)) return null;
  if (boardId(u.origin + u.pathname + u.hash)) return null; // 예전 모양(# 뒤 알림판 번호)은 boardId 로
  return { base: `${u.origin}/${m[1]}/`, room: r ? r.toUpperCase() : null };
}
// 방 초대 링크를 고정 링크 모양으로: 기본 링크 + ?r=방번호 (+ # 뒤 초대 토큰)
export function fixedRoomLink(base, code, token) {
  return `${base}?r=${code}` + (token ? `#v=${LINK_VERSION}&token=${encodeURIComponent(token)}` : '');
}
// 고정 링크 페이지에 넣어 둔 알림판 번호 (board.json: { "board": "<번호>" })
export const pagesBoardFile = base => `${base}board.json`;
export function boardFromPages(json) {
  const id = json && typeof json === 'object' && typeof json.board === 'string' ? json.board.trim().toLowerCase() : '';
  return /^[0-9a-f]{20,40}$/.test(id) ? id : null;
}
export const boardApi = id => /^[0-9a-f]{20,40}$/.test(id) ? `https://api.github.com/gists/${id}` : null;

// 알림판(Gist API 응답)에서 지금 서버 주소를 꺼냄. 터널 주소나 같은 와이파이 주소만 받음 (알림판을 누가 고쳐도 다른 사이트로는 안 감)
export function serverFromBoard(gist) {
  const files = gist && typeof gist === 'object' && gist.files && typeof gist.files === 'object' ? Object.values(gist.files) : [];
  for (const f of files) {
    const text = f && typeof f.content === 'string' ? f.content.slice(0, 20000) : '';
    const all = [...text.matchAll(/<!--\s*hn-server:\s*(\S+)\s*-->/g)];
    const m = all[all.length - 1];
    if (!m) continue;
    let origin; try { origin = new URL(m[1]).origin; } catch (e) { continue; }
    const srv = allowedServer(m[1], { self: '', extra: isLanOrigin(origin) ? [origin] : [] });
    if (srv) return srv;
  }
  return null;
}

// PC 앱의 '집 서버로 들어가기': 넣은 글 → 들어갈 서버 주소 (알림판이면 지금 주소를 읽어 옴). 결과 { url } 또는 { error }
export async function resolveHome(text, fetchJson) {
  const v = String(text || '').trim();
  const m = v.match(/https?:\/\/[^\s"'<>]+/i);
  if (!m) return { error: 'bad' };
  const link = m[0].replace(/[)\]}.,!?。]+$/, '');
  let id = boardId(link);
  const pg = id ? null : pagesLink(link);
  if (pg) {
    // 번호 없는 고정 링크: 페이지에 넣어 둔 알림판 번호를 먼저 읽음
    try { id = boardFromPages(await fetchJson(pagesBoardFile(pg.base))); } catch (e) { return { error: 'pages' }; }
    if (!id) return { error: 'pages' };
  }
  if (id) {
    let gist;
    try { gist = await fetchJson(boardApi(id)); } catch (e) { return { error: 'board' }; }
    const srv = serverFromBoard(gist);
    return srv ? { url: srv } : { error: 'noServer' };
  }
  let u; try { u = new URL(m[0].replace(/\/+$/, '')); } catch (e) { return { error: 'bad' }; }
  const origin = u.origin;
  if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return { error: 'bad' };
  if (isLanOrigin(origin)) return { url: origin };
  if (allowedServer(origin) || (u.protocol === 'https:' && !u.port && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(u.hostname))) return { url: origin };
  return { error: 'bad' };
}

// 앱을 켜자마자 들어갈 집 서버 (따로 넣은 주소가 없을 때): 고정 링크 페이지(board.json)의 알림판 번호를 먼저 읽고,
// 못 읽으면 앱을 만들 때 넣어 둔 번호(home-config.js 의 HOME_BOARD)를 씀. 그 알림판에서 지금 서버 주소를 읽음
// 결과 { url } 또는 { error }: 'unset'(어느 쪽도 번호가 없음 → 조용히 이 기기 화면) · 'board'(못 읽음) · 'noServer'(알림판에 주소 없음)
export async function resolveBuiltinHome(baked, fetchJson) {
  let id = null, netFail = false;
  try { id = boardFromPages(await fetchJson(pagesBoardFile(PAGES_HOME))); }
  catch (e) { netFail = !/^404$/.test(String((e && (e.status || e.message)) || '')); }
  const b = String(baked || '').trim().toLowerCase();
  if (!id && /^[0-9a-f]{20,40}$/.test(b)) id = b;
  if (!id) return { error: netFail ? 'board' : 'unset' };
  let gist;
  try { gist = await fetchJson(boardApi(id)); } catch (e) { return { error: 'board' }; }
  const srv = serverFromBoard(gist);
  return srv ? { url: srv } : { error: 'noServer' };
}

// PC 앱이 앱 주소(holdemnight://open?u=<링크>)로 받은 링크 → 들어갈 서버와 방 (고정 링크 페이지의 "PC 앱으로 열기")
// 고정 링크·알림판·서버 주소는 resolveHome 과 같은 규칙, 초대 링크(서버/r/ABCD#…)는 초대 규칙(parseInvite)
// 결과 { url, room, token } (방이 없으면 room '') · { local: 이 서버(self)의 방 주소 } · { error }
export async function resolveAppLink(link, fetchJson, { self = '' } = {}) {
  let u; try { u = new URL(String(link || '').trim()); } catch (e) { return { error: 'bad' }; }
  const pg = pagesLink(u.href);
  if (!pg && /^\/r\//.test(u.pathname)) {
    const r = parseInvite(u.href, { self });
    if (!r.ok) return { error: 'invite' };
    return r.server ? { url: r.server, room: r.room, token: r.token } : { local: makeInviteLink(self, r.room, r.token) };
  }
  const h = await resolveHome(u.href, fetchJson);
  if (h.error) return h;
  let room = '', token = '';
  if (pg && pg.room) {
    room = pg.room;
    const inv = u.hash.length > 1 ? parseInvite(u.hash, { room }) : null;
    token = inv && inv.ok ? inv.token : '';
  }
  return { url: h.url, room, token };
}

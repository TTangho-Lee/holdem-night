// 고정 링크 페이지 (GitHub Pages): https://ttangho-lee.github.io/holdem-night/  (링크 하나)
//   방 초대 링크: https://ttangho-lee.github.io/holdem-night/?r=ABCD#v=1&token=<초대 토큰>
// 0) 안드로이드·PC(윈도·맥)에서는 먼저 "앱으로 열기 / 웹으로 계속" 을 고르게 함 (아이폰 등 앱이 없는 곳은 바로 웹으로)
//    앱: holdemnight://open?u=<이 링크> 로 홀덤 나잇 앱을 부름 → 앱이 같은 알림판을 읽어 집 서버 로비(방 링크면 그 방)로 들어감
//        안드로이드는 intent:// 주소라 앱이 없으면 브라우저가 이 페이지(?app=no)로 돌아옴 → 설치 파일 안내와 웹으로 계속
// 1) (웹) 이 페이지의 board.json 에 넣어 둔 알림판 번호로 주소 알림판(GitHub Gist)을 읽어 집 서버의 지금 주소를 알고
//    (예전 모양 #<알림판 번호> 링크면 그 번호를 씀)
// 2) 그 서버가 살아 있는지 확인한 뒤 (서버의 작은 그림 하나를 불러 봄)
// 3) 살아 있으면 그 서버 로비로, 방 링크면 그 방으로 넘겨 줌. 꺼져 있으면 안내를 보여 주고, 창을 열어 두면 켜지는 대로 알아서 넘어감
// 알림판을 읽고 주소를 검사하는 규칙은 앱과 같은 invite.js 를 그대로 씀 (터널 주소·같은 와이파이 주소만, 다른 사이트로는 안 넘김)
import { boardApi, serverFromBoard, isLanOrigin, parseInvite, makeInviteLink, boardFromPages, PAGES_HOME } from './invite.js';

const $ = s => document.querySelector(s);
const T = {
  warmMs: 90000,      // 막 켜진 터널은 주소가 퍼질 때까지 1분 넘게 걸리기도 함 → 이 동안은 '연결 중'으로 봄
  pingMs: 10000,      // 서버 확인 한 번 기다리는 시간
  pingEvery: 8000,    // 연결 중일 때 다시 확인하는 간격
  offEvery: 30000,    // 꺼져 있을 때 다시 확인하는 간격
  boardEvery: 90000,  // 알림판 다시 읽는 간격 (GitHub는 로그인 없이 한 시간에 60번까지)
  limitMs: 60000,     // GitHub가 잠시 막았을 때 기다리는 시간
  giveUpMs: 30 * 60000, // 이만큼 지나면 저절로 확인하기를 멈춤 (다시 확인 버튼은 그대로)
  ...(window.__HN_PAGES_TEST || {}),
};

const ui = {
  set(msg, sub = '', { spin = true, again = false, help = false, bad = false, pick = false } = {}) {
    $('#msg').textContent = msg;
    $('#msg').classList.toggle('bad', bad);
    $('#sub').innerHTML = sub;
    $('#spin').classList.toggle('hidden', !spin);
    $('#pick').classList.toggle('hidden', !pick);
    $('#acts').classList.toggle('hidden', !again);
    $('#help').classList.toggle('hidden', !help);
    document.body.dataset.state = msg;
  },
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const host = u => { try { return new URL(u).host; } catch (e) { return ''; } };

// 예전 모양 링크: # 뒤의 알림판 번호 (#번호 또는 #b=번호)
function idFromHash() {
  const h = location.hash.replace(/^#/, '').replace(/^b=/, '').trim().toLowerCase();
  return /^[0-9a-f]{20,40}$/.test(h) ? h : null;
}
// 이 페이지에 넣어 둔 알림판 번호 (board.json). 결과 { id } 또는 { error: 'unset' | 'net' }
async function idFromPage() {
  try {
    const res = await fetch('board.json', { cache: 'no-store', credentials: 'omit' });
    if (res.status === 404) return { error: 'unset' };
    if (!res.ok) return { error: 'net' };
    const id = boardFromPages(await res.json());
    return id ? { id } : { error: 'unset' };
  } catch (e) { return { error: 'net' }; }
}
// 방 링크(?r=ABCD, # 뒤 초대 토큰)면 { room, token }. 방 번호가 이상하면 { bad: true }
function roomFromUrl() {
  const r = new URLSearchParams(location.search).get('r');
  if (r === null) return null;
  if (!/^[A-Za-z0-9]{4}$/.test(r)) return { bad: true };
  const room = r.toUpperCase();
  const inv = location.hash.length > 1 ? parseInvite(location.hash, { room }) : null;
  return { room, token: inv && inv.ok ? inv.token : '' };
}
// 넘어갈 곳: 서버 로비, 또는 그 서버의 방 주소 (토큰은 # 뒤 그대로)
const target = (srv, room) => !room ? srv + '/' : room.token ? makeInviteLink(srv, room.room, room.token) : `${srv}/r/${room.room}`;

async function readBoard(id) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(boardApi(id), { signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 404) return { error: 'gone' };
    if (res.status === 403 || res.status === 429) return { error: 'limit' };
    if (!res.ok) return { error: 'net' };
    const srv = serverFromBoard(await res.json());
    return srv ? { server: srv } : { error: 'empty' };
  } catch (e) {
    return { error: 'net' };
  } finally { clearTimeout(t); }
}

// 서버가 살아 있는지: 서버의 아이콘 그림을 불러 봄. 꺼진 터널은 Cloudflare 오류 페이지(그림 아님)나 주소 없음 → 실패
function ping(srv) {
  return new Promise(resolve => {
    const img = new Image();
    const done = ok => { clearTimeout(t); img.onload = img.onerror = null; resolve(ok); };
    const t = setTimeout(() => { img.src = ''; done(false); }, T.pingMs);
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.referrerPolicy = 'no-referrer';
    img.src = `${srv}/icons/icon-192.png?hn=${Date.now()}`;
  });
}

const BOARD_ERR = {
  gone: ['주소 알림판을 찾을 수 없어요', '방장이 알림판을 새로 만들었을 수 있어요. 방장에게 새 고정 링크를 받아 주세요'],
  limit: ['GitHub에 너무 자주 물어봐서 잠시 막혔어요', '1분쯤 뒤에 알아서 다시 확인할게요'],
  net: ['주소 알림판을 읽지 못했어요', '인터넷 연결을 확인해 주세요. 잠시 뒤 알아서 다시 확인할게요'],
  empty: ['알림판에 아직 서버 주소가 없어요', '방장 PC에서 홀덤 나잇 서버가 한 번도 켜지지 않았어요. 켜지는 대로 알아서 들어가요'],
};

let run = 0; // 다시 시작하면 앞의 확인은 멈춤
async function start() {
  const me = ++run;
  const alive = () => me === run;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const room = roomFromUrl();
  if (room && room.bad) {
    ui.set('방 링크가 잘린 것 같아요', `방 번호는 영어·숫자 4자리예요. 방장에게 링크 전체를 다시 받거나, <a href="${esc(PAGES_HOME)}">로비로 들어가</a> 방 목록에서 골라 주세요`, { spin: false, bad: true });
    return;
  }
  let id = idFromHash();
  if (!id) {
    ui.set(room ? `방 ${room.room} 찾는 중…` : '집 서버 주소를 확인하고 있어요…');
    const p = await idFromPage();
    if (!alive()) return;
    if (p.error === 'unset') {
      ui.set('고정 링크가 아직 집 서버와 연결되지 않았어요', '방장이 집 서버의 알림판 번호를 이 페이지에 넣어야 해요 (안내서의 "고정 링크 연결하기")', { spin: false, bad: true });
      return;
    }
    if (p.error) {
      ui.set('페이지 설정을 읽지 못했어요', '인터넷 연결을 확인하고 <b>다시 확인</b>을 눌러 주세요', { spin: false, again: true, bad: true });
      return;
    }
    id = p.id;
  }
  const began = Date.now();
  let srv = null, boardAt = 0, tries = 0;
  if (!room) ui.set('집 서버 주소를 확인하고 있어요…');
  const where = room ? `방 ${room.room}` : '집 서버';
  while (alive()) {
    const now = Date.now();
    if (now - began > T.giveUpMs) {
      ui.set('집 서버가 아직 꺼져 있어요', '방장 PC가 켜지면 <b>다시 확인</b>을 눌러 주세요', { spin: false, again: true, help: true, bad: true });
      return;
    }
    // 알림판 읽기: 처음, 그리고 확인이 실패할 때 가끔 (새 주소가 올라왔을 수 있음)
    if (!srv || now - boardAt > T.boardEvery) {
      boardAt = now;
      const r = await readBoard(id);
      if (!alive()) return;
      if (r.error) {
        const [m, s] = BOARD_ERR[r.error] || BOARD_ERR.net;
        ui.set(m, s, { spin: r.error !== 'gone', again: true, help: r.error === 'empty', bad: true });
        if (r.error === 'gone') return;
        srv = null;
        await wait(r.error === 'limit' ? T.limitMs : T.offEvery);
        continue;
      }
      if (r.server !== srv) tries = 0;
      srv = r.server;
    }
    // 같은 와이파이 주소(http)는 이 https 페이지에서 확인할 수 없음 → 바로 넘김
    if (isLanOrigin(srv)) { go(srv, room); return; }
    if (!tries) ui.set(`${where}에 연결하는 중…`, `<b>${esc(host(srv))}</b>`);
    tries++;
    const ok = await ping(srv);
    if (!alive()) return;
    if (ok) { go(srv, room); return; }
    const warm = Date.now() - began < T.warmMs;
    if (warm) ui.set(`${where}에 연결하는 중…`, '서버가 막 켜졌으면 주소가 퍼지는 데 1분쯤 걸려요. 잠시만요');
    else ui.set('집 서버가 꺼져 있는 것 같아요', '방장 PC가 켜져 있고 홀덤 나잇이 돌고 있는지 물어봐 주세요.<br>이 창을 열어 두면 서버가 켜지는 대로 알아서 들어가요.', { again: true, help: true, bad: true });
    await wait(warm ? T.pingEvery : T.offEvery);
  }
}

// ---------- 앱으로 열기 / 웹으로 계속 ----------
export const APP_PACKAGE = 'com.holdemnight.app'; // 안드로이드 앱 (client/js/openapp.js 와 같음)
export const APP_SCHEME = 'holdemnight';          // 안드로이드 앱·PC 앱이 받는 주소 이름 (holdemnight://open?u=<링크>)
// 어느 앱을 부를 수 있는지: 'android' | 'pc'(윈도·맥) | 'web'(아이폰·아이패드·리눅스, 또는 이미 앱 안)
export function platform(ua = '', touch = 0) {
  if (/HoldemNightApp\/|HoldemNightDesktop\//.test(ua)) return 'web';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'web'; // 아이패드는 맥처럼 보이지만 손가락 화면
  if (/Windows NT|Macintosh|Mac OS X/.test(ua)) return 'pc';
  return 'web';
}
// 앱에 넘길 링크: 지금 주소에서 ?app=no 만 뺀 것 (방 링크면 ?r= 과 # 뒤 초대 토큰 그대로)
export function cleanLink(href) {
  const u = new URL(href);
  u.searchParams.delete('app');
  return u.href;
}
// 앱을 부르는 주소. 안드로이드는 앱이 없을 때 돌아올 주소(?app=no)를 같이 줌
export function appUrl(kind, link) {
  const u = `${APP_SCHEME}://open?u=${encodeURIComponent(link)}`;
  if (kind !== 'android') return u;
  const back = new URL(link); back.searchParams.set('app', 'no');
  return `intent://open?u=${encodeURIComponent(link)}#Intent;scheme=${APP_SCHEME};package=${APP_PACKAGE};S.browser_fallback_url=${encodeURIComponent(back.href)};end`;
}

// 설치 파일: 안드로이드는 누르면 바로 최신 APK 가 받아지는 고정 주소, PC 는 윈도·맥 파일이 있는 최신 설치 파일 페이지
export const APK_URL = 'https://github.com/TTangho-Lee/holdem-night/releases/latest/download/HoldemNight.apk';
export const RELEASES_URL = 'https://github.com/TTangho-Lee/holdem-night/releases/latest';
export const installUrl = kind => kind === 'android' ? APK_URL : RELEASES_URL;

let webMode = false;
function useWeb() { webMode = true; start(); }
function choose(kind, noApp) {
  const room = roomFromUrl();
  const what = room ? `방 ${room.room} 초대` : '집 서버';
  $('#getApp').href = installUrl(kind);
  $('#useApp').textContent = noApp ? '앱으로 다시 열기' : kind === 'pc' ? 'PC 앱으로 열기' : '앱으로 열기';
  if (noApp) ui.set('홀덤 나잇 앱이 없는 것 같아요', '앱을 설치하거나, 설치 없이 웹으로 바로 들어갈 수 있어요', { spin: false, pick: true });
  else ui.set('어떻게 들어갈까요?', `${what} · 앱이나 웹 중에 골라 주세요`, { spin: false, pick: true });
  $('#useApp').onclick = () => {
    const link = cleanLink(location.href);
    ui.set('홀덤 나잇 앱을 여는 중…', kind === 'pc'
      ? '브라우저가 "Hold&#39;em Night 열기"를 물어보면 열기를 눌러 주세요. 앱이 열리면 이 창은 닫아도 돼요.<br>안 열리면 PC 앱이 설치돼 있는지 확인하거나 웹으로 계속해 주세요'
      : '앱이 열리면 이 창은 닫아도 돼요. 안 열리면 웹으로 계속해 주세요', { spin: false, pick: true });
    location.href = appUrl(kind, link);
  };
  $('#useWeb').onclick = useWeb;
}

function boot() {
  const q = new URLSearchParams(location.search);
  const noApp = q.get('app') === 'no';
  if (noApp) { try { history.replaceState(null, '', cleanLink(location.href)); } catch (e) {} } // 복사·새로 고침 때 깨끗한 링크
  const kind = platform(typeof navigator === 'object' && navigator.userAgent || '', typeof navigator === 'object' && navigator.maxTouchPoints || 0);
  const room = roomFromUrl();
  if (kind === 'web' || (room && room.bad)) { useWeb(); return; }
  choose(kind, noApp);
}

function go(srv, room) {
  ui.set(room ? `방 ${room.room}에 들어가는 중…` : '들어가는 중…', `<b>${esc(host(srv))}</b>`);
  run++; // 더 확인하지 않음
  location.replace(target(srv, room));
}

$('#again').onclick = () => start();
$('#copy').onclick = () => {
  const u = location.href;
  (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(
    () => { $('#copy').textContent = '복사했어요'; },
    () => { $('#copy').textContent = u; });
};
window.addEventListener('hashchange', () => { if (webMode) start(); });
boot();

export { idFromHash }; // 시험용

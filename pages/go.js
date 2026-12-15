// 고정 링크 페이지 (GitHub Pages): https://ttangho-lee.github.io/holdem-night/#<알림판 번호>
// 1) 주소 알림판(GitHub 비밀 Gist)에서 집 서버의 지금 주소를 읽고
// 2) 그 서버가 살아 있는지 확인한 뒤 (서버의 작은 그림 하나를 불러 봄)
// 3) 살아 있으면 그 서버 로비로 넘겨 줌. 꺼져 있으면 안내를 보여 주고, 창을 열어 두면 켜지는 대로 알아서 넘어감
// 알림판을 읽고 주소를 검사하는 규칙은 앱과 같은 invite.js 를 그대로 씀 (터널 주소·같은 와이파이 주소만, 다른 사이트로는 안 넘김)
import { boardId, boardApi, serverFromBoard, isLanOrigin, PAGES_HOME } from './invite.js';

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
  set(msg, sub = '', { spin = true, again = false, help = false, bad = false } = {}) {
    $('#msg').textContent = msg;
    $('#msg').classList.toggle('bad', bad);
    $('#sub').innerHTML = sub;
    $('#spin').classList.toggle('hidden', !spin);
    $('#acts').classList.toggle('hidden', !again);
    $('#help').classList.toggle('hidden', !help);
    document.body.dataset.state = msg;
  },
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const host = u => { try { return new URL(u).host; } catch (e) { return ''; } };

// # 뒤의 알림판 번호 (#번호 또는 #b=번호)
function idFromHash() {
  const h = location.hash.replace(/^#/, '').replace(/^b=/, '').trim().toLowerCase();
  return /^[0-9a-f]{20,40}$/.test(h) ? h : null;
}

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
  const id = idFromHash();
  if (!id) {
    ui.set('링크 끝부분이 잘린 것 같아요', `방장에게 고정 링크 전체(<b>${esc(PAGES_HOME.replace(/^https:\/\//, ''))}#…</b> 처럼 # 뒤까지)를 다시 받아 주세요`, { spin: false, bad: true });
    return;
  }
  const began = Date.now();
  let srv = null, boardAt = 0, tries = 0;
  ui.set('집 서버 주소를 확인하고 있어요…');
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
    if (isLanOrigin(srv)) { go(srv); return; }
    if (!tries) ui.set('집 서버에 연결하는 중…', `<b>${esc(host(srv))}</b>`);
    tries++;
    const ok = await ping(srv);
    if (!alive()) return;
    if (ok) { go(srv); return; }
    const warm = Date.now() - began < T.warmMs;
    if (warm) ui.set('집 서버에 연결하는 중…', '서버가 막 켜졌으면 주소가 퍼지는 데 1분쯤 걸려요. 잠시만요');
    else ui.set('집 서버가 꺼져 있는 것 같아요', '방장 PC가 켜져 있고 홀덤 나잇이 돌고 있는지 물어봐 주세요.<br>이 창을 열어 두면 서버가 켜지는 대로 알아서 들어가요.', { again: true, help: true, bad: true });
    await wait(warm ? T.pingEvery : T.offEvery);
  }
}

function go(srv) {
  ui.set('들어가는 중…', `<b>${esc(host(srv))}</b>`);
  run++; // 더 확인하지 않음
  location.replace(srv + '/');
}

$('#again').onclick = () => start();
$('#copy').onclick = () => {
  const u = location.href;
  (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(
    () => { $('#copy').textContent = '복사했어요'; },
    () => { $('#copy').textContent = u; });
};
window.addEventListener('hashchange', start);
start();

export { idFromHash }; // 시험용

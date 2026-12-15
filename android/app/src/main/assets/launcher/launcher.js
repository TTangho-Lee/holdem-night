// 앱 시작 화면: 초대 링크 붙여넣기 / QR 찍기 / 공유받은 링크 → 방장 서버의 게임 화면으로 이동
// 이동할 수 있는 주소는 앱(GameUrls.java)도 한 번 더 막음
import { pickLink, ERR_TEXT, boardApi, serverFromBoard, pagesLink, pagesBoardFile, boardFromPages, makeInviteLink, PAGES_HOME } from './link.js';
// 앱을 만들 때 넣어 둔 집 서버의 알림판 번호 (빌드할 때 client/js/home-config.js 를 복사해 옴. 비어 있을 수 있음)
import { HOME_BOARD } from './home-config.js';

const $ = s => document.querySelector(s);
const LAST_KEY = 'hn_last';
const LAST_MS = 12 * 3600 * 1000; // 무료 터널 주소는 게임마다 바뀌어서 오래된 건 안 보여 줌
const BOARD_KEY = 'hn_board'; // 집 PC 서버의 주소 알림판 번호, 또는 고정 링크 페이지 주소 (서버 주소가 바뀌어도 여기서 새 주소를 읽음)
// 따로 넣은 알림판이 없으면 앱에 들어 있는 집 서버를 씀: 고정 링크 페이지(PAGES_HOME)의 번호, 못 읽으면 HOME_BOARD
const BUILTIN_OK = 'hn_builtin_ok'; // 앱에 들어 있는 집 서버를 한 번이라도 읽었음 → '집 서버로 들어가기' 버튼을 늘 보여 줌
const BOARD_HOST_KEY = 'hn_board_host'; // 알림판에서 읽어 마지막으로 들어간 집 서버 (그 서버가 안 열리면 알림판을 다시 봄)
const AUTO_KEY = 'hn_auto'; // (sessionStorage) 앱을 켜자마자 집 서버로 들어가는 중 { host, until }: 막 켠 서버면 잠깐 다시 시도
const AUTO_WAIT_MS = 60000; // 막 켠 빠른 터널은 주소를 찾는 데 40초 넘게 걸리기도 함
const HEX_ID = /^[0-9a-f]{20,40}$/;
const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const ssGet = k => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } };
const ssSet = (k, v) => { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

function showErr(msg) { $('#err').textContent = msg || ''; }

function go(r) {
  if (r.kind === 'board') { try { localStorage.setItem(BOARD_KEY, r.board); } catch (e) {} showBoard(); openBoard(null, r.room ? { room: r.room, token: r.token } : null); return; }
  try { localStorage.setItem(LAST_KEY, JSON.stringify({ href: r.href, room: r.room || '', label: r.label, at: Date.now() })); } catch (e) {}
  showErr('');
  $('#goBtn').disabled = true; $('#goBtn').textContent = `${r.label} 연결 중…`;
  location.href = r.href;
}

function tryText(text, from) {
  stopAuto(); // 직접 넣은 링크가 먼저
  const r = pickLink(text);
  if (r.ok) { go(r); return true; }
  if (from !== 'scan') showErr(ERR_TEXT[r.error] || ERR_TEXT.bad);
  return false;
}

// ---------- 최근 방 ----------
function showRecent() {
  let last = null;
  try { last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch (e) {}
  if (!last || !last.href || Date.now() - last.at > LAST_MS) { $('#recent').classList.add('hidden'); return; }
  const min = Math.max(1, Math.round((Date.now() - last.at) / 60000));
  const ago = min < 60 ? `${min}분 전` : `${Math.round(min / 60)}시간 전`;
  $('#recentTxt').textContent = last.room ? `최근 방 ${last.room} · ${last.label} (${ago})` : `최근 서버 ${last.label} (${ago})`;
  $('#recentBtn').onclick = () => tryText(last.href);
  $('#recent').classList.remove('hidden');
}

// ---------- 주소 알림판 (집 PC 상시 서버) ----------
// 빠른 터널은 서버를 다시 켤 때마다 주소가 바뀜 → 집 PC 가 GitHub 알림판에 새 주소를 올리고, 앱은 들어갈 때마다 여기서 읽음
const boardOf = () => lsGet(BOARD_KEY);
const hasBuiltin = () => HEX_ID.test(HOME_BOARD) || lsGet(BUILTIN_OK) === '1';
function showBoard() {
  const saved = boardOf();
  $('#board').classList.toggle('hidden', !saved && !hasBuiltin());
  $('#boardDel').classList.toggle('hidden', !saved);
  $('#boardName').textContent = saved ? '📌 집 서버 (주소 알림판)' : '🏠 집 서버';
}
async function readBoard() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const saved = boardOf();
    let id = saved || PAGES_HOME; // 넣은 게 없으면 앱에 들어 있는 집 서버(고정 링크)
    const pg = /^https:/.test(id) ? pagesLink(id) : null;
    if (pg) {
      // 번호 없는 고정 링크: 페이지에 넣어 둔 알림판 번호(board.json)를 먼저 읽음
      let p = null;
      try { p = await fetch(pagesBoardFile(pg.base), { signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch (e) { if (saved) throw e; }
      id = p && p.ok ? boardFromPages(await p.json().catch(() => null)) : null;
      // 앱에 들어 있는 집 서버: 페이지를 못 읽으면 앱을 만들 때 넣어 둔 번호로
      if (!id && !saved && HEX_ID.test(HOME_BOARD)) id = HOME_BOARD;
      if (!id) {
        if (!saved) return { error: p ? 'none' : 'net' };
        return { error: p && !p.ok && p.status !== 404 ? 'net' : 'unset' };
      }
      if (!saved) lsSet(BUILTIN_OK, '1');
    }
    const api = boardApi(id);
    if (!api) return { error: 'none' };
    const res = await fetch(api, { signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 404) return { error: 'gone' };
    if (res.status === 403 || res.status === 429) return { error: 'limit' };
    if (!res.ok) return { error: 'net' };
    const srv = serverFromBoard(await res.json());
    return srv ? { server: srv } : { error: 'empty' };
  } catch (e) {
    return { error: 'net' };
  } finally { clearTimeout(t); }
}
const BOARD_ERR = {
  gone: '주소 알림판을 찾을 수 없어요. 집 PC 서버를 다시 설정했다면 새 알림판 링크를 넣어 주세요',
  limit: 'GitHub에 너무 자주 물어봐서 잠시 막혔어요. 조금 뒤에 다시 눌러 주세요',
  net: '주소 알림판을 읽지 못했어요. 인터넷 연결을 확인해 주세요',
  empty: '집 서버가 꺼져 있어요. 집 PC가 켜져 있고 서버가 돌고 있는지 확인해 주세요',
  none: '집 서버가 아직 정해지지 않았어요. 집 서버의 고정 링크나 서버 주소를 아래에 넣어 주세요',
  unset: '고정 링크가 아직 집 서버와 연결되지 않았어요. 방장에게 알려 주세요',
};
// 집 서버에 들어가는 중·다시 시도하는 중 안내 (그만하기를 누르면 이 화면에 머묾)
let autoTimer = 0, autoGen = 0; // autoGen: 그만하기·다른 링크로 들어가기를 누르면 올라감 → 읽는 중이던 자동 연결은 버림
function showAuto(text) {
  $('#autoTxt').textContent = text || '';
  $('#autoBox').classList.toggle('hidden', !text);
}
function stopAuto() { autoGen++; clearTimeout(autoTimer); autoTimer = 0; ssSet(AUTO_KEY, null); showAuto(''); }
const offText = label => `집 서버가 꺼져 있어요${label ? ` (${label})` : ''}. 집 PC가 켜져 있고 서버가 돌고 있는지 확인해 주세요`;
// room: 고정 링크의 방 링크였으면 { room, token } → 지금 주소의 그 방으로
// auto: 앱을 켜자마자 들어가는 중 (집 서버를 아무것도 정하지 않았으면 조용히 이 화면) · retry: 같은 주소로 다시 시도
async function openBoard(failedHost, room, { auto = false, retry = false } = {}) {
  showErr('');
  if (auto) showAuto('집 서버에 연결하는 중…');
  const gen = autoGen;
  $('#boardBtn').disabled = true; $('#boardBtn').textContent = '새 주소 확인 중…';
  const r = await readBoard();
  if (gen !== autoGen) { $('#boardBtn').disabled = false; $('#boardBtn').textContent = '집 서버로 들어가기'; showBoard(); return false; } // 기다리는 동안 그만하기·다른 링크를 누름
  $('#boardBtn').disabled = false; $('#boardBtn').textContent = '집 서버로 들어가기';
  showBoard();
  if (r.error) {
    showAuto(''); ssSet(AUTO_KEY, null);
    if (!(auto && r.error === 'none')) showErr(BOARD_ERR[r.error] || BOARD_ERR.net);
    return false;
  }
  const label = r.server.replace(/^https?:\/\//, '');
  if (failedHost && label === failedHost && !retry) { showAuto(''); showErr(offText(label)); return false; }
  lsSet(BOARD_HOST_KEY, label);
  if (auto) { const a = ssGet(AUTO_KEY); if (!a || a.host !== label) ssSet(AUTO_KEY, { host: label, until: Date.now() + AUTO_WAIT_MS }); }
  else ssSet(AUTO_KEY, null);
  const href = !room ? r.server + '/' : room.token ? makeInviteLink(r.server, room.room, room.token) : `${r.server}/r/${room.room}`;
  go({ href, room: room ? room.room : '', label });
  return true;
}
$('#boardBtn').onclick = () => { stopAuto(); openBoard(); };
$('#autoStop').onclick = stopAuto;
$('#boardDel').onclick = () => { if (confirm('이 기기에서 주소 알림판을 지울까요?')) { try { localStorage.removeItem(BOARD_KEY); } catch (e) {} showBoard(); } };

// ---------- 앱이 넘겨준 값 (#open=공유받은 글, #err=load&host=…) ----------
function readHash() {
  if (location.hash.length < 2) return;
  const p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  if (p.has('open')) { $('#linkIn').value = p.get('open'); tryText(p.get('open')); return; }
  // 링크 없이 앱을 켬 → 집 서버로 바로 (저장한 알림판, 없으면 앱에 들어 있는 집 서버)
  if (p.get('auto') === '1') { ssSet(AUTO_KEY, null); openBoard(null, null, { auto: true }); return; }
  if (p.get('err') === 'load') {
    const host = (p.get('host') || '').slice(0, 120);
    const code = parseInt(p.get('code') || '0', 10) || 0; // 터널이 오류 화면을 보냄 = 서버가 꺼짐. 0 이면 주소를 아직 못 찾음 등
    $('#goBtn').disabled = false; $('#goBtn').textContent = '들어가기';
    const a = ssGet(AUTO_KEY);
    if (a && host && a.host === host && !code && Date.now() < a.until) {
      // 앱을 켜자마자 들어가던 집 서버: 막 켠 서버는 주소를 찾는 데 시간이 걸려서 잠깐 뒤 다시
      showAuto('집 서버에 연결하는 중… (방금 켰다면 1분쯤 걸릴 수 있어요)');
      autoTimer = setTimeout(() => openBoard(host, null, { auto: true, retry: true }), 4000);
      return;
    }
    ssSet(AUTO_KEY, null);
    if (host && host === lsGet(BOARD_HOST_KEY)) {
      // 알림판으로 들어간 집 서버: 주소가 바뀌었을 수 있으니 한 번 확인해서 새 주소면 바로 들어감, 같으면 '꺼져 있어요'
      showErr(offText(host));
      openBoard(host);
      return;
    }
    showErr(`방장 서버${host ? ` (${host})` : ''}에 연결하지 못했어요. 방장 PC 앱이 켜져 있는지, 오늘 받은 링크인지 확인해 주세요`);
  }
}

// ---------- QR 찍기 ----------
let stream = null, timer = 0;
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

function stopScan() {
  clearTimeout(timer); timer = 0;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; $('#cam').srcObject = null;
  $('#scan').classList.add('hidden'); $('#home').classList.remove('hidden');
}

async function startScan() {
  stopAuto();
  showErr('');
  if (!navigator.mediaDevices?.getUserMedia || typeof window.jsQR !== 'function') { showErr('이 기기에서는 QR을 찍을 수 없어요. 링크를 붙여 넣어 주세요'); return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) {
    stream = null;
    showErr(e && e.name === 'NotAllowedError' ? '카메라를 허용해야 QR을 찍을 수 있어요. 링크를 붙여 넣어도 돼요' : '카메라를 켜지 못했어요. 링크를 붙여 넣어 주세요');
    return;
  }
  $('#home').classList.add('hidden'); $('#scan').classList.remove('hidden');
  $('#scanMsg').textContent = 'QR을 네모 안에 맞춰 주세요';
  const v = $('#cam');
  v.srcObject = stream;
  try { await v.play(); } catch (e) {}
  let lastBad = '';
  const tick = () => {
    if (!stream) return;
    if (v.videoWidth) {
      const k = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code && code.data) {
        const r = pickLink(code.data);
        if (r.ok) { stopScan(); go(r); return; }
        if (code.data !== lastBad) { lastBad = code.data; $('#scanMsg').textContent = ERR_TEXT[r.error] || ERR_TEXT.bad; }
      }
    }
    timer = setTimeout(tick, 120);
  };
  tick();
}

// 안드로이드 뒤로 가기: QR 찍는 중이면 그것만 닫음 (MainActivity 가 부름)
window.hnBack = () => { if (stream) { stopScan(); return true; } return false; };
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) stopScan(); });

$('#scanBtn').onclick = startScan;
$('#scanClose').onclick = stopScan;
$('#goBtn').onclick = () => tryText($('#linkIn').value);
$('#linkIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#goBtn').click(); } });
window.addEventListener('hashchange', readHash);
window.addEventListener('pageshow', () => { $('#goBtn').disabled = false; $('#goBtn').textContent = '들어가기'; showRecent(); showBoard(); });
const ver = (navigator.userAgent.match(/HoldemNightApp\/([\d.]+)/) || [])[1];
$('#ver').textContent = ver ? `안드로이드 앱 ${ver}` : '';
showRecent();
showBoard();
readHash();

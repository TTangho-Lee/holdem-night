// 앱 시작 화면: 초대 링크 붙여넣기 / QR 찍기 / 공유받은 링크 → 방장 서버의 게임 화면으로 이동
// 이동할 수 있는 주소는 앱(GameUrls.java)도 한 번 더 막음
import { pickLink, ERR_TEXT, boardApi, serverFromBoard, pagesLink, pagesBoardFile, boardFromPages, makeInviteLink } from './link.js';

const $ = s => document.querySelector(s);
const LAST_KEY = 'hn_last';
const LAST_MS = 12 * 3600 * 1000; // 무료 터널 주소는 게임마다 바뀌어서 오래된 건 안 보여 줌
const BOARD_KEY = 'hn_board'; // 집 PC 서버의 주소 알림판 번호, 또는 고정 링크 페이지 주소 (서버 주소가 바뀌어도 여기서 새 주소를 읽음)

function showErr(msg) { $('#err').textContent = msg || ''; }

function go(r) {
  if (r.kind === 'board') { try { localStorage.setItem(BOARD_KEY, r.board); } catch (e) {} showBoard(); openBoard(null, r.room ? { room: r.room, token: r.token } : null); return; }
  try { localStorage.setItem(LAST_KEY, JSON.stringify({ href: r.href, room: r.room || '', label: r.label, at: Date.now() })); } catch (e) {}
  showErr('');
  $('#goBtn').disabled = true; $('#goBtn').textContent = `${r.label} 연결 중…`;
  location.href = r.href;
}

function tryText(text, from) {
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
const boardOf = () => { try { return localStorage.getItem(BOARD_KEY) || ''; } catch (e) { return ''; } };
function showBoard() {
  const id = boardOf();
  $('#board').classList.toggle('hidden', !id);
}
async function readBoard() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    let id = boardOf();
    const pg = /^https:/.test(id) ? pagesLink(id) : null;
    if (pg) {
      // 번호 없는 고정 링크: 페이지에 넣어 둔 알림판 번호(board.json)를 먼저 읽음
      const p = await fetch(pagesBoardFile(pg.base), { signal: ctl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (p.status === 404) return { error: 'unset' };
      if (!p.ok) return { error: 'net' };
      id = boardFromPages(await p.json().catch(() => null));
      if (!id) return { error: 'unset' };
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
  empty: '알림판에 아직 서버 주소가 없어요. 집 PC 서버가 켜져 있는지 확인해 주세요',
  unset: '고정 링크가 아직 집 서버와 연결되지 않았어요. 방장에게 알려 주세요',
};
// room: 고정 링크의 방 링크였으면 { room, token } → 지금 주소의 그 방으로
async function openBoard(failedHost, room) {
  showErr('');
  $('#boardBtn').disabled = true; $('#boardBtn').textContent = '새 주소 확인 중…';
  const r = await readBoard();
  $('#boardBtn').disabled = false; $('#boardBtn').textContent = '집 서버로 들어가기';
  if (r.error) { showErr(BOARD_ERR[r.error] || BOARD_ERR.net); return false; }
  const label = r.server.replace(/^https?:\/\//, '');
  if (failedHost && label === failedHost) { showErr(`집 서버(${label})에 연결하지 못했어요. 집 PC가 켜져 있는지, 서버가 돌고 있는지 확인해 주세요`); return false; }
  const href = !room ? r.server + '/' : room.token ? makeInviteLink(r.server, room.room, room.token) : `${r.server}/r/${room.room}`;
  go({ href, room: room ? room.room : '', label });
  return true;
}
$('#boardBtn').onclick = () => openBoard();
$('#boardDel').onclick = () => { if (confirm('이 기기에서 주소 알림판을 지울까요?')) { try { localStorage.removeItem(BOARD_KEY); } catch (e) {} showBoard(); } };

// ---------- 앱이 넘겨준 값 (#open=공유받은 글, #err=load&host=…) ----------
function readHash() {
  if (location.hash.length < 2) return;
  const p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
  if (p.has('open')) { $('#linkIn').value = p.get('open'); tryText(p.get('open')); return; }
  if (p.get('err') === 'load') {
    const host = (p.get('host') || '').slice(0, 120);
    showErr(`방장 서버${host ? ` (${host})` : ''}에 연결하지 못했어요. 방장 PC 앱이 켜져 있는지, 오늘 받은 링크인지 확인해 주세요`);
    $('#goBtn').disabled = false; $('#goBtn').textContent = '들어가기';
    // 알림판이 있으면: 집 서버 주소가 바뀌었을 수 있으니 한 번 확인해서 새 주소면 바로 들어감
    if (boardOf()) openBoard(host);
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

// 앱 시작 화면: 초대 링크 붙여넣기 / QR 찍기 / 공유받은 링크 → 방장 서버의 게임 화면으로 이동
// 이동할 수 있는 주소는 앱(GameUrls.java)도 한 번 더 막음
import { pickLink, ERR_TEXT } from './link.js';

const $ = s => document.querySelector(s);
const LAST_KEY = 'hn_last';
const LAST_MS = 12 * 3600 * 1000; // 무료 터널 주소는 게임마다 바뀌어서 오래된 건 안 보여 줌

function showErr(msg) { $('#err').textContent = msg || ''; }

function go(r) {
  try { localStorage.setItem(LAST_KEY, JSON.stringify({ href: r.href, room: r.room, label: r.label, at: Date.now() })); } catch (e) {}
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
  $('#recentTxt').textContent = `최근 방 ${last.room} · ${last.label} (${ago})`;
  $('#recentBtn').onclick = () => tryText(last.href);
  $('#recent').classList.remove('hidden');
}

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
window.addEventListener('pageshow', () => { $('#goBtn').disabled = false; $('#goBtn').textContent = '들어가기'; showRecent(); });
const ver = (navigator.userAgent.match(/HoldemNightApp\/([\d.]+)/) || [])[1];
$('#ver').textContent = ver ? `안드로이드 앱 ${ver}` : '';
showRecent();
readHash();

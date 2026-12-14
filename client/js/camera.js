// 카메라 켜기 (시선 추적·캐릭터 만들기가 같이 씀): 고른 카메라를 이 기기에 기억하고, 고른 게 없으면 웹캠을 먼저 잡음
// 예전엔 운영체제 기본 카메라를 그냥 켜서, 윈도에 휴대폰을 카메라로 연결해 두면 PC 웹캠 대신 휴대폰 카메라가 켜졌음
import { rankCameras, betterCamera, camName, looksLikeWebcam } from './camera-core.js';

const KEY = 'hn_camDev'; // { id, label } — 사용자가 목록에서 직접 고른 카메라. 없으면 자동

export function savedCamera() {
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); return o && (o.id || o.label) ? o : null; } catch (e) { return null; }
}
export function saveCamera(d) {
  try { if (d && d.deviceId) localStorage.setItem(KEY, JSON.stringify({ id: d.deviceId, label: d.label || '' })); else localStorage.removeItem(KEY); } catch (e) {}
  notify();
}

// 카메라 목록 [{ deviceId, label }]. 권한을 받기 전에는 이름(때로는 id도)이 비어 있음
export async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').map(d => ({ deviceId: d.deviceId, label: d.label })); }
  catch (e) { return []; }
}

const stopAll = s => s?.getTracks().forEach(t => t.stop());
const trackId = s => { const t = s?.getVideoTracks()[0]; try { return t?.getSettings?.().deviceId || ''; } catch (e) { return ''; } };
async function gum(video, id) {
  const v = { ...video };
  if (id) { v.deviceId = { exact: id }; delete v.facingMode; } // 카메라를 정했으면 전면/후면 조건은 뺌 (PC 웹캠은 방향 정보가 없음)
  return navigator.mediaDevices.getUserMedia({ audio: false, video: v });
}
// 켤 수 없는 카메라(뽑혔거나 다른 앱이 쓰는 중)면 다음 순서로. 권한 거절은 바로 알림
const retry = e => e && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError' || e.name === 'NotReadableError' || e.name === 'AbortError');

// 카메라 켜기 → MediaStream. video: 해상도 등 getUserMedia 의 video 조건
export async function openCamera(video = {}) {
  const saved = savedCamera();
  let devs = await listCameras();
  const named = devs.length > 0 && devs.every(d => d.label && d.deviceId);
  if (named) {
    // 이미 권한이 있어 이름을 앎: 고른 것 → 웹캠 같은 것 순서로 켜 봄
    let last;
    for (const d of rankCameras(devs, saved)) {
      try { const s = await gum(video, d.deviceId); current = trackId(s) || d.deviceId; notify(); return s; }
      catch (e) { if (!retry(e)) throw e; last = e; }
    }
    if (last && last.name !== 'NotFoundError' && last.name !== 'OverconstrainedError') throw last;
  }
  // 이름을 모름(처음 허락받는 중): 고른 카메라 id 가 있으면 그걸로, 없으면 기본 카메라로 켜서 권한을 받은 뒤 목록을 다시 봄
  let s = null;
  if (saved?.id) { try { s = await gum(video, saved.id); } catch (e) { if (!retry(e)) throw e; } }
  if (!s) s = await gum(video, '');
  devs = await listCameras();
  const better = betterCamera(devs, trackId(s), saved);
  if (better) {
    stopAll(s); s = null;
    try { s = await gum(video, better.deviceId); } catch (e) { if (!retry(e)) throw e; }
    if (!s) s = await gum(video, '');
  }
  current = trackId(s); notify();
  return s;
}

// 지금 켜져 있는 카메라 id (목록에서 "사용 중" 표시용)
let current = '';
export const currentCamera = () => current;
export function cameraClosed() { current = ''; notify(); }

// ---- 고르기 목록 (<select class="camDev">) ----
// 맨 위 "자동"은 고른 걸 지우고 웹캠을 알아서 고름. 목록이 바뀌면(꽂음·뽑음·권한 받음) 모든 목록을 다시 채움
const subs = new Set();
function notify() { for (const fn of subs) { try { fn(); } catch (e) { console.warn(e); } } }
export function onCameraChange(fn) { subs.add(fn); return () => subs.delete(fn); }
navigator.mediaDevices?.addEventListener?.('devicechange', notify);

export async function fillCameraSelect(sel) {
  if (!sel) return;
  const devs = await listCameras(), saved = savedCamera();
  const named = devs.some(d => d.label);
  const opts = [['', named ? '자동 (컴퓨터 웹캠 먼저)' : '자동 (켜면 카메라 이름이 보여요)']];
  devs.forEach((d, i) => { if (d.deviceId) opts.push([d.deviceId, camName(d, i) + (d.label && !looksLikeWebcam(d.label) ? ' (웹캠이 아닐 수 있음)' : '') + (d.deviceId === current ? ' · 사용 중' : '')]); });
  // 고른 카메라가 지금 없으면(뽑힘) 이름만이라도 남겨 둠
  const mine = saved && (devs.find(d => d.deviceId === saved.id) || devs.find(d => saved.label && d.label === saved.label));
  if (saved && !mine) opts.push([saved.id || 'gone', (saved.label || '고른 카메라') + ' (지금 없음)']);
  sel.innerHTML = '';
  for (const [v, t] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); }
  sel.value = saved ? (mine ? mine.deviceId : saved.id || 'gone') : '';
  sel.closest('.camDevRow')?.classList.toggle('hidden', devs.length < 2 && !saved);
}
// 목록에서 고름 → 저장하고 onPick 호출 (켜져 있으면 그 카메라로 바꾸기 등)
export function bindCameraSelect(sel, onPick = () => {}) {
  if (!sel) return;
  sel.addEventListener('change', async () => {
    const devs = await listCameras();
    const d = devs.find(x => x.deviceId === sel.value);
    if (sel.value === '' || d) saveCamera(d || null);
    onPick(d || null);
  });
  onCameraChange(() => fillCameraSelect(sel));
  fillCameraSelect(sel);
}

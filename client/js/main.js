import { DEALER_NAMES } from './dealers.js';
import { World } from './world.js';
import { Calm } from './calm.js';
import { asset } from './assets.js';
import { sfx, unlockAudio } from './sound.js';
import { PLAYER_AVATARS, avatarsEnabled, QUALITY } from './avatar.js';
import { showdownLabels, cardChip } from './handeval.js';
import { connect, inviteUrl, roomFromLocation, goToRoom, showRoom, showLobby, lobbyUrl, isLoopbackPage, SERVER_ORIGIN, REMOTE } from './net.js';
import { PROTOCOL, APP_VERSION } from './version.js';
import { parseInvite, makeInviteLink, serverLabel, resolveHome, resolveAppLink, resolveBuiltinHome, fixedRoomLink, PAGES_HOME } from './invite.js';
import { HOME_BOARD } from './home-config.js';
import { HeadTracker, cameraSupport, sensFromPct, DEFAULT_SENS_PCT } from './headtrack.js';
import { bindCameraSelect, currentCamera } from './camera.js';
import { isAndroidBrowser, openInApp, autoOpen, appMissing } from './openapp.js';
import { packFace } from './face-core.js';
import { cleanMade } from './makechar-core.js';
import { PreAction, roundKey, stamp } from './preact.js';
import { TurnAlert, WARN_MS } from './turnalert.js';

const $ = s => document.querySelector(s);
const world = new World($('#c'));
// 화질 선택 (메뉴): 높음 ↔ 낮음, 저장 후 다시 불러옴
const QN = { mid: '높음', low: '낮음 (가벼움)' };
$('#qualityBtn').textContent = `🎨 화질: ${QN[QUALITY]}`;
$('#qualityBtn').onclick = () => {
  const nx = QUALITY === 'low' ? 'mid' : 'low';
  try { localStorage.setItem('hn_quality', nx); } catch (e) {}
  const u = new URL(location.href); u.searchParams.delete('q'); location.replace(u.toString());
};
window.__world = world;
const socket = connect({ pv: PROTOCOL, app: APP_VERSION });
if (new URLSearchParams(location.search).has('rec')) window.__socket = socket; // 검수 녹화용(이벤트를 월드 시간에 맞춰 전달)
let stateAt = 0, state = null, mySeat = -1, pendingDeal = false, muted = false;
const lsStore = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
const turnAlert = new TurnAlert({ sfx, store: lsStore });

// ---------- 루프 ----------
// 느린 폰 감지: 게임 화면에서 20초 동안 평균 프레임이 낮으면 화질 '낮음'을 권함 (한 번만)
const fps = { n: 0, t0: 0, done: false };
function checkFps(now) {
  if (fps.done || document.hidden || $('#hud').classList.contains('hidden')) { fps.t0 = 0; return; }
  if (!fps.t0) { fps.t0 = now; fps.n = 0; return; }
  fps.n++;
  const sec = (now - fps.t0) / 1000;
  if (sec >= 20) {
    fps.done = true;
    const f = fps.n / sec;
    let seen = null; try { seen = localStorage.getItem('hn_fpsHint'); } catch (e) {}
    if (f < 24 && QUALITY !== 'low' && !seen) {
      try { localStorage.setItem('hn_fpsHint', '1'); } catch (e) {}
      const d = document.createElement('div'); d.id = 'fpsHint';
      d.innerHTML = `<span>화면이 조금 끊기는 것 같아요 (초당 ${Math.round(f)}프레임). 화질을 '낮음'으로 바꾸면 부드러워져요.</span><button class="primary">낮음으로 바꾸기</button><button class="ghost">괜찮아요</button>`;
      document.body.append(d);
      d.querySelector('.primary').onclick = () => $('#qualityBtn').click();
      d.querySelector('.ghost').onclick = () => d.remove();
      setTimeout(() => d.remove(), 15000);
    }
  }
}
let camTick = () => {}; // 웹캠 시선 추적 (아래 '시점' 부분에서 채움)
const calm = new Calm(world); // 아무도 안 움직이는 동안만 초당 30장
(function loop(now) {
  camTick(now || performance.now());
  if (!world.manual) { const t = performance.now(); if (calm.due(t)) { world.resting = calm.on; world.renderer.shadowMap.autoUpdate = !calm.on || (calm.odd = !calm.odd); world.render(); calm.drawn(t); // 쉬는 동안 그림자는 두 장에 한 번 (움직임이 한 장에 1화소 남짓)
    } } // manual: 검수 녹화 시 프레임을 직접 진행
  checkFps(now || 0); requestAnimationFrame(loop);
})();

// 휴대폰에서 재기: 주소에 perf=1 이 있을 때만 받아 옴 (docs/phone-perf.md)
if (/[?&]perf=1/.test(location.search)) import('./perf.js').then(m => m.start(world, { quality: QN[QUALITY], version: APP_VERSION })).catch(e => console.warn('perf', e));

// ---------- 로비 ----------
const COLORS = ['#3a6ea5', '#b3302a', '#2f7d4a', '#7a3fa0', '#c98a1a', '#2a2a2e', '#d0d0d0', '#1f8a8a'];
let token = localStorage.getItem('hn_token');
if (!token) { const b = new Uint8Array(18); crypto.getRandomValues(b); token = Array.from(b, x => x.toString(16).padStart(2, '0')).join(''); localStorage.setItem('hn_token', token); } // 안전한 난수 (예전: Math.random)
// 서버가 토큰을 새로 발급하면(형식이 맞지 않는 예전 값 등) 그 값으로 바꿔 저장
socket.on('token', t => { if (typeof t === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(t)) { token = t; try { localStorage.setItem('hn_token', t); } catch (e) {} } });
let color = localStorage.getItem('hn_color') || COLORS[Math.floor(Math.random() * COLORS.length)];
$('#name').value = localStorage.getItem('hn_name') || '';
COLORS.forEach(c => {
  const b = document.createElement('button');
  b.style.background = c;
  if (c === color) b.classList.add('on');
  b.onclick = () => { color = c; localStorage.setItem('hn_color', c); document.querySelectorAll('#colors button').forEach(x => x.classList.toggle('on', x === b)); };
  $('#colors').append(b);
});
// 캐릭터 고르기 (실사 아바타)
let avatar = localStorage.getItem('hn_avatar') || PLAYER_AVATARS[Math.floor(Math.random() * PLAYER_AVATARS.length)];
PLAYER_AVATARS.forEach((a, i) => {
  const b = document.createElement('button');
  b.style.backgroundImage = `url(${asset(`avatars/${a}/thumb.jpg`)})`;
  b.classList.toggle('on', a === avatar);
  b.onclick = () => { avatar = a; color = COLORS[i % COLORS.length]; localStorage.setItem('hn_avatar', a); document.querySelectorAll('#avatars button').forEach(x => x.classList.toggle('on', x === b)); setMade(null); };
  $('#avatars').append(b);
});
if (!avatarsEnabled) { $('#avatars').classList.add('hidden'); $('#avatars').previousElementSibling.textContent = '옷 색깔'; $('#colors').classList.remove('hidden'); }
// 카메라로 만든 캐릭터 (색 값만 저장. 사진은 저장하지 않음). 다른 캐릭터·옷 색을 고르면 지워짐
let made = null;
try { made = cleanMade(JSON.parse(localStorage.getItem('hn_made') || 'null')); } catch (e) {}
function setMade(m) {
  made = m;
  if (m) localStorage.setItem('hn_made', JSON.stringify(m)); else localStorage.removeItem('hn_made');
  $('#madeRow').classList.toggle('hidden', !m);
}
setMade(made);
$('#colors').addEventListener('click', e => { if (e.target.tagName === 'BUTTON') setMade(null); });
$('#madeClear').onclick = () => setMade(null);
$('#makeBtn').onclick = async () => {
  const { openMaker } = await import('./makechar.js');
  openMaker(res => {
    if (!res) return;
    avatar = res.avatar; localStorage.setItem('hn_avatar', avatar);
    if (res.color) { color = res.color; localStorage.setItem('hn_color', color); }
    document.querySelectorAll('#avatars button').forEach((x, i) => x.classList.toggle('on', PLAYER_AVATARS[i] === avatar));
    document.querySelectorAll('#colors button').forEach(x => x.classList.remove('on'));
    setMade(res.made);
  });
};
// 주소: /r/ABCD (예전 ?room= 도 지원, 앱에서는 ?room=)
let roomCode = roomFromLocation();
const quality = (location.search.match(/[?&]q=(low|mid|high)/) || [''])[0].replace('&', '?');
// ---------- 초대 링크로 열었을 때 ----------
// 주소 # 뒤의 초대 토큰을 읽어 이 탭에만 보관하고 주소창에서는 지움 (복사·화면 공유로 새지 않게)
const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} }, del: k => { try { sessionStorage.removeItem(k); } catch (e) {} } };
const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
let otherServer = null; // 다른 서버를 가리키는 초대 링크 { server, room, token }
let linkError = null;
let appLink = null; // 안드로이드 브라우저에서 "앱으로 열기"에 넘길 초대 링크 전체 (토큰 포함, 주소창에서 지우기 전에 잡아 둠)
let noApp = false;
// PC 앱이 앱 주소(holdemnight://open?u=…)로 받은 링크: 앱이 이 PC 로비를 ?go=link#<링크> 로 엶 → 아래 openGoLink 가 풀어서 앱에 돌려줌
let goLink = '';
if (new URLSearchParams(location.search).get('go') === 'link') {
  try { goLink = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
  history.replaceState(null, '', location.pathname); // 주소창에서 지움 (초대 토큰이 남지 않게)
}
if (location.hash === '#noapp') { noApp = true; appMissing(); history.replaceState(null, '', location.pathname + location.search); } // 앱이 없어 브라우저가 돌려보냄
else if (location.hash.length > 1) {
  const r = parseInvite(location.href, { self: SERVER_ORIGIN, room: roomCode });
  if (r.ok) appLink = location.href;
  if (r.ok && !r.server) { roomCode = r.room; ss.set('hn_inv:' + r.room, r.token); }
  else if (r.ok) otherServer = r;
  else if (/(^|[#&])(v|token)=/.test(location.hash)) linkError = r.error;
  history.replaceState(null, '', location.pathname + location.search); // # 뒤 지움
}
const invOf = c => (c && ss.get('hn_inv:' + c)) || undefined;
// 안드로이드 브라우저: 전에 "앱으로 열기"를 누른 적이 있으면 이번 초대 링크도 바로 앱으로 (앱이 없으면 #noapp 으로 돌아와 여기서 계속)
const canOpenApp = () => !!appLink && isAndroidBrowser();
if (canOpenApp() && autoOpen() && !noApp) openInApp(appLink, { auto: true });
window.addEventListener('hashchange', () => {
  if (location.hash !== '#noapp') return;
  appMissing(); history.replaceState(null, '', location.pathname + location.search);
  toast('홀덤 나잇 앱이 없어서 브라우저에서 계속해요');
});
if (!roomCode && !otherServer) $('#lobby').classList.remove('hidden');
const LINK_ERR = { bad: '초대 링크가 올바르지 않아요. 주소가 잘리지 않았는지 확인해 주세요', version: '이 초대 링크는 지금 버전에서 열 수 없어요. 앱이나 페이지를 업데이트해 주세요', server: '허용되지 않은 서버 주소가 들어 있는 초대 링크라서 열지 않았어요' };
if (linkError) $('#lobbyErr').textContent = LINK_ERR[linkError] || LINK_ERR.bad;

let mode = 'cash';
const setMode = m => {
  mode = m; $('#modeCash').classList.toggle('on', m === 'cash'); $('#modeTour').classList.toggle('on', m === 'tourney');
  $('#tourRow').style.display = m === 'tourney' ? '' : 'none'; $('#tourNote').classList.toggle('hidden', m !== 'tourney');
  document.querySelectorAll('.cashOnly').forEach(e => (e.style.display = m === 'tourney' ? 'none' : ''));
};
$('#modeCash').onclick = () => setMode('cash'); $('#modeTour').onclick = () => setMode('tourney');
$('#createBtn').onclick = () => { unlockAudio(); justCreated = true; socket.emit('create', { token, dealer: world.croupierId || undefined, sb: +$('#sb').value, bb: +$('#bb').value, chips: +$('#chips').value, mode, lvlMin: +$('#lvlMin').value, listed: listAvail && $('#listed').checked }); };
$('#listed').checked = ls.get('hn_listed') !== '0';
$('#listed').onchange = () => ls.set('hn_listed', $('#listed').checked ? '1' : '0');

// ---------- 로비: 열린 방 목록 · 서버 암호 ----------
// 방장이 '목록에 보이기'로 연 방은 초대 링크 없이 여기서 입장 요청 (방장 허락은 그대로)
let listAvail = false, srvLocked = false, srvUnlocked = false, pwSent = false;
const pwKey = 'hn_srvpw:' + SERVER_ORIGIN;
const inLobby = () => !roomCode && !otherServer && !$('#lobby').classList.contains('hidden');
function lobbyHello(h) {
  listAvail = h.list === true; srvLocked = h.lock === true; srvUnlocked = false;
  $('#listedL').classList.toggle('hidden', !listAvail);
  if (!srvLocked) { $('#pwBox').classList.add('hidden'); if (inLobby()) askList(); return; }
  const saved = ls.get(pwKey);
  if (saved) { if (!pwSent) socket.emit('unlock', { pw: saved }); } // 이 기기에 저장해 둔 암호 (접속하자마자 이미 보냈으면 그 답을 기다림)
  else if (inLobby()) showPw();
}
function showPw(msg) {
  $('#pwBox').classList.remove('hidden'); $('#roomListBox').classList.add('hidden');
  if (msg) $('#lobbyErr').textContent = msg;
}
function askList() { if (listAvail && (!srvLocked || srvUnlocked)) socket.emit('lobbyList'); }
$('#pwGo').onclick = () => { const v = $('#srvPw').value; if (!v) return; $('#pwGo').disabled = true; ls.set(pwKey, v); socket.emit('unlock', { pw: v }); };
$('#srvPw').addEventListener('keydown', e => { if (e.key === 'Enter') $('#pwGo').click(); });
socket.on('unlocked', ({ ok, wait } = {}) => {
  $('#pwGo').disabled = false;
  if (ok) { srvUnlocked = true; $('#pwBox').classList.add('hidden'); $('#srvPw').value = ''; if (inLobby()) { $('#lobbyErr').textContent = ''; askList(); } return; }
  ls.del(pwKey);
  if (inLobby() || !roomCode) showPw(wait ? '암호를 너무 많이 틀렸어요. 1분 뒤에 다시 해 주세요' : '서버 암호가 맞지 않아요');
});
socket.on('locked', () => { ls.del(pwKey); srvUnlocked = false; showPw(); });
socket.on('roomList', d => {
  if (!d || typeof d !== 'object' || !inLobby()) return;
  if (d.off) { $('#roomListBox').classList.add('hidden'); return; }
  if (d.locked) { showPw(); return; }
  const list = Array.isArray(d.rooms) ? d.rooms : [];
  const fmt = n => Number(n).toLocaleString();
  $('#rlCount').textContent = list.length ? `${list.length}개` : '';
  $('#roomList').innerHTML = list.length ? list.map(r => {
    const c = String(r.code || '').replace(/[^A-Z0-9]/g, '').slice(0, 4);
    const what = r.mode === 'tourney' ? `토너먼트 · 시작 칩 ${fmt(r.startChips)}` : `블라인드 ${fmt(r.sb)}/${fmt(r.bb)}`;
    const st = r.paused ? '일시정지' : r.tourneyStarted ? '진행 중 (관전만)' : r.started ? '게임 중' : '시작 전';
    return `<div class="rl"><div class="rlInfo"><b>${esc(c)}</b>${r.hostName ? ` · 방장 ${esc(r.hostName)}` : ''}<br><span class="dim">${esc(what)} · ${+r.seated || 0}/${+r.maxSeats || 9}명 · ${esc(st)}</span></div><button data-code="${esc(c)}">들어가기</button></div>`;
  }).join('') : '<div class="rlEmpty">지금 목록에 보이는 방이 없어요. 방을 만들거나 받은 초대 링크로 들어가 주세요</div>';
  $('#roomList').querySelectorAll('button').forEach(b => b.onclick = () => { ss.set('hn_list:' + b.dataset.code, '1'); goToRoom(b.dataset.code, quality); });
  $('#roomListBox').classList.remove('hidden');
});
// 방 코드 또는 초대 링크를 붙여 넣어 들어가기
$('#joinBtn').onclick = () => {
  const v = $('#code').value.trim();
  if (/^[A-Za-z0-9]{4}$/.test(v)) return goToRoom(v.toUpperCase(), quality);
  const r = parseInvite(v, { self: SERVER_ORIGIN });
  if (!r.ok) { $('#lobbyErr').textContent = v.length > 4 ? LINK_ERR[r.error] || LINK_ERR.bad : '방 코드 4글자나 초대 링크를 넣어 주세요'; return; }
  if (r.server) return showOtherServer(r);
  ss.set('hn_inv:' + r.room, r.token);
  goToRoom(r.room, quality);
};
// 로비 뒤에 보이는 딜러: 무작위로 한 명. 방을 만들면 그 딜러로 시작함(서버에 번호를 알려 줌) → 딜러를 두 번 받지 않음
// 방 주소로 들어온 사람은 그 방의 딜러를 보여 줌: 방 정보(peeked)나 방 상태가 오면 정해지고, 4초 안에 모르면 아무나
const anyDealer = () => world.lobbyDealer(+(location.search.match(/[?&]dealer=(\d+)/) || [])[1] || 1 + Math.floor(Math.random() * DEALER_NAMES.length));
if (roomCode) setTimeout(anyDealer, 4000); else anyDealer();
// 서버에 붙으면: 초대 토큰을 들고 처음 온 방이면 먼저 방 정보를 확인(peek)하고 참가 전 확인 화면, 아니면 바로 입장
socket.on('connect', () => {
  // 서버 암호를 저장해 둔 기기: 방 입장·목록보다 먼저 보냄 (서버는 받은 순서대로 처리)
  pwSent = false; { const pw = ls.get(pwKey); if (pw) { socket.emit('unlock', { pw }); pwSent = true; } }
  if (!roomCode) return;
  const inv = invOf(roomCode);
  // 초대 링크로 왔거나 로비 목록에서 골랐으면: 먼저 방 정보를 보여 주는 참가 전 확인 화면
  if ((inv || ss.get('hn_list:' + roomCode)) && !ss.get('hn_ok:' + roomCode)) socket.emit('peek', { code: roomCode, token, inv });
  else socket.emit('watch', { code: roomCode, token, inv });
});
function backToLobby(msg) {
  $('#hud').classList.add('hidden'); $('#seatLayer').classList.add('hidden'); $('#knockModal').classList.add('hidden');
  $('#lobby').classList.remove('hidden'); $('#lobbyErr').textContent = msg || '';
  if (roomCode) { ss.del('hn_inv:' + roomCode); ss.del('hn_ok:' + roomCode); ss.del('hn_list:' + roomCode); ss.del('hn_knock'); }
  knockedName = null; inPending = false;
  roomCode = null; showLobby(quality); anyDealer();
  if (srvLocked && !srvUnlocked) showPw(); else askList();
}
socket.on('noroom', () => backToLobby(`방 ${roomCode}을(를) 찾을 수 없어요 (닫혔거나 서버가 재시작됨)`));
// 초대 토큰이 없거나 틀리거나 방장이 끈 경우
const INV_ERR = {
  missing: '이 방은 초대 링크로만 들어올 수 있어요. 방장에게 초대 링크를 받아 주세요 (방장이 목록에서 숨겼을 수도 있어요)',
  bad: '초대 링크가 맞지 않아요. 방장에게 새 링크를 받아 주세요',
  revoked: '방장이 이 초대 링크를 껐어요. 방장에게 새 링크를 받아 주세요',
};
socket.on('inviteBad', ({ reason } = {}) => backToLobby(INV_ERR[reason] || INV_ERR.bad));
// 참가 전 확인 화면 (방 정보 + 닉네임 + 입장 요청)
socket.on('peeked', d => {
  if (!d || d.code !== roomCode) return;
  if (!d.ok) return d.reason === 'noroom' ? backToLobby(`방 ${roomCode}을(를) 찾을 수 없어요 (닫혔거나 서버가 재시작됨)`) : backToLobby(INV_ERR[d.reason] || INV_ERR.bad);
  if (d.room?.croupier) world.lobbyDealer(d.room.croupier);
  if (d.member) { ss.set('hn_ok:' + roomCode, '1'); return socket.emit('watch', { code: roomCode, token, inv: invOf(roomCode) }); } // 이미 이 방 사람
  showJoinInfo(d.room, serverLabel(SERVER_ORIGIN));
  $('#lobby').classList.add('hidden');
  $('#knockModal').classList.remove('hidden');
  $('#knockName').value = localStorage.getItem('hn_name') || '';
  $('#knockSub').textContent = d.room.approval ? '입장 요청을 보내면 방장이 허락한 뒤 들어가요' : '바로 들어가요';
  $('#knockGo').textContent = d.room.approval ? '입장 요청 보내기' : '들어가기';
  $('#knockGo').disabled = false; $('#knockNameL').classList.remove('hidden');
  $('#knockApp').classList.toggle('hidden', !canOpenApp());
});
function showJoinInfo(r, host) {
  const fmt = n => Number(n).toLocaleString();
  const rows = [
    ['방', r.code + (r.hostName ? ` · 방장 ${r.hostName}` : '')],
    ['서버', host],
    ['자리', `${r.seated}/${r.maxSeats}명 앉음` + (r.paused ? ' · 일시정지 중' : r.started ? ' · 게임 중' : ' · 시작 전')],
    [r.mode === 'tourney' ? '토너먼트' : '블라인드', r.mode === 'tourney' ? (r.tourneyStarted ? '이미 시작해서 관전만 할 수 있어요' : `시작 칩 ${fmt(r.startChips)}`) : `${fmt(r.sb)}/${fmt(r.bb)}`],
  ];
  $('#knockInfo').innerHTML = rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
  $('#knockInfo').classList.remove('hidden');
}
// 다른 서버를 가리키는 초대 링크: 서버 주소를 보여 주고, 누르면 그 서버의 게임 화면으로 이동 (자동으로 붙지 않음)
function showOtherServer(r) {
  otherServer = r;
  $('#lobby').classList.add('hidden');
  $('#knockModal').classList.remove('hidden');
  $('#knockInfo').innerHTML = `<div><span>방</span><b>${esc(r.room)}</b></div><div><span>서버</span><b>${esc(serverLabel(r.server))}</b></div>`;
  $('#knockInfo').classList.remove('hidden');
  $('#knockSub').textContent = '다른 서버(방장 PC)에 있는 방이에요. 서버 주소를 확인하고 이동해 주세요';
  $('#knockNameL').classList.add('hidden');
  $('#knockGo').textContent = REMOTE ? '이 앱에서는 열 수 없어요' : '이 서버로 이동';
  $('#knockGo').disabled = REMOTE;
  $('#knockApp').classList.toggle('hidden', !canOpenApp());
}
$('#knockApp').onclick = () => { if (appLink) openInApp(appLink); };
if (otherServer) showOtherServer(otherServer);
// 허가제 입장
// 요청을 보낸 뒤: 버튼 글자와 색을 바꿔 보낸 것이 보이게 (예전엔 '입장 요청 보내기'가 그대로라 안 보낸 것처럼 보였음)
function knockWait(on) { $('#knockGo').disabled = on; $('#knockGo').textContent = on ? '✓ 요청 보냄 · 방장을 기다리는 중' : '입장 요청 보내기'; if (on) $('#knockSub').textContent = '방장이 허락하면 저절로 들어가요. 이 화면을 켜 두세요'; }
let knockedName = null; // 입장 요청을 이미 보냈으면 재연결(앱 전환 등) 때 자동으로 다시 보냄
let inPending = false;  // 서버가 입장 요청을 받을 준비가 됨 (needKnock 받음)
socket.on('needKnock', () => {
  inPending = true;
  $('#lobby').classList.add('hidden');
  // 승인 대기 중에 새로고침해도 요청을 다시 보냄 (예전엔 방장 목록에서 사라지고 이름 입력부터 다시)
  if (!knockedName) { try { const k = sessionStorage.getItem('hn_knock') || ''; if (roomCode && k.startsWith(roomCode + ':')) knockedName = k.slice(roomCode.length + 1); } catch (e) {} }
  if (knockedName) { $('#knockNameL').classList.add('hidden'); knockWait(true); }
  if (knockedName) { $('#knockModal').classList.remove('hidden'); socket.emit('knock', { code: roomCode, name: knockedName }); return; }
  $('#knockModal').classList.remove('hidden');
  $('#knockName').value = localStorage.getItem('hn_name') || '';
  knockWait(false); $('#knockSub').textContent = '방장이 허락하면 들어갈 수 있어요'; $('#knockNameL').classList.remove('hidden');
});
$('#knockGo').onclick = () => {
  if (otherServer) { if (!REMOTE) location.href = makeInviteLink(otherServer.server, otherServer.room, otherServer.token); return; }
  const n = $('#knockName').value.trim() || '손님' + Math.floor(Math.random() * 100);
  localStorage.setItem('hn_name', n); knockedName = n;
  try { sessionStorage.setItem('hn_knock', roomCode + ':' + n); } catch (e) {}
  $('#name').value = n; // 자리에 앉을 때 이름을 다시 안 써도 되게
  // 확인 화면에서 누른 경우: 이제 초대 토큰으로 입장 → 서버가 needKnock 을 보내면 위에서 이름과 함께 요청
  if (!inPending) { ss.set('hn_ok:' + roomCode, '1'); socket.emit('watch', { code: roomCode, token, inv: invOf(roomCode) }); }
  else socket.emit('knock', { code: roomCode, name: n });
  knockWait(true); $('#knockNameL').classList.add('hidden'); $('#knockApp').classList.add('hidden'); // 이 브라우저로 요청했으니 앱으로 또 가지 않게
};
$('#knockName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#knockGo').click(); });
// 거절: 남은 초를 세다가 0이 되면 다시 요청할 수 있게 (예전엔 '60초 뒤' 글자가 멈춰 있고 버튼이 계속 잠겨 새로고침해야 했음.
// 새로고침해서 거절 상태로 들어오면 창도 안 떠서 빈 로비만 보였음)
let deniedTimer = null;
socket.on('denied', d => {
  knockedName = null; inPending = false; clearInterval(deniedTimer);
  try { sessionStorage.removeItem('hn_knock'); } catch (e) {}
  $('#lobby').classList.add('hidden'); $('#knockModal').classList.remove('hidden'); $('#knockNameL').classList.add('hidden');
  knockWait(false); $('#knockGo').disabled = true;
  let left = d && d.wait ? d.wait : 0;
  const kicked = !!(d && d.kicked);
  const show = () => { $('#knockSub').textContent = kicked ? (left > 0 ? `방장이 이 방에서 내보냈어요. ${left >= 60 ? Math.ceil(left / 60) + '분' : left + '초'} 뒤에 다시 요청할 수 있어요` : '방장이 이 방에서 내보냈어요') : left > 0 ? `방장이 입장을 거절했어요. ${left}초 뒤에 다시 요청할 수 있어요` : '방장이 입장을 거절했어요'; };
  show();
  if (left > 0) deniedTimer = setInterval(() => {
    left--; show();
    if (left <= 0) { clearInterval(deniedTimer); socket.emit('watch', { code: roomCode, token, inv: invOf(roomCode) }); } // 서버가 다시 이름 입력 창을 띄움
  }, 1000);
});
socket.on('notice', m => toast(m, true));
// 방장: 입장 요청 알림
socket.on('joinReqs', list => {
  $('#joinReqs').innerHTML = list.map(q => `<div class="jr"><span>🚪 <b>${esc(q.name)}</b>님이 들어오고 싶어해요</span><button class="primary" data-sid="${q.sid}" data-ok="1">허락</button><button data-sid="${q.sid}">거절</button></div>`).join('');
  $('#joinReqs').querySelectorAll('button').forEach(b => b.onclick = () => socket.emit('admit', { sid: b.dataset.sid, ok: !!b.dataset.ok }));
  if (list.length) sfx.turn?.();
});
socket.on('err', m => { if (!state) $('#lobbyErr').textContent = m; else toast(m); });
socket.on('joined', ({ code, seat }) => {
  try { sessionStorage.removeItem('hn_knock'); } catch (e) {}
  inPending = false; ss.del('hn_inv:' + code); ss.del('hn_list:' + code); ss.set('hn_ok:' + code, '1'); socket.emit('lobbyLeave'); // 들어왔으면 초대 토큰은 더 필요 없음
  mySeat = seat; roomCode = code;
  showRoom(code, quality);
  $('#lobby').classList.add('hidden');
  $('#hud').classList.remove('hidden');
  $('#sitModal').classList.add('hidden'); $('#knockModal').classList.add('hidden');
  if (justCreated && seat < 0) autoSit = true; justCreated = false;
});
let justCreated = false, autoSit = false;

// ---------- 자리 고르기 ----------
let sitTarget = -1;
const seatEls = [];
for (let i = 0; i < 9; i++) {
  const b = document.createElement('button');
  b.className = 'seat empty';
  b.onclick = () => { if (!state || state.seats[i]) return; sitTarget = i; $('#sitTitle').textContent = `${i + 1}번 자리에 앉기`; renderSeatPick(); $('#buyin').value = state.startChips; $('#buyin').min = state.bb * 10; $('#sitModal').classList.remove('hidden'); $('#name').focus(); };
  $('#seatLayer').append(b); seatEls.push(b);
}
// 앉기 창 안에서 자리 바꾸기 (빈자리만)
function renderSeatPick() {
  if (!state) return;
  $('#seatPick').innerHTML = state.seats.map((p, i) => `<button data-i="${i}" class="${i === sitTarget ? 'on' : ''}"${p ? ' disabled' : ''}>${i + 1}</button>`).join('');
  $('#seatPick').querySelectorAll('button').forEach(b => b.onclick = () => { sitTarget = +b.dataset.i; $('#sitTitle').textContent = `${sitTarget + 1}번 자리에 앉기`; renderSeatPick(); });
}
$('#sitGo').onclick = () => {
  unlockAudio();
  const n = $('#name').value.trim() || '플레이어' + Math.floor(Math.random() * 100);
  localStorage.setItem('hn_name', n);
  socket.emit('sit', { seat: sitTarget, name: n, color, avatar, made, chips: +$('#buyin').value });
};
$('#name').addEventListener('keydown', e => { if (e.key === 'Enter') $('#sitGo').click(); });
$('#sitCancel').onclick = () => $('#sitModal').classList.add('hidden');
$('#standBtn').onclick = () => socket.emit('stand');
$('#pauseBtn').onclick = () => socket.emit('pause', { on: !(state.paused || state.pauseAfterHand) });
$('#settleBtn').onclick = () => socket.emit('settle');
$('#settleClose').onclick = () => $('#settleModal').classList.add('hidden');
socket.on('settlement', ({ rows, live }) => {
  const f = n => n.toLocaleString(), sg = n => (n > 0 ? '+' : '') + f(n);
  $('#settleTable').innerHTML = '<tr><th>이름</th><th>총 바이인</th><th>현재 칩</th><th>손익</th></tr>' +
    rows.map(r => `<tr><td>${r.name.replace(/[<>&]/g, '')}${r.seated ? '' : ' (나감)'}</td><td>${f(r.buyin)}</td><td>${f(r.stack + r.cashout)}</td><td class="${r.net > 0 ? 'plus' : r.net < 0 ? 'minus' : ''}">${sg(r.net)}</td></tr>`).join('');
  $('#settleNote').textContent = '들어온 뒤 총 바이인(입장+리바인) 대비 손익';
  $('#settleModal').classList.remove('hidden');
});
// ---------- 리바인 ----------
let rebuyDeclinedHand = -1, rebuyOpen = false, rebuyAt = 0; // rebuyAt: 결과와 팟 전달을 다 본 뒤 (서버가 알려 줌)
function updateRebuy() {
  const st = state, me = st?.seats[mySeat];
  const live = ['preflop', 'flop', 'turn', 'river'].includes(st?.stage);
  const show = me && me.chips === 0 && !st.tourney && !(me.inHand && !me.folded && live); // 토너먼트는 리바인 없음
  // 결정할 시간이면 창을, 아니면 아래 줄에 '리바인' 버튼만 (예전엔 '이번엔 안 함' 뒤에도 작은 창이 계속 떠 있었음)
  const mine = st.rebuyLeft > 0 && st.bustSeats.includes(mySeat) && rebuyDeclinedHand !== st.handNo, urgent = mine && Date.now() >= rebuyAt;
  if (!show) rebuyOpen = false;
  $('#rebuyBox').classList.toggle('hidden', !show || !(urgent || rebuyOpen));
  $('#rebuyBtn').classList.toggle('hidden', !show || mine || rebuyOpen);
  $('#rebuyNo').textContent = urgent ? '이번엔 안 함' : '닫기';
  if (!show) return;
  if (!$('#rebuyAmt').value) $('#rebuyAmt').value = st.startChips;
  $('#rebuyAmt').min = st.bb * 10;
}
setInterval(() => {
  if (state && state.rebuyLeft > 0 && $('#rebuyBox').classList.contains('hidden') && !rebuyShown && Date.now() >= rebuyAt) { rebuyShown = true; updateHud(); }
  if (!state || $('#rebuyBox').classList.contains('hidden')) return;
  const left = state.rebuyLeft ? Math.max(0, Math.ceil((state.rebuyLeft - (Date.now() - stateAt)) / 1000)) : 0;
  $('#rebuyTimer').textContent = left > 0 ? `${left}초 안에 결정하지 않으면 이번 판은 관전` : '리바인하면 다음 판부터 참여해요';
}, 250);
$('#rebuyGo').onclick = () => socket.emit('rebuy', { chips: +$('#rebuyAmt').value });
let rebuyShown = false;
$('#rebuyNo').onclick = () => { if (rebuyOpen && !(state.rebuyLeft > 0 && state.bustSeats.includes(mySeat))) { rebuyOpen = false; updateRebuy(); return; } rebuyOpen = false; rebuyDeclinedHand = state.handNo; socket.emit('rebuy', { decline: true }); updateRebuy(); };
// 리바인 알림은 잠깐 모아서 한 줄로 (예전: 여럿이 리바인하면 쇼다운 결과 밑으로 3~4줄이 쌓여 화면 가운데를 가림)
let rbBuf = [], rbT = null;
socket.on('rebought', ({ seat, chips }) => {
  rbBuf.push(`${state?.seats[seat]?.name || ''} ${chips.toLocaleString()}`);
  clearTimeout(rbT); rbT = setTimeout(() => { toast(`리바인: ${rbBuf.join(' · ')}`); rbBuf = []; }, 1200);
});
socket.on('paused', ({ on }) => toast(on ? '방장이 일시정지했어요' : '게임 재개', true));
(function seatLoop() {
  const spec = state && mySeat < 0;
  $('#seatLayer').classList.toggle('hidden', !spec);
  if (spec) seatEls.forEach((b, i) => {
    const p = state.seats[i], q = world.seatScreen(i);
    b.style.left = q.x * 100 + '%'; b.style.top = q.y * 100 + '%';
    const act = p && (p.sitOut || !p.connected ? '자리비움' : p.handName || p.lastAction || '');
    b.className = 'seat ' + (p ? 'taken' : 'empty') + (state.stage !== 'waiting' ? ' live' : '') + (p && state.toAct === i ? ' turn' : '');
    const txt = p ? `${i + 1} · ${p.name}${act ? ` · ${act}` : ''}` : `${i + 1}번 앉기`; if (b.textContent !== txt) b.textContent = txt; // 관전 화면은 이름과 행동을 여기 한 곳에만 (예전엔 3D 이름표와 두 개씩 겹침)
  });
  requestAnimationFrame(seatLoop);
})();

// ---------- 서버 이벤트 ----------
socket.on('state', st => {
  const prev = state;
  const newHand = !prev || prev.handNo !== st.handNo;
  state = st; mySeat = st.you; stateAt = Date.now();
  readyAt = st.readyIn > 0 ? Date.now() + st.readyIn : 0;
  readyAbs = Date.now() + (st.readyIn || 0);
  rebuyAt = Date.now() + (st.rebuyIn || 0); if (!(st.rebuyLeft > 0) || st.rebuyIn > 0) rebuyShown = false;
  tourEnd = st.tourney && st.tourney.running && st.tourney.nextIn != null ? Date.now() + st.tourney.nextIn : null;
  world.applyState(st);
  if (prev?.croupier && st.croupier && prev.croupier.id !== st.croupier.id && prev.code === st.code) toast(`딜러 교대: ${st.croupier.id}번 ${DEALER_NAMES[st.croupier.id - 1] || ''}`);
  if (newHand && pendingDeal) { pendingDeal = false; world.dealAnim(st); }
  if (st.toAct === mySeat && (!prev || prev.toAct !== mySeat)) setTimeout(() => {
    if (state?.toAct !== mySeat) return; // 딜링 연출 사이에 차례가 넘어갔으면 알리지 않음
    const me = state.seats[mySeat];
    if (!me?.sitOut) turnAlert.start({ leftMs: world.turnEnd ? world.turnEnd - Date.now() : 30000, body: myTurnBody(state) });
    // 핸드 기록 창은 화면 전체(동작 버튼 포함)를 덮음 → 내 차례가 오면 닫고 알림 (예전엔 기록을 읽다 차례를 놓쳐 시간 초과)
    if (!$('#histPanel').classList.contains('hidden') && state?.toAct === mySeat) { $('#histClose').click(); toast('내 차례예요', true); }
  }, st.readyIn || 0);
  // 판·라운드가 바뀌면 지난 라운드에 열어 둔 레이즈 창·폴드 확인·예약은 모두 닫음 (남은 입력이 다음 라운드에 쓰이지 않게)
  if (newHand || prev.stage !== st.stage) {
    const me = st.seats[mySeat];
    if (!newHand && PRE.on && me?.inHand && !me.folded && !me.allIn && LIVE_STAGES.includes(st.stage)) toast(`새 카드가 깔려서 '${preName()}' 예약을 풀었어요`, true); // 예전엔 말없이 풀려서 예약한 줄 알고 있다가 시간이 지났음
    resetRaise(); $('#foldAsk').classList.add('hidden'); setPre(null);
  }
  updateHud();
});
socket.on('deal', () => { pendingDeal = true; });
socket.on('act', ev => {
  if (ev.seat === mySeat) { stopToggles(); setPre(null); if (ev.auto) toast(ev.type === 'fold' ? '시간이 지나 자동으로 폴드했어요' : '시간이 지나 자동으로 체크했어요', true); }
  world.playAction(ev);
});
socket.on('gesture', ({ seat, type, on, target }) => world.gesture(seat, type, on, target));
socket.on('look', ({ seat, yaw, pitch, ey, ep }) => world.setLook(seat, yaw, pitch, ey || 0, ep || 0));
socket.on('face', ({ seat, f }) => world.setFace(seat, f || null));
socket.on('ceremony', ({ seat, type }) => { if (seat !== mySeat) world.ceremony(seat, type); });
socket.on('handEnd', res => {
  if (!res || !state) return;
  world.handEnd(res, Object.keys(res.reveal || {}).length > 0 || state.stage === 'showdown' && state.seats.filter(p => p && p.inHand && !p.folded).length > 1);
  // 사람마다 딴 돈을 모두 더해 한 줄로 (예전엔 메인팟을 나눠 먹고 사이드팟을 따로 따면 '+18,933', '+400', '+1,200'처럼 여러 줄로 나뉨)
  const per = new Map();
  for (const p of res.pots) {
    if (p.returned && res.pots.length > 1) continue; // 콜 안 된 베팅이 돌아온 건 승리 알림 안 함
    p.winners.forEach(w => { const e = per.get(w) || { amt: 0, hand: p.hand }; e.amt += Math.floor(p.amount / p.winners.length); per.set(w, e); });
  }
  // 이긴 이유: 공개한 사람은 '원 페어 (A) · K 키커'까지
  const lab = showLabels(state, state.board.length), sum = new Map();
  for (const [w, e] of per) { const L = lab[w], h = L ? L.label + (L.kick ? ` · ${L.kick}` : '') : e.hand || '', k = e.amt + '|' + h, g = sum.get(k) || { names: [], amt: e.amt, h }; g.names.push(state.seats[w]?.name); sum.set(k, g); }
  // 나눠 먹으면 한 사람 몫으로 ('봇1, 봇2 각 +1,005'; 예전엔 전체 팟 금액이 떠서 각자 그만큼 받은 것처럼 보였음)
  for (const g of sum.values()) toast(`${g.names.join(', ')} ${g.names.length > 1 ? '각 ' : ''}+${g.amt.toLocaleString()}${g.h ? ` ${g.h}` : ''}`, true);
  if (res.pots.some(p => !(p.returned && res.pots.length > 1) && p.winners.includes(mySeat))) {
    sfx.win();
    cerWinHand = state.handNo; updateAfterHand(); // 이기면 세리머니 버튼이 뜸
  }
});

// ---------- HUD ----------
// 알림 자리: 보드 카드 바로 아래 빈 테이블. 거기가 좁으면(옆자리에서 볼 때 등) 위쪽 목록·차례 글자 밑 (딜러 얼굴과 카드를 덮지 않게)
function placeToast() {
  const t = $('#toast'), b = world && world.boardScreenRect && world.boardScreenRect(), h = t.offsetHeight || 44;
  const ah = $('#afterHand'), lim = ah && !ah.classList.contains('hidden') && ah.offsetParent !== null ? ah.getBoundingClientRect().top : innerHeight - (innerWidth <= 640 ? 170 : 110);
  let y = 0;
  if (b && b.bottom > innerHeight * 0.2 && b.bottom + 10 + h <= lim) y = b.bottom + 10;
  else if (innerWidth <= 640) {
    for (const id of ['tableInfo', 'seatBar']) { const e = $('#' + id); if (e && e.offsetParent !== null) { const r = e.getBoundingClientRect(); if (r.height > 2) y = Math.max(y, r.bottom + 6); } }
    if (b && y < b.bottom && y + h > b.top && b.top - 8 - h >= y) y = b.top - 8 - h;
  }
  if (y) t.style.setProperty('top', Math.round(y) + 'px', 'important'); else t.style.removeProperty('top');
}
function toast(msg, big) {
  placeToast();
  const d = document.createElement('div');
  d.textContent = msg; if (big) d.className = 'big';
  if (msg.length > 34) d.classList.add('wrap'); // 긴 알림은 줄을 바꿔 화면 안에 (예전엔 한 줄로 화면 밖까지 넘침)
  $('#toast').append(d);
  placeToast(); // 높이가 정해진 뒤 다시 자리 잡기
  setTimeout(() => d.remove(), 4600);
}

// ---------- 초대 링크 (방장) ----------
// 서버는 초대 토큰 원문을 만들 때 한 번만 보내 줌 → 이 기기에 방 코드별로 저장 (id 로 지금 링크인지 확인)
let lanUrls = [], lanPick = 0;
// PC 앱으로 띄운 서버: 앱이 만든 외부 접속 링크(Cloudflare 터널) 상태. 이 PC에서 연 화면(방장)만 받음. 웹 서버면 null
let tunnel = null;
// 빠른 터널(*.trycloudflare.com) 또는 집 PC 서버의 고정 주소 (https 도메인, 포트·경로 없음). 이 PC의 서버가 알려 준 값만 씀
const TUNNEL_RE = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
let board = ''; // 집 PC 서버의 주소 알림판 (GitHub Gist)
const BOARD_RE = /^https:\/\/gist\.github\.com\/(?:[A-Za-z0-9-]+\/)?[0-9a-f]{20,40}$/;
// 고정 링크 (번호 없는 링크 하나, GitHub Pages): 서버가 '페이지가 이 서버의 알림판을 읽는다'고 확인했을 때만 받음. 방 링크는 이 링크 + ?r=방번호
let fixedHome = '';
// PC 앱 설정 (Electron 앱으로 띄운 서버를 이 PC에서 열었을 때만): 집 서버 주소, 상시 서버, 주소 알림판
let desk = null;
function setNet(h) {
  if (typeof h.board === 'string') board = BOARD_RE.test(h.board) ? h.board : '';
  if (typeof h.fixed === 'string') { const f = h.fixed === PAGES_HOME ? h.fixed : ''; if (f !== fixedHome) { fixedHome = f; lanPick = 0; renderHostNet(); if (!$('#inviteModal').classList.contains('hidden')) renderInvite(true); } }
  if (h.desk && typeof h.desk === 'object') {
    const d = h.desk;
    desk = { home: String(d.home || ''), homeErr: String(d.homeErr || ''), board: d.board === true, boardErr: String(d.boardErr || ''), alwaysOn: d.alwaysOn === true, autostart: d.autostart === true, auto: ['checking', 'off'].includes(d.auto) ? d.auto : '' };
    renderHome();
  }
  if (Array.isArray(h.lan)) lanUrls = h.lan.filter(u => typeof u === 'string' && /^http:\/\/[\d.]+:\d+$/.test(u));
  if (h.tunnel && typeof h.tunnel === 'object') {
    const t = h.tunnel, ready = t.state === 'ready' && TUNNEL_RE.test(t.url || '');
    const changed = !tunnel || ready !== (tunnel.state === 'ready') || (ready && t.url !== tunnel.url);
    tunnel = { state: ready ? 'ready' : String(t.state || ''), url: ready ? t.url : '', slow: !!t.slow, limited: !ready && t.limited === true };
    if (changed) lanPick = 0; // 고를 수 있는 주소 목록이 바뀜 → 맨 위(인터넷 링크)로
  }
  renderHostNet();
  if (!$('#inviteModal').classList.contains('hidden')) renderInvite();
}
socket.on('netinfo', h => { if (h && typeof h === 'object') setNet(h); });
// ---------- PC 앱: 이 PC를 상시 서버로 · 주소 알림판 (방장 서버 칸 아래) ----------
function deskRows() {
  if (!desk) return '';
  const on = desk.alwaysOn;
  const always = `<div class="deskRow">🖥 이 PC를 상시 서버로: <b class="${on ? 'ok' : 'dim'}">${on ? '켜짐' : '꺼짐'}</b> <button id="deskAlways">${on ? '끄기' : '켜기'}</button>
<div class="dim">${on ? `창을 닫아도 작업 표시줄 아이콘(트레이)에서 계속 돌아요${desk.autostart ? ', 컴퓨터를 켜고 로그인하면 자동으로 켜져요' : ''}. 켜 둔 동안은 PC가 잠들지 않아요` : '켜면 창을 닫아도 서버가 계속 돌고, 로그인할 때 자동으로 켜져요. 친구들이 아무 때나 들어올 수 있어요'}</div></div>`;
  const brd = desk.board
    ? `<div class="deskRow">📌 주소 알림판: <b class="ok">연결됨</b> <button id="deskBoardOff">끊기</button>${board ? '' : '<div class="dim">인터넷 주소가 준비되면 알림판에 적어요</div>'}</div>`
    : `<div class="deskRow">📌 주소 알림판 연결 <span class="dim">(선택)</span><div class="dim">인터넷 주소는 앱을 다시 켤 때마다 바뀌어요. GitHub 토큰(Gist 읽기·쓰기)을 넣어 두면 새 주소를 알림판에 적어서, 친구 앱이 알아서 따라와요</div>
<div class="tokRow"><input id="deskTok" type="password" maxlength="300" placeholder="GitHub 토큰 붙여 넣기" autocomplete="off" spellcheck="false"><button id="deskBoardOn">연결</button></div></div>`;
  const err = desk.boardErr ? `<div class="bad">${esc(desk.boardErr)}</div>` : '';
  return always + brd + err;
}
function bindDeskRows(box) {
  const a = box.querySelector('#deskAlways');
  if (a) a.onclick = () => { a.disabled = true; socket.emit('desk', { op: 'alwaysOn', on: !desk.alwaysOn }); };
  const off = box.querySelector('#deskBoardOff');
  if (off) off.onclick = () => { off.disabled = true; socket.emit('desk', { op: 'board', token: '' }); };
  const go = box.querySelector('#deskBoardOn'), tok = box.querySelector('#deskTok');
  if (go && tok) {
    go.onclick = () => { const v = tok.value.trim(); if (!v) return; go.disabled = true; socket.emit('desk', { op: 'board', token: v }); tok.value = ''; };
    tok.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
  }
}

// ---------- PC 앱: 집 서버로 들어가기 (로비 맨 위) ----------
// 집 PC에서 늘 켜 둔 서버의 주소나 주소 알림판(GitHub Gist) 링크. 앱이 저장해 두고 다음부터 버튼 하나로 들어감.
// 알림판이면 지금 주소를 읽어서 들어감 (터널 주소·같은 와이파이 주소만). 직접 넣은 주소는 https 도메인이나 같은 와이파이 주소
const HOME_ERR = {
  bad: '서버 주소(https://…)나 고정 링크(https://ttangho-lee.github.io/…), 주소 알림판 링크(https://gist.github.com/…)를 넣어 주세요',
  board: '주소 알림판을 읽지 못했어요. 인터넷 연결과 링크를 확인해 주세요',
  pages: '고정 링크가 아직 집 서버와 연결되지 않았어요. 방장 PC의 로비 화면에 나오는 "고정 링크 연결하기"를 따라 해 주세요',
  noServer: '알림판에 아직 서버 주소가 없어요. 집 PC 서버가 켜져 있는지 확인해 주세요',
  fail: '집 서버에 들어가지 못했어요. 집 PC가 켜져 있고 서버가 돌고 있는지 확인해 주세요',
  invite: '초대 링크가 잘렸거나 이 앱이 들어갈 수 없는 서버예요. 방장에게 링크 전체를 다시 받아 주세요',
};
let homeAuto = new URLSearchParams(location.search).get('go') === 'home';
// 앱을 켜자마자(또는 메뉴의 '집 서버로 들어가기'): ?go=auto → 저장한 집 서버, 없으면 앱에 넣어 둔 집 서버(고정 링크와 같은 알림판)로 바로 들어감
let goAuto = new URLSearchParams(location.search).get('go') === 'auto';
if (homeAuto || goAuto) history.replaceState(null, '', location.pathname);
let autoMsg = ''; // 앱이 확인하기 전, 화면이 알림판을 읽는 동안·못 읽었을 때 보여 줄 글
const AUTO_ERR = {
  noServer: '집 서버가 꺼져 있어요. 집 PC가 켜져 있고 서버가 돌고 있는지 확인해 주세요. 아래에서 이 PC로 방을 열어도 돼요',
  board: '집 서버 주소를 읽지 못했어요. 인터넷 연결을 확인하고 다시 연결을 눌러 주세요',
  pages: '고정 링크가 아직 집 서버와 연결되지 않았어요',
  bad: '저장해 둔 집 서버 주소가 올바르지 않아요. 아래 칸에 다시 넣어 주세요',
};
// 집 서버 주소를 알아내서 앱에 넘김 → 앱이 그 서버가 켜져 있는지 확인하고 들어감 (꺼져 있으면 desk.auto 'off')
async function autoHome() {
  if (!desk || !isLoopbackPage()) return;
  autoMsg = '집 서버 주소를 확인하는 중…'; renderAuto();
  const r = desk.home ? await resolveHome(desk.home, fetchJson) : await resolveBuiltinHome(HOME_BOARD, fetchJson);
  if (r.error) {
    // 집 서버를 따로 정하지 않았고 앱에도 없으면: 조용히 이 PC 로비
    autoMsg = r.error === 'unset' && !desk.home ? '' : (AUTO_ERR[r.error] || AUTO_ERR.board);
    renderAuto(); return;
  }
  autoMsg = '';
  socket.emit('desk', { op: 'auto', url: r.url });
}
function renderAuto() {
  const el = $('#homeAuto');
  if (!el) return;
  const st = desk && desk.auto;
  let html = '';
  if (st === 'checking') html = `<div>🏠 <b>집 서버에 연결하는 중…</b> <button id="autoStop">이 PC에서 방 열기</button></div><div class="dim">집 서버를 방금 켰다면 1분쯤 걸릴 수 있어요</div>`;
  else if (st === 'off') html = `<div class="bad">집 서버가 꺼져 있어요</div><div class="dim">집 PC가 켜져 있고 서버가 돌고 있는지 확인해 주세요. 아래에서 이 PC로 방을 열어도 돼요</div><button id="autoRetry">다시 연결</button>`;
  else if (autoMsg) html = `<div class="${/중…$/.test(autoMsg) ? 'dim' : 'bad'}">${esc(autoMsg)}</div>${/중…$/.test(autoMsg) ? '' : '<button id="autoRetry">다시 연결</button>'}`;
  el.innerHTML = html;
  el.classList.toggle('hidden', !html);
  const stop = $('#autoStop'), retry = $('#autoRetry');
  if (stop) stop.onclick = () => { stop.disabled = true; socket.emit('desk', { op: 'autoCancel' }); };
  if (retry) retry.onclick = () => { retry.disabled = true; autoHome(); };
}
function renderHome() {
  const box = $('#homeBox');
  if (!desk || !isLoopbackPage()) { box.classList.add('hidden'); return; }
  if (document.activeElement !== $('#homeIn') && !$('#homeIn').value) $('#homeIn').value = desk.home;
  $('#homeErr').textContent = desk.homeErr ? (HOME_ERR[desk.homeErr] || desk.homeErr) : '';
  box.classList.remove('hidden');
  if (homeAuto && desk.home) { homeAuto = false; $('#homeGo').click(); }
  if (goAuto) { goAuto = false; autoHome(); }
  renderAuto();
  if (goLink) { const l = goLink; goLink = ''; openGoLink(l); }
}
async function fetchJson(u) { const res = await fetch(u, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }); if (!res.ok) throw new Error(res.status); return res.json(); }
async function openGoLink(link) {
  $('#homeErr').textContent = '';
  toast('받은 링크로 들어가는 중…');
  const r = await resolveAppLink(link, fetchJson, { self: SERVER_ORIGIN });
  if (r.error) { $('#homeErr').textContent = '받은 링크로 들어가지 못했어요. ' + (HOME_ERR[r.error] || HOME_ERR.bad); return; }
  if (r.local) { location.href = r.local; return; }
  socket.emit('desk', { op: 'open', url: r.url, room: r.room, token: r.token }); // 앱이 그 서버(이 PC 서버면 이 PC 로비)를 이 창에 엶
}
$('#homeGo').onclick = async () => {
  const v = $('#homeIn').value.trim();
  if (!v) { $('#homeErr').textContent = HOME_ERR.bad; return; }
  $('#homeGo').disabled = true; $('#homeErr').textContent = '';
  const r = await resolveHome(v, fetchJson);
  $('#homeGo').disabled = false;
  if (r.error) { $('#homeErr').textContent = HOME_ERR[r.error]; return; }
  $('#homeGo').textContent = '들어가는 중…';
  socket.emit('desk', { op: 'home', input: v, url: r.url }); // 앱이 저장하고 그 서버를 이 창에 엶
  setTimeout(() => { $('#homeGo').textContent = '들어가기'; }, 8000);
};
$('#homeIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('#homeGo').click(); });
// PC 앱 창에서 집 서버(다른 서버)를 보고 있을 때: 이 PC 로비로 돌아가는 버튼 (앱이 이 주소를 가로채서 이 PC 화면을 엶)
if (/\bHoldemNightDesktop\b/.test(navigator.userAgent) && !isLoopbackPage()) {
  $('#deskBack').classList.remove('hidden');
  $('#deskBack').onclick = () => { location.href = 'https://holdem-night.invalid/local'; };
}

// 로비의 '방장 서버' 칸 (PC 앱으로 띄운 서버를 이 PC에서 열었을 때만)
function renderHostNet() {
  const box = $('#hostNet');
  if (!box) return;
  if (!tunnel || !isLoopbackPage()) { box.classList.add('hidden'); return; }
  const st = tunnel.state;
  const net = st === 'ready' ? `<b class="ok">준비됨</b> · ${esc(serverLabel(tunnel.url))}${tunnel.slow ? ' <span class="dim">(연결 확인이 늦었어요)</span>' : ''}`
    : st === 'failed' ? `<b class="bad">못 만들었어요</b> <button id="tunnelRetry">다시 시도</button>${tunnel.limited ? '<div class="dim">Cloudflare가 잠시 막았어요. 몇 분 뒤에 다시 시도해 주세요</div>' : ''}`
    : st === 'off' ? '<b class="bad">꺼져 있어요</b>'
    : tunnel.limited ? '<span class="dim">Cloudflare가 잠시 막아서 기다렸다 다시 여는 중… (같은 와이파이는 지금도 돼요)</span>'
    : `<span class="dim">${st === 'retrying' ? '끊겨서 다시 여는 중…' : '만드는 중… (보통 10초 안쪽)'}</span>`;
  const lan = lanUrls.length ? esc(serverLabel(lanUrls[0])) : '<span class="dim">이 PC의 내부 네트워크 주소를 찾지 못했어요</span>';
  // 서버 주소 자체(로비): 방을 만들지 않은 친구도 들어와 방 목록에서 고르거나 자기 방을 만들 수 있음
  const srvRow = st === 'ready' ? `<div class="srvLink"><input readonly value="${esc(tunnel.url)}"><button data-copy="${esc(tunnel.url)}">주소 복사</button></div>` : '';
  // 고정 링크(GitHub Pages, 번호 없는 링크 하나): 페이지가 이 알림판을 읽으면 그 링크를, 아직이면 연결 방법(알림판 번호)을 보여 줌
  const bid = board ? board.split('/').pop() : '';
  const boardRow = fixedHome ? `<div>🔗 고정 링크: <a href="${esc(fixedHome)}" target="_blank" rel="noopener">${esc(fixedHome.replace(/^https:\/\//, ''))}</a> <button data-copy="${esc(fixedHome)}">복사</button><div class="dim">친구에게 이 링크 하나만 주면 돼요. 열면 지금 주소의 로비로 가고, 방을 만들면 초대 링크는 이 링크 뒤에 방 번호가 붙어요</div></div>`
    : bid ? `<div>🔗 고정 링크: <span class="dim">아직 연결 안 됨</span> · 알림판 번호 <code>${esc(bid)}</code> <button data-copy="${esc(bid)}">번호 복사</button><div class="dim">GitHub 저장소 Settings → Secrets and variables → Actions → Variables 에 HN_BOARD_ID 로 이 번호를 넣고, Actions 의 "고정 링크 페이지"를 다시 돌리면 몇 분 안에 연결돼요</div></div>` : '';
  box.innerHTML = `<div>🌐 인터넷 주소: ${net}</div>${srvRow}${boardRow}<div>📶 같은 와이파이: ${lan}</div><div class="dim">방을 만들면 초대 링크와 QR이 나와요</div>${deskRows()}`;
  box.classList.remove('hidden');
  box.querySelectorAll('button[data-copy]').forEach(b => b.onclick = () => navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('복사됨'), () => toast('길게 눌러 복사해 주세요')));
  bindDeskRows(box);
  const b = $('#tunnelRetry');
  if (b) b.onclick = () => { socket.emit('tunnelRetry'); tunnel.state = 'starting'; renderHostNet(); };
}
socket.on('invite', ({ code, id, token: t } = {}) => {
  if (!code || !id || !t) return;
  ls.set('hn_hostinv:' + code, JSON.stringify({ id, token: t }));
  if (!$('#inviteModal').classList.contains('hidden')) renderInvite();
});
function hostInvite() {
  const iv = state?.invite;
  if (!iv || !iv.on) return null;
  try { const v = JSON.parse(ls.get('hn_hostinv:' + state.code) || 'null'); return v && v.id === iv.id ? v.token : null; } catch (e) { return null; }
}
// 링크 앞부분: 보통은 이 서버 주소. 방장이 서버 PC에서 localhost 로 열었으면 같은 와이파이 주소를 고를 수 있게
function inviteBases() {
  const list = [];
  if (fixedHome) list.push({ base: fixedHome, label: '고정 링크', fixed: true });
  if (isLoopbackPage() && tunnel?.state === 'ready') list.push({ base: tunnel.url, label: `인터넷 (${serverLabel(tunnel.url)})` });
  if (isLoopbackPage()) lanUrls.forEach(u => list.push({ base: u, label: `같은 와이파이 (${serverLabel(u)})` }));
  list.push({ base: SERVER_ORIGIN, label: isLoopbackPage() ? `이 PC만 (${serverLabel(SERVER_ORIGIN)})` : serverLabel(SERVER_ORIGIN) });
  return list;
}
function currentInviteLink() {
  const iv = state?.invite, bases = inviteBases(), { base: b, fixed } = bases[Math.min(lanPick, bases.length - 1)];
  if (iv && !iv.required) return fixed ? fixedRoomLink(b, state.code) : b + '/r/' + state.code; // 서버가 초대 토큰을 요구하지 않음 (HN_REQUIRE_INVITE=0·테스트 방)
  const t = hostInvite();
  return t ? (fixed ? fixedRoomLink(b, state.code, t) : makeInviteLink(b, state.code, t)) : null;
}
function drawQR(text) {
  const cv = $('#inviteQR'), g = cv.getContext('2d');
  if (!text || typeof window.qrcode !== 'function') { cv.classList.add('hidden'); return; }
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), quiet = 4, cell = Math.max(2, Math.floor(232 / (n + quiet * 2)));
  cv.width = cv.height = (n + quiet * 2) * cell;
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + quiet) * cell, (y + quiet) * cell, cell, cell);
  cv.classList.remove('hidden');
}
let invKey = '';
function renderInvite(force) {
  if (!state) return;
  const iv = state.invite || { on: false, required: true };
  const link = currentInviteLink();
  const bases = inviteBases();
  const key = JSON.stringify([iv, link, lanPick, bases.length, state.listed, state.listAvail]);
  if (!force && key === invKey) return; // 상태가 올 때마다 다시 그리지 않음
  invKey = key;
  $('#invBases').innerHTML = bases.length > 1 ? bases.map((b, i) => `<button data-i="${i}" class="${i === lanPick ? 'on' : ''}">${esc(b.label)}</button>`).join('') : '';
  $('#invBases').querySelectorAll('button').forEach(b => b.onclick = () => { lanPick = +b.dataset.i; renderInvite(); });
  let note = '';
  if (!iv.required) note = '이 서버는 초대 토큰 없이 방 주소만으로 입장 요청을 받아요';
  else if (!iv.on) note = '초대 링크가 꺼져 있어요. 새 링크를 만들면 다시 친구를 부를 수 있어요';
  else if (!link) note = '이 기기에는 지금 초대 링크가 없어요. 새 링크를 만들면 예전에 보낸 링크는 더 이상 안 돼요';
  else note = '링크를 받은 사람은 누구나 입장 요청을 보낼 수 있고, 들어오는 건 방장이 허락해야 해요. 게임을 끝내거나 링크를 끄면 더는 안 돼요';
  if (isLoopbackPage() && tunnel && tunnel.state !== 'ready') note += tunnel.state === 'failed' || tunnel.state === 'off'
    ? '. 인터넷 링크를 못 만들었어요. 같은 와이파이 친구는 들어올 수 있고, 로비 화면에서 다시 시도할 수 있어요'
    : '. 인터넷 링크를 만드는 중이에요. 준비되면 여기 맨 위에 나와요';
  else if (isLoopbackPage() && bases.length === 1) note += '. 지금 주소(localhost)는 이 PC에서만 열려요. 친구가 들어오려면 터널 주소나 같은 와이파이 주소로 이 화면을 열어 주세요';
  $('#invNote').textContent = note;
  $('#invLink').value = link || '';
  $('#invLinkRow').classList.toggle('hidden', !link);
  $('#invShare').classList.toggle('hidden', !link || !navigator.share);
  $('#invOff').classList.toggle('hidden', !iv.required || !iv.on);
  $('#invNew').classList.toggle('hidden', !iv.required);
  $('#invNew').textContent = iv.on && link ? '🔄 새 링크로 바꾸기' : '🔗 새 링크 만들기';
  $('#invListed').classList.toggle('hidden', !state.listAvail);
  $('#invListed').textContent = state.listed ? '📋 로비 목록에 보이는 중 · 숨기기' : '📋 로비 목록에 안 보임 · 보이기';
  drawQR(link);
}
function openInvite() {
  if (!state) return;
  if (!state.isHost) { toast('초대 링크는 방장이 보낼 수 있어요. 방장에게 링크를 받아 주세요'); return; }
  lanPick = 0;
  $('#inviteModal').classList.remove('hidden');
  renderInvite(true);
}
$('#roomCode').onclick = openInvite;
$('#invClose').onclick = () => $('#inviteModal').classList.add('hidden');
$('#invCopy').onclick = () => { const u = $('#invLink').value; if (!u) return; navigator.clipboard?.writeText(u).then(() => toast('초대 링크 복사됨 · 카톡에 붙여넣기'), () => { $('#invLink').select(); toast('링크를 길게 눌러 복사해 주세요'); }); };
$('#invShare').onclick = async () => { const url = $('#invLink').value; if (!url) return; try { await navigator.share({ title: `홀덤 나잇 · 방 ${state.code}`, text: '같이 홀덤 치자! 링크 누르고 자리에 앉아줘', url }); } catch (e) {} };
$('#invNew').onclick = () => {
  if (state?.invite?.on && hostInvite() && !confirm('새 링크로 바꾸면 지금까지 보낸 링크로는 들어올 수 없어요. 바꿀까요?')) return;
  socket.emit('rotateInvite');
};
$('#invListed').onclick = () => socket.emit('setListed', { on: !state?.listed });
$('#invOff').onclick = () => { if (confirm('초대 링크를 끌까요? 이미 들어온 사람은 그대로 있고, 새로 들어오려는 사람만 막혀요')) socket.emit('revokeInvite'); };
// 게임 끝내기: 방이 사라지고 모두 로비로 (정산은 먼저)
$('#closeBtn').onclick = () => { if (confirm('게임을 끝내면 모두 나가고 방과 초대 링크가 사라져요. 정산이 필요하면 먼저 해 두세요. 끝낼까요?')) socket.emit('closeSession'); };
// 방장: 플레이어 내보내기 (앉은 사람 + 관전자). 누를 때 한 번 더 묻고 보냄
const LIVE_STAGES = ['preflop', 'flop', 'turn', 'river'];
function kickTargets(st) {
  const out = [];
  st.seats.forEach((p, i) => {
    if (!p || i === st.host) return;
    const live = p.inHand && !p.folded && LIVE_STAGES.includes(st.stage);
    out.push({ seat: i, name: p.name, live, note: `${p.chips.toLocaleString()}칩${live ? ' · 이번 판 참여 중' : ''}${!p.connected ? ' · 연결 끊김' : ''}` });
  });
  for (const w of st.watchers || []) out.push({ wid: w.id, name: w.name, note: '관전 중' });
  return out;
}
function renderKick() {
  const list = kickTargets(state);
  $('#kickList').innerHTML = list.length ? list.map((t, k) => `<div class="kr"><span><b>${esc(t.name)}</b><em>${esc(t.note)}</em></span><button data-k="${k}">내보내기</button></div>`).join('') : '<div class="none">내보낼 사람이 없어요</div>';
  $('#kickList').querySelectorAll('button').forEach(b => b.onclick = () => {
    const t = list[+b.dataset.k]; if (!t) return;
    if (!confirm(`${t.name}님을 내보낼까요?${t.live ? ' 이번 판은 폴드 처리돼요.' : ''} 10분 동안 다시 입장 요청을 할 수 없어요.`)) return;
    socket.emit('kick', t.seat != null ? { seat: t.seat } : { wid: t.wid });
  });
}
// 방장: 딜러 고르기 (판이 진행 중이면 이번 판이 끝난 뒤 바뀜). 딜러는 10판마다 저절로 교대
let croupierWant = null;
function renderCroupier() {
  const c = state?.croupier; if (!c) return;
  if (croupierWant === c.id) croupierWant = null;
  $('#croupierSub').textContent = `지금 딜러: ${c.id}번 ${DEALER_NAMES[c.id - 1] || ''} · ${c.hands}판째. 딜러는 10판마다 다른 딜러로 바뀌어요.${croupierWant ? ` 이번 판이 끝나면 ${croupierWant}번으로 바뀌어요.` : ' 판이 진행 중이면 그 판이 끝난 뒤 바뀌어요.'}`;
  $('#croupierList').innerHTML = DEALER_NAMES.map((n, i) => `<button data-id="${i + 1}" class="${c.id === i + 1 ? 'on' : croupierWant === i + 1 ? 'next' : ''}"><em>${i + 1}</em>${esc(n)}</button>`).join('');
  $('#croupierList').querySelectorAll('button').forEach(b => b.onclick = () => {
    const id = +b.dataset.id; if (!state?.isHost) return;
    croupierWant = id === state.croupier?.id ? null : id;
    socket.emit('setCroupier', { id }); renderCroupier();
  });
}
$('#croupierBtn').onclick = () => { if (!state?.isHost || !state.croupier) return; $('#croupierModal').classList.remove('hidden'); renderCroupier(); };
$('#croupierClose').onclick = () => $('#croupierModal').classList.add('hidden');
$('#kickBtn').onclick = () => { if (!state?.isHost) return; $('#kickModal').classList.remove('hidden'); renderKick(); };
$('#kickClose').onclick = () => $('#kickModal').classList.add('hidden');
// 방장이 나를 내보냄: 로비로 돌아가 안내
socket.on('kicked', ({ code, wait } = {}) => {
  if (code) { ss.del('hn_inv:' + code); ss.del('hn_ok:' + code); ss.del('hn_list:' + code); }
  try { sessionStorage.removeItem('hn_knock'); } catch (e) {}
  ss.set('hn_closedMsg', `방장이 방에서 내보냈어요. ${Math.ceil((wait || 600) / 60)}분 뒤에 다시 입장 요청을 할 수 있어요`);
  location.replace(lobbyUrl(quality));
});
socket.on('closed', ({ code } = {}) => {
  if (code) { ls.del('hn_hostinv:' + code); ss.del('hn_inv:' + code); ss.del('hn_ok:' + code); }
  ss.set('hn_closedMsg', state?.isHost ? '게임을 끝냈어요' : '방장이 게임을 끝냈어요');
  location.replace(lobbyUrl(quality));
});
{ const m = ss.get('hn_closedMsg'); if (m) { ss.del('hn_closedMsg'); $('#lobbyErr').textContent = m; } }
// ---------- 버전 확인 ----------
let helloTimer = null;
function showVersion(server) {
  $('#verSub').textContent = server ? `이 화면은 ${PROTOCOL}번 규격, 서버는 ${server}번 규격이에요. 새로고침해도 그대로면 앱을 업데이트하거나 방장에게 서버 업데이트를 부탁해 주세요` : '서버가 예전 버전이에요. 방장에게 서버 업데이트를 부탁해 주세요';
  $('#verModal').classList.remove('hidden');
}
$('#verReload').onclick = () => location.reload();
socket.on('connect', () => { clearTimeout(helloTimer); helloTimer = setTimeout(() => showVersion(null), 8000); });
socket.on('disconnect', () => clearTimeout(helloTimer));
socket.on('hello', h => {
  clearTimeout(helloTimer);
  if (!h || h.pv !== PROTOCOL) return showVersion(h?.pv || '?');
  lanUrls = [];
  setNet(h);
  lobbyHello(h);
});
socket.on('connect_error', e => { if (e?.data?.code === 'version') showVersion(e.data.server); });
// 소리·진동·다른 창 알림 (메뉴): 이 기기에 저장
function setMuted(on) { muted = on; $('#soundBtn').textContent = muted ? '🔇 소리 꺼짐' : '🔊 소리 켜짐'; Object.keys(sfx).forEach(k => { if (k[0] === '_') return; if (!sfx['_' + k]) sfx['_' + k] = sfx[k]; sfx[k] = muted ? () => {} : sfx['_' + k]; }); }
$('#soundBtn').onclick = () => { setMuted(!muted); lsStore.set('hn_muted', muted ? '1' : '0'); };
if (lsStore.get('hn_muted') === '1') setMuted(true);
const vibTxt = () => ($('#vibBtn').textContent = turnAlert.vib ? '📳 차례 진동 켜짐' : '📴 차례 진동 꺼짐');
$('#vibBtn').classList.toggle('hidden', !turnAlert.canVibrate);
vibTxt();
$('#vibBtn').onclick = () => { turnAlert.setVibrate(!turnAlert.vib); vibTxt(); };
const notifyTxt = () => ($('#notifyBtn').textContent = turnAlert.notify ? '🔔 다른 창일 때 차례 알림 켜짐' : '🔕 다른 창일 때 차례 알림 꺼짐');
$('#notifyBtn').classList.toggle('hidden', !turnAlert.canNotify);
notifyTxt();
$('#notifyBtn').onclick = async () => {
  const want = !turnAlert.notify, on = await turnAlert.setNotify(want);
  notifyTxt();
  if (want && !on) toast('알림이 막혀 있어요. 브라우저 주소창 왼쪽 자물쇠에서 알림을 허용해 주세요', true);
};
// 내 차례 불빛 (화면 테두리 빛 + 내 자리 위 조명): 끌 수 있음, 이 기기에 저장 (처음엔 켜짐)
let turnFlash = lsStore.get('hn_glow') !== '0';
const glowTxt = () => ($('#glowBtn').textContent = turnFlash ? '💡 내 차례 불빛 켜짐' : '🌑 내 차례 불빛 꺼짐');
const applyGlow = () => { world.noSelfTurnLight = !turnFlash; glowTxt(); syncTurnGlow(); };
$('#glowBtn').onclick = () => { turnFlash = !turnFlash; lsStore.set('hn_glow', turnFlash ? '1' : '0'); applyGlow(); };
applyGlow();
$('#startBtn').onclick = () => socket.emit('start');
$('#inviteBtn').onclick = openInvite;
$('#rebuyBtn').onclick = () => { rebuyOpen = true; updateRebuy(); };

let readyAbs = 0, specAt = 0;
// 느린 기기: 서버 기준 딜링 시간이 지나도 내 카드·보드 카드가 아직 날아가는 중이면 버튼을 조금 더 늦게 (최대 12초) — 카드보다 버튼이 먼저 뜨던 것
const cardsOk = () => world.cardsSettled() || Date.now() > readyAbs + 12000;
const PRE = new PreAction(); // 예약 액션: 누른 그 판·그 라운드에서만 (preact.js)
let readyAt = 0, preTimer = null, hudHand = { no: -1, board: 0, hole: false };
function myCtx() {
  const st = state, me = st?.seats[mySeat];
  if (!me) return null;
  const toCall = Math.max(0, st.currentBet - me.bet);
  const maxTo = me.bet + me.chips;
  return { st, me, toCall, maxTo, minTo: Math.min(maxTo, st.currentBet + st.minRaise) };
}

function updateHud() {
  const st = state; if (!st) return;
  const me = st.seats[mySeat];
  $('#roomCode b').textContent = st.code;
  $('#blinds').textContent = st.tourney ? `토너먼트 Lv${st.tourney.level} · ${st.tourney.sb}/${st.tourney.bb}` : `블라인드 ${st.sb}/${st.bb}`;
  renderLvl();
  $('#potTxt').textContent = st.pot ? `팟 ${st.pot.toLocaleString()}` : '';
  $('#potTxt').classList.toggle('hidden', !st.pot);
  // 내 칩·베팅은 숫자 HUD로 (3D 시선 표시는 상대 칩만)
  $('#myInfo').classList.toggle('hidden', !me);
  if (me) $('#myInfo').innerHTML = `<b>${me.chips.toLocaleString()}</b>` + (me.bet ? `<small>베팅 ${me.bet.toLocaleString()}</small>` : '');
  placeToast();
  // 누구 차례인지
  const ta = st.toAct >= 0 ? st.seats[st.toAct] : null;
  let turnTxt = !ta || Date.now() < readyAt ? '' : st.toAct === mySeat ? '내 차례' : `${ta.name} 차례`;
  if (st.bustSeats?.length && st.rebuyLeft > 0 && Date.now() >= rebuyAt) {
    const others = st.bustSeats.filter(s => s !== mySeat).map(s => st.seats[s]?.name);
    turnTxt = st.bustSeats.includes(mySeat) && rebuyDeclinedHand !== st.handNo ? '리바인할지 정해 주세요' : others.length ? `${others.join(', ')} 리바인 결정 대기 중` : '';
  }
  if (st.pauseAfterHand) turnTxt = (turnTxt ? turnTxt + ' · ' : '') + '⏸ 이번 판 끝나면 일시정지'; // 다들 곧 멈추는 걸 알 수 있게
  $('#turnTxt').textContent = turnTxt;
  $('#turnTxt').classList.toggle('mine', st.toAct === mySeat);
  $('#turnTxt').classList.toggle('hidden', !turnTxt);
  const players = st.seats.filter(Boolean);
  const tWin = st.tourney?.winner;
  const canStart = st.isHost && st.stage === 'waiting' && !tWin;
  $('#pauseBtn').classList.toggle('hidden', !st.isHost);
  $('#settleBtn').classList.toggle('hidden', !st.isHost);
  $('#closeBtn').classList.toggle('hidden', !st.isHost);
  $('#kickBtn').classList.toggle('hidden', !st.isHost);
  $('#croupierBtn').classList.toggle('hidden', !st.isHost || !st.croupier); // 예전 서버엔 딜러 교대가 없음
  if (!$('#croupierModal').classList.contains('hidden')) { if (st.isHost && st.croupier) renderCroupier(); else $('#croupierModal').classList.add('hidden'); }
  if (!$('#kickModal').classList.contains('hidden')) { if (st.isHost) renderKick(); else $('#kickModal').classList.add('hidden'); }
  if (!$('#inviteModal').classList.contains('hidden')) { if (st.isHost) renderInvite(); else $('#inviteModal').classList.add('hidden'); }
  $('#settleBtn').disabled = !st.paused; // 일시정지 상태에서만 정산
  $('#settleBtn').title = st.paused ? '' : '일시정지한 뒤에 정산할 수 있어요';
  $('#pauseBtn').classList.toggle('on', !!st.paused);
  $('#pauseBtn').classList.toggle('wait', !!st.pauseAfterHand);
  $('#pauseBtn').textContent = st.paused ? '▶ 재개' : st.pauseAfterHand ? '⏸ 이번 판 후 정지 (취소)' : '⏸ 일시정지';
  $('#settleBtn').textContent = st.paused ? '💰 정산' : '💰 정산 (일시정지 후)';
  updateRebuy();
  updPause();
  if (mySeat >= 0) specAt = 0; else specAt ||= Date.now();
  $('#specMsg').classList.toggle('hidden', mySeat >= 0 || (st.stage !== 'waiting' && Date.now() - specAt > 6000)); // 게임을 보고 있을 때는 안내가 테이블을 계속 덮지 않게
  document.body.classList.toggle('seated', mySeat >= 0);
  // 자리비움 표시
  const meS = st.seats[mySeat];
  $('#backBtn').classList.toggle('hidden', !(meS && meS.sitOut && meS.chips > 0 && !st.tourney?.winner)); // 칩이 없거나(토너먼트 탈락) 토너먼트가 끝났으면 '돌아오기'는 의미 없음 (예전엔 우승 표시 위에 계속 떠 있음)
  $('#awayBtn').textContent = meS && meS.sitOut ? '☕ 돌아오기' : '☕ 자리비움';
  $('#awayBtn').classList.toggle('hidden', !meS);
  renderSeatBar(st);
  // 방장: 대기 중이고 사람이 적으면 큰 초대 버튼
  $('#inviteBtn').classList.toggle('hidden', !(st.isHost && st.stage === 'waiting' && players.length < 9));
  // 방을 만든 사람은 바로 자리 고르기 창 (빈 첫 자리)
  if (!$('#sitModal').classList.contains('hidden')) renderSeatPick();
  // 방을 만든 사람: 앉기 창을 바로 띄우되 기본 자리는 딜러 맞은편(5번) — 창 안에서 다른 자리로 바꿀 수 있음
  if (autoSit && mySeat < 0) { autoSit = false; const i = [4, 3, 5, 2, 6, 1, 7, 0, 8].find(k => !st.seats[k]); if (i != null) seatEls[i].click(); }
  $('#peekBtn').classList.toggle('hidden', mySeat < 0);
  $('#boardBtn').classList.toggle('hidden', mySeat < 0);
  const gHide = mySeat < 0 || st.stage === 'showdown'; // 쇼다운 때는 숨김
  $('#gestures').classList.toggle('hidden', gHide); $('#gestBtn').classList.toggle('hidden', gHide); if (gHide) openGest(false);
  $('#standBtn').classList.toggle('hidden', !(me && (!me.inHand || me.folded || st.stage === 'waiting' || st.stage === 'showdown')));
  $('#startBtn').classList.toggle('hidden', !canStart || mySeat < 0);
  $('#startBtn').disabled = players.filter(p => p.chips > 0).length < 2;
  $('#startBtn').textContent = players.length < 2 ? '친구 기다리는 중…' : players.filter(p => p.chips > 0).length < 2 ? '칩 있는 사람이 2명 이상 필요해요' : '게임 시작';
  const waiting = st.stage === 'waiting' && !canStart;
  $('#waitMsg').classList.toggle('hidden', !waiting && !tWin || tWin != null && cardsOnTable()); // 우승 안내는 마지막 판 카드를 다 걷은 뒤에 (예전엔 보드 카드 위에 반투명하게 겹침)
  $('#waitMsg').classList.toggle('win', tWin != null);
  $('#waitMsg').textContent = tWin ? `🏆 ${tWin} 우승! 토너먼트가 끝났어요` : `방장이 시작하기를 기다리는 중 (${players.length}명)`;
  if (mySeat < 0 && !tWin) $('#waitMsg').classList.add('hidden');
  updateAfterHand();
  const betting = ['preflop', 'flop', 'turn', 'river'].includes(st.stage);
  const inHand = me && me.inHand && !me.folded && !me.allIn && betting;
  $('#actionPanel').classList.toggle('hidden', !inHand);
  if (!inHand) syncTurnGlow();
  if (!inHand) { $('#foldAsk').classList.add('hidden'); setPre(null); $('#raisePanel').classList.add('hidden'); return; }
  const c = myCtx();
  const myTurn = st.toAct === mySeat && Date.now() >= readyAt - 100 && !st.paused && cardsOk();
  if (!myTurn) $('#foldAsk').classList.add('hidden');
  $('#actionPanel').classList.toggle('myturn', myTurn);
  syncTurnGlow();
  // 내 차례가 아닐 땐 '체크 or 폴드' 예약만, 내 차례엔 액션 버튼만
  $('#preRow').classList.toggle('hidden', myTurn);
  document.querySelector('#actionPanel .btns').classList.toggle('hidden', !myTurn);
  // 예약 버튼: 낼 돈이 없으면 '체크 or 폴드'만 의미 있음. '콜 N'은 걸린 금액이 바뀌면 자동 취소
  const tc = Math.min(c.toCall, me.chips);
  const allinCall = tc >= me.chips && tc > 0;
  // 다른 라운드·다른 판으로 넘어갔거나 '콜 N' 금액이 바뀌었거나 콜이 곧 올인이면(숨긴 '아무거나 콜'로 전 재산 콜 방지) 예약 취소
  if (PRE.on) { const nm = preName(); if (!PRE.sync(st, { toCall: tc, allinCall })) { setPre(null); toast(`금액이 바뀌어서 '${nm}' 예약을 풀었어요`, true); } }
  $('#cofBtn').textContent = '체크 or 폴드';
  $('#preCallBtn').textContent = tc > 0 ? `콜 ${tc.toLocaleString()}${allinCall ? ' 올인' : ''}` : '체크';
  $('#anyCallBtn').classList.toggle('hidden', allinCall);
  ['#raiseBtn', '#callBtn', '#foldBtn'].forEach(q => ($(q).disabled = !myTurn));
  $('#callBtn').textContent = c.toCall > 0 ? (c.toCall >= me.chips ? `콜 올인 ${me.chips.toLocaleString()}` : `콜 ${c.toCall.toLocaleString()}`) : '체크';
  $('#raiseBtn').textContent = st.currentBet > 0 ? '레이즈' : '벳';
  if (c.maxTo <= st.currentBet || me.chips <= c.toCall) $('#raiseBtn').disabled = true;
  const sl = $('#raiseSlider');
  sl.min = c.minTo; sl.max = c.maxTo; sl.step = 1;
  if (!raiseTouched || +sl.value < c.minTo || +sl.value > c.maxTo) { sl.value = c.minTo; $('#raiseAmt').value = c.minTo; }
  updateRaiseGo();
  if (!myTurn) $('#raisePanel').classList.add('hidden');
  // 체크 or 폴드 예약 실행
  // 예약 액션: 바로 쏘지 않고 앞 사람 액션 뒤 잠깐 쉬었다가 실행 (사람처럼, 앞 사람 동작이 보이게)
  // 예약은 그 라운드에서 한 번만: 실행하든, 그사이 직접 액션했든, 라운드가 넘어갔든 실행 시점에 지움 (예전엔 남아서 다음 라운드에 저절로 나감)
  if (myTurn && PRE.on && !preTimer) {
    const key = roundKey(st);
    preTimer = setTimeout(() => {
      preTimer = null;
      const s2 = state, c2 = myCtx();
      if (!s2 || roundKey(s2) !== key) { setPre(null); return; }
      if (s2.toAct !== mySeat || !c2) return; // 그사이 직접 액션했으면 sendAction에서 이미 지움
      const a = PRE.take(s2, c2.toCall); setPre(null);
      if (a) sendAction(a);
    }, 1100 + Math.random() * 500);
  }
}
// ---------- 쇼다운 후: 세리머니 / 카드 공개 ----------
const SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };
const cardTxt = c => (c[0] === 'T' ? '10' : c[0]) + SUITS[c[1]];
let cerDoneHand = -1, cerWinHand = -1;
function updateAfterHand() {
  const st = state, me = st.seats[mySeat];
  const on = st.stage === 'showdown' && st.results && me;
  $('#afterHand').classList.toggle('hidden', !on);
  if (!on) return;
  $('#cerRow').classList.toggle('hidden', !(cerWinHand === st.handNo && cerDoneHand !== st.handNo));
  const fullReveal = st.seats.filter(p => p && p.inHand && !p.folded).length > 1;
  const canShow = me.inHand && !me.folded && me.hole && !fullReveal && !(me.shown && me.shown.every(Boolean));
  $('#showRow').classList.toggle('hidden', !canShow);
  if (canShow) {
    [0, 1].forEach(i => {
      const b = document.querySelector(`#showRow [data-s="${i}"]`);
      b.textContent = cardTxt(me.hole[i]); b.className = 'hc' + ('hd'.includes(me.hole[i][1]) ? ' red' : '');
      b.classList.toggle('hidden', !!(me.shown && me.shown[i]));
    });
  }
}
// 메뉴 (☰): 소리·화질·일어나기·일시정지·정산
$('#menuBtn').onclick = e => { e.stopPropagation(); $('#menu').classList.toggle('hidden'); };
document.addEventListener('pointerdown', e => { if (!$('#menu').contains(e.target) && e.target !== $('#menuBtn')) $('#menu').classList.add('hidden'); });
['#standBtn', '#pauseBtn', '#settleBtn', '#kickBtn', '#croupierBtn', '#closeBtn'].forEach(q => $(q).addEventListener('click', () => $('#menu').classList.add('hidden')));
document.querySelectorAll('#cerRow button').forEach(b => b.onclick = () => {
  if (!state || cerDoneHand === state.handNo) return;
  cerDoneHand = state.handNo; socket.emit('ceremony', { type: b.dataset.c }); world.ceremony(mySeat, b.dataset.c); updateAfterHand();
});
document.querySelectorAll('#showRow button').forEach(b => b.onclick = () => {
  socket.emit('show', { idx: b.dataset.s === 'both' ? [0, 1] : [+b.dataset.s] });
});

function updateRaiseGo() {
  const c = myCtx(); if (!c) return;
  const v = Math.max(c.minTo, Math.min(c.maxTo, Math.floor(+$('#raiseAmt').value) || c.minTo)); // 범위 밖 입력은 최소~올인으로 맞춤
  const verb = c.st.currentBet > 0 ? '레이즈' : '벳';
  $('#raiseGo').textContent = v >= c.maxTo ? `올인 ${c.maxTo.toLocaleString()}` : `${v.toLocaleString()}까지 ${verb}`;
}

let raiseTouched = false;
function resetRaise() { raiseTouched = false; $('#raisePanel').classList.add('hidden'); }
$('#foldBtn').onclick = () => {
  const c = myCtx();
  if (c && c.toCall === 0) { $('#foldAsk').classList.remove('hidden'); return; } // 체크할 수 있는데 폴드: 한 번 확인
  stopToggles(); sendAction({ type: 'fold' });
};
$('#askCheck').onclick = () => { $('#foldAsk').classList.add('hidden'); stopToggles(); sendAction({ type: 'check' }); };
$('#askFold').onclick = () => { $('#foldAsk').classList.add('hidden'); stopToggles(); sendAction({ type: 'fold' }); };
$('#askCancel').onclick = () => $('#foldAsk').classList.add('hidden');
$('#callBtn').onclick = () => { stopToggles(); sendAction({ type: 'call' }); };
const preName = () => ({ cof: '체크 or 폴드', any: '아무거나 콜' }[PRE.on] || (PRE.amt > 0 ? `콜 ${PRE.amt.toLocaleString()}` : '체크'));
function setPre(p) {
  const c = p && state ? myCtx() : null;
  if (p && c) PRE.set(p, state, Math.min(c.toCall, c.me.chips)); else PRE.clear();
  if (!PRE.on) { clearTimeout(preTimer); preTimer = null; }
  document.querySelectorAll('#preRow .pre').forEach(b => b.classList.toggle('on', b.dataset.p === PRE.on));
}
document.querySelectorAll('#preRow .pre').forEach(b => b.onclick = () => setPre(PRE.on === b.dataset.p ? null : b.dataset.p));
// 액션 보내기: 예약은 항상 지우고(직접 액션한 뒤 예약이 남아 다음 라운드에 저절로 나가던 것), 지금 판·라운드를 붙여 보냄
// (서버는 판·라운드가 다르면 버림 → 라운드가 넘어가는 순간 눌린 액션이 다음 라운드에 쓰이지 않음)
function sendAction(a) { setPre(null); socket.emit('action', stamp(a, state)); }
// 자리비움 / 돌아오기
$('#awayBtn').onclick = () => { socket.emit(state?.seats[mySeat]?.sitOut ? 'back' : 'sitOut'); $('#menu').classList.add('hidden'); };
$('#backBtn').onclick = () => socket.emit('back');
$('#raiseBtn').onclick = () => $('#raisePanel').classList.toggle('hidden');
$('#raiseBack').onclick = () => $('#raisePanel').classList.add('hidden');
// 슬라이더·프리셋 금액은 SB 단위로 맞춤 (예전엔 1 단위라 '3,517까지 레이즈'처럼 칩으로 못 만드는 금액이 나옴). 최소·올인은 그대로
function snapBet(v, c) {
  const step = Math.max(1, c.st.sb || 1);
  if (v >= c.maxTo - step / 2) return c.maxTo;
  return Math.max(c.minTo, Math.min(c.maxTo, Math.round(v / step) * step));
}
$('#raiseSlider').oninput = e => { raiseTouched = true; const c = myCtx(); const v = c ? snapBet(+e.target.value, c) : +e.target.value; $('#raiseAmt').value = v; updateRaiseGo(); };
$('#raiseAmt').oninput = e => { raiseTouched = true; $('#raiseSlider').value = e.target.value; updateRaiseGo(); };
document.querySelectorAll('.presets button').forEach(b => b.onclick = () => {
  const c = myCtx(); if (!c) return;
  const potAfter = c.st.pot + c.toCall;
  const v = { min: c.minTo, half: c.st.currentBet + Math.round(potAfter / 2), tq: c.st.currentBet + Math.round(potAfter * 0.75), pot: c.st.currentBet + potAfter, allin: c.maxTo }[b.dataset.p];
  const val = b.dataset.p === 'min' || b.dataset.p === 'allin' ? Math.max(c.minTo, Math.min(c.maxTo, v)) : snapBet(v, c);
  raiseTouched = true; $('#raiseSlider').value = val; $('#raiseAmt').value = val; updateRaiseGo();
});
$('#raiseGo').onclick = () => {
  const c = myCtx(); if (!c) return;
  const v = Math.max(c.minTo, Math.min(c.maxTo, Math.floor(+$('#raiseAmt').value) || c.minTo));
  stopToggles();
  sendAction(v >= c.maxTo ? { type: 'allin' } : { type: 'raise', amount: v });
  resetRaise();
};
// PC 단축키: F 폴드, C 체크/콜, R 레이즈 창, Enter 레이즈 확정
window.addEventListener('keydown', e => {
  if (document.activeElement.tagName === 'INPUT' && e.key !== 'Enter') return;
  const k = e.key.toLowerCase();
  const enabled = q => !$(q).disabled && !$('#actionPanel').classList.contains('hidden');
  if (k === 'f' && enabled('#foldBtn')) $('#foldBtn').click();
  else if (k === 'c' && enabled('#callBtn')) $('#callBtn').click();
  else if (k === 'r' && enabled('#raiseBtn')) $('#raiseBtn').click();
  else if (k === 'enter' && !$('#raisePanel').classList.contains('hidden')) $('#raiseGo').click();
});
// 내 차례 남은 시간 바 + 차례 알림 (10초 남으면 빨갛게·경고음 한 번, 차례가 끝나면 탭 제목 깜빡임·알림 정리)
setInterval(() => {
  const bar = $('#myTimer');
  const on = state && state.toAct === mySeat && world.turnEnd && Date.now() >= readyAt;
  bar.classList.toggle('hidden', !on);
  let low = false;
  if (on) { const left = Math.max(0, world.turnEnd - Date.now()); bar.firstElementChild.style.width = Math.min(100, left / 300) + '%'; low = left < WARN_MS; turnAlert.tick(left); }
  else if (!(state && state.toAct === mySeat)) turnAlert.stop();
  bar.classList.toggle('low', low);
  $('#turnTxt').classList.toggle('low', low);
  syncTurnGlow(low);
}, 200);
// 화면 테두리 빛: 동작 버튼을 누를 수 있는 동안 화면 가장자리가 은은하게 빛남 (10초 남으면 빨갛게)
function syncTurnGlow(low) {
  const on = turnFlash && !!state && state.toAct === mySeat && $('#actionPanel').classList.contains('myturn') && !$('#actionPanel').classList.contains('hidden');
  const g = $('#turnGlow');
  g.classList.toggle('on', on);
  if (low != null) g.classList.toggle('low', on && low);
}
// 다른 창일 때 뜨는 알림 글: 낼 돈
function myTurnBody(st) {
  const me = st.seats[mySeat]; if (!me) return '';
  const toCall = Math.min(Math.max(0, st.currentBet - me.bet), me.chips);
  return (toCall > 0 ? `콜 ${toCall.toLocaleString()}` : '체크할 수 있어요') + ` · 팟 ${(st.pot || 0).toLocaleString()}`;
}
// 일시정지 안내: 쇼다운 공개 카드가 테이블에 있는 동안은 띄우지 않음 (예전엔 테이블 가운데에서 보드·공개 카드를 덮음)
// 폰: 동작 버튼은 하나로 접어 두고(🙂), 보드 카드 아래 오른쪽에 둠. 누르면 옆으로 펼쳐짐 (예전엔 세로 줄이 다섯 번째 보드 카드를 가림)
const phoneUi = () => innerWidth <= 640 || innerHeight <= 500;
function placeGest() {
  const gb = $('#gestBtn'), gs = $('#gestures');
  if (!phoneUi()) { gb.style.removeProperty('top'); gs.style.removeProperty('top'); return; }
  const b = world.boardScreenRect && world.boardScreenRect(), H = innerHeight, tall = innerWidth <= 640;
  let y = tall ? H * 0.55 : H * 0.42;
  if (b && tall) y = b.right > innerWidth - 60 ? b.bottom + 12 : Math.max(b.top, H * 0.3);
  y = Math.round(Math.max(tall ? 190 : 60, Math.min(y, H - (tall ? 330 : 190))));
  gb.style.top = y + 'px';
  // 펼친 칸이 보드 카드를 덮으면 카드 아래로, 아래가 좁으면 카드 위로 (맨 끝 자리에서는 버튼이 카드 옆에 있음)
  const w = gs.offsetWidth || 214, h = gs.offsetHeight || 110, x1 = innerWidth - 62;
  if (b && b.right > x1 - w - 6 && b.left < x1 + 6 && y < b.bottom + 6 && y + h > b.top - 6) {
    const tops = ['#chatMiniForm', '#actionPanel', '#peekBtn'].map(q => $(q)).filter(e => e && e.offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.height > 1).map(r => r.top);
    const floor = Math.min(H, ...tops) - 8, below = b.bottom + 12, above = b.top - 12 - h, tt = $('#turnTxt').getBoundingClientRect();
    if (below + h <= floor) y = Math.round(below); else if (above >= Math.max(tt.bottom, 0) + 6) y = Math.round(above);
  }
  gs.style.setProperty('top', y + 'px', 'important');
}
function openGest(on) { $('#gestures').classList.toggle('open', on); $('#gestBtn').classList.toggle('open', on); }
function cardsOnTable() { return !!state && state.stage === 'showdown' && !world.cardsCollected; }
function updPause() {
  $('#pauseOverlay').classList.toggle('hidden', !(state && state.paused) || cardsOnTable());
  const tw = state && state.tourney && state.tourney.winner;
  if (tw != null) $('#waitMsg').classList.toggle('hidden', cardsOnTable());
}
setInterval(() => { updPause(); if (state) placeGest(); }, 300);
// 딜링 연출이 끝나면 버튼 활성화
let lastUp = -1;
setInterval(() => {
  if (state && readyAt && Date.now() >= readyAt - 100 && readyAt > 0) { readyAt = -1; updateHud(); }
  const up = world.faceUpBoard(); if (state && up !== lastUp) { lastUp = up; updateHud(); } // 보드 카드가 뒤집힐 때 공개 패널 족보 갱신
  if (state && state.toAct === mySeat && !$('#actionPanel').classList.contains('myturn') && !$('#actionPanel').classList.contains('hidden') && Date.now() >= readyAt - 100 && cardsOk()) updateHud(); // 카드가 다 놓이면 버튼
}, 150);

// ---------- 시선으로 칩 금액 보기 ----------
let mouseNdc = null, tapTip = null;
const tip = $('#gazeTip');
window.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') mouseNdc = { x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 }; });
(function gazeLoop() {
  let g = null;
  if (tapTip && performance.now() < tapTip.until) g = world.gazeAt(tapTip.ndc);
  else g = world.gazeAt(mouseNdc || { x: 0, y: 0 });
  if (g) { tip.textContent = g.text; tip.style.left = g.x * 100 + '%'; tip.style.top = g.y * 100 + '%'; tip.classList.remove('hidden'); }
  else tip.classList.add('hidden');
  setTimeout(gazeLoop, 120);
})();

// ---------- 내 동작 ----------
// 오른쪽 동작 버튼: 항상 세로로 나열
// 다른 동작을 하면 켜져 있던 칩 셔플·톡톡은 끔
function stopToggles() {
  const ch = world.selfChar();
  document.querySelectorAll('#gestures [data-toggle].on').forEach(x => {
    x.classList.remove('on'); if (ch) ch.held[x.dataset.g] = false;
    socket.emit('gesture', { type: x.dataset.g, on: false });
  });
}
let boarding = false;
function setBoard(on) {
  if (boarding === on) return;
  boarding = on; $('#boardBtn').classList.toggle('on', on);
  document.body.classList.toggle('boardview', on); // 세로 화면에서 오른쪽 동작 버튼 줄이 리버 카드를 가리지 않게
  const ch = world.selfChar(); if (ch) { ch.held.board = on; if (on) ch.oneShot = null; }
  if (on) stopToggles();
  socket.emit('gesture', { type: 'board', on });
}
const bb = $('#boardBtn');
bb.addEventListener('pointerdown', e => { e.preventDefault(); try { bb.setPointerCapture(e.pointerId); } catch (_) {} setBoard(true); });
bb.addEventListener('pointerup', () => setBoard(false));
bb.addEventListener('pointercancel', () => setBoard(false));
bb.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => { if (e.code === 'KeyB' && !e.repeat && document.activeElement.tagName !== 'INPUT') setBoard(true); });
window.addEventListener('keyup', e => { if (e.code === 'KeyB') setBoard(false); });
let peeking = false;
function setPeek(on) {
  if (peeking === on) return;
  peeking = on;
  $('#peekBtn').classList.toggle('on', on);
  const ch = world.selfChar();
  if (ch) ch.held.peek = on;
  socket.emit('gesture', { type: 'peek', on });
}
const pk = $('#peekBtn');
pk.addEventListener('pointerdown', e => { e.preventDefault(); unlockAudio(); try { pk.setPointerCapture(e.pointerId); } catch (_) {} setPeek(true); });
pk.addEventListener('pointerup', () => setPeek(false));
pk.addEventListener('pointercancel', () => setPeek(false));
pk.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => { if (e.code === 'Space' && !e.repeat && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); setPeek(true); } });
window.addEventListener('keyup', e => { if (e.code === 'Space') setPeek(false); });

// 맥주 던지기: 버튼을 누르면 던질 사람을 고름 (내 화면 왼쪽부터 오른쪽 순서, 맨 아래 딜러). 잔을 다시 채우는 3초 동안은 못 던짐
let beerReady = 0;
function closeBeerPick() { $('#beerPick').classList.add('hidden'); }
function openBeerPick() {
  const list = $('#beerList'); list.innerHTML = '';
  const others = (state?.seats || []).map((p, i) => ({ p, i })).filter(o => o.p && o.i !== mySeat)
    .map(o => ({ ...o, x: world.seatScreenX(o.i) })).sort((a, b) => a.x - b.x);
  const add = (label, sub, target) => {
    const b = document.createElement('button');
    b.textContent = label; if (sub) { const s = document.createElement('small'); s.textContent = sub; b.append(s); }
    b.onclick = () => { closeBeerPick(); throwBeer(target); };
    list.append(b);
  };
  others.forEach(o => add(o.p.name, o.x < -0.35 ? '왼쪽' : o.x > 0.35 ? '오른쪽' : '앞', o.i));
  add('딜러', '', -1);
  $('#beerPick').classList.remove('hidden');
}
function throwBeer(target) {
  if (Date.now() < beerReady || !world.selfChar()) return;
  beerReady = Date.now() + 3200;
  const btn = document.querySelector('#gestures [data-g="beer"]'); btn.classList.add('cool'); setTimeout(() => btn.classList.remove('cool'), 3200);
  stopToggles();
  world.gesture(mySeat, 'beer', true, target);
  socket.emit('gesture', { type: 'beer', on: true, target });
}
$('#beerCancel').onclick = closeBeerPick;
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeBeerPick(); });
document.addEventListener('pointerdown', e => { if (!$('#beerPick').classList.contains('hidden') && !e.target.closest('#beerPick, #gestures')) closeBeerPick(); });
// 내가 맞으면: 화면에 맥주 방울이 튀었다가 흘러내림
world.onBeerHit = () => {
  let d = $('#beerHit');
  if (!d) { d = document.createElement('div'); d.id = 'beerHit'; document.body.append(d); }
  const blobs = [];
  for (let i = 0; i < 16; i++) {
    const x = 15 + Math.random() * 70, y = 10 + Math.random() * 70, r = 3 + Math.random() * 9;
    blobs.push(`radial-gradient(circle at ${x}% ${y}%, rgba(255,240,200,0.6) 0, rgba(231,161,40,0.5) ${r * 0.3}vmin, rgba(214,140,30,0.42) ${r * 0.55}vmin, rgba(190,120,20,0) ${r * 0.68}vmin)`);
  }
  d.style.background = blobs.join(',') + ', radial-gradient(ellipse at 50% 45%, rgba(231,161,40,0.18), rgba(231,161,40,0) 70%)';
  d.classList.remove('on'); void d.offsetWidth; d.classList.add('on');
};

$('#gestBtn').onclick = () => { placeGest(); openGest(!$('#gestures').classList.contains('open')); };
document.addEventListener('pointerdown', e => { if ($('#gestures').classList.contains('open') && !e.target.closest('#gestures, #gestBtn, #beerPick')) openGest(false); });
document.querySelectorAll('#gestures button').forEach(b => b.onclick = () => {
  if (b.dataset.g !== 'beer') setTimeout(() => openGest(false), 180);
  const g = b.dataset.g, ch = world.selfChar();
  if (!ch) return;
  if (b.dataset.pick) { if ($('#beerPick').classList.contains('hidden')) openBeerPick(); else closeBeerPick(); return; }
  closeBeerPick();
  if (b.dataset.toggle) {
    const on = !b.classList.contains('on');
    // 칩/톡톡은 한 손이라 하나만
    document.querySelectorAll('#gestures [data-toggle]').forEach(x => {
      if (x !== b && x.classList.contains('on')) { x.classList.remove('on'); ch.held[x.dataset.g] = false; socket.emit('gesture', { type: x.dataset.g, on: false }); }
    });
    b.classList.toggle('on', on);
    if (on) ch.oneShot = null; // 진행 중이던 동작은 멈추고 시작
    ch.held[g] = on;
    socket.emit('gesture', { type: g, on });
  } else {
    stopToggles();
    world.gesture(mySeat, g, true);
    socket.emit('gesture', { type: g, on: true });
  }
});

// ---------- 시점 (드래그) ----------
const look = { yaw: 0, pitch: 0 };
let drag = null, lastSent = 0;
const canvas = $('#c');
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: 0 }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (camHead()) { drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; return; } // 카메라 시선 중엔 고개가 시야를 정함
  const k = 0.0045;
  look.yaw = Math.max(-1.3, Math.min(1.3, look.yaw + (e.clientX - drag.x) * k));
  look.pitch = Math.max(-0.55, Math.min(0.45, look.pitch - (e.clientY - drag.y) * k));
  drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
  drag.x = e.clientX; drag.y = e.clientY;
  const ch = world.selfChar();
  if (ch) { ch.look.yaw = look.yaw; ch.look.pitch = look.pitch; }
  const now = performance.now();
  if (now - lastSent > 100) { lastSent = now; socket.emit('look', lookMsg()); }
});
const endDrag = e => {
  if (drag && drag.moved < 8 && e && e.pointerType !== 'mouse') tapTip = { ndc: { x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 }, until: performance.now() + 2500 };
  if (drag && !camHead()) socket.emit('look', lookMsg()); drag = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('dblclick', () => { if (cam.on) { cam.recenter(); if (camHead()) return; } look.yaw = 0; look.pitch = 0; const ch = world.selfChar(); if (ch) { ch.look.yaw = 0; ch.look.pitch = 0; } socket.emit('look', lookMsg()); });

// ---------- 시점 (웹캠 시선 추적, 시험판) ----------
// 카메라로 고개 방향을 읽어 위의 look 값을 대신 채움 (드래그와 같은 값·같은 범위라 카드 보기·보드 보기·동작의 고개 움직임은 그대로 위에 더해짐)
// 영상은 이 기기 안에서만 처리하고 서버로는 각도 숫자(고개 yaw·pitch, 눈동자 ey·ep)만 0.1초마다 보냄
// 게임 쪽 부호: look.yaw + 는 캐릭터의 왼쪽(드래그를 오른쪽으로 끌 때), look.pitch + 는 아래 → 사용자 기준 값(오른쪽 +, 위 +)을 바꿔 넣음
const YAW_SIGN = -1;
const cam = new HeadTracker({ onState: (s, info) => camState(s, info) });
let camSent = 0, camLast = null, faceSent = 0, faceLast = null, faceLive = false;
// 카메라로 쓸 기능: 고개(시야 돌리기)·눈동자·표정을 각각 켜고 끔. 이 기기에 저장 (hn_camOpt). 처음엔 셋 다 켬
// 카메라는 하나만 켜서 같은 얼굴 인식 결과를 셋이 나눠 씀 (기능을 더 켜도 인식 부담은 같음)
const camOpt = { head: true, eye: true, face: true };
try { const o = JSON.parse(localStorage.getItem('hn_camOpt') || 'null'); if (o) for (const k in camOpt) if (typeof o[k] === 'boolean') camOpt[k] = o[k]; } catch (e) {}
const camHead = () => cam.on && camOpt.head;
const anyCamOpt = () => camOpt.head || camOpt.eye || camOpt.face;
// 지금 보낼 시선 값: 고개(드래그든 카메라든) + 눈동자(눈동자 기능을 켰을 때만)
let gazeOut = { ey: 0, ep: 0 };
function lookMsg() { return { yaw: +look.yaw.toFixed(3), pitch: +look.pitch.toFixed(3), ey: +gazeOut.ey.toFixed(3), ep: +gazeOut.ep.toFixed(3) }; }
function syncCamOpts() {
  document.querySelectorAll('.camOpt').forEach(el => { el.checked = !!camOpt[el.dataset.k]; });
  $('#camSensRow').classList.toggle('off', !camOpt.head);
  $('#camYes').disabled = !anyCamOpt();
}
function setCamOpt(k, v) {
  camOpt[k] = v;
  try { localStorage.setItem('hn_camOpt', JSON.stringify(camOpt)); } catch (e) {}
  syncCamOpts();
  const ch = world.selfChar();
  // 끈 기능은 바로 평소 상태로 되돌려 보냄 (다른 사람 화면에서 고개·눈이 마지막 값에 멈춰 있지 않게)
  if (k === 'head' && !v) { look.yaw = 0; look.pitch = 0; if (ch) { ch.look.yaw = 0; ch.look.pitch = 0; } }
  if (k === 'eye' && !v) { gazeOut = { ey: 0, ep: 0 }; if (ch) { ch.gaze.yaw = 0; ch.gaze.pitch = 0; } }
  if ((k === 'head' || k === 'eye') && !v) setTimeout(() => socket.emit('look', lookMsg()), 120);
  if (k === 'face' && !v) faceOff();
  if (cam.on && !anyCamOpt()) { cam.stop(); toast('고른 기능이 없어서 카메라를 껐어요'); }
  if (cam.on) camState(cam.state);
}
function faceOff() {
  const ch = world.selfChar(); if (ch) ch.selfFace = null;
  if (faceLive) { socket.emit('face', { f: null }); faceLive = false; faceLast = null; }
}
document.querySelectorAll('.camOpt').forEach(el => el.addEventListener('change', () => setCamOpt(el.dataset.k, el.checked)));
syncCamOpts();
// 감도 %: 예전 기본(배율 8)에서 시야가 돌아가던 정도를 100% 로 봄. 기본 85%
// 저장값 hn_camSens2 = %. 예전 저장값(hn_camSens, 배율 4~14)은 기본 감도를 바꾸기 전 값이라 버림 (모두 새 기본 85% 에서 시작)
let camPct = DEFAULT_SENS_PCT;
try { const v2 = Number(localStorage.getItem('hn_camSens2')); if (v2 >= 40 && v2 <= 150) camPct = v2; } catch (e) {}
function setCamPct(p) { camPct = Math.max(40, Math.min(150, p)); cam.set({ sens: sensFromPct(camPct) }); $('#camSens').value = camPct; $('#camSensV').textContent = camPct + '%'; }
setCamPct(camPct);
const CAM_TXT = { starting: '카메라 켜는 중…', loading: '얼굴 인식 준비 중…', calibrating: '화면 정면을 봐 주세요', tracking: '카메라 켜짐', noface: '얼굴을 찾는 중…' };
const camFeatTxt = () => [camOpt.head && '고개', camOpt.eye && '눈', camOpt.face && '표정'].filter(Boolean).join('·');
const CAM_ERR = {
  insecure: '카메라는 https 주소나 이 컴퓨터(localhost)로 연 화면에서만 쓸 수 있어요',
  nodevice: '이 브라우저에서는 카메라를 쓸 수 없어요', old: '이 브라우저에서는 카메라 시선을 쓸 수 없어요',
  denied: /Electron\//.test(navigator.userAgent) // PC 앱: 주소창이 없고, 막혔다면 운영체제 설정에서 막힌 것
    ? "카메라 사용이 막혀 있어요. 컴퓨터 설정의 개인정보 보호 > 카메라에서 Hold'em Night 를 허용해 주세요"
    : '카메라 사용이 막혀 있어요. 주소창 왼쪽 아이콘에서 카메라를 허용해 주세요', nocamera: '카메라를 찾지 못했어요',
  camera: '카메라를 켜지 못했어요. 다른 앱이 카메라를 쓰고 있을 수 있어요', model: '얼굴 인식을 불러오지 못했어요', worker: '얼굴 인식을 불러오지 못했어요',
  detect: '이 브라우저에서는 얼굴 인식이 돌아가지 않아요. 크롬이나 엣지 최신 버전에서 다시 켜 주세요',
  timeout: '얼굴 인식 파일을 받는 데 너무 오래 걸려요. 게임 서버와의 연결이 느린지 확인하고 다시 켜 주세요',
  slow: '화면이 느려져서 카메라 시선을 껐어요. 다시 마우스 드래그로 돌려요',
};
// 얼굴 인식 실패 이유를 짧게: 작업자/화면 × GPU/CPU 네 번 시도한 오류(콘솔에 전부 남김) 중 겹치는 건 한 번만, 흔한 건 쉬운 말로
// (예전엔 네 오류를 그대로 이어 붙여 알림이 화면 밖으로 넘쳤음)
function camWhy(msg) {
  const parts = [...new Set(String(msg).split(' / ').map(x => x.replace(/^(작업자|화면): /, '').replace(/^(GPU|CPU): /, '').trim()).filter(Boolean))];
  const plain = parts.map(x => /fetch|network|load failed|404/i.test(x) ? '게임 서버에서 얼굴 인식 파일을 받지 못함'
    : /webgl|gpu|context/i.test(x) ? '이 브라우저에서 그래픽(WebGL)을 쓸 수 없음'
    : /시간|timeout/i.test(x) ? '불러오는 데 너무 오래 걸림' : x.slice(0, 60));
  return [...new Set(plain)].slice(0, 2).join(' / ');
}
function camState(s, info) {
  const on = s !== 'off' && s !== 'error';
  $('#camPill').classList.toggle('hidden', !on);
  $('#camPill').classList.toggle('live', s === 'tracking');
  $('#camTxt').textContent = s === 'tracking' ? '카메라: ' + camFeatTxt() : CAM_TXT[s] || '';
  $('#camBtn').textContent = on ? '📷 카메라 끄기' : '📷 카메라로 고개·눈·표정 (시험)';
  const miss = s === 'error' ? cam.missing || [] : [];
  // 못 받은 파일을 확인했으면 그걸 이유로 (npm 부품이 없으면 고칠 방법까지)
  if (miss.some(m => m.npm)) toast('얼굴 인식 부품이 게임 서버에 없어요. 게임 폴더에서 npm install 을 한 번 하고 서버(또는 PC 앱)를 다시 켜 주세요', true);
  else if (miss.length) toast(CAM_ERR.model + ' (이유: 게임 서버에서 ' + miss.slice(0, 2).map(m => m.file + (m.status ? '(' + m.status + ')' : '(연결 끊김)')).join(', ') + ' 파일을 받지 못함)', true);
  else if (s === 'error') toast((CAM_ERR[info] || CAM_ERR.camera) + (cam.errMsg && (info === 'model' || info === 'worker' || info === 'detect') ? ' (이유: ' + camWhy(cam.errMsg) + ')' : ''), true);
  if (info === 'slower') toast('화면이 조금 느려서 얼굴 인식 횟수를 줄였어요');
  if (!on) {
    if (camOpt.head) { look.yaw = 0; look.pitch = 0; }
    gazeOut = { ey: 0, ep: 0 };
    const ch = world.selfChar(); if (ch) { ch.look.yaw = look.yaw; ch.look.pitch = look.pitch; ch.gaze.yaw = 0; ch.gaze.pitch = 0; }
    setTimeout(() => socket.emit('look', lookMsg()), 120); // 서버가 0.08초 안에 온 두 번째 값을 버리므로 조금 뒤에 보냄
    faceOff();
  }
}
// 눈동자가 시야에 더하는 몫: 고개 시야를 켰을 때만, 아주 조금 (보는 쪽으로 최대 약 7도). 크게 하면 눈을 돌릴 때마다 화면이 따라와 보려던 곳이 도망감
const EYE_VIEW = 0.3;
camTick = now => {
  if (!cam.on) return;
  const v = cam.sample(now);
  if (!v) return;
  const ch = world.selfChar();
  const ey = camOpt.eye ? YAW_SIGN * v.eyeYaw : 0, ep = camOpt.eye ? -v.eyePitch : 0;
  gazeOut = { ey, ep };
  if (camOpt.head) {
    look.yaw = Math.max(-1.3, Math.min(1.3, YAW_SIGN * v.yaw + ey * EYE_VIEW));
    look.pitch = Math.max(-0.55, Math.min(0.45, -v.pitch + ep * EYE_VIEW));
  }
  if (ch) { ch.look.yaw = look.yaw; ch.look.pitch = look.pitch; ch.gaze.yaw = ey; ch.gaze.pitch = ep; }
  // 0.1초마다, 달라졌을 때만 보냄 (가만히 있으면 안 보냄). 고개 기능을 끄고 눈만 켰으면 드래그 시야 + 눈동자
  if ((camOpt.head || camOpt.eye) && now - camSent >= 100) {
    const m = lookMsg();
    if (!camLast || Object.keys(m).some(k => Math.abs(m[k] - camLast[k]) > 0.002)) { socket.emit('look', m); camLast = m; camSent = now; }
  }
  // 표정: 초당 약 15번(인식 횟수와 같음), 달라졌을 때만 + 1초마다 한 번(새로 들어온 사람도 보게). 7개 정수 ≈ 30바이트
  if (camOpt.face) {
    const f = cam.state === 'tracking' && cam.face ? cam.face : null;
    if (ch) ch.selfFace = f;
    if (f && now - faceSent >= 66) {
      const pk = packFace(f);
      if (!faceLast || now - faceSent > 1000 || pk.some((x, i) => Math.abs(x - faceLast[i]) >= 2)) { socket.emit('face', { f: pk }); faceLast = pk; faceSent = now; faceLive = true; }
    } else if (!f && faceLive) faceOff();
  }
}
let camConsent = false; try { camConsent = localStorage.getItem('hn_camConsent') === '1'; } catch (e) {}
$('#camBtn').onclick = () => {
  $('#menu').classList.add('hidden');
  if (cam.on) { cam.stop(); return; }
  const sup = cameraSupport();
  if (sup !== 'ok') { toast(CAM_ERR[sup], true); return; }
  // 처음 켤 때는 안내와 함께 쓸 기능을 고르게 함. 그다음부터는 저장한 기능으로 바로 켬 (설정 버튼에서 바꿈)
  if (!camConsent || !anyCamOpt()) { syncCamOpts(); $('#camModal').classList.remove('hidden'); return; }
  cam.start();
};
$('#camYes').onclick = () => { if (!anyCamOpt()) return; camConsent = true; try { localStorage.setItem('hn_camConsent', '1'); } catch (e) {} $('#camModal').classList.add('hidden'); cam.start(); };
$('#camNo').onclick = () => $('#camModal').classList.add('hidden');
// 끄기: 누르는 순간 바로 끔 (버튼을 누른 채 표시 글자가 바뀌어 버튼이 움직여도 놓치지 않게 pointerdown 에서 처리, 키보드는 click)
function camOffNow(e) { e?.preventDefault?.(); if (!cam.on) return; cam.stop(); $('#camPill').classList.remove('open'); toast('카메라를 껐어요. 메뉴에서 다시 켤 수 있어요'); }
$('#camOff').addEventListener('pointerdown', e => { if (e.button === 0) camOffNow(e); });
$('#camOff').addEventListener('click', camOffNow);
$('#camCenter').onclick = () => cam.recenter();
$('#camSet').onclick = () => $('#camPill').classList.toggle('open');
$('#camTxt').onclick = () => $('#camPill').classList.toggle('open');
$('#camSens').oninput = e => { setCamPct(Number(e.target.value)); try { localStorage.setItem('hn_camSens2', String(camPct)); } catch (er) {} };
// 쓸 카메라 고르기 (켜기 전 안내 창, 켜진 뒤 설정). 고른 건 이 기기에 저장되고 캐릭터 만들기도 같은 카메라를 씀
// 고른 게 없으면 PC 웹캠을 먼저 잡음 (윈도에 연결된 휴대폰 카메라·가상 카메라는 뒤로)
const onCamPick = async d => {
  if (!cam.on || (d && d.deviceId === currentCamera())) return;
  if (await cam.switchCamera()) toast(d ? '카메라를 바꿨어요. 화면 정면을 봐 주세요' : '카메라를 자동으로 다시 골랐어요. 화면 정면을 봐 주세요');
};
bindCameraSelect($('#camDev'), onCamPick);
bindCameraSelect($('#camDev2'), onCamPick);
window.__cam = cam; // 검수용

// 창 전환·탭 숨김 때 누르고 있던 카드 보기/보드 보기 해제 (키를 뗀 신호를 못 받으므로)
window.addEventListener('blur', () => { setPeek(false); setBoard(false); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { setPeek(false); setBoard(false); } });

function esc(t) { return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// 토너먼트 블라인드 레벨·다음 상승까지 남은 시간
let tourEnd = null, lastLvl = 0;
function renderLvl() {
  const t = state && state.tourney;
  $('#lvlTxt').classList.toggle('hidden', !t);
  if (!t) return;
  let txt = `Lv${t.level} 블라인드 ${t.sb}/${t.bb}`;
  if (t.winner) txt = `토너먼트 종료 · 🏆 ${t.winner}`;
  else if (t.next) {
    const ms = tourEnd ? Math.max(0, tourEnd - Date.now()) : t.nextIn, m = Math.floor(ms / 60000), sec = Math.floor(ms / 1000) % 60;
    txt += ` · ${t.next[0]}/${t.next[1]}까지 ${m}:${String(sec).padStart(2, '0')}`;
  } else txt += ' (최대)';
  $('#lvlTxt').textContent = txt;
  if (t.started && t.level !== lastLvl) { if (lastLvl) toast(`블라인드 상승 → ${t.sb}/${t.bb} (${state.bb === t.bb ? '이번' : '다음'} 핸드부터)`, true); lastLvl = t.level; }
}
setInterval(renderLvl, 1000);
socket.on('tourneyEnd', ({ name }) => toast(`🏆 ${name} 토너먼트 우승!`, true));

// 좌석 칩 목록: 이름·칩·이번 베팅·마지막 액션 (자리 순서대로, 나도 포함, 폴드·자리비움은 흐리게)
// 세로 폰은 위쪽에 다섯 칸씩 두 줄(9명이 한눈에), 가로 화면·PC는 왼쪽 위 팟 표시 아래 세로 목록
function renderSeatBar(st) {
  const el = $('#seatBar');
  const on = st.stage !== 'waiting' || st.seats.filter(Boolean).length > 1;
  document.body.classList.toggle('hasSeatBar', on);
  el.classList.toggle('hidden', !on);
  if (!on) return;
  const n = st.seats.length, out = [];
  // 공개된 카드(쇼다운·카드 오픈·올인)는 그 사람 칸 안에 크게: 3D 카드가 작게 보여도 누가 뭘 들었는지 바로 알 수 있게 (예전엔 따로 뜬 판이 이 목록·딜러 얼굴을 덮음)
  const win = new Set((st.results?.pots || []).flatMap(p => p.winners));
  // 족보는 화면에서 이미 뒤집힌 보드 카드까지만으로 계산 (올인 런아웃 때 턴·리버가 뒤집히기 전에 결과가 미리 보이지 않게)
  const up = st.stage === 'showdown' && world.cardsCollected ? st.board.length : Math.min(st.board.length, world.faceUpBoard()); // 카드를 다 걷은 뒤에도 족보는 그대로
  const lab = showLabels(st, up); let nShow = 0;
  for (let k = 1; k <= n; k++) {
    const i = k - 1, p = st.seats[i];
    if (!p) continue;
    const away = !p.connected || p.sitOut, dim = away || p.folded || (st.tourney && p.chips === 0) || (!p.inHand && st.stage !== 'waiting');
    const out_ = st.tourney && p.chips === 0 && !(p.inHand && !p.folded && st.stage !== 'showdown'); // 토너먼트 탈락 (예전엔 '0'·'자리비움'으로만 보여 헷갈림)
    const act = out_ ? '탈락' : away ? '자리비움' : p.lastAction || (p.allIn ? '올인' : '');
    let cards = '';
    if (p.hole && p.shown && p.shown.some(Boolean) && !p.folded) {
      nShow++;
      const hn = lab[i] ? lab[i].label : p.handName && up >= st.board.length ? p.handName : '', kick = lab[i]?.kick || '';
      const [h1, h2 = ''] = hn.split(/ (?=\()/); // '투 페어 (Q, 7)' → 좁은 폰 칸에서는 앞부분만
      cards = `<u>${p.hole.map((c, k) => (c && p.shown[k] ? cardChip(c) : '<i class="mc back">?</i>')).join('')}<q>${h1}<s> ${h2}</s>${kick ? `<var>${kick}</var>` : ''}</q></u>`; // 같은 족보면 키커까지 (예전엔 A·K와 A·Q가 똑같이 '원 페어 (A)'라 왜 졌는지 알 수 없었음)
    }
    out.push(`<div class="sb${cards ? ' show' : ''}${cards && win.has(i) ? ' win' : ''}${i === mySeat ? ' me' : ''}${dim ? ' dim' : ''}${st.toAct === i ? ' turn' : ''}"><b>${esc(p.name)}${i === mySeat ? ' (나)' : ''}</b><span>${(p.chips).toLocaleString()}${p.bet ? ` · <i>${p.bet.toLocaleString()}</i>` : ''}</span><em>${esc(act)}${p.bet && !/\d/.test(act) ? ` <i>${p.bet.toLocaleString()}</i>` : ''}</em>${cards}</div>`);
  }
  el.innerHTML = out.join('');
  document.body.classList.toggle('showing', nShow > 0);
  const tc = el.querySelector('.sb.turn');
  requestAnimationFrame(() => { fitSeatText(); placeSeatBar(tc); });
}
// 공개된 두 장이 다 보이는 사람들의 족보와 키커 (자리 번호 → { label, kick })
function showLabels(st, up) {
  const who = st.seats.map((p, i) => (p && p.hole && p.shown && !p.folded && p.hole.every((c, k) => c && p.shown[k]) ? i : -1)).filter(i => i >= 0);
  if (up < 3) return {};
  const L = showdownLabels(who.map(i => st.seats[i].hole), st.board.slice(0, up)); return Object.fromEntries(who.map((i, k) => [i, L[k]]));
}
// 칸보다 긴 이름·족보는 글자를 줄여 칸 안에 (예전엔 '스트레이트 플러시'가 옆 칸까지 넘어감)
function fitSeatText() {
  const L = [...document.querySelectorAll('#seatBar .sb b, #seatBar .sb q')].map(e => { const cs = getComputedStyle(e); return { e, f: parseFloat(cs.fontSize), w: e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), s: e.scrollWidth }; });
  for (const { e, f, w, s } of L) if (w > 8 && s > w + 0.5) e.style.fontSize = Math.max(e.tagName === 'Q' ? 7.5 : 8, f * w / s - 0.1).toFixed(1) + 'px';
}
// 가로 화면·PC: 목록을 팟 표시 바로 아래에 두고, 왼쪽 아래 버튼들(구석 채팅창 입력줄 자리 포함)까지만 늘어나게. 넘치면 지금 차례가 보이게 스크롤
function placeSeatBar(tc) {
  const el = $('#seatBar');
  if (innerWidth <= 640 || el.offsetParent === null) {
    el.style.removeProperty('--sbTop'); el.style.removeProperty('--sbMax');
    if (el.offsetParent !== null) document.body.style.setProperty('--under', Math.round(el.getBoundingClientRect().bottom + 6) + 'px'); // 차례 글자 등은 이 목록 바로 밑에
    return;
  }
  const ti = $('#tableInfo').getBoundingClientRect(), tb = $('#topbar').getBoundingClientRect();
  const top = Math.round(Math.max(tb.bottom, ti.height > 2 ? ti.bottom : 0) + 6);
  let low = innerHeight - 10;
  for (const q of ['#peekBtn', '#boardBtn', '#myInfo', '#rebuyBtn', '#afterHand']) {
    const b = $(q)?.getBoundingClientRect();
    if (b && b.height > 0 && b.left < 10 + el.offsetWidth && b.top > innerHeight * 0.35) low = Math.min(low, b.top);
  }
  if (miniOn && !(innerHeight <= 500 && document.body.classList.contains('showing'))) low -= ($('#chatMiniForm')?.offsetHeight || 40) + 40; // 구석 채팅창 입력줄과 한두 줄은 남김
  el.style.setProperty('--sbTop', top + 'px');
  el.style.setProperty('--sbMax', Math.max(48, low - 6 - top) + 'px');
  if (tc && (tc.offsetTop < el.scrollTop || tc.offsetTop + tc.offsetHeight > el.scrollTop + el.clientHeight)) el.scrollTop = Math.max(0, tc.offsetTop - (el.clientHeight - tc.offsetHeight) / 2);
  placeMini();
}
addEventListener('resize', () => { fitSeatText(); placeSeatBar(); });
// 3D 이름표·행동 글자가 피해야 할 곳: 맨 윗줄 아래부터, 왼쪽 참가자 목록, 오른쪽 동작 버튼 줄 (world.placeOver)
setInterval(() => {
  const R = q => { const e = $(q), b = e && e.offsetParent !== null && e.getBoundingClientRect(); return b && b.height > 2 ? b : null; }, tb = R('#topbar'), sb = R('#seatBar'), ti = R('#tableInfo'), g = R('#gestures'), tall = innerWidth <= 640;
  world.hudSafe = { top: tall ? Math.max(tb?.bottom || 0, sb?.bottom || 0, ti?.bottom || 0) + 4 : (tb?.bottom || 44) + 4, box: !tall && sb ? { top: 0, bottom: sb.bottom + 4, right: sb.right + 6 } : null, right: !phoneUi() && g ? innerWidth - g.left + 6 : 8 };
}, 300);

// ---------- 채팅 ----------
// 화면 구석 작은 채팅창: 최근 3줄 + 입력창. 접으면 예전처럼 💬 버튼 + 잠깐 뜨는 말풍선
let chatUnread = 0;
const chatMsgs = [];
let miniOn = lsStore.get('hn_chatmini') !== '0';
const chatLine = m => `<div class="cm${m.seat === mySeat && m.seat >= 0 ? ' mine' : ''}"><b>${esc(m.name)}</b><span>${esc(m.text)}</span></div>`;
function renderMini(fresh) {
  const log = $('#chatMiniLog');
  log.innerHTML = chatMsgs.slice(-3).map(chatLine).join('');
  log.classList.toggle('empty', !chatMsgs.length);
  if (fresh && log.lastElementChild) log.lastElementChild.classList.add('new');
}
function setMini(on) {
  miniOn = on; lsStore.set('hn_chatmini', on ? '1' : '0');
  $('#chatMini').classList.toggle('hidden', !on);
  $('#chatMiniBtn').textContent = on ? '💬 구석 채팅창 켜짐' : '💬 구석 채팅창 꺼짐';
  if (on) { chatUnread = 0; $('#chatBadge').classList.add('hidden'); $('#chatPeek').innerHTML = ''; placeMini(); }
}
function addChat(m, quiet) {
  const log = $('#chatLog');
  log.insertAdjacentHTML('beforeend', chatLine(m));
  while (log.children.length > 80) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  chatMsgs.push(m); if (chatMsgs.length > 80) chatMsgs.shift();
  renderMini(!quiet);
  if (quiet) return;
  if ($('#chatPanel').classList.contains('hidden') && !miniOn) {
    chatUnread++; $('#chatBadge').textContent = chatUnread > 9 ? '9+' : chatUnread; $('#chatBadge').classList.remove('hidden');
    // 채팅창이 닫혀 있으면 잠깐 말풍선으로
    const el = document.createElement('div'); el.className = 'peek'; el.innerHTML = chatLine(m);
    $('#chatPeek').append(el); setTimeout(() => el.classList.add('out'), 3800); setTimeout(() => el.remove(), 4400);
    while ($('#chatPeek').children.length > 3) $('#chatPeek').firstChild.remove();
  }
}
socket.on('chatLog', list => { $('#chatLog').innerHTML = ''; chatMsgs.length = 0; list.forEach(m => addChat(m, true)); });
socket.on('chat', m => addChat(m));
function openChatPanel(open) {
  $('#chatPanel').classList.toggle('hidden', !open);
  document.body.classList.toggle('panelOpen', open || !$('#histPanel').classList.contains('hidden'));
  if (open) { chatUnread = 0; $('#chatBadge').classList.add('hidden'); $('#chatLog').scrollTop = 1e9; setTimeout(() => $('#chatIn').focus(), 50); }
}
$('#chatBtn').onclick = () => openChatPanel($('#chatPanel').classList.contains('hidden'));
$('#chatMiniLog').onclick = () => openChatPanel(true);
function sendChat(inp) {
  const t = inp.value.trim(); if (!t) return false;
  socket.emit('chat', { text: t }); inp.value = ''; return true;
}
$('#chatForm').onsubmit = e => { e.preventDefault(); sendChat($('#chatIn')); };
$('#chatMiniForm').onsubmit = e => {
  e.preventDefault();
  // 빈 칸에서 Enter면 그냥 입력 끝내기. 보낸 뒤엔 입력창에서 빠져나와 단축키(Space·B·F·C·R)가 다시 먹게
  sendChat($('#chatMiniIn')); $('#chatMiniIn').blur();
};
$('#chatMiniFold').onclick = () => { setMini(false); toast('채팅창을 접었어요. ☰ 메뉴나 💬 버튼으로 다시 볼 수 있어요'); };
$('#chatMiniBtn').onclick = () => setMini(!miniOn);
if (matchMedia('(pointer: fine)').matches) $('#chatMiniIn').placeholder = '채팅 (Enter)';
// 채팅 입력 중엔 단축키(Space 카드 보기 등)가 먹지 않게
for (const q of ['#chatIn', '#chatMiniIn']) {
  $(q).addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') e.target.blur(); });
  $(q).addEventListener('keyup', e => e.stopPropagation());
}
// PC: 게임 중 Enter → 구석 채팅창에 바로 입력 (레이즈 창이 열려 있으면 Enter는 레이즈 확정이라 건드리지 않음)
window.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || !miniOn || $('#hud').classList.contains('hidden')) return;
  if (document.activeElement && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(document.activeElement.tagName)) return;
  if (!$('#raisePanel').classList.contains('hidden') || document.body.classList.contains('panelOpen')) return;
  e.preventDefault(); $('#chatMiniIn').focus();
});
// 위치: 왼쪽 아래 버튼들(카드 보기·내 칩·리바인·카드 공개 줄 등) 바로 위.
// 위쪽엔 팟 표시·공개 패널이 있으니, 자리가 모자라면 지난 줄을 줄여서 겹치지 않게
const MINI_BELOW = ['#peekBtn', '#boardBtn', '#myInfo', '#rebuyBtn', '#actionPanel', '#afterHand', '#rebuyBox'];
const MINI_ABOVE = ['#tableInfo', '#seatBar', '#topbar'];
let miniKey = '';
function placeMini() {
  const mini = $('#chatMini');
  if (!miniOn || $('#hud').classList.contains('hidden') || mini.offsetParent === null) return;
  const r = mini.getBoundingClientRect(), H = innerHeight;
  const over = el => { const b = el.getBoundingClientRect(); return b.height > 0 && b.width > 0 && b.right > r.left && b.left < r.right ? b : null; };
  let low = H - 10, high = 0;
  for (const q of MINI_BELOW) { const el = $(q); const b = el && over(el); if (b && b.top > H * 0.35) low = Math.min(low, b.top); }
  for (const q of MINI_ABOVE) { const el = $(q); const b = el && over(el); if (b && b.bottom < H * 0.75) high = Math.max(high, b.bottom); }
  const formH = $('#chatMiniForm').offsetHeight || 40;
  const room = Math.max(0, low - 8 - (high + 6) - formH - 6);
  const key = `${Math.round(H - low + 8)}|${Math.round(room)}`;
  if (key === miniKey) return; miniKey = key;
  mini.style.bottom = Math.round(H - low + 8) + 'px';
  mini.style.setProperty('--logMax', Math.min(room, 66) + 'px');
  mini.classList.toggle('noLog', room < 18);
}
addEventListener('resize', () => { miniKey = ''; placeMini(); });
setInterval(placeMini, 250);
setMini(miniOn);

// ---------- 핸드 기록·통계 ----------
let histData = null, histTab = 'hands';
$('#histBtn').onclick = () => { $('#histPanel').classList.remove('hidden'); document.body.classList.add('panelOpen'); $('#histBody').innerHTML = '<p class="hpEmpty">불러오는 중…</p>'; socket.emit('history'); };
$('#histClose').onclick = () => { $('#histPanel').classList.add('hidden'); document.body.classList.toggle('panelOpen', !$('#chatPanel').classList.contains('hidden')); };
document.querySelectorAll('#histPanel .hpHead [data-tab]').forEach(b => b.onclick = () => {
  histTab = b.dataset.tab; document.querySelectorAll('#histPanel .hpHead [data-tab]').forEach(x => x.classList.toggle('on', x === b)); renderHist();
});
socket.on('history', d => { histData = d; renderHist(); });
const n0 = v => Number(v || 0).toLocaleString();
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-');
const cc = c => (c ? cardChip(c) : '<i class="mc back">?</i>');
const ACT = { sb: 'SB', bb: 'BB', fold: '폴드', check: '체크', call: '콜', bet: '벳', raise: '레이즈', allin: '올인' };
const ST = { preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버' };
function renderHist() {
  const body = $('#histBody'); if (!histData) return;
  if (histTab === 'stats') {
    const rows = histData.stats.slice().sort((a, b) => b.hands - a.hands);
    if (!rows.length) { body.innerHTML = '<p class="hpEmpty">아직 끝난 핸드가 없어요</p>'; return; }
    const bb100 = r => (r.hands ? ((r.netBB || 0) / r.hands) * 100 : 0);
    body.innerHTML = `<div class="sttWrap"><table class="stt"><tr><th>이름</th><th>핸드</th><th title="자발적으로 팟에 돈을 넣은 비율">VPIP</th><th title="프리플랍 레이즈 비율">PFR</th><th title="남이 먼저 레이즈했을 때 다시 레이즈한 비율">3B</th><th title="내 오픈 레이즈에 3벳이 들어왔을 때 폴드한 비율">3B폴드</th><th title="프리플랍 레이즈한 사람이 플랍에서 먼저 벳한 비율">C벳</th><th title="플랍 이후 (벳+레이즈)/콜">AF</th><th title="플랍을 본 핸드 중 쇼다운까지 간 비율">WTSD</th><th title="쇼다운 승률">W$SD</th><th title="100핸드당 빅블라인드 손익">bb/100</th><th>손익</th></tr>` +
      rows.map(r => `<tr${r.name === histData.me ? ' class="me"' : ''}><td>${esc(r.name)}</td><td>${r.hands}</td><td>${pct(r.vpip, r.hands)}</td><td>${pct(r.pfr, r.hands)}</td><td>${pct(r.threeBet, r.threeBetOpp ?? r.hands)}</td><td>${pct(r.f3b, r.f3bOpp)}</td><td>${pct(r.cbet, r.cbetOpp)}</td><td>${r.calls ? (r.bets / r.calls).toFixed(1) : r.bets ? '∞' : '-'}</td><td>${pct(r.wtsd, r.sawFlop)}</td><td>${pct(r.wsd, r.wtsd)}</td><td class="${bb100(r) >= 0 ? 'pos' : 'neg'}">${bb100(r) >= 0 ? '+' : ''}${bb100(r).toFixed(0)}</td><td class="${r.net >= 0 ? 'pos' : 'neg'}">${r.net >= 0 ? '+' : ''}${n0(r.net)}</td></tr>`).join('') +
      '</table></div><p class="hpNote">VPIP 자발적 참여율 · PFR 프리플랍 레이즈율 · 3B 3벳률(오픈 레이즈를 받았을 때 다시 레이즈) · 3B폴드 내 오픈에 3벳이 오면 폴드한 비율 · C벳 프리플랍 레이저가 플랍에서 먼저 벳한 비율 · AF 공격성(플랍 이후 벳·레이즈÷콜) · WTSD 플랍 본 핸드 중 쇼다운 비율 · W$SD 쇼다운 승률 · bb/100 100핸드당 빅블라인드 손익 (핸드 수가 적으면 오차가 큼)</p>';
    return;
  }
  const hs = histData.hands.slice().reverse();
  if (!hs.length) { body.innerHTML = '<p class="hpEmpty">아직 끝난 핸드가 없어요</p>'; return; }
  body.innerHTML = hs.map((h, hi) => {
    const P = Object.fromEntries(h.players.map(p => [p.seat, p]));
    const nm = s => esc(P[s]?.name || '?');
    // 포지션: 버튼부터 시계방향 순서로 SB·BB 다음 UTG … CO
    const order = h.players.map(p => p.seat).sort((x, y) => ((x - h.dealer + 9) % 9) - ((y - h.dealer + 9) % 9));
    const mid = order.filter(s => s !== h.dealer && s !== h.sbSeat && s !== h.bbSeat);
    const NAMES = { 1: ['UTG'], 2: ['UTG', 'CO'], 3: ['UTG', 'HJ', 'CO'], 4: ['UTG', 'LJ', 'HJ', 'CO'], 5: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO'], 6: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'] }[mid.length] || [];
    const POS = { [h.dealer]: 'BTN', [h.sbSeat]: 'SB', [h.bbSeat]: 'BB' }; mid.forEach((s, i) => (POS[s] = NAMES[i] || ''));
    if (order.length === 2) POS[h.dealer] = 'BTN/SB';
    const pos = s => POS[s] || '';
    const bbOf = v => { const x = v / h.bb; return (Math.round(x * 10) / 10).toString().replace(/\.0$/, '') + 'BB'; };
    const total = h.results ? h.results.pots.reduce((a, p) => a + p.amount, 0) : 0;
    const winners = [...new Set((h.results?.pots || []).flatMap(p => p.winners))].map(nm).join(', ');
    const me = h.players.find(p => p.me);
    const myNet = me && me.end != null ? me.end - me.stack : null;
    // 스트리트별 액션 + 베팅 크기(팟 대비·스택 대비) + 플랍 시작 시 SPR
    const left = Object.fromEntries(h.players.map(p => [p.seat, p.stack])), folded = new Set();
    let lines = '', cur = '', potAt = 0;
    h.actions.forEach(a => {
      if (a.st !== cur) {
        cur = a.st;
        const nb = { preflop: 0, flop: 3, turn: 4, river: 5 }[a.st];
        let extra = '';
        if (a.st !== 'preflop') {
          const live = h.players.filter(p => !folded.has(p.seat)).map(p => left[p.seat]).sort((x, y) => y - x);
          const eff = live.length > 1 ? live[1] : live[0] || 0;
          extra = ` <span class="spr">팟 ${n0(a.pot)} · SPR ${a.pot ? (eff / a.pot).toFixed(1) : '-'}</span>`;
        }
        lines += `<div class="hst">${ST[a.st] || a.st}${nb ? ' ' + h.board.slice(0, nb).map(cc).join('') : ''}${extra}</div>`;
      }
      left[a.seat] -= a.amount; if (a.type === 'fold') folded.add(a.seat);
      let size = '';
      const isCall = a.type === 'call' || (a.type === 'allin' && a.amount <= (a.toCall || 0));
      if (['bet', 'raise', 'allin', 'call'].includes(a.type) && a.amount > 0) {
        const parts = [];
        if (a.st === 'preflop') parts.push(isCall ? `${bbOf(a.amount)} 콜` : `${bbOf(a.to)}까지`); // 프리플랍은 BB 단위
        else if (a.pot > 0) parts.push(`팟의 ${Math.round((a.amount / a.pot) * 100)}%`);
        if (a.stack) parts.push(`스택의 ${Math.round((a.amount / a.stack) * 100)}%`);
        if (isCall && a.pot > 0) parts.push(`필요 승률 ${Math.round((a.amount / (a.pot + a.amount)) * 100)}%`); // 팟 오즈
        size = ` <span class="sz">${parts.join(' · ')}</span>`;
      }
      const amt = a.type === 'raise' || a.type === 'bet' || (a.type === 'allin' && a.to) ? ` ${n0(a.to)}` : a.amount ? ` ${n0(a.amount)}` : '';
      lines += `<div class="ha"><span class="ps">${pos(a.seat)}</span><b>${nm(a.seat)}</b> ${ACT[a.type] || a.type}${amt}${size}</div>`;
    });
    if (h.board.length > (h.actions.some(a => a.st === 'river') ? 5 : h.actions.some(a => a.st === 'turn') ? 4 : h.actions.some(a => a.st === 'flop') ? 3 : 0)) lines += `<div class="hst">보드 ${h.board.map(cc).join('')}</div>`; // 올인 뒤 깔린 카드
    const res = (h.results?.pots || []).map(p => `<div class="hr">🏆 ${p.winners.map(nm).join(', ')} ${n0(p.amount)}${p.hand ? ' · ' + esc(p.hand) : ''}</div>`).join('');
    const ppl = h.players.map(p => `<div class="hp${p.me ? ' me' : ''}"><span class="ps">${pos(p.seat)}</span><b>${esc(p.name)}</b> ${n0(p.stack)} ${p.hole.map(cc).join('')}${p.end != null ? ` <span class="${p.end - p.stack >= 0 ? 'pos' : 'neg'}">${p.end - p.stack >= 0 ? '+' : ''}${n0(p.end - p.stack)}</span>` : ''}</div>`).join('');
    return `<details${hi === 0 ? ' open' : ''}><summary><span>#${h.no}</span> ${n0(h.sb)}/${n0(h.bb)} · 팟 ${n0(total)} · ${winners || '-'}${myNet != null ? ` <span class="${myNet >= 0 ? 'pos' : 'neg'}">${myNet >= 0 ? '+' : ''}${n0(myNet)}</span>` : ''}</summary><div class="hbody">${ppl}${lines}${res}</div></details>`;
  }).join('');
}

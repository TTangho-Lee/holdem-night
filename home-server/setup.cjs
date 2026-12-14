// 집 PC 서버 설정: 몇 가지를 물어보고 home-server/config.json 을 만듦
//   node home-server/setup.cjs
// 설치 스크립트(install-windows.cmd, install-mac.command)가 부르지만 혼자 다시 실행해도 됨
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const CONFIG = process.env.HN_HOME_CONFIG || path.join(__dirname, 'config.json');
let old = {};
try { old = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (e) {}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q, def = '') => new Promise(res => rl.question(def ? `${q} [${def}] ` : `${q} `, a => res(a.trim() || def)));

function cleanUrl(v) {
  let s = String(v || '').trim();
  if (s && !/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return u.protocol === 'https:' && !u.port && !u.search && !u.hash && (u.pathname === '/' || !u.pathname) && u.hostname.includes('.') ? u.origin : ''; } catch (e) { return ''; }
}
// 대시보드가 보여 주는 명령(cloudflared service install eyJ... / --token eyJ...)을 통째로 붙여 넣어도 토큰만 꺼냄
function cleanToken(v) {
  const m = String(v || '').match(/eyJ[A-Za-z0-9_\-=]{40,}/);
  return m ? m[0] : '';
}

(async () => {
  console.log('\n홀덤 나잇 집 PC 서버 설정\n');
  console.log('인터넷 주소를 어떻게 열까요?');
  console.log('  1) 빠른 터널 (추천): Cloudflare 가입 없이 무료로 바로 돼요. 대신 PC를 다시 켜거나 연결이 끊기면 주소가 바뀌어요');
  console.log('  2) 고정 주소: Cloudflare 계정과 내 도메인이 있어야 해요 (나중에 바꿀 때)');
  console.log('  3) 인터넷 주소 없이 같은 와이파이만');
  const defMode = old.mode === 'fixed' ? '2' : old.mode === 'none' ? '3' : '1';
  let m = '';
  while (!['1', '2', '3'].includes(m)) m = await ask('번호를 골라 주세요 (1/2/3):', defMode);
  const cfg = { mode: m === '2' ? 'fixed' : m === '3' ? 'none' : 'quick' };

  if (cfg.mode === 'fixed') {
    console.log('\nCloudflare 대시보드에서 터널을 만들 때 정한 주소(Public Hostname)를 넣어 주세요. 예: holdem.내도메인.com');
    while (!cfg.publicUrl) {
      cfg.publicUrl = cleanUrl(await ask('고정 주소:', old.publicUrl || ''));
      if (!cfg.publicUrl) console.log('  https 주소의 도메인 이름만 넣어 주세요 (경로·포트 없이)');
    }
    console.log('\n터널 토큰을 넣어 주세요. 대시보드의 설치 명령(cloudflared service install eyJ...)을 통째로 붙여 넣어도 돼요.');
    console.log('cloudflared 를 Cloudflare 안내대로 이미 서비스로 설치했다면 그냥 Enter 를 눌러 주세요 (그럼 이 실행기는 터널을 켜지 않고 주소가 열리는지만 확인해요).');
    const t = await ask('터널 토큰:', old.tunnelToken ? '(지금 것 그대로)' : '');
    cfg.tunnelToken = t === '(지금 것 그대로)' ? old.tunnelToken : cleanToken(t);
    if (t && t !== '(지금 것 그대로)' && !cfg.tunnelToken) console.log('  토큰 모양(eyJ로 시작)을 찾지 못해서 비워 뒀어요. 다시 하려면 setup 을 다시 실행해 주세요');
  }

  if (cfg.mode === 'quick') {
    console.log('\n빠른 터널 주소는 PC를 다시 켜거나 연결이 끊기면 바뀌어요. "주소 알림판"을 켜 두면 바뀐 주소를 GitHub 비밀 Gist 에 저절로 적어 두고,');
    console.log('친구 안드로이드 앱은 그 알림판에서 새 주소를 읽어 바로 들어가요 (브라우저로 알림판 링크를 열어도 새 주소가 보여요).');
    console.log('쓰려면 GitHub 에서 "Gists 쓰기" 권한만 있는 토큰을 만들어 넣어 주세요 (안내서의 "주소 알림판"). 안 쓰려면 Enter, 끄려면 - 를 넣어 주세요.');
    const t = await ask('GitHub 토큰:', old.boardToken ? '(지금 것 그대로)' : '');
    cfg.boardToken = t === '(지금 것 그대로)' ? old.boardToken : t === '-' ? '' : t.replace(/\s+/g, '');
    if (cfg.boardToken && !/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(cfg.boardToken)) console.log('  GitHub 토큰 모양(github_pat_ 또는 ghp_ 로 시작)이 아니에요. 켜진 뒤 기록에서 오류가 나면 다시 설정해 주세요');
    if (cfg.boardToken && old.boardId && t === '(지금 것 그대로)') cfg.boardId = old.boardId;
    else if (cfg.boardToken && old.boardId && old.boardToken === cfg.boardToken) cfg.boardId = old.boardId;
  }

  const port = parseInt(await ask('\n게임 서버 포트:', String(old.port || 3000)), 10);
  cfg.port = Number.isInteger(port) && port > 0 && port < 65536 ? port : 3000;
  if (cfg.mode === 'fixed' && cfg.port !== 3000) console.log(`  대시보드의 Public Hostname 에서 서비스 주소를 http://localhost:${cfg.port} 로 맞춰 주세요`);

  console.log('\n서버 암호를 정할 수 있어요. 정하면 방 목록을 보거나 방을 만들 때 한 번 물어봐요 (초대 링크로 오는 친구는 안 물어봐요).');
  console.log('주소를 아는 모르는 사람이 방을 만들지 못하게 하려면 정해 두는 걸 권해요. 비우려면 - 를 넣어 주세요.');
  const pw = await ask('서버 암호:', old.password ? '(지금 것 그대로)' : '');
  cfg.password = pw === '(지금 것 그대로)' ? old.password : pw === '-' ? '' : pw;

  const rlst = await ask('\n로비에 "열린 방" 목록을 보일까요? (y/n)', old.roomList === false ? 'n' : 'y');
  cfg.roomList = !/^n/i.test(rlst);
  if (old.cloudflared) cfg.cloudflared = old.cloudflared;

  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
  console.log(`\n저장했어요: ${CONFIG}`);
  if (cfg.tunnelToken || cfg.password || cfg.boardToken) console.log('이 파일에는 토큰·암호가 들어 있어서 다른 사람에게 보내지 마세요 (git 에는 안 올라가요).');
  rl.close();
})();

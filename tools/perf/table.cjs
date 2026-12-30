// 휴대폰에서 고치기 전·후를 재는 판 (배포하지 않고 집 와이파이로):
//   node tools/perf/table.cjs <고치기 전 폴더> [고친 뒤 폴더 = 이 폴더]
// 전·후 서버를 하나씩 켜고(3101, 3102), 각각 봇 8명이 앉아 자동으로 치는 방을 만들어 둠. 휴대폰으로 http://<이 PC 주소>:3100 을 열어 버튼을 누르면
// 5번 자리(딜러 맞은편)에 앉고 판이 시작됨 → 왼쪽 위 "1분 재기" → "결과 복사". 끝낼 때는 이 창에서 Ctrl+C
const path = require('path'), http = require('http'), os = require('os'), { spawn } = require('child_process');
const HERE = path.join(__dirname, '../..'), dirs = [process.argv[2], process.argv[3] || HERE].map((d, i) => d && { name: i ? '고친 뒤' : '고치기 전', tag: i ? '후' : '전', dir: path.resolve(d), port: 3101 + i }).filter(Boolean);
if (!process.argv[2]) { console.log('쓰는 법: node tools/perf/table.cjs <고치기 전 폴더> [고친 뒤 폴더]'); process.exit(1); }
const { io } = require(require.resolve('socket.io-client', { paths: [HERE, ...dirs.map(d => d.dir)] }));
const AV = ['Male_Adult_02', 'Female_Adult_01', 'Male_Adult_04', 'Female_Adult_04', 'Male_Adult_06', 'Female_Adult_12', 'Male_Adult_09', 'Female_Adult_15', 'Male_Adult_12'];
const COL = ['#3a6ea5', '#b3302a', '#2f7d4a', '#7a3fa0', '#c98a1a', '#2a2a2e', '#d0d0d0', '#1f8a8a', '#3a6ea5'], ME = 4;
const kids = [];
for (const d of dirs) {
  const p = spawn(process.execPath, [path.join(d.dir, 'server.js')], { cwd: d.dir, env: { ...process.env, PORT: String(d.port), HOST: '', HN_OPEN: '1', HN_ROOM_LIST: '0' }, stdio: ['ignore', 'ignore', 'inherit'] }); kids.push(p);
  p.on('exit', c => { if (c) console.log(`${d.name} 서버가 꺼졌어요 (${d.dir}). npm install 을 했는지, ${d.port}번을 다른 프로그램이 쓰는지 봐 주세요`); });
  setTimeout(() => seat(d, 0), 1500);
}
function seat(d, i) { // 0번 봇이 방을 만들고 나머지가 들어옴
  const s = io('http://127.0.0.1:' + d.port, { transports: ['websocket'], forceNew: true }), token = `perfbot_____________${d.port}_${i}`; let sat = false, key = '';
  s.on('connect', () => { if (i === 0 && !d.code) s.emit('create', { token, sb: 100, bb: 200, chips: 10000 }); else s.emit('watch', { code: d.code, token }); });
  s.on('joined', x => { if (i === 0 && !d.code) { d.code = x.code; for (let k = 1; k < 9; k++) if (k !== ME) setTimeout(() => seat(d, k), 80 * k); } });
  s.on('state', st => {
    if (!sat && st.you < 0) { sat = true; if (i === 0 && !d.code) { d.code = st.code; for (let k = 1; k < 9; k++) if (k !== ME) setTimeout(() => seat(d, k), 80 * k); } return void s.emit('sit', { seat: i, name: '봇' + (i + 1), color: COL[i], avatar: AV[i], chips: 100000 }); }
    if (i === 0 && st.stage === 'waiting' && st.seats[ME] && st.seats.filter(Boolean).length > 7) setTimeout(() => s.emit('start'), 1500); // 휴대폰이 앉으면 시작
    if (st.toAct !== st.you || st.you < 0) return;
    const me = st.seats[i], k = [st.handNo, st.stage, st.currentBet, me.bet].join(); if (k === key) return; key = k;
    setTimeout(() => { const need = st.currentBet > me.bet, r = Math.random(); s.emit('action', need && r < 0.15 ? { type: 'fold' } : !need && r < 0.12 ? { type: 'raise', amount: st.currentBet + st.minRaise } : { type: need ? 'call' : 'check' }); }, (st.readyIn || 0) + 700 + Math.random() * 1200);
  });
}
const ips = Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address).sort((a, b) => /^192\.168\./.test(b) - /^192\.168\./.test(a));
http.createServer((q, r) => {
  const host = String(q.headers.host || '').replace(/:.*/, '').replace(/[^0-9A-Za-z.-]/g, '');
  const link = (d, qq, t) => `<a href="http://${host}:${d.port}/r/${d.code}?perf=1&q=${qq}&tag=${encodeURIComponent(d.tag + ' ' + t)}">${d.name}<br><b>화질 ${t}</b></a>`;
  r.setHeader('Content-Type', 'text/html; charset=utf-8');
  r.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>휴대폰에서 재기</title><style>body{font:17px sans-serif;background:#111;color:#eee;padding:18px}a{display:block;background:#c98a1a;color:#111;text-decoration:none;border-radius:12px;padding:16px;margin:12px 0;text-align:center}p{line-height:1.6}</style><h2>휴대폰에서 재기</h2><p>하나씩 열어 5번 자리에 앉고, 판이 시작되면 왼쪽 위 <b>1분 재기</b> → <b>결과 복사</b>. 네 개를 모두 같은 자세(가로)로 재 주세요.</p>${['low', 'mid'].map(qq => dirs.map(d => d.code ? link(d, qq, qq === 'low' ? '낮음' : '높음') : `<p>${d.name}: 준비 중… 새로 고침 해 주세요</p>`).join('')).join('')}`);
}).listen(3100, () => { console.log('준비됐어요. 휴대폰(같은 와이파이)에서 아래 주소를 여세요:'); for (const a of ips) console.log('   http://' + a + ':3100'); console.log('Windows 방화벽이 물으면 "허용"을 눌러 주세요. 끝낼 때는 Ctrl+C'); });
const bye = () => { kids.forEach(k => k.kill()); process.exit(0); }; process.on('SIGINT', bye); process.on('SIGTERM', bye);

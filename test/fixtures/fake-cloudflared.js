// 시험용 가짜 cloudflared: 진짜와 같은 모양의 기록을 stderr 로 냄 (cloudflared 2026.12.0 의 문구)
// FAKE_CF=ok(기본) | die(바로 끝남) | silent(아무것도 안 냄) | okdie(준비된 뒤 FAKE_CF_LIFE ms 지나 끝남)
const mode = process.env.FAKE_CF || 'ok';
const name = Math.random().toString(36).slice(2, 8) + '-fake-tunnel';
const ts = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const out = l => process.stderr.write(`${ts()} INF ${l}\n`);
process.on('SIGTERM', () => process.exit(0));
if (process.argv.includes('--version')) { console.log('cloudflared version 2026.12.0 (fake)'); process.exit(0); }
const cfg = process.argv[process.argv.indexOf('--config') + 1];
out('Thank you for trying Cloudflare Tunnel. Doing so, without a Cloudflare account, is a quick way to experiment and try it out.');
out('Requesting new quick Tunnel on trycloudflare.com...');
if (mode === 'die') { process.stderr.write(`${ts()} ERR failed to request quick Tunnel: 429 Too Many Requests\n`); process.exit(1); }
if (mode === 'silent') setInterval(() => {}, 1000);
else setTimeout(() => {
  out('+--------------------------------------------------------------------------------------------+');
  out('|  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |');
  out(`|  https://${name}.trycloudflare.com                                                         |`);
  out('+--------------------------------------------------------------------------------------------+');
  out(`Settings: map[config:${cfg} no-autoupdate:true url:${process.argv[process.argv.indexOf('--url') + 1]}]`);
  setTimeout(() => out('Registered tunnel connection connIndex=0 connection=00000000-0000-0000-0000-000000000000 event=0 ip=198.41.192.7 location=icn06 protocol=quic'), 30);
  if (mode === 'okdie') setTimeout(() => process.exit(1), +process.env.FAKE_CF_LIFE || 300);
  setInterval(() => {}, 1000);
}, 50);

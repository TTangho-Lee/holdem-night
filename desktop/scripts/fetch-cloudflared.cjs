// 설치 파일에 넣을 cloudflared(Cloudflare 공식 배포본, Apache-2.0)를 받아 desktop/bin/<os>-<arch>/ 에 둠.
//   node desktop/scripts/fetch-cloudflared.cjs            → 지금 PC에 맞는 것
//   node desktop/scripts/fetch-cloudflared.cjs win-x64 mac-arm64 mac-x64
// 받은 파일은 GitHub 이 알려 주는 sha256 값과 맞춰 봄 (맞지 않으면 지우고 실패).
// 버전을 올릴 때는 VERSION 만 바꾸면 됨 (https://github.com/cloudflare/cloudflared/releases)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const VERSION = '2026.12.0';
const ASSETS = {
  'win-x64': { name: 'cloudflared-windows-amd64.exe', exe: 'cloudflared.exe' },
  'mac-x64': { name: 'cloudflared-darwin-amd64.tgz', exe: 'cloudflared', tgz: true },
  'mac-arm64': { name: 'cloudflared-darwin-arm64.tgz', exe: 'cloudflared', tgz: true },
  'linux-x64': { name: 'cloudflared-linux-amd64', exe: 'cloudflared' },
  'linux-arm64': { name: 'cloudflared-linux-arm64', exe: 'cloudflared' },
};
const BIN = path.join(__dirname, '..', 'bin');
const here = `${{ win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform]}-${process.arch}`;
const targets = process.argv.slice(2).length ? process.argv.slice(2) : [here];

async function get(url, json) {
  const headers = { 'User-Agent': 'holdem-night-build' };
  if (json && process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const r = await fetch(url, { headers, redirect: 'follow' });
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return json ? r.json() : Buffer.from(await r.arrayBuffer());
}

(async () => {
  let release = null;
  try { release = await get(`https://api.github.com/repos/cloudflare/cloudflared/releases/tags/${VERSION}`, true); }
  catch (e) { console.warn('릴리스 정보를 못 읽어 sha256 확인 없이 받아요:', e.message); }
  for (const t of targets) {
    const a = ASSETS[t];
    if (!a) { console.error(`모르는 대상: ${t} (가능: ${Object.keys(ASSETS).join(', ')})`); process.exit(1); }
    const dir = path.join(BIN, t), out = path.join(dir, a.exe);
    fs.mkdirSync(dir, { recursive: true });
    const stamp = path.join(dir, 'VERSION');
    if (fs.existsSync(out) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8').trim() === VERSION) { console.log(`${t}: 이미 ${VERSION}`); continue; }
    const url = `https://github.com/cloudflare/cloudflared/releases/download/${VERSION}/${a.name}`;
    console.log(`${t}: ${url}`);
    const buf = await get(url);
    const want = release?.assets?.find(x => x.name === a.name)?.digest; // "sha256:..."
    const got = 'sha256:' + crypto.createHash('sha256').update(buf).digest('hex');
    if (want && want !== got) { console.error(`${t}: sha256 이 달라요 (${got} ≠ ${want})`); process.exit(1); }
    console.log(`${t}: ${got}${want ? ' (확인됨)' : ''}`);
    if (a.tgz) {
      const tmp = path.join(dir, a.name);
      fs.writeFileSync(tmp, buf);
      execFileSync('tar', ['-xzf', tmp, '-C', dir]);
      fs.rmSync(tmp);
    } else fs.writeFileSync(out, buf);
    if (!a.exe.endsWith('.exe')) fs.chmodSync(out, 0o755);
    fs.writeFileSync(path.join(dir, 'LICENSE.txt'), 'cloudflared is distributed by Cloudflare, Inc. under the Apache License 2.0.\nhttps://github.com/cloudflare/cloudflared/blob/master/LICENSE\n');
    fs.writeFileSync(stamp, VERSION + '\n');
  }
})().catch(e => { console.error(e.message || e); process.exit(1); });

// 외부 접속 링크(Cloudflare Quick Tunnel) 관리: cloudflared 실행 → 주소 읽기 → 실제로 열리는지 확인 → 끊기면 다시 열기 → 앱 끌 때 정리
// Electron 없이도 돌아감 (test/desktop.js 가 가짜 cloudflared 로 시험)
//
// 상태(state 이벤트): { state, url, slow, error }
//   starting  처음 여는 중            ready     주소가 실제로 열림 (url 있음)
//   retrying  끊겨서 다시 여는 중     failed    여러 번 실패해서 멈춤 (retry() 로 다시)
//   off       stop() 으로 끔
// 주소가 준비되기 전에는 url 을 알리지 않음 (배포계획서 3단계: 터널 준비 전 초대 링크 금지)
'use strict';
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const https = require('https');
const dns = require('dns');

const URL_RE = /https:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.trycloudflare\.com\b/;
const REGISTERED_RE = /Registered tunnel connection/;

class TunnelManager extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.bin         cloudflared 실행 파일
   * @param {number} o.port        게임 서버 포트 (127.0.0.1)
   * @param {string} o.dir         설정·로그를 둘 폴더 (앱의 userData)
   * @param {object} [o.timing]    시험용 시간 조절
   * @param {function} [o.probe]   시험용: (url) => Promise<boolean> 주소가 열리는지
   * @param {string[]} [o.preArgs] 시험용: bin 앞에 붙일 인자 (node 로 가짜 cloudflared 실행)
   * @param {object} [o.fixed]     고정 주소 터널(Cloudflare 계정·도메인): { url: 'https://holdem.example.com', token: '터널 토큰' }
   *                               없으면 계정 없이 쓰는 빠른 터널(주소가 켤 때마다 바뀜)
   */
  constructor({ bin, port, dir, timing = {}, probe, preArgs = [], fixed = null } = {}) {
    super();
    this.bin = bin; this.port = port; this.dir = dir; this.preArgs = preArgs;
    this.fixed = fixed && fixed.url && fixed.token ? { url: String(fixed.url), token: String(fixed.token) } : null;
    this.t = {
      urlTimeout: 45000,   // 주소가 안 나오면 다시 시작
      probeEvery: 2000,    // 열리는지 확인 간격
      probeGiveUp: 40000,  // 이만큼 확인이 안 돼도 주소는 알림 (slow 표시)
      probeLate: 300000,   // slow 로 알린 뒤에도 이만큼은 계속 확인해서, 열리면 slow 를 지움 (새 주소가 DNS 에 퍼지는 데 40초 넘게 걸리기도 함)
      backoff: [2000, 5000, 10000, 20000], // 실패 뒤 기다리는 시간
      maxFails: 4,         // 연속 실패가 이만큼이면 failed 로 멈춤
      rateBackoff: [20000, 40000, 60000, 90000, 120000], // Cloudflare 가 잠시 막았을 때(429)는 더 길게 기다림
      rateMaxFails: 7,
      ...timing,
    };
    this.probe = probe || (url => probeUrl(url));
    this.proc = null; this.state = 'off'; this.url = ''; this.slow = false; this.error = ''; this.limited = false;
    this.fails = 0; this.stopped = true; this.timers = new Set(); this.gen = 0;
    this.logLines = [];
  }

  info() { return { state: this.state, url: this.state === 'ready' ? this.url : '', slow: this.slow, error: this.error, limited: this.state !== 'ready' && this.limited }; }
  set(state, extra = {}) {
    Object.assign(this, { state }, extra);
    this.emit('state', this.info());
  }
  later(ms, fn) { const h = setTimeout(() => { this.timers.delete(h); fn(); }, ms); this.timers.add(h); return h; }
  clearTimers() { for (const h of this.timers) clearTimeout(h); this.timers.clear(); }

  start() {
    this.stopped = false; this.fails = 0;
    this.spawnOnce('starting');
  }
  // 사용자가 '다시 시도' / 메뉴 → 처음부터
  retry() {
    this.kill();
    this.clearTimers();
    this.start();
  }
  stop() {
    this.stopped = true;
    this.clearTimers();
    this.kill();
    if (this.state !== 'off') this.set('off', { url: '', slow: false, limited: false });
  }

  configFile() {
    // 사용자의 ~/.cloudflared/config.yml 에 다른 터널 설정이 있으면 그걸 따라가 버림 → 앱 전용 설정 파일을 따로 줌
    const f = path.join(this.dir, 'cloudflared.yml');
    try { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(f, '# Holdem Night 앱이 만든 파일 (빠른 터널용, 고치지 마세요)\nno-autoupdate: true\n'); } catch (e) {}
    return f;
  }

  spawnOnce(state) {
    const gen = ++this.gen;
    this.set(state, { url: '', slow: false, error: '' });
    // 고정 주소: Cloudflare 대시보드에서 만든 터널을 토큰으로 실행 (토큰은 명령줄이 아니라 환경 변수로 넘겨 다른 프로그램의 프로세스 목록에 안 보이게)
    // 어느 주소가 이 PC의 몇 번 포트로 오는지는 대시보드의 Public Hostname 설정을 따름
    const args = this.fixed
      ? ['tunnel', '--config', this.configFile(), '--no-autoupdate', 'run']
      : ['tunnel', '--config', this.configFile(), '--no-autoupdate', '--url', `http://127.0.0.1:${this.port}`];
    const env = this.fixed ? { ...process.env, TUNNEL_TOKEN: this.fixed.token } : process.env;
    let proc;
    try {
      proc = spawn(this.bin, [...this.preArgs, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
    } catch (e) { return this.failed(gen, e.code === 'ENOENT' ? 'notfound' : 'spawn'); }
    this.proc = proc;
    if (proc.pid) this.emit('spawn', proc.pid);
    let url = this.fixed ? this.fixed.url : '', registered = false, checking = false;
    const onData = buf => {
      for (const line of String(buf).split(/\r?\n/)) {
        if (!line.trim()) continue;
        this.log(line);
        const m = !url && line.match(URL_RE);
        if (m && m[1] !== 'api') url = `https://${m[1]}.trycloudflare.com`;
        if (REGISTERED_RE.test(line)) registered = true;
        if (/429|Too Many Requests/i.test(line)) { this.error = 'ratelimit'; this.limited = true; }
        if (this.fixed && /Provided Tunnel token is not valid|Unauthorized: Invalid tunnel secret|invalid token/i.test(line)) this.error = 'badtoken';
        if (url && registered && !checking) { checking = true; this.verify(gen, url); }
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', e => { this.log('실행 오류: ' + e.message); this.failed(gen, e.code === 'ENOENT' ? 'notfound' : 'spawn'); });
    proc.on('exit', (code, sig) => {
      this.log(`cloudflared 종료 code=${code} sig=${sig}`);
      if (this.proc === proc) this.proc = null;
      this.failed(gen, this.error || 'exit');
    });
    // 주소가 끝내 안 나오면 다시
    this.later(this.t.urlTimeout, () => { if (gen === this.gen && !(url && registered)) { this.log('주소가 나오지 않아 다시 시작'); this.kill(); } });
  }

  async verify(gen, url) {
    const t0 = Date.now();
    while (gen === this.gen && !this.stopped) {
      let ok = false;
      try { ok = await this.probe(url); } catch (e) { ok = false; }
      if (gen !== this.gen || this.stopped) return;
      const late = this.state === 'ready' && this.slow; // 이미 slow 로 알린 뒤 계속 확인하는 중
      if (late) {
        if (ok) { this.log(`외부 링크 열림 확인 ${url}`); this.set('ready', { url, slow: false }); return; }
        if (Date.now() - t0 >= this.t.probeGiveUp + this.t.probeLate) { this.log(`계속 확인이 안 돼서 그만 확인함 ${url}`); return; }
      } else {
        const slow = !ok && Date.now() - t0 >= this.t.probeGiveUp;
        if (ok || slow) {
          this.fails = 0;
          this.log(ok ? `외부 링크 준비됨 ${url}` : `확인이 늦지만 주소를 알림 ${url}`);
          this.set('ready', { url, slow, error: '', limited: false });
          if (ok) return;
        }
      }
      await new Promise(r => this.later(this.state === 'ready' ? this.t.probeEvery * 2 : this.t.probeEvery, r));
    }
  }

  failed(gen, why) {
    if (gen !== this.gen || this.stopped) return;
    this.gen++; // 이 실행에서 나오는 나머지 이벤트는 무시
    this.kill();
    if (why === 'notfound' || why === 'badtoken') { this.set('failed', { url: '', slow: false, error: why }); return; }
    const wasReady = this.state === 'ready';
    this.fails++;
    const rate = why === 'ratelimit';
    if (this.fails >= (rate ? this.t.rateMaxFails : this.t.maxFails)) { this.set('failed', { url: '', slow: false, error: why }); return; }
    const list = rate ? this.t.rateBackoff : this.t.backoff;
    const wait = list[Math.min(this.fails - 1, list.length - 1)];
    if (rate) this.log(`Cloudflare 가 잠시 막음, ${Math.round(wait / 1000)}초 뒤 다시`);
    this.set(wasReady || this.state === 'retrying' ? 'retrying' : 'starting', { url: '', slow: false, error: why });
    this.later(wait, () => { if (!this.stopped) this.spawnOnce(this.state === 'retrying' ? 'retrying' : 'starting'); });
  }

  kill() {
    const p = this.proc;
    this.proc = null;
    if (p && p.exitCode === null && !p.killed) { try { p.kill(); } catch (e) {} }
  }

  log(line) {
    const s = `${new Date().toISOString()} ${line}`;
    this.logLines.push(s);
    if (this.logLines.length > 400) this.logLines.splice(0, 100);
    this.emit('log', s);
  }
}

// 주소가 바깥에서 실제로 열리는지: 게임 첫 화면을 받아 봄 (새 주소는 DNS가 퍼질 때까지 몇 초 걸리기도 함)
// 새 터널 주소는 몇 초 뒤에야 DNS 에 퍼짐. 그 전에 컴퓨터(OS) DNS 로 물어보면 '없음'이 한동안 저장돼서
// (맥에서 특히) 확인이 계속 실패함. 그래서 터널 주소는 공용 DNS 에 직접 물어보고, 공용 DNS 가 막힌 네트워크면 OS 로.
const pubDns = new dns.Resolver({ timeout: 2500, tries: 1 });
pubDns.setServers(['1.1.1.1', '1.0.0.1', '8.8.8.8']);
let pubDnsBroken = false;
function lookup(host, opts, cb) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  if (typeof opts === 'number') opts = { family: opts };
  if (pubDnsBroken || !/\.trycloudflare\.com$/.test(host)) return dns.lookup(host, opts, cb);
  pubDns.resolve4(host, (err, addrs) => {
    if (err) {
      if (err.code === 'ENOTFOUND' || err.code === 'ENODATA' || err.code === 'NXDOMAIN') return cb(err); // 아직 안 퍼짐
      pubDnsBroken = true; // 공용 DNS 가 막힘 → 앞으로는 OS DNS
      return dns.lookup(host, opts, cb);
    }
    if (opts.all) return cb(null, addrs.map(address => ({ address, family: 4 })));
    cb(null, addrs[0], 4);
  });
}

function httpsGet(url, timeout = 5000) {
  return new Promise(resolve => {
    let done = false;
    const end = v => { if (!done) { done = true; resolve(v); } };
    try {
      const req = https.get(url, { timeout, lookup, headers: { 'User-Agent': 'HoldemNight-Desktop' } }, res => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', c => { if (body.length < 20000) body += c; });
        res.on('end', () => end({ status: res.statusCode, body }));
        res.on('error', e => end({ status: 0, error: e.code || e.message }));
      });
      req.on('timeout', () => { req.destroy(); end({ status: 0, error: 'timeout' }); });
      req.on('error', e => end({ status: 0, error: e.code || e.message }));
    } catch (e) { end({ status: 0, error: e.message }); }
  });
}

async function probeUrl(url, timeout = 5000) {
  const r = await httpsGet(url + '/', timeout);
  return r.status === 200 && /Hold.?em Night/.test(r.body);
}


module.exports = { TunnelManager, probeUrl, httpsGet };

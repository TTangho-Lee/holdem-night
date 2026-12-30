// 화면 파일 보내기: 압축해서 보내고(받는 양이 코드는 1/5), 안 바뀐 파일은 다시 묻지도 않게 함
// - 코드(js·css)는 주소에 전체 내용의 지문을 넣음: /v/<지문>/js/main.js → 내용이 바뀌면 주소가 바뀌므로 1년 동안 저장해도 옛 파일이 쓰일 일이 없음
// - 캐릭터 파일(avatars/)은 파일마다 지문을 ?v= 로 붙임. 목록을 화면에 넣어 주므로(HN_FILES) 화면은 어떤 파일이 있는지도 묻지 않고 앎
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');

const TYPES = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream', '.fbx': 'application/octet-stream', '.slim': 'application/octet-stream', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream' };
const FOREVER = 'public, max-age=31536000, immutable';

// roots: [[주소 앞부분, 폴더], ...] 앞에 있는 것이 먼저 (딜러 얼굴 폴더 → client → 부품)
function assets({ roots, codeEntry, codeDirs, codeFiles = [], listDir }) {
  // ---------- 지문 ----------
  const seen = new Map(); // 파일 → { k: 크기·시각, h: 지문 }
  const stat = f => { try { const s = fs.statSync(f); return s.isFile() ? s : null; } catch (e) { return null; } };
  const print = f => {
    const s = stat(f); if (!s) return null;
    const k = s.size + ':' + s.mtimeMs, o = seen.get(f); if (o && o.k === k) return o.h;
    const h = crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 10); seen.set(f, { k, h }); return h;
  };
  const walk = (d, pre = '') => { let L; try { L = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return []; } return L.flatMap(e => (e.name.startsWith('.') ? [] : e.isDirectory() ? walk(path.join(d, e.name), pre + e.name + '/') : [pre + e.name])); };
  // 주소 → 실제 파일 (폴더 밖으로 나가는 주소·숨은 파일은 거절)
  const find = url => {
    let u; try { u = decodeURIComponent(url); } catch (e) { return null; }
    if (u.includes('\0') || u.split(/[\\/]/).some(x => x.startsWith('.') && x !== '')) return null;
    for (const [pre, dir] of roots) { if (!u.startsWith(pre)) continue; const f = path.join(dir, u.slice(pre.length)); if (path.relative(dir, f).startsWith('..')) continue; if (stat(f)) return f; }
    return null;
  };
  // 줄인 모양 파일(.slim, tools/slim)은 만들 때 쓴 원래 파일의 지문이 지금과 같을 때만 목록에 올림 → 원래 파일만 바뀌었으면 화면은 원래 파일을 읽음
  const heads = new Map();
  function paired(u, files) {
    const h = files[u]; let x = heads.get(u);
    if (!x || x.h !== h) {
      x = { h, from: null }; heads.set(u, x);
      try { const fd = fs.openSync(find('/' + u), 'r'), b = Buffer.alloc(8); fs.readSync(fd, b, 0, 8, 0); const j = Buffer.alloc(b.toString('latin1', 0, 4) === 'HNS1' ? b.readUInt32LE(4) : 0); fs.readSync(fd, j, 0, j.length, 8); fs.closeSync(fd); x.from = JSON.parse(j.toString()).from; } catch (e) {}
    }
    const d = path.posix.dirname(u) + '/', ok = !!x.from && Object.entries(x.from).every(([n, v]) => files[d + n] === v);
    if (!ok && !x.told) { x.told = true; console.log(`줄인 모양 파일이 낡아서 안 씀: ${u} (node tools/slim/slim.mjs)`); }
    return ok;
  }
  let memo = { t: 0 };
  function scan() { // 화면을 열 때마다 확인하되 2초 안에는 다시 안 봄 (개발 중 고친 파일도 바로 보이게)
    if (Date.now() - memo.t < 2000) return memo;
    const files = {}, code = crypto.createHash('sha1');
    for (const [pre, dir] of [...roots].reverse()) { const p = '/' + listDir + '/'; if (!p.startsWith(pre) && !pre.startsWith(p)) continue; const base = pre.startsWith(p) ? dir : path.join(dir, listDir), add = pre.startsWith(p) ? pre.slice(1) : listDir + '/'; for (const f of walk(base)) { const h = print(path.join(base, f)); if (h) files[add + f] = h; } }
    for (const u in files) if (u.endsWith('.slim') && !paired(u, files)) delete files[u];
    for (const d of codeDirs) for (const f of walk(d).sort()) code.update(f + print(path.join(d, f)));
    const mods = graph(); for (const u of [...codeFiles, ...mods]) code.update(u + print(find(u)));
    memo = { t: Date.now(), files, code: code.digest('hex').slice(0, 10), mods }; return memo;
  }
  // main.js 가 처음부터 쓰는 모듈 전부 (서로 부르는 순서대로 하나씩 기다리지 않고 한꺼번에 받게)
  const modCache = new Map();
  function graph() {
    const out = [], q = [codeEntry], done = new Set(q);
    while (q.length) {
      const u = q.shift(), f = find(u); if (!f) continue; out.push(u);
      const h = print(f); let L = modCache.get(f); if (!L || L.h !== h) { L = { h, d: [...fs.readFileSync(f, 'utf8').matchAll(/(?:^|[;\n])\s*(?:import|export)\s*(?:[\w*{][^'"()]*?from\s*)?['"]([^'"]+)['"]/g)].map(m => m[1]) }; modCache.set(f, L); }
      for (const s of L.d) { const n = s === 'three' ? '/vendor/three/build/three.module.js' : s.startsWith('three/addons/') ? '/vendor/three/examples/jsm/' + s.slice(13) : s.startsWith('.') ? path.posix.join(path.posix.dirname(u), s) : null; if (n && !done.has(n)) { done.add(n); q.push(n); } }
    }
    return out;
  }

  // ---------- 화면(html)에 지문 넣기 ----------
  function html(src) {
    const { code, files, mods } = scan(), V = './v/' + code + '/'; // <base href="/"> 기준
    return src.replace(/(src|href)="\.\/((?:js|vendor)\/[^"]+|style\.css|server-config\.js)"/g, (_, a, u) => `${a}="${V}${u}"`)
      .replace(/"\.\/vendor\/three\//g, `"${V}vendor/three/`)
      .replace('</head>', `<script>window.HN_FILES=${JSON.stringify(files)}</script>\n${mods.map(u => `<link rel="modulepreload" href="${V}${u.slice(1)}">`).join('')}\n</head>`);
  }

  // ---------- 보내기 ----------
  const packed = new Map(); // 파일|방식 → { k, buf, p }
  const br = (b, q) => new Promise((r, j) => zlib.brotliCompress(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: q, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length } }, (e, x) => (e ? j(e) : r(x))));
  const gz = b => new Promise((r, j) => zlib.gzip(b, { level: 7 }, (e, x) => (e ? j(e) : r(x))));
  let better = Promise.resolve(); // 처음엔 빠르게 압축해 보내고, 한가할 때 한 번 더 작게 만들어 둠
  function pack(f, s, enc) {
    const key = f + '|' + enc, k = s.size + ':' + s.mtimeMs, o = packed.get(key); if (o && o.k === k) return o.p;
    const e = { k }; packed.set(key, e);
    e.p = fs.promises.readFile(f).then(async b => { const x = enc === 'br' ? await br(b, 5) : await gz(b); if (enc === 'br' && b.length < 4e6) better = better.then(() => br(b, 10)).then(y => { if (y.length < x.length && packed.get(key) === e) e.p = Promise.resolve(y); }).catch(() => {}); return x.length < b.length * 0.97 ? x : null; });
    e.p.catch(() => packed.delete(key)); return e.p;
  }
  function middleware(req, res, next) {
    const m = /^\/v\/([0-9a-f]{10})(\/.*)$/.exec(req.url); if (m) req.url = m[2];
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const q = req.url.indexOf('?'), p = q < 0 ? req.url : req.url.slice(0, q), ext = path.extname(p).toLowerCase();
    if (!ext) return next();
    const f = find(p); if (!f) return next();
    const v = m ? null : (/[?&]v=([0-9a-f]{10})(?:&|$)/.exec(req.url) || [])[1];
    // 지문이 지금 내용과 맞을 때만 오래 저장 (서버를 업데이트한 뒤 예전 주소로 온 요청은 지금 파일을 주되 저장시키지 않음)
    if (m ? m[1] === scan().code : v && v === print(f)) res.locals.keep = true;
    const send = () => { if (res.locals.keep) res.set('Cache-Control', FOREVER); else res.set('Cache-Control', 'public, max-age=0'); };
    const ae = String(req.headers['accept-encoding'] || ''), enc = /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : null, type = TYPES[ext];
    if (!type || !enc || req.headers.range) { send(); return res.sendFile(f, { cacheControl: false }, e => { if (e && !res.headersSent) next(); }); }
    const s = stat(f); if (!s || s.size < 600) { send(); return res.sendFile(f, { cacheControl: false }, e => { if (e && !res.headersSent) next(); }); }
    const tag = `W/"${s.size.toString(16)}-${Math.round(s.mtimeMs).toString(16)}-${enc}"`;
    res.vary('Accept-Encoding'); send(); res.set('ETag', tag);
    if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(tag)) return res.status(304).end();
    pack(f, s, enc).then(b => {
      res.set('Content-Type', type);
      if (!b) return res.sendFile(f, { cacheControl: false, etag: false });
      res.set({ 'Content-Encoding': enc, 'Content-Length': String(b.length) }); req.method === 'HEAD' ? res.end() : res.end(b);
    }).catch(() => { if (!res.headersSent) next(); });
  }
  // 화면(html) 자체: 늘 최신을 물어보게 하고, 압축만
  function page(req, res, src) {
    const b = Buffer.from(src), ae = String(req.headers['accept-encoding'] || ''); res.set('Cache-Control', 'no-cache').type('html').vary('Accept-Encoding');
    if (/\bbr\b/.test(ae)) return res.set('Content-Encoding', 'br').end(zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }));
    if (/\bgzip\b/.test(ae)) return res.set('Content-Encoding', 'gzip').end(zlib.gzipSync(b));
    res.end(b);
  }
  return { middleware, html, page, scan };
}
module.exports = { assets };

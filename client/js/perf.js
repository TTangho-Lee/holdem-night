// 휴대폰에서 재기: 주소 뒤에 ?perf=1 을 붙였을 때만 main.js 가 불러옴 (평소에는 이 파일을 받지도 않음)
// 화면 왼쪽 위에 초당 그린 장수·한 장 계산 시간·가장 느린 순간·메모리·기기 이름을 띄우고, 1분(또는 10분) 재서 결과를 복사하게 함
import * as THREE from 'three';

const el = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; };
const mb = n => (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + 'MB';
const med = a => a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0;
const pct = (a, p) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;

async function device() {
  let model = '';
  try { const h = await navigator.userAgentData?.getHighEntropyValues(['model', 'platformVersion']); if (h?.model) model = `${h.model} (Android ${h.platformVersion})`; } catch (e) {}
  const ua = navigator.userAgent;
  if (!model) model = (/iPhone OS ([\d_]+)/.exec(ua) || []).length ? 'iPhone iOS ' + /iPhone OS ([\d_]+)/.exec(ua)[1].replace(/_/g, '.') : /iPad/.test(ua) ? 'iPad' : (/\(([^)]+)\)/.exec(ua) || [, ua])[1];
  return model;
}

export async function start(world, { quality = '', version = '' } = {}) {
  const R = world.renderer, gl = R.getContext(), name = await device(), t0 = performance.now();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const TQ = gl.getExtension('EXT_disjoint_timer_query_webgl2'); // 있으면(주로 안드로이드 크롬) 그래픽카드가 한 장 그리는 시간도 잼
  const tag = new URLSearchParams(location.search).get('tag') || '';

  // ---------- 재기 ----------
  let run = null, last = 0, ticks = 0, drawn = 0, secT = performance.now(), live = { fps: 0, hz: 0, js: 0, worst: 0 };
  let js = [], gaps = [], gpuMs = [], prevDraw = 0, worst = 0, calls = 0, tris = 0;
  const qs = [];
  const inner = world.render.bind(world);
  world.render = () => {
    const a = performance.now();
    if (prevDraw) { const g = a - prevDraw; if (!document.hidden && g < 5000) { gaps.push(g); worst = Math.max(worst, g); if (run) (world.resting ? run.rest : run.gaps).push(g); } } // resting: 아무도 안 움직여 일부러 30장으로 그린 때 (calm.js) → 따로 셈
    prevDraw = a;
    let q = null;
    if (TQ && qs.length < 4 && drawn % 10 === 0) { q = gl.createQuery(); gl.beginQuery(TQ.TIME_ELAPSED_EXT, q); }
    const auto = R.info.autoReset; R.info.autoReset = false; R.info.reset();
    inner();
    calls = R.info.render.calls; tris = R.info.render.triangles; R.info.autoReset = auto;
    if (q) { gl.endQuery(TQ.TIME_ELAPSED_EXT); qs.push(q); }
    const ms = performance.now() - a; js.push(ms); run?.js.push(ms); run?.calls.push(calls); drawn++;
    while (qs.length && gl.getQueryParameter(qs[0], gl.QUERY_RESULT_AVAILABLE)) { const x = qs.shift(); if (!gl.getParameter(TQ.GPU_DISJOINT_EXT)) { const v = gl.getQueryParameter(x, gl.QUERY_RESULT) / 1e6; gpuMs.push(v); run?.gpu.push(v); } gl.deleteQuery(x); }
  };

  // 장면이 잡고 있는 그래픽 메모리 어림값 (그림: 가로×세로×4×밉맵, 압축 그림은 실제 크기)
  function gfxMem() {
    const T = new Set(), G = new Set(); let tex = 0, geo = 0;
    const add = t => { if (!t?.isTexture || T.has(t.source)) return; T.add(t.source); if (t.isCompressedTexture) { for (const m of t.mipmaps) tex += m.data?.byteLength || 0; return; } const im = world.fit?.got.get(t) || t.image, w = im?.w || im?.width, h = im?.h || im?.height; if (w) tex += w * h * 4 * (t.generateMipmaps ? 4 / 3 : 1); };
    world.scene.traverse(o => { if (o.geometry && !G.has(o.geometry)) { G.add(o.geometry); for (const a of Object.values(o.geometry.attributes)) geo += a.array?.byteLength || 0; geo += o.geometry.index?.array?.byteLength || 0; } for (const m of [o.material].flat()) if (m) for (const k in m) add(m[k]); });
    return { tex, geo };
  }
  const heap = () => performance.memory?.usedJSHeapSize || 0;
  const net = () => performance.getEntriesByType('resource').reduce((a, x) => a + (x.transferSize || 0), 0);

  // ---------- 화면 ----------
  const box = el('div', 'position:fixed;left:6px;top:46px;z-index:99999;background:rgba(0,0,0,.72);color:#fff;font:11px/1.45 ui-monospace,Menlo,monospace;padding:6px 8px;border-radius:8px;max-width:62vw;white-space:pre-wrap;user-select:text;-webkit-user-select:text');
  const txt = el('div', ''), row = el('div', 'margin-top:5px;display:flex;gap:6px;flex-wrap:wrap');
  const btn = (t, f) => { const b = el('button', 'font:12px sans-serif;padding:6px 10px;border-radius:6px;border:0;background:#c98a1a;color:#111', t); b.onclick = f; row.append(b); return b; };
  const area = el('textarea', 'display:none;width:58vw;height:90px;margin-top:6px;font:11px monospace');
  box.append(txt, row, area); document.body.append(box);
  const b1 = btn('1분 재기', () => begin(60)), b10 = btn('10분 (발열)', () => begin(600)), bc = btn('결과 복사', copy); bc.style.display = 'none';
  btn('접기', () => { const f = txt.style.display !== 'none'; txt.style.display = f ? 'none' : ''; });

  async function begin(sec) {
    if (run) return;
    let bat = null; try { bat = await navigator.getBattery?.(); } catch (e) {}
    run = { sec, t: performance.now(), js: [], gaps: [], rest: [], gpu: [], calls: [], per: [], heap0: heap(), bat, bat0: bat?.level, hidden: 0 };
    b1.disabled = b10.disabled = true; bc.style.display = 'none'; area.style.display = 'none';
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch (e) {} // 재는 동안 화면이 꺼지지 않게 (안전한 주소에서만 됨)
    run.lock = lock;
  }
  let result = '';
  function finish() {
    const r = run; run = null; r.lock?.release?.(); const rs = r.rest.reduce((a, x) => a + x, 0), whole = rs + r.gaps.reduce((a, x) => a + x, 0); if (!r.gaps.length) r.gaps = r.rest;
    const n = r.gaps.length, tot = r.gaps.reduce((a, x) => a + x, 0), m = gfxMem(), sz = R.getDrawingBufferSize(new THREE.Vector2()), I = R.info;
    const worst1 = r.gaps.slice().sort((a, b) => b - a).slice(0, Math.max(1, Math.round(n / 100)));
    result = [
      `[홀덤 재기 결과${tag ? ' · ' + tag : ''}] 버전 ${version} · ${new Date().toLocaleString('ko-KR')}`,
      `기기 ${name} · ${gpu}`,
      `화면 ${innerWidth}x${innerHeight} (배율 ${devicePixelRatio}) → 그린 크기 ${sz.x}x${sz.y} · 화질 ${quality} · 효과 ${world.fx?.tier || 'off'} · 화면 주사율 ${live.hz}Hz`,
      `잰 시간 ${r.sec}초 · 앉은 사람 ${world.seats.filter(s => s.char).length}명`,
      `초당 그린 장수(움직일 때) 평균 ${(n / tot * 1000).toFixed(1)} · 하위 1% ${(1000 / (worst1.reduce((a, x) => a + x, 0) / worst1.length)).toFixed(1)}`,
      `가만히 있어서 30장으로 쉰 시간 ${Math.round(rs / whole * 100)}% · 1분에 그린 장수 ${Math.round(r.js.length / r.sec * 60)}`,
      `한 장 사이 ms 가운데 ${med(r.gaps).toFixed(1)} · 상위 95% ${pct(r.gaps, 0.95).toFixed(1)} · 가장 느린 순간 ${Math.max(...r.gaps).toFixed(0)}`,
      `한 장 계산(JS+그리기 명령) ms 가운데 ${med(r.js).toFixed(1)} · 95% ${pct(r.js, 0.95).toFixed(1)} · 최대 ${Math.max(...r.js).toFixed(0)}`,
      `그래픽카드 한 장 ms ${r.gpu.length ? `가운데 ${med(r.gpu).toFixed(1)} · 95% ${pct(r.gpu, 0.95).toFixed(1)}` : '이 브라우저는 알려 주지 않음'}`,
      `100ms 넘게 멈춘 횟수 ${r.gaps.filter(g => g > 100).length} · 50ms 넘은 횟수 ${r.gaps.filter(g => g > 50).length}`,
      `그리기 횟수 가운데 ${med(r.calls)} · 최대 ${Math.max(...r.calls)} · 삼각형 ${Math.round(tris / 1000)}천 · 셰이더 ${I.programs?.length}`,
      `메모리: 그림 ${mb(m.tex)} · 모양 ${mb(m.geo)} · JS ${heap() ? mb(r.heap0) + '→' + mb(heap()) : '이 브라우저는 알려 주지 않음'}`,
      `받은 양 ${mb(net())} · 연 뒤 ${Math.round((performance.now() - t0) / 1000)}초`,
      `배터리 ${r.bat ? `${Math.round(r.bat0 * 100)}%→${Math.round(r.bat.level * 100)}%${r.bat.charging ? ' (충전 중)' : ''}` : '알 수 없음'}`,
      `시간별 초당 장수 ${r.per.map(x => x.toFixed(0)).join(' ')}`,
    ].join('\n');
    area.value = result; area.style.display = 'block'; bc.style.display = ''; b1.disabled = b10.disabled = false;
  }
  function copy() {
    area.focus(); area.select(); area.setSelectionRange(0, result.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} // 집 안 주소(http)에서는 navigator.clipboard 가 막혀 있음
    if (!ok) navigator.clipboard?.writeText(result).then(() => { bc.textContent = '복사됨'; }).catch(() => {});
    bc.textContent = ok ? '복사됨' : '길게 눌러 복사'; setTimeout(() => { bc.textContent = '결과 복사'; }, 2500);
  }
  window.__perf = { begin, get result() { return result; }, get live() { return live; } }; // 자동 시험용

  (function tick() {
    requestAnimationFrame(tick); ticks++;
    const now = performance.now();
    if (run) { const k = Math.max(1, run.sec / 12), i = Math.floor((now - run.t) / 1000 / k); if (i > (run.pi ?? 0)) { run.per.push((run.js.length - (run.pn || 0)) / k); run.pn = run.js.length; run.pi = i; } if (now - run.t >= run.sec * 1000) finish(); }
    if (now - secT < 1000) return;
    const s = (now - secT) / 1000; live = { fps: Math.round(drawn / s), hz: Math.round(ticks / s), js: med(js), worst, gpu: med(gpuMs) };
    secT = now; ticks = 0; drawn = 0; js = []; gaps = []; gpuMs = []; worst = 0;
    if (txt.style.display === 'none') return;
    if (!last || now - last > 3000) { last = now; live.m = gfxMem(); start._m = live.m; }
    const m = start._m;
    txt.textContent = `${live.fps}장/초 (화면 ${live.hz}Hz)\n계산 ${live.js.toFixed(1)}ms${live.gpu ? ` · 그래픽 ${live.gpu.toFixed(1)}ms` : ''} · 가장 느림 ${live.worst.toFixed(0)}ms\n그리기 ${calls} · 삼각형 ${Math.round(tris / 1000)}천\n그림 ${mb(m.tex)} · 모양 ${mb(m.geo)}${heap() ? ` · JS ${mb(heap())}` : ''}\n${name}\n화질 ${quality} · 효과 ${world.fx?.tier || 'off'}${tag ? ' · ' + tag : ''}${run ? `\n재는 중 ${Math.ceil(run.sec - (now - run.t) / 1000)}초 남음` : ''}`;
  })();
}

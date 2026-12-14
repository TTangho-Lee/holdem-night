// 웹캠 시선 추적 (시험판): 카메라로 고개·눈 방향을 읽어 마우스로 돌리던 시야(look) 값을 대신 채움
// - 영상은 이 기기 안에서만 처리 (작업자 스레드의 MediaPipe 얼굴 인식). 서버·다른 사람에게는 각도 숫자만 감
// - 저해상도(320x240), 초당 15회 인식. 게임 화면이 버벅이면 인식 횟수를 줄이고, 그래도 느리면 스스로 꺼짐 → 드래그로 돌아감
import { HeadMapper, LookInterp, headAnglesFromMatrix, eyeFromBlendshapes, DEFAULTS } from './headtrack-core.js';
import { FaceMapper, faceFromBlendshapes, NEUTRAL_FACE } from './face-core.js';
import { openCamera, cameraClosed } from './camera.js';

const ROOT = new URL('../', import.meta.url).href; // client/ (웹·앱 어디서 열어도 같은 기준)
const KEYS = ['yaw', 'pitch', 'eyeYaw', 'eyePitch'];
const VIDEO = { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' };
const camErr = e => e && e.name === 'NotAllowedError' ? 'denied' : e && e.name === 'NotFoundError' ? 'nocamera' : 'camera';

export function cameraSupport() {
  if (!window.isSecureContext) return 'insecure'; // 브라우저가 https 나 localhost 에서만 카메라를 허락
  if (!navigator.mediaDevices?.getUserMedia) return 'nodevice';
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') return 'old';
  return 'ok';
}

// 얼굴 인식에 쓰는 파일 (모두 게임 서버가 내보냄, 외부 인터넷에서 받지 않음)
export const ENGINE_FILES = ['vendor/mediapipe/vision_bundle.mjs', 'vendor/mediapipe/wasm/vision_wasm_module_internal.js',
  'vendor/mediapipe/wasm/vision_wasm_module_internal.wasm', 'vendor/mediapipe/face_landmarker.task'];
// 불러오기가 실패했을 때 어느 파일을 게임 서버에서 못 받았는지 확인 → [{ file, status, npm }]
export async function checkEngineFiles(root = ROOT) {
  const bad = [];
  await Promise.all(ENGINE_FILES.map(async f => {
    try {
      const r = await fetch(root + f, { method: 'HEAD', cache: 'no-store' });
      if (!r.ok) bad.push({ file: f.split('/').pop(), status: r.status, npm: r.headers.get('X-HN-Missing') === 'npm-install' });
    } catch (e) { bad.push({ file: f.split('/').pop(), status: 0, npm: false }); }
  }));
  return bad;
}

export class HeadTracker {
  constructor({ onState = () => {}, hz = 15 } = {}) {
    this.onState = onState; this.hz = hz; this.baseHz = hz;
    this.mapper = new HeadMapper();
    this.faceMap = new FaceMapper();
    this.face = null; // 지금 표정 값 (face-core.js 의 7개). 얼굴이 안 보이면 평소 얼굴로 돌아감
    this.listeners = new Set(); // 인식 결과를 더 쓰고 싶은 곳(예: 나중의 카메라 캐릭터 만들기)이 붙는 자리: fn({ head, eye, bs, t })
    this.interp = new LookInterp(1.25 / hz, 1 / hz);
    this.on = false; this.state = 'off';
    this.out = { yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0 };
    this.lastFace = 0; this.lostOut = null;
    this.perf = { frames: 0, t0: 0, slow: 0, ms: [] };
  }
  set(opts) {
    this.mapper.set(opts);
  }
  recenter() { this.mapper.recenter(); this.faceMap.recenter(); this.setState('calibrating'); }
  setState(s, info) { if (this.state === s && !info) return; this.state = s; this.onState(s, info); }

  async start() {
    if (this.on) return;
    const sup = cameraSupport();
    if (sup !== 'ok') { this.setState('error', sup); return; }
    this.on = true; this.setState('starting');
    try {
      this.stream = await openCamera(VIDEO); // 고른 카메라 (없으면 PC 웹캠을 휴대폰·가상 카메라보다 먼저)
    } catch (e) {
      this.on = false; this.setState('error', camErr(e)); return;
    }
    if (!this.on) { this.stopStream(); return; } // 기다리는 동안 껐음
    const v = this.video = document.createElement('video');
    v.muted = true; v.playsInline = true; v.srcObject = this.stream;
    try { await v.play(); } catch (e) {}
    this.inMain = false;
    this.startEngine(false);
    // 모델(3.7MB)·엔진(15MB)을 받는 데 너무 오래 걸리면 조용히 멈춰 있지 않고 알림
    clearTimeout(this.loadTimer);
    this.loadTimer = setTimeout(() => { if (this.on && this.state === 'loading') this.fail('timeout'); }, 60000);
    this.setState('loading');
  }

  // 얼굴 인식 엔진 켜기: 기본은 작업자 스레드. main=true 면 게임 화면 쪽에서 (작업자 안에서 그래픽을 못 쓰는 브라우저용)
  startEngine(main) {
    // 기본은 그래픽 카드(GPU)로 인식. ?camcpu=1 (또는 저장값 hn_camCPU) 이면 CPU로 (그래픽 드라이버가 말썽일 때·검수용)
    let cpu = /[?&]camcpu=1/.test(location.search); try { cpu = cpu || localStorage.getItem('hn_camCPU') === '1'; } catch (e) {}
    const init = { type: 'init', base: ROOT, delegate: cpu ? 'CPU' : 'GPU' };
    if (!main) {
      try {
        this.worker = new Worker(new URL('./headtrack-worker.js', import.meta.url), { type: 'module' });
      } catch (e) { return this.startEngine(true); }
      this.worker.onmessage = e => this.onMsg(e.data);
      this.worker.onerror = e => { e.preventDefault?.(); this.engineFailed((e.message || '작업자 스레드 오류') + (e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno : '')); };
      this.worker.postMessage(init);
      return;
    }
    this.inMain = true;
    const gen = this.gen = (this.gen || 0) + 1;
    import('./headtrack-engine.js').then(({ createEngine }) => {
      if (!this.on || gen !== this.gen) return;
      const handle = createEngine(m => setTimeout(() => { if (gen === this.gen) this.onMsg(m); }, 0));
      this.worker = { postMessage: m => { handle(m); }, terminate: () => {} };
      this.worker.postMessage(init);
    }, e => this.fail('worker', '엔진 파일을 읽지 못함: ' + (e && e.message || e)));
  }
  // 작업자 스레드에서 안 되면 한 번은 게임 화면 쪽에서 다시 해 봄. 그래도 안 되면 이유와 함께 알림
  engineFailed(msg, code) {
    if (!this.on) return;
    if (!this.inMain) {
      console.warn('[시선 추적] 작업자 스레드에서 얼굴 인식이 안 돼 화면 쪽에서 다시 시도해요:', msg);
      this.firstErr = msg;
      try { this.worker?.postMessage({ type: 'close' }); } catch (e) {}
      const w = this.worker; if (w) w.onmessage = null; setTimeout(() => w?.terminate?.(), 500);
      this.worker = null;
      this.setState('loading');
      this.startEngine(true);
      return;
    }
    this.fail(code === 'detect' ? 'detect' : 'model', (this.firstErr ? '작업자: ' + this.firstErr + ' / 화면: ' : '') + msg);
  }

  onMsg(m) {
    if (!this.on) return;
    if (m.type === 'ready') {
      this.delegate = m.delegate + (this.inMain ? '(화면)' : ''); this.mapper.reset(); this.faceMap.reset(); this.interp.buf = [];
      clearTimeout(this.loadTimer);
      if (m.why) console.info('[시선 추적] 그래픽 카드 대신 CPU 로 인식해요:', m.why);
      this.setState('calibrating'); this.pump();
    }
    else if (m.type === 'delegate') { this.delegate = m.delegate; console.info('[시선 추적] 인식 중 오류로 CPU 로 바꿨어요:', m.why); }
    else if (m.type === 'error') this.engineFailed(m.msg, m.code);
    else if (m.type === 'result') {
      if (m.err) { this.lastErr = m.err; console.warn('[시선 추적] 인식 오류:', m.err); }
      if (m.skip) { this.timer = setTimeout(() => this.pump(), 100); return; }
      this.onResult(m);
    }
  }

  // 인식 요청 (작업자가 끝나야 다음 요청 → 밀리지 않음)
  pump() {
    if (!this.on || !this.video) return;
    clearTimeout(this.timer);
    const v = this.video;
    const go = () => {
      if (!this.on) return;
      if (v.readyState < 2 || document.hidden) { this.timer = setTimeout(go, 200); return; }
      this.sentAt = performance.now();
      createImageBitmap(v).then(img => {
        if (!this.on || !this.worker) { img.close(); this.timer = setTimeout(go, 200); return; }
        this.worker.postMessage({ type: 'frame', img, ts: this.sentAt, id: this.sentAt }, [img]);
      }, () => { this.timer = setTimeout(go, 200); });
    };
    const wait = Math.max(0, 1000 / this.hz - (performance.now() - (this.lastAsk || 0)));
    this.lastAsk = performance.now() + wait;
    this.timer = setTimeout(go, wait);
  }

  onResult(m) {
    const now = performance.now(), t = now / 1000;
    this.perf.ms.push(m.ms || 0); if (this.perf.ms.length > 30) this.perf.ms.shift();
    if (m.face) {
      this.lastFace = now; this.lostOut = null;
      const head = headAnglesFromMatrix(m.mat), eye = eyeFromBlendshapes(m.bs || {});
      const r = this.mapper.update(head, eye.blink > 0.5 ? null : eye, t);
      this.raw = head;
      this.face = this.faceMap.update(faceFromBlendshapes(m.bs || {}), t);
      for (const fn of this.listeners) { try { fn({ head, eye, bs: m.bs || {}, t }); } catch (e) { console.warn(e); } }
      if (r.calibrating) this.setState('calibrating');
      else { this.setState('tracking'); this.interp.push(r, t); }
    } else if (this.lastFace && now - this.lastFace > 1000) {
      // 얼굴이 1초 넘게 안 보이면(자리를 비움·카메라 가림) 천천히 정면으로 돌아옴
      this.setState('noface');
      this.lostOut ||= { ...this.out, t };
      const k = Math.min(1, (t - this.lostOut.t) / 1.2), w = k * k * (3 - 2 * k);
      const o = {}; for (const key of KEYS) o[key] = this.lostOut[key] * (1 - w);
      this.interp.push(o, t);
      this.face = null; // 얼굴이 안 보이면 표정은 평소 얼굴로 (받는 쪽이 천천히 돌아감)
    } else if (!this.lastFace) this.setState('noface');
    this.pump();
  }

  // 화면 매 프레임: 지금 쓸 시야 값 (초당 15번 오는 인식 사이를 이어서 부드럽게)
  sample(now) {
    if (!this.on || this.state === 'loading' || this.state === 'starting') return null;
    const v = this.interp.sample(now / 1000, KEYS);
    if (v) this.out = v;
    this.watch(now);
    return this.out;
  }

  // 게임 화면이 느려지면: 인식을 초당 10회로 줄이고, 그래도 계속 느리면 끄고 드래그로 돌아감
  watch(now) {
    const p = this.perf;
    if (!p.t0) { p.t0 = now; p.frames = 0; return; }
    p.frames++;
    const sec = (now - p.t0) / 1000;
    if (sec < 2) return;
    const fps = p.frames / sec;
    p.t0 = now; p.frames = 0;
    this.fps = fps;
    if (fps < (this.minFps ?? 15)) p.slow++; else p.slow = Math.max(0, p.slow - 1);
    if (p.slow >= 2 && this.hz > 10) { this.hz = 10; this.interp = new LookInterp(1.25 / this.hz, 1 / this.hz); p.slow = 0; this.onState(this.state, 'slower'); }
    else if (p.slow >= 3 && this.hz <= 10) this.fail('slow');
  }

  async fail(reason, msg) {
    if (msg) console.warn('[시선 추적]', reason, msg);
    this.errMsg = msg || '';
    this.missing = [];
    if (reason === 'model' || reason === 'worker' || reason === 'timeout') {
      const gen = this.gen;
      try { this.missing = await checkEngineFiles(); } catch (e) {}
      if (this.missing.length) console.warn('[시선 추적] 게임 서버에서 못 받은 파일:', this.missing.map(m => m.file + ' (' + (m.status || '연결 실패') + ')').join(', '));
      if (gen !== this.gen || !this.on) return; // 확인하는 사이에 껐거나 다시 켬
    }
    this.stop();
    this.setState('error', reason);
  }

  // 켜 둔 채 다른 카메라로 바꾸기 (얼굴 인식 엔진은 그대로, 영상만 바꿈). 바꾼 뒤엔 정면을 다시 맞춤
  async switchCamera() {
    if (!this.on || !this.video) return false;
    const tok = this.camTok = (this.camTok || 0) + 1; // 바꾸는 사이에 끄거나 또 바꾸면 이번 결과는 버림
    this.stopStream();
    let s;
    try { s = await openCamera(VIDEO); } catch (e) { if (this.on && tok === this.camTok) { this.stop(); this.setState('error', camErr(e)); } return false; }
    if (!this.on || tok !== this.camTok || !this.video) { s.getTracks().forEach(tr => tr.stop()); return false; }
    this.stream = s; this.video.srcObject = s;
    try { await this.video.play(); } catch (e) {}
    this.lastFace = 0; this.recenter();
    return true;
  }

  stopStream() { this.stream?.getTracks().forEach(tr => tr.stop()); this.stream = null; cameraClosed(); }
  stop() {
    this.on = false; this.camTok = (this.camTok || 0) + 1;
    clearTimeout(this.timer); clearTimeout(this.loadTimer);
    try { this.worker?.postMessage({ type: 'close' }); } catch (e) {}
    const w = this.worker; this.worker = null; this.gen = (this.gen || 0) + 1;
    setTimeout(() => w?.terminate?.(), 500);
    this.stopStream();
    if (this.video) { this.video.srcObject = null; this.video = null; }
    this.hz = this.baseHz; this.interp = new LookInterp(1.25 / this.hz, 1 / this.hz);
    this.perf = { frames: 0, t0: 0, slow: 0, ms: [] };
    this.out = { yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0 };
    this.lastFace = 0; this.face = null;
    this.setState('off');
  }
}

export { DEFAULTS };
export { sensFromPct, DEFAULT_SENS_PCT } from './headtrack-core.js';

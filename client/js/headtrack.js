// 웹캠 시선 추적 (시험판): 카메라로 고개·눈 방향을 읽어 마우스로 돌리던 시야(look) 값을 대신 채움
// - 영상은 이 기기 안에서만 처리 (작업자 스레드의 MediaPipe 얼굴 인식). 서버·다른 사람에게는 각도 숫자만 감
// - 저해상도(320x240), 초당 15회 인식. 게임 화면이 버벅이면 인식 횟수를 줄이고, 그래도 느리면 스스로 꺼짐 → 드래그로 돌아감
import { HeadMapper, LookInterp, headAnglesFromMatrix, eyeFromBlendshapes, DEFAULTS } from './headtrack-core.js';

const ROOT = new URL('../', import.meta.url).href; // client/ (웹·앱 어디서 열어도 같은 기준)
const KEYS = ['yaw', 'pitch', 'eyeYaw', 'eyePitch'];

export function cameraSupport() {
  if (!window.isSecureContext) return 'insecure'; // 브라우저가 https 나 localhost 에서만 카메라를 허락
  if (!navigator.mediaDevices?.getUserMedia) return 'nodevice';
  if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') return 'old';
  return 'ok';
}

export class HeadTracker {
  constructor({ onState = () => {}, hz = 15 } = {}) {
    this.onState = onState; this.hz = hz; this.baseHz = hz;
    this.mapper = new HeadMapper();
    this.interp = new LookInterp(1.25 / hz, 1 / hz);
    this.on = false; this.state = 'off';
    this.out = { yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0 };
    this.lastFace = 0; this.lostOut = null;
    this.perf = { frames: 0, t0: 0, slow: 0, ms: [] };
  }
  set(opts) {
    this.mapper.set(opts);
  }
  recenter() { this.mapper.recenter(); this.setState('calibrating'); }
  setState(s, info) { if (this.state === s && !info) return; this.state = s; this.onState(s, info); }

  async start() {
    if (this.on) return;
    const sup = cameraSupport();
    if (sup !== 'ok') { this.setState('error', sup); return; }
    this.on = true; this.setState('starting');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' } });
    } catch (e) {
      this.on = false; this.setState('error', e && e.name === 'NotAllowedError' ? 'denied' : e && e.name === 'NotFoundError' ? 'nocamera' : 'camera'); return;
    }
    if (!this.on) { this.stopStream(); return; } // 기다리는 동안 껐음
    const v = this.video = document.createElement('video');
    v.muted = true; v.playsInline = true; v.srcObject = this.stream;
    try { await v.play(); } catch (e) {}
    this.worker = new Worker(new URL('./headtrack-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = e => this.onMsg(e.data);
    this.worker.onerror = () => this.fail('worker');
    // 기본은 그래픽 카드(GPU)로 인식. ?camcpu=1 (또는 저장값 hn_camCPU) 이면 CPU로 (그래픽 드라이버가 말썽일 때·검수용)
    let cpu = /[?&]camcpu=1/.test(location.search); try { cpu = cpu || localStorage.getItem('hn_camCPU') === '1'; } catch (e) {}
    this.worker.postMessage({ type: 'init', base: ROOT, delegate: cpu ? 'CPU' : 'GPU' });
    this.setState('loading');
  }

  onMsg(m) {
    if (!this.on) return;
    if (m.type === 'ready') { this.delegate = m.delegate; this.mapper.reset(); this.interp.buf = []; this.setState('calibrating'); this.pump(); }
    else if (m.type === 'error') this.fail('model', m.msg);
    else if (m.type === 'result') this.onResult(m);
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
        if (!this.on) { img.close(); return; }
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
      if (r.calibrating) this.setState('calibrating');
      else { this.setState('tracking'); this.interp.push(r, t); }
    } else if (this.lastFace && now - this.lastFace > 1000) {
      // 얼굴이 1초 넘게 안 보이면(자리를 비움·카메라 가림) 천천히 정면으로 돌아옴
      this.setState('noface');
      this.lostOut ||= { ...this.out, t };
      const k = Math.min(1, (t - this.lostOut.t) / 1.2), w = k * k * (3 - 2 * k);
      const o = {}; for (const key of KEYS) o[key] = this.lostOut[key] * (1 - w);
      this.interp.push(o, t);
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
    if (fps < (this.minFps ?? 24)) p.slow++; else p.slow = Math.max(0, p.slow - 1);
    if (p.slow >= 2 && this.hz > 10) { this.hz = 10; this.interp = new LookInterp(1.25 / this.hz, 1 / this.hz); p.slow = 0; this.onState(this.state, 'slower'); }
    else if (p.slow >= 3 && this.hz <= 10) this.fail('slow');
  }

  fail(reason, msg) {
    if (msg) console.warn('[시선 추적]', reason, msg);
    this.stop();
    this.setState('error', reason);
  }

  stopStream() { this.stream?.getTracks().forEach(tr => tr.stop()); this.stream = null; }
  stop() {
    this.on = false;
    clearTimeout(this.timer);
    try { this.worker?.postMessage({ type: 'close' }); } catch (e) {}
    setTimeout(() => this.worker?.terminate(), 500);
    this.stopStream();
    if (this.video) { this.video.srcObject = null; this.video = null; }
    this.hz = this.baseHz; this.interp = new LookInterp(1.25 / this.hz, 1 / this.hz);
    this.perf = { frames: 0, t0: 0, slow: 0, ms: [] };
    this.out = { yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0 };
    this.lastFace = 0;
    this.setState('off');
  }
}

export { DEFAULTS };

// 웹캠 얼굴 인식 엔진 (MediaPipe). 작업자 스레드(headtrack-worker.js)에서 돌리는 게 기본이고,
// 브라우저가 작업자 안에서 그래픽(WebGL)을 못 쓰면 게임 화면 쪽(메인 스레드)에서 같은 코드를 돌림.
// 받는 것: 작은 영상 한 장(ImageBitmap). 돌려주는 것: 고개 회전 행렬과 눈 방향 값(숫자)뿐. 영상은 이 기기 밖으로 나가지 않음.
import { FaceLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

const msgOf = e => String((e && (e.message || e.type)) || e).slice(0, 300);

// post(msg) 로 결과를 돌려주는 처리기를 만듦. 반환값 handle(msg) 에 init/frame/close 를 넣음
export function createEngine(post) {
  let lm = null, busy = false, cur = null, base = '', errRun = 0, factory = null;

  // MediaPipe 는 만들 때마다 전역 ModuleFactory 를 지워 버리고, 두 번째엔 같은 로더 파일을 다시 import 하는데
  // 브라우저가 모듈을 캐시해 다시 실행하지 않음 → "ModuleFactory not set." 로 실패.
  // (그래서 예전엔 그래픽 카드(GPU) 방식이 한 번 막히면 CPU 로 다시 켜는 것까지 항상 실패했음)
  // → 로더를 여기서 한 번만 불러 두고, 만들 때마다 전역 값을 다시 넣고, MediaPipe 에는 로더 경로를 주지 않음
  async function make(delegate) {
    if (!factory) {
      const m = await import(base + 'vendor/mediapipe/wasm/vision_wasm_module_internal.js');
      factory = m.default || globalThis.ModuleFactory;
      if (!factory) throw new Error('얼굴 인식 엔진 파일을 읽지 못함');
    }
    globalThis.ModuleFactory = factory;
    const fileset = { wasmBinaryPath: base + 'vendor/mediapipe/wasm/vision_wasm_module_internal.wasm' };
    return FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: base + 'vendor/mediapipe/face_landmarker.task', delegate },
      runningMode: 'VIDEO', numFaces: 1,
      outputFacialTransformationMatrixes: true, outputFaceBlendshapes: true,
      minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
  }

  // GPU 로 먼저, 안 되면 CPU 로. 둘 다 안 되면 두 이유를 모두 돌려줌
  async function init(delegate) {
    const why = [];
    for (const d of delegate === 'CPU' ? ['CPU'] : ['GPU', 'CPU']) {
      try { lm = await make(d); cur = d; return { delegate: d, why }; }
      catch (e) { why.push(d + ': ' + msgOf(e)); lm = null; }
    }
    throw new Error(why.join(' / '));
  }

  async function toCPU(reason) {
    try { lm?.close(); } catch (e) {}
    lm = null;
    try { lm = await make('CPU'); cur = 'CPU'; errRun = 0; post({ type: 'delegate', delegate: 'CPU', why: reason }); }
    catch (e) { post({ type: 'error', code: 'detect', msg: 'GPU 인식 오류(' + reason + ') 뒤 CPU 도 실패: ' + msgOf(e) }); }
  }

  return async function handle(m) {
    if (m.type === 'init') {
      base = m.base;
      try { const r = await init(m.delegate || 'GPU'); post({ type: 'ready', delegate: r.delegate, why: r.why.join(' / ') }); }
      catch (e) { post({ type: 'error', code: 'init', msg: msgOf(e) }); }
    } else if (m.type === 'frame') {
      const img = m.img;
      if (!lm || busy) { img.close?.(); post({ type: 'result', id: m.id, face: false, skip: true }); return; }
      busy = true;
      const t0 = performance.now();
      let out = { type: 'result', id: m.id, face: false };
      try {
        const r = lm.detectForVideo(img, m.ts);
        errRun = 0;
        const mat = r.facialTransformationMatrixes?.[0]?.data;
        if (mat) {
          const bs = {};
          for (const c of r.faceBlendshapes?.[0]?.categories || []) if (/^(eye|jaw|mouth|brow|cheek)/.test(c.categoryName)) bs[c.categoryName] = +c.score.toFixed(4); // 눈 방향 + 표정 (약 45개 숫자)
          out = { type: 'result', id: m.id, face: true, mat: Array.from(mat), bs };
        }
      } catch (e) { errRun++; out = { type: 'result', id: m.id, face: false, err: msgOf(e) }; }
      img.close?.();
      out.ms = performance.now() - t0;
      // 만들기는 됐는데 인식할 때마다 오류 → 조용히 '얼굴 찾는 중'에 머물지 않고 CPU 로, 그래도 안 되면 알림
      if (errRun >= 3 && cur === 'GPU') await toCPU(out.err);
      else if (errRun >= 5) { post({ type: 'error', code: 'detect', msg: '인식할 때마다 오류: ' + out.err }); errRun = 0; }
      busy = false;
      post(out);
    } else if (m.type === 'close') {
      try { lm?.close(); } catch (e) {}
      lm = null;
    }
  };
}

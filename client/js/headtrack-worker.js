// 웹캠 얼굴 인식 (게임 화면과 따로 도는 작업자 스레드 — 인식하는 동안 화면이 멈칫하지 않게)
// 받는 것: 작은 영상 한 장(ImageBitmap). 돌려주는 것: 고개 회전 행렬과 눈 방향 값(숫자)뿐. 영상은 이 기기 밖으로 나가지 않음.
import { FaceLandmarker, FilesetResolver } from '../vendor/mediapipe/vision_bundle.mjs';

let lm = null, busy = false;

async function init(base, delegate) {
  const fs = await FilesetResolver.forVisionTasks(base + 'vendor/mediapipe/wasm', true);
  const opts = d => ({
    baseOptions: { modelAssetPath: base + 'vendor/mediapipe/face_landmarker.task', delegate: d },
    runningMode: 'VIDEO', numFaces: 1,
    outputFacialTransformationMatrixes: true, outputFaceBlendshapes: true,
    minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  try { lm = await FaceLandmarker.createFromOptions(fs, opts(delegate)); return delegate; }
  catch (e) { if (delegate === 'CPU') throw e; lm = await FaceLandmarker.createFromOptions(fs, opts('CPU')); return 'CPU'; }
}

self.onmessage = async ({ data: m }) => {
  if (m.type === 'init') {
    try { const d = await init(m.base, m.delegate || 'GPU'); self.postMessage({ type: 'ready', delegate: d }); }
    catch (e) { self.postMessage({ type: 'error', msg: String(e && e.message || e) }); }
  } else if (m.type === 'frame') {
    const img = m.img;
    if (!lm || busy) { img.close?.(); return; }
    busy = true;
    const t0 = performance.now();
    let out = { type: 'result', id: m.id, face: false };
    try {
      const r = lm.detectForVideo(img, m.ts);
      const mat = r.facialTransformationMatrixes?.[0]?.data;
      if (mat) {
        const bs = {};
        for (const c of r.faceBlendshapes?.[0]?.categories || []) if (/^eye/.test(c.categoryName)) bs[c.categoryName] = c.score;
        out = { type: 'result', id: m.id, face: true, mat: Array.from(mat), bs };
      }
    } catch (e) { out = { type: 'result', id: m.id, face: false, err: String(e && e.message || e) }; }
    img.close?.();
    out.ms = performance.now() - t0;
    busy = false;
    self.postMessage(out);
  } else if (m.type === 'close') {
    try { lm?.close(); } catch (e) {}
    lm = null; self.close();
  }
};

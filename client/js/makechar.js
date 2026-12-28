// 입장 전에 카메라로 내 캐릭터 만들기 (앉기 창의 버튼)
// 1) 동의 → 2) 카메라 미리보기·찍기 → 3) 이 기기 안에서 읽기 → 4) 만든 캐릭터 미리보기 (다시 찍기·다른 모습·그만두기)
// 사진은 화면 메모리에서만 쓰고 버림. 밖으로 나가는 값: 고른 기본 캐릭터 이름 + { s 피부, h 머리, t 옷 색, l 머리 길이 }
import * as THREE from 'three';
import { analyzePhoto, rankAvatars, cleanMade, AVATAR_LOOKS } from './makechar-core.js';
import { openCamera, cameraClosed, bindCameraSelect } from './camera.js';
import { loadAvatar, AvatarBody, customizeBody, avatarsEnabled, PLAYER_AVATARS, QUALITY } from './avatar.js';
import { Character } from './character.js';

const ROOT = new URL('../', import.meta.url).href;
const $ = s => document.querySelector(s);
let tools = null, stream = null, view = null, camBound = false, recam = null;

// 얼굴 점(FaceLandmarker) + 머리카락 판별(ImageSegmenter, 머리카락 모델). 사진 한 장용(IMAGE), CPU
// (MediaPipe 는 만들 때마다 전역 ModuleFactory 를 지움 → 로더를 한 번만 불러 두고 만들 때마다 다시 넣음. headtrack-engine.js 와 같은 이유)
async function loadTools() {
  if (tools) return tools;
  const V = await import('../vendor/mediapipe/vision_bundle.mjs');
  const m = await import(ROOT + 'vendor/mediapipe/wasm/vision_wasm_module_internal.js');
  const factory = m.default || globalThis.ModuleFactory;
  if (!factory) throw new Error('얼굴 인식 엔진 파일을 읽지 못함');
  const fileset = { wasmBinaryPath: ROOT + 'vendor/mediapipe/wasm/vision_wasm_module_internal.wasm' };
  const make = (C, opts) => { globalThis.ModuleFactory = factory; return C.createFromOptions(fileset, opts); };
  const face = await make(V.FaceLandmarker, { baseOptions: { modelAssetPath: ROOT + 'vendor/mediapipe/face_landmarker.task', delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 1 });
  let hair = null;
  try { hair = await make(V.ImageSegmenter, { baseOptions: { modelAssetPath: ROOT + 'vendor/mediapipe/hair_segmenter.tflite', delegate: 'CPU' }, runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false }); }
  catch (e) { console.warn('[캐릭터 만들기] 머리카락 판별을 못 켬:', e); }
  return (tools = { face, hair });
}

// 캔버스(사진) → 읽은 모습. 얼굴이 없으면 null
export async function readPhoto(canvas) {
  const { face, hair } = await loadTools();
  const r = face.detect(canvas);
  const lm = r.faceLandmarks?.[0];
  if (!lm) return null;
  const W = canvas.width, H = canvas.height;
  let mask = null;
  if (hair) {
    const s = hair.segment(canvas), cm = s.categoryMask;
    if (cm) {
      const a = cm.getAsUint8Array(), mw = cm.width, mh = cm.height;
      mask = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) mask[y * W + x] = a[Math.floor(y * mh / H) * mw + Math.floor(x * mw / W)] === 1 ? 1 : 0;
      cm.close?.();
    }
    s.close?.();
  }
  const img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
  return analyzePhoto(img, lm, mask);
}

// 만든 캐릭터 미리보기 (작은 3D 화면). 화질 높음: 실사 기본 캐릭터에 색을 입힘 / 낮음: 도형 캐릭터
const STAND = 1.9;
export async function preview(el, name, made) {
  if (!view) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.outputColorSpace = THREE.SRGBColorSpace; r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    const sc = new THREE.Scene(), low = QUALITY === 'low';
    // 게임 화면과 같은 톤·비슷한 빛. 앞 조명은 캐릭터 재질 안에 있고 테이블 가운데(원점)에서 비추므로, 미리보기도 자리에 앉은 것처럼 원점에서 떨어뜨려 놓음 (STAND)
    r.toneMapping = low ? THREE.ACESFilmicToneMapping : THREE.NeutralToneMapping; r.toneMappingExposure = low ? 1 : 1.1;
    sc.add(new THREE.HemisphereLight(low ? '#fff6ea' : '#ffe2c4', low ? '#6b5a48' : '#3a2a1c', low ? 1.6 : 0.7), new THREE.AmbientLight('#ffffff', low ? 0.35 : 0.25));
    const dl = new THREE.DirectionalLight('#fff0dc', low ? 1.1 : 0.6); dl.position.set(0.6, 1.5, 2); sc.add(dl);
    view = { r, sc, cam: new THREE.PerspectiveCamera(30, 1, 0.05, 20), obj: null, n: 0 };
  }
  const n = ++view.n;
  el.innerHTML = ''; el.append(view.r.domElement);
  const w = el.clientWidth || 220, h = el.clientHeight || 260;
  view.r.setSize(w, h); view.cam.aspect = w / h; view.cam.updateProjectionMatrix();
  let obj, headY;
  if (avatarsEnabled) {
    const src = await loadAvatar(name);
    if (n !== view.n) return;
    const body = new AvatarBody(src, {});
    customizeBody(body, name, made, AVATAR_LOOKS[name]);
    obj = body.model; obj.updateMatrixWorld(true);
    headY = body.B.Head.getWorldPosition(new THREE.Vector3()).y;
  } else {
    const ch = new Character({ color: made.t || '#3a6ea5', seed: 3, made });
    try { ch.update(1 / 60, 0); } catch (e) {} // 팔 자리 잡기
    obj = ch.root; obj.rotation.y = 0; obj.updateMatrixWorld(true);
    headY = ch.head.getWorldPosition(new THREE.Vector3()).y + 0.1;
  }
  if (view.obj) view.sc.remove(view.obj);
  view.obj = obj; view.sc.add(obj);
  obj.position.z -= STAND; view.cam.position.set(0, headY - 0.05, 1.25 - STAND); view.cam.lookAt(0, headY - 0.12, -STAND);
  view.t0 = performance.now();
  if (!view.raf) {
    // 천천히 좌우로 돌려 보여줌 (그림이 늦게 불러와져도 다시 그려짐). 창이 닫히면 멈춤
    const loop = () => {
      if (!view.obj || !el.isConnected || el.closest('.hidden')) { view.raf = 0; return; }
      view.obj.rotation.y = Math.sin((performance.now() - view.t0) / 1400) * 0.45;
      view.r.render(view.sc, view.cam);
      view.raf = requestAnimationFrame(loop);
    };
    view.raf = requestAnimationFrame(loop);
  }
  view.r.render(view.sc, view.cam);
}

function stopCam() { if (stream) cameraClosed(); stream?.getTracks().forEach(t => t.stop()); stream = null; }

// 창 열기. done({ avatar, made, color }) 또는 null(그만두기)
export function openMaker(done) {
  const M = $('#makeModal'), step = k => M.querySelectorAll('[data-step]').forEach(s => s.classList.toggle('hidden', s.dataset.step !== k));
  const video = $('#makeVideo'), msg = $('#makeMsg');
  let look = null, order = [], pick = 0;
  const close = res => { stopCam(); M.classList.add('hidden'); done(res); };
  const made = () => cleanMade({ s: look.skin, h: look.hair, t: look.top, l: look.hairLen });
  const show = async () => {
    const m = made(), name = order[pick];
    $('#makeSw').innerHTML = [['피부', m.s], ['머리', m.h], ['옷', m.t]].map(([k, c]) => `<span><i style="background:${c || 'transparent'}"></i>${k}${c ? '' : ' (못 읽음)'}</span>`).join('') + `<span>머리 길이: ${['아주 짧음', '짧음', '긺'][m.l]}</span>`;
    $('#makeNote').textContent = look.why.length ? `${look.why.map(w => ({ hair: '머리카락', top: '옷' }[w])).join('·')} 색은 사진에서 잘 안 보여서 기본 캐릭터 그대로 둘게요.` : '';
    step('preview');
    try { await preview($('#makeView'), name, m); } catch (e) { console.warn(e); }
  };
  const shoot = async () => {
    msg.textContent = '';
    let k = 3; $('#makeShoot').disabled = true;
    while (k > 0) { $('#makeCount').textContent = k--; await new Promise(r => setTimeout(r, 700)); }
    $('#makeCount').textContent = '';
    const c = document.createElement('canvas'), s = Math.min(1, 640 / (video.videoWidth || 640));
    c.width = Math.round((video.videoWidth || 640) * s); c.height = Math.round((video.videoHeight || 480) * s);
    c.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0, c.width, c.height);
    step('busy');
    let r = null;
    try { r = await readPhoto(c); } catch (e) { console.warn('[캐릭터 만들기]', e); }
    // 사진은 여기서 버림 (캔버스를 비움)
    c.width = c.height = 0;
    $('#makeShoot').disabled = false;
    if (!r || !r.skin) { step('cam'); msg.textContent = r ? '얼굴 색을 읽지 못했어요. 밝은 곳에서 다시 찍어 주세요' : '얼굴이 안 보여요. 화면 가운데에 얼굴과 어깨가 보이게 하고 다시 찍어 주세요'; return; }
    look = r; order = rankAvatars(r, PLAYER_AVATARS); pick = 0;
    stopCam();
    show();
  };
  const startCam = async () => {
    step('cam'); msg.textContent = '카메라를 켜는 중…';
    try {
      stopCam(); stream = await openCamera({ width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }); // 시선 추적과 같은 카메라 고르기
      video.srcObject = stream; await video.play().catch(() => {});
      msg.textContent = '얼굴과 어깨가 보이게 앉아 주세요';
      loadTools().catch(e => console.warn(e)); // 찍기 전에 미리 받아 둠
    } catch (e) {
      msg.textContent = e && e.name === 'NotAllowedError' ? '카메라 사용이 막혀 있어요. 브라우저 주소창의 카메라 권한을 허용해 주세요' : '카메라를 켜지 못했어요: ' + (e && (e.message || e.name));
    }
  };
  // 카메라 고르기 목록 (시선 추적과 같은 저장값). 찍는 화면에서 바꾸면 바로 그 카메라로 다시 켬
  if (!camBound) { camBound = true; bindCameraSelect($('#makeDev'), () => { if (stream) recam?.(); }); }
  recam = startCam;
  $('#makeYes').onclick = startCam;
  $('#makeNo').onclick = () => close(null);
  $('#makeCancel').onclick = () => close(null);
  $('#makeShoot').onclick = shoot;
  $('#makeRetake').onclick = startCam;
  $('#makePrev').onclick = () => { pick = (pick + order.length - 1) % order.length; show(); };
  $('#makeNext').onclick = () => { pick = (pick + 1) % order.length; show(); };
  $('#makeOk').onclick = () => { const m = made(); close({ avatar: order[pick], made: m, color: m.t || null }); };
  $('#makeSkip').onclick = () => close(null);
  step('consent'); M.classList.remove('hidden');
}

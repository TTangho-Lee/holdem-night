// 화면 효과 (화질 '높음'에서만): 구석이 어두워지는 효과(GTAO), 빛번짐(bloom), 초점 흐림(DOF), 영화 같은 색감·비네트·필름 결
// 화질 '낮음'은 이 파일을 쓰지 않고 예전처럼 바로 그림.
// 단계: full(PC 기본: 전부) → lite(폰 기본: 빛번짐·색감만) → plain(효과 없이 조명·재질만). 느리면 저절로 한 단계씩 내림.
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// 니스 칠한 레일 등에 램프가 거울처럼 비치는 한 점은 밝기가 500을 넘기도 해서, 카메라가 조금 흔들릴 때마다 빛번짐이 크게 터져 하얗게 번쩍였음 → 조명을 받는 재질의 밝기에 상한을 둠 (화면에서는 어차피 흰색, 네온·램프처럼 스스로 빛나는 것은 그대로)
THREE.ShaderChunk.opaque_fragment = '#ifdef STANDARD\n outgoingLight = min(outgoingLight, vec3(6.0));\n#endif\n' + THREE.ShaderChunk.opaque_fragment;
export const FX_TIERS = ['full', 'lite', 'plain'];
const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

// 처음 단계: 주소의 ?fx= 로 고정할 수 있음 (검수용), 아니면 기기에 따라
export function initialTier(quality) {
  if (quality === 'low') return 'off';
  const qp = (location.search.match(/[?&]fx=(full|lite|plain)/) || [])[1];
  if (qp) return qp;
  let saved = null; try { saved = localStorage.getItem('hn_fx'); } catch (e) {}
  if (FX_TIERS.includes(saved)) return saved; // 이 기기에서 전에 느려서 내린 단계부터
  return isMobile ? 'lite' : 'full';
}

const FinalShader = {
  uniforms: {
    tColor: { value: null }, tDepth: { value: null }, tAO: { value: null },
    useFXAA: { value: 0 }, useAO: { value: 0 }, aoStrength: { value: 0.85 },
    useDOF: { value: 0 }, focus: { value: 2.6 }, focusRange: { value: 3.0 }, maxBlur: { value: 6.0 }, nearFocus: { value: 0.0 },
    cameraNear: { value: 0.03 }, cameraFar: { value: 60 },
    resolution: { value: new THREE.Vector2(1, 1) },
    toneMappingExposure: { value: 1 },
    time: { value: 0 }, vignette: { value: 0.32 }, grain: { value: 0.025 },
    warmth: { value: new THREE.Vector3(1.06, 1.0, 0.9) }, saturation: { value: 0.94 }, contrast: { value: 0.12 },
  },
  vertexShader: /* glsl */`
    precision highp float;
    uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
    attribute vec3 position; attribute vec2 uv; varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tAO;
    uniform float useFXAA, useAO, aoStrength, useDOF, focus, focusRange, maxBlur, nearFocus, cameraNear, cameraFar, time, vignette, grain, saturation, contrast;
    uniform vec2 resolution; uniform vec3 warmth;
    varying vec2 vUv;
    #include <tonemapping_pars_fragment>
    #include <colorspace_pars_fragment>
    float viewDist(vec2 uv) { float z = texture2D(tDepth, uv).x; return cameraNear * cameraFar / ((cameraFar - cameraNear) * z - cameraFar) * -1.0; }
    // 멀리 있는 것(벽·선반)만 부드럽게 흐리고, 테이블·사람은 또렷하게
    float coc(float d) { return clamp((d - focus) / focusRange, 0.0, 1.0) + clamp((nearFocus - d) / max(nearFocus * 0.6, 0.001), 0.0, 1.0) * step(0.001, nearFocus); }
    // 휴대폰은 계단 없애기(MSAA) 없이 그리므로, 마지막에 밝기가 갑자기 바뀌는 가장자리만 그 방향으로 살짝 섞음 (FXAA 식, 화면당 한 번)
    float edgeL(vec3 c) { c = min(c, 1.0); return sqrt(dot(c, vec3(0.299, 0.587, 0.114))); }
    vec3 smoothEdge(vec3 c) {
      vec2 px = 1.0 / resolution;
      float m = edgeL(c), nw = edgeL(texture2D(tColor, vUv + vec2(-0.5, -0.5) * px).rgb), ne = edgeL(texture2D(tColor, vUv + vec2(0.5, -0.5) * px).rgb), sw = edgeL(texture2D(tColor, vUv + vec2(-0.5, 0.5) * px).rgb), se = edgeL(texture2D(tColor, vUv + vec2(0.5, 0.5) * px).rgb);
      float lo = min(m, min(min(nw, ne), min(sw, se))), hi = max(m, max(max(nw, ne), max(sw, se)));
      if (hi - lo < max(0.035, hi * 0.11)) return c;
      vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
      d = clamp(d / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), -6.0, 6.0) * px;
      vec3 a = 0.5 * (min(texture2D(tColor, vUv + d * -0.1667).rgb, 1.5) + min(texture2D(tColor, vUv + d * 0.1667).rgb, 1.5));
      vec3 b = a * 0.5 + 0.25 * (min(texture2D(tColor, vUv - d * 0.5).rgb, 1.5) + min(texture2D(tColor, vUv + d * 0.5).rgb, 1.5));
      float lb = edgeL(b); return lb < lo || lb > hi ? a : b;
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 7.13) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tColor, vUv).rgb;
      if (useFXAA > 0.5) c = smoothEdge(c);
      if (useDOF > 0.5) {
        float k = coc(viewDist(vUv));
        if (k > 0.01) {
          float r = k * maxBlur;
          vec3 acc = c; float wsum = 1.0;
          for (int i = 0; i < 16; i++) {
            float fi = float(i);
            float a = fi * 2.39996323; float rr = sqrt((fi + 0.5) / 16.0) * r;
            vec2 o = vec2(cos(a), sin(a)) * rr / resolution;
            float kk = coc(viewDist(vUv + o)); // 앞에 있는 또렷한 것이 뒤로 번지지 않게
            float w = clamp(kk * maxBlur - rr + 1.0, 0.0, 1.0);
            acc += texture2D(tColor, vUv + o).rgb * w; wsum += w;
          }
          c = acc / wsum;
        }
      }
      if (useAO > 0.5) { float ao = texture2D(tAO, vUv).r; c *= mix(1.0, ao, aoStrength); }
      // 색감 (선형): 따뜻한 조명 색, 채도 조금 낮춤
      c *= warmth;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);
      c = NeutralToneMapping(c);
      // 화면 공간: 살짝 대비를 올리고, 어두운 곳은 아주 조금 차갑게
      c = clamp(c, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), contrast);
      float l2 = dot(c, vec3(0.299, 0.587, 0.114));
      c += vec3(-0.004, 0.004, 0.012) * (1.0 - l2) * (1.0 - l2);
      vec2 q = vUv - 0.5; q.x *= resolution.x / resolution.y;
      c *= 1.0 - vignette * smoothstep(0.35, 1.05, length(q));
      vec4 o = sRGBTransferOETF(vec4(c, 1.0));
      o.rgb += (hash(vUv * resolution) - 0.5) * grain;
      gl_FragColor = vec4(o.rgb, 1.0);
    }`,
};

export class PostFX {
  constructor(renderer, scene, camera, tier) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.w = 1; this.h = 1;
    this.mat = new THREE.RawShaderMaterial({ ...FinalShader, uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms), depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.mat);
    this.setTier(tier);
  }
  setTier(tier) {
    this.tier = tier;
    this.dispose();
    const r = this.renderer;
    r.toneMapping = THREE.NeutralToneMapping; // plain 단계는 렌더러가 바로 톤매핑
    if (tier === 'plain' || tier === 'off') return;
    const full = tier === 'full';
    const depth = new THREE.DepthTexture(1, 1); depth.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: full ? 4 : (isMobile ? 0 : 2), depthTexture: depth });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.5, 4);
    if (full) {
      this.gtao = new GTAOPass(this.scene, this.camera, 1, 1, { depthTexture: depth });
      this.gtao.output = GTAOPass.OUTPUT.Off;
      this.gtao.updateGtaoMaterial({ radius: 0.22, distanceExponent: 1.6, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0 });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    }
    const u = this.mat.uniforms;
    u.tColor.value = this.rt.texture; u.tDepth.value = depth;
    u.useFXAA.value = this.rt.samples ? 0 : 1; u.useAO.value = full ? 1 : 0; u.tAO.value = full ? this.gtao.pdRenderTarget.texture : null;
    u.useDOF.value = full ? 1 : 0;
    u.grain.value = full ? 0.025 : 0.018;
    this.setSize(this.w, this.h);
  }
  get active() { return !!this.rt; }
  setSize(w, h) {
    this.w = w; this.h = h;
    if (!this.rt) return;
    const pr = this.renderer.getPixelRatio(), W = Math.max(1, Math.round(w * pr)), H = Math.max(1, Math.round(h * pr));
    this.rt.setSize(W, H);
    this.bloom.setSize(W, H);
    if (this.gtao) this.gtao.setSize(Math.ceil(W / 2), Math.ceil(H / 2)); // 반 해상도로 (부드러운 효과라 충분)
    this.mat.uniforms.resolution.value.set(W, H);
  }
  // 초점: 보는 곳까지 거리(m). far: 이보다 먼 것은 흐림, near: 이보다 가까운 것은 흐림(0이면 안 함)
  setFocus(far, near = 0) { const u = this.mat.uniforms; u.focus.value += (far - u.focus.value) * 0.15; u.nearFocus.value += (near - u.nearFocus.value) * 0.15; }
  render(dt) {
    const r = this.renderer, cam = this.camera;
    if (!this.rt) { r.render(this.scene, cam); return; }
    r.setRenderTarget(this.rt);
    r.render(this.scene, cam);
    if (this.gtao) this.gtao.render(r, null, this.rt);
    this.bloom.render(r, null, this.rt);
    const u = this.mat.uniforms;
    u.cameraNear.value = cam.near; u.cameraFar.value = cam.far;
    u.toneMappingExposure.value = r.toneMappingExposure;
    u.time.value = (u.time.value + dt) % 100;
    r.setRenderTarget(null);
    this.quad.render(r);
  }
  dispose() {
    this.rt?.depthTexture?.dispose(); this.rt?.dispose(); this.bloom?.dispose(); this.gtao?.dispose();
    this.rt = this.bloom = this.gtao = null;
  }
}

// 느리면 한 단계씩 내림: 게임 화면에서 4초 동안 평균 프레임 시간이 기준보다 길면 (처음 2초는 셰이더 준비라 뺌)
export class AutoTier {
  constructor(onDown, { limitMs = 26 } = {}) { this.onDown = onDown; this.limit = limitMs; this.reset(); }
  reset() { this.n = 0; this.sum = 0; this.skip = 2; }
  tick(dt, active) {
    if (!active || dt <= 0 || dt > 0.5) return; // 탭이 숨겨졌다 돌아온 프레임 등은 셈하지 않음
    if (this.skip > 0) { this.skip -= dt; return; }
    this.n++; this.sum += dt;
    if (this.sum < 4) return;
    const ms = this.sum / this.n * 1000;
    this.reset();
    if (ms > this.limit) this.onDown(ms);
  }
}

// 방 안 반사광: 어두운 뒷방 + 테이블 위 램프 2개 + 네온·선반 조명 (실제 사진 대신 코드로 만듦 → 내려받을 파일 없음)
// 딜러 얼굴·옷용 부드러운 주변광: 코드로 만든 밝은 방(외부 HDRI 파일 없음). 사진 그림자를 뺀 텍스처에 고르게 빛을 둘러 줌
export function softEnvironment(renderer) {
  const pm = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  const env = pm.fromScene(room, 0.04).texture;
  pm.dispose(); room.dispose?.();
  return env;
}
export function backroomEnvironment(renderer) {
  const s = new THREE.Scene();
  const L = (r, g, b, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b).multiplyScalar(k), side: THREE.DoubleSide });
  const room = new THREE.Mesh(new THREE.BoxGeometry(11, 5, 11), [L(0.05, 0.03, 0.022), L(0.05, 0.03, 0.022), L(0.012, 0.01, 0.009), L(0.06, 0.035, 0.022), L(0.05, 0.03, 0.022), L(0.05, 0.03, 0.022)]);
  room.position.y = 2.5; room.geometry.scale(-1, 1, 1); s.add(room);
  const felt = new THREE.Mesh(new THREE.CircleGeometry(1, 48), L(0.02, 0.09, 0.05)); felt.scale.set(1.7, 0.95, 1); felt.rotation.x = -Math.PI / 2; felt.position.y = 0.79; s.add(felt);
  for (const x of [-0.75, 0.75]) { // 램프 갓 안쪽 (아래에서 보면 밝은 원)
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.3, 32), L(1, 0.82, 0.58, 14)); d.rotation.x = Math.PI / 2; d.position.set(x, 2.5, 0); s.add(d);
  }
  const strip = (w, h, x, y, z, ry, m) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.y = ry; s.add(p); };
  strip(1.6, 0.12, -3, 2.5, -5.4, 0, L(1, 0.15, 0.25, 3)); // 네온 (빨강)
  strip(1.2, 0.1, 3.5, 2.0, 5.4, Math.PI, L(0.2, 0.5, 1, 2.5)); // 네온 (파랑)
  for (const z of [-5.35, 5.35]) for (const k of [0, 1]) strip(4, 0.05, 0, 1.38 + k * 0.6, z, z < 0 ? 0 : Math.PI, L(1, 0.7, 0.4, 1.6)); // 선반 아래 조명
  for (const x of [-5.35, 5.35]) strip(0.6, 0.8, x, 2.2, 0, x < 0 ? Math.PI / 2 : -Math.PI / 2, L(1, 0.75, 0.5, 1.2)); // 벽등
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(s, 0.035, 0.1, 30, { position: new THREE.Vector3(0, 1.0, 0) }).texture;
  pm.dispose();
  s.traverse(o => { o.geometry?.dispose(); [].concat(o.material || []).forEach(m => m.dispose()); });
  return env;
}

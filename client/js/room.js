// 방과 소품: 벽 네 면·천장·병·네온·바닥·전등·의자 모양, 테이블 나무
//   벽과 병은 Blender 로 빛까지 계산해 그린 그림(avatars/room/room*.webp)을 단순한 입체(room.bin)에 입힌 것 → 방을 위한 빛이 따로 없음 (tools/room 으로 다시 만듦)
//   사람·테이블에 닿는 빛은 world.js 에 그대로 있음
import * as THREE from 'three';
import { asset } from './assets.js';

const DIR = 'avatars/room/', loader = new THREE.TextureLoader();
export const CEIL = 3.45, HALF = 5.5; // 천장 높이, 벽까지 거리
const pic = (n, { srgb = true, rep = null } = {}) => { // 다 받기 전에는 검은색 (재질을 다시 만들지 않게 처음부터 붙여 둠)
  const t = loader.load(asset(DIR + n + '.webp')); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); } return t;
};

// ---------- 벽·천장·병 ----------
// 그림에 적힌 밝기가 화면에 그대로 나오게 함. 높음은 화면 효과가 거는 톤 곡선(Neutral)을 거꾸로 풀어서 넣고, 낮음은 톤 곡선을 건너뜀
function paintedMat(map, hq, exposure) {
  const post = { value: 1 }; // 화면 효과(graphics.js)가 어두운 곳을 누르고 푸르게 물들이는 만큼 미리 되돌림. 효과를 안 거칠 때는 0
  const m = new THREE.MeshBasicMaterial({ map, fog: false, toneMapped: hq });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      vec3 rD = sRGBTransferEOTF(vec4(pow(texture2D(map, vMapUv).rgb, vec3(1.3333)), 1.0)).rgb; // 어두운 곳을 0.75 제곱으로 펴서 담아 둔 그림
      ${hq ? `rD = mix(rD, max(rD * vec3(1.22, 1.24, 1.22) + vec3(0.0105, 0.0015, -0.010), 0.0), uPost); float rM = min(rD.r, min(rD.g, rD.b)); rD = (rD + (rM < 0.04 ? sqrt(rM / 6.25) : rM + 0.04) - rM) / ${exposure.toFixed(3)};` : ''}
      diffuseColor.rgb *= rD;`);
    if (hq) { sh.uniforms.uPost = post; sh.fragmentShader = 'uniform float uPost;\n' + sh.fragmentShader; }
  };
  m.customProgramCacheKey = () => 'painted' + hq; m.userData.post = post;
  return m;
}
async function shell(scene, mat, hq) {
  const b = await (await fetch(asset(DIR + 'room.bin'))).arrayBuffer(), n = new DataView(b).getUint32(4, true), { L } = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, n))), o = 8 + n;
  const at = (k, A) => new A(b, o + L[k][0], L[k][1]), pos = k => Float32Array.from(at(k, Int16Array), v => v / 4000);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos(0), 3)); g.setAttribute('uv', new THREE.BufferAttribute(at(1, Uint16Array), 2, true)); g.setIndex(new THREE.BufferAttribute(at(2, Uint16Array), 1));
  const walls = new THREE.Mesh(g, mat); walls.name = '방'; walls.renderOrder = 3; // 가려질 벽은 맨 나중에
  if (hq) walls.onBeforeRender = r => { const v = r.getRenderTarget() ? 1 : 0, u = mat.userData.post; if (u.value !== v) { u.value = v; mat.uniformsNeedUpdate = true; } };
  const c = at(4, Uint8Array), col = new Float32Array(c.length / 4 * 3), W = new THREE.Color(1, 1, 1), q = new THREE.Color();
  for (let i = 0; i < c.length / 4; i++) { // 네온 관: 높음은 화면보다 밝은 값으로 (빛번짐이 나게), 낮음은 속이 하얗게 달아오른 색
    q.setRGB(c[i * 4] / 255, c[i * 4 + 1] / 255, c[i * 4 + 2] / 255); if (hq) q.lerp(W, 0.10).multiplyScalar(5.2 * c[i * 4 + 3] / 255); else q.lerp(W, 0.42); q.toArray(col, i * 3);
  }
  const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.BufferAttribute(pos(3), 3)); ng.setAttribute('color', new THREE.BufferAttribute(col, 3)); ng.setIndex(new THREE.BufferAttribute(at(5, Uint16Array), 1));
  const neon = new THREE.Mesh(ng, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: hq })); neon.name = '네온'; neon.renderOrder = 2;
  for (const m of [walls, neon]) { m.matrixAutoUpdate = false; scene.add(m); }
}

// ---------- 바닥 ----------
// 방 전체의 짙고 옅음(벽 밑, 테이블 밑, 벽등 아래)은 점 색으로: 그림을 하나 더 쓰지 않음
function floorMesh(hq) {
  const N = 22, g = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, N, N).rotateX(-Math.PI / 2), p = g.attributes.position, c = new Float32Array(p.count * 3), rep = 4;
  const lampAt = [[-5.3, -2.95], [-5.3, 2.95], [5.3, -2.75], [5.3, 3.05], [-1.72, 5.3], [1.72, 5.3], [0, -5.0]];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), e = HALF - Math.max(Math.abs(x), Math.abs(z)), tb = Math.hypot(Math.max(0, Math.abs(x) - 0.75), z) / 0.95;
    let k = 1 - 0.62 * Math.exp(-e / 0.38), w = 0; k *= 1 - (hq ? 0.35 : 0.45) * Math.exp(-(tb * tb) * 1.1); k *= 0.90 + 0.10 * Math.sin(x * 1.7 + 2 * Math.sin(z * 0.9)) * Math.sin(z * 1.3 + 0.6) + 0.09 * Math.sin(x * 3.1 + 1.7 * Math.sin(z * 2.3 + 1)) * Math.sin(z * 2.7 + Math.cos(x * 1.1)); // 그림이 되풀이돼 보이지 않게 넓은 얼룩은 여기서
    for (const [a, b] of lampAt) w += Math.exp(-((x - a) ** 2 + (z - b) ** 2) / 1.6);
    c[i * 3] = k * (1 + 0.95 * w); c[i * 3 + 1] = k * (1 + 0.72 * w); c[i * 3 + 2] = k * (1 + 0.5 * w);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const map = pic(hq ? 'floor' : 'floor_s', { rep: [rep, rep] });
  const m = hq ? new THREE.MeshStandardMaterial({ map, normalMap: pic('floor_n', { srgb: false, rep: [rep, rep] }), normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.62, envMapIntensity: 0.6, vertexColors: true, color: '#d2b09c' })
    : new THREE.MeshLambertMaterial({ map, vertexColors: true, color: new THREE.Color().setRGB(1.12, 1.10, 1.12) });
  const f = new THREE.Mesh(g, m); f.receiveShadow = true; f.renderOrder = 2; f.matrixAutoUpdate = false; f.name = '바닥'; return f;
}

// ---------- 전등 ----------
// 갓 안쪽·전구·줄을 재질 하나로: 밝기는 가는 띠 그림 한 줄에서 읽음 (0 줄, 0.15~0.8 갓 안쪽, 1 전구)
function lampGlow(hq) {
  const n = 64, d = new Uint8Array(n * 4), inn = hq ? 0.15 : 0.80, B = [[0.003, 0.003, 0.003], [inn, inn * 0.80, inn * 0.52], [1, 0.93, 0.78]];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), c = t < 0.1 ? B[0] : t > 0.9 ? B[2] : B[1].map((v, k) => v * [0.30, 0.255, 0.20][k] / [0.30, 0.30, 0.30][k] * Math.pow((t - 0.1) / 0.8, 2.2) + v * 0.10 * [1, 0.85, 0.62][k]); // 가장자리는 어둡고 전구에 가까울수록 밝게
    for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.min(255, c[k] * 255); d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, 1); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color().setScalar(hq ? 12 : 1), toneMapped: hq, fog: false });
}
const setU = (g, f) => { const p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, typeof f === 'number' ? f : f(p.getX(i), p.getY(i), p.getZ(i)), 0.5); return g; };
export function makeLamps(hq, xs) {
  const V = (...a) => a.map(([r, y]) => new THREE.Vector2(r, y)), seg = hq ? 48 : 32, glow = lampGlow(hq), out = [];
  const shadeM = hq ? new THREE.MeshStandardMaterial({ color: '#16291d', metalness: 0.35, roughness: 0.28 }) : new THREE.MeshLambertMaterial({ color: '#1b2f22' });
  // 법랑 갓: 말린 테두리 → 둥근 어깨 → 목 → 소켓 (빛 자리 y 2.5 와 갓의 크기는 예전 그대로)
  const outer = V([0.338, 0.004], [0.345, 0], [0.349, 0.006], [0.343, 0.013], [0.322, 0.04], [0.285, 0.078], [0.235, 0.115], [0.175, 0.148], [0.118, 0.172], [0.072, 0.186], [0.05, 0.194], [0.046, 0.215], [0.046, 0.27], [0.04, 0.285], [0.018, 0.292], [0.012, 0.31], [0, 0.31]);
  const inner = V([0.045, 0.186], [0.112, 0.166], [0.17, 0.142], [0.23, 0.109], [0.28, 0.072], [0.317, 0.035], [0.338, 0.004]);
  for (const x of xs) {
    const a = new THREE.Mesh(new THREE.LatheGeometry(outer, seg), shadeM), b = new THREE.Mesh(setU(new THREE.LatheGeometry(inner, seg), (px, y) => 0.12 + 0.76 * Math.pow(Math.max(0, y) / 0.186, 0.9)), glow);
    const bulb = new THREE.Mesh(setU(new THREE.LatheGeometry(V([0, -0.052], [0.022, -0.047], [0.040, -0.030], [0.046, -0.006], [0.040, 0.02], [0.024, 0.045], [0.018, 0.07]), 20), 1), glow);
    const cord = new THREE.Mesh(setU(new THREE.CylinderGeometry(0.006, 0.006, CEIL - 2.77, 6), 0), glow), cap = new THREE.Mesh(new THREE.LatheGeometry(V([0, -0.045], [0.02, -0.04], [0.055, -0.012], [0.06, 0]), 24), shadeM);
    a.position.set(x, 2.48, 0); b.position.set(x, 2.48, 0); bulb.position.set(x, 2.58, 0); cord.position.set(x, (CEIL + 2.77) / 2, 0); cap.position.set(x, CEIL, 0); out.push(a, b, bulb, cord, cap);
  }
  return out;
}

// ---------- 테이블 나무 ----------
// 그림 한 장을 레일·음료 칸·앞판이 같이 씀. 평균 밝기는 예전 나무 그림과 똑같게 맞춤 (mean: 예전 그림의 평균, 선형)
const WOOD_MEAN = [0.2715, 0.2101, 0.1489]; // tools/room/tex.py 가 알려 준 값
let woodT = null, woodN = null;
export const WOOD_REP = 2.9; // 1m 에 몇 번 (둘레에서 짝수로 떨어지는 값)
export function tableWood(mean, hq) {
  woodT ||= pic('wood', { rep: [0.5, 1] }); if (hq) woodN ||= pic('wood_n', { srgb: false, rep: [0.5, 1] });
  return { map: woodT, color: new THREE.Color().setRGB(...mean.map((v, i) => v / WOOD_MEAN[i])), ...(hq ? { normalMap: woodN } : {}) };
}

// ---------- 의자 ----------
// 그림 한 장(1024×512)의 칸: 등받이 앞(단추 누빔)·뒤(못 장식)·앉는 판·옆면 띠·나무 (tools/room/tex.py 의 CELL 과 같음)
const CELL = { back: [0, 0, 400, 480], rear: [400, 0, 300, 360], seat: [700, 0, 324, 298], strip: [0, 484, 1024, 28], wood: [700, 302, 324, 178], frame: [400, 364, 296, 116] };
const cell = (k, u, v) => { const [x, y, w, h] = CELL[k], e = 1.5; return [(x + e + u * (w - 2 * e)) / 1024, 1 - (y + e + (1 - v) * (h - 2 * e)) / 512]; };
export function chairMaterial(hq) {
  return hq ? new THREE.MeshStandardMaterial({ map: pic('chair'), normalMap: pic('chair_n', { srgb: false }), roughness: 0.46, envMapIntensity: 0.75, emissive: new THREE.Color().setRGB(0.007, 0.0036, 0.002), color: new THREE.Color().setRGB(1.2, 1.2, 1.2) }) : new THREE.MeshLambertMaterial({ map: pic('chair_s'), color: new THREE.Color().setRGB(1.10, 1.30, 1.28) });
}
const steps = (h, r, inner, edge) => { const L = []; for (let i = 0; i < edge; i++) L.push(-h + r * (1 - Math.cos(i / edge * Math.PI / 2))); for (let i = 0; i <= inner; i++) L.push(-h + r + (2 * (h - r)) * i / inner); for (let i = edge - 1; i >= 0; i--) L.push(h - r * (1 - Math.cos(i / edge * Math.PI / 2))); return L; };
// 모서리가 둥근 푹신한 판. 크기 [w,h,d], 둥글기 [rx,ry,rz], puff(축마다 가운데가 부푼 정도), faces: 면마다 그림 칸
function pad([w, h, d], [rx, ry, rz], faces, { puff = [0, 0, 0], n = 3, e = 3 } = {}) {
  const H = [w / 2, h / 2, d / 2], R = [rx, ry, rz], S = H.map((x, i) => steps(x, R[i], n, e)), P = [], N = [], U = [], I = [], per = 2 * (w + (faces.strip === 'y' ? d : h));
  const p = [0, 0, 0], f = [0, 0, 0], q = [0, 0, 0];
  for (const [ax, s, k] of [[2, 1, faces.pz], [2, -1, faces.nz], [1, 1, faces.py], [1, -1, faces.ny], [0, 1, faces.px], [0, -1, faces.nx]]) {
    const a = (ax + 1) % 3, b = (ax + 2) % 3, A = S[a], B = S[b], o = P.length / 3;
    for (const y of B) for (const x of A) {
      p[ax] = s * H[ax]; p[a] = x; p[b] = y; let l = 0;
      for (let i = 0; i < 3; i++) { const m = H[i] - R[i]; q[i] = p[i] > m ? m : p[i] < -m ? -m : p[i]; f[i] = (p[i] - q[i]) / R[i]; l += f[i] * f[i]; }
      l = 1 / Math.sqrt(l); let nx = f[0] * l / R[0], ny = f[1] * l / R[1], nz = f[2] * l / R[2]; const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); N.push(nx * nl, ny * nl, nz * nl);
      for (let i = 0; i < 3; i++) f[i] = q[i] + f[i] * l * R[i];
      for (let i = 0; i < 3; i++) if (puff[i]) { const u = f[(i + 1) % 3] / H[(i + 1) % 3], w_ = f[(i + 2) % 3] / H[(i + 2) % 3]; f[i] -= Math.sign(f[i]) * puff[i] * (1 - Math.max(0, 1 - u * u) * Math.max(0, 1 - w_ * w_)) * Math.min(1, Math.abs(f[i]) / H[i]); } // 가운데보다 가장자리를 낮춤 → 바깥 치수는 그대로
      P.push(f[0], f[1], f[2]);
      let u0, v0; if (k === 'strip') { const al = ax === 1 ? p[0] : faces.strip === 'y' ? (ax === 0 ? p[2] : p[0]) : p[1]; u0 = al / per * 1.6 + 0.5; v0 = faces.strip === 'y' ? p[1] / h + 0.5 : p[2] / d + 0.5; }
      else if (ax === 2) { u0 = s * p[0] / w + 0.5; v0 = p[1] / h + 0.5; } else { u0 = p[0] / w + 0.5; v0 = s * -p[2] / d + 0.5; }
      const c = cell(k, Math.min(1, Math.max(0, u0)), Math.min(1, Math.max(0, v0))); U.push(c[0], c[1]);
    }
    for (let j = 0; j < B.length - 1; j++) for (let i = 0; i < A.length - 1; i++) { const t = o + j * A.length + i, z = A.length; if (s > 0) I.push(t, t + 1, t + z + 1, t, t + z + 1, t + z); else I.push(t, t + z + 1, t + 1, t, t + z, t + z + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  return g;
}
// 등받이 뒤쪽 모서리를 좁힘: 일어나 돌아 나가는 사람의 손이 스치지 않게
const slimRear = g => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = Math.max(0, 0.5 - p.getZ(i) / 0.058); p.setX(i, p.getX(i) * (1 - 0.16 * t * t)); } return g; };
const all = (k, strip) => ({ px: k, nx: k, py: k, ny: k, pz: k, nz: k, strip });
// 앉는 판과 등받이. 사람이 닿는 면(판 윗면 48.5cm, 등받이 앞면)은 예전 널빤지와 같은 자리이고, 두께는 아래·뒤로만 늘림. z: 판 가운데
export function cushions(mat, hq, z = 0) {
  const o = hq ? { n: 4, e: 4 } : { n: 1, e: 2 };
  const seat = new THREE.Mesh(pad([0.5, 0.068, 0.46], [0.045, 0.030, 0.045], { ...all('strip', 'y'), py: 'seat', ny: 'strip' }, { puff: [0, 0.012, 0], ...o }), mat); seat.position.set(0, 0.485 - 0.034, z);
  const back = new THREE.Mesh(slimRear(pad([0.5, 0.66, 0.058], [0.07, 0.075, 0.026], { ...all('strip', 'z'), pz: 'back', nz: 'rear' }, { puff: [0, 0, 0.007], ...o })).translate(0, -0.03, 0.025 - 0.029).rotateX(-0.1), mat);
  back.position.set(0, 0.78, z - 0.25);
  return [seat, back];
}
function leg(x, z, top, dx, dz) { // 아래로 갈수록 가늘어지고 바깥으로 벌어진 다리
  const g = new THREE.BoxGeometry(0.044, top, 0.044, 1, 3, 1).translate(0, -top / 2, 0), p = g.attributes.position, u = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const t = -p.getY(i) / top, k = 1 - 0.42 * t * t; p.setX(i, p.getX(i) * k + dx * t * t); p.setZ(i, p.getZ(i) * k + dz * t * t); u.setXY(i, ...cell('wood', 0.05 + 0.9 * (1 - u.getY(i)), 0.25 + 0.2 * u.getX(i) + (x > 0 ? 0.3 : 0))); }
  g.computeVertexNormals(); g.translate(x, top, z); return g;
}
export function chairParts(mat, hq) {
  const L = cushions(mat, hq, -0.05), fr = new THREE.BoxGeometry(0.43, 0.05, 0.33), u = fr.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, ...cell('frame', u.getX(i), 0.4 + 0.3 * u.getY(i)));
  const f = new THREE.Mesh(fr, mat); f.position.set(0, 0.396, -0.085); L.push(f);
  for (const [x, z, dx, dz] of [[-0.20, 0.125, -0.012, 0.012], [0.20, 0.125, 0.012, 0.012], [-0.20, -0.225, -0.012, -0.055], [0.20, -0.225, 0.012, -0.055]]) L.push(new THREE.Mesh(leg(x, z, 0.424, dx, dz), mat));
  return L;
}
// 딜러 회전의자의 쇠 받침: 다섯 갈래 다리 + 바퀴 + 기둥 (원점은 바닥, z: 기둥 자리)
export function swivelBase(mat, z) {
  const L = [], put = (g, x, y, zz, ry = 0) => { const m = new THREE.Mesh(g, mat); m.position.set(x, y, zz); m.rotation.y = ry; L.push(m); };
  const V = (...a) => a.map(([r, y]) => new THREE.Vector2(r, y)); put(new THREE.LatheGeometry(V([0, 0.055], [0.045, 0.055], [0.05, 0.085], [0.036, 0.105], [0.034, 0.24], [0.024, 0.245], [0.024, 0.375], [0.09, 0.38], [0.11, 0.392], [0, 0.394]), 20), 0, 0, z);
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2, g = new THREE.BoxGeometry(0.034, 0.026, 0.235, 1, 1, 3), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const t = p.getZ(k) / 0.235 + 0.5; p.setX(k, p.getX(k) * (1.1 - 0.4 * t)); p.setY(k, p.getY(k) * (1.15 - 0.4 * t) - 0.018 * t * t); } g.computeVertexNormals();
    put(g, Math.sin(a) * 0.14, 0.078, z + Math.cos(a) * 0.14, a);
    for (const s of [-1, 1]) put(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 14).rotateZ(Math.PI / 2), Math.sin(a) * 0.25 + Math.cos(a) * 0.011 * s, 0.024, z + Math.cos(a) * 0.25 - Math.sin(a) * 0.011 * s, a);
  }
  return L;
}

// 방 전체를 장면에 넣음. 돌려주는 것: 바닥 (다른 것과 합치지 않고 따로 그림)
export function buildShell(scene, hq, exposure) {
  const map = pic(hq ? 'room' : 'room_s', { srgb: false }); map.flipY = false; map.anisotropy = 8;
  shell(scene, paintedMat(map, hq, exposure), hq).catch(e => console.warn('방', e));
  return floorMesh(hq);
}

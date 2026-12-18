// 사진으로 만든 딜러의 덧입는 옷 모양 (퍼진 치마) — 사진에서 잰 고리(높이·좌우·앞뒤 반지름)로 원통을 만들고 Rocketbox 뼈에 붙임
// 굽는 도구(tools/dealers)와 게임이 같은 함수를 써서, 사진을 입힌 UV와 모양이 꼭 맞음
import * as THREE from 'three';

// rings: [[y, rx, rzFront, rzBack, cx, cz], ...] (위→아래, Rocketbox 원본 단위 cm, 바인드 자세 기준)
// 이음매는 등 한가운데(u=0/1). 각 고리는 앞(+z) 반지름과 뒤(-z) 반지름을 따로 가져 엉덩이 뒤가 더 볼록할 수 있음
export function skirtGeometry(rings, seg = 48) {
  const n = rings.length, pos = [], uv = [], idx = [];
  // 고리 사이 길이를 따라 v를 매김 (치마 아래로 갈수록 넓어져도 사진이 늘어나지 않게)
  const vs = [0]; for (let i = 1; i < n; i++) { const a = rings[i - 1], b = rings[i]; vs.push(vs[i - 1] + Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.7)); }
  const L = vs[n - 1] || 1;
  for (let i = 0; i < n; i++) {
    const [y, rx, rf, rb, cx = 0, cz = 0] = rings[i];
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2; // 0 = 등 한가운데, π = 앞 한가운데
      const s = -Math.sin(a), c = -Math.cos(a); // a=0 → (0,-1) 뒤, a=π/2 → 왼쪽(-x)… 오른쪽 손 좌표
      const rz = c > 0 ? rf : rb;
      pos.push(cx + s * rx, y, cz + c * rz);
      uv.push(j / seg, 1 - vs[i] / L);
    }
  }
  const up = rings[n - 1][0] > rings[0][0]; // 모자처럼 아래→위로 쌓으면 면 방향을 뒤집어 바깥을 보게
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1;
    if (up) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// 덧입는 모양 종류: skirt = 골반·허벅지에 붙는 치마/코트 자락, hat = 머리뼈에만 붙는 모자
export function shellMesh(kind, rings, base, root, material, seg = 48) {
  return kind === 'hat' ? hatMesh(rings, base, root, material, seg) : skirtMesh(rings, base, root, material, seg);
}

function bindTo(g, base, root, material, weight) {
  root.updateMatrixWorld(true);
  const rel = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(base.matrixWorld);
  g.applyMatrix4(rel.clone().invert()); g.computeVertexNormals();
  const skeleton = base.skeleton, bi = n => skeleton.bones.findIndex(b => b.name === n);
  const p = g.attributes.position, si = [], sw = [], v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(rel); const w = weight(v, bi); si.push(...w[0]); sw.push(...w[1]); }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  const m = new THREE.SkinnedMesh(g, material);
  m.position.copy(base.position); m.quaternion.copy(base.quaternion); m.scale.copy(base.scale);
  m.bind(skeleton, base.bindMatrix);
  m.frustumCulled = false;
  return m;
}

export function hatMesh(rings, base, root, material, seg = 48) {
  return bindTo(skirtGeometry(rings, seg), base, root, material, (v, bi) => [[bi('Bip01_Head'), 0, 0, 0], [1, 0, 0, 0]]);
}

// 치마 고리를 뼈에 붙임: 위쪽은 골반, 앞쪽은 아래로 갈수록 허벅지를 따라가고, 무릎 아래(긴 드레스)는 정강이를 따라감
// → 앉으면 앞자락이 허벅지 위를 덮고 무릎에서 다시 아래로 떨어짐 (허벅지만 따라가면 긴 치마 끝이 앞으로 뻗어 테이블을 뚫음)
// rings는 FBX를 불러온 그대로(root 기준) 좌표 → 본 몸(base)의 메시 좌표로 바꿔 같은 뼈·바인드 행렬에 붙임. 돌려준 메시는 base 옆(같은 부모)에 넣음
const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
export function skirtMesh(rings, base, root, material, seg = 48) {
  return bindTo(skirtGeometry(rings, seg), base, root, material, (v, bi) => {
    const front = 0.12 + 0.88 * smooth(0.5 + v.z / 12); // 뒤쪽 자락은 골반에 남음
    const leg = front * smooth((95 - v.y) / 25), calf = leg * smooth((53 - v.y) / 12), thigh = leg - calf;
    const sL = smooth((v.x + 5) / 10); // +x = 왼쪽 다리
    if (v.y > 104) { // 가슴 밑까지 올라오는 치마(한복)는 위쪽이 등뼈를 따라감 → 몸을 숙여도 몸통이 치마를 뚫지 않음
      const a = smooth((v.y - 104) / 10), b = smooth((v.y - 116) / 10);
      return [[bi('Bip01_Pelvis'), bi('Bip01_Spine1'), bi('Bip01_Spine2'), bi('Bip01_Pelvis')], [1 - a, a * (1 - b), a * b, 0]];
    }
    return [[bi('Bip01_Pelvis'), bi('Bip01_L_Thigh'), bi('Bip01_R_Thigh'), bi(v.x >= 0 ? 'Bip01_L_Calf' : 'Bip01_R_Calf')], [1 - leg, thigh * sL, thigh * (1 - sL), calf]];
  });
}

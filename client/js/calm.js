// 아무도 눈에 띄게 움직이지 않는 동안(숨쉬기·깜빡임 정도)만 초당 30장으로 그림. 가장 빠른 것도 1초에 SLOW 화소를 못 가면 30장이어도 한 장에 1화소 남짓이라 똑같이 매끄러움
// 0.05초에 한 번 눈에 보이는 모든 것(뼈·카드·칩·카메라)이 화면에서 몇 화소 움직였는지 재고, 하나라도 빨라지거나 손을 대면 바로 원래대로
import * as THREE from 'three';

const SLOW = 40, FAST = 60, WAIT = 0.35, GAP = 1000 / 30; // 이보다 느리면 쉼·이보다 빠르면 깸(화소/초), 이만큼 조용하면 시작(초), 쉬는 동안 한 장 간격(ms)
const _m = new THREE.Matrix4(), _s = new THREE.Vector2();
export class Calm {
  constructor(world) {
    this.W = world; this.on = false; this.at = 0; this.quiet = 0; this.last = 0; this.touch = 0; this.id = 0; this.off = /[?&]calm=0/.test(location.search);
    for (const n of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchmove', 'deviceorientation', 'resize']) window.addEventListener(n, () => { this.touch = performance.now(); this.on = false; }, { passive: true, capture: true });
  }
  // 이번 차례를 그릴지
  due(now) { return !this.on || now - this.last >= GAP - 5; }
  // 그린 뒤에 부름
  drawn(now) {
    this.last = now; const dt = (now - this.at) / 1000; if (this.off || dt < 0.05) return;
    this.at = now; const v = this.speed(dt);
    if (v > (this.on ? FAST : SLOW) || now - this.touch < 1000 || dt > 0.5) { this.quiet = 0; this.on = false; return; }
    this.quiet += dt; this.on = this.quiet >= WAIT;
  }
  // 화면에서 가장 빨리 움직인 것 (화소/초). 물건마다 가운데와 6cm 옆 두 점을 봄(제자리에서 도는 것도 잡게)
  speed(dt) {
    const W = this.W, cam = W.camera; W.renderer.getDrawingBufferSize(_s); const hw = _s.x / 2, hh = _s.y / 2, id = ++this.id; let max = 0, who = null;
    const P = _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements;
    const walk = o => {
      if (!o.visible) return;
      const c = o.children; for (let i = 0; i < c.length; i++) walk(c[i]);
      if (!(o.isMesh || o.isBone || o.isSprite)) return;
      const M = o.matrixWorld.elements, l = 0.06 / (Math.hypot(M[0], M[1], M[2]) || 1), q = o._calm ||= { id: -9, p: new Float32Array(4) };
      for (let k = 0; k < 2; k++) {
        const x = M[12] + k * l * M[0], y = M[13] + k * l * M[1], z = M[14] + k * l * M[2], w = P[3] * x + P[7] * y + P[11] * z + P[15];
        if (w < 0.15) { q.p[k * 2] = NaN; continue; }
        const sx = (P[0] * x + P[4] * y + P[8] * z + P[12]) / w, sy = (P[1] * x + P[5] * y + P[9] * z + P[13]) / w, ox = q.p[k * 2], oy = q.p[k * 2 + 1];
        if ((sx > -1.1 && sx < 1.1 && sy > -1.1 && sy < 1.1) || (ox > -1.1 && ox < 1.1 && oy > -1.1 && oy < 1.1)) { const d = q.id === id - 1 ? Math.hypot((sx - ox) * hw, (sy - oy) * hh) : 1e6; if (d > max) { max = d; who = o; } } // 방금 나타난 것도 움직인 것으로 침
        q.p[k * 2] = sx; q.p[k * 2 + 1] = sy;
      }
      q.id = id;
    };
    walk(W.scene); if (W.over) walk(W.over); this.who = who; return max / dt;
  }
}

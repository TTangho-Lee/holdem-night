// 카메라로 내 캐릭터 만들기: 사진 한 장 → 피부·머리·옷 색과 머리 길이 (순수 계산이라 node 테스트에서도 그대로 씀)
// 사진은 이 기기 안에서만 읽고 버림. 밖으로 나가는 건 여기서 만든 값(색 3개 + 머리 길이)과 고른 기본 캐릭터 이름뿐

// 기본 캐릭터(실사)마다의 모습: 텍스처에서 잰 피부·머리 색, 머리 길이(0 아주 짧음, 1 짧음, 2 긺)
// (머리 색은 머리카락 텍스처의 가운데 값, 피부는 얼굴 텍스처의 뺨·이마)
export const AVATAR_LOOKS = {
  Male_Adult_02: { skin: [197, 150, 119], hair: [32, 23, 16], len: 1 },
  Female_Adult_01: { skin: [200, 148, 116], hair: [153, 114, 76], len: 2 },
  Male_Adult_04: { skin: [103, 70, 51], hair: [33, 24, 19], len: 1 },
  Female_Adult_04: { skin: [200, 142, 112], hair: [197, 156, 105], len: 2 },
  Male_Adult_06: { skin: [200, 149, 115], hair: [55, 37, 24], len: 1 },
  Female_Adult_12: { skin: [192, 137, 103], hair: [52, 30, 20], len: 2 },
  Male_Adult_09: { skin: [193, 142, 108], hair: [21, 17, 13], len: 2 },
  Female_Adult_15: { skin: [193, 133, 101], hair: [89, 56, 32], len: 2 },
  Male_Adult_12: { skin: [95, 60, 42], hair: [20, 15, 12], len: 0 },
  Male_Adult_16: { skin: [204, 154, 126], hair: [170, 135, 90], len: 1 },
};

export const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const rgb = h => /^#[0-9a-f]{6}$/i.test(h || '') ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) : null;
const luma = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// 서버로 보내는 모양: { s: 피부, h: 머리(모르면 ''), t: 옷(모르면 ''), l: 머리 길이 0~2 }. 이상하면 null
export function cleanMade(m) {
  if (!m || typeof m !== 'object') return null;
  const c = v => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '');
  const s = c(m.s); if (!s) return null;
  const l = Number.isInteger(m.l) && m.l >= 0 && m.l <= 2 ? m.l : 1;
  return { s, h: c(m.h), t: c(m.t), l };
}

// 픽셀 몇 개의 가운데 값 (색마다 따로). 빛이 비친 곳·그림자에 덜 휘둘림
function medianColor(px) {
  if (!px.length) return null;
  const ch = k => { const v = px.map(p => p[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
  return [ch(0), ch(1), ch(2)];
}

// img: { data (RGBA), width, height }, lm: 얼굴 점 478개 [{x,y}] (0~1), hair: 머리카락 판별 결과(가로세로가 img 와 같은 0/1 배열) 또는 null
// 반환: { skin, hair, top, hairLen, why: [못 읽은 것] } (색은 #rrggbb, 못 읽으면 '')
export function analyzePhoto(img, lm, hair) {
  const { data, width: W, height: H } = img;
  const at = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  const L = P(234), R = P(454), top = P(10), chin = P(152);
  const fw = Math.abs(R.x - L.x), fh = Math.abs(chin.y - top.y), cx = (L.x + R.x) / 2;
  const why = [];
  // 피부: 양 뺨과 이마의 작은 네모
  const r = Math.max(2, Math.round(fw * 0.05)), skinPx = [];
  for (const i of [50, 280, 151]) {
    const p = P(i);
    for (let y = Math.round(p.y - r); y <= p.y + r; y++) for (let x = Math.round(p.x - r); x <= p.x + r; x++) if (x >= 0 && y >= 0 && x < W && y < H) skinPx.push(at(x, y));
  }
  const skin = medianColor(skinPx);
  // 머리카락: 판별 결과가 1인 곳. 얼굴 둘레(얼굴 폭의 1.6배 안)만 봄 (뒤에 다른 사람 머리가 잡혀도 섞이지 않게)
  let hairCol = null, hairLen = 1;
  if (hair) {
    const hp = []; let below = 0, all = 0;
    const x0 = Math.max(0, Math.floor(cx - fw * 1.6)), x1 = Math.min(W - 1, Math.ceil(cx + fw * 1.6));
    const y0 = Math.max(0, Math.floor(top.y - fh * 0.8)), y1 = Math.min(H - 1, Math.ceil(chin.y + fh * 1.2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!hair[y * W + x]) continue;
      all++;
      if (y > chin.y + fh * 0.05) below++;
      if ((x + y) % 2 === 0) hp.push(at(x, y));
    }
    const area = fw * fh;
    if (all < area * 0.06) { hairLen = 0; why.push('hair'); }
    else { hairCol = medianColor(hp); hairLen = below > area * 0.12 ? 2 : 1; }
  } else why.push('hair');
  // 옷: 턱 아래 (목을 지나) 넓은 네모. 머리카락과 피부 같은 색(가슴·목 살 포함)은 뺌
  const skinLike = c => {
    if (!skin) return false;
    if (dist(c, skin) < 38) return true;
    const sc = skin[0] + skin[1] + skin[2] || 1, cc = c[0] + c[1] + c[2] || 1, r = cc / sc;
    return r > 0.45 && r < 1.8 && Math.abs(c[0] / cc - skin[0] / sc) < 0.035 && Math.abs(c[1] / cc - skin[1] / sc) < 0.035;
  };
  const ty0 = Math.round(chin.y + fh * 0.4), ty1 = Math.min(H - 1, Math.round(chin.y + fh * 1.6));
  const tx0 = Math.max(0, Math.round(cx - fw * 0.9)), tx1 = Math.min(W - 1, Math.round(cx + fw * 0.9));
  const collect = strict => {
    const out = [];
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
      if (hair && hair[y * W + x]) continue;
      const c = at(x, y);
      if (strict ? skinLike(c) : (skin && dist(c, skin) < 38)) continue;
      out.push(c);
    }
    return out;
  };
  let tp = collect(true);
  if (tp.length <= fw * fh * 0.12) tp = collect(false); // 옷이 살색과 비슷하면 덜 엄하게
  const top_ = tp.length > fw * fh * 0.12 ? medianColor(tp) : null;
  if (!top_) why.push('top');
  return { skin: skin ? hex(skin) : '', hair: hairCol ? hex(hairCol) : '', top: top_ ? hex(top_) : '', hairLen, why };
}

// 읽은 모습에 가까운 기본 캐릭터 순서 (첫째가 추천). 머리 길이 > 피부 밝기 > 머리 색 순으로 따짐
export function rankAvatars(look, list = Object.keys(AVATAR_LOOKS)) {
  const s = rgb(look.skin), h = rgb(look.hair);
  const score = n => {
    const a = AVATAR_LOOKS[n]; if (!a) return 99;
    let d = Math.abs(Math.min(a.len, 2) - look.hairLen) * (look.hairLen === 0 || a.len === 0 ? 1.2 : 2);
    if (s) d += Math.abs(luma(s) - luma(a.skin)) / 45;
    if (h) d += dist(h, a.hair) / 110;
    return d;
  };
  return [...list].sort((a, b) => score(a) - score(b));
}

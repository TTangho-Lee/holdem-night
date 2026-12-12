// 내 현재 족보 (HUD 표시용)
const RANKS = '23456789TJQKA';
const RN = v => ({ 14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: '10' }[v] || String(v));
function eval5(cards) {
  const vals = cards.map(c => RANKS.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const flush = cards.every(c => c[1] === cards[0][1]);
  const uniq = [...new Set(vals)];
  let sh = 0;
  if (uniq.length === 5) { if (vals[0] - vals[4] === 4) sh = vals[0]; else if (vals[0] === 14 && vals[1] === 5) sh = 5; }
  const cnt = {}; vals.forEach(v => (cnt[v] = (cnt[v] || 0) + 1));
  const g = Object.entries(cnt).map(([v, c]) => [c, +v]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  if (sh && flush) return [8, sh];
  if (g[0][0] === 4) return [7, g[0][1], g[1][1]];
  if (g[0][0] === 3 && g[1][0] === 2) return [6, g[0][1], g[1][1]];
  if (flush) return [5, ...vals];
  if (sh) return [4, sh];
  if (g[0][0] === 3) return [3, g[0][1], ...g.slice(1).map(x => x[1])];
  if (g[0][0] === 2 && g[1][0] === 2) return [2, g[0][1], g[1][1], g[2][1]];
  if (g[0][0] === 2) return [1, g[0][1], ...g.slice(1).map(x => x[1])];
  return [0, ...vals];
}
const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
function best(cards) {
  let b = null;
  const n = cards.length, idx = [];
  const rec = (s) => { if (idx.length === 5) { const e = eval5(idx.map(i => cards[i])); if (!b || cmp(e, b) > 0) b = e; return; } for (let i = s; i < n; i++) { idx.push(i); rec(i + 1); idx.pop(); } };
  rec(0); return b;
}
export function handLabel(hole, board) {
  if (!hole || hole.length < 2 || !hole[0] || !hole[1]) return '';
  if (board.length < 3) {
    const [a, b] = hole.map(c => RANKS.indexOf(c[0]) + 2).sort((x, y) => y - x);
    return a === b ? `포켓 페어 (${RN(a)})` : `하이 카드 (${RN(a)})` + (hole[0][1] === hole[1][1] ? ' · 수딧' : '');
  }
  const s = best([...hole, ...board]);
  switch (s[0]) {
    case 8: return s[1] === 14 ? '로열 플러시' : `스트레이트 플러시 (${RN(s[1])} 하이)`;
    case 7: return `포카드 (${RN(s[1])})`;
    case 6: return `풀하우스 (${RN(s[1])} / ${RN(s[2])})`;
    case 5: return `플러시 (${RN(s[1])} 하이)`;
    case 4: return `스트레이트 (${RN(s[1])} 하이)`;
    case 3: return `트리플 (${RN(s[1])})`;
    case 2: return `투 페어 (${RN(s[1])}, ${RN(s[2])})`;
    case 1: return `원 페어 (${RN(s[1])})`;
    default: return `하이 카드 (${RN(s[1])})`;
  }
}
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SC = { s: '#111', h: '#d0021b', d: '#0b56c9', c: '#0a8a3a' };
export function cardChip(c) { return `<i class="mc" style="color:${SC[c[1]]}">${c[0] === 'T' ? '10' : c[0]}${SUIT[c[1]]}</i>`; }

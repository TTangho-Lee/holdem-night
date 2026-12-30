// 카드 섞기 테스트: 실제 딜러 순서(워시 → 리플 → 리플 → 박스 → 리플 → 컷)로 섞는지, 카드가 빠지거나 겹치지 않는지,
// 결과가 치우치지 않는지(어느 카드든 맨 위에 올 확률이 고름), 판마다 다른 순서가 나오는지
// node test/shuffle.js
const { Game, shuffle: S } = require('../engine');

let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };
const same52 = d => d.length === 52 && new Set(d).size === 52 && S.orderedDeck().every(c => d.includes(c));

console.log('순서');
const plan = S.shufflePlan();
ok(JSON.stringify(plan.steps.map(s => s.k)) === JSON.stringify(['down', 'wash', 'riffle', 'riffle', 'box', 'riffle', 'cut', 'up']), '덱 내려놓기 → 워시 → 리플 → 리플 → 박스 → 리플 → 컷 → 덱 들기');
ok(plan.steps.find(s => s.k === 'box').n >= 3 && plan.steps.find(s => s.k === 'box').n <= 4, '박스는 3~4뭉치');
ok(plan.ms === plan.steps.reduce((a, s) => a + s.ms, 0) && plan.ms >= 4000 && plan.ms <= 5000, `섞는 연출 시간 ${plan.ms}ms (4~5초)`);
const boxes = new Set(); for (let i = 0; i < 200; i++) boxes.add(S.shufflePlan().steps.find(s => s.k === 'box').n);
ok(boxes.size === 2, '박스 뭉치 수는 판마다 3 또는 4로 바뀜');

const short = S.shufflePlan(false);
ok(JSON.stringify(short.steps.map(s => s.k)) === JSON.stringify(['down', 'riffle', 'box', 'riffle', 'cut', 'up']) && short.ms < plan.ms - 1000, `둘째 판부터는 짧게 보여 줌 (${short.ms}ms)`);

console.log('단계마다 카드가 그대로 52장');
const o = S.orderedDeck();
ok(same52(S.wash([...o])), '워시');
ok(same52(S.riffle([...o])), '리플');
ok(same52(S.box([...o], 3)) && same52(S.box([...o], 4)), '박스 (3·4뭉치)');
ok(same52(S.cut([...o])), '컷');
for (let i = 0; i < 300; i++) if (!same52(S.newDeck())) { ok(false, '전체 섞기에서 카드가 빠지거나 겹침'); break; }
ok(true, '전체 섞기 300번 모두 52장 그대로');

console.log('각 단계가 실제 동작대로');
{ // 리플: 두 뭉치 안의 순서는 그대로 유지 (번갈아 떨어뜨리기만 함) → 원래 순서에서 오르막 줄이 2개 이하
  let good = true;
  for (let i = 0; i < 200; i++) {
    const r = S.riffle([...o]), pos = o.map(c => r.indexOf(c)); // 원래 j번째 카드가 간 자리
    let runs = 1; for (let j = 1; j < 52; j++) if (pos[j] < pos[j - 1]) runs++; // 오르막 줄(rising sequence) 수
    if (runs > 2) good = false;
  }
  ok(good, '리플: 두 뭉치를 번갈아 떨어뜨림 (각 뭉치 안 순서 유지)');
}
{ // 컷: 원래 순서를 한 곳에서 돌린 것, 자른 곳은 4분의 1 ~ 4분의 3
  let good = true;
  for (let i = 0; i < 300; i++) {
    const c = S.cut([...o]), at = o.indexOf(c[0]);
    if (c.some((x, j) => x !== o[(at + j) % 52]) || 52 - at < 13 || 52 - at > 39) good = false;
  }
  ok(good, '컷: 위쪽 뭉치(13~39장)를 아래로 돌림');
}
{ // 박스: 위에서 뗀 뭉치들의 순서가 뒤집힘, 뭉치 안 순서는 유지
  let good = true;
  for (let i = 0; i < 300; i++) {
    const n = 3 + (i % 2), b = S.box([...o], n).map(c => o.indexOf(c));
    let runs = 1; for (let j = 1; j < 52; j++) if (b[j] !== b[j - 1] + 1) runs++;
    if (runs !== n || b[0] === 0) good = false;
  }
  ok(good, '박스: 맨 위 뭉치가 새 더미 맨 아래로, 뭉치 수만큼 덩어리');
}

console.log('치우침 없음');
{ // 맨 위 카드(처음 돌리는 카드) 분포: 52장 각각 고르게 (카이제곱, 자유도 51)
  const N = 52 * 400, cnt = new Map();
  for (let i = 0; i < N; i++) { const d = S.newDeck(); const c = d[d.length - 1]; cnt.set(c, (cnt.get(c) || 0) + 1); }
  const e = N / 52; let chi = 0; for (const c of o) chi += ((cnt.get(c) || 0) - e) ** 2 / e;
  ok(cnt.size === 52 && chi < 100, `맨 위 카드 분포 고름 (카이제곱 ${chi.toFixed(1)}, 기준 100 미만)`);
  // 원래 자리 근처에 남는 경향 없음: 새 덱의 이웃 두 장이 원래도 이웃이었던 비율 ≈ 2/51
  let adj = 0, pairs = 0;
  for (let i = 0; i < 2000; i++) { const d = S.newDeck().map(c => o.indexOf(c)); for (let j = 1; j < 52; j++) { pairs++; if (Math.abs(d[j] - d[j - 1]) === 1) adj++; } }
  ok(Math.abs(adj / pairs - 2 / 52) < 0.006, `원래 이웃이 이웃으로 남는 비율 ${(adj / pairs * 100).toFixed(2)}% (무작위 ${(2 / 52 * 100).toFixed(2)}%)`);
}
{ // 짧게 보여 주는 판도 카드는 완전 무작위 (워시는 화면에서만 생략)
  const N = 52 * 400, cnt = new Map();
  for (let i = 0; i < N; i++) { const d = S.newDeck(S.shufflePlan(false)); const c = d[d.length - 1]; cnt.set(c, (cnt.get(c) || 0) + 1); }
  const e = N / 52; let chi = 0; for (const c of o) chi += ((cnt.get(c) || 0) - e) ** 2 / e;
  let adj = 0, pairs = 0;
  for (let i = 0; i < 2000; i++) { const d = S.newDeck(S.shufflePlan(false)).map(c => o.indexOf(c)); for (let j = 1; j < 52; j++) { pairs++; if (Math.abs(d[j] - d[j - 1]) === 1) adj++; } }
  ok(chi < 100 && Math.abs(adj / pairs - 2 / 52) < 0.006, `짧은 순서도 치우침 없음 (카이제곱 ${chi.toFixed(1)}, 이웃 ${(adj / pairs * 100).toFixed(2)}%)`);
}
{ const seen = new Set(); for (let i = 0; i < 1000; i++) seen.add(S.newDeck().join('')); ok(seen.size === 1000, '1000판 모두 다른 순서'); }

console.log('게임에서');
{
  const g = new Game({ sb: 100, bb: 200 });
  g.addPlayer('a', 'A'); g.addPlayer('b', 'B'); g.addPlayer('c', 'C');
  g.startHand();
  const all = [...g.deck, ...g.players.flatMap(p => p.hole)];
  ok(g.shufflePlan && g.shufflePlan.steps.length === 8, '판마다 섞는 순서를 정해 둠 (화면 연출용)');
  ok(same52(all), '돌린 카드 + 남은 덱 = 52장');
}

if (failed) { console.log(`\n${failed}개 실패`); process.exit(1); }
console.log('\n모두 통과');

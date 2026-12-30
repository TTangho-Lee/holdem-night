// 쇼다운 족보 글자와 키커: 같은 족보로 갈렸을 때만 이유(키커)를 붙이는지
// node test/labels.js
(async () => {
  const { showdownLabels: L } = await import('../client/js/handeval.js');
  let failed = 0; const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) failed++; };
  const t = (list, board, want, msg) => { const r = L(list, board).map(x => x.label + (x.kick ? ' · ' + x.kick : '')); ok(JSON.stringify(r) === JSON.stringify(want), msg + (JSON.stringify(r) === JSON.stringify(want) ? '' : ' → ' + JSON.stringify(r))); };
  t([['As', 'Kd'], ['Ah', 'Qc'], ['8c', '6d']], ['Ad', '7c', '2h', '9s', '3d'], ['원 페어 (A) · K 키커', '원 페어 (A) · Q 키커', '하이 카드 (A)'], 'A·K 와 A·Q: 키커가 보임');
  t([['As', 'Kd'], ['Ah', 'Kc']], ['Ad', '7c', '2h', '9s', '3d'], ['원 페어 (A)', '원 페어 (A)'], '비기면 키커를 붙이지 않음');
  t([['Kc', '2d'], ['Qd', '3h']], ['Ah', 'Ad', 'Ac', 'As', '5h'], ['포카드 (A) · K 키커', '포카드 (A) · Q 키커'], '보드 포카드');
  t([['Kh', '2h'], ['Qh', '3h']], ['Ah', '7h', '9h', '4s', '5c'], ['플러시 (A 하이) · 둘째 K', '플러시 (A 하이) · 둘째 Q'], '플러시는 몇째 카드인지');
  t([['Ks', 'Qs'], ['Ah', '9c']], ['Js', 'Ts', '9s', '2h', '3d'], ['스트레이트 플러시 (K 하이)', '원 페어 (9)'], '족보가 다르면 키커 없음');
  t([['As', 'Jd'], ['Ah', null]], ['Ad', '7c', '2h', '9s', '3d'], ['원 페어 (A)', ''], '한 장만 공개한 사람은 빼고 계산');
  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과'); process.exit(failed ? 1 : 0);
})();

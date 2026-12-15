// 주소 알림판(src/board.cjs): 집 PC 서버 실행기와 PC 앱이 같이 씀. GitHub 대신 가짜 요청으로 확인
// node test/board.js
const { Board, boardText } = require('../src/board.cjs');
let failed = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) failed++; };
const ID = 'a'.repeat(32), ID2 = 'b'.repeat(32);

function fake(script) {
  const calls = [];
  const request = token => (method, p, body) => { calls.push({ token, method, p, body }); const r = script(method, p, calls.length); return Promise.resolve(r); };
  return { calls, request };
}

(async () => {
  console.log('주소 알림판');
  const t = boardText('https://abc-def.trycloudflare.com');
  ok(t.includes('<!-- hn-server: https://abc-def.trycloudflare.com -->'), '앱이 읽는 hn-server 줄이 들어감');
  ok(t.includes('[https://abc-def.trycloudflare.com](https://abc-def.trycloudflare.com)'), '사람이 누를 수 있는 링크도 들어감');

  // 처음: 알림판이 없으면 새로 만듦
  let f = fake((m) => m === 'POST' ? { status: 201, json: { id: ID, html_url: `https://gist.github.com/me/${ID}` } } : { status: 500 });
  let ids = [], urls = [];
  let b = new Board({ token: ' tok ', request: f.request, fetchPages: async () => null, onId: i => ids.push(i), onUrl: u => urls.push(u) });
  ok(b.on, '토큰이 있으면 켜짐');
  ok(await b.post('https://one.trycloudflare.com') === true, '새 주소 적기 성공');
  ok(f.calls.length === 1 && f.calls[0].method === 'POST' && f.calls[0].p === '/gists' && f.calls[0].token === 'tok', '알림판이 없으면 비밀 Gist 로 새로 만듦 (토큰 앞뒤 공백 지움)');
  ok(f.calls[0].body.public === false, '공개 Gist 가 아님');
  ok(ids[0] === ID && b.url === `https://gist.github.com/me/${ID}` && urls[0] === b.url, '만든 알림판 번호·링크를 알려 줌');
  ok(await b.post('https://one.trycloudflare.com') === true && f.calls.length === 1, '같은 주소면 다시 적지 않음');

  // 있으면 고쳐 씀, 404 면 새로 만듦
  f = fake((m) => m === 'PATCH' ? { status: 404 } : { status: 201, json: { id: ID2 } });
  ids = [];
  b = new Board({ token: 'tok', id: ID, request: f.request, fetchPages: async () => null, onId: i => ids.push(i) });
  await b.post('https://two.trycloudflare.com');
  ok(f.calls[0].method === 'PATCH' && f.calls[0].p === `/gists/${ID}`, '알림판이 있으면 그 Gist 를 고쳐 씀');
  ok(f.calls[1]?.method === 'POST' && ids[0] === ID2 && b.url === `https://gist.github.com/${ID2}`, '지워졌으면(404) 새로 만듦, 이상한 링크 대신 번호로 링크를 만듦');

  // 틀린 토큰: 다시 시도하지 않음 / 다른 오류: 다시 시도
  const errs = [];
  f = fake(() => ({ status: 401 }));
  b = new Board({ token: 'bad', id: ID, request: f.request, fetchPages: async () => null, retryMs: 20, onError: w => errs.push(w) });
  ok(await b.post('https://three.trycloudflare.com') === false, '토큰이 틀리면 실패');
  await new Promise(r => setTimeout(r, 80));
  ok(f.calls.length === 1 && /토큰/.test(errs[0]), '틀린 토큰이면 다시 시도하지 않고 이유를 알려 줌');
  f = fake((m, p, n) => n < 3 ? { status: 502 } : { status: 200, json: { id: ID } });
  b = new Board({ token: 'tok', id: ID, request: f.request, fetchPages: async () => null, retryMs: 20 });
  await b.post('https://four.trycloudflare.com');
  await new Promise(r => setTimeout(r, 150));
  ok(f.calls.length === 3 && b.posted === 'https://four.trycloudflare.com', 'GitHub 오류면 조금 뒤 다시 적음');

  // 끊기
  b.setToken('');
  ok(!b.on && b.url === '' && await b.post('https://five.trycloudflare.com') === false, '토큰을 지우면 꺼지고 적지 않음');
  ok(new Board({ token: 't', id: '../evil' }).id === '', '이상한 알림판 번호는 받지 않음');

  console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();

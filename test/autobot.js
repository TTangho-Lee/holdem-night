// 자동 봇: node test/autobot.js <방코드> <이름> <전략> [자리]
// 초대 토큰이 필요한 서버면 INVITE=<초대 링크의 token 값> 을 붙이거나 서버를 HN_OPEN=1 로 띄움
// 전략: normal | allin | minraise | timeout | spam | calling | tight(카드 보고 판단·올인 드묾 → 토너먼트가 오래 감)
const { io } = require('socket.io-client');
const [code, name = '봇', strat = 'normal', seatArg] = process.argv.slice(2);
const s = io(process.env.URL || 'http://localhost:3000', { transports: ['websocket'] });
const token = 'auto_' + name + Math.random();
let sat = false, lastKey = '', st = null;
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), name, ...a);
s.on('connect', () => s.emit('watch', { code, token, inv: process.env.INVITE }));
s.on('needKnock', () => s.emit('knock', { code, name })); // 허가제: 방장이 허락해야 들어옴
const tried = new Set();
s.on('err', e => { log('ERR', e); if (/자리/.test(e) && st) { sat = false; setTimeout(() => sitNow(st), 100 + Math.random() * 300); } }); // 여러 봇이 같은 자리를 동시에 고르면 다른 자리로 다시
s.on('tourneyEnd', e => log('TOURNEY_END', JSON.stringify(e)));
s.on('state', x => {
  st = x;
  if (!sat && x.you < 0) { sitNow(x); return; }
  const me = x.seats[x.you];
  if (!me) return;
  if (me.chips === 0 && x.stage === 'showdown' && x.bustSeats.includes(x.you)) {
    setTimeout(() => s.emit('rebuy', { chips: 10000 }), 1500);
  }
  const key = x.handNo + ':' + x.stage + ':' + x.toAct + ':' + x.currentBet + ':' + me.bet;
  if (x.toAct !== x.you || key === lastKey) return;
  lastKey = key;
  if (strat === 'timeout') return;
  const wait = (x.readyIn || 0) + 300 + Math.random() * 1500;
  setTimeout(() => act(x, me), wait);
});
function sitNow(x) {
  if (sat || x.you >= 0) return;
  sat = true;
  const want = seatArg != null ? +seatArg : [1, 7, 2, 6, 0, 8, 3, 5, 4].find(i => !x.seats[i] && !tried.has(i));
  if (want == null) return;
  tried.add(want);
  s.emit('sit', { seat: want, name, color: '#2f7d4a', chips: 10000, avatar: '' });
}
const R = '23456789TJQKA';
// 대략적인 손 세기: 프리플랍은 높은 카드·페어·수딧, 플랍 이후엔 보드와 맞은 페어 가산
function strength(h, board) {
  const v = h.map(c => R.indexOf(c[0]) + 2).sort((a, b) => b - a);
  let k = v[0] + v[1] / 2 + (v[0] === v[1] ? 10 : 0) + (h[0][1] === h[1][1] ? 2 : 0);
  if (board.length) k += h.filter(c => board.some(b => b[0] === c[0])).length * 8 + (h[0][0] === h[1][0] ? 4 : 0);
  return k;
}
function act(x, me) {
  const toCall = x.currentBet - me.bet, r = Math.random();
  let a;
  if (strat === 'allin') a = { type: 'allin' };
  else if (strat === 'minraise') a = { type: 'raise', amount: x.currentBet + x.minRaise };
  else if (strat === 'calling') a = { type: 'call' };
  else if (strat === 'tight') {
    const k = strength(me.hole, x.board), big = toCall > me.chips * 0.4;
    const few = x.seats.filter(p => p && p.chips > 0).length <= 3; // 사람이 적으면 넓게 플레이 (헤즈업에서 둘 다 스몰 블라인드마다 폴드해 끝없이 블라인드만 주고받던 것 방지)
    if (toCall > 0 && k < (big ? (few ? 24 : 30) : (few ? 10 : 16)) && r > 0.1) a = { type: 'fold' };
    else if (k > 26 && r < 0.4) a = { type: 'raise', amount: x.currentBet + Math.max(x.minRaise, Math.round(x.pot * 0.6)) };
    else a = { type: 'call' };
  }
  else if (r < (toCall > 0 ? 0.22 : 0)) a = { type: 'fold' };
  else if (r < 0.75) a = { type: 'call' };
  else if (r < 0.8) a = { type: 'allin' };
  else a = { type: 'raise', amount: x.currentBet + x.minRaise + Math.floor(Math.random() * 3) * x.bb };
  s.emit('action', a);
  if (strat === 'spam') { s.emit('action', a); s.emit('action', { type: 'fold' }); s.emit('action', { type: 'raise', amount: -5 }); }
  if (Math.random() < 0.15) s.emit('gesture', { type: ['nod', 'think', 'drink', 'shake'][Math.floor(Math.random() * 4)], on: true });
}

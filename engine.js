// 텍사스 홀덤 규칙 엔진 (서버 전용, 네트워크와 분리)
const crypto = require('crypto');

const RANKS = '23456789TJQKA';
const HAND_NAMES = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];
const MAX_SEATS = 9;

// ---------- 카드 섞기: 실제 딜러 순서 ----------
// 카지노 포커룸의 기본 순서: 워시(테이블에 펼쳐 휘젓기) → 리플 → 리플 → 박스(위에서 몇 뭉치씩 떼어 옮겨 쌓기) → 리플 → 컷(기리)
// 첫 워시는 암호학적 난수로 완전히 무작위로 섞음(피셔-예이츠) → 그 뒤 단계는 같은 난수로 순서를 더 흔들 뿐이라 공정성은 그대로
// (완전 무작위 덱에 어떤 무작위 순열을 더해도 결과는 여전히 완전 무작위)
// 덱 배열은 [0]이 맨 아래, 끝이 맨 위 (pop 으로 위에서 한 장씩 돌림)
// 단계마다 화면 연출 시간(ms): 서버가 판 시작 대기 시간을 이걸로 계산하고, 화면은 이 시간대로 딜러 동작을 보여 줌
const SHUFFLE_MS = { down: 200, wash: 900, riffle: 650, box: 150, boxPacket: 130, cut: 500, up: 560 };
const SHUFFLE_ORDER = ['wash', 'riffle', 'riffle', 'box', 'riffle', 'cut'];
// 딜러가 앉아 처음 섞을 때만 위 순서를 다 보여 주고, 그다음 판부터는 짧게 (판마다 5초 가까이 섞는 걸 기다려야 했음)
const SHUFFLE_SHORT = ['riffle', 'box', 'riffle', 'cut'];

function orderedDeck() {
  const d = [];
  for (const s of 'shdc') for (const r of RANKS) d.push(r + s);
  return d;
}
// 워시: 완전 무작위 (피셔-예이츠, 암호학적 난수)
function wash(d) {
  for (let i = d.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}
// 리플 한 번 (길버트-섀넌-리즈 모델): 반쯤(이항분포)에서 나누고, 남은 장수에 비례한 확률로 두 뭉치 바닥에서 한 장씩 떨어뜨림
function riffle(d) {
  const n = d.length, bits = crypto.randomBytes(Math.ceil(n / 8));
  let k = 0;
  for (let i = 0; i < n; i++) k += (bits[i >> 3] >> (i & 7)) & 1;
  const bottom = d.slice(0, n - k), top = d.slice(n - k), out = [];
  let a = 0, b = 0;
  while (a < bottom.length || b < top.length) {
    const ra = bottom.length - a, rb = top.length - b;
    if (crypto.randomInt(ra + rb) < ra) out.push(bottom[a++]); else out.push(top[b++]);
  }
  return out;
}
// 박스(스트립): 위에서 packets 뭉치를 차례로 떼어 옆에 쌓음 (먼저 뗀 맨 위 뭉치가 새 더미의 맨 아래로)
function box(d, packets) {
  const n = d.length, sizes = [];
  let left = n;
  for (let i = 0; i < packets - 1; i++) {
    const base = Math.round(left / (packets - i)), s = Math.max(5, base - 3 + crypto.randomInt(7));
    sizes.push(s); left -= s;
  }
  sizes.push(left);
  const out = [];
  let end = n;
  for (const s of sizes) { out.push(...d.slice(end - s, end)); end -= s; }
  return out;
}
// 컷(기리): 위쪽 뭉치(4분의 1 ~ 4분의 3 사이)를 떼어 내려놓고, 남은 아래 뭉치를 그 위에 얹음
function cut(d) {
  const n = d.length, c = Math.floor(n / 4) + crypto.randomInt(Math.floor(n / 2) + 1);
  return [...d.slice(n - c), ...d.slice(0, n - c)];
}
// 이번 판에 섞는 순서와 화면 시간. 박스 뭉치 수는 실제 딜러처럼 판마다 3~4개
function shufflePlan(full = true) {
  const packets = 3 + crypto.randomInt(2);
  const steps = [{ k: 'down', ms: SHUFFLE_MS.down }];
  for (const k of full ? SHUFFLE_ORDER : SHUFFLE_SHORT) steps.push(k === 'box' ? { k, n: packets, ms: SHUFFLE_MS.box + packets * SHUFFLE_MS.boxPacket } : { k, ms: SHUFFLE_MS[k] });
  steps.push({ k: 'up', ms: SHUFFLE_MS.up });
  return { steps, ms: steps.reduce((a, s) => a + s.ms, 0) };
}
function shuffleDeck(d, plan) {
  if (!plan.steps.some(s => s.k === 'wash')) d = wash(d); // 짧은 순서로 보여 주는 판도 카드는 늘 완전 무작위로 섞음 (화면에서만 생략)
  for (const s of plan.steps) {
    if (s.k === 'wash') d = wash(d);
    else if (s.k === 'riffle') d = riffle(d);
    else if (s.k === 'box') d = box(d, s.n);
    else if (s.k === 'cut') d = cut(d);
  }
  return d;
}
function newDeck(plan = shufflePlan()) { return shuffleDeck(orderedDeck(), plan); }

function eval5(cards) {
  const vals = cards.map(c => RANKS.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const flush = cards.every(c => c[1] === cards[0][1]);
  const uniq = [...new Set(vals)];
  let sh = 0;
  if (uniq.length === 5) {
    if (vals[0] - vals[4] === 4) sh = vals[0];
    else if (vals[0] === 14 && vals[1] === 5) sh = 5;
  }
  const cnt = {};
  vals.forEach(v => (cnt[v] = (cnt[v] || 0) + 1));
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

function cmp(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

function best7(cards) {
  let best = null, bestCards = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const five = cards.filter((_, i) => i !== a && i !== b);
    const s = eval5(five);
    if (!best || cmp(s, best) > 0) { best = s; bestCards = five; }
  }
  return { score: best, cards: bestCards };
}

function handName(score) {
  if (score[0] === 8 && score[1] === 14) return '로열 플러시';
  return HAND_NAMES[score[0]];
}

class Game {
  constructor({ sb = 100, bb = 200, startChips = 10000 } = {}) {
    this.sb = sb; this.bb = bb; this.startChips = startChips;
    this.seats = Array(MAX_SEATS).fill(null);
    this.stage = 'waiting';
    this.dealer = -1;
    this.board = [];
    this.pot = 0;
    this.handNo = 0;
    this.toAct = -1;
    this.currentBet = 0;
    this.minRaise = bb;
    this.results = null;
    this.dead = []; // 핸드 도중 떠난 사람이 낸 칩 (쇼다운 분배에 포함)
  }

  addPlayer(id, name, preferSeat) {
    // 적은 인원일 때 테이블에 고르게 앉도록
    const ORDER = [4, 1, 7, 2, 6, 0, 8, 3, 5]; // 첫 입장은 딜러 맞은편, 이후 고르게
    let seat = preferSeat != null && !this.seats[preferSeat] ? preferSeat : (ORDER.find(i => !this.seats[i]) ?? -1);
    if (seat < 0) return -1;
    this.seats[seat] = {
      id, name, seat, chips: this.startChips, hole: [], bet: 0, contrib: 0,
      folded: false, allIn: false, acted: false, inHand: false, lastAction: '', connected: true,
    };
    return seat;
  }

  // 핸드 도중(폴드 후) 일어나거나 연결이 끊겨 빠지는 사람: 이미 낸 칩은 팟에 남김 (예전엔 쇼다운 분배에서 빠져 칩이 사라짐)
  removePlayer(seat) {
    const p = this.seats[seat];
    if (p && p.inHand && ['preflop', 'flop', 'turn', 'river'].includes(this.stage)) {
      this.pot += p.bet; p.bet = 0;
      if (p.contrib > 0) this.dead.push(p.contrib);
    }
    this.seats[seat] = null;
  }

  get players() { return this.seats.filter(Boolean); }
  live() { return this.players.filter(p => p.inHand && !p.folded); }
  canAct(p) { return p && p.inHand && !p.folded && !p.allIn; }

  next(seat, pred) {
    for (let i = 1; i <= MAX_SEATS; i++) {
      const s = (seat + i + MAX_SEATS) % MAX_SEATS;
      const p = this.seats[s];
      if (p && pred(p)) return s;
    }
    return -1;
  }

  post(seat, amt) {
    const p = this.seats[seat];
    const a = Math.min(amt, p.chips);
    p.chips -= a; p.bet += a; p.contrib += a;
    if (p.chips === 0) p.allIn = true;
    return a;
  }

  startHand() {
    const eligible = this.players.filter(p => p.chips > 0 && (this.dealAway || (p.connected && !p.sitOut))); // dealAway(토너먼트): 자리비움·끊긴 사람도 카드를 받고 블라인드를 냄(자동 체크/폴드)
    if (eligible.length < 2) return false;
    for (const p of this.players) {
      Object.assign(p, { hole: [], bet: 0, contrib: 0, folded: false, allIn: false, acted: false, lastAction: '' });
      p.inHand = eligible.includes(p);
    }
    this.handNo++;
    this.shufflePlan = shufflePlan(this.fullShuffle !== false); // 화면에 보여 줄 섞는 순서 (워시 → 리플 2번 → 박스 → 리플 → 컷)
    this.deck = newDeck(this.shufflePlan);
    this.board = [];
    this.pot = 0;
    this.dead = [];
    this.results = null;
    const inH = p => p.inHand;
    this.dealer = this.next(this.dealer, inH);
    let sbS, bbS;
    if (eligible.length === 2) { sbS = this.dealer; bbS = this.next(sbS, inH); }
    else { sbS = this.next(this.dealer, inH); bbS = this.next(sbS, inH); }
    this.sbSeat = sbS; this.bbSeat = bbS;
    this.post(sbS, this.sb); this.seats[sbS].lastAction = 'SB';
    this.post(bbS, this.bb); this.seats[bbS].lastAction = 'BB';
    // 테스트용 카드 고정 (서버 HN_TEST=1 일 때만 rig 가 들어옴): 정한 자리의 홀카드·보드, 나머지는 섞인 덱에서
    const rig = this.rig; this.rig = null;
    const fixed = rig ? new Set([...Object.values(rig.holes || {}).flat(), ...(rig.board || [])]) : null;
    if (fixed) this.deck = this.deck.filter(c => !fixed.has(c));
    for (let r = 0; r < 2; r++) {
      let s = sbS;
      for (let i = 0; i < eligible.length; i++) {
        const h = rig && rig.holes && rig.holes[s];
        this.seats[s].hole.push(h && h[r] ? h[r] : this.deck.pop());
        s = this.next(s, inH);
      }
    }
    if (rig && rig.board && rig.board.length === 5) {
      const b = rig.board, burn = () => this.deck.shift(); // 번 카드는 덱 바닥에서 (위쪽 순서를 흐트리지 않게)
      this.deck.push(b[4], burn(), b[3], burn(), b[2], b[1], b[0], burn()); // pop 순서: 번, 플랍 3장, 번, 턴, 번, 리버
    }
    this.stage = 'preflop';
    this.currentBet = Math.max(...this.players.map(p => p.bet));
    this.minRaise = this.bb;
    this.toAct = this.next(bbS, p => this.canAct(p));
    const actors = this.live().filter(p => !p.allIn);
    if (actors.length === 0 || (actors.length === 1 && actors[0].bet >= this.currentBet)) {
      this.collect(); this.toAct = -1; return 'street';
    }
    return 'continue';
  }

  // 반환: {ok, error, event, status: 'continue'|'street'|'end'}
  act(seat, type, amount) {
    if (!['preflop', 'flop', 'turn', 'river'].includes(this.stage)) return { ok: false, error: '진행 중인 핸드가 없음' };
    if (seat !== this.toAct) return { ok: false, error: '내 차례가 아님' };
    const p = this.seats[seat];
    const toCall = this.currentBet - p.bet;
    let ev = { seat, type, amount: 0 };
    if (type === 'fold') {
      p.folded = true; p.lastAction = '폴드';
    } else if (type === 'check') {
      if (toCall > 0) return { ok: false, error: '체크 불가' };
      p.lastAction = '체크';
    } else if (type === 'call') {
      if (toCall <= 0) { ev.type = 'check'; p.lastAction = '체크'; }
      else {
        ev.amount = this.post(seat, toCall);
        p.lastAction = p.allIn ? '올인' : '콜';
        if (p.allIn) ev.type = 'allin';
      }
    } else if (type === 'raise' || type === 'allin') {
      const maxTo = p.bet + p.chips;
      let to = type === 'allin' ? maxTo : Math.floor(Number(amount) || 0);
      if (to >= maxTo) { to = maxTo; ev.type = 'allin'; }
      if (to <= this.currentBet) {
        if (ev.type !== 'allin') return { ok: false, error: '레이즈 금액이 너무 작음' };
      } else if (ev.type !== 'allin' && to < this.currentBet + this.minRaise) {
        return { ok: false, error: `최소 ${this.currentBet + this.minRaise}까지 레이즈` };
      }
      if (this.currentBet === 0) ev.bet = true; // 아무도 안 건 상태에서 처음 거는 것 = 벳
      ev.amount = this.post(seat, to - p.bet);
      if (p.bet > this.currentBet) {
        const inc = p.bet - this.currentBet;
        if (inc >= this.minRaise) {
          this.minRaise = inc;
          for (const o of this.players) if (o !== p) o.acted = false;
        }
        this.currentBet = p.bet;
      }
      p.lastAction = ev.type === 'allin' ? '올인' : `${ev.bet ? '벳' : '레이즈'} ${p.bet}`;
    } else return { ok: false, error: '알 수 없는 액션' };
    p.acted = true;
    return { ok: true, event: ev, status: this.afterAction() };
  }

  // 차례가 아닌 사람을 폴드 처리 (방장이 내보낼 때). 차례는 그대로 두고 결과만 알려 줌
  // 반환: null(지금 차례 사람이 계속) | 'end'(한 명만 남음) | 'street'(이 폴드로 이번 라운드 베팅이 끝남)
  foldOut(seat) {
    const p = this.seats[seat];
    if (!p || !p.inHand || p.folded || !['preflop', 'flop', 'turn', 'river'].includes(this.stage)) return null;
    p.folded = true; p.lastAction = '폴드';
    const live = this.live();
    if (live.length === 1) { this.awardUncontested(live[0]); return 'end'; }
    if (this.toAct < 0) return null; // 라운드 사이(칩 모으는 중): 걸려 있는 타이머가 다음 카드를 냄
    const actors = live.filter(q => !q.allIn);
    const done = actors.length === 0 || (actors.length === 1 && actors[0].bet >= this.currentBet) || actors.every(q => q.acted && q.bet === this.currentBet);
    if (!done) return null;
    this.collect(); this.toAct = -1;
    return 'street';
  }

  afterAction() {
    const live = this.live();
    if (live.length === 1) { this.awardUncontested(live[0]); return 'end'; }
    const actors = live.filter(p => !p.allIn);
    let done;
    if (actors.length === 0) done = true;
    else if (actors.length === 1 && actors[0].bet >= this.currentBet) done = true;
    else done = actors.every(p => p.acted && p.bet === this.currentBet);
    if (!done) {
      this.toAct = this.next(this.toAct, p => this.canAct(p) && (!p.acted || p.bet < this.currentBet));
      return 'continue';
    }
    this.collect();
    this.toAct = -1;
    return 'street';
  }

  collect() {
    // 모으기 직전 상태 (서버가 칩이 앞에 놓인 모습을 먼저 보여주고 나서 모으는 연출용)
    this.lastBets = this.seats.map(p => (p ? p.bet : 0));
    this.preChips = this.seats.map(p => (p ? p.chips : 0));
    this.preStage = this.stage;
    for (const p of this.players) { this.pot += p.bet; p.bet = 0; p.acted = false; }
    this.prePot = this.pot;
    this.currentBet = 0;
    this.minRaise = this.bb;
  }

  // 다음 스트리트 진행. 반환 'continue'(액션 대기) | 'street'(자동 런아웃) | 'end'
  nextStreet() {
    if (this.stage === 'river') { this.showdown(); return 'end'; }
    this.deck.pop(); // burn
    if (this.stage === 'preflop') { this.board.push(this.deck.pop(), this.deck.pop(), this.deck.pop()); this.stage = 'flop'; }
    else if (this.stage === 'flop') { this.board.push(this.deck.pop()); this.stage = 'turn'; }
    else if (this.stage === 'turn') { this.board.push(this.deck.pop()); this.stage = 'river'; }
    for (const p of this.players) if (p.inHand && !p.folded && !p.allIn) p.lastAction = '';
    const actors = this.live().filter(p => !p.allIn);
    if (actors.length <= 1) return 'street';
    this.toAct = this.next(this.dealer, p => this.canAct(p));
    return 'continue';
  }

  awardUncontested(w) {
    this.collect();
    const amt = this.pot;
    w.chips += amt;
    this.pot = 0;
    this.stage = 'showdown';
    this.toAct = -1;
    this.results = { pots: [{ winners: [w.seat], amount: amt, hand: null }], reveal: {} };
  }

  showdown() {
    this.collect();
    const live = this.live();
    const scores = {};
    const reveal = {};
    for (const p of live) {
      const b = best7([...p.hole, ...this.board]);
      scores[p.seat] = b;
      reveal[p.seat] = { hole: p.hole, hand: handName(b.score), best: b.cards };
    }
    const rem = {};
    for (const p of this.players) if (p.inHand) rem[p.seat] = p.contrib;
    this.dead.forEach((c, i) => (rem['d' + i] = c));
    const pots = [];
    const order = [];
    for (let s = this.next(this.dealer, p => p.inHand), i = 0; i < MAX_SEATS && s >= 0; i++) {
      if (order.includes(s)) break;
      order.push(s); s = this.next(s, p => p.inHand);
    }
    while (true) {
      const liveRem = live.filter(p => rem[p.seat] > 0);
      if (!liveRem.length) break;
      const level = Math.min(...liveRem.map(p => rem[p.seat]));
      let amt = 0;
      for (const s in rem) { const t = Math.min(rem[s], level); amt += t; rem[s] -= t; }
      // 마지막 레벨이면 폴드한 플레이어의 초과분도 포함
      if (!live.some(p => rem[p.seat] > 0)) for (const s in rem) { amt += rem[s]; rem[s] = 0; }
      let best = null, winners = [];
      for (const p of liveRem) {
        const c = best ? cmp(scores[p.seat].score, best) : 1;
        if (c > 0) { best = scores[p.seat].score; winners = [p.seat]; }
        else if (c === 0) winners.push(p.seat);
      }
      winners.sort((a, b) => order.indexOf(a) - order.indexOf(b));
      const share = Math.floor(amt / winners.length);
      let odd = amt - share * winners.length;
      for (const w of winners) { this.seats[w].chips += share + (odd > 0 ? 1 : 0); odd--; }
      pots.push({ winners, amount: amt, hand: handName(best), returned: liveRem.length === 1 }); // 혼자만 낸 금액 = 콜 안 된 베팅 반환
    }
    this.pot = 0;
    this.stage = 'showdown';
    this.toAct = -1;
    this.results = { pots, reveal: live.length > 1 ? reveal : {} };
  }
}

module.exports = { Game, eval5, best7, handName, cmp, MAX_SEATS, shuffle: { orderedDeck, wash, riffle, box, cut, shufflePlan, shuffleDeck, newDeck, SHUFFLE_MS, SHUFFLE_ORDER, SHUFFLE_SHORT } };

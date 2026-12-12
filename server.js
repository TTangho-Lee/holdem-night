const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const { Game, eval5, cmp } = require('./engine');

const fs = require('fs');
const app = express();
app.set('trust proxy', true);
// 카톡 등에 링크를 붙였을 때 미리보기(OG 태그) + 방 주소 /r/ABCD
const INDEX = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');
function page(req, res) {
  const code = (req.params.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  const base = `${req.protocol}://${req.get('host')}`;
  const title = code ? `홀덤 나잇 · 방 ${code}` : '홀덤 나잇 · Hold\u2019em Night';
  const desc = code ? '링크를 누르고 원하는 자리에 앉으세요' : '친구들끼리 하는 3D 홀덤 테이블';
  const og = `<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">` +
    `<meta property="og:image" content="${base}/og.png"><meta property="og:url" content="${base}${req.originalUrl}"><meta property="og:type" content="website">`;
  res.type('html').send(INDEX.replace('<!--OG-->', og));
}
app.get('/', page);
app.get('/r/:code', page);
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three')));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const TURN_MS = +process.env.TURN_MS || 30000;
const NEXT_HAND_MS = 9000; // 쇼다운으로 끝난 판: 결과·팟 전달·카드 수거까지
const NEXT_FOLD_MS = 7000;
const OPEN_ROOMS = process.env.HN_OPEN === '1'; // 테스트용: 입장 허가 생략 (봇 자동 테스트)  // 다 폴드해서 끝난 판
const HOLD_MS = 1600;    // 마지막 베팅 칩이 앞에 놓이는 걸 보여주는 시간
const COLLECT_MS = 2100; // 딜러가 칩을 팟으로 모으는 연출 시간 (끝난 뒤 다음 카드)
const dealMs = n => 1300 + n * 2 * 340 + 600; // 클라이언트 딜링 연출 시간과 맞춤
const GESTURES = new Set(['peek', 'board', 'shuffle', 'tap', 'think', 'nod', 'shake', 'drink', 'stretch', 'throw']);
const CEREMONIES = new Set(['arms', 'fist', 'clap', 'slap', 'cool', 'rake']);
const rooms = new Map();

function code4() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}

function clampInt(v, lo, hi, d) { v = Math.floor(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }

function publicState(room, forSeat) {
  const g = room.game;
  const H = room.hold; // 베팅 칩을 모으기 직전 모습
  const reveal = H ? {} : g.results?.reveal || {};
  const st = {
    code: room.code,
    you: forSeat,
    host: hostSeatOf(room),
    stage: g.stage,
    handNo: g.handNo,
    board: g.board,
    pot: g.pot + g.players.reduce((a, p) => a + p.bet, 0),
    potCollected: g.pot,
    dealer: g.dealer, sbSeat: g.sbSeat, bbSeat: g.bbSeat,
    toAct: g.toAct,
    turnLeft: room.paused ? 0 : room.turnDeadline ? Math.max(0, room.turnDeadline - Date.now()) : 0,
    paused: !!room.paused,
    allinShow: !!room.allinShow,
    pauseAfterHand: !!room.pauseAfterHand,
    rebuyLeft: room.bust ? Math.max(0, room.bust.until - Date.now()) : 0,
    bustSeats: room.bust ? [...room.bust.seats] : [],
    readyIn: Math.max(0, (room.readyAt || 0) - Date.now()),
    currentBet: g.currentBet,
    minRaise: g.minRaise,
    sb: g.sb, bb: g.bb, startChips: g.startChips,
    tourney: tInfo(room),
    results: g.results ? { pots: g.results.pots } : null,
    seats: g.seats.map(p => p && {
      name: p.name, chips: p.chips, bet: p.bet, folded: p.folded, allIn: p.allIn,
      inHand: p.inHand, connected: p.connected, sitOut: !!p.sitOut, lastAction: p.lastAction, color: p.color, avatar: p.avatar,
      hasCards: p.inHand && !p.folded && p.hole.length === 2,
      hole: p.seat === forSeat || (room.allinShow && p.inHand && !p.folded) ? p.hole : (reveal[p.seat]?.hole || null),
      shown: room.allinShow && p.inHand && !p.folded ? [true, true] : reveal[p.seat]?.hole ? reveal[p.seat].hole.map(Boolean) : null,
      handName: reveal[p.seat]?.hand || null,
      best: reveal[p.seat]?.best || null,
    }),
  };
  if (H) {
    st.stage = H.stage; st.toAct = -1; st.results = null; st.turnLeft = 0;
    st.pot = H.pot; st.potCollected = H.pot - H.bets.reduce((a, b) => a + b, 0);
    st.seats.forEach((p, i) => { if (p) { p.bet = H.bets[i] || 0; p.chips = H.chips[i] ?? p.chips; } });
  }
  return st;
}

// 칩이 각자 앞에 놓인 모습을 먼저 보여준 뒤(HOLD_MS) 모으고 다음 진행
function holdBets(room, then) {
  const g = room.game;
  const bets = g.lastBets || [];
  if (!bets.some(b => b > 0)) return then();
  room.hold = { bets, chips: g.preChips, stage: g.preStage, pot: g.prePot };
  g.lastBets = null;
  broadcast(room);
  room.timerKind = 'hold';
  const n = bets.filter(b => b > 0).length;
  room.streetTimer = setTimeout(() => { room.hold = null; then(COLLECT_MS + (n - 1) * 180); }, HOLD_MS);
}

// 방장에게 대기 중인 입장 요청 목록 보내기
function sendReqs(room) {
  const list = [...room.pending.entries()].filter(([, q]) => q.name).map(([sid, q]) => ({ sid, name: q.name }));
  for (const [sid, c] of room.sockets) if (c.token === room.hostToken) io.to(sid).emit('joinReqs', list);
}
function hostSeatOf(room) { const s = room.tokens.get(room.hostToken); return s == null ? -1 : s; }
function broadcast(room) {
  for (const [sid, c] of room.sockets) {
    const st = publicState(room, c.seat);
    st.isHost = c.token === room.hostToken;
    io.to(sid).emit('state', st);
  }
}

function clearTimers(room) {
  room.timerKind = null; room.hold = null;
  clearTimeout(room.turnTimer); clearTimeout(room.streetTimer); clearTimeout(room.nextTimer);
  room.turnDeadline = 0;
}

function handleStatus(room, status) {
  const g = room.game;
  clearTimers(room);
  const now = Date.now();
  if (status === 'continue') {
    const p = g.seats[g.toAct];
    const start = Math.max(now, room.readyAt || 0);
    room.turnFull = start + TURN_MS; // 이 차례의 원래 마감 (잠깐 끊겼다 돌아오면 이 시간으로 되돌림)
    // 자리비움: 끊긴 직후엔 돌아올 시간 10초, 이미 10초 넘게 비운 사람은 1.5초 만에 자동 체크/폴드 (게임은 그대로 진행)
    const ms = p && p.connected && p.sitOut ? 1500 : p && !p.connected ? (p.awaySince && now - p.awaySince > 10000 ? 1500 : Math.min(TURN_MS, 10000)) : TURN_MS; // 자리비움(직접·연속 시간 초과)은 1.5초 만에 자동 체크/폴드
    armTurn(room, start + ms);
  } else if (status === 'street') {
    holdBets(room, collectMs => {
      // 더 베팅할 사람이 없으면(올인) 남은 사람 카드를 모두 공개하고 보드를 진행
      const live = g.live();
      if (live.length > 1 && live.filter(p => !p.allIn).length <= 1) { if (!room.allinShow) room.revealAt = g.board.length; room.allinShow = true; } // 카드가 공개된 시점의 보드 장수
      broadcast(room);
      // 딜러가 칩을 다 모으고, 이전 보드 연출도 끝난 뒤에 다음 카드
      const t = Date.now();
      const wait = Math.max(collectMs || 1100, (room.readyAt || 0) - t + 500);
      room.timerKind = 'street';
      room.streetTimer = setTimeout(() => {
        const st = g.nextStreet();
        room.readyAt = Date.now() + (g.stage === 'flop' ? 3400 : g.stage === 'showdown' ? 0 : 2000);
        io.to(room.code).emit('street', { stage: g.stage, board: g.board });
        handleStatus(room, st);
      }, wait);
    });
  } else if (status === 'end') {
    holdBets(room, () => endHand(room));
  }
}

// 차례 타이머를 deadline에 맞춰 다시 걸고 알림
function armTurn(room, deadline) {
  const g = room.game, now = Date.now();
  clearTimeout(room.turnTimer);
  room.turnDeadline = deadline;
  room.timerKind = 'turn';
  room.turnTimer = setTimeout(() => {
    const cur = g.seats[g.toAct];
    if (!cur) return;
    // 접속해 있는데 두 번 연속 시간을 넘기면 자리비움 (다음 핸드부터 빠짐, '돌아오기'로 복귀)
    if (cur.connected) { cur.timeouts = (cur.timeouts || 0) + 1; if (cur.timeouts >= 2 && !cur.sitOut) { cur.sitOut = true; if (cur.id) io.to(cur.id).emit('notice', '두 번 연속 시간이 지나 자리비움으로 바꿨어요. 돌아오기를 누르면 다시 참여해요'); } }
    doAction(room, g.toAct, cur.bet >= g.currentBet ? 'check' : 'fold', undefined, true);
  }, Math.max(0, deadline - now));
  broadcast(room);
}

// 배드비트: 올인으로 카드가 공개된 그 순간(쇼다운 시점) 더 높았던 사람이 남은 보드 때문에 짐 → 그 사람이 딜러 손목을 응징
const WEAPONS = ['claw', 'dagger', 'sledge', 'wrench']; // 장도리·단검·오함마·몽키스패너
const BADBEAT_MS = 6000;
const RANKV = c => '23456789TJQKA'.indexOf(c[0]) + 2;
function bestOf(cards) { // 5~6장 중 최고 패
  if (cards.length === 5) return eval5(cards);
  let b = null; for (let i = 0; i < cards.length; i++) { const s = eval5(cards.filter((_, j) => j !== i)); if (!b || cmp(s, b) > 0) b = s; } return b;
}
function scoreAt(hole, board) {
  if (board.length >= 3) return bestOf([...hole, ...board]);
  const [a, b] = hole.map(RANKV).sort((x, y) => y - x); return [a === b ? 1 : 0, a, b]; // 프리플랍: 페어 > 높은 카드
}
function findBadBeat(g, revealAt) {
  const r = g.results; if (!r || g.board.length !== 5 || revealAt == null || revealAt >= 5) return null;
  const sd = Object.keys(r.reveal || {}).map(Number).filter(s => g.seats[s] && g.seats[s].hole.length === 2);
  if (sd.length < 2) return null;
  const b0 = g.board.slice(0, revealAt);
  const sc = sd.map(s => ({ s, v: scoreAt(g.seats[s].hole, b0) })).sort((a, b) => cmp(b.v, a.v));
  if (cmp(sc[0].v, sc[1].v) === 0) return null; // 공개 당시 비기고 있었으면 아님
  const leader = sc[0].s, main = r.pots.find(p => !p.returned) || r.pots[0];
  if (!main || main.winners.includes(leader)) return null;
  return { seat: leader, weapon: WEAPONS[Math.floor(Math.random() * WEAPONS.length)] };
}

function endHand(room) {
  const g = room.game, now = Date.now();
  histEnd(room);
  if (g.results) g.results.badbeat = findBadBeat(g, room.revealAt) || undefined;
  {
    room.readyAt = 0;
    const reveal = g.results && Object.keys(g.results.reveal || {}).length > 0;
    // 승자가 여럿이면(나눠 먹기·사이드팟 승자가 다름) 딜러가 한 명씩 1.6초 간격으로 밀어 주므로 그만큼 늦게 다음 판 (클라이언트 world.pushPot과 맞춤)
    const winners = new Set((g.results?.pots || []).flatMap(p => p.winners)).size;
    // (클라이언트: 팟 전달이 0.8+1.6×(승자-1)+2.9초에 끝나고 5.6초 전엔 수거를 시작하지 않음 → 승자 3명부터 늦어짐)
    const nextMs = (reveal ? NEXT_HAND_MS : NEXT_FOLD_MS) + Math.max(0, winners * 1600 - 3500) + (g.results?.badbeat ? BADBEAT_MS : 0); // 응징 연출 시간만큼 늦춤
    // 칩을 다 잃은 사람: 15초 동안 리바인 결정 대기
    const busted = room.tourney ? [] : g.players.filter(p => p.inHand && p.chips === 0).map(p => p.seat); // 토너먼트는 리바인 없음
    room.bust = busted.length ? { seats: new Set(busted), until: now + REBUY_MS } : null;
    room.nextAtNormal = now + nextMs; // 리바인 결정이 빨리 끝나도 결과·팟 전달·카드 수거 연출은 다 보여 줌
    room.nextAt = now + Math.max(nextMs, busted.length ? REBUY_MS : 0);
    // 토너먼트: 마지막 핸드가 끝나는 즉시 우승 확정 (예전엔 다음 핸드 시작 시점(14.5초 뒤)에야 확인)
    const alive = g.players.filter(p => p.chips > 0);
    if (room.tourney && room.tourney.started && alive.length === 1 && room.tourney.winner == null) {
      const t = room.tourney; t.winner = alive[0].seat; t.winnerName = alive[0].name; tRun(room, false);
      broadcast(room); io.to(room.code).emit('handEnd', g.results);
      setTimeout(() => io.to(room.code).emit('tourneyEnd', { seat: t.winner, name: t.winnerName }), 6000); // 팟 전달 연출을 본 뒤
      return;
    }
    if (room.pauseAfterHand) { room.pauseAfterHand = false; room.paused = true; tRun(room, false); io.to(room.code).emit('paused', { on: true }); }
    broadcast(room);
    io.to(room.code).emit('handEnd', g.results);
    if (!room.paused) scheduleNext(room);
  }
}

const REBUY_MS = 15000;
// 토너먼트: 지정한 시간(분)마다 블라인드 100/200 → 200/400 → … → 1000/2000(최대). 일시정지 시간은 빼고 계산
const T_MAX_LV = 9;
function tElapsed(room) { const t = room.tourney; return t ? t.elapsed + (t.since ? Date.now() - t.since : 0) : 0; }
function tLevel(room) { return Math.min(T_MAX_LV, Math.floor(tElapsed(room) / (room.tourney.min * 60000))); }
function tRun(room, on) { const t = room.tourney; if (!t) return; if (on && !t.since && t.started) t.since = Date.now(); if (!on && t.since) { t.elapsed += Date.now() - t.since; t.since = null; } }
function tInfo(room) {
  const t = room.tourney; if (!t) return null;
  const lv = tLevel(room), per = t.min * 60000;
  return { winner: t.winner != null ? t.winnerName : null, min: t.min, level: lv + 1, sb: (lv + 1) * 100, bb: (lv + 1) * 200, started: !!t.started, running: !!t.since,
    nextIn: lv >= T_MAX_LV ? null : Math.max(0, (lv + 1) * per - tElapsed(room)), next: lv >= T_MAX_LV ? null : [(lv + 2) * 100, (lv + 2) * 200] };
}
function scheduleNext(room) {
  clearTimeout(room.nextTimer);
  room.timerKind = 'next';
  room.nextTimer = setTimeout(() => { room.bust = null; startHand(room); }, Math.max(1500, (room.nextAt || 0) - Date.now()));
}
// 리바인 결정이 다 끝났으면 기다리지 않고 진행
function bustDecided(room, seat) {
  if (!room.bust) return;
  room.bust.seats.delete(seat);
  if (room.bust.seats.size === 0) {
    room.bust = null;
    const g = room.game;
    room.nextAt = Math.min(room.nextAt || 0, Math.max(Date.now() + 2500, room.nextAtNormal || 0)); // 예전엔 2.5초 뒤 바로 딜링 → 팟 전달·카드 수거 도중 새 카드가 나감
    if (!room.paused && g.stage === 'showdown') scheduleNext(room);
  }
}
// 정산용 장부: 토큰별 총 바이인·나갈 때 가져간 칩
function ledgerOf(room, token, name) {
  room.ledger = room.ledger || new Map();
  if (!room.ledger.has(token)) room.ledger.set(token, { name, buyin: 0, cashout: 0 });
  const L = room.ledger.get(token); if (name) L.name = name;
  return L;
}

function startHand(room) {
  const g = room.game;
  if (room.paused) return;
  if (g.stage !== 'waiting' && g.stage !== 'showdown') return;
  if (room.tourney) {
    const t = room.tourney; if (!t.started) { t.started = true; t.since = Date.now(); }
    const lv = tLevel(room); g.sb = (lv + 1) * 100; g.bb = (lv + 1) * 200;
  }
  const st = g.startHand();
  if (!st) {
    g.stage = 'waiting';
    const alive = g.players.filter(p => p.chips > 0);
    if (room.tourney && room.tourney.started && alive.length === 1 && room.tourney.winner == null) { room.tourney.winner = alive[0].seat; room.tourney.winnerName = alive[0].name; tRun(room, false); io.to(room.code).emit('tourneyEnd', { seat: alive[0].seat, name: alive[0].name }); }
    broadcast(room); return;
  }
  histStart(room);
  room.readyAt = Date.now() + dealMs(g.players.filter(p => p.inHand).length);
  room.allinShow = false; room.revealAt = null;
  io.to(room.code).emit('deal', { handNo: g.handNo, dealer: g.dealer });
  handleStatus(room, st);
}

// 한 번 시작한 방은 인원이 모자라 멈췄다가 다시 2명 이상이 되면 방장 없이도 이어서 진행
function resumeIfIdle(room) {
  const g = room.game;
  if (!room.autoRun || room.paused || g.stage !== 'waiting' || room.tourney?.winner != null) return;
  if (g.players.filter(q => q.chips > 0 && (g.dealAway || (q.connected && !q.sitOut))).length < 2) return;
  clearTimeout(room.nextTimer);
  room.nextTimer = setTimeout(() => startHand(room), 1500);
}

// ---------- 핸드 기록·통계 ----------
const HIST_MAX = 40;
function tokenOfSeat(room, seat) { for (const [t, s] of room.tokens) if (s === seat) return t; return null; }
function potNow(g) { return g.pot + g.players.reduce((a, p) => a + (p.bet || 0), 0); }
function histStart(room) {
  const g = room.game;
  room.cur = {
    no: g.handNo, t: Date.now(), sb: g.sb, bb: g.bb, dealer: g.dealer, sbSeat: g.sbSeat, bbSeat: g.bbSeat,
    players: g.players.filter(p => p.inHand).map(p => ({ seat: p.seat, name: p.name, token: tokenOfSeat(room, p.seat), stack: p.chips + p.bet, hole: [...p.hole] })),
    actions: [
      { st: 'preflop', seat: g.sbSeat, type: 'sb', amount: g.seats[g.sbSeat]?.bet || 0, pot: 0 },
      { st: 'preflop', seat: g.bbSeat, type: 'bb', amount: g.seats[g.bbSeat]?.bet || 0, pot: g.seats[g.sbSeat]?.bet || 0 },
    ],
    board: [], results: null, shown: {},
  };
}
function histAct(room, seat, pre, ev) {
  const c = room.cur; if (!c || c.no !== room.game.handNo) return;
  c.actions.push({ st: pre.stage, seat, type: ev.bet && ev.type === 'raise' ? 'bet' : ev.type, amount: ev.amount || 0, to: room.game.seats[seat]?.bet || 0, pot: pre.pot, toCall: pre.toCall, stack: pre.stack });
}
function histEnd(room) {
  const c = room.cur, g = room.game; if (!c || c.done) return;
  c.done = true; c.board = [...g.board];
  const r = g.results || { pots: [], reveal: {} };
  c.results = { pots: r.pots.map(p => ({ amount: p.amount, winners: p.winners, hand: p.hand || null })), reveal: Object.fromEntries(Object.entries(r.reveal || {}).map(([k, v]) => [k, { hole: v.hole, hand: v.hand }])) };
  c.players.forEach(p => {
    const q = g.seats[p.seat];
    const paid = c.actions.filter(a => a.seat === p.seat).reduce((a, x) => a + (x.amount || 0), 0);
    p.end = q && tokenOfSeat(room, p.seat) === p.token ? q.chips : p.stack - paid; // 핸드 도중 일어난 사람(폴드 후): 낸 칩만큼 잃음 (예전: 손익에서 빠지거나 새로 앉은 사람 칩으로 계산)
  });
  room.hist = room.hist || []; room.hist.push(c); if (room.hist.length > HIST_MAX) room.hist.shift();
  // 통계 (플레이어 토큰 기준, 이름은 최신으로)
  room.stats = room.stats || {};
  const won = new Set(c.results.pots.flatMap(p => p.winners));
  const sawSD = new Set(Object.keys(c.results.reveal).map(Number));
  // 레이즈 판정: 낼 금액(콜)보다 더 넣었을 때만 (예전: 남은 칩이 모자라 '콜 올인'한 것도 레이즈·3벳·공격으로 셈)
  const isRaise = a => a.type === 'raise' || a.type === 'bet' || (a.type === 'allin' && a.amount > (a.toCall || 0));
  const pfAll = c.actions.filter(a => a.st === 'preflop' && a.type !== 'sb' && a.type !== 'bb');
  for (const p of c.players) {
    if (!p.token) continue;
    const S = room.stats[p.token] ||= { name: p.name, hands: 0, vpip: 0, pfr: 0, threeBet: 0, threeBetOpp: 0, bets: 0, calls: 0, sawFlop: 0, wtsd: 0, wsd: 0, won: 0, net: 0 };
    S.name = p.name; S.hands++; S.threeBetOpp ||= 0;
    S.cbet ||= 0; S.cbetOpp ||= 0; S.f3b ||= 0; S.f3bOpp ||= 0; S.netBB ||= 0;
    const mine = c.actions.filter(a => a.seat === p.seat);
    const pf = mine.filter(a => a.st === 'preflop');
    if (pf.some(a => ['call', 'raise', 'allin'].includes(a.type) && a.amount > 0)) S.vpip++;
    if (pf.some(isRaise)) S.pfr++;
    // 3벳: 프리플랍 첫 레이즈(오픈)가 나온 뒤 내 첫 액션이 두 번째 레이즈 / 기회: 오픈 레이즈 뒤 내 차례가 왔을 때 (예전: 4벳도 3벳으로, 분모는 전체 핸드)
    let raises = 0, opp = false, did = false;
    for (const a of pfAll) {
      if (a.seat === p.seat && raises === 1 && !opp) { opp = true; did = isRaise(a); }
      if (isRaise(a)) raises++;
    }
    if (opp) { S.threeBetOpp++; if (did) S.threeBet++; }
    // 3벳에 폴드: 내가 오픈 레이즈했는데 다른 사람이 3벳 → 그 뒤 내 첫 액션이 폴드인 비율
    {
      let n = 0, opener = -1, after3 = false, done = false;
      for (const a of pfAll) {
        if (done) break;
        if (after3 && a.seat === p.seat) { S.f3bOpp++; if (a.type === 'fold') S.f3b++; done = true; break; }
        if (isRaise(a)) { n++; if (n === 1) opener = a.seat; else if (n === 2 && opener === p.seat && a.seat !== p.seat) after3 = true; }
      }
    }
    // C벳: 프리플랍 마지막 레이즈한 사람이 플랍에서 먼저 벳할 기회(앞사람 아무도 벳 안 함)에 벳한 비율
    {
      const raisers = pfAll.filter(isRaise), agg = raisers.length ? raisers[raisers.length - 1].seat : -1;
      if (agg === p.seat) {
        const flop = c.actions.filter(a => a.st === 'flop');
        const i = flop.findIndex(a => a.seat === p.seat);
        if (i >= 0 && !flop.slice(0, i).some(isRaise)) { S.cbetOpp++; if (isRaise(flop[i])) S.cbet++; }
      }
    }
    const post = mine.filter(a => a.st !== 'preflop');
    S.bets += post.filter(isRaise).length; S.calls += post.filter(a => a.type === 'call' || (a.type === 'allin' && !isRaise(a))).length;
    if (c.board.length >= 3 && !pf.some(a => a.type === 'fold')) S.sawFlop++;
    if (sawSD.has(p.seat)) { S.wtsd++; if (won.has(p.seat)) S.wsd++; }
    if (won.has(p.seat)) S.won++;
    S.net += p.end - p.stack; S.netBB += (p.end - p.stack) / (c.bb || 1);
  }
}
// 보는 사람 기준으로 거르기: 남의 홀카드는 공개된 것만
function histFor(room, token) {
  return (room.hist || []).map(h => ({ ...h, players: h.players.map(p => {
    const rv = h.results?.reveal?.[p.seat]?.hole, sh = h.shown[p.seat];
    const hole = p.token && p.token === token ? p.hole : (rv || sh || [null, null]);
    return { seat: p.seat, name: p.name, stack: p.stack, end: p.end, hole: hole.map((c, i) => c || (sh && sh[i]) || null), me: !!(p.token && p.token === token) };
  }) }));
}

function doAction(room, seat, type, amount, auto) {
  const g0 = room.game, p0 = g0.seats[seat];
  const pre = { stage: g0.stage, pot: potNow(g0), toCall: p0 ? Math.max(0, g0.currentBet - p0.bet) : 0, stack: p0 ? p0.chips : 0 };
  const r = room.game.act(seat, type, amount);
  if (!r.ok) return r;
  histAct(room, seat, pre, r.event);
  if (auto) r.event.auto = true; // 시간 초과로 대신 한 액션 (본인에게 알림)
  io.to(room.code).emit('act', r.event);
  handleStatus(room, r.status);
  return r;
}

io.on('connection', socket => {
  let room = null, seat = -1;
  // 이상한 입력(null·숫자 등)이나 핸들러 예외로 서버 전체가 죽지 않게: 인자는 항상 객체, 예외는 기록만
  const on0 = socket.on.bind(socket);
  socket.on = (ev, fn) => on0(ev, (arg, ...rest) => {
    try { fn(ev === 'disconnect' ? arg : (arg && typeof arg === 'object' ? arg : {}), ...rest); } catch (e) { console.error('handler error', ev, e); }
  });

  let token = '';
  // 방 입장(관전 상태로). 이미 앉아 있던 사람이면 자리 복귀
  function watch(r, tok) {
    token = String(tok || '').slice(0, 64);
    // 허가제: 방장·이미 허락받은 사람·앉아 있던 사람만 바로 입장, 나머지는 방장에게 입장 요청
    if (!OPEN_ROOMS && r.hostToken && token !== r.hostToken && !r.approved.has(token) && !r.tokens.has(token)) {
      const until = r.deniedUntil.get(token) || 0;
      if (until > Date.now()) { socket.emit('denied', { wait: Math.ceil((until - Date.now()) / 1000) }); return; } // 거절당한 사람은 1분간 다시 요청 못 함
      r.pending.set(socket.id, { token, name: '', admit: () => { r.pending.delete(socket.id); r.approved.add(token); watch(r, token); } });
      socket.emit('needKnock', { code: r.code });
      return;
    }
    r.pending.delete(socket.id);
    room = r;
    seat = r.tokens.has(token) ? r.tokens.get(token) : -1;
    const p = seat >= 0 ? r.game.seats[seat] : null;
    if (p) { p.connected = true; p.awaySince = 0; p.id = socket.id; } else seat = -1;
    if (p && r.game.toAct === seat && r.timerKind === 'turn' && (r.turnFull || 0) > r.turnDeadline) armTurn(r, r.turnFull);
    if (!r.hostToken) r.hostToken = token;
    r.sockets.set(socket.id, { seat, token });
    socket.join(r.code);
    socket.emit('joined', { code: r.code, seat });
    socket.emit('chatLog', r.chat || []);
    broadcast(r);
    if (token === r.hostToken) { clearTimeout(r.hostTimer); sendReqs(r); } // 방장 복귀: 넘기기 타이머 취소 (예전엔 남아 있어서 다시 나가면 15초가 아니라 남은 시간 만에 넘어감)
    if (p) resumeIfIdle(r);
  }

  socket.on('create', ({ token: tok, sb, bb, chips, mode, lvlMin } = {}) => {
    if (room) return;
    const tour = mode === 'tourney';
    if (tour) { sb = 100; bb = 200; }
    const bbv = clampInt(bb, 2, 1000000, 200);
    const r = {
      code: code4(),
      game: new Game({ sb: (() => { const v = clampInt(sb, 1, bbv, Math.floor(bbv / 2)); return v >= bbv ? Math.max(1, Math.floor(bbv / 2)) : v; })(), bb: bbv, startChips: clampInt(chips, bbv * 10, 100000000, 10000) }),
      sockets: new Map(), tokens: new Map(), hostToken: String(tok || '').slice(0, 64), approved: new Set(), pending: new Map(), deniedUntil: new Map(),
      tourney: tour ? { min: clampInt(lvlMin, 1, 120, 10), elapsed: 0, since: null, started: false } : null,
    };
    r.game.dealAway = tour; // 토너먼트: 자리 비운 사람도 블라인드를 내며 자동 체크/폴드 (안 그러면 칩이 묶여 우승자가 안 나오고 멈춤)
    rooms.set(r.code, r);
    watch(r, tok);
  });

  // 입장 요청 (이름과 함께) → 방장에게 알림
  socket.on('knock', ({ code, name } = {}) => {
    const r = rooms.get(String(code || '').toUpperCase()); if (!r) return socket.emit('noroom');
    const q = r.pending.get(socket.id); if (!q) return;
    q.name = String(name || '손님').slice(0, 12); q.at = Date.now();
    (r.names ||= new Map()).set(q.token, q.name);
    sendReqs(r);
  });
  // 방장: 허락 / 거절
  socket.on('admit', ({ sid, ok } = {}) => {
    if (!room || token !== room.hostToken) return;
    const q = room.pending.get(String(sid || '')); if (!q) return;
    if (ok) q.admit(); else { room.pending.delete(String(sid)); room.deniedUntil.set(q.token, Date.now() + 60000); io.to(String(sid)).emit('denied', { wait: 60 }); }
    sendReqs(room);
  });

  socket.on('watch', ({ code, token: tok } = {}) => {
    if (room) return;
    const r = rooms.get(String(code || '').toUpperCase());
    if (!r) return socket.emit('noroom');
    watch(r, tok);
  });

  // 원하는 자리에 앉기
  socket.on('sit', ({ seat: want, name, color, chips, avatar } = {}) => {
    if (!room || seat >= 0) return;
    const g = room.game;
    want = Number.isInteger(want) && want >= 0 && want <= 8 ? want : -1; // 범위 밖이면 거절 (예전엔 끝자리로 밀어넣음)
    if (want < 0) return socket.emit('err', '잘못된 자리');
    if (want < 0 || g.seats[want]) return socket.emit('err', '이미 누가 앉은 자리예요');
    if (room.tourney && room.tourney.started) return socket.emit('err', '토너먼트가 이미 시작돼서 관전만 할 수 있어요');
    seat = g.addPlayer(socket.id, String(name || '플레이어').slice(0, 12), want);
    g.seats[seat].color = String(color || '').slice(0, 9);
    g.seats[seat].avatar = /^[A-Za-z0-9_]{1,24}$/.test(avatar || '') ? avatar : '';
    g.seats[seat].chips = room.tourney ? g.startChips : clampInt(chips, g.bb * 10, 100000000, g.startChips); // 입장 칩 (토너먼트는 모두 같은 시작 칩)
    ledgerOf(room, token, g.seats[seat].name).buyin += g.seats[seat].chips;
    room.tokens.set(token, seat);
    (room.names ||= new Map()).set(token, g.seats[seat].name); // 일어난 뒤 채팅 이름 (예전: 방장이 일어나면 '관전자'로 나옴)
    room.sockets.set(socket.id, { seat, token });
    socket.emit('joined', { code: room.code, seat });
    broadcast(room);
    resumeIfIdle(room);
  });

  // 일어나기 (진행 중인 핸드에 참여 중이면 불가)
  socket.on('stand', () => {
    if (!room || seat < 0) return;
    const g = room.game, p = g.seats[seat];
    if (p && p.inHand && !p.folded && !['waiting', 'showdown'].includes(g.stage)) return socket.emit('err', '이번 핸드가 끝나면 일어날 수 있어요');
    ledgerOf(room, token).cashout += p ? p.chips : 0;
    bustDecided(room, seat);
    g.removePlayer(seat);
    room.tokens.delete(token);
    seat = -1;
    room.sockets.set(socket.id, { seat, token });
    socket.emit('joined', { code: room.code, seat });
    broadcast(room);
  });

  // 방장 일시정지: 진행 중인 판은 끝까지 하고 멈춤 / 재개
  socket.on('pause', ({ on } = {}) => {
    if (!room || token !== room.hostToken) return;
    const g = room.game, live = ['preflop', 'flop', 'turn', 'river'].includes(g.stage);
    if (on) {
      if (room.paused) return;
      if (live) room.pauseAfterHand = true;
      else { clearTimeout(room.nextTimer); room.paused = true; tRun(room, false); io.to(room.code).emit('paused', { on: true }); }
    } else {
      if (room.pauseAfterHand) room.pauseAfterHand = false;
      else if (room.paused) {
        room.paused = false; tRun(room, true);
        io.to(room.code).emit('paused', { on: false });
        if (g.stage === 'showdown') { room.nextAt = Math.max(room.nextAt || 0, Date.now() + 1500); scheduleNext(room); }
      }
    }
    broadcast(room);
  });

  // 방장 정산: 들어온 뒤 총 바이인 대비 손익
  socket.on('settle', () => {
    if (!room || token !== room.hostToken) return;
    if (!room.paused) return socket.emit('err', '일시정지한 뒤에 정산할 수 있어요');
    const g = room.game, live = ['preflop', 'flop', 'turn', 'river'].includes(g.stage);
    const rows = [];
    for (const [tok, L] of room.ledger || []) {
      const s0 = room.tokens.get(tok), p = s0 != null ? g.seats[s0] : null;
      const stack = p ? p.chips + (live && p.inHand ? p.contrib : 0) : 0;
      rows.push({ name: L.name, buyin: L.buyin, stack, cashout: L.cashout, net: stack + L.cashout - L.buyin, seated: !!p });
    }
    rows.sort((a, b) => b.net - a.net);
    io.to(room.code).emit('settlement', { rows, live });
  });

  socket.on('start', () => {
    if (!room || token !== room.hostToken) return;
    if (room.game.stage !== 'waiting') return; // 쇼다운 직후 start로 결과·팟 전달·리바인 시간을 건너뛰지 않게
    room.autoRun = true;
    startHand(room);
  });

  socket.on('action', ({ type, amount } = {}) => {
    if (!room || seat < 0) return;
    if (room.paused) return socket.emit('err', '일시정지 중이에요');
    if (Date.now() < (room.readyAt || 0) - 150) return socket.emit('err', '딜러가 카드를 돌리는 중');
    const r = doAction(room, seat, type, amount);
    if (!r.ok) socket.emit('err', r.error);
    else { const p = room.game.seats[seat]; if (p) p.timeouts = 0; }
  });
  // 자리비움 → 돌아오기
  socket.on('back', () => {
    if (!room || seat < 0) return;
    const p = room.game.seats[seat]; if (!p) return;
    p.sitOut = false; p.timeouts = 0; broadcast(room); resumeIfIdle(room);
  });
  socket.on('sitOut', () => {
    if (!room || seat < 0) return;
    const p = room.game.seats[seat]; if (!p) return;
    p.sitOut = true; broadcast(room);
  });

  // 핸드 기록·통계 요청
  socket.on('history', () => {
    if (!room) return;
    socket.emit('history', { hands: histFor(room, token), stats: Object.values(room.stats || {}), me: token ? (room.stats || {})[token]?.name : null });
  });
  // 채팅
  let lastChat = 0;
  socket.on('chat', ({ text } = {}) => {
    if (!room) return;
    const now = Date.now(); if (now - lastChat < 700) return; lastChat = now;
    const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (!t) return;
    const p = seat >= 0 ? room.game.seats[seat] : null;
    const m = { name: p ? p.name : (room.names?.get(token) || '관전자'), seat: p ? seat : -1, text: t, t: now };
    room.chat = room.chat || []; room.chat.push(m); if (room.chat.length > 60) room.chat.shift();
    io.to(room.code).emit('chat', m);
  });

  socket.on('gesture', ({ type, on } = {}) => {
    if (!room || seat < 0 || !GESTURES.has(type)) return;
    if (type === 'throw') { const now = Date.now(); if (now - (socket.lastThrow || 0) < 2000) return; socket.lastThrow = now; } // 투척 연타 방지
    socket.to(room.code).emit('gesture', { seat, type, on: !!on });
  });

  // 쇼다운 후: 원하는 카드 공개
  socket.on('show', ({ idx } = {}) => {
    const g = room?.game;
    if (!g || g.stage !== 'showdown' || !g.results) return;
    const p = g.seats[seat];
    if (!p || !p.inHand || p.hole.length !== 2) return;
    const want = [0, 1].filter(i => Array.isArray(idx) && idx.includes(i));
    if (!want.length) return;
    const cur = g.results.reveal[seat] || { hole: [null, null], hand: null };
    const hole = cur.hole ? [...cur.hole] : [null, null];
    want.forEach(i => (hole[i] = p.hole[i]));
    g.results.reveal[seat] = { ...cur, hole };
    io.to(room.code).emit('shown', { seat, hole });
    if (room.cur && room.cur.no === g.handNo) room.cur.shown[seat] = hole;
    broadcast(room);
  });
  // 승자 세리머니
  socket.on('ceremony', ({ type } = {}) => {
    const g = room?.game;
    if (!g || g.stage !== 'showdown' || !g.results || !CEREMONIES.has(type)) return;
    if (!g.results.pots.some(p => !(p.returned && g.results.pots.length > 1) && p.winners.includes(seat))) return;
    if (room.ceremonyDone?.[seat] === g.handNo) return;
    room.ceremonyDone = { ...(room.ceremonyDone || {}), [seat]: g.handNo };
    io.to(room.code).emit('ceremony', { seat, type });
  });

  let lastLook = 0;
  socket.on('look', ({ yaw, pitch } = {}) => {
    if (!room || seat < 0 || Date.now() - lastLook < 80) return;
    lastLook = Date.now();
    const c = v => Math.max(-1.5, Math.min(1.5, Number(v) || 0));
    socket.to(room.code).volatile.emit('look', { seat, yaw: c(yaw), pitch: c(pitch) });
  });

  // 리바인 (칩을 다 잃었을 때). decline: 이번엔 안 함 (관전하며 나중에 다시 가능)
  socket.on('rebuy', ({ chips, decline } = {}) => {
    if (!room || seat < 0) return;
    const g = room.game, p = g.seats[seat];
    if (!p || p.chips !== 0) return;
    if (room.tourney) return socket.emit('err', '토너먼트는 리바인이 없어요');
    if (p.inHand && !p.folded && ['preflop', 'flop', 'turn', 'river'].includes(g.stage)) return;
    if (decline) { bustDecided(room, seat); return broadcast(room); }
    p.chips = clampInt(chips, g.bb * 10, 100000000, g.startChips);
    ledgerOf(room, token, p.name).buyin += p.chips;
    bustDecided(room, seat);
    io.to(room.code).emit('rebought', { seat, chips: p.chips });
    broadcast(room);
    // 대기 중이던 게임 재개
    if (g.stage === 'waiting' && !room.paused && g.players.filter(q => q.chips > 0 && (g.dealAway || (q.connected && !q.sitOut))).length >= 2 && room.autoRun) startHand(room);
  });

  socket.on('disconnect', () => {
    for (const r of rooms.values()) if (r.pending.delete(socket.id)) sendReqs(r);
    if (!room) return;
    room.sockets.delete(socket.id);
    const g = room.game;
    const p = seat >= 0 ? g.seats[seat] : null;
    // 같은 사람이 다른 탭·기기로도 접속해 있으면 그쪽으로 넘기고 자리비움으로 바꾸지 않음 (예전: 두 번째 탭을 닫으면 첫 탭에서 플레이 중인데도 자리비움 → 다음 핸드부터 카드를 못 받음)
    const twin = p && p.id === socket.id ? [...room.sockets.entries()].find(([, c]) => c.token === token && c.seat === seat) : null;
    if (twin) p.id = twin[0];
    else if (p && p.id === socket.id) {
      // 자리비움: 자리와 칩은 그대로 두고 게임은 계속 (다음 핸드부터는 돌아올 때까지 빠짐)
      p.connected = false; p.awaySince = Date.now();
      if (g.toAct === seat && room.timerKind === 'turn') armTurn(room, Math.min(room.turnFull || Infinity, Math.max(Date.now(), room.readyAt || 0) + Math.min(TURN_MS, 10000)));
    }
    const r = room;
    // 방장이 15초 안에 돌아오지 않으면 접속 중인 다른 사람(앉은 사람 우선)에게 방장을 넘김
    if (token === r.hostToken) {
      const ht = token;
      clearTimeout(r.hostTimer);
      r.hostTimer = setTimeout(() => {
        if (r.hostToken !== ht || [...r.sockets.values()].some(c => c.token === ht)) return;
        const cand = [...r.sockets.values()].sort((a, b) => (b.seat >= 0) - (a.seat >= 0))[0];
        if (!cand) return;
        r.hostToken = cand.token; r.approved.add(ht);
        const nm = cand.seat >= 0 && g.seats[cand.seat] ? g.seats[cand.seat].name : '관전자';
        io.to(r.code).emit('notice', `방장이 나가서 ${nm}님이 방장이 됐어요`);
        broadcast(r); sendReqs(r);
      }, 15000);
    }
    if (r.sockets.size === 0) setTimeout(() => { if (r.sockets.size === 0) { clearTimers(r); rooms.delete(r.code); } }, 600000);
    broadcast(r);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`홀덤 서버: http://localhost:${PORT}`));

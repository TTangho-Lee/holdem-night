// 테스트용 봇: stdin으로 명령 (g peek / goff peek / a call / a raise 40 / look 0.5)
const { io } = require('socket.io-client');
const s = io('http://localhost:3000', { transports: ['websocket'] });
let sat = false;
s.on('connect', () => s.emit('watch', { code: process.argv[2], token: 'bot' + Math.random(), inv: process.env.INVITE }));
s.on('needKnock', () => s.emit('knock', { code: process.argv[2], name: '봇' + Math.floor(Math.random() * 100) })); // 허가제: 방장이 허락해야 들어옴
s.on('state', st => { if (!sat && st.you < 0) { sat = true; const seat = [1, 7, 2, 6, 0, 8, 3, 5, 4].find(i => !st.seats[i]); s.emit('sit', { seat, name: '봇' + seat, color: '#2f7d4a', chips: +process.argv[3] || 10000 }); } });
s.on('err', e => console.log('bot err', e));
require('readline').createInterface({ input: process.stdin }).on('line', l => {
  const [c, a, b] = l.trim().split(' ');
  if (c === 'g') s.emit('gesture', { type: a, on: true });
  if (c === 'goff') s.emit('gesture', { type: a, on: false });
  if (c === 'a') s.emit('action', { type: a, amount: +b || 0 });
  if (c === 'look') s.emit('look', { yaw: +a, pitch: +b || 0 });
});

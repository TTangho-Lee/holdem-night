// 내 차례 알림(client/js/turnalert.js) 시험 — 브라우저 없이 가짜 화면·진동·알림으로
// node test/turnalert.js
// - 차례가 오면 띵 소리와 진동, 남은 10초에 한 번 더 (짧은 차례는 바로 경고하지 않음)
// - 다른 창을 보고 있을 때만 탭 제목이 깜빡이고, 알림은 한 차례에 하나만
// - 진동·알림은 메뉴에서 끌 수 있고 이 기기에 기억됨, 안드로이드 앱은 앱 진동을 씀
const fs = require('fs');
const os = require('os');
const path = require('path');

let fails = 0, n = 0;
const ok = (c, msg) => { n++; if (c) console.log('  ✓ ' + msg); else { fails++; console.log('  ✗ ' + msg); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fakes({ coarse = true, hidden = false, focus = true, perm = 'granted', app = false, stored = {} } = {}) {
  const ev = {};
  const doc = { title: '홀덤 나잇', hidden, focus, hasFocus() { return this.focus; }, addEventListener(t, f) { (ev[t] ||= []).push(f); } };
  const vib = [], notes = [], sounds = [];
  const win = { matchMedia: () => ({ matches: coarse }), addEventListener(t, f) { (ev[t] ||= []).push(f); }, focus() {} };
  if (app) win.HoldemHaptics = { vibrate: (s) => vib.push('app:' + s) };
  const nav = { vibrate: (p) => vib.push(p) };
  function Notif(title, opt) { this.title = title; this.opt = opt; this.closed = false; notes.push(this); }
  Notif.permission = perm;
  Notif.requestPermission = async () => { if (Notif.permission === 'default') Notif.permission = 'granted'; return Notif.permission; };
  Notif.prototype.close = function () { this.closed = true; };
  const mem = { ...stored };
  const store = { get: (k) => (k in mem ? mem[k] : null), set: (k, v) => { mem[k] = v; } };
  const sfx = { turn: () => sounds.push('turn'), warn: () => sounds.push('warn') };
  const fire = (t) => (ev[t] || []).forEach((f) => f());
  return { doc, win, nav, Notif, store, sfx, vib, notes, sounds, mem, fire };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hn-turnalert-'));
  fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(__dirname, '../client/js/turnalert.js'), path.join(tmp, 'turnalert.js'));
  const { TurnAlert, WARN_MS } = await import(path.join(tmp, 'turnalert.js'));
  const make = (f) => new TurnAlert({ sfx: f.sfx, doc: f.doc, nav: f.nav, win: f.win, store: f.store, Notif: f.Notif });

  console.log('휴대폰 (게임 화면을 보는 중)');
  {
    const f = fakes({ coarse: true });
    const a = make(f);
    ok(a.canVibrate && !a.canNotify, '휴대폰: 진동 메뉴만 보이고 창 알림 메뉴는 없음');
    a.start({ leftMs: 30000 });
    ok(f.sounds.join() === 'turn' && JSON.stringify(f.vib) === '[[70,60,70]]', '차례가 오면 띵 소리 한 번과 진동');
    a.start({ leftMs: 30000 });
    ok(f.sounds.length === 1, '같은 차례에 두 번 울리지 않음');
    ok(!a.tick(WARN_MS + 500), '10초보다 많이 남으면 경고 없음');
    ok(a.tick(WARN_MS - 200) && f.sounds.join() === 'turn,warn' && JSON.stringify(f.vib[1]) === '[150,90,150]', '10초 아래로 내려가면 소리·진동 한 번 더');
    ok(!a.tick(5000) && f.sounds.length === 2, '경고는 한 차례에 한 번만');
    ok(f.doc.title === '홀덤 나잇' && f.notes.length === 0, '화면을 보고 있으면 제목 깜빡임·알림 없음');
    a.stop();
    a.start({ leftMs: 30000 });
    ok(a.tick(9000) && f.sounds.join() === 'turn,warn,turn,warn', '다음 차례에는 다시 울리고 다시 경고');
    a.stop();
    a.start({ leftMs: 8000 });
    ok(!a.tick(7800), '처음부터 시간이 짧은 차례는 바로 경고하지 않음');
    a.stop();
  }

  console.log('진동 끄기');
  {
    const f = fakes({ coarse: true });
    const a = make(f);
    a.setVibrate(false);
    ok(f.mem.hn_vib === '0', '끈 설정이 이 기기에 저장됨');
    a.start({ leftMs: 30000 }); a.tick(9000);
    ok(f.vib.length === 0 && f.sounds.length === 2, '진동을 끄면 소리만 남음');
    a.stop();
    const b = make(fakes({ coarse: true, stored: { hn_vib: '0' } }));
    ok(b.vib === false, '다시 열어도 꺼진 채로');
    const f2 = fakes({ coarse: true });
    const c = make(f2);
    c.setVibrate(true);
    ok(f2.vib.length === 1, '켤 때 짧게 한 번 떨려서 알려줌');
  }

  console.log('안드로이드 앱');
  {
    const f = fakes({ coarse: true, app: true });
    const a = make(f);
    a.start({ leftMs: 30000 }); a.tick(9000);
    ok(f.vib.join('|') === 'app:70,60,70|app:150,90,150', '앱 진동 기능으로 같은 패턴을 보냄');
    a.stop();
    const g = fakes({ coarse: false, perm: 'default' });
    delete g.nav.vibrate;
    const b = make(g);
    b.start({ leftMs: 30000 });
    ok(!b.canVibrate && g.sounds.length === 1, '진동이 안 되는 기기는 조용히 소리만');
    b.stop();
  }

  console.log('PC (다른 창을 보는 중)');
  {
    const f = fakes({ coarse: false, focus: false, perm: 'granted' });
    const a = make(f);
    ok(!a.canVibrate && a.canNotify && a.notify, 'PC: 진동 메뉴 없음, 이미 허락된 알림은 켜짐 (데스크톱 앱)');
    a.start({ leftMs: 30000, body: '콜 200 · 팟 300' });
    ok(f.doc.title === '🔔 내 차례예요!', '다른 창이면 탭 제목이 바뀜');
    await wait(950);
    ok(f.doc.title === '홀덤 나잇', '조금 뒤 원래 제목으로 → 깜빡임');
    ok(f.notes.length === 1 && f.notes[0].opt.body === '콜 200 · 팟 300' && f.notes[0].opt.silent, '알림 하나 (소리는 게임이 냄)');
    f.fire('blur'); await wait(10);
    a.away();
    ok(f.notes.length === 1, '같은 차례에 알림이 또 뜨지 않음');
    a.tick(9000);
    await wait(950);
    ok(a.text === '⏰ 10초 남았어요!' && [f.doc.title, a.text].includes('⏰ 10초 남았어요!'), '10초 아래면 깜빡이는 글이 경고로 바뀜');
    f.doc.focus = true; f.fire('focus');
    ok(f.doc.title === '홀덤 나잇' && f.notes[0].closed && !a.blinkTimer, '게임 창으로 돌아오면 제목이 돌아오고 알림이 닫힘');
    f.doc.focus = false; f.fire('blur'); await wait(10);
    ok(f.notes.length === 1, '다시 다른 창으로 가도 알림은 한 차례에 하나');
    a.stop();
    ok(f.doc.title === '홀덤 나잇' && !a.blinkTimer, '차례가 끝나면 깜빡임이 멈춤');
    a.start({ leftMs: 30000 });
    ok(f.notes.length === 2, '다음 차례에는 다시 알림 하나');
    a.stop();
    await wait(950);
    ok(f.doc.title === '홀덤 나잇', '끝난 뒤 제목이 바뀌지 않음');
  }

  console.log('PC 알림 켜기·끄기');
  {
    const f = fakes({ coarse: false, focus: false, perm: 'default' });
    const a = make(f);
    ok(!a.notify, '허락받지 않은 브라우저는 알림이 꺼진 채로 시작 (갑자기 묻지 않음)');
    a.start({ leftMs: 30000 });
    ok(f.notes.length === 0 && f.doc.title === '🔔 내 차례예요!', '알림이 꺼져 있어도 제목은 깜빡임');
    a.stop();
    ok(await a.setNotify(true) && f.mem.hn_notify === '1', '메뉴에서 켜면 그때 허락을 묻고 켜짐');
    a.start({ leftMs: 30000 });
    ok(f.notes.length === 1, '켠 뒤에는 알림이 뜸');
    a.stop();
    await a.setNotify(false);
    a.start({ leftMs: 30000 });
    ok(f.notes.length === 1 && f.mem.hn_notify === '0', '끄면 알림 없음, 저장됨');
    a.stop();
    const g = fakes({ coarse: false, perm: 'denied' });
    const b = make(g);
    ok(!(await b.setNotify(true)), '브라우저가 막아 두면 켜지지 않음');
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? `\n✗ ${fails}/${n} 실패` : `\n✓ 내 차례 알림 ${n}개 모두 통과`);
  process.exit(fails ? 1 : 0);
})();

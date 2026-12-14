// 내 차례 알림: 띵 소리·진동, 다른 창을 보고 있을 때 탭 제목 깜빡임과 알림 하나, 남은 시간 10초 경고
// 소리는 메뉴의 소리 켜기·끄기(sfx 를 통째로 끔)를 그대로 따름. 진동·알림은 메뉴에서 따로 켜고 끔 (이 기기에 저장)
// 화면에서 떼어 시험할 수 있게 document·navigator·Notification 을 넘겨받음 (test/turnalert.js)

export const WARN_MS = 10000;       // 남은 시간이 이보다 적으면 경고 (타이머 바가 빨개짐)
const WARN_MIN_START = WARN_MS + 2000; // 처음부터 시간이 짧은 차례(끊겼다 돌아온 사람 등)는 시작하자마자 경고하지 않음
const BLINK_MS = 900;

export class TurnAlert {
  constructor({ sfx, doc = globalThis.document, nav = globalThis.navigator, win = globalThis.window, store = null, Notif = globalThis.Notification } = {}) {
    this.sfx = sfx; this.doc = doc; this.nav = nav; this.win = win; this.store = store; this.Notif = Notif;
    this.active = false; this.warned = false; this.startLeft = 0; this.notified = false;
    this.blinkTimer = null; this.baseTitle = null; this.note = null; this.text = '';
    const coarse = !!win?.matchMedia?.('(pointer: coarse)')?.matches;
    this.app = typeof win?.HoldemHaptics?.vibrate === 'function' ? win.HoldemHaptics : null; // 안드로이드 참가 앱: 앱이 직접 진동
    this.canVibrate = !!this.app || (typeof nav?.vibrate === 'function' && coarse); // PC 브라우저에도 함수는 있지만 아무 일도 안 함 → 휴대폰만 메뉴에 보임
    this.canNotify = typeof Notif === 'function' && !coarse; // 휴대폰은 창을 나란히 보지 않음 (앱 WebView 는 알림 자체가 없음)
    const v = store?.get('hn_vib'), n = store?.get('hn_notify');
    this.vib = v == null ? true : v === '1';
    this.notify = this.canNotify && (n == null ? Notif.permission === 'granted' : n === '1' && Notif.permission === 'granted');
    if (doc) {
      const back = () => { if (this.looking()) this.quiet(); else if (this.active) this.away(); };
      doc.addEventListener?.('visibilitychange', back);
      win?.addEventListener?.('focus', back);
      win?.addEventListener?.('blur', () => setTimeout(back, 0));
    }
  }

  // 게임 화면을 보고 있는지 (다른 탭·다른 창·최소화면 아님)
  looking() { const d = this.doc; return !!d && !d.hidden && (typeof d.hasFocus !== 'function' || d.hasFocus()); }

  buzz(pattern) {
    if (!this.vib || !this.canVibrate) return;
    try { if (this.app) this.app.vibrate([].concat(pattern).join(',')); else this.nav.vibrate(pattern); } catch (e) {}
  }

  setVibrate(on) { this.vib = !!on; this.store?.set('hn_vib', on ? '1' : '0'); if (on) this.buzz(60); }

  // 알림 켜기: 브라우저는 처음 한 번 허락을 물어봄 (메뉴를 눌렀을 때만, 게임 중에 갑자기 묻지 않음)
  async setNotify(on) {
    if (!this.canNotify) return false;
    if (on && this.Notif.permission !== 'granted') {
      try { await this.Notif.requestPermission(); } catch (e) {}
    }
    this.notify = !!on && this.Notif.permission === 'granted';
    this.store?.set('hn_notify', this.notify ? '1' : '0');
    return this.notify;
  }

  // 내 차례 시작 (딜링 연출이 끝나 버튼을 누를 수 있게 된 순간)
  start({ leftMs = 30000, body = '' } = {}) {
    if (this.active) return;
    this.active = true; this.warned = false; this.notified = false; this.startLeft = leftMs; this.body = body;
    this.sfx?.turn?.();
    this.buzz([70, 60, 70]);
    if (!this.looking()) this.away();
  }

  // 남은 시간 (0.2초마다)
  tick(leftMs) {
    if (!this.active || this.warned || leftMs > WARN_MS || this.startLeft <= WARN_MIN_START) return false;
    this.warned = true;
    this.sfx?.warn?.();
    this.buzz([150, 90, 150]);
    if (this.blinkTimer) this.text = '⏰ 10초 남았어요!';
    return true;
  }

  // 차례가 끝남 (액션했거나 시간이 지났거나 판이 끝남)
  stop() {
    if (!this.active && !this.blinkTimer && !this.note) return;
    this.active = false;
    this.quiet();
  }

  // 다른 창을 보는 중: 탭 제목을 깜빡이고, 이번 차례에 알림을 한 번만 띄움
  away() {
    if (!this.active || !this.doc) return;
    this.text = this.warned ? '⏰ 10초 남았어요!' : '🔔 내 차례예요!';
    if (!this.blinkTimer) {
      this.baseTitle = this.doc.title;
      let on = false;
      const flip = () => { on = !on; this.doc.title = on ? this.text : this.baseTitle; };
      flip();
      this.blinkTimer = setInterval(flip, BLINK_MS);
    }
    if (this.notify && !this.notified && this.Notif?.permission === 'granted') {
      this.notified = true;
      try {
        const n = new this.Notif('홀덤 나잇 · 내 차례예요', { body: this.body || '눌러서 게임으로 돌아가기', tag: 'hn-turn', silent: true });
        n.onclick = () => { try { this.win?.focus?.(); } catch (e) {} n.close(); };
        this.note = n;
      } catch (e) {}
    }
  }

  // 게임 화면으로 돌아오거나 차례가 끝나면 깜빡임·알림을 정리
  quiet() {
    if (this.blinkTimer) { clearInterval(this.blinkTimer); this.blinkTimer = null; if (this.baseTitle != null) this.doc.title = this.baseTitle; }
    if (this.note) { try { this.note.close(); } catch (e) {} this.note = null; }
  }
}

// 예약 액션 ('체크 or 폴드' · '콜 N' · '아무거나 콜'): 누른 그 판, 그 베팅 라운드(프리플랍·플랍·턴·리버)에서만 한 번 쓰임
// 예전 문제: 예약을 켠 채 내 차례에 직접 액션하거나, 예약이 실행되기 전에 라운드가 넘어가면 예약이 지워지지 않고 남아
// 다음 라운드(턴·리버)나 다음 판에서 내 차례가 오자마자 저절로 체크·폴드·콜이 나갔음
// 화면(DOM)과 떨어진 순수 계산이라 node 테스트(test/clean-reset.js)에서도 그대로 씀

// 지금 베팅 라운드를 가리키는 열쇠 (판 번호 + 거리)
export function roundKey(st) { return st && st.handNo != null && st.stage ? `${st.handNo}:${st.stage}` : ''; }

export class PreAction {
  constructor() { this.p = null; this.amt = 0; this.key = ''; }
  get on() { return this.p; }
  // 예약 켜기·끄기 (같은 걸 다시 누르면 끔은 화면 쪽에서). toCall: 지금 낼 금액 (콜 N 예약은 금액이 바뀌면 취소)
  set(p, st, toCall = 0) {
    if (!p || !roundKey(st)) return this.clear();
    this.p = p; this.amt = p === 'call' ? toCall : 0; this.key = roundKey(st);
  }
  clear() { this.p = null; this.amt = 0; this.key = ''; }
  // 상태가 올 때마다: 다른 판·다른 라운드로 넘어갔거나, 판에서 빠졌거나, 콜 금액이 바뀌었으면 예약 취소. 남아 있으면 true
  sync(st, { inHand = true, toCall = 0, allinCall = false } = {}) {
    if (!this.p) return false;
    if (!inHand || this.key !== roundKey(st)) { this.clear(); return false; }
    if (this.p === 'call' && toCall !== this.amt) { this.clear(); return false; }
    if (this.p === 'any' && allinCall) { this.clear(); return false; } // 콜이 곧 올인이면 보이지 않는 예약으로 전 재산을 걸지 않게
    return true;
  }
  // 내 차례에 실행할 액션 (없으면 null). 같은 판·같은 라운드일 때만, 한 번 꺼내면 예약은 사라짐
  take(st, toCall) {
    const p = this.p, amt = this.amt, ok = p && this.key === roundKey(st);
    this.clear();
    if (!ok) return null;
    if (p === 'cof') return { type: toCall > 0 ? 'fold' : 'check' };
    if (p === 'call' && toCall !== amt) return null;
    return { type: toCall > 0 ? 'call' : 'check' };
  }
}

// 서버로 보내는 액션에 지금 판·라운드를 붙임 (서버가 이미 지난 라운드에 보낸 액션을 다음 라운드에 쓰지 않게)
export function stamp(a, st) { return st ? { ...a, hand: st.handNo, stage: st.stage } : a; }

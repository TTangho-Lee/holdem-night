// 요청 빈도 제한 (서버 메모리만 사용, 외부 패키지 없음)

// 정해진 시간 창 안에서 키(IP 등)마다 최대 횟수까지만 허용
class WindowLimiter {
  constructor(max, windowMs) {
    this.max = max; this.windowMs = windowMs; this.hits = new Map();
  }
  // 허용이면 true. 허용될 때만 횟수를 셈
  take(key) {
    const now = Date.now();
    let h = this.hits.get(key);
    if (!h || now >= h.reset) { h = { n: 0, reset: now + this.windowMs }; this.hits.set(key, h); }
    if (h.n >= this.max) return false;
    h.n++;
    return true;
  }
  sweep() { const now = Date.now(); for (const [k, h] of this.hits) if (now >= h.reset) this.hits.delete(k); }
}

// 소켓 하나의 이벤트 빈도 제한: capacity만큼 몰아서 보낼 수 있고 초당 perSec개씩 다시 참
class TokenBucket {
  constructor(capacity, perSec) {
    this.capacity = capacity; this.perSec = perSec; this.tokens = capacity; this.last = Date.now();
  }
  take(n = 1) {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.perSec);
    this.last = now;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

// 동시에 열린 개수 세기 (IP별 동시 접속 수)
class Counter {
  constructor() { this.m = new Map(); }
  get(k) { return this.m.get(k) || 0; }
  inc(k) { this.m.set(k, this.get(k) + 1); }
  dec(k) { const v = this.get(k) - 1; if (v > 0) this.m.set(k, v); else this.m.delete(k); }
}

module.exports = { WindowLimiter, TokenBucket, Counter };

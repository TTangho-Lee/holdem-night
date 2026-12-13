// 입력 검증·토큰·접속 출처 확인
const crypto = require('crypto');
const net = require('net');

// 플레이어 토큰: 브라우저가 보낸 값은 형식이 맞을 때만 그대로 쓰고, 아니면 서버가 새로 발급
// (예전 브라우저가 만든 18~20자 영숫자 토큰도 통과 → 기존 사용자 자리 복귀 유지)
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
function isValidToken(t) { return typeof t === 'string' && TOKEN_RE.test(t); }
function newToken() { return crypto.randomBytes(24).toString('base64url'); } // 32자

// 이름: 제어 문자·줄바꿈 제거, 앞뒤 공백 정리, 최대 길이
function cleanName(v, fallback, max = 12) {
  const s = String(v ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, max).join('') || fallback;
}
// 옷 색: #rrggbb 만 허용 (다른 사람 화면의 3D 재질·캔버스에 그대로 들어감)
function cleanColor(v) { return /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : ''; }

// 카메라로 만든 캐릭터 값: { s 피부, h 머리, t 옷 (#rrggbb, 모르면 ''), l 머리 길이 0~2 }. 그 밖의 것은 버림 (사진·얼굴 점은 받지 않음)
function cleanMade(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  const c = v => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '');
  const s = c(m.s); if (!s) return null;
  return { s, h: c(m.h), t: c(m.t), l: Number.isInteger(m.l) && m.l >= 0 && m.l <= 2 ? m.l : 1 };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 루프백·사설망 주소: 이 주소에서 온 연결이면 앞단 프록시(cloudflared, Render 등)가 붙여 준 실제 IP 헤더를 믿음
function isLocalAddr(a) {
  a = String(a || '').replace(/^::ffff:/, '');
  if (a === '::1' || a.startsWith('127.')) return true;
  if (net.isIPv4(a)) {
    const [x, y] = a.split('.').map(Number);
    return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254);
  }
  return /^f[cd]/i.test(a) || /^fe80:/i.test(a);
}

// trustProxy: 'auto'(루프백·사설망에서 온 연결만) | true | false
function clientIp(remote, headers, trustProxy = 'auto') {
  const addr = String(remote || '').replace(/^::ffff:/, '');
  const trust = trustProxy === true || (trustProxy === 'auto' && isLocalAddr(addr));
  if (trust) {
    const f = headers['cf-connecting-ip'] || String(headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (f) return String(f).slice(0, 64);
  }
  return addr || 'unknown';
}

// 접속 출처(Origin) 확인. Origin이 없으면(봇·네이티브 앱의 비브라우저 연결) 허용,
// 있으면 같은 사이트이거나 허용 목록(HN_ALLOWED_ORIGINS)에 있어야 함
function originAllowed(headers, allowList) {
  const origin = headers.origin;
  if (!origin) return true;
  if (allowList.includes('*')) return true;
  if (allowList.includes(origin)) return true;
  let host;
  try { host = new URL(origin).host; } catch (e) { return false; }
  const same = [headers.host, headers['x-forwarded-host']].filter(Boolean).flatMap(h => String(h).split(',').map(x => x.trim()));
  return same.includes(host);
}

module.exports = { isValidToken, newToken, cleanName, cleanColor, cleanMade, escapeHtml, isLocalAddr, clientIp, originAllowed };

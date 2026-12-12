// 초대 토큰 (배포계획서 3.3·4장)
// - 방마다 하나. 여러 명이 같은 링크를 써도 됨 (일회용 아님)
// - 유효기간: 세션이 끝날 때까지 (방장이 끄거나 새로 만들거나, 게임을 끝내거나, 서버가 재시작되면 무효)
// - 서버에는 원문 대신 sha256 해시만 둠. 원문은 만들 때 방장에게 한 번만 보냄
// - 플레이어 토큰(누구인지)과 따로: 초대 토큰은 "이 방에 입장 요청을 보낼 수 있다"는 권한일 뿐, 입장은 여전히 방장 허락
const crypto = require('crypto');

const INVITE_RE = /^[A-Za-z0-9_-]{43}$/; // 32바이트 base64url
function isInviteFormat(t) { return typeof t === 'string' && INVITE_RE.test(t); }
function hashInvite(t) { return crypto.createHash('sha256').update(t, 'utf8').digest(); }

// 새 초대 만들기. 돌려준 token(원문)은 방장에게 보내고 버림
function issueInvite(prevGen = 0) {
  const token = crypto.randomBytes(32).toString('base64url');
  return {
    token,
    invite: {
      hash: hashInvite(token),
      id: crypto.randomBytes(6).toString('base64url'), // 방장 화면이 저장해 둔 링크가 지금 것인지 맞춰 보는 번호 (토큰과 무관)
      gen: prevGen + 1,
      createdAt: Date.now(),
      revokedAt: null,
    },
  };
}

// 결과: 'ok' | 'missing'(토큰 없음) | 'bad'(틀림·형식 오류) | 'revoked'(방장이 끔)
function checkInvite(invite, token) {
  if (token == null || token === '') return 'missing';
  if (!isInviteFormat(token)) return 'bad';
  if (!invite || invite.revokedAt) return 'revoked';
  const h = hashInvite(token);
  return h.length === invite.hash.length && crypto.timingSafeEqual(h, invite.hash) ? 'ok' : 'bad';
}

module.exports = { isInviteFormat, issueInvite, checkInvite };

// 서버와 화면(웹·앱)이 주고받는 이벤트 규격 번호.
// 이벤트 이름·내용을 서로 맞지 않게 바꾸면 이 숫자를 올리고 client/js/version.js 의 PROTOCOL 도 같이 올림 (test/invite.js 가 확인)
// 1: 초대 링크 이전 (번호를 보내지 않음)
// 2: 초대 토큰·참가 전 확인(peek)·초대 끄기·새로 만들기·게임 끝내기
const PROTOCOL = 2;
const APP_VERSION = require('../package.json').version;
module.exports = { PROTOCOL, APP_VERSION };

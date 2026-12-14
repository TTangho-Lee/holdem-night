// 안드로이드 브라우저(크롬·삼성 인터넷·카톡 안 브라우저)에서 초대 링크를 열었을 때 홀덤 나잇 앱으로 넘기기
// - 방장 주소(무료 터널)가 매번 바뀌어 "링크를 누르면 바로 앱" (인증된 앱 링크)은 못 만듦. 카톡은 링크를 늘 자기 브라우저로 엶
// - 그래서 게임 화면이 intent:// 주소로 앱을 부름. 앱이 없으면 브라우저가 이 화면(#noapp)으로 돌아옴
// - 처음엔 참가 전 확인 창의 "앱으로 열기" 버튼으로. 한 번 앱으로 넘어간 브라우저는 다음 초대 링크부터 저절로 넘김
export const APP_PACKAGE = 'com.holdemnight.app';
const HAS_APP = 'hn_hasApp';
const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };

// 안드로이드 브라우저인지 (앱 안 화면은 주소 뒤에 HoldemNightApp/ 가 붙음 → 제외)
export const isAndroidBrowser = (ua = navigator.userAgent) => /Android/i.test(ua) && !/HoldemNightApp\//.test(ua);

// link: 초대 링크 전체 (토큰 포함), fallback: 앱이 없을 때 돌아올 주소
export function appIntent(link, fallback) {
  return `intent://open?u=${encodeURIComponent(link)}#Intent;scheme=holdemnight;package=${APP_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

export function openInApp(link, { auto = false } = {}) {
  if (!auto) ls.set(HAS_APP, '1'); // 직접 누른 사람은 앱이 있다고 봄 → 다음부터 저절로
  location.href = appIntent(link, location.origin + location.pathname + location.search + '#noapp');
}
export const autoOpen = () => ls.get(HAS_APP) === '1';
// 앱이 없어서 돌아왔음 → 저절로 넘기기를 끔 (버튼은 그대로 있어 다시 누를 수 있음)
export function appMissing() { ls.del(HAS_APP); }

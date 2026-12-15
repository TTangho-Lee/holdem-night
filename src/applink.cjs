// PC 앱이 받는 앱 주소: holdemnight://open?u=<링크>
// 고정 링크 페이지(pages/go.js)의 "PC 앱으로 열기"가 이 주소로 PC 앱을 부름 (안드로이드 앱과 같은 모양).
// 윈도는 앱을 켤 때 인자(argv)로, 이미 켜져 있으면 second-instance 의 인자로 오고, 맥은 open-url 로 옴.
// 여기서는 모양만 보고 안의 링크를 꺼냄. 어느 서버로 갈지는 로비 화면이 알림판을 읽고 invite.js 규칙으로 다시 검사함
'use strict';

const APP_SCHEME = 'holdemnight';
const MAX = 2000;

// holdemnight://open?u=… 에서 링크를 꺼냄. 앱 주소가 아니거나 안의 링크가 https:// · http:// 가 아니면 ''
function fromAppLink(s) {
  if (typeof s !== 'string' || !s || s.length > MAX * 3) return '';
  let u;
  try { u = new URL(s.trim()); } catch (e) { return ''; }
  if (u.protocol !== APP_SCHEME + ':' || u.hostname.toLowerCase() !== 'open') return '';
  const link = (u.searchParams.get('u') || '').trim();
  if (!link || link.length > MAX || /[\s<>"'`\\]/.test(link)) return '';
  if (!/^https?:\/\/[^/?#\s]+/i.test(link)) return '';
  try { new URL(link); } catch (e) { return ''; }
  return link;
}

// 프로그램 인자 중 앱 주소 (윈도에서 링크로 앱을 켜거나, 켜져 있는 앱에 링크가 올 때)
function appLinkFromArgs(argv) {
  if (!Array.isArray(argv)) return '';
  for (const a of argv) {
    if (typeof a === 'string' && a.slice(0, APP_SCHEME.length + 3).toLowerCase() === APP_SCHEME + '://') {
      const l = fromAppLink(a);
      if (l) return l;
    }
  }
  return '';
}

module.exports = { APP_SCHEME, fromAppLink, appLinkFromArgs };

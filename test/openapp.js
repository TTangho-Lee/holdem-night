// 안드로이드 브라우저에서 초대 링크를 홀덤 나잇 앱으로 넘기는 주소 테스트 (브라우저 없이)
// node test/openapp.js
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };

(async () => {
  globalThis.navigator = { userAgent: '' };
  const { isAndroidBrowser, appIntent, APP_PACKAGE } = await import('../client/js/openapp.js');
  const CHROME = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  ok(isAndroidBrowser(CHROME), '안드로이드 크롬: 앱으로 넘길 수 있음');
  ok(isAndroidBrowser(CHROME + ' KAKAOTALK 10.8.0'), '카톡 안 브라우저도');
  ok(!isAndroidBrowser(CHROME + ' HoldemNightApp/1.2.0'), '이미 앱 안이면 넘기지 않음');
  ok(!isAndroidBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36'), 'PC 브라우저는 넘기지 않음');
  ok(!isAndroidBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'), '아이폰은 넘기지 않음 (앱 없음)');

  const link = 'https://abc-def.trycloudflare.com/r/AB12#v=1&token=xyz&k=1';
  const it = appIntent(link, 'https://abc-def.trycloudflare.com/r/AB12#noapp');
  const m = it.match(/^intent:\/\/open\?u=([^#;]+)#Intent;scheme=holdemnight;package=([^;]+);S\.browser_fallback_url=([^;]+);end$/);
  ok(!!m, 'intent 주소 모양이 맞음');
  ok(m && decodeURIComponent(m[1]) === link, '초대 링크 전체(# 뒤 토큰 포함)가 그대로 들어감');
  ok(m && m[2] === APP_PACKAGE && APP_PACKAGE === 'com.holdemnight.app', '앱 패키지 이름이 안드로이드 앱과 같음');
  ok(m && !/[#;&]/.test(m[1]) && !/[#;&]/.test(m[3]), '# ; & 가 이스케이프되어 intent 구문을 깨지 않음');
  ok(m && decodeURIComponent(m[3]).endsWith('#noapp'), '앱이 없으면 #noapp 으로 돌아옴');

  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();

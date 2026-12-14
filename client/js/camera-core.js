// 쓸 카메라 고르기 (계산만: 브라우저 없이 테스트할 수 있게 따로 둠)
// 윈도의 "휴대폰을 카메라로 쓰기"(휴대폰과 연결), DroidCam·Camo·OBS 같은 가상 카메라, 얼굴 인식용 적외선(IR) 카메라,
// 휴대폰 후면 카메라는 웹캠 대신 잡히면 안 되는 카메라라 뒤로 미룸. 사용자가 직접 고른 카메라가 있으면 늘 그게 먼저

// 피할 카메라 이름 (대소문자 무시)
const AVOID = [
  /virtual|가상/i, /phone|휴대폰|핸드폰|스마트폰/i, /iphone|ipad|galaxy|pixel\s?\d|xiaomi|redmi/i,
  /droidcam|iriun|\bcamo\b|epoccam|ivcam|obs|snap camera|xsplit|manycam|broadcast|\bndi\b|splitcam|youcam|mmhmm|continuity|connected camera|link to windows/i,
];
const IR = /\bir\b|infrared|적외선/i;
const BACK = /\bback\b|rear|후면|environment/i;
// 웹캠다운 이름 (같은 조건이면 이쪽)
const GOOD = /integrated|built-?in|internal|facetime|webcam|웹캠|\busb\b|hd (?:user facing|camera)|logi|brio|c9[0-9]{2}|razer|elgato|anker|내장|front|전면|user facing/i;

// 점수: 높을수록 먼저. 0 미만은 "웹캠이 아닌 것 같음"
export function camScore(label = '') {
  const s = String(label);
  let n = 0;
  if (AVOID.some(r => r.test(s))) n -= 10;
  if (IR.test(s)) n -= 8;
  if (BACK.test(s)) n -= 5;
  if (GOOD.test(s)) n += 2;
  return n;
}
export const looksLikeWebcam = label => camScore(label) >= 0;

// devs: [{ deviceId, label }], saved: { id, label } | null
// 순서: 고른 카메라(같은 id, 없으면 같은 이름) → 점수 높은 순 (같으면 운영체제가 준 순서)
export function rankCameras(devs = [], saved = null) {
  const list = devs.filter(d => d && d.deviceId).map((d, i) => ({ d, i, s: camScore(d.label) }));
  const mine = saved && (list.find(x => saved.id && x.d.deviceId === saved.id) || list.find(x => saved.label && x.d.label === saved.label));
  list.sort((a, b) => (b === mine) - (a === mine) || b.s - a.s || a.i - b.i);
  return list.map(x => x.d);
}

// 지금 켠 카메라(cur)를 더 나은 카메라로 바꿔야 하나: 사용자가 고른 게 없고, 지금 것이 웹캠이 아닌 것 같고, 웹캠 같은 다른 카메라가 있을 때만
// (휴대폰 브라우저에서 전면 카메라를 켠 경우처럼 문제없을 때는 건드리지 않음)
export function betterCamera(devs = [], curId = '', saved = null) {
  const ranked = rankCameras(devs, saved);
  if (!ranked.length) return null;
  const top = ranked[0], cur = devs.find(d => d.deviceId === curId);
  if (!cur || top.deviceId === curId) return null;
  const mine = saved && ranked[0] && (ranked[0].deviceId === saved.id || ranked[0].label === saved.label);
  if (mine) return top;
  return camScore(cur.label) < 0 && camScore(top.label) >= 0 ? top : null;
}

// 고르기 목록에 보일 이름. 이름을 아직 모르면(권한 전) "카메라 2"
export function camName(d, i = 0) {
  const s = String(d?.label || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim(); // 끝의 (046d:0825) 같은 장치 번호는 뺌
  return s || `카메라 ${i + 1}`;
}

// 쓸 카메라 고르기 테스트 (브라우저 없이): 휴대폰·가상·적외선 카메라보다 PC 웹캠 먼저, 직접 고른 카메라는 늘 먼저
// node test/camera.js
let failed = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : '  FAIL') + ' ' + msg); if (!cond) failed++; };

(async () => {
  const { camScore, rankCameras, betterCamera, camName, looksLikeWebcam } = await import('../client/js/camera-core.js');
  const dev = (id, label) => ({ deviceId: id, label });

  console.log('이름으로 보는 카메라 종류');
  for (const l of ['Galaxy S24 (Windows Virtual Camera)', 'Windows Virtual Camera', 'DroidCam Source 3', 'OBS Virtual Camera', 'Iriun Webcam', 'iPhone 15 Pro Camera', 'Camo', 'Integrated IR Camera', 'camera2 0, facing back'])
    ok(!looksLikeWebcam(l), `웹캠이 아닌 것으로 봄: ${l}`);
  for (const l of ['Integrated Webcam (0c45:6713)', 'HD Webcam C920', 'FaceTime HD Camera', 'USB2.0 HD UVC WebCam', 'Microsoft Camera Front', 'camera2 1, facing front', 'HP True Vision HD Camera', ''])
    ok(looksLikeWebcam(l), `웹캠으로 봄: ${l || '(이름 모름)'}`);

  console.log('순서');
  const phone = dev('p', 'Galaxy S24 (Windows Virtual Camera)'), web = dev('w', 'Integrated Webcam'), ir = dev('i', 'Integrated IR Camera'), usb = dev('u', 'HD Pro Webcam C920');
  ok(rankCameras([phone, ir, web])[0] === web, '휴대폰 카메라가 기본(첫째)이어도 웹캠이 먼저');
  ok(rankCameras([phone, ir, web]).at(-1) === phone, '휴대폰 카메라가 맨 뒤');
  ok(rankCameras([web, usb])[0] === web, '웹캠끼리는 운영체제 순서 그대로');
  ok(rankCameras([phone, web], { id: 'p', label: phone.label })[0] === phone, '직접 고른 휴대폰 카메라는 먼저');
  ok(rankCameras([phone, web], { id: 'old-id', label: phone.label })[0] === phone, 'id 가 바뀌어도 같은 이름이면 고른 카메라로 봄');
  ok(rankCameras([phone, web], { id: 'gone', label: 'USB Camera' })[0] === web, '고른 카메라가 뽑혔으면 자동 순서로');
  ok(rankCameras([dev('', ''), web]).length === 1, 'id 없는 항목(권한 전)은 뺌');

  console.log('켠 뒤 바꿀지');
  ok(betterCamera([phone, web], 'p')?.deviceId === 'w', '기본으로 휴대폰 카메라가 켜졌으면 웹캠으로 바꿈');
  ok(betterCamera([phone, web], 'w') === null, '웹캠이 켜졌으면 그대로');
  ok(betterCamera([phone, ir], 'p') === null, '웹캠 같은 게 없으면 그대로 (휴대폰 카메라라도 씀)');
  ok(betterCamera([dev('f', 'camera2 1, facing front'), dev('b', 'camera2 0, facing back')], 'f') === null, '휴대폰 브라우저 전면 카메라는 건드리지 않음');
  ok(betterCamera([web, usb], 'w', { id: 'u', label: usb.label })?.deviceId === 'u', '직접 고른 카메라가 따로 있으면 그걸로 바꿈');

  console.log('이름');
  ok(camName(dev('w', 'HD Webcam (046d:0825)')) === 'HD Webcam', '끝의 장치 번호는 뺌');
  ok(camName(dev('x', ''), 1) === '카메라 2', '이름을 모르면 번호로');

  console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
  process.exit(failed ? 1 : 0);
})();

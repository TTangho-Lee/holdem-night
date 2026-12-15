// 앱을 켜면 바로 들어갈 집 서버의 알림판 번호를 client/js/home-config.js 에 넣음 (PC 앱·안드로이드 앱이 같이 씀)
//   HN_BOARD_ID=<알림판 번호나 알림판 링크> node scripts/set-home.cjs
// Actions 에서는 저장소 변수 HN_BOARD_ID (고정 링크 페이지와 같은 것). 없으면 비워 둠 → 앱은 고정 링크 페이지에서 번호를 읽음
'use strict';
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'client/js/home-config.js');
const raw = String(process.env.HN_BOARD_ID || '').trim().toLowerCase();
const id = raw.replace(/^https:\/\/gist\.github\.com\/(?:[\w-]+\/)?/, '').replace(/\/$/, '');
if (id && !/^[0-9a-f]{20,40}$/.test(id)) { console.error('HN_BOARD_ID 가 알림판 번호(16진수 20~40자리)나 알림판 링크가 아니에요'); process.exit(1); }
const src = fs.readFileSync(FILE, 'utf8');
const out = src.replace(/^export const HOME_BOARD = '[0-9a-f]*';$/m, `export const HOME_BOARD = '${id}';`);
if (!/^export const HOME_BOARD = '[0-9a-f]*';$/m.test(out)) { console.error('home-config.js 에서 HOME_BOARD 줄을 찾지 못했어요'); process.exit(1); }
fs.writeFileSync(FILE, out);
console.log(id ? '앱에 집 서버 알림판 번호를 넣었어요' : '알림판 번호가 없어요: 앱은 고정 링크 페이지에서 번호를 읽어요 (저장소 변수 HN_BOARD_ID)');

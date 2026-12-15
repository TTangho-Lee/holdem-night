// 시작 화면에서 받은 글(붙여넣기·QR·공유하기)에서 초대 링크를 찾아 검사
// 규칙은 게임 화면과 같은 client/js/invite.js 를 그대로 씀 (빌드할 때 이 폴더로 복사됨)
// 거기에 더해 같은 와이파이 주소(http://192.168.x.x:3000 등)도 받음 — PC 앱 초대 화면에서 고를 수 있는 주소
import { parseInvite, makeInviteLink, serverLabel, allowedServer, isLanOrigin, boardId, pagesLink } from './invite.js';
// 같은 와이파이 주소·주소 알림판 규칙은 게임 화면(PC 앱의 '집 서버로 들어가기')과 같이 쓰려고 invite.js 에 둠
export { isLanOrigin, boardId, boardApi, serverFromBoard, pagesLink, pagesBoardFile, boardFromPages, makeInviteLink, PAGES_HOME } from './invite.js';

// 카톡 메시지처럼 글 속에 섞인 링크에서 첫 번째 주소만 꺼냄
export function findUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[)\]}.,!?。]+$/, '') : null;
}

// 결과: { ok:true, room, server, token, lan, href, label } 또는 { ok:false, error }
//  서버 주소만 (집 PC 상시 서버): { ok:true, kind:'server', server, lan, href, label } → 그 서버의 로비(열린 방 목록)
//  주소 알림판 (GitHub Gist): { ok:true, kind:'board', board } → 알림판에서 지금 주소를 읽어 들어감
//  고정 링크 (번호 없는 링크, GitHub Pages): { ok:true, kind:'board', board: 페이지 주소, room, token } → 페이지에 넣어 둔 알림판으로 지금 주소를 읽고, 방 링크면 그 방으로
// error: 'empty' | 'code'(방 코드만 넣음) | 'bad' | 'version' | 'server'
export function pickLink(text) {
  const s = String(text || '').trim();
  if (!s) return { ok: false, error: 'empty' };
  if (s.length > 2000) return { ok: false, error: 'bad' };
  if (/^[A-Za-z0-9]{4}$/.test(s)) return { ok: false, error: 'code' };
  const url = findUrl(s);
  if (!url) return { ok: false, error: 'bad' };
  let origin;
  try { origin = new URL(url).origin; } catch (e) { return { ok: false, error: 'bad' }; }
  const extra = isLanOrigin(origin) ? [origin] : [];
  const board = boardId(url);
  if (board) return { ok: true, kind: 'board', board, label: '주소 알림판' };
  const pg = pagesLink(url);
  if (pg) {
    if (!pg.room) return { ok: true, kind: 'board', board: pg.base, room: null, token: null, label: '고정 링크' };
    const r = /#./.test(url) ? parseInvite(url.slice(url.indexOf('#')), { room: pg.room }) : null;
    if (r && !r.ok) return r;
    return { ok: true, kind: 'board', board: pg.base, room: pg.room, token: r ? r.token : null, label: '고정 링크' };
  }
  const srv = plainServer(url, extra);
  if (srv) return { ok: true, kind: 'server', server: srv, lan: isLanOrigin(srv), href: srv + '/', label: serverLabel(srv) };
  if (srv === null) return { ok: false, error: 'server' };
  const r = parseInvite(url, { self: '', extra });
  if (!r.ok) return r;
  if (!r.server) return { ok: false, error: 'bad' };
  return { ok: true, room: r.room, server: r.server, token: r.token, lan: isLanOrigin(r.server), href: makeInviteLink(r.server, r.room, r.token), label: serverLabel(r.server) };
}

// 서버 주소만 있는 링크 (https://이름.trycloudflare.com 또는 같은 와이파이 주소, 경로·# 없음)
function plainServer(url, extra) {
  let u; try { u = new URL(url); } catch (e) { return undefined; }
  if (u.hash || u.search || (u.pathname !== '/' && u.pathname !== '')) return undefined; // 서버 주소만 있는 링크가 아님
  return allowedServer(u.origin, { self: '', extra }); // 허용 안 된 서버면 null
}

export const ERR_TEXT = {
  empty: '초대 링크를 붙여 넣거나 QR을 찍어 주세요',
  code: '앱에서는 방 코드만으로는 못 들어가요. 방장에게 초대 링크 전체를 받아 주세요',
  bad: '초대 링크나 서버 주소가 아니에요. 주소가 잘리지 않았는지 확인해 주세요',
  version: '이 초대 링크는 지금 앱에서 열 수 없어요. 앱을 업데이트해 주세요',
  server: '허용되지 않은 서버 주소라서 열지 않았어요 (방장 PC 앱이나 집 PC 서버가 만든 링크만 열어요)',
};

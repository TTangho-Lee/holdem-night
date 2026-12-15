// 주소 알림판 (GitHub 비밀 Gist): 서버의 새 인터넷 주소를 적어 둠. 집 PC 서버 실행기(home-server/run.cjs)와 PC 앱(desktop/main.cjs)이 같이 씀.
// 파일 하나(holdem-night.md)에 지금 주소를 적음. 브라우저로 열면 누를 수 있는 링크로 보이고,
// 안드로이드 앱·PC 앱은 맨 아래 hn-server 줄을 읽어 새 주소로 바로 들어감 (앱은 trycloudflare·같은 와이파이 주소만 받음)
'use strict';
const https = require('https');

const BOARD_FILE = 'holdem-night.md';
const ID_RE = /^[0-9a-f]{20,40}$/;
const HTML_RE = /^https:\/\/gist\.github\.com\/[\w-]+\/[0-9a-f]+$/;
// 고정 링크 (GitHub Pages, pages/ 폴더): 알림판에서 지금 서버 주소를 읽어 그리로 넘겨 주는 페이지. client/js/invite.js 의 PAGES_HOME 과 같아야 함
const PAGES_HOME = 'https://ttangho-lee.github.io/holdem-night/';
const fixedUrl = id => (typeof id === 'string' && ID_RE.test(id) ? `${PAGES_HOME}#${id}` : '');

function boardText(url, now = new Date(), fixed = '') {
  return [
    '# 홀덤 나잇 서버 주소', '',
    `지금 주소: [${url}](${url})`, '',
    ...(fixed ? [`늘 같은 고정 링크: [${fixed}](${fixed}) (열면 지금 주소로 넘어가요)`, ''] : []),
    `바뀐 시각: ${now.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} (한국 시간)`, '',
    '홀덤 나잇 안드로이드 앱이나 PC 앱(집 서버로 들어가기)에 이 알림판 링크를 한 번 넣어 두면, 주소가 바뀌어도 앱이 알아서 새 주소로 들어가요.', '',
    `<!-- hn-server: ${url} -->`, '',
  ].join('\n');
}

// GitHub API 요청 하나. 결과 { status, json } (네트워크 오류면 status 0)
function ghRequest(token, ua) {
  return (method, p, body) => new Promise(resolve => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({ host: 'api.github.com', path: p, method, timeout: 15000, headers: {
      Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': ua, 'X-GitHub-Api-Version': '2022-11-28',
      ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, res => {
      let t = ''; res.setEncoding('utf8');
      res.on('data', c => { if (t.length < 200000) t += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (e) {} resolve({ status: res.statusCode, json: j }); });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', e => resolve({ status: 0, error: e.message }));
    if (data) req.write(data);
    req.end();
  });
}

// opts: { token, id, ua, log(msg), onId(id) 새 알림판을 만들었을 때, onUrl(url) 적기에 성공했을 때, onError(why) , retryMs, maxFails, request(token) 시험용 }
class Board {
  constructor(o = {}) {
    this.o = { ua: 'HoldemNight', log: () => {}, onId: () => {}, onUrl: () => {}, onError: () => {}, retryMs: 60000, maxFails: 10, ...o };
    this.token = typeof o.token === 'string' ? o.token.trim() : '';
    this.id = typeof o.id === 'string' && ID_RE.test(o.id) ? o.id : '';
    this.url = '';      // 알림판 링크 (gist.github.com)
    // 고정 링크는 fixed (알림판 번호로 만듦)
    this.posted = '';   // 마지막으로 적은 서버 주소
    this.fails = 0; this.timer = null; this.busy = null;
  }
  get on() { return !!this.token; }
  get fixed() { return this.url ? fixedUrl(this.id) : ''; }
  // 토큰이 바뀌면(새로 연결·끊기) 다시 적음
  setToken(token, id = this.id) {
    this.stop();
    this.token = typeof token === 'string' ? token.trim() : '';
    this.id = typeof id === 'string' && ID_RE.test(id) ? id : '';
    this.posted = ''; this.fails = 0;
    if (!this.token) this.url = '';
  }
  stop() { clearTimeout(this.timer); this.timer = null; }
  // 새 서버 주소를 적음 (같은 주소면 건너뜀). 결과 true/false
  post(url) {
    if (!this.token || !url || url === this.posted) return Promise.resolve(!!this.token && url === this.posted);
    const run = (this.busy || Promise.resolve()).then(() => this._post(url));
    this.busy = run.catch(() => {});
    return run;
  }
  async _post(url) {
    if (!this.token || url === this.posted) return url === this.posted;
    this.stop();
    const { log } = this.o;
    const gh = (this.o.request || ghRequest)(this.token, this.o.ua);
    const files = { [BOARD_FILE]: { content: boardText(url, new Date(), fixedUrl(this.id)) } };
    let r = this.id ? await gh('PATCH', `/gists/${this.id}`, { files }) : null;
    if (!r || r.status === 404) {
      if (r) log('알림판을 찾지 못해서 새로 만들어요');
      r = await gh('POST', '/gists', { description: '홀덤 나잇 서버 주소 알림판', public: false, files });
      if (r.status === 201 && r.json && ID_RE.test(r.json.id || '')) { this.id = r.json.id; this.o.onId(this.id); }
    }
    if ((r.status === 200 || r.status === 201) && this.id) {
      this.posted = url; this.fails = 0;
      this.url = (r.json && typeof r.json.html_url === 'string' && HTML_RE.test(r.json.html_url)) ? r.json.html_url : `https://gist.github.com/${this.id}`;
      log(`주소 알림판에 새 주소를 적었어요: ${this.url}`);
      this.o.onUrl(this.url);
      return true;
    }
    this.fails++;
    const why = r.status === 401 ? '토큰이 틀렸거나 만료됐어요' : r.status === 403 || r.status === 404 ? '토큰에 Gist 쓰기 권한이 없어요' : `오류 ${r.status || r.error}`;
    const again = r.status !== 401 && this.fails < this.o.maxFails;
    log(`주소 알림판에 적지 못했어요 (${why}). ${again ? '조금 뒤 다시 해 볼게요' : '그만할게요'}`);
    this.o.onError(why, r.status);
    if (again) this.timer = setTimeout(() => this.post(url), this.o.retryMs);
    return false;
  }
}

module.exports = { Board, boardText, BOARD_FILE, PAGES_HOME, fixedUrl };

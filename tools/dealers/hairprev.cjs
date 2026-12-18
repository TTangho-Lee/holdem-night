// 기증 머리 후보 미리보기: node hairprev.cjs <out dir> <code...>  (src/hair/<code>/model.fbx, opacity.png)
const { open } = require('./run.cjs'); const fs = require('fs');
(async () => {
  const [out, ...codes] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
  const { b, p } = await open('/dz/tools/hair.html', { w: 512, h: 512 });
  await p.waitForFunction('window.ready', { timeout: 60000 });
  for (const c of codes) {
    try {
      const r = await p.evaluate(x => window.view(x), `/dz/src/hair/${c}/`);
      r.out.forEach((u, i) => fs.writeFileSync(`${out}/${c}_${i}.jpg`, Buffer.from(u.split(',')[1], 'base64')));
      console.log('ok', c);
    } catch (e) { console.log('fail', c, e.message.slice(0, 100)); }
  }
  await b.close();
})();

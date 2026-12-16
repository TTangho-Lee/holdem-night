const { open } = require('./run.cjs'); const fs = require('fs');
(async () => {
  const { b, p } = await open('/dz/tools/hair.html', { w: 512, h: 512 });
  await p.waitForFunction('window.ready', { timeout: 60000 });
  const r = await p.evaluate(x => window.headVerts(x), '/dz/src/Female_Adult_08/');
  fs.writeFileSync('/home/user/dz/bk/f08_headverts.json', JSON.stringify(r)); console.log(r.v.length / 6, r.M);
  await b.close();
})();

const { open } = require('./run.cjs'); const fs = require('fs');
(async () => {
  const { b, p } = await open('/dz/tools/hair.html', { w: 512, h: 512 });
  await p.waitForFunction('window.ready', { timeout: 60000 });
  for (const d of process.argv.slice(2)) { const dir = d === 'F08' ? '/dz/src/Female_Adult_08/' : `/dz/src/hair/${d}/`;
    const r = await p.evaluate(x => window.headGeo(x), dir);
    fs.writeFileSync(`/home/user/dz/bk/hg_${d}.json`, JSON.stringify(r)); console.log(d, r.P.length / 9); }
  await b.close();
})();

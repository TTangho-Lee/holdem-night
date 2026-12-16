const { open } = require('/home/claude/holdem-night/tools/dealers/run.cjs'); const fs = require('fs');
(async () => { const { b, p } = await open('/dz/tools/rx.html', { w: 64, h: 64 });
  await p.waitForFunction('window.ready', { timeout: 60000 });
  const r = await p.evaluate(x => window.dump(x), '/dz/src/Female_Adult_08/');
  fs.writeFileSync('/home/user/dz/f08.json', JSON.stringify(r)); console.log(r.meshCount, r.mats, r.groups, r.n, r.bones.length, r.allBones.length); await b.close(); })();

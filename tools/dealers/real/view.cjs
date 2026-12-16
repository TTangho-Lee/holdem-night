const { open } = require('/home/claude/holdem-night/tools/dealers/run.cjs'); const fs = require('fs');
(async () => { const spec = JSON.parse(fs.readFileSync(process.argv[2])); const { b, p } = await open('/dz/tools/view.html', { w: spec.w, h: spec.h });
  await p.waitForFunction('window.ready', { timeout: 60000 });
  const r = await p.evaluate(s => window.show(s), spec);
  r.forEach((u, i) => fs.writeFileSync(process.argv[3].replace('%d', i), Buffer.from(u.split(',')[1], 'base64'))); await b.close(); })();

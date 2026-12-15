const { open } = require('./run.cjs'); const fs = require('fs');
(async () => {
  const [mode, dir, out, ...rest] = process.argv.slice(2);
  const { b, p } = await open('/dz/tools/bake.html');
  await p.waitForFunction('window.ready', { timeout: 60000 });
  let r;
  if (mode === 'pos') r = await p.evaluate((d, m) => window.bake.posMap(d, m, 1024), dir, rest[0]);
  if (mode === 'head') r = await p.evaluate((d, t, o) => window.bake.headFront(d, t, 2048, 13, JSON.parse(o || '{}')), dir, rest[0], rest[1]);
  for (const k of ['pos', 'nrm', 'uv']) if (r[k]) { fs.writeFileSync(out + '_' + k + '.f32', Buffer.from(r[k], 'base64')); delete r[k]; }
  if (r.color) { fs.writeFileSync(out + '_color.png', Buffer.from(r.color.split(',')[1], 'base64')); delete r.color; }
  fs.writeFileSync(out + '.json', JSON.stringify(r));
  await b.close();
})();

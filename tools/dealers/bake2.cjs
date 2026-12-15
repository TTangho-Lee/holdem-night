const { open } = require('./run.cjs'); const fs = require('fs');
(async () => {
  const [dir, out, optsFile] = process.argv.slice(2);
  const opts = optsFile ? JSON.parse(fs.readFileSync(optsFile, 'utf8')) : {};
  const { b, p } = await open('/dz/tools/bake.html');
  await p.waitForFunction('window.ready', { timeout: 60000 });
  const r = await p.evaluate((d, o) => window.bake.bodyBake(d, o), dir, opts);
  fs.mkdirSync(out, { recursive: true });
  for (const [k, v] of Object.entries(r.views)) { if (k.endsWith('_png')) fs.writeFileSync(`${out}/view_${k.slice(0, -4)}.png`, Buffer.from(v.split(',')[1], 'base64')); else fs.writeFileSync(`${out}/view_${k}.f32`, Buffer.from(v, 'base64')); }
  for (const [part, o] of Object.entries(r.uv)) for (const [k, v] of Object.entries(o)) fs.writeFileSync(`${out}/uv_${part}_${k}.f32`, Buffer.from(v, 'base64'));
  delete r.views; delete r.uv;
  fs.writeFileSync(`${out}/info.json`, JSON.stringify(r));
  await b.close();
})();

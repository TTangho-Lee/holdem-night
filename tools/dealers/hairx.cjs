// donor hair -> client/avatars/dealers/hair/<F>/hair.bin + hair.json
const { open } = require('./run.cjs'); const fs = require('fs');
const OUT = '/home/claude/holdem-night/client/avatars/dealers/hair';
(async () => {
  const { b, p } = await open('/dz/tools/hair.html', { w: 512, h: 512 });
  await p.waitForFunction('window.ready', { timeout: 60000 });
  for (const d of process.argv.slice(2)) {
    const r = await p.evaluate(x => window.extract(x), `/dz/src/hair/${d}/`);
    if (!r) { console.log(d, 'no hair'); continue; }
    const parts = ['pos', 'nrm', 'uv', 'sw', 'si', 'ind'].map(k => Buffer.from(r[k], 'base64'));
    let off = 0; const lay = {};
    ['pos', 'nrm', 'uv', 'sw', 'si', 'ind'].forEach((k, i) => { lay[k] = [off, parts[i].length]; off += parts[i].length; off = (off + 3) & ~3; });
    const buf = Buffer.alloc(off); ['pos', 'nrm', 'uv', 'sw', 'si', 'ind'].forEach((k, i) => parts[i].copy(buf, lay[k][0]));
    fs.mkdirSync(`${OUT}/${d}`, { recursive: true });
    fs.writeFileSync(`${OUT}/${d}/hair.bin`, buf);
    fs.writeFileSync(`${OUT}/${d}/hair.json`, JSON.stringify({ count: r.count, tris: r.tris, layout: lay, bones: r.bones, inv: r.inv.map(m => m.map(x => +x.toFixed(6))), bind: r.bind.map(x => +x.toFixed(6)) }));
    console.log(d, r.count, r.tris, r.bones.length, r.bones.join(' '), buf.length);
  }
  await b.close();
})();

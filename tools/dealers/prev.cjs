const { open } = require('./run.cjs'); const fs = require('fs');
(async () => {
  const [dir, shape, texdir, out] = process.argv.slice(2);
  const opts = JSON.parse(fs.readFileSync(shape, 'utf8'));
  const tex = {}; if (fs.existsSync(`/home/user/dz/${texdir}/opacity.webp`)) tex.opacity = `/dz/${texdir}/opacity.webp?${Date.now()}`; for (const k of ['body', 'head', 'skirt', 'hat']) if (fs.existsSync(`/home/user/dz/${texdir}/${k}_color.jpg`)) tex[k] = `/dz/${texdir}/${k}_color.jpg?${Date.now()}`; if (process.env.HEAD && fs.existsSync(`/home/user/dz/${texdir}/${process.env.HEAD}.jpg`)) tex.head = `/dz/${texdir}/${process.env.HEAD}.jpg?${Date.now()}`;
  const { b, p } = await open('/dz/tools/bake.html');
  await p.waitForFunction('window.ready', { timeout: 60000 });
  const r = await p.evaluate((d, o, t) => window.bake.preview(d, o, t), dir, opts, tex);
  fs.writeFileSync(out + '.png', Buffer.from(r.full.split(',')[1], 'base64'));
  fs.writeFileSync(out + '_head.png', Buffer.from(r.head.split(',')[1], 'base64'));
  await b.close();
})();

// Makes the stand-in inspection photos the photo tests use (no real claim photos are kept in the repository):
//   phimg/    12 photos, 4000 x 3000, IMG_2026112000.jpg … taken a minute apart
//   realimg/  12 busier photos, 4000 x 3000, REAL_00.jpg …
//   sheetimg/ 2 portrait photos, 1500 x 2000, IMG_1.jpg, IMG_2.jpg
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { OUT } = require('./env');

async function makeImages() {
  const sets = [
    { dir: 'phimg', n: 12, w: 4000, h: 3000, name: i => `IMG_20261120${i}.jpg`, busy: 40 },
    { dir: 'realimg', n: 12, w: 4000, h: 3000, name: i => `REAL_${String(i).padStart(2, '0')}.jpg`, busy: 400 },
    { dir: 'sheetimg', n: 2, w: 1500, h: 2000, name: i => `IMG_${i + 1}.jpg`, busy: 60 },
  ];
  if (sets.every(s => fs.existsSync(path.join(OUT, s.dir)) && fs.readdirSync(path.join(OUT, s.dir)).length === s.n)) return;
  const b = await chromium.launch(), P = await b.newPage();
  for (const s of sets) {
    const dir = path.join(OUT, s.dir); fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < s.n; i++) {
      const b64 = await P.evaluate(([w, h, i, busy, label]) => {
        const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
        let seed = (i + 1) * 9973; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, `hsl(${i * 31 % 360},45%,55%)`); grad.addColorStop(1, `hsl(${(i * 31 + 120) % 360},40%,35%)`);
        g.fillStyle = grad; g.fillRect(0, 0, w, h);
        for (let k = 0; k < busy; k++) { g.fillStyle = `hsla(${rnd() * 360},50%,${30 + rnd() * 40}%,.6)`; g.fillRect(rnd() * w, rnd() * h, rnd() * w / 6, rnd() * h / 6); }
        g.fillStyle = '#fff'; g.font = `bold ${Math.round(h / 12)}px sans-serif`; g.fillText(label, w / 20, h / 6);
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      }, [s.w, s.h, i, s.busy, s.name(i)]);
      const f = path.join(dir, s.name(i));
      fs.writeFileSync(f, Buffer.from(b64, 'base64'));
      const t = new Date(Date.UTC(2026, 10, 20, 15, i)); fs.utimesSync(f, t, t);
    }
  }
  await b.close();
}
module.exports = { makeImages };
if (require.main === module) makeImages().then(() => console.log('test photos ready in', OUT));

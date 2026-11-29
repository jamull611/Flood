// Paths shared by the tests. ROOT is the repository (the tracker page lives there); OUT is a scratch folder for
// screenshots, downloads and the generated test pictures (tests/.out, not committed).
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.resolve(__dirname, '..', '.out');
fs.mkdirSync(OUT, { recursive: true });
// The tests load these from OUT: the stand-in Supabase clients and a local copy of jsPDF.
for (const f of ['fake2.js', 'fake3.js']) fs.copyFileSync(path.join(__dirname, f), path.join(OUT, f));
try {
  const js = require.resolve('jspdf/dist/jspdf.umd.min.js', { paths: [path.resolve(__dirname, '..')] });
  fs.mkdirSync(path.join(OUT, 'jspdf/package/dist'), { recursive: true });
  fs.copyFileSync(js, path.join(OUT, 'jspdf/package/dist/jspdf.umd.min.js'));
} catch { /* jspdf not installed: the PDF tests will say so */ }
module.exports = { ROOT, OUT, APP: 'file://' + path.join(ROOT, 'adjuster-claim-tracker.html') };

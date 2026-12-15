const ENV = require('./helpers/env');
// Moving to claimtrackerapp.com: the website build publishes only the site files, and the page links to its
// own address (not a fixed GitHub one) so it works at both addresses.
const { execFileSync } = require('child_process'); const fs = require('fs'), path = require('path');
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '\n     ' + x)); };
const root = path.join(__dirname, '..'), site = path.join(root, 'site');
execFileSync('bash', [path.join(root, 'tools/build-site.sh')]);
const files = []; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : files.push(path.relative(site, p)); } })(site);
const must = ['adjuster-claim-tracker.html', 'index.html', 'sw.js', 'manifest.webmanifest', 'privacy.html', 'bookmark.html', 'adstrat-bookmark.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
check('site has every file the app needs', must.every(f => files.includes(f)), JSON.stringify(files));
check('site has nothing else (no server code, tests or notes)', files.every(f => must.includes(f) || /^icons\/[\w-]+\.png$/.test(f)), JSON.stringify(files));
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), m = /const APP = \[([^\]]*)\]/.exec(sw);
const swFiles = [...m[1].matchAll(/'\.\/([^']*)'/g)].map(x => x[1]).filter(Boolean);
check('every file the offline cache needs is published', swFiles.every(f => files.includes(f)), JSON.stringify(swFiles));
fs.rmSync(site, { recursive: true, force: true });
const html = fs.readFileSync(path.join(root, 'adjuster-claim-tracker.html'), 'utf8');
check('page uses its own address for the AdStrat bookmark', /const BOOKMARK_JS = SITE_BASE \+ 'adstrat-bookmark\.js'/.test(html) && /new URL\('\.\/', location\.href\)/.test(html));
check('no other fixed GitHub address in the page', (html.match(/jamull611\.github\.io/g) || []).length === 1);
const ext = fs.readFileSync(path.join(root, 'claim-tracker-adstrat-extension/manifest.json'), 'utf8');
check('AdStrat extension accepts both addresses', /claimtrackerapp\.com/.test(ext) && /jamull611\.github\.io/.test(ext));
for (const app of ['ios-app', 'android-app']) {
  const cfg = JSON.parse(fs.readFileSync(path.join(root, app, 'capacitor.config.json'), 'utf8'));
  check(`${app} loads claimtrackerapp.com`, cfg.server.url === 'https://claimtrackerapp.com/adjuster-claim-tracker.html' && cfg.server.allowNavigation.includes('claimtrackerapp.com'), JSON.stringify(cfg.server));
}
console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);

// Runs every test in this folder and reports. Exits with 1 if any check fails, so GitHub marks the run red.
//   cd tests && npm install && npx playwright install chromium && node run.js           (all)
//   node run.js sketch plan                                                              (names containing these words)
const { spawn } = require('child_process'), path = require('path'), fs = require('fs');
const { makeImages } = require('./helpers/images');

const TESTS = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).sort();
const only = process.argv.slice(2);

function run(file) {
  return new Promise(res => {
    const t0 = Date.now(); let out = '';
    const p = spawn(process.execPath, [path.join(__dirname, file)], { cwd: __dirname });
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
    const kill = setTimeout(() => { out += '\n(timed out after 5 minutes)'; p.kill('SIGKILL'); }, 300000);
    p.on('close', code => {
      clearTimeout(kill);
      const fails = out.split('\n').filter(l => /^FAIL\b|FAIL labels lost/.test(l));
      const m = out.match(/(\d+) passed, (\d+) failed/);
      const errs = /Errors?: \[(?!\])|\]\s*\[(?!\])|pageerror/i.test(out.split('\n').filter(l => /passed, \d+ failed/.test(l)).join('')) ? 'page errors' : '';
      const ok = code === 0 && !fails.length && (!m || m[2] === '0') && !/timed out|Error:|TimeoutError/.test(out) && !errs;
      res({ file, ok, secs: Math.round((Date.now() - t0) / 1000), summary: m ? `${m[1]} passed, ${m[2]} failed` : (/PASS all/.test(out) ? 'passed' : ''), fails, out });
    });
  });
}

(async () => {
  process.stdout.write('Making test photos… '); await makeImages(); console.log('done');
  const list = TESTS.filter(f => !only.length || only.some(o => f.includes(o)));
  const results = [];
  for (const f of list) {
    const r = await run(f); results.push(r);
    console.log(`${r.ok ? '✅' : '❌'} ${f.padEnd(28)} ${r.summary.padEnd(20)} ${r.secs}s`);
    if (!r.ok) console.log('   ' + (r.fails.length ? r.fails.join('\n   ') : r.out.split('\n').slice(-15).join('\n   ')));
  }
  const bad = results.filter(r => !r.ok);
  console.log(`\n${results.length - bad.length} of ${results.length} test files passed.`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `### Tracker tests: ${results.length - bad.length} of ${results.length} passed\n\n| | Test | Result |\n|---|---|---|\n` +
    results.map(r => `| ${r.ok ? '✅' : '❌'} | ${r.file} | ${r.summary || ''} |`).join('\n') + '\n');
  process.exit(bad.length ? 1 : 0);
})();

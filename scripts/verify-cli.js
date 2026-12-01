// Reviewer tool (local only; runs third-party binaries): downloads every catalog build launched with
// `victory run <title> --execute` and checks its `run --help` lists --execute and --console series-s.
//   node scripts/verify-cli.js
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const B = require('../src/builds');
const cat = require('../catalog.json');
(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-'));
  for (const b of cat.builds.filter((x) => (x.launch.args || [])[0] === 'run')) {
    try {
      const inst = await B.installBuild(b, root);
      const exe = B.findLaunchTarget(inst.dir, b.launch.win32);
      const h = spawnSync(exe, ['run', '--help'], { encoding: 'utf8', timeout: 20000, windowsHide: true });
      const out = (h.stdout || '') + (h.stderr || '');
      const has = (f) => out.includes(f);
      console.log(b.id.padEnd(16), `run:${h.status === 0} --execute:${has('--execute')} --console:${has('--console')} series-s:${has('series-s')}`);
      if (h.status !== 0) console.log('   ', out.split('\n').slice(0, 3).join(' | ').slice(0, 200));
    } catch (e) { console.log(b.id.padEnd(16), 'ERR', e.message); }
  }
  setTimeout(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch {} }, 500);
})();

// End-to-end check of the real install path, without Electron.
//   node scripts/e2e.js [gameDir] [buildId ...]
// Downloads each build into a temp folder, checks its launch target, and resolves the launch
// command against gameDir (if given). Nothing is launched.
const os = require('os');
const fs = require('fs');
const path = require('path');
const B = require('../src/builds');
const catalog = require('../catalog.json');

const [gameDir, ...ids] = process.argv.slice(2);
const pick = ids.length ? catalog.builds.filter((b) => ids.includes(b.id)) : catalog.builds.filter((b) => ['victory-rtx3050', 'meraki'].includes(b.id));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meraki-e2e-'));
let failed = 0;

(async () => {
  for (const b of pick) {
    if (!b.platforms.includes(process.platform)) { console.log(`skip ${b.id} (not for ${process.platform})`); continue; }
    try {
      const t = Date.now();
      const inst = await B.installBuild(b, root, () => {});
      const leftovers = fs.readdirSync(path.join(root, b.id)).filter((f) => f !== inst.tag);
      if (leftovers.length) throw new Error(`leftover files: ${leftovers.join(', ')}`);
      let line = `ok   ${b.id.padEnd(16)} ${inst.tag} ${(inst.size / 2 ** 20).toFixed(1)} MB in ${((Date.now() - t) / 1000).toFixed(1)}s`;
      if (gameDir) {
        const L = B.prepareLaunch(b, inst, gameDir);
        line += `\n     -> ${path.relative(inst.dir, L.target)} ${L.args.map((a) => path.basename(a)).join(' ')}`;
      }
      console.log(line);
    } catch (e) { failed++; console.log(`FAIL ${b.id.padEnd(16)} ${e.message}`); }
  }
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();

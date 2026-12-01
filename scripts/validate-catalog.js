// Validates catalog.json structure. Used by CI and `npm run check`.
const c = require('../catalog.json');
const ids = new Set(); let bad = 0;
const fail = (m) => { console.error('catalog:', m); bad++; };
if (!Array.isArray(c.builds)) fail('builds must be an array');
for (const b of c.builds || []) {
  if (!b.id || ids.has(b.id)) fail(`missing/duplicate id ${b.id}`); ids.add(b.id);
  if (!/^[\w.-]+\/[\w.-]+$/.test(b.repo || '')) fail(`${b.id}: bad repo`);
  if (!Array.isArray(b.platforms) || !b.platforms.length) fail(`${b.id}: platforms`);
  for (const p of b.platforms || []) if (!(b.launch || {})[p]) fail(`${b.id}: no launch target for ${p}`);
  try { for (const x of [].concat(typeof b.assetPattern === 'object' ? Object.values(b.assetPattern) : b.assetPattern || '.')) new RegExp(x); } catch { fail(`${b.id}: bad assetPattern`); }
  if (b.tested && !['pass', 'fail'].includes(b.tested.status)) fail(`${b.id}: tested.status`);
  if (b.reported && !(Array.isArray(b.reported.fps) && b.reported.fps.length === 2 && b.reported.fps[0] <= b.reported.fps[1] && b.reported.hardware)) fail(`${b.id}: reported`);
}
if (bad) process.exit(1); console.log(`catalog ok (${ids.size} builds)`);

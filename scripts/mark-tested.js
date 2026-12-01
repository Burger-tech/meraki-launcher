// Reviewer tool: record a test result for a catalog build after testing it with your own game files.
// node scripts/mark-tested.js <id> <pass|fail> --tag v1 --hardware "RX 7800 XT" --fps 30 --notes "reached menu"
const fs = require('fs'); const path = require('path');
const file = path.join(__dirname, '..', 'catalog.json');
const [id, status, ...rest] = process.argv.slice(2);
const opt = {}; for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];
if (!id || !['pass', 'fail'].includes(status)) { console.error('usage: mark-tested <id> <pass|fail> [--tag --hardware --fps --notes]'); process.exit(2); }
const c = JSON.parse(fs.readFileSync(file, 'utf8'));
const b = c.builds.find((x) => x.id === id); if (!b) { console.error('unknown id ' + id); process.exit(1); }
b.tested = { status, date: new Date().toISOString().slice(0, 10), tag: opt.tag || null, hardware: opt.hardware || null, fps: opt.fps ? Number(opt.fps) : null, notes: opt.notes || '' };
fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n'); console.log(`${id}: ${status}`);

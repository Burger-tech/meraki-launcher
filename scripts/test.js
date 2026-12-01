// Offline unit tests (no network, no Electron). Run: npm test
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const P = require('../src/perf');
const S = require('../src/settings');
const D = require('../src/diagnose');
const T = require('../src/telemetry');
const B = require('../src/builds');
const { scoreBuild } = require('../src/catalog');
const catalog = require('../catalog.json');

let n = 0, failed = 0;
const pending = [];
function test(name, fn) {
  const fail = (e) => { failed++; console.error(`FAIL ${name}\n  ${e.message}`); };
  try {
    const r = fn();
    if (r && typeof r.then === 'function') pending.push(r.then(() => n++, fail)); else n++;
  } catch (e) { fail(e); }
}
const byId = (id) => catalog.builds.find((b) => b.id === id);

// ---- perf ----
test('perf: VIctory log format, warm-up dropped', () => {
  const lines = [...Array(10)].map(() => '2.0 fps, 500.0 ms/frame').concat([...Array(40)].map((_, i) => `${28 + (i % 5)}.0 fps, 33.3 ms/frame`));
  const s = P.summarize(lines.join('\n'));
  assert.strictEqual(s.medianFps, 30); assert.ok(s.lowFps >= 28); assert.strictEqual(s.samples, 40);
});
test('perf: other fork formats', () => {
  assert.deepStrictEqual(P.samples('FPS: 60\nfps=58\n59 FPS (16.9 ms)\nnothing'), [60, 58, 59]);
});
test('perf: too few samples -> null', () => assert.strictEqual(P.summarize('30 fps, 33 ms/frame'), null));

// ---- settings ----
test('settings: console flag only for the standard VIctory command', () => {
  const s = { ...S.DEFAULTS, console: 'series-s' };
  assert.deepStrictEqual(S.apply(byId('victory'), ['run', 'T.exe', '--execute'], {}, s), ['run', '--console', 'series-s', 'T.exe', '--execute']);
  assert.deepStrictEqual(S.apply(byId('victory-amd'), [], {}, s), []);
});
test('settings: env mapping', () => {
  const env = {};
  S.apply(byId('victory'), ['run', 'x', '--execute'], env, { ...S.DEFAULTS, renderer: 'warp', resolution: '2560x1440', rayTracing: false, fpsOverlay: false, extraEnv: 'A=1\nnot valid\nB = two' });
  assert.strictEqual(env.VICTORY_D3D12_WARP, '1'); assert.strictEqual(env.VICTORY_OUTPUT, '2560x1440');
  assert.strictEqual(env.VICTORY_BVH_BUILDER, '0'); assert.strictEqual(env.MERAKI_FPS_OVERLAY, '0');
  assert.strictEqual(env.A, '1'); assert.strictEqual(env.B, 'two'); assert.ok(!('not' in env));
});
test('settings: quoted extra args', () => assert.deepStrictEqual(S.splitArgs('--a "b c" d'), ['--a', 'b c', 'd']));
test('settings: per-build override only when enabled', () => {
  assert.strictEqual(S.effective({ console: 'series-s' }, { enabled: false, console: 'series-x' }).console, 'series-s');
  assert.strictEqual(S.effective({ console: 'series-s' }, { enabled: true, console: 'series-x' }).console, 'series-x');
  assert.strictEqual(S.effective({}, { enabled: true, minimizeOnPlay: false }).minimizeOnPlay, true); // launcher keys stay global
});

// ---- diagnose ----
test('diagnose: known failures', () => {
  assert.match(D.hints('os error 1455')[0], /1455/);
  assert.match(D.hints('HRESULT 0x887A0005')[0], /device removed/);
  assert.match(D.hints('ERROR sl.interposer.dll not found')[0], /DLSS/);
  assert.deepStrictEqual(D.hints('DLSS enabled\n30 fps'), []);
});
test('diagnose: preflight thresholds', () => {
  const w = D.preflight({ mem: { available: 4 * 2 ** 30, total: 16 * 2 ** 30, swaptotal: 4 * 2 ** 30 }, freeDiskBytes: 2 * 2 ** 30, gameCheck: { audio: false } });
  assert.strictEqual(w.length, 4);
  assert.deepStrictEqual(D.preflight({ mem: { available: 20 * 2 ** 30, total: 64 * 2 ** 30, swaptotal: 32 * 2 ** 30 }, freeDiskBytes: 500 * 2 ** 30 }), []);
});

// ---- telemetry ----
test('telemetry: no personal data in reports', () => {
  const r = T.sessionReport({ installId: 'id', appVersion: '1', build: { id: 'x', repo: 'o/r', dir: 'C:/Users/someone/b' }, tag: 't', secs: 1, kind: 'play',
    perf: null, settings: { ...S.DEFAULTS, cacheDir: 'C:/Users/someone/c', extraEnv: 'TOKEN=secret' }, exitCode: 0,
    hw: { platform: 'win32', os: 'W', cpu: 'c', gpu: 'g', hostname: 'MY-PC', user: 'someone' } });
  assert.ok(!/someone|MY-PC|secret|C:\//.test(JSON.stringify(r)));
});
test('telemetry: queue, cap and clear', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tm-'));
  for (let i = 0; i < 510; i++) T.enqueue(d, { i });
  assert.strictEqual(T.readQueue(d).length, 500);
  T.clearQueue(d); assert.strictEqual(T.readQueue(d).length, 0);
  fs.rmSync(d, { recursive: true });
});

// ---- builds ----
test('builds: launch target search prefers shallow files', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-'));
  fs.mkdirSync(path.join(d, 'deep', 'er'), { recursive: true });
  fs.writeFileSync(path.join(d, 'deep', 'er', 'victory.exe'), ''); fs.writeFileSync(path.join(d, 'victory.exe'), '');
  assert.strictEqual(B.findLaunchTarget(d, 'victory.exe'), path.join(d, 'victory.exe'));
  assert.strictEqual(B.findLaunchTarget(d, '*.exe'), path.join(d, 'victory.exe'));
  fs.rmSync(d, { recursive: true });
});
test('builds: title exe must stay inside the game folder', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-'));
  fs.writeFileSync(path.join(d, 'MicrosoftGame.Config'), '<Game><ExecutableList><Executable Name="..\\evil.exe"/></ExecutableList></Game>');
  assert.strictEqual(B.titleExe(d), null);
  fs.writeFileSync(path.join(d, 'MicrosoftGame.Config'), '<Game><ExecutableList><Executable Name="game.exe"/></ExecutableList></Game>');
  fs.writeFileSync(path.join(d, 'game.exe'), '');
  assert.strictEqual(B.titleExe(d), path.join(d, 'game.exe'));
  fs.rmSync(d, { recursive: true });
});
test('builds: .cmd goes through cmd.exe, .sh through bash', () => {
  assert.strictEqual(B.scriptCommand('a/Play.cmd', [], null)[0], 'cmd.exe');
  assert.strictEqual(B.scriptCommand('a/run.sh', ['play'], null)[0], 'bash');
  assert.deepStrictEqual(B.scriptCommand('a/x.pyw', [], 'pythonw').slice(0, 2), ['pythonw', ['a/x.pyw']]);
});

// ---- scoring ----
const PCS = {
  amd16: { gpu: 'AMD Radeon RX 7800 XT', ramGB: 32, vramGB: 16, likelyMeshShaders: true, gpuVendor: 'amd', cpuCores: 8 },
  rtx3050: { gpu: 'NVIDIA GeForce RTX 3050 Laptop GPU', ramGB: 16, vramGB: 4, likelyMeshShaders: true, gpuVendor: 'nvidia', cpuCores: 6 },
  rx580: { gpu: 'AMD Radeon RX 580', ramGB: 16, vramGB: 8, likelyMeshShaders: false, gpuVendor: 'amd', cpuCores: 6 },
  rx9070: { gpu: 'AMD Radeon RX 9070 XT', ramGB: 32, vramGB: 16, likelyMeshShaders: true, gpuVendor: 'amd', cpuCores: 8 },
};
const top = (hw) => catalog.builds.map((b) => [b.id, scoreBuild(b, hw).rank]).sort((a, b) => b[1] - a[1])[0][0];
test('scoring: each PC type gets its purpose-built build', () => {
  if (process.platform !== 'win32') return; // catalog's Windows builds dominate this check
  assert.strictEqual(top(PCS.amd16), 'victory-amd');
  assert.strictEqual(top(PCS.rx9070), 'victory-rdna4');
  assert.strictEqual(top(PCS.rtx3050), 'victory-rtx3050');
  assert.strictEqual(top(PCS.rx580), 'victory-rx580');
});
test('scoring: Best fit is the exception, not the rule', () => {
  if (process.platform !== 'win32') return;
  const best = catalog.builds.filter((b) => scoreBuild(b, PCS.amd16).verdict === 'Best fit').length;
  assert.ok(best <= 4, `${best} builds rated Best fit`);
});

test('scoring: GPU-family builds only rank up on that family', () => {
  if (process.platform !== 'win32') return;
  assert.notStrictEqual(scoreBuild(byId('victory-rdna4'), PCS.amd16).verdict, 'Best fit');
  assert.strictEqual(scoreBuild(byId('victory-rdna4'), PCS.rx9070).verdict, 'Best fit');
});

// ---- readiness ----
const R = require('../src/readiness');
test('readiness: strong PC passes, small PC gets fixes and Series S', () => {
  const big = { platform: 'win32', likelyMeshShaders: true, vramGB: 16, ramGB: 32, swapGB: 27, osBuild: 26200, cpuCores: 8, freeDiskGB: 500, display: { width: 2560, height: 1440 } };
  assert.ok(R.checks(big).every((c) => c.status === 'pass'));
  assert.deepStrictEqual([R.recommend(big).console, R.recommend(big).resolution], ['series-x', '2560x1440']);
  const small = { platform: 'win32', likelyMeshShaders: false, vramGB: 4, ramGB: 16, swapGB: 4, osBuild: 19045, cpuCores: 4, freeDiskGB: 5, display: { width: 1366, height: 768 } };
  const c = Object.fromEntries(R.checks(small).map((x) => [x.id, x.status]));
  assert.strictEqual(c.mesh, 'fail'); assert.strictEqual(c.vram, 'fail'); assert.strictEqual(c.pagefile, 'fail'); assert.strictEqual(c.os, 'warn');
  assert.ok(R.checks(small).filter((x) => x.status !== 'pass').every((x) => x.fix));
  assert.deepStrictEqual([R.recommend(small).console, R.recommend(small).resolution, R.recommend(small).rayTracing], ['series-s', '1280x720', false]);
});
test('readiness: resolution never exceeds the display', () => {
  assert.strictEqual(R.recommend({ vramGB: 16, ramGB: 32, display: { width: 1920, height: 1080 } }).resolution, '1920x1080');
});

// ---- download manager (fake installer: fast, offline) ----
test('downloads: concurrency, pause/resume, cancel, failure, retry, de-dup', async () => {
  const { DownloadManager } = require('../src/downloads');
  const fakeInstall = (b, dir, onP, opts) => new Promise((res, rej) => {
    let got = 0; const total = 1000;
    const t = setInterval(() => {
      if (opts.signal.aborted) { clearInterval(t); return rej(Object.assign(new Error('x'), { name: 'AbortError' })); }
      got += 100; onP(got / total, got, total);
      if (b.fail && got >= 300) { clearInterval(t); return rej(new Error('boom')); }
      if (got >= total) { clearInterval(t); res({ tag: 'v1', dir: 'x' }); }
    }, 10);
    opts.signal.addEventListener('abort', () => {});
  });
    const m = new DownloadManager({ buildsDir: '.', concurrency: 2, install: fakeInstall, resolve: async () => ({ tag: 'v1', name: 'a.zip' }) });
  const mk = (id, extra = {}) => ({ id, name: id, ...extra });
    const pa = m.enqueue(mk('a')), pb = m.enqueue(mk('b')), pc = m.enqueue(mk('c'));
    await new Promise((r) => setTimeout(r, 30));
    const st = Object.fromEntries(m.list().active.map((x) => [x.id, x.status]));
    assert.strictEqual(st.c, 'queued', 'third waits (concurrency 2)');
    m.pause('a'); await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(m.list().active.find((x) => x.id === 'a').status, 'paused');
    m.resume('a');
    m.cancel('b');
    await assert.rejects(pb, /cancelled/);
    await pa; await pc;
    const pf = m.enqueue(mk('f', { fail: true }));
    await assert.rejects(pf, /boom/);
    const h = Object.fromEntries(m.history.map((x) => [x.id, x.status]));
    assert.deepStrictEqual(h, { a: 'done', b: 'cancelled', c: 'done', f: 'failed' });
    const again = m.retry('f'); assert.ok(again); await assert.rejects(again, /boom/);
    // same build queued twice -> one job
    const p1 = m.enqueue(mk('d')), p2 = m.enqueue(mk('d'));
    assert.strictEqual(m.list().active.filter((x) => x.id === 'd').length, 1);
    await Promise.all([p1, p2]);
  });

// ---- bug reports ----
test('report: redacts home, user, host, email and tokens; fits a URL', () => {
  const os = require('os'); const Rp = require('../src/report');
  const home = os.homedir(), user = os.userInfo().username, host = os.hostname();
  const log = `${home}\\AppData\\x.log\nuser ${user} on ${host}\nmail me@example.com\ntoken ghp_${'a'.repeat(36)}\n` + 'line\n'.repeat(3000);
  const out = Rp.compose({ kind: 'build', title: 'Crash', description: `in ${home}`, buildId: 'victory', buildName: 'VIctory', appVersion: '1', logTail: log });
  const all = out.full + out.url;
  for (const s of [home, 'me@example.com', 'ghp_aaaa']) assert.ok(!all.includes(s) && !decodeURIComponent(out.url).includes(s), `leaked ${s}`);
  if (user.length > 2) assert.ok(!new RegExp(`\\b${user}\\b`, 'i').test(decodeURIComponent(out.url)));
  assert.ok(out.url.length <= 7600, `url ${out.url.length}`);
  assert.match(decodeURIComponent(out.url), /labels=build-problem/);
});

// ---- fork launcher pass-through ----
test('adapters: ini merge keeps the fork launcher\'s own options', () => {
  const A = require('../src/adapters');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-')); const f = path.join(d, 'victory.ini');
  fs.writeFileSync(f, 'GameDir=D:\old\r\nQuality=High\r\n# comment\r\nConsole=Auto\r\n');
  A.mergeKeyValue(f, { GameDir: 'E:\game', Console: 'Series S', Overlay: 'On' });
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'GameDir=E:\game\r\nQuality=High\r\n# comment\r\nConsole=Series S\r\nOverlay=On\r\n');
  A.mergeKeyValue(f, { Quality: 'Low' }, { dryRun: true });
  assert.ok(fs.readFileSync(f, 'utf8').includes('Quality=High'), 'dry run must not write');
  fs.rmSync(d, { recursive: true });
});
test('adapters: VIctory AMD starts directly unless the user wants its window', () => {
  const A = require('../src/adapters');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-'));
  const ctx = (own) => ({ build: { id: 'victory-amd' }, target: path.join(d, 'VIctory Launcher.cmd'), args: [], env: {}, gameDir: 'G', s: { ...S.DEFAULTS }, ownLauncher: own, dryRun: true });
  assert.ok(A.apply(ctx(false)).args.includes('-NoGui'));
  assert.strictEqual(A.apply(ctx(true)).cmd, undefined);
  fs.rmSync(d, { recursive: true });
});
test('adapters: Vertex gets settings on its command line', () => {
  const A = require('../src/adapters');
  const c = { build: { id: 'vertex' }, target: 'x', args: [], env: { VICTORY_OUTPUT: '1920x1080' }, gameDir: 'G', s: { ...S.DEFAULTS, console: 'series-s', cacheDir: 'C' }, ownLauncher: false };
  A.apply(c);
  assert.deepStrictEqual(c.args, ['--game', 'G', '--console', 'series-s', '--cache-dir', 'C', '--env', 'VICTORY_OUTPUT=1920x1080', '--start']);
});
test('adapters: every adapter targets a build that is in the catalog', () => {
  const A = require('../src/adapters');
  for (const id of Object.keys(A.ADAPTERS)) assert.ok(byId(id), id);
});

// ---- catalog ----
test('catalog: every build has a launch file for each platform it lists', () => {
  for (const b of catalog.builds) for (const p of b.platforms) assert.ok((b.launch || {})[p], `${b.id} ${p}`);
});

Promise.all(pending).then(() => {
  console.log(`${n} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});

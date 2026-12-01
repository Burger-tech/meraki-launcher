// Download manager: a queue of build installs/updates with limited concurrency, pause/resume,
// cancel and retry. Electron-free; main.js forwards 'change' events to the window.
const { EventEmitter } = require('events');
const B = require('./builds');
const { latestAsset } = require('./catalog');

const ACTIVE = ['resolving', 'downloading', 'extracting', 'checking'];

class DownloadManager extends EventEmitter {
  constructor({ buildsDir, concurrency = 2, history = [], install = B.installBuild, resolve = latestAsset }) {
    super();
    this.buildsDir = buildsDir; this.concurrency = concurrency;
    this.install = install; this.resolve = resolve;
    this.items = new Map();          // id -> item (current, one per build)
    this.history = history.slice(0, 50); // finished items, newest first
    this.waiters = new Map();        // id -> [{ resolve, reject }]
  }

  // Public view (no build objects or controllers).
  list() {
    const strip = ({ build, ctl, asset, ...rest }) => rest;
    return { active: [...this.items.values()].map(strip), history: this.history };
  }
  isBusy(id) { const it = this.items.get(id); return !!it && (ACTIVE.includes(it.status) || it.status === 'queued' || it.status === 'paused'); }

  // Queue an install/update. Returns a promise for the finished install record.
  enqueue(build, kind = 'install') {
    const cur = this.items.get(build.id);
    if (!cur || !this.isBusy(build.id)) {
      this.items.set(build.id, { id: build.id, name: build.name, kind, status: 'queued', p: 0, got: 0, total: 0, rate: 0, queuedAt: Date.now(), build });
      this._changed(); this._pump();
    }
    return new Promise((resolve, reject) => {
      const w = this.waiters.get(build.id) || []; w.push({ resolve, reject }); this.waiters.set(build.id, w);
    });
  }

  pause(id) { const it = this.items.get(id); if (it && ACTIVE.includes(it.status)) { it.pausing = true; it.ctl.abort(); } }
  resume(id) { const it = this.items.get(id); if (it && it.status === 'paused') { it.status = 'queued'; this._changed(); this._pump(); } }
  cancel(id) {
    const it = this.items.get(id); if (!it) return;
    if (ACTIVE.includes(it.status)) { it.cancelling = true; it.ctl.abort(); }
    else if (it.status === 'queued' || it.status === 'paused') { this._finish(it, 'cancelled'); }
  }
  retry(id) {
    const h = this.history.find((x) => x.id === id && x.status !== 'done');
    const build = h && h._build;
    if (build) return this.enqueue(build, h.kind);
    return null;
  }
  clearHistory() { this.history = []; this._changed(); }

  _changed() {
    const now = Date.now();
    if (now - (this._last || 0) < 100) { clearTimeout(this._t); this._t = setTimeout(() => this._changed(), 110); return; }
    this._last = now; this.emit('change', this.list());
  }

  _pump() {
    const running = [...this.items.values()].filter((x) => ACTIVE.includes(x.status)).length;
    const next = [...this.items.values()].filter((x) => x.status === 'queued').sort((a, b) => a.queuedAt - b.queuedAt);
    for (const it of next.slice(0, Math.max(0, this.concurrency - running))) this._run(it);
  }

  async _run(it) {
    it.ctl = new AbortController(); it.pausing = it.cancelling = false;
    it.status = 'resolving'; it.startedAt = it.startedAt || Date.now(); this._changed();
    let lastT = Date.now(), lastGot = it.got;
    try {
      if (!it.asset) it.asset = await this.resolve(it.build);
      it.tag = it.asset.tag;
      const inst = await this.install(it.build, this.buildsDir, (p, got, total) => {
        it.p = p; it.got = got; it.total = total;
        const now = Date.now(), dt = (now - lastT) / 1000;
        if (dt >= 0.5) { const r = (got - lastGot) / dt; it.rate = it.rate ? it.rate * 0.7 + r * 0.3 : r; lastT = now; lastGot = got; }
        this._changed();
      }, { signal: it.ctl.signal, asset: it.asset, keepPartial: true, onPhase: (ph) => { it.status = ph; this._changed(); } });
      it.inst = inst;
      this._finish(it, 'done');
    } catch (e) {
      if (e.name === 'AbortError' && it.pausing && !it.cancelling) { it.status = 'paused'; it.rate = 0; this._changed(); }
      else if (e.name === 'AbortError') this._finish(it, 'cancelled');
      else { it.error = e.message; this._finish(it, 'failed'); }
    } finally { this._pump(); }
  }

  _finish(it, status) {
    it.status = status; it.endedAt = Date.now(); it.rate = 0;
    this.items.delete(it.id);
    const rec = { id: it.id, name: it.name, kind: it.kind, status, tag: it.tag, total: it.total, error: it.error, endedAt: it.endedAt,
      secs: it.startedAt ? Math.round((it.endedAt - it.startedAt) / 1000) : 0 };
    Object.defineProperty(rec, '_build', { value: it.build, enumerable: false }); // for retry; not serialized
    this.history.unshift(rec); this.history = this.history.slice(0, 50);
    if (status === 'done') this.emit('installed', it.build, it.inst);
    if (status === 'cancelled' && it.asset) {
      // Cancelling discards any kept partial download.
      try { require('fs').rmSync(require('path').join(this.buildsDir, it.id, it.asset.name + '.part'), { force: true }); } catch {}
    }
    const w = this.waiters.get(it.id) || []; this.waiters.delete(it.id);
    for (const { resolve, reject } of w) status === 'done' ? resolve(it.inst) : reject(Object.assign(new Error(status === 'failed' ? it.error : `Download ${status}`), { name: status === 'cancelled' ? 'AbortError' : 'Error' }));
    this._changed();
  }
}

module.exports = { DownloadManager };

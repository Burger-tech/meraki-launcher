// Opt-in anonymous performance reports. Nothing is recorded unless the user agreed.
// Reports queue in <userData>/telemetry-queue.jsonl. When an endpoint is configured
// (TELEMETRY_URL below, or MERAKI_TELEMETRY_URL in the environment) queued reports are POSTed
// as JSON batches and removed once the server answers 2xx.
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const TELEMETRY_URL = ''; // set when the database is ready, e.g. 'https://example.com/v1/reports'
const MAX_QUEUE = 500;

const endpoint = () => process.env.MERAKI_TELEMETRY_URL || TELEMETRY_URL;
const newInstallId = () => crypto.randomUUID();

// Coarse hardware profile: models and sizes only. No serials, user names, paths or host names.
function hardwareProfile(hw) {
  return { os: hw.platform, osVersion: hw.os, cpu: hw.cpu, cpuCores: hw.cpuCores, ramGB: hw.ramGB,
    gpu: hw.gpu, gpuVendor: hw.gpuVendor, vramGB: hw.vramGB, meshShaders: hw.likelyMeshShaders };
}

// One report per finished session that produced frame-rate readings.
function sessionReport({ installId, appVersion, build, tag, secs, kind, perf, settings, exitCode, hw }) {
  return {
    v: 1, installId, appVersion, at: new Date().toISOString(),
    build: { id: build.id, repo: build.repo, tag },
    session: { kind, secs, exitCode: exitCode ?? null },
    perf: perf ? { medianFps: perf.medianFps, lowFps: perf.lowFps, maxFps: perf.maxFps, medianMs: perf.medianMs, samples: perf.samples } : null,
    settings: { console: settings.console, renderer: settings.renderer, resolution: settings.resolution || null, rayTracing: settings.rayTracing, fullscreen: settings.fullscreen },
    hardware: hardwareProfile(hw),
  };
}

function queueFile(dir) { return path.join(dir, 'telemetry-queue.jsonl'); }

function enqueue(dir, report) {
  const f = queueFile(dir);
  fs.appendFileSync(f, JSON.stringify(report) + '\n');
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n');
  if (lines.length > MAX_QUEUE) fs.writeFileSync(f, lines.slice(-MAX_QUEUE).join('\n') + '\n');
}

function readQueue(dir) {
  try { return fs.readFileSync(queueFile(dir), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}

function clearQueue(dir) { fs.rmSync(queueFile(dir), { force: true }); }

function post(url, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:') return reject(new Error('Telemetry endpoint must be https'));
    const data = Buffer.from(JSON.stringify(body));
    const req = https.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length, 'User-Agent': 'meraki-launcher' }, timeout: 10000 }, (res) => {
      res.resume();
      res.statusCode >= 200 && res.statusCode < 300 ? resolve(res.statusCode) : reject(new Error(`HTTP ${res.statusCode}`));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(data);
  });
}

// Send everything queued. Returns { sent, pending, configured }.
async function flush(dir) {
  const url = endpoint();
  const reports = readQueue(dir);
  if (!url || !reports.length) return { sent: 0, pending: reports.length, configured: !!url };
  await post(url, { reports });
  clearQueue(dir);
  return { sent: reports.length, pending: 0, configured: true };
}

module.exports = { newInstallId, sessionReport, enqueue, readQueue, clearQueue, flush, endpoint, hardwareProfile };

// Frame-rate readout from a session log. Runtimes print periodic lines; formats differ by fork:
//   "30.0 fps, 33.3 ms/frame"  (VIctory)   "FPS: 30.0"   "fps=30"   "30 FPS (33.3 ms)"
const PATTERNS = [
  /(\d+(?:\.\d+)?)\s*fps,\s*(\d+(?:\.\d+)?)\s*ms\/frame/i,
  /\bfps\s*[:=]\s*(\d+(?:\.\d+)?)/i,
  /(\d+(?:\.\d+)?)\s*fps\s*\(\s*(\d+(?:\.\d+)?)\s*ms/i,
];

function samples(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    for (const re of PATTERNS) {
      const m = re.exec(line);
      if (m) { const fps = +m[1]; if (fps > 0 && fps < 1000) out.push(fps); break; }
    }
  }
  return out;
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];

// Summary of a session. The first fifth is dropped as loading/shader warm-up.
// Needs at least 5 samples; returns null otherwise.
function summarize(text) {
  const all = samples(text);
  if (all.length < 5) return null;
  const s = all.slice(Math.floor(all.length / 5)).sort((a, b) => a - b);
  const median = pct(s, 0.5);
  return {
    samples: s.length,
    medianFps: +median.toFixed(1),
    lowFps: +pct(s, 0.05).toFixed(1),   // 5th percentile of the per-second readings
    maxFps: +s[s.length - 1].toFixed(1),
    medianMs: +(1000 / median).toFixed(1),
  };
}

module.exports = { samples, summarize };

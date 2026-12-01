// Bug reports: build a GitHub issue (title, body, labels) from the in-app form.
// Logs and paths are redacted (home folder, user name, computer name) before they leave the PC.
const os = require('os');

const REPO = 'Burger-tech/meraki-launcher';
const MAX_URL = 7500; // GitHub rejects very long issue URLs; anything longer goes via the clipboard

function redactor() {
  const home = os.homedir();
  const user = os.userInfo().username;
  const host = os.hostname();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rules = [];
  if (home) rules.push([new RegExp(esc(home).replace(/\\\\/g, '[\\\\/]'), 'gi'), '~']);
  if (user && user.length > 2) rules.push([new RegExp(`\\b${esc(user)}\\b`, 'gi'), '<user>']);
  if (host && host.length > 2) rules.push([new RegExp(`\\b${esc(host)}\\b`, 'gi'), '<pc>']);
  rules.push([/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>']);
  rules.push([/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '<token>']);
  return (text) => rules.reduce((t, [re, to]) => t.replace(re, to), String(text || ''));
}

const KINDS = { bug: { label: 'bug', title: 'Bug' }, build: { label: 'build-problem', title: 'Build problem' }, idea: { label: 'enhancement', title: 'Idea' } };

// r: { kind, title, buildId, buildName, buildTag, description, steps, hardware?, logTail?, appVersion, settings? }
function compose(r) {
  const red = redactor();
  const kind = KINDS[r.kind] || KINDS.bug;
  const title = `${kind.title}: ${red(r.title).slice(0, 120)}${r.buildName ? ` (${r.buildName})` : ''}`;
  const parts = [`### What happened\n\n${red(r.description) || '_No description_'}`];
  if (r.steps) parts.push(`### Steps to reproduce\n\n${red(r.steps)}`);
  const ctx = [`Launcher ${r.appVersion}`, `OS ${process.platform}`];
  if (r.buildName) ctx.push(`Build ${r.buildName}${r.buildTag ? ' ' + r.buildTag : ''} (\`${r.buildId}\`)`);
  if (r.settings) ctx.push(`Settings: ${r.settings.console}, ${r.settings.renderer}${r.settings.resolution ? ', ' + r.settings.resolution : ''}, RT ${r.settings.rayTracing ? 'on' : 'off'}`);
  parts.push(`### Context\n\n${ctx.map((x) => `- ${x}`).join('\n')}`);
  if (r.hardware) {
    const h = r.hardware;
    parts.push(`### System\n\n- ${h.os || ''}\n- CPU: ${h.cpu} (${h.cpuCores} cores)\n- GPU: ${h.gpu}, ${h.vramGB} GB VRAM\n- RAM: ${h.ramGB} GB${h.swapGB != null ? `, page file ${h.swapGB} GB` : ''}`);
  }
  const body0 = parts.join('\n\n') + '\n\n_Sent from Meraki Launcher_';
  let log = r.logTail ? red(r.logTail) : '';
  const url = (body) => `https://github.com/${REPO}/issues/new?labels=${encodeURIComponent(kind.label)}&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  const withLog = (l) => body0.replace('\n\n_Sent from', `\n\n<details><summary>Last log lines</summary>\n\n\`\`\`\n${l}\n\`\`\`\n</details>\n\n_Sent from`);
  let body = log ? withLog(log) : body0;
  let viaClipboard = false;
  // Trim the log from the top until the URL fits; if even the bare report is too long, use the clipboard.
  while (log && url(body).length > MAX_URL) {
    const lines = log.split('\n'); if (lines.length <= 5) { log = ''; break; }
    log = lines.slice(Math.ceil(lines.length / 4)).join('\n'); body = withLog(log);
  }
  if (!log && r.logTail) body = body0;
  const full = r.logTail ? withLog(red(r.logTail)) : body0;
  if (url(body).length > MAX_URL) { viaClipboard = true; body = '_The report is in your clipboard. Paste it here (Ctrl+V)._'; }
  return { title, body, url: url(body), full, viaClipboard, logTrimmed: !!r.logTail && full !== body && !viaClipboard };
}

module.exports = { compose, redactor, REPO };

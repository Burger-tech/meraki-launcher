// Catalog loading, hardware scoring and GitHub release resolution.
const https = require('https');
const fs = require('fs');
const path = require('path');

const REMOTE_CATALOG = 'https://raw.githubusercontent.com/Burger-tech/meraki-launcher/main/catalog.json';

function getJSON(url, token) {
  return new Promise((resolve, reject) => {
    const headers = { 'User-Agent': 'meraki-launcher', Accept: 'application/vnd.github+json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    https.get(url, { headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(getJSON(res.headers.location, token));
      }
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`${url} -> HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

async function loadCatalog(bundledPath, userDir) {
  let catalog;
  try { catalog = await getJSON(REMOTE_CATALOG); }
  catch { catalog = JSON.parse(fs.readFileSync(bundledPath, 'utf8')); }
  // Locally added (pending review) builds are shown to the submitter only.
  const localFile = path.join(userDir, 'local-builds.json');
  if (fs.existsSync(localFile)) {
    const local = JSON.parse(fs.readFileSync(localFile, 'utf8'));
    catalog.builds.push(...local.map((b) => ({ ...b, pending: true })));
  }
  return catalog;
}

// Score 0-100 for how well a build fits this machine.
function scoreBuild(build, hw) {
  const r = build.requirements || {};
  const reasons = [];
  let score = 100;
  if (!build.platforms.includes(process.platform)) {
    return { score: 0, verdict: 'Unsupported OS', reasons: [`Needs ${build.platforms.join('/')}`] };
  }
  if (build.source) reasons.push('Builds from source on first run (needs its toolchain)');
  if (r.minRamGB && hw.ramGB < r.minRamGB) { score -= 40; reasons.push(`RAM ${hw.ramGB} GB < ${r.minRamGB} GB`); }
  if (r.minVramGB && hw.vramGB < r.minVramGB) { score -= 30; reasons.push(`VRAM ${hw.vramGB} GB < ${r.minVramGB} GB`); }
  if (r.meshShaders && !hw.likelyMeshShaders) { score -= 30; reasons.push('GPU may lack mesh shaders / SM 6.6'); }
  if (r.gpuVendor && hw.gpuVendor !== r.gpuVendor) { score -= 35; reasons.push(`Tuned for ${r.gpuVendor.toUpperCase()} GPUs`); }
  if (r.gpuVendor && hw.gpuVendor === r.gpuVendor) reasons.push(`Tuned for your ${r.gpuVendor.toUpperCase()} GPU`);
  if (hw.cpuCores < 6) { score -= 10; reasons.push(`${hw.cpuCores} CPU cores`); }
  if (build.tested && build.tested.status === 'pass') score += 5;
  score = Math.max(0, Math.min(100, score));
  const verdict = score >= 85 ? 'Best fit' : score >= 60 ? 'Should run' : score >= 30 ? 'Marginal' : 'Not recommended';
  return { score, verdict, reasons };
}

// Newest published release that carries a matching binary (repos may publish several products).
async function latestAsset(build, token) {
  if (build.source) {
    const repo = await getJSON(`https://api.github.com/repos/${build.repo}`, token);
    const head = await getJSON(`https://api.github.com/repos/${build.repo}/commits/${repo.default_branch}`, token);
    const sha = head.sha.slice(0, 7);
    return { tag: `src-${sha}`, name: `${build.id}-${sha}.zip`, url: `https://codeload.github.com/${build.repo}/zip/${head.sha}`, source: true };
  }
  const rels = await getJSON(`https://api.github.com/repos/${build.repo}/releases?per_page=30`, token);
  const pat = typeof build.assetPattern === 'object' ? build.assetPattern[process.platform] : build.assetPattern;
  const re = new RegExp(pat || '[.]zip$', 'i');
  for (const rel of rels.filter((r) => !r.draft && (build.prerelease || !r.prerelease))) {
    const asset = (rel.assets || []).find((a) => re.test(a.name));
    if (asset) return { tag: rel.tag_name, name: asset.name, url: asset.browser_download_url, id: asset.id };
  }
  throw new Error(`${build.repo} has no release with a binary matching ${build.assetPattern} yet`);
}

module.exports = { getJSON, loadCatalog, scoreBuild, latestAsset };

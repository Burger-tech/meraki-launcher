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
// Fit score 0-100. Generic builds that meet every requirement land at 90 ("Should run");
// "Best fit" needs something extra: tuned for this GPU vendor, or a passing test.
function scoreBuild(build, hw) {
  const r = build.requirements || {};
  const reasons = [];
  let score = 90;
  if (!build.platforms.includes(process.platform)) {
    return { score: 0, rank: -1, verdict: 'Unsupported OS', reasons: [`Needs ${build.platforms.join('/')}`] };
  }
  if (build.source) { score -= 5; reasons.push('Builds from source on first run (needs its toolchain)'); }
  if (r.minRamGB && hw.ramGB < r.minRamGB) { score -= 40; reasons.push(`Needs ${r.minRamGB} GB RAM (you have ${hw.ramGB} GB)`); }
  if (r.minVramGB && hw.vramGB < r.minVramGB) { score -= 30; reasons.push(`Needs ${r.minVramGB} GB VRAM (you have ${hw.vramGB} GB)`); }
  if (r.meshShaders && !hw.likelyMeshShaders) { score -= 30; reasons.push('Your GPU may lack mesh shaders (Shader Model 6.6)'); }
  if (r.meshShaders === false && !hw.likelyMeshShaders) { score += 10; reasons.push('Made for GPUs without mesh shaders, like yours'); }
  if (r.meshShaders === false && hw.likelyMeshShaders) { score -= 15; reasons.push('Made for older GPUs; yours can run the standard builds'); }
  if (r.gpuVendor && hw.gpuVendor !== r.gpuVendor) { score -= 35; reasons.push(`Tuned for ${r.gpuVendor.toUpperCase()} GPUs`); }
  if (r.gpuVendor && hw.gpuVendor === r.gpuVendor) { score += 10; reasons.push(`Tuned for your ${r.gpuVendor.toUpperCase()} GPU`); }
  // Builds aimed at one GPU family, e.g. { pattern: 'RX 9\d{3}', label: 'RX 9000-series' }.
  if (r.gpuModel) {
    const fits = new RegExp(r.gpuModel.pattern, 'i').test(hw.gpu || '');
    if (fits) { score += 5; reasons.push(`Built for ${r.gpuModel.label} cards like yours`); }
    else { score -= 20; reasons.push(`Built for ${r.gpuModel.label} cards`); }
  }
  // A build aimed at small cards leaves performance on the table on a big one.
  if (r.minVramGB && r.minVramGB <= 6 && hw.vramGB >= 12) { score -= 8; reasons.push('Aimed at lower-end PCs'); }
  if (hw.cpuCores < 6) { score -= 10; reasons.push(`Only ${hw.cpuCores} CPU cores`); }
  if (build.tested && build.tested.status === 'pass') { score += 8; reasons.push('Passed testing'); }
  if (build.tested && build.tested.status === 'fail') { score -= 20; }
  const rank = score; // uncapped, breaks ties between builds that both max out
  score = Math.max(0, Math.min(100, score));
  const verdict = score >= 95 ? 'Best fit' : score >= 75 ? 'Should run' : score >= 45 ? 'Marginal' : 'Not recommended';
  return { score, rank, verdict, reasons };
}

// Newest published release that carries a matching binary (repos may publish several products).
async function latestAsset(build, token) {
  if (build.source) {
    const repo = await getJSON(`https://api.github.com/repos/${build.repo}`, token);
    const head = await getJSON(`https://api.github.com/repos/${build.repo}/commits/${repo.default_branch}`, token);
    const sha = head.sha.slice(0, 7);
    return { tag: `src-${sha}`, name: `${build.id}-${sha}.zip`, url: `https://codeload.github.com/${build.repo}/zip/${head.sha}`, source: true,
      page: `https://github.com/${build.repo}/commits/${repo.default_branch}`, date: head.commit && head.commit.committer && head.commit.committer.date };
  }
  const rels = await getJSON(`https://api.github.com/repos/${build.repo}/releases?per_page=30`, token);
  const pat = typeof build.assetPattern === 'object' ? build.assetPattern[process.platform] : build.assetPattern;
  const re = new RegExp(pat || '[.]zip$', 'i');
  for (const rel of rels.filter((r) => !r.draft && (build.prerelease || !r.prerelease))) {
    const asset = (rel.assets || []).find((a) => re.test(a.name));
    if (asset) return { tag: rel.tag_name, name: asset.name, url: asset.browser_download_url, id: asset.id, size: asset.size, page: rel.html_url, date: rel.published_at };
  }
  throw new Error(`${build.repo} has no release with a binary matching ${build.assetPattern} yet`);
}

module.exports = { getJSON, loadCatalog, scoreBuild, latestAsset };

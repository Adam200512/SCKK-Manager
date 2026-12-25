// A kiadott verziót a GitHubra is kiteszi: commit, vX.Y.Z tag, push, majd Release a telepítővel.
// Újrafuttatható: ami már kint van, azt kihagyja. A bejelentkezést a Git Credential Manager adja.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { version, productName, build } = require('../package.json');

const root = path.resolve(__dirname, '..');
const tag = `v${version}`;
const git = (args, options = {}) =>
  (execFileSync('git', args, { cwd: root, encoding: 'utf-8', ...options }) || '').trim();
const tryGit = (args) => {
  try { return git(args, { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; }
};

function getToken() {
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  const answer = git(['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n' });
  const token = answer.match(/^password=(.+)$/m)?.[1];
  if (!token) throw new Error('Nincs GitHub-bejelentkezés. Futtasd: git credential-manager github login');
  return token;
}

async function main() {
  const remote = tryGit(['remote', 'get-url', 'origin']);
  const repo = remote.match(/github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1];
  if (!repo) {
    console.warn('A GitHub-kiadás kimarad: nincs beállítva GitHub-tárhely (git remote origin).');
    return;
  }

  // Előbb a telepítőt keressük meg, hogy hiba esetén semmi ne kerüljön ki
  const output = path.join(root, build.directories.output);
  const setup = `${productName} Setup ${version}.exe`;
  const assets = [setup, `${setup}.blockmap`].map((name) => path.join(output, name));
  for (const file of assets) if (!fs.existsSync(file)) throw new Error(`Hiányzik: ${file}`);

  execFileSync(process.execPath, [path.join(__dirname, 'check-secrets.cjs')], { cwd: root, stdio: 'inherit' });

  if (!tryGit(['rev-parse', '--verify', `refs/tags/${tag}`])) {
    git(['add', '-A']);
    if (git(['status', '--porcelain'])) git(['commit', '-m', `Kiadás: ${tag}`], { stdio: 'inherit' });
    git(['tag', '-a', tag, '-m', `${productName} ${version}`]);
  }
  git(['push', 'origin', 'HEAD', `refs/tags/${tag}`], { stdio: 'inherit' });

  const token = getToken();
  const request = async (url, options = {}) => {
    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'sckk-release',
        ...options.headers,
      },
    });
    if (response.status === 404 && options.allowMissing) return null;
    if (!response.ok) throw new Error(`GitHub ${response.status}: ${(await response.text()).slice(0, 300)}`);
    return response.json();
  };

  const api = `https://api.github.com/repos/${repo}`;
  const release = await request(`${api}/releases/tags/${tag}`, { allowMissing: true }) ||
    await request(`${api}/releases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, name: `${productName} ${version}`, generate_release_notes: true }),
    });

  const existing = new Set((release.assets || []).map((asset) => asset.name));
  for (const file of assets) {
    // A GitHub a szóközt pontra cserélné, ezért eleve úgy nevezzük el
    const name = path.basename(file).replace(/ /g, '.');
    if (existing.has(name)) continue;
    await request(`${release.upload_url.replace(/\{.*$/, '')}?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: fs.readFileSync(file),
    });
    console.log(`GitHubra feltöltve: ${name}`);
  }
  console.log(`GitHub-kiadás kész: ${release.html_url}`);
}

main().catch((error) => {
  console.error('A GitHub-kiadás nem sikerült:', error.message);
  console.error('Az appfrissítést ez nem érinti. Újrapróbálás: npm run release:github');
  process.exitCode = 1;
});

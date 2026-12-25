// Megnézi, hogy a gitbe kerülő fájlokban nincs-e titok. Találatnál 1-es kóddal kilép, az értéket nem írja ki.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const SECRET_NAME = /(KEY|SECRET|TOKEN|PASS|PASSWORD|PASSPHRASE)$/;
const values = new Map();

for (const file of ['.env', '.env.deploy', 'server-bot/.env']) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) continue;
  for (const line of fs.readFileSync(full, 'utf-8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.{6,})$/);
    if (match && SECRET_NAME.test(match[1])) values.set(match[2].trim(), `${file}: ${match[1]}`);
  }
}
const phpConfig = path.join(root, 'server-api', 'config.php');
if (fs.existsSync(phpConfig)) {
  for (const [, name, value] of fs.readFileSync(phpConfig, 'utf-8').matchAll(/define\('([A-Z_]+)',\s*'([^']{6,})'\)/g)) {
    if (SECRET_NAME.test(name)) values.set(value, `server-api/config.php: ${name}`);
  }
}

const PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'privát kulcs'],
  [/\b[MNO][A-Za-z\d_-]{23,}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,}/, 'Discord bot token'],
  [/\b(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,})/, 'GitHub token'],
  [/discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+/, 'Discord webhook'],
];

// A követett és a még fel nem vett, de nem kizárt fájlok
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root })
  .toString().split('\0').filter(Boolean);
const problems = [];
for (const file of files) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) continue;
  const text = fs.readFileSync(full).toString('latin1');
  for (const [value, source] of values) {
    if (text.includes(Buffer.from(value).toString('latin1'))) problems.push(`${file}: ${source}`);
  }
  for (const [pattern, label] of PATTERNS) if (pattern.test(text)) problems.push(`${file}: ${label}`);
}

if (problems.length) {
  console.error(`Titok került a közzéteendő fájlokba:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Titokellenőrzés rendben: ${files.length} fájl, ${values.size} ismert titok.`);

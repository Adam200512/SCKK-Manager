const http = require('http');
const crypto = require('crypto');
const { shell } = require('electron');
const api = require('./api.cjs');

// Nyilvános azonosító. A client secret csak a szerveren van (server-api/config.php).
const DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '1576221523222732870';
const REDIRECT_URI = 'http://localhost:7373/callback';
const LOGIN_TIMEOUT_MS = 120000;

// guilds.members.read kell a szerveres rang lekéréséhez
const SCOPES = 'identify guilds.members.read';

function htmlPage(title, message, success) {
  const color = success ? '#43b581' : '#f04747';
  return `<!DOCTYPE html><html lang="hu"><head><meta charset="UTF-8">
  <title>SCKK Manager – ${title}</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    body{background:#0f0f1a;color:#e0e0e0;font-family:'Segoe UI',sans-serif;
         display:flex;justify-content:center;align-items:center;height:100vh}
    .box{background:#16213e;border:1px solid ${color}40;padding:48px 56px;
         border-radius:16px;text-align:center;max-width:420px}
    .icon{font-size:48px;color:${color};margin-bottom:16px}
    h2{color:${color};font-size:22px;margin-bottom:10px}
    p{color:#9ca3af;font-size:15px;line-height:1.6}
    .logo{font-size:13px;color:#374151;margin-top:24px}
  </style></head><body>
  <div class="box">
    <div class="icon">${success ? '✓' : '✗'}</div>
    <h2>${title}</h2><p>${message}</p>
    <p class="logo">SCKK Manager</p>
  </div>
  <script>if(${success})setTimeout(()=>window.close(),2000);</script>
  </body></html>`;
}

// Megvárja, amíg a böngésző a belépési kóddal visszatér. A state igazolja, hogy a mi kérésünkre jött.
function waitForCode(state, onListening) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const query = new URL(req.url, REDIRECT_URI).searchParams;
      const page = (status, title, message, success) => {
        res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(htmlPage(title, message, success));
      };
      if (query.get('state') !== state) {
        page(400, 'Hiba', 'Ez a belépési kérés nem érvényes. Próbáld újra az alkalmazásból.', false);
        return;
      }
      if (query.get('code')) {
        page(200, 'Sikeres engedélyezés', 'Visszatérhetsz az SCKK Manager alkalmazáshoz.', true);
        finish(resolve, query.get('code'));
      } else {
        page(200, 'Hiba', 'A Discord-engedélyezés nem sikerült. Próbáld újra.', false);
        finish(reject, new Error('A Discord-engedélyezés nem sikerült vagy megszakítottad.'));
      }
    });
    const timeout = setTimeout(
      () => finish(reject, new Error('Bejelentkezési időtúllépés (2 perc). Próbáld újra.')), LOGIN_TIMEOUT_MS);
    function finish(settle, value) {
      clearTimeout(timeout);
      server.close();
      settle(value);
    }
    server.on('error', (error) => finish(reject, error.code === 'EADDRINUSE'
      ? new Error('Már folyamatban van egy bejelentkezés. Fejezd be a böngészőben, vagy várj 2 percet.')
      : error));
    server.listen(7373, '127.0.0.1', onListening);
  });
}

// A kódot a szerver váltja be, és ő dönti el a rangot és a részlegeket is
async function loginWithDiscord() {
  const state = crypto.randomBytes(16).toString('hex');
  const query = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: 'code', scope: SCOPES, state,
  });
  const code = await waitForCode(state, () => shell.openExternal(`https://discord.com/oauth2/authorize?${query}`));
  return api.authLogin(code);
}

module.exports = { loginWithDiscord };

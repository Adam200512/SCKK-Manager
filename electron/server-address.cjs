// A szerver IP-címe változhat: a SERVER_DDNS_HOST domainből rendszeresen
// lekérjük az aktuális címet, és csak akkor váltunk rá, ha ott tényleg az API válaszol.
const dns  = require('dns');
const http = require('http');
const net  = require('net');

const REFRESH_INTERVAL_MS = 60 * 1000;
const DNS_TIMEOUT_MS      = 2000;
const PROBE_TIMEOUT_MS    = 4000;

function createResolver(servers) {
  const resolver = new dns.promises.Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
  if (servers) resolver.setServers(servers);
  return resolver;
}

// Közvetlenül a domain saját névszervereit kérdezi, így a gyorsítótárazott
// (akár egy órás) régi DNS-válasz nem késlelteti az új IP felismerését.
async function resolveAuthoritative(host) {
  const system = createResolver();
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i += 1) {
    let nameServers;
    try {
      nameServers = await system.resolveNs(labels.slice(i).join('.'));
    } catch {
      continue; // ezen a szinten nincs NS rekord, eggyel feljebb próbáljuk
    }
    const lookups = await Promise.allSettled(nameServers.map((ns) => system.resolve4(ns)));
    const servers = lookups.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    return servers.length ? createResolver(servers).resolve4(host) : [];
  }
  return [];
}

async function resolveSystem(host) {
  const results = await dns.promises.lookup(host, { family: 4, all: true });
  return results.map((r) => r.address);
}

async function resolveAddresses(host) {
  const results = await Promise.allSettled([resolveAuthoritative(host), resolveSystem(host)]);
  return [...new Set(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))];
}

// Kulcs nélküli kérés: a mi API-nk erre 401-es JSON választ ad.
// Az API-kulcsot így nem küldjük el ismeretlen gépnek.
function probeApi(base, hostHeader) {
  return new Promise((resolve) => {
    const req = http.get(`${base}/`, { headers: { Host: hostHeader }, agent: false }, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
        if (data.length > 10000) req.destroy(new Error('Unexpected response'));
      });
      res.on('error', () => resolve(false));
      res.on('end', () => {
        try {
          resolve(res.statusCode === 401 && Boolean(JSON.parse(data).error));
        } catch {
          resolve(false);
        }
      });
    });
    const timer = setTimeout(() => req.destroy(new Error('Probe timed out')), PROBE_TIMEOUT_MS);
    req.on('error', () => resolve(false));
    req.on('close', () => { clearTimeout(timer); resolve(false); });
  });
}

function createServerAddress({
  apiBase, apiHost, ddnsHost, resolve = resolveAddresses, probe = probeApi,
}) {
  let current = apiBase.replace(/\/+$/, '');
  const { protocol, hostname } = new URL(current);
  // Domainnel vagy HTTPS-sel megadott API_BASE esetén nincs mit IP-re cserélni.
  const enabled = Boolean(ddnsHost) && protocol === 'http:' && net.isIPv4(hostname);
  let pending = null;
  let firstRefresh = null;

  async function doRefresh() {
    try {
      const addresses = await resolve(ddnsHost);
      const candidates = addresses.map((ip) => {
        const next = new URL(current);
        next.hostname = ip;
        return next.toString().replace(/\/+$/, '');
      });
      // Az első cím a domain saját névszerverétől jön, tehát az a legfrissebb.
      for (const candidate of candidates) {
        if (candidate === current) return;
        if (await probe(candidate, apiHost)) {
          console.log(`[Server] Új szervercím: ${current} -> ${candidate}`);
          current = candidate;
          return;
        }
      }
    } catch (error) {
      console.error('[Server] A szervercím frissítése nem sikerült:', error.message);
    }
  }

  // Egyszerre csak egy lekérdezés fut, a párhuzamos hívók ugyanarra várnak.
  function refresh() {
    if (!enabled) return Promise.resolve();
    if (!pending) pending = doRefresh().finally(() => { pending = null; });
    return pending;
  }

  function start() {
    if (!firstRefresh) {
      firstRefresh = refresh();
      if (enabled) setInterval(refresh, REFRESH_INTERVAL_MS).unref();
    }
    return firstRefresh;
  }

  return { getBase: () => current, refresh, start };
}

module.exports = { createServerAddress };

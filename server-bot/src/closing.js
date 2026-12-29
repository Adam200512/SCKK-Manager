// Heti zárás: az appból kért kiírásokat az API sorából veszi és a szobába teszi.
const fs = require('fs/promises');
const path = require('path');
const { EmbedBuilder } = require('discord.js');
const { CHANNELS } = require('./config');

const TEMPLATE = path.join(__dirname, '..', 'sablonok', 'heti-zaras.json');
const MAX_DESCRIPTION = 4096;
const UNKNOWN_MESSAGE = 10008;

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (whole, key) => values[key] ?? whole);
const money = (value) => `$${value.toFixed(2)}`;
const date = (iso) => `${iso.replaceAll('-', '. ')}.`;
// A nevekben lévő jelölők ne formázzák át az üzenetet
const plain = (text) => text.replace(/[\\*_`~|>[\]]/g, '\\$&');

function renderClosing(template, { week_start, week_end, members }) {
  const sum = (field) => members.reduce((total, m) => total + m[field], 0);
  const totals = {
    het_eleje: date(week_start),
    het_vege: date(week_end),
    osszes_fuvar: sum('trip_count'),
    osszes_bevetel: money(sum('revenue')),
    osszes_leadando: money(sum('due')),
    osszes_befizetve: money(sum('paid')),
  };
  const active = members.filter((m) => m.trip_count > 0 || m.payment_status !== 'none');
  const rows = active.map((m, i) => fill(template.sor, {
    sorszam: i + 1,
    nev: plain(m.ic_name || m.discord_username),
    emlites: `<@${m.discord_id}>`,
    rang: m.rank,
    fuvar: m.trip_count,
    bevetel: money(m.revenue),
    leadando: money(m.due),
    befizetve: money(m.paid),
    allapot: template.allapotok[m.payment_status],
  }));

  let text = fill(template.bevezeto, totals);
  if (rows.length === 0) text += `\n${template.ures}`;
  for (const [i, row] of rows.entries()) {
    const more = `\n…és még ${rows.length - i} tag`;
    // Helyet hagyunk a „még N tag” sornak, ha ez nem az utolsó
    const reserve = i === rows.length - 1 ? 0 : more.length;
    if (text.length + row.length + 1 + reserve > MAX_DESCRIPTION) { text += more; break; }
    text += `\n${row}`;
  }

  return new EmbedBuilder()
    .setColor(template.szin)
    .setTitle(fill(template.cim, totals))
    .setDescription(text)
    .setFooter({ text: fill(template.lablec, totals) })
    .setTimestamp();
}

async function publish(channel, embed, previousId) {
  if (previousId) {
    try {
      return await channel.messages.edit(previousId, { embeds: [embed] });
    } catch (error) {
      if (error.code !== UNKNOWN_MESSAGE) throw error; // közben törölték: újat írunk
    }
  }
  return channel.send({ embeds: [embed] });
}

// Kiírt, de az API-nak még nem visszajelzett kérések: hálózati hiba után sem írjuk ki kétszer
const unreported = new Map(); // kérés azonosítója → üzenet azonosítója

async function reportDone(api, id) {
  await api.closingDone(id, unreported.get(id));
  unreported.delete(id);
}

async function postPending(client, api, log = console) {
  const post = await api.nextClosing();
  if (!post) return false;
  if (unreported.has(post.id)) {
    await reportDone(api, post.id);
    return true;
  }
  let message;
  try {
    // Minden kiíráskor újraolvassuk, így a sablon újraindítás nélkül átírható
    const template = JSON.parse(await fs.readFile(TEMPLATE, 'utf8'));
    const channel = await client.channels.fetch(CHANNELS.closing);
    message = await publish(channel, renderClosing(template, post), post.previous_message_id);
  } catch (error) {
    log.error('[closing]', error.message);
    await api.closingFailed(post.id, error.message);
    return true;
  }
  unreported.set(post.id, message.id);
  log.log(`[closing] Kiírva: ${post.week_start}`);
  await reportDone(api, post.id);
  return true;
}

module.exports = { renderClosing, postPending, plain, TEMPLATE };

// Jármű figyelmeztetések: az appban mentett figyelmeztetést az API sorából veszi és a szobába teszi.
const { EmbedBuilder } = require('discord.js');
const { CHANNELS } = require('./config');
const { plain } = require('./closing');

function renderWarning(w) {
  const field = (name, value) => ({ name, value: value ? plain(value) : '–', inline: true });
  return new EmbedBuilder()
    .setColor(0xd8131b)
    .setTitle('Jármű figyelmeztetés')
    .addFields(
      field('Jármű', w.model),
      field('Rendszám', w.license_plate),
      field('Alvázszám', w.vin),
      field('Tulajdonos', w.owner),
      field('Flotta', `${w.division}, ${w.ownership}`),
      field('Figyelmeztetések száma', String(w.warning_number)),
      { name: 'Indok', value: plain(w.reason).slice(0, 1024) },
      field('Figyelmeztetést adta', w.issuer_name),
      { name: 'Időpont', value: `<t:${w.issued_at}:f>`, inline: true },
    );
}

// Kiírt, de az API-nak még nem visszajelzett figyelmeztetések, hogy hálózati hiba után se írjuk ki kétszer
const unreported = new Map(); // figyelmeztetés azonosítója → üzenet azonosítója

async function postWarning(client, api, log = console) {
  const warning = await api.nextWarning();
  if (!warning) return false;
  if (!unreported.has(warning.id)) {
    try {
      const channel = await client.channels.fetch(CHANNELS.warnings);
      const message = await channel.send({ embeds: [renderWarning(warning)] });
      unreported.set(warning.id, message.id);
      log.log(`[warning] Kiírva: ${warning.license_plate}`);
    } catch (error) {
      log.error('[warning]', error.message);
      await api.warningFailed(warning.id, error.message);
      return true;
    }
  }
  await api.warningDone(warning.id, unreported.get(warning.id));
  unreported.delete(warning.id);
  return true;
}

module.exports = { renderWarning, postWarning };

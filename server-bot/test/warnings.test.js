const test = require('node:test');
const assert = require('node:assert/strict');
const { CHANNELS } = require('../src/config');
const { renderWarning, postWarning } = require('../src/warnings');

const quiet = { log() {}, error() {} };
const warning = (id, extra = {}) => ({
  id, reason: 'Sérült kasztni', issuer_name: 'Kiss Béla', issued_at: 1798578000, model: 'BMW M5', license_plate: 'ABC-123',
  vin: null, owner: 'SCKK', ownership: 'céges', division: 'TAXI', warning_number: 2, ...extra,
});

test('figyelmeztetés: minden adat benne van, a leghosszabb indok is belefér', () => {
  const { fields } = renderWarning(warning(1)).toJSON();
  const text = JSON.stringify(fields);
  for (const part of ['BMW M5', 'ABC-123', 'SCKK', 'TAXI, céges', 'Sérült kasztni', 'Kiss Béla', '<t:1798578000:f>']) {
    assert.ok(text.includes(part), part);
  }
  renderWarning(warning(2, { reason: '*'.repeat(500) })).toJSON();
});

test('figyelmeztetés: a megadott szobába ír, visszajelzési hiba után nem ismétel, küldési hibát jelez', async () => {
  const log = [];
  let broken = false;
  const client = { channels: { fetch: async (id) => {
    assert.equal(id, CHANNELS.warnings);
    return { send: async () => { if (broken) throw new Error('nincs jog'); log.push('send'); return { id: 'uzenet' }; } };
  } } };
  let fail = 1;
  const api = (next) => ({
    nextWarning: async () => next,
    warningDone: async (...a) => { if (fail-- > 0) throw new Error('le'); log.push(a); },
    warningFailed: async (...a) => { log.push(a); },
  });
  assert.equal(await postWarning(client, api(null), quiet), false);
  await assert.rejects(postWarning(client, api(warning(5)), quiet));
  await postWarning(client, api(warning(5)), quiet);
  broken = true;
  await postWarning(client, api(warning(6)), quiet);
  assert.deepEqual(log, ['send', [5, 'uzenet'], [6, 'nincs jog']]);
});

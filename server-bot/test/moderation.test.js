const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const cfg = require('../src/config');
const { panelMessage } = require('../src/panel');
const { handleModeration, deleteMessages, COMMANDS, CLEAR_ALL } = require('../src/moderation');

const quiet = { log() {}, error() {} };
const DAY = 24 * 3600 * 1000;
const OPERATIVE = '1576228344591163562';

// Csatorna n üzenettel; a legrégebbi az 1-es, az első `old` darab 14 napnál régebbi
function fakeChannel(n, old = 0, panelId = null) {
  const panelRow = { components: panelMessage().components[0].toJSON().components.map((c) => ({ customId: c.custom_id })) };
  const store = new Map();
  for (let i = 1; i <= n; i++) {
    store.set(i, {
      id: String(i), author: { id: i === panelId ? 'bot' : 'x' }, components: i === panelId ? [panelRow] : [],
      createdTimestamp: Date.now() - (i <= old ? 30 * DAY : 0),
    });
  }
  const ch = {
    id: 'c', name: 'teszt', store, bulk: 0, single: 0,
    messages: {
      fetch: async ({ limit, before }) => new Collection([...store.values()].reverse()
        .filter((m) => Number(m.id) < Number(before)).slice(0, limit).map((m) => [m.id, m])),
      delete: async (id) => { ch.single++; store.delete(Number(id)); },
    },
    bulkDelete: async (ids) => {
      assert.ok(ids.length >= 2 && ids.length <= 100);
      for (const id of ids) { assert.ok(Date.now() - store.get(Number(id)).createdTimestamp < 14 * DAY); store.delete(Number(id)); }
      ch.bulk++;
    },
  };
  return ch;
}

test('a parancsok érvényesek', () => {
  assert.deepEqual(COMMANDS.map((c) => c.toJSON().name),
    ['clear', 'clearchat', 'timeout', 'untimeout', 'kick', 'ban', 'unban']);
});

test('clear: pontosan a kért számú legfrissebb üzenetet törli', async () => {
  for (const count of [1, 5, 150]) {
    const ch = fakeChannel(300);
    assert.equal(await deleteMessages(ch, { limit: count, before: '1000', botId: 'bot' }), count);
    assert.equal(ch.store.size, 300 - count);
    assert.ok(ch.store.has(300 - count) && !ch.store.has(301 - count));
  }
});

test('clearchat: régieket is töröl, a panel és a közben érkezett üzenet marad', async () => {
  const ch = fakeChannel(250, 120, 200);
  assert.equal(await deleteMessages(ch, { before: '250', botId: 'bot' }), 248);
  assert.deepEqual([...ch.store.keys()], [200, 250]);
  assert.equal(ch.single, 120);
});

test('clear: rendszerüzenetnél nem áll meg', async () => {
  const ch = fakeChannel(3, 3);
  const original = ch.messages.delete;
  ch.messages.delete = async (id) => {
    if (id === '2') throw Object.assign(new Error('system'), { code: 50021 });
    return original(id);
  };
  assert.equal(await deleteMessages(ch, { before: '9', botId: 'bot' }), 2);
});

function run(commandName, { actorRoles, targetRoles = [], button = false, channel = fakeChannel(10), error } = {}) {
  const calls = [];
  const cache = (ids) => ({ cache: new Collection(ids.map((r) => [r, {}])) });
  const act = (name) => async (...a) => { if (error) throw error; calls.push([name, ...a]); };
  const target = { id: '2', roles: cache(targetRoles), timeout: act('timeout'), kick: act('kick') };
  const guild = { id: cfg.GUILD_ID, members: { fetch: async () => target, ban: act('ban'), unban: act('unban') } };
  const i = {
    id: '1000', guildId: cfg.GUILD_ID, commandName: button ? undefined : commandName, customId: button ? CLEAR_ALL : undefined,
    channel, client: { user: { id: 'bot' } }, user: { id: '1', username: 'fonok' }, member: { roles: cache(actorRoles) },
    isButton: () => button, isChatInputCommand: () => !button,
    reply: async (m) => { i.answer = m.content; i.buttons = m.components; }, update: async () => {}, deferReply: async () => {},
    editReply: async (m) => { i.answer = m; },
    options: { getUser: () => ({ id: '2', username: 'cel', toString: () => '<@2>' }), getInteger: () => 5, getString: () => null },
  };
  return handleModeration(i, guild, quiet).then(() => ({ i, calls, channel }));
}

test('jogosultság: sima tag semmit nem futtathat, a megerősítő gombot sem', async () => {
  for (const options of [{}, { button: true }]) {
    const r = await run('clear', { actorRoles: [cfg.MEMBER_ROLE], ...options });
    assert.match(r.i.answer, /csak Operatív/);
    assert.equal(r.channel.store.size, 10);
  }
});

test('clearchat csak megerősítés után töröl', async () => {
  const asked = await run('clearchat', { actorRoles: [OPERATIVE] });
  assert.equal(asked.channel.store.size, 10);
  assert.equal(asked.i.buttons.length, 1);
  const confirmed = await run('clearchat', { actorRoles: [OPERATIVE], button: true });
  assert.equal(confirmed.channel.store.size, 0);
});

test('tagkezelés: vezetőt csak Igazgató, jog hiányáról érthető üzenet', async () => {
  assert.equal((await run('ban', { actorRoles: [OPERATIVE], targetRoles: [OPERATIVE] })).calls.length, 0);
  assert.equal((await run('ban', { actorRoles: [cfg.DIRECTOR_ROLE], targetRoles: [OPERATIVE] })).calls[0][0], 'ban');
  assert.deepEqual((await run('timeout', { actorRoles: [OPERATIVE] })).calls[0].slice(0, 2), ['timeout', 300000]);
  const denied = await run('kick', { actorRoles: [OPERATIVE], error: Object.assign(new Error('x'), { code: 50013 }) });
  assert.match(denied.i.answer, /nincs jogom/);
});

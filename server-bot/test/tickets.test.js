const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
const cfg = require('../src/config');
const moderation = require('../src/moderation');
const { handleTickets, ticketOf, panelMessage, ticketModal, COMMANDS, OPEN, CLOSE, DELETE, CONFIRMED } = require('../src/tickets');

const quiet = { log() {}, error() {} };
const OPERATIVE = '1576228344591163562';

function world() {
  const channels = new Collection();
  const guild = {
    id: cfg.GUILD_ID,
    members: { fetch: async (id) => (id === '404' ? Promise.reject(new Error('x')) : { id }) },
    channels: {
      cache: channels,
      create: async (options) => {
        const ch = {
          id: String(channels.size + 1), ...options, sent: [], access: new Set(), toString: () => `#${options.name}`,
          send: async (m) => { ch.sent.push(m); },
          perms: options.permissionOverwrites,
          edit: async ({ permissionOverwrites, ...rest }) => Object.assign(ch, rest, { perms: permissionOverwrites }),
          delete: async () => channels.delete(ch.id),
          permissionsFor: (m) => new PermissionsBitField(ch.access.has(m.id) ? P.ViewChannel : 0n),
          permissionOverwrites: { create: async (m) => ch.access.add(m.id) },
        };
        channels.set(ch.id, ch);
        return ch;
      },
    },
  };
  return { guild, channels };
}

async function act(w, { kind, id, channel, userId = '10', roles = [], admin = false, target = '20' }) {
  const i = {
    guildId: cfg.GUILD_ID, channel, customId: id, commandName: kind === 'command' ? id : undefined,
    client: { user: { id: '99' } }, user: { id: userId, username: 'Kovács Béla', toString: () => `<@${userId}>` },
    member: { roles: { cache: new Collection(roles.map((r) => [r, {}])) } },
    memberPermissions: new PermissionsBitField(admin ? P.Administrator : 0n),
    isButton: () => kind === 'button', isModalSubmit: () => kind === 'modal', isChatInputCommand: () => kind === 'command',
    reply: async (m) => { i.answer = m.content; i.components = m.components; }, deferReply: async () => {},
    update: async (m) => { i.answer = m.content; }, editReply: async (m) => { i.answer = m.content; },
    showModal: async (m) => { i.modal = m; },
    fields: { getTextInputValue: () => 'Nem jött meg a fizetésem' },
    options: { getUser: () => ({ id: target, username: 'cel', toString: () => `<@${target}>` }) },
  };
  await handleTickets(i, w.guild, quiet);
  return i;
}
const open = async (w) => {
  await act(w, { kind: 'modal', id: OPEN, channel: { parentId: 'kat' } });
  return w.channels.first();
};

test('az üzenetek, az űrlap és a parancsok érvényesek, a nevek nem ütköznek', () => {
  ticketModal().toJSON();
  panelMessage().components[0].toJSON();
  const names = [...moderation.COMMANDS, ...COMMANDS].map((c) => c.toJSON().name);
  assert.equal(new Set(names).size, names.length);
});

test('nyitás: gomb → űrlap → privát szoba a nyitónak és az adminoknak', async () => {
  const w = world();
  assert.ok((await act(w, { kind: 'button', id: OPEN })).modal);
  const ch = await open(w);
  assert.equal(ch.name, 'ticket-kovacs-bela');
  assert.equal(ch.parent, 'kat');
  assert.deepEqual(ch.perms.map((o) => o.id),
    [cfg.GUILD_ID, '99', OPERATIVE, cfg.DIRECTOR_ROLE, '10']);
  assert.deepEqual(ch.perms[0].deny, [P.ViewChannel]);
  assert.match(ch.sent[0].embeds[0].data.description, /fizetésem/);
  assert.deepEqual(ticketOf(ch), { closed: false, ownerId: '10' });
});

test('egy embernek egyszerre egy nyitott ticketje lehet, dupla beküldésnél is', async () => {
  const w = world();
  await Promise.all([open(w), open(w)]);
  assert.match((await act(w, { kind: 'modal', id: OPEN, channel: {} })).answer, /Már van/);
  assert.equal(w.channels.size, 1);
});

test('/behiv: csak admin, csak ticketben, bot üzenettel', async () => {
  const w = world();
  const ch = await open(w);
  assert.match((await act(w, { kind: 'command', id: 'behiv', channel: ch })).answer, /csak adminisztrátor/);
  assert.match((await act(w, { kind: 'command', id: 'behiv', channel: { topic: null }, admin: true })).answer, /csak nyitott ticket/);
  assert.match((await act(w, { kind: 'command', id: 'behiv', channel: ch, admin: true, target: '404' })).answer, /nincs fent/);
  assert.equal(ch.access.size, 0);
  await act(w, { kind: 'command', id: 'behiv', channel: ch, roles: [OPERATIVE] });
  assert.ok(ch.access.has('20'));
  assert.match(ch.sent.at(-1).content, /<@10> behívta <@20>/);
  assert.match((await act(w, { kind: 'command', id: 'behiv', channel: ch, admin: true })).answer, /már látja/);
});

test('lezárás: nyitó és admin igen, behívott nem; utána csak az adminok látják', async () => {
  for (const who of [{ userId: '10' }, { userId: '5', roles: [cfg.DIRECTOR_ROLE] }]) {
    const w = world();
    const ch = await open(w);
    assert.match((await act(w, { kind: 'button', id: CLOSE + CONFIRMED, channel: ch, userId: '20' })).answer, /csak a nyitója/);
    assert.equal((await act(w, { kind: 'button', id: CLOSE, channel: ch, ...who })).components.length, 1);
    assert.equal(ticketOf(ch).closed, false);
    await act(w, { kind: 'button', id: CLOSE + CONFIRMED, channel: ch, ...who });
    assert.deepEqual(ticketOf(ch), { closed: true, ownerId: '10' });
    assert.match(ch.name, /^lezart-/);
    assert.ok(!ch.perms.some((o) => ['10', '20'].includes(o.id)));
    await act(w, { kind: 'modal', id: OPEN, channel: {} });
    assert.equal(w.channels.size, 2);
  }
});

test('törlés: csak admin és csak lezárt ticketet', async () => {
  const w = world();
  const ch = await open(w);
  const remove = (who) => act(w, { kind: 'button', id: DELETE + CONFIRMED, channel: ch, ...who });
  assert.match((await remove({ admin: true })).answer, /Előbb zárd le/);
  await act(w, { kind: 'button', id: CLOSE + CONFIRMED, channel: ch });
  assert.match((await remove({})).answer, /csak adminisztrátor/);
  assert.equal(w.channels.size, 1);
  await remove({ admin: true });
  assert.equal(w.channels.size, 0);
});

test('a moderáció nem nyúl a ticket parancsokhoz', async () => {
  let touched = false;
  await moderation.handleModeration({
    guildId: cfg.GUILD_ID, commandName: 'behiv', isButton: () => false, isChatInputCommand: () => true,
    member: { roles: { cache: new Collection() } }, reply: async () => { touched = true; },
  }, { id: cfg.GUILD_ID }, quiet);
  assert.equal(touched, false);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const cfg = require('../src/config');
const roles = require('../src/roles');
const { createSync } = require('../src/sync');
const { renderClosing, postPending, TEMPLATE } = require('../src/closing');
const { handleInteraction, hireModal, fireModal, panelMessage, HIRE, FIRE } = require('../src/panel');

const template = JSON.parse(require('fs').readFileSync(TEMPLATE, 'utf8'));
const quiet = { log() {}, error() {} };
const [TRAINEE, , , OPERATIVE, DIRECTOR] = cfg.RANKS.map((r) => r.role);
const OTHER = '999';

function member(id, roleIds, extra = {}) {
  const m = {
    id, user: { bot: false, username: `u${id}`, avatar: null }, toString: () => `<@${id}>`,
    roles: { cache: new Collection(roleIds.map((r) => [r, {}])), set: async (ids) => { m.setTo = ids; } }, ...extra,
  };
  return m;
}

test('felvétel: belépő rang le, tag + részleg + rang fel, más szerep marad', () => {
  assert.deepEqual(
    roles.rolesAfterHire([OTHER, cfg.JOIN_ROLE], 'VONTATÁS', 'Sofőr').sort(),
    [OTHER, cfg.MEMBER_ROLE, cfg.DIVISION_ROLES['VONTATÁS'], '1576228508680855822'].sort());
  assert.throws(() => roles.rolesAfterHire([], 'TAXI', 'Igazgató'));
});

test('kirúgás: minden céges szerep le, belépő rang vissza', () => {
  assert.deepEqual(
    roles.rolesAfterFire([OTHER, cfg.MEMBER_ROLE, cfg.DIVISION_ROLES.TAXI, OPERATIVE, cfg.INDEPENDENT_ROLE]),
    [OTHER, cfg.JOIN_ROLE]);
});

test('rang és részleg az app szabályai szerint', () => {
  assert.equal(roles.rankOf([TRAINEE, OPERATIVE]), 'Operatív vezető');
  assert.equal(roles.rankOf([]), 'Tanuló Sofőr');
  assert.deepEqual(roles.divisionsOf([DIRECTOR]), ['TAXI', 'VONTATÁS']);
  assert.deepEqual(roles.divisionsOf([cfg.DIVISION_ROLES.TAXI]), ['TAXI']);
});

test('az űrlapok és a panel érvényes Discord-adatot adnak', () => {
  assert.equal(hireModal().toJSON().components.length, 3);
  assert.equal(fireModal().toJSON().components.length, 2);
  panelMessage().components[0].toJSON();
  panelMessage().embeds[0].toJSON();
});

function modal(customId, actor, target, values = {}) {
  const guild = {
    id: cfg.GUILD_ID,
    members: { fetch: async ({ user }) => [actor, target].find((m) => m.id === user) ?? Promise.reject(new Error('x')) },
  };
  const i = {
    guildId: cfg.GUILD_ID, customId, user: { id: actor.id, username: 'fonok' }, member: actor,
    isButton: () => false, isModalSubmit: () => true, deferReply: async () => {},
    editReply: async (text) => { i.answer = text; },
    fields: {
      getSelectedUsers: () => new Collection([[target.id, target.user]]),
      getStringSelectValues: (id) => [values[id]], getTextInputValue: () => '',
    },
  };
  return { i, run: () => handleInteraction(i, guild, quiet) };
}

test('panel: vezető felvehet, sima tag nem', async () => {
  const target = member('2', [cfg.GUILD_ID, cfg.JOIN_ROLE]);
  const values = { division: 'TAXI', rank: 'Tanuló Sofőr' };
  const denied = modal(HIRE, member('1', [cfg.MEMBER_ROLE, TRAINEE]), target, values);
  await denied.run();
  assert.match(denied.i.answer, /csak Operatív/);
  assert.equal(target.setTo, undefined);
  await modal(HIRE, member('1', [OPERATIVE]), target, values).run();
  assert.deepEqual(target.setTo.sort(), [cfg.MEMBER_ROLE, cfg.DIVISION_ROLES.TAXI, TRAINEE].sort());
});

test('panel: vezetőt csak Igazgató rúghat ki, magát senki', async () => {
  const boss = member('2', [cfg.MEMBER_ROLE, OPERATIVE]);
  const a = modal(FIRE, member('1', [OPERATIVE]), boss);
  await a.run();
  assert.match(a.i.answer, /csak Igazgató/);
  const b = modal(FIRE, boss, boss);
  await b.run();
  assert.match(b.i.answer, /Saját magadat/);
  await modal(FIRE, member('1', [DIRECTOR]), boss).run();
  assert.deepEqual(boss.setTo, [cfg.JOIN_ROLE]);
});

test('szinkron: csak változást küld, hiba után újrapróbálja, üres névsort nem küld', async () => {
  const sent = [];
  let broken = true;
  const sync = createSync({ sync: async (p) => { if (broken) throw new Error('le'); sent.push(p); } }, quiet);
  const m = member('5', [cfg.MEMBER_ROLE, TRAINEE]);
  await sync.updateMember(m);
  broken = false;
  await sync.updateMember(m);
  await sync.updateMember(m);
  assert.equal(sent.length, 1);
  m.roles.cache = new Collection();
  await sync.updateMember(m);
  assert.deepEqual(sent[1], { left: ['5'] });
  await sync.fullSync({ members: { fetch: async () => new Collection([['5', m]]) } });
  assert.equal(sent.length, 2);
});

const row = (n, extra = {}) => ({
  discord_id: String(n), discord_username: `tag_${n}`, ic_name: null, rank: 'Sofőr',
  trip_count: 2, revenue: 10, due: 5, paid: 0, payment_status: 'unpaid', ...extra,
});
const week = { week_start: '2026-12-21', week_end: '2026-12-27' };

test('heti zárás: sablon kitöltve, sok tagnál is belefér', () => {
  const small = renderClosing(template, { ...week, members: [row(1, { ic_name: 'Kiss Béla' }), row(2, { trip_count: 0, payment_status: 'none' })] }).data;
  assert.match(small.title, /2026\. 12\. 21\./);
  assert.match(small.description, /Kiss Béla/);
  assert.doesNotMatch(small.description, /tag\\_2|\{\w+\}/);
  const big = renderClosing(template, { ...week, members: Array.from({ length: 200 }, (_, i) => row(i)) }).data;
  assert.ok(big.description.length <= 4096);
  assert.match(big.description, /és még \d+ tag$/);
});

test('heti zárás: meglévő üzenetet frissít, törölt helyett újat ír, visszajelzési hiba után nem ismétel', async () => {
  const log = [];
  let missing = false;
  const channel = {
    messages: { edit: async (id) => { if (missing) throw Object.assign(new Error('nincs'), { code: 10008 }); log.push('edit'); return { id }; } },
    send: async () => { log.push('send'); return { id: 'uj' }; },
  };
  const client = { channels: { fetch: async () => channel } };
  const done = [];
  const api = (id, previous, fail = 0) => ({
    nextClosing: async () => ({ id, previous_message_id: previous, ...week, members: [row(1)] }),
    closingDone: async (...a) => { if (fail-- > 0) throw new Error('le'); done.push(a); },
    closingFailed: async () => { throw new Error('nem kellene'); },
  });
  await postPending(client, api(1, 'regi'), quiet);
  missing = true;
  await postPending(client, api(2, 'regi'), quiet);
  const flaky = api(3, null, 1);
  await assert.rejects(postPending(client, flaky, quiet));
  await postPending(client, flaky, quiet);
  assert.deepEqual(log, ['edit', 'send', 'send']);
  assert.deepEqual(done, [[1, 'regi'], [2, 'uj'], [3, 'uj']]);
});

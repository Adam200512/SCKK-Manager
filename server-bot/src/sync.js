// Discord → adatbázis: ki tagja a cégnek, milyen rangban és részlegen.
const { isEmployee, rankOf, divisionsOf } = require('./roles');

const roleIdsOf = (member) => [...member.roles.cache.keys()];

function describe(member) {
  const roles = roleIdsOf(member);
  return {
    discord_id: member.id,
    username: member.user.username,
    avatar: member.user.avatar
      ? `https://cdn.discordapp.com/avatars/${member.id}/${member.user.avatar}.png`
      : null,
    rank: rankOf(roles),
    divisions: divisionsOf(roles),
  };
}

function createSync(api, log = console) {
  const lastSent = new Map(); // discord_id → utoljára elküldött állapot
  // Egyszerre egy küldés megy, így egy lassú teljes szinkron nem írhat felül frissebb adatot
  let queue = Promise.resolve();
  const enqueue = (job) => {
    queue = queue.then(job).catch((error) => log.error('[sync]', error.message));
    return queue;
  };

  const updateMember = (member) => enqueue(async () => {
    if (member.user.bot) return;
    const state = isEmployee(roleIdsOf(member)) ? describe(member) : null;
    const key = JSON.stringify(state);
    if (lastSent.get(member.id) === key) return;
    await api.sync(state ? { members: [state] } : { left: [member.id] });
    lastSent.set(member.id, key);
  });

  const removeMember = (id) => enqueue(async () => {
    await api.sync({ left: [id] });
    lastSent.delete(id);
  });

  // A teljes lista: aki nincs rajta, az az adatbázisban is kilépett
  const fullSync = (guild) => enqueue(async () => {
    const all = await guild.members.fetch();
    const members = all.filter((m) => !m.user.bot && isEmployee(roleIdsOf(m))).map(describe);
    if (members.length === 0) throw new Error('A teljes lista üres, a szinkron kimarad.');
    await api.sync({ members, complete: true });
    lastSent.clear();
    for (const state of members) lastSent.set(state.discord_id, JSON.stringify(state));
    log.log(`[sync] Teljes szinkron: ${members.length} tag`);
  });

  return { updateMember, removeMember, fullSync };
}

module.exports = { createSync, describe, roleIdsOf };

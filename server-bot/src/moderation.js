// Moderációs perjeles parancsok. Csak Operatív vezető és Igazgató használhatja őket.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, SlashCommandBuilder,
} = require('discord.js');
const { isLeader, isDirector } = require('./roles');
const { roleIdsOf } = require('./sync');
const { isControl } = require('./panel');

const CLEAR_ALL = 'sckk:clearchat';
const NO_PERMISSION = 'Ezt csak Operatív vezető vagy Igazgató használhatja.';
const MAX_CLEAR = 1000;
const MAX_TIMEOUT_MINUTES = 28 * 24 * 60; // a Discord felső határa
// A 14 napnál régebbi üzenetet a Discord csak egyesével engedi törölni; egy óra ráhagyás
const BULK_LIMIT_MS = 14 * 24 * 3600 * 1000 - 3600 * 1000;
const UNKNOWN_MESSAGE = 10008;
const SYSTEM_MESSAGE = 50021;
const UNKNOWN_BAN = 10026;
const NO_ACCESS = [50001, 50013];

const command = (name, description) => new SlashCommandBuilder()
  .setName(name).setDescription(description).setContexts(InteractionContextType.Guild);
const withUser = (builder, description) =>
  builder.addUserOption((o) => o.setName('tag').setDescription(description).setRequired(true));
const withReason = (builder) =>
  builder.addStringOption((o) => o.setName('indok').setDescription('Indok').setMaxLength(200));

const COMMANDS = [
  command('clear', 'A legutóbbi üzenetek törlése ebből a csatornából')
    .addIntegerOption((o) => o.setName('szam').setDescription('Hány üzenetet töröljön')
      .setMinValue(1).setMaxValue(MAX_CLEAR).setRequired(true)),
  command('clearchat', 'A teljes csatorna kiürítése'),
  withReason(withUser(command('timeout', 'Tag némítása megadott időre'), 'Kit némítasz')
    .addIntegerOption((o) => o.setName('perc').setDescription('Hány percre')
      .setMinValue(1).setMaxValue(MAX_TIMEOUT_MINUTES).setRequired(true))),
  withUser(command('untimeout', 'Némítás feloldása'), 'Kinek oldod fel'),
  withReason(withUser(command('kick', 'Tag kidobása a Discord szerverről'), 'Kit dobsz ki')),
  withReason(withUser(command('ban', 'Kitiltás a Discord szerverről'), 'Kit tiltasz ki')),
  withUser(command('unban', 'Kitiltás feloldása'), 'Kinek oldod fel (felhasználó-azonosító is lehet)'),
];
const COMMAND_NAMES = COMMANDS.map((c) => c.name);

// ── Üzenetek törlése ─────────────────────────────────────────────────────────

// A before azonosítónál régebbi üzeneteket törli, a legfrissebbtől visszafelé.
// A bot gombos üzeneteit (személyzeti panel, ticketek) mindig meghagyja.
async function deleteMessages(channel, { limit = Infinity, before, botId, now = Date.now() }) {
  let deleted = 0;
  let cursor = before;
  while (deleted < limit) {
    const page = await channel.messages.fetch({ limit: 100, before: cursor, cache: false });
    if (page.size === 0) break;
    cursor = page.lastKey();
    const targets = [...page.values()].filter((m) => !isControl(m, botId)).slice(0, limit - deleted);
    const recent = targets.filter((m) => now - m.createdTimestamp < BULK_LIMIT_MS);
    if (recent.length > 1) {
      await channel.bulkDelete(recent.map((m) => m.id));
      deleted += recent.length;
    }
    for (const message of recent.length > 1 ? targets.slice(recent.length) : targets) {
      try {
        await channel.messages.delete(message.id);
        deleted++;
      } catch (error) {
        // Közben eltűnt, vagy a Discord nem engedi törölni (rendszerüzenet)
        if (![UNKNOWN_MESSAGE, SYSTEM_MESSAGE].includes(error.code)) throw error;
      }
    }
  }
  return deleted;
}

const clearing = new Set(); // csatornánként egyszerre egy törlés fut

async function clear(interaction, limit, log) {
  const { channel } = interaction;
  if (clearing.has(channel.id)) return 'Ebben a csatornában már fut egy törlés.';
  clearing.add(channel.id);
  try {
    const deleted = await deleteMessages(channel, {
      limit, before: interaction.id, botId: interaction.client.user.id,
    });
    log.log(`[mod] ${interaction.user.username}: ${deleted} üzenet törölve (#${channel.name})`);
    return `Kész: ${deleted} üzenetet töröltem.`;
  } finally {
    clearing.delete(channel.id);
  }
}

const confirmClear = () => ({
  content: '**Biztosan kiüríted az egész csatornát?** Minden üzenet végleg törlődik.\n' +
    'A 14 napnál régebbieket a Discord csak egyesével engedi törölni, ezért ez sokáig tarthat.',
  components: [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(CLEAR_ALL).setLabel('Igen, mindent törlök').setStyle(ButtonStyle.Danger))],
  flags: MessageFlags.Ephemeral,
});

// ── Tagok kezelése ───────────────────────────────────────────────────────────

function targetProblem(interaction, user, member) {
  if (user.id === interaction.user.id) return 'Ezt saját magadon nem használhatod.';
  if (user.id === interaction.client.user.id) return 'Ezt rajtam nem használhatod.';
  if (member && isLeader(roleIdsOf(member)) && !isDirector(roleIdsOf(interaction.member))) {
    return 'Vezetővel szemben ezt csak Igazgató használhatja.';
  }
  return null;
}

async function moderateMember(interaction, guild, log) {
  const { commandName, options } = interaction;
  const user = options.getUser('tag', true);
  const member = await guild.members.fetch({ user: user.id, force: true }).catch(() => null);
  const problem = targetProblem(interaction, user, member);
  if (problem) return problem;
  if (!member && !['ban', 'unban'].includes(commandName)) return 'Ez az ember nincs fent a Discord szerveren.';

  const note = options.getString('indok');
  const reason = `${interaction.user.username}${note ? `: ${note}` : ''}`;
  const suffix = note ? ` Indok: ${note}` : '';
  let done;
  switch (commandName) {
    case 'timeout': {
      const minutes = options.getInteger('perc', true);
      await member.timeout(minutes * 60 * 1000, reason);
      done = `${user} némítva ${minutes} percre.${suffix}`;
      break;
    }
    case 'untimeout':
      await member.timeout(null, reason);
      done = `${user} némítása feloldva.`;
      break;
    case 'kick':
      await member.kick(reason);
      done = `${user} kidobva a szerverről.${suffix}`;
      break;
    case 'ban':
      await guild.members.ban(user.id, { reason });
      done = `${user} kitiltva a szerverről.${suffix}`;
      break;
    case 'unban':
      await guild.members.unban(user.id, reason);
      done = `${user} kitiltása feloldva.`;
      break;
  }
  log.log(`[mod] /${commandName} ${user.username} – ${reason}`);
  return done;
}

// ── Belépési pont ────────────────────────────────────────────────────────────

function errorText(error) {
  if (NO_ACCESS.includes(error.code)) {
    return 'Ehhez nincs jogom. Ellenőrizd a bot jogait a csatornában, és hogy a szerepe az illetőé fölött van-e.';
  }
  if (error.code === UNKNOWN_BAN) return 'Ez az ember nincs kitiltva.';
  return 'A művelet nem sikerült. Próbáld újra.';
}

async function handleModeration(interaction, guild, log = console) {
  const confirmed = interaction.isButton() && interaction.customId === CLEAR_ALL;
  const ours = interaction.isChatInputCommand() && COMMAND_NAMES.includes(interaction.commandName);
  if (interaction.guildId !== guild.id || !(confirmed || ours)) return;
  if (!isLeader(roleIdsOf(interaction.member))) {
    await interaction.reply({ content: NO_PERMISSION, flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.commandName === 'clearchat') {
    await interaction.reply(confirmClear());
    return;
  }

  if (confirmed) await interaction.update({ content: 'Törlés folyamatban…', components: [] });
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let answer;
  try {
    if (confirmed) answer = await clear(interaction, Infinity, log);
    else if (interaction.commandName === 'clear') {
      answer = await clear(interaction, interaction.options.getInteger('szam', true), log);
    } else answer = await moderateMember(interaction, guild, log);
  } catch (error) {
    log.error('[mod]', error.message);
    answer = errorText(error);
  }
  // 15 perc után a Discord már nem engedi szerkeszteni a választ, a művelet ettől még lefutott
  await interaction.editReply(answer).catch((error) => log.error('[mod]', error.message));
}

module.exports = { handleModeration, deleteMessages, COMMANDS, CLEAR_ALL };

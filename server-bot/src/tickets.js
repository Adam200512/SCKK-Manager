// Ticket rendszer: gomb → űrlap → privát szoba. Az állapotot a szoba témája tárolja,
// így a bot újraindítása után is tudja, melyik szoba ticket és ki nyitotta.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, InteractionContextType,
  LabelBuilder, MessageFlags, ModalBuilder, OverwriteType, PermissionFlagsBits, SlashCommandBuilder,
  TextInputBuilder, TextInputStyle,
} = require('discord.js');
const { LEADER_ROLES, isLeader } = require('./roles');
const { roleIdsOf } = require('./sync');

const OPEN = 'sckk:ticket:open';
const CLOSE = 'sckk:ticket:close';
const DELETE = 'sckk:ticket:delete';
const CONFIRMED = ':ok';

const ADMIN_ONLY = 'Ezt csak adminisztrátor használhatja.';
const NO_ACCESS = [50001, 50013];
const COLOR = 0xf5b700;

const P = PermissionFlagsBits;
const ACCESS = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];

const COMMANDS = [
  new SlashCommandBuilder().setName('ticketpanel').setContexts(InteractionContextType.Guild)
    .setDescription('Kiteszi ebbe a szobába a ticketnyitó gombot'),
  new SlashCommandBuilder().setName('behiv').setContexts(InteractionContextType.Guild)
    .setDescription('Behív valakit ebbe a ticketbe')
    .addUserOption((o) => o.setName('user').setDescription('Kit hívsz be').setRequired(true)),
];
const COMMAND_NAMES = COMMANDS.map((c) => c.name);

// ── Állapot és jogosultság ───────────────────────────────────────────────────

const openTopic = (userId) => `SCKK ticket | nyitotta: <@${userId}>`;
const closedTopic = (ownerId, closerId) => `SCKK lezárt ticket | nyitotta: <@${ownerId}> | lezárta: <@${closerId}>`;

// null, ha a szoba nem ticket
function ticketOf(channel) {
  const match = /^SCKK (lezárt )?ticket \| nyitotta: <@(\d+)>/.exec(channel?.topic ?? '');
  return match && { closed: Boolean(match[1]), ownerId: match[2] };
}

const isAdmin = (interaction) => isLeader(roleIdsOf(interaction.member)) ||
  interaction.memberPermissions.has(P.Administrator);

// A Discord Administrator jogúak külön engedély nélkül is látnak minden szobát
function overwrites(guild, botId, memberIds = []) {
  return [
    { id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
    { id: botId, type: OverwriteType.Member, allow: ACCESS },
    ...LEADER_ROLES.map((id) => ({ id, type: OverwriteType.Role, allow: ACCESS })),
    ...memberIds.map((id) => ({ id, type: OverwriteType.Member, allow: ACCESS })),
  ];
}

function channelName(prefix, username) {
  const safe = username.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${prefix}-${safe || 'tag'}`.slice(0, 100);
}

// ── Üzenetek ─────────────────────────────────────────────────────────────────

const button = (id, label, style) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style));
const hidden = (content, components = []) => ({ content, components, flags: MessageFlags.Ephemeral });

const panelMessage = () => ({
  embeds: [new EmbedBuilder().setTitle('Ticket nyitása').setColor(COLOR).setDescription(
    'Kérdésed vagy problémád van? Kattints a gombra, és írd le röviden, miért keresel minket.\n' +
    'Kapsz egy privát szobát, amelyet csak te és az adminisztrátorok láttok.')],
  components: [button(OPEN, 'Ticket nyitása', ButtonStyle.Primary)],
});

const ticketModal = () => new ModalBuilder().setCustomId(OPEN).setTitle('Ticket nyitása').addLabelComponents(
  new LabelBuilder().setLabel('Miért nyitsz ticketet?').setDescription('Írd le röviden.').setTextInputComponent(
    new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph)
      .setMinLength(5).setMaxLength(1000).setRequired(true)));

const CONFIRM = {
  [CLOSE]: ['Biztosan lezárod a ticketet? Utána csak az adminisztrátorok látják a szobát.', 'Igen, lezárom'],
  [DELETE]: ['Biztosan törlöd a szobát? Minden üzenete végleg elvész.', 'Igen, törlöm'],
};

// ── Műveletek ────────────────────────────────────────────────────────────────

const opening = new Set(); // dupla beküldésnél se jöjjön létre két szoba

async function openTicket(interaction, guild, log) {
  const { user } = interaction;
  const existing = guild.channels.cache.find((channel) => {
    const ticket = ticketOf(channel);
    return ticket && !ticket.closed && ticket.ownerId === user.id;
  });
  if (existing) return `Már van nyitott ticketed: ${existing}`;
  if (opening.has(user.id)) return 'A ticketed már készül.';

  opening.add(user.id);
  try {
    const channel = await guild.channels.create({
      name: channelName('ticket', user.username),
      type: ChannelType.GuildText,
      parent: interaction.channel?.parentId ?? null,
      topic: openTopic(user.id),
      permissionOverwrites: overwrites(guild, interaction.client.user.id, [user.id]),
      reason: `Ticket: ${user.username}`,
    });
    await channel.send({
      content: `${user} ${LEADER_ROLES.map((id) => `<@&${id}>`).join(' ')}`,
      allowedMentions: { users: [user.id], roles: LEADER_ROLES },
      embeds: [new EmbedBuilder().setTitle('Új ticket').setColor(COLOR)
        .setDescription(interaction.fields.getTextInputValue('reason'))
        .addFields({ name: 'Nyitotta', value: `${user}` })
        .setFooter({ text: 'Lezárhatja a ticket nyitója vagy egy adminisztrátor.' })
        .setTimestamp()],
      components: [button(CLOSE, 'Ticket lezárása', ButtonStyle.Danger)],
    });
    log.log(`[ticket] Nyitotta: ${user.username} (#${channel.name})`);
    return `Elkészült a ticketed: ${channel}`;
  } finally {
    opening.delete(user.id);
  }
}

async function invite(interaction, guild, log) {
  const { channel } = interaction;
  const ticket = ticketOf(channel);
  if (!ticket || ticket.closed) return 'Ezt csak nyitott ticket szobájában használhatod.';
  const user = interaction.options.getUser('user', true);
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return 'Ez az ember nincs fent a Discord szerveren.';
  if (channel.permissionsFor(member)?.has(P.ViewChannel)) return `${user} már látja ezt a ticketet.`;

  await channel.permissionOverwrites.create(member, {
    ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true,
  }, { reason: `Behívta: ${interaction.user.username}` });
  await channel.send({
    content: `📥 ${interaction.user} behívta ${user} felhasználót a ticketbe.`,
    allowedMentions: { users: [user.id] },
  });
  log.log(`[ticket] ${interaction.user.username} behívta: ${user.username} (#${channel.name})`);
  return 'Behívtam.';
}

// A szoba megmarad az adminisztrátoroknak, a nyitó és a behívottak hozzáférése megszűnik
async function closeTicket(interaction, guild, log) {
  const { channel, user } = interaction;
  const { ownerId } = ticketOf(channel);
  await channel.edit({
    name: channel.name.replace(/^ticket-/, 'lezart-'),
    topic: closedTopic(ownerId, user.id),
    permissionOverwrites: overwrites(guild, interaction.client.user.id),
    reason: `Ticket lezárva: ${user.username}`,
  });
  await channel.send({
    content: `🔒 A ticketet lezárta: ${user}. A szobát már csak az adminisztrátorok látják.`,
    components: [button(DELETE, 'Szoba törlése', ButtonStyle.Danger)],
  });
  log.log(`[ticket] Lezárta: ${user.username} (#${channel.name})`);
  return 'A ticket lezárva.';
}

async function deleteTicket(interaction, log) {
  const { channel, user } = interaction;
  await channel.delete(`Ticket törölve: ${user.username}`);
  log.log(`[ticket] Törölte: ${user.username} (#${channel.name})`);
}

// null, ha mehet; különben a hibaüzenet
function buttonProblem(interaction, action) {
  const ticket = ticketOf(interaction.channel);
  if (!ticket) return 'Ez a szoba nem ticket.';
  if (action === DELETE) {
    if (!isAdmin(interaction)) return ADMIN_ONLY;
    return ticket.closed ? null : 'Előbb zárd le a ticketet.';
  }
  if (ticket.closed) return 'Ez a ticket már le van zárva.';
  return isAdmin(interaction) || interaction.user.id === ticket.ownerId
    ? null
    : 'A ticketet csak a nyitója vagy egy adminisztrátor zárhatja le.';
}

// ── Belépési pont ────────────────────────────────────────────────────────────

function errorText(error) {
  if (NO_ACCESS.includes(error.code)) {
    return 'Ehhez nincs jogom. A botnak kell a Csatornák kezelése és a Szerepek kezelése jog.';
  }
  return 'A művelet nem sikerült. Próbáld újra, vagy szólj egy adminisztrátornak.';
}

// A lassabb műveletek: előbb jelezzük, hogy dolgozunk, aztán kiírjuk az eredményt
async function answer(interaction, job, log) {
  let text;
  try {
    text = await job();
  } catch (error) {
    log.error('[ticket]', error.message);
    text = errorText(error);
  }
  if (text) await interaction.editReply({ content: text, components: [] });
}

async function handleCommand(interaction, guild, log) {
  if (!isAdmin(interaction)) return interaction.reply(hidden(ADMIN_ONLY));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  return answer(interaction, async () => {
    if (interaction.commandName === 'behiv') return invite(interaction, guild, log);
    await interaction.channel.send(panelMessage());
    return 'Kitettem a ticketnyitó gombot.';
  }, log);
}

async function handleButton(interaction, guild, log) {
  if (interaction.customId === OPEN) return interaction.showModal(ticketModal());

  const confirmed = interaction.customId.endsWith(CONFIRMED);
  const action = confirmed ? interaction.customId.slice(0, -CONFIRMED.length) : interaction.customId;
  if (!CONFIRM[action]) return undefined;
  const problem = buttonProblem(interaction, action);
  if (!confirmed) {
    if (problem) return interaction.reply(hidden(problem));
    const [question, label] = CONFIRM[action];
    return interaction.reply(hidden(question, [button(action + CONFIRMED, label, ButtonStyle.Danger)]));
  }
  if (problem) return interaction.update({ content: problem, components: [] });
  await interaction.update({ content: 'Dolgozom rajta…', components: [] });
  return answer(interaction, () => (action === CLOSE
    ? closeTicket(interaction, guild, log)
    : deleteTicket(interaction, log)), log);
}

async function handleTickets(interaction, guild, log = console) {
  if (interaction.guildId !== guild.id) return;
  if (interaction.isChatInputCommand()) {
    if (COMMAND_NAMES.includes(interaction.commandName)) await handleCommand(interaction, guild, log);
  } else if (interaction.isButton()) {
    await handleButton(interaction, guild, log);
  } else if (interaction.isModalSubmit() && interaction.customId === OPEN) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await answer(interaction, () => openTicket(interaction, guild, log), log);
  }
}

module.exports = { handleTickets, ticketOf, panelMessage, ticketModal, COMMANDS, OPEN, CLOSE, DELETE, CONFIRMED };

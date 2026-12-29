// A személyzeti panel: Felvétel és Kirúgás gomb, mindkettő egy-egy űrlapot nyit.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, MessageFlags,
  ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder,
} = require('discord.js');
const { CHANNELS, DIVISION_ROLES, RANKS } = require('./config');
const {
  isEmployee, isLeader, isDirector, rolesAfterHire, rolesAfterFire,
} = require('./roles');
const { roleIdsOf } = require('./sync');

const HIRE = 'sckk:hire';
const FIRE = 'sckk:fire';
const NO_PERMISSION = 'Ezt csak Operatív vezető vagy Igazgató használhatja.';

function panelMessage() {
  return {
    embeds: [new EmbedBuilder()
      .setTitle('SCKK személyzet')
      .setColor(0xf5b700)
      .setDescription(
        '**Felvétel:** kiválasztod az embert, a részleget és a rangot, a bot pedig beállítja a szerepeit.\n' +
        '**Kirúgás:** a bot leveszi a céges szerepeket. Az illető a Discord szerveren marad.'
      )],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(HIRE).setLabel('Felvétel').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(FIRE).setLabel('Kirúgás').setStyle(ButtonStyle.Danger),
    )],
  };
}

const hasButton = (message, botId, matches) => message.author.id === botId &&
  message.components.some((row) => row.components?.some((c) => c.customId && matches(c.customId)));
const isPanel = (message, botId) => hasButton(message, botId, (id) => id === HIRE);
// A bot bármely működő gombja (személyzeti panel, ticketek): ezeket a /clear meghagyja
const isControl = (message, botId) => hasButton(message, botId, (id) => id.startsWith('sckk:'));

// Újraindításkor a meglévő panelt frissíti, nem tesz ki másikat
async function ensurePanel(client) {
  const channel = await client.channels.fetch(CHANNELS.panel);
  const recent = await channel.messages.fetch({ limit: 100 });
  const existing = recent.find((message) => isPanel(message, client.user.id));
  if (existing) await existing.edit(panelMessage());
  else await channel.send(panelMessage());
}

const userLabel = (text) => new LabelBuilder().setLabel(text).setUserSelectMenuComponent(
  new UserSelectMenuBuilder().setCustomId('user').setPlaceholder('Válassz embert').setRequired(true));

const selectLabel = (text, id, names) => new LabelBuilder().setLabel(text).setStringSelectMenuComponent(
  new StringSelectMenuBuilder().setCustomId(id).setPlaceholder('Válassz').setRequired(true)
    .addOptions(names.map((name) => ({ label: name, value: name }))));

const hireModal = () => new ModalBuilder().setCustomId(HIRE).setTitle('Tag felvétele').addLabelComponents(
  userLabel('Kit veszel fel?'),
  selectLabel('Részleg', 'division', Object.keys(DIVISION_ROLES)),
  selectLabel('Rang', 'rank', RANKS.filter((r) => r.hireable).map((r) => r.name)),
);

const fireModal = () => new ModalBuilder().setCustomId(FIRE).setTitle('Tag kirúgása').addLabelComponents(
  userLabel('Kit rúgsz ki?'),
  new LabelBuilder().setLabel('Indok (nem kötelező)').setTextInputComponent(
    new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Short).setMaxLength(200).setRequired(false)),
);

// null, ha mehet; különben a hibaüzenet
function hireProblem(target) {
  if (target.user.bot) return 'Botot nem lehet felvenni.';
  if (isEmployee(roleIdsOf(target))) return `${target} már az SCKK tagja.`;
  return null;
}

function fireProblem(actor, target) {
  const roles = roleIdsOf(target);
  if (target.id === actor.id) return 'Saját magadat nem rúghatod ki.';
  if (!isEmployee(roles)) return `${target} nem tagja az SCKK-nak.`;
  if (isLeader(roles) && !isDirector(roleIdsOf(actor))) return 'Vezetőt csak Igazgató rúghat ki.';
  return null;
}

async function submit(interaction, guild, log) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { fields } = interaction;
  const hiring = interaction.customId === HIRE;
  const userId = fields.getSelectedUsers('user', true).firstKey();

  // Friss adatból dolgozunk, a jogosultságot is újra ellenőrizzük
  const actor = await guild.members.fetch({ user: interaction.user.id, force: true });
  if (!isLeader(roleIdsOf(actor))) return interaction.editReply(NO_PERMISSION);
  const target = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
  if (!target) return interaction.editReply('Ez az ember nincs fent a Discord szerveren.');

  const problem = hiring ? hireProblem(target) : fireProblem(actor, target);
  if (problem) return interaction.editReply(problem);

  let roles;
  let done;
  if (hiring) {
    const [division] = fields.getStringSelectValues('division');
    const [rank] = fields.getStringSelectValues('rank');
    roles = rolesAfterHire(roleIdsOf(target), division, rank);
    done = `Felvetted: ${target}. Részleg: ${division}, rang: ${rank}.`;
  } else {
    roles = rolesAfterFire(roleIdsOf(target));
    done = `Kirúgtad: ${target}. A céges szerepeit levettem.`;
  }
  // Az @everyone szerep a szerver azonosítója, azt nem lehet elküldeni
  roles = roles.filter((id) => id !== guild.id);

  const note = hiring ? '' : fields.getTextInputValue('reason').trim();
  const reason = `${hiring ? 'Felvette' : 'Kirúgta'}: ${interaction.user.username}${note ? ` – ${note}` : ''}`;
  try {
    await target.roles.set(roles, reason);
  } catch (error) {
    log.error('[panel]', error.message);
    return interaction.editReply(error.code === 50013
      ? 'Nincs jogom átállítani a szerepeit. A bot szerepét a kezelt szerepek fölé kell húzni a szerver beállításaiban.'
      : 'A szerepek beállítása nem sikerült. Próbáld újra.');
  }
  log.log(`[panel] ${target.user.username}: ${reason}`);
  return interaction.editReply(done);
}

async function handleInteraction(interaction, guild, log = console) {
  if (interaction.guildId !== guild.id || ![HIRE, FIRE].includes(interaction.customId)) return;
  if (interaction.isButton()) {
    if (!isLeader(roleIdsOf(interaction.member))) {
      await interaction.reply({ content: NO_PERMISSION, flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.showModal(interaction.customId === HIRE ? hireModal() : fireModal());
  } else if (interaction.isModalSubmit()) {
    await submit(interaction, guild, log);
  }
}

module.exports = { ensurePanel, isControl, handleInteraction, panelMessage, hireModal, fireModal, HIRE, FIRE };

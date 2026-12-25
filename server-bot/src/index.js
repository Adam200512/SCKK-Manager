const { Client, Events, GatewayIntentBits, Partials } = require('discord.js');
const { GUILD_ID, JOIN_ROLE } = require('./config');
const { createApi } = require('./api');
const { createSync } = require('./sync');
const { ensurePanel, handleInteraction } = require('./panel');
const { registerCommands, handleModeration } = require('./moderation');
const { postPending } = require('./closing');

const FULL_SYNC_MS = 10 * 60 * 1000;
const CLOSING_POLL_MS = 5000;

for (const name of ['DISCORD_BOT_TOKEN', 'API_URL', 'API_KEY']) {
  if (!process.env[name]) {
    console.error(`Hiányzó beállítás: ${name}`);
    process.exit(1);
  }
}

const api = createApi({ url: process.env.API_URL, key: process.env.API_KEY });
const sync = createSync(api);
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  partials: [Partials.GuildMember], // a gyorsítótárban nem lévő tagok kilépése is megérkezzen
  allowedMentions: { parse: [] },
});

const ours = (member) => member.guild.id === GUILD_ID;
const report = (area) => (error) => console.error(`[${area}]`, error.message);

client.once(Events.ClientReady, async () => {
  console.log(`Bejelentkezve: ${client.user.tag}`);
  const guild = await client.guilds.fetch(GUILD_ID).catch(() => null);
  if (!guild) {
    console.error('A bot nincs bent az SCKK Discord szerveren. Hívd meg, majd indítsd újra.');
    return;
  }

  client.on(Events.InteractionCreate, (interaction) => {
    handleInteraction(interaction, guild).catch(report('panel'));
    handleModeration(interaction, guild).catch(report('mod'));
  });
  await registerCommands(guild).catch(report('mod'));
  await ensurePanel(client).catch(report('panel'));

  sync.fullSync(guild);
  setInterval(() => sync.fullSync(guild), FULL_SYNC_MS);

  const pollClosing = async () => {
    await postPending(client, api).catch(report('closing'));
    setTimeout(pollClosing, CLOSING_POLL_MS);
  };
  pollClosing();
});

client.on(Events.GuildMemberAdd, async (member) => {
  if (!ours(member) || member.user.bot) return;
  await member.roles.add(JOIN_ROLE, 'Automata rang belépéskor').catch(report('join'));
});
client.on(Events.GuildMemberUpdate, (_, member) => { if (ours(member)) sync.updateMember(member); });
client.on(Events.GuildMemberRemove, (member) => { if (ours(member)) sync.removeMember(member.id); });
client.on(Events.Error, report('discord'));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => client.destroy().finally(() => process.exit(0)));
}

client.login(process.env.DISCORD_BOT_TOKEN).catch((error) => {
  console.error('A bejelentkezés nem sikerült:', error.message);
  process.exit(1);
});

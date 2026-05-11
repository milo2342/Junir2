import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  Events,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder,
} from "discord.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const RECIPIENTS_FILE = path.join(DATA_DIR, "dm-recipients.json");
const ADMINS_FILE = path.join(DATA_DIR, "admins.json");
const LOG_FILE = path.join(DATA_DIR, "message-log.json");

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadSet(file) {
  try {
    ensureDataDir();
    if (!fs.existsSync(file)) return new Set();
    return new Set(JSON.parse(fs.readFileSync(file, "utf-8")));
  } catch {
    return new Set();
  }
}

function saveSet(file, set) {
  ensureDataDir();
  fs.writeFileSync(file, JSON.stringify([...set]), "utf-8");
}

function loadLog() {
  try {
    ensureDataDir();
    if (!fs.existsSync(LOG_FILE)) return [];
    return JSON.parse(fs.readFileSync(LOG_FILE, "utf-8"));
  } catch {
    return [];
  }
}

function appendLog(entry) {
  ensureDataDir();
  const log = loadLog();
  log.push(entry);
  fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2), "utf-8");
}

const token = process.env.DISCORD_BOT_TOKEN;
if (!token) {
  console.error("DISCORD_BOT_TOKEN is not set.");
  process.exit(1);
}

const BOT_OWNER_ID = process.env.BOT_OWNER_ID ?? "";

const recipients = loadSet(RECIPIENTS_FILE);
const admins = loadSet(ADMINS_FILE);

function isOwner(userId) {
  return BOT_OWNER_ID !== "" && userId === BOT_OWNER_ID;
}

function isAdmin(userId) {
  return isOwner(userId) || admins.has(userId);
}

function isRecipient(userId) {
  return recipients.has(userId);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,
  ],
});

const commands = [
  new SlashCommandBuilder()
    .setName("panel")
    .setDescription("Open the bot control panel.")
    .toJSON(),
  new SlashCommandBuilder()
    .setName("myperms")
    .setDescription("Check what level of access you have in this bot.")
    .toJSON(),
];

client.once(Events.ClientReady, async (readyClient) => {
  const clientId = readyClient.user.id;
  console.log(`Logged in as ${readyClient.user.tag} (ID: ${clientId})`);

  const addToServerUrl =
    `https://discord.com/api/oauth2/authorize` +
    `?client_id=${clientId}&permissions=67584&scope=bot%20applications.commands`;
  const addToAppsUrl =
    `https://discord.com/api/oauth2/authorize` +
    `?client_id=${clientId}&integration_type=1&scope=applications.commands`;

  console.log(`\n--- BOT INVITE LINKS ---`);
  console.log(`Add to Server: ${addToServerUrl}`);
  console.log(`Add to Apps:   ${addToAppsUrl}`);
  console.log(`------------------------\n`);

  const rest = new REST({ version: "10" }).setToken(token);
  try {
    console.log("Registering slash commands globally...");
    await rest.put(Routes.applicationCommands(clientId), { body: commands });
    console.log("Slash commands registered.");
  } catch (err) {
    console.error("Failed to register slash commands:", err);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === "panel") await handlePanel(interaction);
    if (interaction.commandName === "myperms") {
      const userId = interaction.user.id;
      let level, description;
      if (isOwner(userId)) {
        level = "👑 Bot Owner";
        description = "You have full control — manage admins, recipients, broadcast, and view logs.";
      } else if (isAdmin(userId)) {
        level = "🛡️ Admin";
        description = "You can add/remove recipients, broadcast messages, and view the DM log.";
      } else if (isRecipient(userId)) {
        level = "📬 Recipient";
        description = "You receive forwarded DMs and can reply using `!reply <Discord ID> <message>`.";
      } else {
        level = "🌐 Public";
        description = "You can DM the bot and your message will be forwarded. You cannot reply or manage the bot.";
      }
      await interaction.reply({ content: `**Your permission level:** ${level}\n${description}`, ephemeral: true });
    }
    return;
  }
  if (interaction.isButton()) { await handleButton(interaction); return; }
  if (interaction.isModalSubmit()) { await handleModal(interaction); }
});

async function handlePanel(interaction) {
  const userId = interaction.user.id;
  if (!isAdmin(userId)) {
    await interaction.reply({ content: "You don't have permission to use the panel.", ephemeral: true });
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle("Bot Control Panel")
    .setColor(0x5865f2)
    .setDescription(isOwner(userId) ? "**Owner Panel** — manage admins and recipients." : "**Admin Panel** — manage recipients.")
    .addFields(
      { name: "Recipients", value: `${recipients.size}`, inline: true },
      { name: "Admins", value: `${admins.size}`, inline: true },
      { name: "DMs Logged", value: `${loadLog().length}`, inline: true }
    )
    .setTimestamp();

  const recipientRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("p_add_recipient").setLabel("Add Recipient").setStyle(ButtonStyle.Success).setEmoji("➕"),
    new ButtonBuilder().setCustomId("p_remove_recipient").setLabel("Remove Recipient").setStyle(ButtonStyle.Danger).setEmoji("➖"),
    new ButtonBuilder().setCustomId("p_list_recipients").setLabel("List Recipients").setStyle(ButtonStyle.Secondary).setEmoji("📋"),
  );

  const ownerRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("p_add_admin").setLabel("Add Admin").setStyle(ButtonStyle.Success).setEmoji("🛡️"),
    new ButtonBuilder().setCustomId("p_remove_admin").setLabel("Remove Admin").setStyle(ButtonStyle.Danger).setEmoji("🗑️"),
    new ButtonBuilder().setCustomId("p_list_admins").setLabel("List Admins").setStyle(ButtonStyle.Secondary).setEmoji("👥"),
  );

  const utilRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("p_broadcast").setLabel("Broadcast").setStyle(ButtonStyle.Primary).setEmoji("📢"),
    new ButtonBuilder().setCustomId("p_view_log").setLabel("View Log").setStyle(ButtonStyle.Secondary).setEmoji("📜"),
  );

  const components = isOwner(userId) ? [recipientRow, ownerRow, utilRow] : [recipientRow, utilRow];
  await interaction.reply({ embeds: [embed], components, ephemeral: true });
}

async function handleButton(interaction) {
  const userId = interaction.user.id;
  const ownerOnly = ["p_add_admin", "p_remove_admin", "p_list_admins"];

  if (ownerOnly.includes(interaction.customId)) {
    if (!isOwner(userId)) {
      await interaction.reply({ content: "Only the bot owner can manage admins.", ephemeral: true });
      return;
    }
  } else if (!isAdmin(userId)) {
    await interaction.reply({ content: "You don't have permission to do that.", ephemeral: true });
    return;
  }

  switch (interaction.customId) {
    case "p_add_recipient":
      await interaction.showModal(buildModal("modal_add_recipient", "Add Recipient", "user_id", "Discord User ID", "e.g. 123456789012345678"));
      break;
    case "p_remove_recipient":
      await interaction.showModal(buildModal("modal_remove_recipient", "Remove Recipient", "user_id", "Discord User ID", "e.g. 123456789012345678"));
      break;
    case "p_list_recipients":
      await interaction.deferReply({ ephemeral: true });
      await interaction.editReply({ content: await buildUserList(recipients, "Recipients") });
      break;
    case "p_add_admin":
      await interaction.showModal(buildModal("modal_add_admin", "Add Admin", "user_id", "Discord User ID", "e.g. 123456789012345678"));
      break;
    case "p_remove_admin":
      await interaction.showModal(buildModal("modal_remove_admin", "Remove Admin", "user_id", "Discord User ID", "e.g. 123456789012345678"));
      break;
    case "p_list_admins":
      await interaction.deferReply({ ephemeral: true });
      await interaction.editReply({ content: await buildUserList(admins, "Admins") });
      break;
    case "p_broadcast": {
      const modal = new ModalBuilder().setCustomId("modal_broadcast").setTitle("Broadcast Message");
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId("broadcast_message").setLabel("Message")
            .setStyle(TextInputStyle.Paragraph).setPlaceholder("Type your broadcast message here...").setMaxLength(1900).setRequired(true)
        )
      );
      await interaction.showModal(modal);
      break;
    }
    case "p_view_log": {
      await interaction.deferReply({ ephemeral: true });
      const log = loadLog();
      if (log.length === 0) { await interaction.editReply({ content: "No DMs logged yet." }); return; }
      const recent = log.slice(-10).reverse();
      const lines = recent.map((e) => {
        const ts = new Date(e.timestamp).toLocaleString("en-US", { timeZone: "UTC" });
        return `**[${ts} UTC]** ${e.senderTag} (\`${e.senderId}\`)\n> ${e.content.slice(0, 200)}${e.content.length > 200 ? "…" : ""}`;
      });
      await interaction.editReply({ content: `**Last ${recent.length} DM(s) (newest first):**\n\n${lines.join("\n\n")}` });
      break;
    }
  }
}

async function handleModal(interaction) {
  const userId = interaction.user.id;
  const ownerOnly = ["modal_add_admin", "modal_remove_admin"];

  if (ownerOnly.includes(interaction.customId)) {
    if (!isOwner(userId)) {
      await interaction.reply({ content: "Only the bot owner can manage admins.", ephemeral: true });
      return;
    }
  } else if (!isAdmin(userId)) {
    await interaction.reply({ content: "You don't have permission.", ephemeral: true });
    return;
  }

  switch (interaction.customId) {
    case "modal_add_recipient": {
      const id = interaction.fields.getTextInputValue("user_id").trim();
      if (recipients.has(id)) { await interaction.reply({ content: `\`${id}\` is already a recipient.`, ephemeral: true }); return; }
      try {
        const user = await client.users.fetch(id);
        recipients.add(id); saveSet(RECIPIENTS_FILE, recipients);
        await interaction.reply({ content: `**${user.tag}** added as a recipient.`, ephemeral: true });
      } catch { await interaction.reply({ content: `Could not find user \`${id}\`. Check the ID.`, ephemeral: true }); }
      break;
    }
    case "modal_remove_recipient": {
      const id = interaction.fields.getTextInputValue("user_id").trim();
      if (!recipients.has(id)) { await interaction.reply({ content: `\`${id}\` is not a recipient.`, ephemeral: true }); return; }
      recipients.delete(id); saveSet(RECIPIENTS_FILE, recipients);
      await interaction.reply({ content: `User \`${id}\` removed from recipients.`, ephemeral: true });
      break;
    }
    case "modal_add_admin": {
      const id = interaction.fields.getTextInputValue("user_id").trim();
      if (admins.has(id)) { await interaction.reply({ content: `\`${id}\` is already an admin.`, ephemeral: true }); return; }
      try {
        const user = await client.users.fetch(id);
        admins.add(id); saveSet(ADMINS_FILE, admins);
        await interaction.reply({ content: `**${user.tag}** added as an admin.`, ephemeral: true });
      } catch { await interaction.reply({ content: `Could not find user \`${id}\`. Check the ID.`, ephemeral: true }); }
      break;
    }
    case "modal_remove_admin": {
      const id = interaction.fields.getTextInputValue("user_id").trim();
      if (!admins.has(id)) { await interaction.reply({ content: `\`${id}\` is not an admin.`, ephemeral: true }); return; }
      admins.delete(id); saveSet(ADMINS_FILE, admins);
      await interaction.reply({ content: `User \`${id}\` removed from admins.`, ephemeral: true });
      break;
    }
    case "modal_broadcast": {
      const msg = interaction.fields.getTextInputValue("broadcast_message").trim();
      if (recipients.size === 0) { await interaction.reply({ content: "No recipients to broadcast to.", ephemeral: true }); return; }
      await interaction.deferReply({ ephemeral: true });
      const text = `**📢 Broadcast from (${interaction.user.tag} | ID: ${userId})**\n${msg}`;
      let ok = 0, fail = 0;
      for (const id of recipients) {
        try { const u = await client.users.fetch(id); await u.send(text); ok++; } catch { fail++; }
      }
      await interaction.editReply({ content: `Broadcast sent to **${ok}** recipient(s).${fail > 0 ? ` (${fail} unreachable)` : ""}` });
      break;
    }
  }
}

async function buildUserList(set, label) {
  if (set.size === 0) return `No ${label.toLowerCase()} added yet.`;
  const lines = [];
  for (const id of set) {
    try { const user = await client.users.fetch(id); lines.push(`• **${user.tag}** — \`${id}\``); }
    catch { lines.push(`• Unknown user — \`${id}\``); }
  }
  return `**${label} (${set.size}):**\n${lines.join("\n")}`;
}

function buildModal(customId, title, inputId, label, placeholder) {
  const modal = new ModalBuilder().setCustomId(customId).setTitle(title);
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(inputId).setLabel(label)
        .setStyle(TextInputStyle.Short).setPlaceholder(placeholder).setRequired(true)
    )
  );
  return modal;
}

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;
  const isDM = message.channel.type === ChannelType.DM;
  if (isDM) { await handleIncomingDM(message); return; }
  if (message.content.startsWith("!reply ")) { await handleReply(message); }
});

async function handleIncomingDM(message) {
  const { id: senderId, tag: senderTag } = message.author;
  const content = message.content;

  appendLog({ senderId, senderTag, content, timestamp: new Date().toISOString() });

  if (recipients.size === 0) {
    await message.author.send("No one is set up to receive messages yet. Please contact the bot admin.");
    return;
  }

  const forwardText =
    `**Received DM from (${senderTag} | ID: ${senderId})**\n` +
    `Message: ${content}\n\n` +
    `To reply, use: \`!reply ${senderId} Your message here\``;

  let ok = 0, fail = 0;
  for (const recipientId of recipients) {
    if (recipientId === senderId && !isOwner(senderId)) continue;
    try { const user = await client.users.fetch(recipientId); await user.send(forwardText); ok++; }
    catch { fail++; console.warn(`Could not DM recipient ${recipientId}`); }
  }

  await message.author.send(
    ok > 0
      ? `Your message was forwarded to ${ok} recipient(s).${fail > 0 ? ` (${fail} unreachable)` : ""}`
      : "Your message could not be delivered — recipients may have DMs disabled."
  );
}

async function handleReply(message) {
  if (!isRecipient(message.author.id)) {
    await message.reply("Only added recipients can send replies.");
    return;
  }

  const parts = message.content.slice("!reply ".length).trim();
  const spaceIndex = parts.indexOf(" ");
  if (spaceIndex === -1) { await message.reply("Usage: `!reply <Discord ID> <your message>`"); return; }

  const targetId = parts.slice(0, spaceIndex).trim();
  const replyContent = parts.slice(spaceIndex + 1).trim();
  if (!replyContent) { await message.reply("Please include a message after the Discord ID."); return; }

  try {
    const targetUser = await client.users.fetch(targetId);
    await targetUser.send(`**Reply from (${message.author.tag} | ID: ${message.author.id})**\nMessage: ${replyContent}`);
    await message.reply(`Your reply was sent to ${targetUser.tag}.`);
  } catch {
    await message.reply(`Could not send to \`${targetId}\`. They may have DMs disabled or the ID is invalid.`);
  }
}

client.login(token);

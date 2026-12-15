
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  Events
} = require("discord.js");

const fs = require("node:fs");
const crypto = require("node:crypto");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;

if (!TOKEN || !CLIENT_ID) {
  throw new Error("Missing DISCORD_TOKEN or CLIENT_ID");
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

const DB_FILE = "./data.json";

function loadDB() {
  try {
    const data = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    if (data.guilds) return data;
  } catch {}

  return { guilds: {} };
}

let db = loadDB();

function saveDB() {
  const temp = DB_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, DB_FILE);
}

function getGuildData(guildId) {
  if (!db.guilds[guildId]) {
    db.guilds[guildId] = {
      queue: [],
      hits: [],
      channelId: null
    };
    saveDB();
  }

  return db.guilds[guildId];
}

function validName(name) {
  return /^[a-z0-9]{4}$/i.test(name);
}

function generateName(mode) {
  const chars = {
    mixed: "abcdefghijklmnopqrstuvwxyz0123456789",
    letters: "abcdefghijklmnopqrstuvwxyz",
    numbers: "0123456789"
  };

  const alphabet = chars[mode] || chars.mixed;

  return Array.from(
    { length: 4 },
    () => alphabet[crypto.randomInt(alphabet.length)]
  ).join("");
}

// SLASH COMMANDS

const commands = [
  new SlashCommandBuilder()
    .setName("generate")
    .setDescription("Generate 4-character candidates")
    .addIntegerOption(o =>
      o.setName("amount")
        .setDescription("Number of candidates")
        .setMinValue(1)
        .setMaxValue(50)
        .setRequired(false)
    )
    .addStringOption(o =>
      o.setName("mode")
        .setDescription("Character style")
        .setRequired(false)
        .addChoices(
          { name: "Letters + numbers", value: "mixed" },
          { name: "Letters only", value: "letters" },
          { name: "Numbers only", value: "numbers" }
        )
    ),

  new SlashCommandBuilder()
    .setName("hit")
    .setDescription("Record a manually verified username")
    .addStringOption(o =>
      o.setName("username")
        .setDescription("Four-character username")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("queueadd")
    .setDescription("Add username to Queue")
    .addStringOption(o =>
      o.setName("username")
        .setDescription("Four-character username")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("queuelist")
    .setDescription("Show Queue"),

  new SlashCommandBuilder()
    .setName("queueremove")
    .setDescription("Remove username from Queue")
    .addStringOption(o =>
      o.setName("username")
        .setDescription("Username to remove")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("setchannel")
    .setDescription("Set the notification channel")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),

  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show bot commands")
].map(command => command.toJSON());

// REGISTER COMMANDS

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);

  const route = GUILD_ID
    ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID)
    : Routes.applicationCommands(CLIENT_ID);

  await rest.put(route, { body: commands });

  console.log(
    GUILD_ID
      ? "Guild slash commands registered."
      : "Global slash commands registered."
  );
}

// NOTIFICATION

async function sendHitNotification(guildId, username, user) {
  const data = getGuildData(guildId);

  if (!data.channelId) return;

  try {
    const channel = await client.channels.fetch(data.channelId);

    if (!channel || !channel.isTextBased()) return;

    const embed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle("🥥 0PA8 — Username HIT!")
      .setDescription(`Username: **\`${username}\`**`)
      .addFields(
        {
          name: "Confirmed by",
          value: `${user}`,
          inline: true
        },
        {
          name: "Status",
          value: "Manually confirmed",
          inline: true
        }
      )
      .setTimestamp();

    await channel.send({ embeds: [embed] });
  } catch (error) {
    console.error("Notification error:", error.message);
  }
}

// READY

client.once(Events.ClientReady, async readyClient => {
  console.log(`🥥 0PA8 online: ${readyClient.user.tag}`);

  try {
    await registerCommands();
  } catch (error) {
    console.error("Command registration failed:", error);
  }
});

// INTERACTIONS

client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;
  if (!interaction.guildId) {
    return interaction.reply({
      content: "Please use this command inside a server.",
      ephemeral: true
    });
  }

  const guildId = interaction.guildId;
  const data = getGuildData(guildId);
  const command = interaction.commandName;

  try {
    // GENERATE

    if (command === "generate") {
      const amount =
        interaction.options.getInteger("amount") || 10;

      const mode =
        interaction.options.getString("mode") || "mixed";

      const names = new Set();

      while (names.size < amount) {
        const name = generateName(mode);

        if (
          !data.queue.includes(name) &&
          !data.hits.some(hit => hit.username === name)
        ) {
          names.add(name);
        }
      }

      const embed = new EmbedBuilder()
        .setColor(0x8b5a2b)
        .setTitle("🥥 0PA8 — 4C Generator")
        .setDescription(
          [...names].map(name => `\`${name}\``).join("\n")
        )
        .setFooter({
          text: `${names.size} candidates generated`
        });

      return interaction.reply({
        embeds: [embed],
        ephemeral: true
      });
    }

    // QUEUE ADD

    if (command === "queueadd") {
      const username = interaction.options
        .getString("username")
        .trim()
        .toLowerCase();

      if (!validName(username)) {
        return interaction.reply({
          content: "Username must contain exactly 4 letters or numbers.",
          ephemeral: true
        });
      }

      if (data.queue.includes(username)) {
        return interaction.reply({
          content: `\`${username}\` is already in Queue.`,
          ephemeral: true
        });
      }

      data.queue.push(username);
      saveDB();

      return interaction.reply({
        content: `🥥 Added \`${username}\` to Queue.`
      });
    }

    // QUEUE LIST

    if (command === "queuelist") {
      const names = data.queue;

      const embed = new EmbedBuilder()
        .setColor(0x8b5a2b)
        .setTitle("🥥 0PA8 — Queue")
        .setDescription(
          names.length
            ? names.slice(0, 40)
                .map((name, index) =>
                  `\`${index + 1}.\` \`${name}\``
                ).join("\n")
            : "Queue is empty."
        )
        .setFooter({
          text: `Total: ${names.length} usernames`
        });

      return interaction.reply({
        embeds: [embed],
        ephemeral: true
      });
    }

    // QUEUE REMOVE

    if (command === "queueremove") {
      const username = interaction.options
        .getString("username")
        .trim()
        .toLowerCase();

      if (!data.queue.includes(username)) {
        return interaction.reply({
          content: `\`${username}\` was not found in Queue.`,
          ephemeral: true
        });
      }

      data.queue = data.queue.filter(
        name => name !== username
      );

      saveDB();

      return interaction.reply({
        content: `Removed \`${username}\` from Queue.`
      });
    }

    // HIT

    if (command === "hit") {
      const username = interaction.options
        .getString("username")
        .trim()
        .toLowerCase();

      if (!validName(username)) {
        return interaction.reply({
          content: "Username must contain exactly 4 characters.",
          ephemeral: true
        });
      }

      if (
        data.hits.some(hit => hit.username === username)
      ) {
        return interaction.reply({
          content: "This username was already recorded.",
          ephemeral: true
        });
      }

      data.hits.push({
        username,
        userId: interaction.user.id,
        time: new Date().toISOString()
      });

      data.queue = data.queue.filter(
        name => name !== username
      );

      saveDB();

      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle("🥥 0PA8 — Username recorded")
        .addFields(
          {
            name: "Username",
            value: `\`${username}\``
          },
          {
            name: "Status",
            value: "Manually confirmed by user"
          }
        )
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });

      await sendHitNotification(
        guildId,
        username,
        interaction.user
      );

      return;
    }

    // SET CHANNEL

    if (command === "setchannel") {
      if (
        !interaction.memberPermissions?.has(
          PermissionFlagsBits.ManageGuild
        )
      ) {
        return interaction.reply({
          content: "You need Manage Server permission.",
          ephemeral: true
        });
      }

      data.channelId = interaction.channelId;
      saveDB();

      return interaction.reply({
        content: "🥥 This channel is now the 0PA8 notification channel."
      });
    }

    // HELP

    if (command === "help") {
      const embed = new EmbedBuilder()
        .setColor(0x8b5a2b)
        .setTitle("🥥 0PA8 4C BOT")
        .setDescription(
          [
            "`/generate` — Generate 4C candidates",
            "`/hit` — Record manually verified username",
            "`/queueadd` — Add username to Queue",
            "`/queuelist` — Show Queue",
            "`/queueremove` — Remove username",
            "`/setchannel` — Set notification channel",
            "`/help` — Show commands"
          ].join("\n\n")
        );

      return interaction.reply({
        embeds: [embed],
        ephemeral: true
      });
    }

  } catch (error) {
    console.error("Command error:", error);

    const response = {
      content: "An error occurred. Please try again.",
      ephemeral: true
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(response).catch(() => {});
    } else {
      await interaction.reply(response).catch(() => {});
    }
  }
});

client.login(TOKEN);

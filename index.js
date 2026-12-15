
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder
} = require("discord.js");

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

const commands = [
  new SlashCommandBuilder()
    .setName("generate")
    .setDescription("Generate random 4-character usernames")
    .addIntegerOption(option =>
      option
        .setName("amount")
        .setDescription("Number of names (1-20)")
        .setMinValue(1)
        .setMaxValue(20)
    )
    .addStringOption(option =>
      option
        .setName("mode")
        .setDescription("Character style")
        .addChoices(
          { name: "Letters + numbers", value: "mixed" },
          { name: "Letters only", value: "letters" },
          { name: "Numbers only", value: "numbers" }
        )
    ),

  new SlashCommandBuilder()
    .setName("hit")
    .setDescription("Record a username you manually confirmed")
    .addStringOption(option =>
      option
        .setName("username")
        .setDescription("Four-character username")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show bot commands")
].map(command => command.toJSON());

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

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);

  const rest = new REST({ version: "10" }).setToken(TOKEN);

  try {
    const route = GUILD_ID
      ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID)
      : Routes.applicationCommands(CLIENT_ID);

    await rest.put(route, { body: commands });

    console.log("Slash commands registered.");
  } catch (error) {
    console.error("Command registration failed:", error);
  }
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "generate") {
    const amount = interaction.options.getInteger("amount") || 10;
    const mode = interaction.options.getString("mode") || "mixed";

    const names = new Set();

    while (names.size < amount) {
      names.add(generateName(mode));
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

  if (interaction.commandName === "hit") {
    const username = interaction.options
      .getString("username")
      .toLowerCase();

    if (!/^[a-z0-9]{4}$/.test(username)) {
      return interaction.reply({
        content: "Username must contain exactly 4 letters/numbers.",
        ephemeral: true
      });
    }

    const embed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle("🥥 0PA8 — Username recorded")
      .setDescription(`**Username:** \`${username}\``)
      .addFields({
        name: "Status",
        value: "Manually confirmed by user"
      })
      .setTimestamp();

    return interaction.reply({ embeds: [embed] });
  }

  if (interaction.commandName === "help") {
    return interaction.reply({
      content:
        "**🥥 0PA8 4C BOT**\n" +
        "`/generate` — Generate 4-character names\n" +
        "`/hit username:` — Record a manually confirmed name\n" +
        "`/help` — Show help",
      ephemeral: true
    });
  }
});

client.login(TOKEN);

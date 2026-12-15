
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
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
    return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  } catch {
    return { queue: [], hits: [], channelId: null };
  }
}

let db = loadDB();

function saveDB() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

const commands = [
  new SlashCommandBuilder()
    .setName("generate")
    .setDescription("Tạo username 4 ký tự")
    .addIntegerOption(o =>
      o.setName("amount")
        .setDescription("Số lượng")
        .setMinValue(1)
        .setMaxValue(50)
    )
    .addStringOption(o =>
      o.setName("mode")
        .setDescription("Kiểu username")
        .addChoices(
          { name: "Chữ + số", value: "mixed" },
          { name: "Chỉ chữ", value: "letters" },
          { name: "Chỉ số", value: "numbers" }
        )
    ),

  new SlashCommandBuilder()
    .setName("queue")
    .setDescription("Quản lý danh sách 4C")
    .addSubcommand(s =>
      s.setName("add")
        .setDescription("Thêm tên vào Queue")
        .addStringOption(o =>
          o.setName("username")
            .setDescription("Tên 4 ký tự")
            .setRequired(true)
        )
    )
    .addSubcommand(s =>
      s.setName("remove")
        .setDescription("Xóa tên khỏi Queue")
        .addStringOption(o =>
          o.setName("username")
            .setDescription("Tên cần xóa")
            .setRequired(true)
        )
    )
    .addSubcommand(s =>
      s.setName("list")
        .setDescription("Xem Queue")
    ),

  new SlashCommandBuilder()
    .setName("hit")
    .setDescription("Ghi nhận username đã xác minh")
    .addStringOption(o =>
      o.setName("username")
        .setDescription("Username 4 ký tự")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("setchannel")
    .setDescription("Chọn kênh thông báo")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageGuild
    ),

  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Hướng dẫn sử dụng")
].map(c => c.toJSON());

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

function validName(name) {
  return /^[a-z0-9]{4}$/i.test(name);
}

async function notifyHit(username, user) {
  if (!db.channelId) return;

  try {
    const channel = await client.channels.fetch(db.channelId);
    if (!channel || !channel.isTextBased()) return;

    const embed = new EmbedBuilder()
      .setColor(0x22c55e)
      .setTitle("🥥 0PA8 — 4C HIT!")
      .setDescription(`Username: **\`${username}\`**`)
      .addFields(
        { name: "Người ghi nhận", value: `${user}`, inline: true },
        { name: "Trạng thái", value: "Đã xác minh thủ công", inline: true }
      )
      .setTimestamp();

    await channel.send({ embeds: [embed] });
  } catch (error) {
    console.error("Notification error:", error.message);
  }
}

client.once("ready", async () => {
  console.log(`0PA8 online: ${client.user.tag}`);

  const rest = new REST({ version: "10" }).setToken(TOKEN);

  try {
    const route = GUILD_ID
      ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID)
      : Routes.applicationCommands(CLIENT_ID);

    await rest.put(route, { body: commands });
    console.log("Slash commands registered.");
  } catch (error) {
    console.error("Registration error:", error);
  }
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  try {
    const command = interaction.commandName;

    if (command === "generate") {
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
          [...names].map(n => `\`${n}\``).join("\n")
        )
        .setFooter({
          text: `${names.size} candidates generated`
        });

      return interaction.reply({
        embeds: [embed],
        ephemeral: true
      });
    }

    if (command === "queue") {
      const action = interaction.options.getSubcommand();

      if (action === "add") {
        const name = interaction.options
          .getString("username").toLowerCase();

        if (!validName(name)) {
          return interaction.reply({
            content: "Username phải có đúng 4 chữ hoặc số.",
            ephemeral: true
          });
        }

        if (db.queue.includes(name)) {
          return interaction.reply({
            content: `\`${name}\` đã có trong Queue.`,
            ephemeral: true
          });
        }

        db.queue.push(name);
        saveDB();

        return interaction.reply({
          content: `🥥 Đã thêm \`${name}\` vào Queue.`
        });
      }

      if (action === "remove") {
        const name = interaction.options
          .getString("username").toLowerCase();

        if (!db.queue.includes(name)) {
          return interaction.reply({
            content: "Không tìm thấy username trong Queue.",
            ephemeral: true
          });
        }

        db.queue = db.queue.filter(n => n !== name);
        saveDB();

        return interaction.reply({
          content: `Đã xóa \`${name}\` khỏi Queue.`
        });
      }

      if (action === "list") {
        const names = db.queue.slice(0, 40);

        const embed = new EmbedBuilder()
          .setColor(0x8b5a2b)
          .setTitle("🥥 0PA8 — 4C Queue")
          .setDescription(
            names.length
              ? names.map((n, i) => `\`${i + 1}.\` \`${n}\``).join("\n")
              : "Queue hiện đang trống."
          )
          .setFooter({
            text: `Tổng cộng: ${db.queue.length} username`
          });

        return interaction.reply({
          embeds: [embed],
          ephemeral: true
        });
      }
    }

    if (command === "hit") {
      const name = interaction.options
        .getString("username").toLowerCase();

      if (!validName(name)) {
        return interaction.reply({
          content: "Username phải có đúng 4 ký tự.",
          ephemeral: true
        });
      }

      if (db.hits.some(h => h.username === name)) {
        return interaction.reply({
          content: "Username này đã được ghi nhận trước đó.",
          ephemeral: true
        });
      }

      const hit = {
        username: name,
        userId: interaction.user.id,
        time: new Date().toISOString()
      };

      db.hits.push(hit);
      db.queue = db.queue.filter(n => n !== name);
      saveDB();

      const embed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle("🥥 0PA8 — Username HIT!")
        .setDescription(`**Username:** \`${name}\``)
        .addFields({
          name: "Người ghi nhận",
          value: `${interaction.user}`
        })
        .setFooter({
          text: "Đã xác minh thủ công"
        })
        .setTimestamp();

      await interaction.reply({ embeds: [embed] });
      await notifyHit(name, interaction.user);

      return;
    }

    if (command === "setchannel") {
      if (!interaction.memberPermissions?.has(
        PermissionFlagsBits.ManageGuild
      )) {
        return interaction.reply({
          content: "Bạn cần quyền Manage Server.",
          ephemeral: true
        });
      }

      db.channelId = interaction.channelId;
      saveDB();

      return interaction.reply({
        content: "🥥 Đã đặt kênh này làm kênh thông báo 4C."
      });
    }

    if (command === "help") {
      return interaction.reply({
        content:
          "**🥥 0PA8 4C SNIPER v2**\n\n" +
          "`/generate` — Tạo username 4C\n" +
          "`/queue add` — Thêm username\n" +
          "`/queue list` — Xem Queue\n" +
          "`/queue remove` — Xóa username\n" +
          "`/hit` — Ghi nhận username đã xác minh\n" +
          "`/setchannel` — Chọn kênh thông báo\n" +
          "`/help` — Trợ giúp",
        ephemeral: true
      });
    }
  } catch (error) {
    console.error(error);

    const message = {
      content: "Có lỗi xảy ra. Hãy thử lại sau.",
      ephemeral: true
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(message).catch(() => {});
    } else {
      await interaction.reply(message).catch(() => {});
    }
  }
});

client.login(TOKEN);

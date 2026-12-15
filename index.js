
import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder
} from "discord.js";

import fs from "node:fs";

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || "";

if (!TOKEN || !CLIENT_ID) {
  console.error("Missing DISCORD_TOKEN or CLIENT_ID environment variable.");
  process.exit(1);
}

const DATA_FILE = "./data.json";

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    }
  } catch (error) {
    console.error("Could not read data.json:", error);
  }

  return {
    dmUserId: null,
    queue: [],
    hits: []
  };
}

let data = loadData();

function saveData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

const commands = [
  new SlashCommandBuilder()
    .setName("setdm")
    .setDescription("Đăng ký nhận thông báo hit qua DM"),

  new SlashCommandBuilder()
    .setName("generate")
    .setDescription("Tạo username 4 ký tự")
    .addIntegerOption(option =>
      option.setName("amount")
        .setDescription("Số lượng cần tạo (1-50)")
        .setMinValue(1)
        .setMaxValue(50)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("queueadd")
    .setDescription("Thêm username vào danh sách")
    .addStringOption(option =>
      option.setName("username")
        .setDescription("Username 4 ký tự")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("queuelist")
    .setDescription("Xem danh sách username"),

  new SlashCommandBuilder()
    .setName("queueremove")
    .setDescription("Xóa username khỏi danh sách")
    .addStringOption(option =>
      option.setName("username")
        .setDescription("Username cần xóa")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("hit")
    .setDescription("Xác nhận thủ công username còn dùng được và gửi DM")
    .addStringOption(option =>
      option.setName("username")
        .setDescription("Username đã được xác minh")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Xem hướng dẫn sử dụng")
].map(command => command.toJSON());

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);

  if (GUILD_ID) {
    await rest.put(
      Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
      { body: commands }
    );
    console.log("Guild commands registered.");
  } else {
    await rest.put(
      Routes.applicationCommands(CLIENT_ID),
      { body: commands }
    );
    console.log("Global commands registered.");
  }
}

function isFourCharacters(value) {
  return /^[a-zA-Z0-9_]{4}$/.test(value);
}

function generateNames(amount) {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const results = new Set();

  while (results.size < amount) {
    let name = "";

    for (let i = 0; i < 4; i++) {
      name += chars[Math.floor(Math.random() * chars.length)];
    }

    results.add(name);
  }

  return [...results];
}

async function sendHitDM(username, confirmer) {
  if (!data.dmUserId) {
    return {
      success: false,
      message: "Chưa cài người nhận DM. Hãy dùng /setdm trước."
    };
  }

  try {
    const recipient = await client.users.fetch(data.dmUserId);

    const embed = new EmbedBuilder()
      .setColor(0xD6A64F)
      .setTitle("0PA8 — NEW 4C HIT")
      .setDescription(`Username: **${username}**`)
      .addFields(
        { name: "Trạng thái", value: "Đã được xác minh thủ công", inline: true },
        { name: "Xác nhận bởi", value: `${confirmer}`, inline: true }
      )
      .setTimestamp()
      .setFooter({ text: "0PA8 4C Checker" });

    await recipient.send({ embeds: [embed] });

    return { success: true };
  } catch (error) {
    console.error("DM failed:", error);
    return {
      success: false,
      message: "Không gửi được DM. Hãy kiểm tra quyền nhận tin nhắn của tài khoản."
    };
  }
}

client.once("ready", () => {
  console.log(`0PA8 4C Checker online as ${client.user.tag}`);
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const command = interaction.commandName;

  try {
    if (command === "setdm") {
      data.dmUserId = interaction.user.id;
      saveData();

      return interaction.reply({
        content: "✅ Đã cài đặt! Bot sẽ gửi thông báo hit vào DM của bạn.",
        ephemeral: true
      });
    }

    if (command === "generate") {
      const amount = interaction.options.getInteger("amount") || 10;
      const names = generateNames(amount);

      return interaction.reply({
        content: `**0PA8 — GENERATED ${names.length} NAMES**\n\`\`\`\n${names.join("\n")}\n\`\`\``,
        ephemeral: true
      });
    }

    if (command === "queueadd") {
      const username = interaction.options
        .getString("username")
        .toLowerCase();

      if (!isFourCharacters(username)) {
        return interaction.reply({
          content: "❌ Username phải có đúng 4 ký tự hợp lệ.",
          ephemeral: true
        });
      }

      if (data.queue.includes(username)) {
        return interaction.reply({
          content: "⚠️ Username này đã có trong danh sách.",
          ephemeral: true
        });
      }

      data.queue.push(username);
      saveData();

      return interaction.reply({
        content: `✅ Đã thêm **${username}** vào danh sách.`,
        ephemeral: true
      });
    }

    if (command === "queuelist") {
      if (data.queue.length === 0) {
        return interaction.reply({
          content: "Danh sách đang trống.",
          ephemeral: true
        });
      }

      return interaction.reply({
        content:
          `**0PA8 — QUEUE (${data.queue.length})**\n` +
          "```text\n" +
          data.queue.join("\n") +
          "\n```",
        ephemeral: true
      });
    }

    if (command === "queueremove") {
      const username = interaction.options
        .getString("username")
        .toLowerCase();

      const index = data.queue.indexOf(username);

      if (index === -1) {
        return interaction.reply({
          content: "❌ Không tìm thấy username trong danh sách.",
          ephemeral: true
        });
      }

      data.queue.splice(index, 1);
      saveData();

      return interaction.reply({
        content: `✅ Đã xóa **${username}** khỏi danh sách.`,
        ephemeral: true
      });
    }

    if (command === "hit") {
      const username = interaction.options
        .getString("username")
        .toLowerCase();

      if (!isFourCharacters(username)) {
        return interaction.reply({
          content: "❌ Username phải có đúng 4 ký tự hợp lệ.",
          ephemeral: true
        });
      }

      if (data.hits.includes(username)) {
        return interaction.reply({
          content: "⚠️ Username này đã được ghi nhận trước đó.",
          ephemeral: true
        });
      }

      const result = await sendHitDM(username, interaction.user);

      if (!result.success) {
        return interaction.reply({
          content: `❌ ${result.message}`,
          ephemeral: true
        });
      }

      data.hits.push(username);
      data.queue = data.queue.filter(name => name !== username);
      saveData();

      return interaction.reply({
        content: `✅ Đã ghi nhận **${username}** và gửi DM thành công!`,
        ephemeral: true
      });
    }

    if (command === "help") {
      return interaction.reply({
        content:
          "**0PA8 4C CHECKER — COMMANDS**\n\n" +
          "`/setdm` — Cài DM nhận thông báo\n" +
          "`/generate` — Tạo username 4 ký tự\n" +
          "`/queueadd` — Thêm username vào queue\n" +
          "`/queuelist` — Xem queue\n" +
          "`/queueremove` — Xóa username khỏi queue\n" +
          "`/hit` — Xác nhận thủ công và gửi DM",
        ephemeral: true
      });
    }
  } catch (error) {
    console.error(error);

    const response = {
      content: "❌ Đã xảy ra lỗi. Hãy thử lại.",
      ephemeral: true
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(response).catch(() => {});
    } else {
      await interaction.reply(response).catch(() => {});
    }
  }
});

async function start() {
  await registerCommands();
  await client.login(TOKEN);
}

start().catch(error => {
  console.error("Startup error:", error);
  process.exit(1);
});

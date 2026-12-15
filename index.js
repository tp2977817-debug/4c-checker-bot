
import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder
} from "discord.js";

import fs from "node:fs";

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || "";

if (!TOKEN || !CLIENT_ID) {
  console.error("Missing DISCORD_TOKEN or CLIENT_ID.");
  process.exit(1);
}

const DATA_FILE = "./data.json";

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const saved = JSON.parse(
        fs.readFileSync(DATA_FILE, "utf8")
      );

      return {
        dmUserId: saved.dmUserId || null,
        queue: Array.isArray(saved.queue) ? saved.queue : [],
        hits: Array.isArray(saved.hits) ? saved.hits : []
      };
    }
  } catch (error) {
    console.error("Data loading error:", error);
  }

  return {
    dmUserId: null,
    queue: [],
    hits: []
  };
}

let data = loadData();

function saveData() {
  fs.writeFileSync(
    DATA_FILE,
    JSON.stringify(data, null, 2)
  );
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

let generatorTimer = null;
let generatedTotal = 0;
let generatorTarget = 0;
let generatorOwner = null;

const commands = [
  new SlashCommandBuilder()
    .setName("setdm")
    .setDescription("Đăng ký nhận thông báo qua DM"),

  new SlashCommandBuilder()
    .setName("generate")
    .setDescription("Tạo username 4 ký tự")
    .addIntegerOption(option =>
      option.setName("amount")
        .setDescription("Số lượng")
        .setMinValue(1)
        .setMaxValue(50)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("start")
    .setDescription("Bắt đầu Auto Generate 4C")
    .addIntegerOption(option =>
      option.setName("amount")
        .setDescription("Số lượng username cần tạo")
        .setMinValue(100)
        .setMaxValue(10000)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("stop")
    .setDescription("Dừng Auto Generate"),

  new SlashCommandBuilder()
    .setName("status")
    .setDescription("Xem tiến trình"),

  new SlashCommandBuilder()
    .setName("queueadd")
    .setDescription("Thêm username vào queue")
    .addStringOption(option =>
      option.setName("username")
        .setDescription("Username 4 ký tự")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("queuelist")
    .setDescription("Xem danh sách queue"),

  new SlashCommandBuilder()
    .setName("queueremove")
    .setDescription("Xóa username khỏi queue")
    .addStringOption(option =>
      option.setName("username")
        .setDescription("Username cần xóa")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("hit")
    .setDescription("Xác nhận thủ công username và gửi DM")
    .addStringOption(option =>
      option.setName("username")
        .setDescription("Username đã xác minh")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Hướng dẫn sử dụng")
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

function isFourCharacters(name) {
  return /^[a-zA-Z0-9_]{4}$/.test(name);
}

function generateNames(amount) {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const results = new Set();

  const existing = new Set([
    ...data.queue,
    ...data.hits
  ]);

  const maximum = 36 ** 4 - existing.size;

  if (maximum <= 0) return [];

  const target = Math.min(amount, maximum);

  while (results.size < target) {
    let name = "";

    for (let i = 0; i < 4; i++) {
      name += chars[Math.floor(Math.random() * chars.length)];
    }

    if (!existing.has(name)) {
      results.add(name);
    }
  }

  return [...results];
}

function startGenerator(amount, ownerId) {
  if (generatorTimer) return false;

  generatorTarget = amount;
  generatedTotal = 0;
  generatorOwner = ownerId;

  generatorTimer = setInterval(() => {
    const remaining = generatorTarget - generatedTotal;

    if (remaining <= 0) {
      stopGenerator();
      return;
    }

    const batch = generateNames(
      Math.min(50, remaining)
    );

    if (batch.length === 0) {
      stopGenerator();
      return;
    }

    data.queue.push(...batch);
    generatedTotal += batch.length;

    saveData();

    console.log(
      `Generated ${generatedTotal}/${generatorTarget}`
    );

    if (generatedTotal >= generatorTarget) {
      stopGenerator();
    }
  }, 2000);

  return true;
}

function stopGenerator() {
  if (!generatorTimer) return false;

  clearInterval(generatorTimer);
  generatorTimer = null;
  generatorOwner = null;

  saveData();

  return true;
}

async function sendHitDM(username, confirmer) {
  if (!data.dmUserId) {
    return {
      success: false,
      message: "Chưa cài DM. Hãy sử dụng /setdm."
    };
  }

  try {
    const user = await client.users.fetch(data.dmUserId);

    const embed = new EmbedBuilder()
      .setColor(0xD6A64F)
      .setTitle("0PA8 — NEW 4C HIT")
      .setDescription(
        `Username: **${username}**`
      )
      .addFields(
        {
          name: "Verification",
          value: "Manually confirmed",
          inline: true
        },
        {
          name: "Confirmed by",
          value: `${confirmer}`,
          inline: true
        }
      )
      .setTimestamp()
      .setFooter({
        text: "0PA8 4C Checker"
      });

    await user.send({
      embeds: [embed]
    });

    return { success: true };

  } catch (error) {
    console.error("DM error:", error);

    return {
      success: false,
      message: "Không gửi được DM. Hãy kiểm tra cài đặt quyền riêng tư."
    };
  }
}

client.once("ready", () => {
  console.log(
    `0PA8 4C Checker online: ${client.user.tag}`
  );
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  const command = interaction.commandName;

  try {
    if (command === "setdm") {
      data.dmUserId = interaction.user.id;
      saveData();

      return interaction.reply({
        content: "✅ Đã cài DM nhận thông báo cho tài khoản này.",
        ephemeral: true
      });
    }

    if (command === "generate") {
      const amount =
        interaction.options.getInteger("amount") || 10;

      const names = generateNames(amount);

      return interaction.reply({
        content:
          `**0PA8 GENERATED ${names.length} NAMES**\n` +
          "```text\n" +
          names.join("\n") +
          "\n```",
        ephemeral: true
      });
    }

    if (command === "start") {
      if (data.dmUserId && interaction.user.id !== data.dmUserId) {
        return interaction.reply({
          content: "❌ Chỉ người đã đăng ký DM mới được chạy bot.",
          ephemeral: true
        });
      }

      const amount =
        interaction.options.getInteger("amount") || 1000;

      const started = startGenerator(
        amount,
        interaction.user.id
      );

      return interaction.reply({
        content: started
          ? `🚀 AUTO 4C STARTED\nMục tiêu: ${amount} username.\nTên sẽ được tạo và thêm vào queue.`
          : "⚠️ Auto Generate đang chạy rồi.",
        ephemeral: true
      });
    }

    if (command === "stop") {
      if (data.dmUserId && interaction.user.id !== data.dmUserId) {
        return interaction.reply({
          content: "❌ Bạn không có quyền dừng bot.",
          ephemeral: true
        });
      }

      const stopped = stopGenerator();

      return interaction.reply({
        content: stopped
          ? "🛑 Đã dừng Auto Generate."
          : "⚠️ Bot hiện không chạy.",
        ephemeral: true
      });
    }

    if (command === "status") {
      return interaction.reply({
        content:
          `**0PA8 STATUS**\n` +
          `State: ${generatorTimer ? "RUNNING" : "STOPPED"}\n` +
          `Generated: ${generatedTotal}/${generatorTarget}\n` +
          `Queue: ${data.queue.length}\n` +
          `Hits: ${data.hits.length}`,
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

      if (
        data.queue.includes(username) ||
        data.hits.includes(username)
      ) {
        return interaction.reply({
          content: "⚠️ Username đã tồn tại.",
          ephemeral: true
        });
      }

      data.queue.push(username);
      saveData();

      return interaction.reply({
        content: `✅ Đã thêm ${username} vào queue.`,
        ephemeral: true
      });
    }

    if (command === "queuelist") {
      if (data.queue.length === 0) {
        return interaction.reply({
          content: "Queue đang trống.",
          ephemeral: true
        });
      }

      const page = data.queue.slice(0, 80);

      return interaction.reply({
        content:
          `**QUEUE: ${data.queue.length} NAMES**\n` +
          "```text\n" +
          page.join("\n") +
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
          content: "❌ Không tìm thấy username.",
          ephemeral: true
        });
      }

      data.queue.splice(index, 1);
      saveData();

      return interaction.reply({
        content: `✅ Đã xóa ${username}.`,
        ephemeral: true
      });
    }

    if (command === "hit") {
      if (!data.dmUserId || interaction.user.id !== data.dmUserId) {
        return interaction.reply({
          content: "❌ Chỉ tài khoản nhận DM mới được xác nhận hit.",
          ephemeral: true
        });
      }

      const username = interaction.options
        .getString("username")
        .toLowerCase();

      if (!isFourCharacters(username)) {
        return interaction.reply({
          content: "❌ Username không hợp lệ.",
          ephemeral: true
        });
      }

      if (data.hits.includes(username)) {
        return interaction.reply({
          content: "⚠️ Username đã được ghi nhận.",
          ephemeral: true
        });
      }

      const result = await sendHitDM(
        username,
        interaction.user
      );

      if (!result.success) {
        return interaction.reply({
          content: `❌ ${result.message}`,
          ephemeral: true
        });
      }

      stopGenerator();

      data.hits.push(username);
      data.queue = data.queue.filter(
        name => name !== username
      );

      saveData();

      return interaction.reply({
        content: `✅ Đã gửi DM thành công cho hit ${username}. Auto Generate đã dừng.`,
        ephemeral: true
      });
    }

    if (command === "help") {
      return interaction.reply({
        content:
          "**0PA8 4C CHECKER V5**\n\n" +
          "`/setdm` — Cài DM\n" +
          "`/generate` — Tạo username\n" +
          "`/start` — Chạy Auto Generate\n" +
          "`/stop` — Dừng\n" +
          "`/status` — Tiến trình\n" +
          "`/queueadd` — Thêm tên\n" +
          "`/queuelist` — Xem queue\n" +
          "`/queueremove` — Xóa tên\n" +
          "`/hit` — Xác nhận và gửi DM",
        ephemeral: true
      });
    }

  } catch (error) {
    console.error("Command error:", error);

    const response = {
      content: "❌ Có lỗi xảy ra. Hãy thử lại.",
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

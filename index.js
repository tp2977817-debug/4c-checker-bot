require('dotenv').config();
const fs = require('fs');
const { Client, GatewayIntentBits, SlashCommandBuilder, REST, Routes, EmbedBuilder } = require('discord.js');
const fetch = require('node-fetch');

const BOT_TOKEN = process.env.BOT_TOKEN || process.env.DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN || process.env.TOKEN;
const USER_TOKEN = process.env.USER_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const ENV_CHANNEL_ID = process.env.CHANNEL_ID;
const ENV_ROLE_ID = process.env.ROLE_ID;

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// Lưu config setchannel / setrole vào file để redeploy không mất
const CONFIG_PATH = './config.json';
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch (e) {}
  return {};
}
function saveConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
  } catch (e) {}
}
let config = loadConfig();

function getChannelId(guildId) {
  if (config[guildId]?.channelId) return config[guildId].channelId;
  return ENV_CHANNEL_ID || null;
}
function getRoleId(guildId) {
  if (config[guildId]?.roleId) return config[guildId].roleId;
  return ENV_ROLE_ID || null;
}

const CHARSET = 'abcdefghijklmnopqrstuvwxyz0123456789';

function generateNames(length) {
  const names = [];
  function build(current) {
    if (current.length === length) {
      names.push(current);
      return;
    }
    for (let i = 0; i < CHARSET.length; i++) {
      build(current + CHARSET[i]);
    }
  }
  build('');
  return names;
}

let ALL_NAMES = [];
let TOTAL = 0;
let currentMode = '4c';
let modeQueue = [];
let isRunning = false;
let currentIndex = 0;
let hitCount = 0;
let startTime = null;
let checkedCount = 0;
let statusMessageId = null;
let lastStatusUpdate = 0;
let currentGuildId = null;

function formatTime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function getModeLabel(mode) {
  if (mode === '3c') return '3C';
  if (mode === '4c') return '4C';
  if (mode === '5c') return '5C';
  return mode;
}

function getModeLength(mode) {
  if (mode === '3c') return 3;
  if (mode === '4c') return 4;
  if (mode === '5c') return 5;
  return 4;
}

function setupMode(mode) {
  currentMode = mode;
  const len = getModeLength(mode);
  ALL_NAMES = generateNames(len);
  TOTAL = ALL_NAMES.length;
  currentIndex = 0;
}

async function checkName(username) {
  try {
    const res = await fetch('https://discord.com/api/v9/users/@me/pomelo-attempt', {
      method: 'POST',
      headers: {
        'Authorization': USER_TOKEN,
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: JSON.stringify({ username })
    });
    if (res.status === 429) {
      const data = await res.json().catch(() => ({}));
      const retryAfter = (data.retry_after || 5) * 1000;
      await sleep(retryAfter);
      return await checkName(username);
    }
    const data = await res.json().catch(() => ({}));
    if (data.taken === false) return true;
    if (data.username === username && data.taken === false) return true;
    if (data.code === 50035 || data.message?.includes('taken')) return false;
    return false;
  } catch (e) {
    return false;
  }
}

async function sendHitEmbed(channel, username) {
  hitCount++;
  const roleId = getRoleId(currentGuildId);
  const ping = roleId ? `<@&${roleId}>\n` : '';
  const embed = new EmbedBuilder()
    .setColor(0x57F287)
    .setDescription(`${ping}**+ ${username}**\n\n\`Chế độ ${getModeLabel(currentMode)} • Hit #${hitCount}\``)
    .setFooter({ text: 'Checker' })
    .setTimestamp();
  await channel.send({ embeds: [embed] });
}

async function updateStatus(channel) {
  const now = Date.now();
  if (now - lastStatusUpdate < 10000) return;
  lastStatusUpdate = now;
  const elapsed = Date.now() - startTime;
  const elapsedSec = elapsed / 1000 || 1;
  const speed = (checkedCount / elapsedSec).toFixed(1);
  const percent = TOTAL > 0 ? ((checkedCount / TOTAL) * 100).toFixed(1) : '0.0';
  const embed = new EmbedBuilder()
    .setColor(0x2B2D31)
    .setTitle(`Checker - Đang quét ${getModeLabel(currentMode)}`)
    .setDescription(`**Tốc độ:** ${speed} rq/s\n**Tiến độ:** ${checkedCount.toLocaleString()}/${TOTAL.toLocaleString()} (${percent}%)\n**Thời gian chạy:** ${formatTime(elapsed)}`)
    .setTimestamp();
  try {
    if (statusMessageId) {
      const msg = await channel.messages.fetch(statusMessageId).catch(() => null);
      if (msg) {
        await msg.edit({ embeds: [embed] });
        return;
      }
    }
    const sent = await channel.send({ embeds: [embed] });
    statusMessageId = sent.id;
  } catch (e) {}
}

async function runLoop(channel) {
  while (isRunning) {
    if (currentIndex >= ALL_NAMES.length) {
      if (modeQueue.length > 0) {
        const nextMode = modeQueue.shift();
        setupMode(nextMode);
        statusMessageId = null;
        await channel.send(`▶️ Đã quét xong chế độ trước, chuyển sang chế độ ${getModeLabel(nextMode)}...`);
        continue;
      } else {
        isRunning = false;
        await channel.send('✅ Đã quét hết toàn bộ tên.');
        break;
      }
    }
    const name = ALL_NAMES[currentIndex];
    const isFree = await checkName(name);
    checkedCount++;
    currentIndex++;
    if (isFree) {
      await sendHitEmbed(channel, name);
    }
    await updateStatus(channel);
    await sleep(1500);
  }
}

const commands = [
  new SlashCommandBuilder()
    .setName('start')
    .setDescription('Bắt đầu quét tên')
    .addStringOption(o => o.setName('che_do').setDescription('Chọn chế độ quét').setRequired(true).addChoices(
      { name: '3C', value: '3c' },
      { name: '4C', value: '4c' },
      { name: '5C', value: '5c' },
      { name: 'Tất cả 3C + 4C + 5C', value: 'all' }
    )),
  new SlashCommandBuilder().setName('stop').setDescription('Dừng quét'),
  new SlashCommandBuilder().setName('check').setDescription('Check 1 tên cụ thể').addStringOption(o => o.setName('name').setDescription('Tên cần check').setRequired(true)),
  new SlashCommandBuilder().setName('setchannel').setDescription('Set kênh gửi Hit là kênh hiện tại'),
  new SlashCommandBuilder().setName('setrole').setDescription('Set role ping khi trúng tên').addRoleOption(o => o.setName('role').setDescription('Role cần ping').setRequired(true)),
].map(c => c.toJSON());

const rest = new REST({ version: '10' }).setToken(BOT_TOKEN);

client.once('clientReady', async () => {
  console.log(`Bot đã online: ${client.user.tag}`);
  try {
    const appId = CLIENT_ID || client.user.id;
    if (GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(appId, GUILD_ID), { body: commands });
      console.log('Đã đăng ký lệnh guild.');
    } else {
      await rest.put(Routes.applicationCommands(appId), { body: commands });
      console.log('GUILD_ID trống, đã đăng ký lệnh toàn Discord.');
    }
  } catch (e) {
    console.log('Lỗi đăng ký lệnh:', e);
  }
});

client.on('interactionCreate', async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const guildId = interaction.guildId || 'dm';
  currentGuildId = guildId;

  if (interaction.commandName === 'setchannel') {
    if (!config[guildId]) config[guildId] = {};
    config[guildId].channelId = interaction.channelId;
    saveConfig(config);
    await interaction.reply({ content: `✅ Đã set kênh gửi Hit là <#${interaction.channelId}>` });
    return;
  }

  if (interaction.commandName === 'setrole') {
    const role = interaction.options.getRole('role');
    if (!config[guildId]) config[guildId] = {};
    config[guildId].roleId = role.id;
    saveConfig(config);
    await interaction.reply({ content: `✅ Đã set role ping là <@&${role.id}>` });
    return;
  }

  let channel = null;
  const savedChannelId = getChannelId(guildId);
  if (savedChannelId) {
    channel = await client.channels.fetch(savedChannelId).catch(() => null);
  }
  if (!channel) {
    channel = interaction.channel;
  }
  if (!channel) {
    await interaction.reply({ content: 'Không tìm thấy kênh. Ní gõ /setchannel trong kênh cần gửi trước.', ephemeral: true });
    return;
  }

  if (interaction.commandName === 'start') {
    if (isRunning) {
      await interaction.reply({ content: 'Bot đang chạy rồi ní.', ephemeral: true });
      return;
    }
    if (!USER_TOKEN) {
      await interaction.reply({ content: 'Chưa set USER_TOKEN trong FadeHost nên không check tên được.', ephemeral: true });
      return;
    }
    const mode = interaction.options.getString('che_do');
    isRunning = true;
    startTime = Date.now();
    checkedCount = 0;
    hitCount = 0;
    statusMessageId = null;
    modeQueue = [];
    if (mode === 'all') {
      setupMode('3c');
      modeQueue = ['4c', '5c'];
      await interaction.reply({ content: '▶️ Bắt đầu quét tất cả: 3C -> 4C -> 5C...' });
    } else {
      setupMode(mode);
      await interaction.reply({ content: `▶️ Bắt đầu quét chế độ ${getModeLabel(mode)}...` });
    }
    runLoop(channel);
  }

  if (interaction.commandName === 'stop') {
    if (!isRunning) {
      await interaction.reply({ content: 'Bot đang không chạy.', ephemeral: true });
      return;
    }
    isRunning = false;
    modeQueue = [];
    await interaction.reply({ content: '⏹️ Đã dừng quét.' });
  }

  if (interaction.commandName === 'check') {
    const name = interaction.options.getString('name').toLowerCase();
    await interaction.deferReply();
    const isFree = await checkName(name);
    const len = name.length;
    const label = len === 3 ? '3C' : len === 4 ? '4C' : len === 5 ? '5C' : `${len}C`;
    const roleId = getRoleId(guildId);
    const ping = isFree && roleId ? `<@&${roleId}>\n` : '';
    const embed = new EmbedBuilder()
      .setColor(isFree ? 0x57F287 : 0xED4245)
      .setDescription(isFree ? `${ping}**+ ${name}**\n\n\`Chế độ ${label} • Check lẻ\`` : `**- ${name}**\n\nTên này đã bị lấy rồi.`)
      .setTimestamp();
    await interaction.editReply({ embeds: [embed] });
  }
});

client.login(BOT_TOKEN);

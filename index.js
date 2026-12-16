import {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder,
  EmbedBuilder, MessageFlags, Events
} from 'discord.js';
import fs from 'node:fs';
import path from 'node:path';

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || '';
const DATA_FILE = path.join(process.cwd(), 'data.json');
const PRIVATE = { flags: MessageFlags.Ephemeral };
if (!TOKEN || !CLIENT_ID) throw new Error('Thiếu DISCORD_TOKEN hoặc CLIENT_ID trong Environment.');

const DEFAULT_DATA = () => ({ dmUserId: null, queue: [], hits: [] });
function validName(s) { return typeof s === 'string' && /^[a-z0-9]{3,4}$/i.test(s); }
function normalize(raw) {
  const d = raw && typeof raw === 'object' ? raw : DEFAULT_DATA();
  return {
    dmUserId: typeof d.dmUserId === 'string' ? d.dmUserId : null,
    queue: [...new Set((Array.isArray(d.queue) ? d.queue : []).filter(validName).map(x => x.toLowerCase()))],
    hits: [...new Set((Array.isArray(d.hits) ? d.hits : []).filter(validName).map(x => x.toLowerCase()))]
  };
}
function loadData() {
  try { return fs.existsSync(DATA_FILE) ? normalize(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))) : DEFAULT_DATA(); }
  catch (e) { console.error('Lỗi đọc data.json:', e); return DEFAULT_DATA(); }
}
let data = loadData();
function saveData() {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
    return true;
  } catch (e) { console.error('Lỗi lưu data.json:', e); return false; }
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const state = {
  running: false, mode: '4c', startedAt: 0, endedAt: 0, timer: null,
  total: 0, processed: 0, sent: 0, lastTickAt: 0, lastTickCount: 0, speed: 0
};
const modeChoice = opt => opt.addChoices({ name: '3 ký tự (3C)', value: '3c' }, { name: '4 ký tự (4C)', value: '4c' });
const commands = [
  new SlashCommandBuilder().setName('setdm').setDescription('Đăng ký tài khoản nhận thông báo riêng'),
  new SlashCommandBuilder().setName('generate').setDescription('Tạo danh sách tên 3C hoặc 4C')
    .addStringOption(o => modeChoice(o.setName('mode').setDescription('Chọn chế độ').setRequired(true)))
    .addIntegerOption(o => o.setName('amount').setDescription('Số lượng tên').setMinValue(1).setMaxValue(10000)),
  new SlashCommandBuilder().setName('start').setDescription('Xử lý danh sách tên và gửi về DM')
    .addStringOption(o => modeChoice(o.setName('mode').setDescription('Chọn chế độ').setRequired(true)))
    .addIntegerOption(o => o.setName('amount').setDescription('Số lượng tối đa (mặc định: toàn bộ)').setMinValue(1).setMaxValue(10000)),
  new SlashCommandBuilder().setName('stop').setDescription('Dừng quá trình xử lý'),
  new SlashCommandBuilder().setName('status').setDescription('Xem tốc độ, tiến độ và thời gian chạy'),
  new SlashCommandBuilder().setName('queueadd').setDescription('Thêm tên vào danh sách chờ')
    .addStringOption(o => o.setName('username').setDescription('Tên 3 hoặc 4 ký tự').setMinLength(3).setMaxLength(4).setRequired(true)),
  new SlashCommandBuilder().setName('queuelist').setDescription('Xem danh sách tên đang chờ'),
  new SlashCommandBuilder().setName('queueremove').setDescription('Xóa tên khỏi danh sách chờ')
    .addStringOption(o => o.setName('username').setDescription('Tên cần xóa').setMinLength(3).setMaxLength(4).setRequired(true)),
  new SlashCommandBuilder().setName('hit').setDescription('Xác nhận thủ công tên và gửi DM')
    .addStringOption(o => o.setName('username').setDescription('Tên 3 hoặc 4 ký tự').setMinLength(3).setMaxLength(4).setRequired(true)),
  new SlashCommandBuilder().setName('help').setDescription('Xem hướng dẫn sử dụng')
].map(x => x.toJSON());

function isOwner(id) { return Boolean(data.dmUserId && data.dmUserId === id); }
function elapsed() {
  const end = state.running ? Date.now() : (state.endedAt || Date.now());
  const s = state.startedAt ? Math.floor((end - state.startedAt) / 1000) : 0;
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(n => String(n).padStart(2, '0')).join(':');
}
function progressBar(pct) {
  const n = Math.max(0, Math.min(10, Math.round(pct / 10)));
  return '▰'.repeat(n) + '▱'.repeat(10 - n);
}
function statusEmbed() {
  const pct = state.total ? Math.min(100, state.processed / state.total * 100) : 0;
  return new EmbedBuilder().setColor(state.running ? 0x22c55e : 0x64748b)
    .setTitle('0PA8 — CHECKER STATUS')
    .setDescription(`**Chế độ:** ${state.mode.toUpperCase()}  •  **${state.running ? 'ĐANG CHẠY' : 'ĐÃ DỪNG'}**`)
    .addFields(
      { name: '⚡ Tốc độ', value: `\`${state.speed.toFixed(1)} tên/s\``, inline: true },
      { name: '📊 Tiến độ', value: `\`${state.processed.toLocaleString('en-US')}/${state.total.toLocaleString('en-US')} (${pct.toFixed(1)}%)\`\n${progressBar(pct)}`, inline: false },
      { name: '⏱️ Thời gian chạy', value: `\`${elapsed()}\``, inline: true },
      { name: '📨 Đã gửi DM', value: `\`${state.sent.toLocaleString('en-US')} tên\``, inline: true },
      { name: '📋 Còn trong hàng chờ', value: `\`${data.queue.length.toLocaleString('en-US')} tên\``, inline: true }
    ).setFooter({ text: 'Tiến độ là số tên đã gửi xử lý, không phải số tên đã xác minh còn trống.' }).setTimestamp();
}
function randomNames(mode, amount) {
  const len = mode === '3c' ? 3 : 4;
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const seen = new Set([...data.queue, ...data.hits]);
  const max = 36 ** len;
  const out = [];
  let attempts = 0;
  while (out.length < Math.min(amount, max - seen.size) && attempts < amount * 100 + 1000) {
    attempts++;
    let s = '';
    for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
    if (!seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}
async function sendBatch(batch) {
  const user = await client.users.fetch(data.dmUserId);
  const content = `**0PA8 — DANH SÁCH ${state.mode.toUpperCase()}**\n` +
    batch.map(x => `• \`${x}\``).join('\n') +
    '\n\n_Lưu ý: Đây là tên ứng viên trong danh sách, chưa được xác minh còn trống._';
  await user.send(content);
}
function stopWorker() {
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
  if (state.running) state.endedAt = Date.now();
  state.running = false;
  state.speed = 0;
}
function startWorker(mode, amount) {
  if (state.running) return { ok: false, message: 'Tiến trình đang chạy. Dùng /stop trước.' };
  if (!data.dmUserId) return { ok: false, message: 'Bạn cần dùng /setdm trước.' };
  const candidates = data.queue.filter(x => x.length === (mode === '3c' ? 3 : 4)).slice(0, amount || 10000);
  if (!candidates.length) return { ok: false, message: `Không có tên ${mode.toUpperCase()} trong hàng chờ. Dùng /generate để tạo danh sách trước.` };
  state.running = true; state.mode = mode; state.startedAt = Date.now(); state.endedAt = 0;
  state.total = candidates.length; state.processed = 0; state.sent = 0;
  state.lastTickAt = Date.now(); state.lastTickCount = 0; state.speed = 0;
  const run = async () => {
    if (!state.running) return;
    const batch = candidates.slice(state.processed, state.processed + 25);
    if (!batch.length) { stopWorker(); return; }
    try {
      await sendBatch(batch);
      state.processed += batch.length; state.sent += batch.length;
      const now = Date.now();
      const delta = (now - state.lastTickAt) / 1000;
      state.speed = delta > 0 ? (state.processed - state.lastTickCount) / delta : 0;
      state.lastTickAt = now; state.lastTickCount = state.processed;
      if (state.processed >= state.total) { stopWorker(); console.log(`Đã xử lý xong ${state.total} tên ${mode.toUpperCase()}.`); return; }
      state.timer = setTimeout(run, 5000);
    } catch (e) {
      console.error('Lỗi gửi batch DM:', e);
      stopWorker();
    }
  };
  state.timer = setTimeout(run, 100);
  return { ok: true, total: candidates.length };
}

client.once(Events.ClientReady, bot => console.log(`0PA8 online: ${bot.user.tag} | Queue: ${data.queue.length}`));
client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand()) return;
  const cmd = interaction.commandName;
  try {
    if (cmd === 'setdm') {
      if (data.dmUserId && data.dmUserId !== interaction.user.id)
        return interaction.reply({ content: 'Tài khoản nhận DM đã được đăng ký bởi người khác.', ...PRIVATE });
      data.dmUserId = interaction.user.id;
      if (!saveData()) return interaction.reply({ content: 'Không lưu được dữ liệu.', ...PRIVATE });
      return interaction.reply({ content: '✅ Đã đăng ký tài khoản nhận DM.', ...PRIVATE });
    }
    if (cmd === 'help') return interaction.reply({ content: '**0PA8 CHECKER**\n`/setdm` đăng ký DM\n`/generate` tạo tên 3C/4C\n`/start` xử lý hàng chờ theo chế độ\n`/status` xem tốc độ/tiến độ/thời gian\n`/stop` dừng\n`/queueadd` thêm tên\n`/queuelist` xem hàng chờ\n`/queueremove` xóa tên\n`/hit` xác nhận thủ công và gửi DM.\n\nBot không tự xác minh được tên Discord còn trống.', ...PRIVATE });
    if (cmd === 'generate') {
      const mode = interaction.options.getString('mode');
      const amount = interaction.options.getInteger('amount') ?? 10;
      const names = randomNames(mode, amount);
      if (!names.length) return interaction.reply({ content: 'Không tạo được tên mới (có thể đã hết tổ hợp).', ...PRIVATE });
      data.queue.push(...names);
      if (!saveData()) { data.queue = data.queue.filter(x => !names.includes(x)); return interaction.reply({ content: 'Lỗi lưu danh sách.', ...PRIVATE }); }
      return interaction.reply({ content: `✅ Đã tạo và lưu **${names.length} tên ${mode.toUpperCase()}** vào hàng chờ. Dùng /start để xử lý danh sách.`, ...PRIVATE });
    }
    if (!isOwner(interaction.user.id)) return interaction.reply({ content: 'Bạn không có quyền. Chủ bot cần đăng ký bằng /setdm.', ...PRIVATE });
    if (cmd === 'start') {
      const result = startWorker(interaction.options.getString('mode'), interaction.options.getInteger('amount'));
      if (!result.ok) return interaction.reply({ content: `⚠️ ${result.message}`, ...PRIVATE });
      return interaction.reply({ content: `🚀 Đã bắt đầu chế độ **${state.mode.toUpperCase()}**. Tổng tên trong lượt: **${result.total.toLocaleString('en-US')}**. Dùng /status để xem tiến độ.`, ...PRIVATE });
    }
    if (cmd === 'stop') {
      if (!state.running) return interaction.reply({ content: 'Hiện không có tiến trình nào đang chạy.', ...PRIVATE });
      stopWorker(); return interaction.reply({ content: '🛑 Đã dừng tiến trình.', ...PRIVATE });
    }
    if (cmd === 'status') return interaction.reply({ embeds: [statusEmbed()], ...PRIVATE });
    if (cmd === 'queueadd') {
      const name = interaction.options.getString('username').toLowerCase();
      if (!validName(name)) return interaction.reply({ content: 'Tên phải gồm 3 hoặc 4 chữ cái/số.', ...PRIVATE });
      if (data.queue.includes(name) || data.hits.includes(name)) return interaction.reply({ content: 'Tên đã có trong dữ liệu.', ...PRIVATE });
      data.queue.push(name); if (!saveData()) { data.queue.pop(); return interaction.reply({ content: 'Không lưu được dữ liệu.', ...PRIVATE }); }
      return interaction.reply({ content: `✅ Đã thêm \`${name}\` vào hàng chờ.`, ...PRIVATE });
    }
    if (cmd === 'queuelist') {
      if (!data.queue.length) return interaction.reply({ content: 'Hàng chờ đang trống.', ...PRIVATE });
      const page = data.queue.slice(0, 80);
      return interaction.reply({ content: `**HÀNG CHỜ — ${data.queue.length} TÊN**\n\`\`\`text\n${page.join('\n')}\n\`\`\`${data.queue.length > 80 ? `\nCòn ${data.queue.length - 80} tên.` : ''}`, ...PRIVATE });
    }
    if (cmd === 'queueremove') {
      const name = interaction.options.getString('username').toLowerCase();
      const i = data.queue.indexOf(name); if (i < 0) return interaction.reply({ content: 'Không tìm thấy tên trong hàng chờ.', ...PRIVATE });
      const removed = data.queue.splice(i, 1); if (!saveData()) { data.queue.splice(i, 0, ...removed); return interaction.reply({ content: 'Không lưu được thay đổi.', ...PRIVATE }); }
      return interaction.reply({ content: `Đã xóa \`${name}\`.`, ...PRIVATE });
    }
    if (cmd === 'hit') {
      const name = interaction.options.getString('username').toLowerCase();
      if (!validName(name)) return interaction.reply({ content: 'Tên phải gồm 3 hoặc 4 ký tự.', ...PRIVATE });
      if (data.hits.includes(name)) return interaction.reply({ content: 'Tên này đã được ghi nhận.', ...PRIVATE });
      if (!data.dmUserId) return interaction.reply({ content: 'Chưa đăng ký DM bằng /setdm.', ...PRIVATE });
      try { const user = await client.users.fetch(data.dmUserId); await user.send(`✅ **0PA8 — XÁC NHẬN THỦ CÔNG**\nTên: \`${name}\`\nNgười xác nhận: ${interaction.user.tag}\n\nBot không tự xác minh tên còn trống.`); }
      catch (e) { console.error('Lỗi gửi hit DM:', e); return interaction.reply({ content: 'Không gửi được DM. Kiểm tra quyền riêng tư Discord.', ...PRIVATE }); }
      data.hits.push(name); data.queue = data.queue.filter(x => x !== name);
      if (!saveData()) return interaction.reply({ content: 'Đã gửi DM nhưng không lưu được dữ liệu.', ...PRIVATE });
      return interaction.reply({ content: `Đã gửi thông báo về DM cho \`${name}\`.`, ...PRIVATE });
    }
  } catch (e) {
    console.error(`Lỗi lệnh ${cmd}:`, e);
    const payload = { content: 'Có lỗi xảy ra. Kiểm tra log host để biết chi tiết.', ...PRIVATE };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
});

async function main() {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  const route = GUILD_ID ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID) : Routes.applicationCommands(CLIENT_ID);
  await rest.put(route, { body: commands });
  console.log(GUILD_ID ? 'Đã đăng ký slash commands cho server.' : 'Đã đăng ký slash commands toàn Discord.');
  await client.login(TOKEN);
}
main().catch(e => { console.error('Lỗi khởi động 0PA8:', e); process.exit(1); });
process.on('SIGTERM', () => { stopWorker(); client.destroy(); process.exit(0); });
process.on('SIGINT', () => { stopWorker(); client.destroy(); process.exit(0); });

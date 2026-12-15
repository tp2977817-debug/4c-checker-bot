import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  Events
} from "discord.js";

import fs from "node:fs";
import path from "node:path";

// ==========================================
// CẤU HÌNH
// ==========================================

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID || "";

const DATA_FILE = path.join(process.cwd(), "data.json");

if (!TOKEN || !CLIENT_ID) {
  console.error("LỖI: Thiếu DISCORD_TOKEN hoặc CLIENT_ID.");
  process.exit(1);
}

const PHAN_HOI_RIENG = {
  flags: MessageFlags.Ephemeral
};

// ==========================================
// QUẢN LÝ DỮ LIỆU
// ==========================================

function duLieuMacDinh() {
  return {
    dmUserId: null,
    queue: [],
    hits: []
  };
}

function docDuLieu() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      return duLieuMacDinh();
    }

    const saved = JSON.parse(
      fs.readFileSync(DATA_FILE, "utf8")
    );

    const safeSaved =
      saved && typeof saved === "object" && !Array.isArray(saved)
        ? saved
        : {};

    return {
      dmUserId:
        typeof safeSaved.dmUserId === "string"
          ? safeSaved.dmUserId
          : null,

      queue: Array.isArray(safeSaved.queue)
        ? [...new Set(
            safeSaved.queue
              .filter(x => typeof x === "string")
              .map(x => x.toLowerCase())
              .filter(x => /^[a-z0-9]{4}$/.test(x))
          )]
        : [],

      hits: Array.isArray(safeSaved.hits)
        ? [...new Set(
            safeSaved.hits
              .filter(x => typeof x === "string")
              .map(x => x.toLowerCase())
              .filter(x => /^[a-z0-9]{4}$/.test(x))
          )]
        : []
    };
  } catch (error) {
    console.error("LỖI ĐỌC DỮ LIỆU:", error);
    return duLieuMacDinh();
  }
}

let data = docDuLieu();

function luuDuLieu() {
  try {
    const tam = DATA_FILE + ".tmp";

    fs.writeFileSync(
      tam,
      JSON.stringify(data, null, 2),
      "utf8"
    );

    fs.renameSync(tam, DATA_FILE);

    return true;
  } catch (error) {
    console.error("LỖI LƯU DỮ LIỆU:", error);
    return false;
  }
}

// ==========================================
// KIỂM TRA VÀ CHUẨN HÓA DỮ LIỆU
// ==========================================

function chuanHoaDuLieu() {
  if (!data || typeof data !== "object") {
    data = duLieuMacDinh();
  }

  if (!Array.isArray(data.queue)) {
    data.queue = [];
  }

  if (!Array.isArray(data.hits)) {
    data.hits = [];
  }

  data.queue = [...new Set(
    data.queue
      .filter(x => typeof x === "string")
      .map(x => x.toLowerCase())
      .filter(x => /^[a-z0-9]{4}$/.test(x))
  )];

  data.hits = [...new Set(
    data.hits
      .filter(x => typeof x === "string")
      .map(x => x.toLowerCase())
      .filter(x => /^[a-z0-9]{4}$/.test(x))
  )];

  if (typeof data.dmUserId !== "string") {
    data.dmUserId = null;
  }
}

chuanHoaDuLieu();
luuDuLieu();

// ==========================================
// KHỞI TẠO BOT
// ==========================================

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

let boTaoDangChay = false;
let boTaoTimer = null;

let tongDaTao = 0;
let mucTieu = 0;

// ==========================================
// DANH SÁCH LỆNH
// ==========================================

const commands = [
  new SlashCommandBuilder()
    .setName("setdm")
    .setDescription("Đăng ký tài khoản nhận thông báo riêng"),

  new SlashCommandBuilder()
    .setName("generate")
    .setDescription("Tạo danh sách tên người dùng 4 ký tự")
    .addIntegerOption(option =>
      option
        .setName("amount")
        .setDescription("Số lượng tên cần tạo")
        .setMinValue(1)
        .setMaxValue(50)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("start")
    .setDescription("Bắt đầu tạo tên 4 ký tự hàng loạt")
    .addIntegerOption(option =>
      option
        .setName("amount")
        .setDescription("Số lượng tên cần tạo")
        .setMinValue(100)
        .setMaxValue(10000)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("stop")
    .setDescription("Dừng quá trình tạo tên"),

  new SlashCommandBuilder()
    .setName("status")
    .setDescription("Xem trạng thái hoạt động của bot"),

  new SlashCommandBuilder()
    .setName("queueadd")
    .setDescription("Thêm tên vào danh sách chờ")
    .addStringOption(option =>
      option
        .setName("username")
        .setDescription("Tên gồm đúng 4 chữ cái hoặc số")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("queuelist")
    .setDescription("Xem danh sách tên đang chờ"),

  new SlashCommandBuilder()
    .setName("queueremove")
    .setDescription("Xóa tên khỏi danh sách chờ")
    .addStringOption(option =>
      option
        .setName("username")
        .setDescription("Tên cần xóa")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("hit")
    .setDescription("Ghi nhận tên đã xác minh và gửi thông báo riêng")
    .addStringOption(option =>
      option
        .setName("username")
        .setDescription("Tên gồm đúng 4 ký tự")
        .setMinLength(4)
        .setMaxLength(4)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Xem hướng dẫn sử dụng bot")
].map(command => command.toJSON());

// ==========================================
// ĐĂNG KÝ LỆNH
// ==========================================

async function dangKyLenh() {
  const rest = new REST({
    version: "10"
  }).setToken(TOKEN);

  if (GUILD_ID) {
    await rest.put(
      Routes.applicationGuildCommands(
        CLIENT_ID,
        GUILD_ID
      ),
      { body: commands }
    );

    console.log("Đã đăng ký lệnh cho máy chủ.");
  } else {
    await rest.put(
      Routes.applicationCommands(CLIENT_ID),
      { body: commands }
    );

    console.log("Đã đăng ký lệnh toàn Discord.");
  }
}

// ==========================================
// KIỂM TRA QUYỀN VÀ TÊN
// ==========================================

function laChuBot(userId) {
  return Boolean(
    data.dmUserId &&
    data.dmUserId === userId
  );
}

function tenHopLe(username) {
  return /^[a-z0-9]{4}$/.test(username);
}

// ==========================================
// TẠO TÊN 4 KÝ TỰ
// ==========================================

function taoDanhSach(soLuong) {
  chuanHoaDuLieu();

  const kyTu = "abcdefghijklmnopqrstuvwxyz0123456789";

  const daTonTai = new Set([
    ...data.queue,
    ...data.hits
  ]);

  const ketQua = new Set();

  const tongToiDa = 36 ** 4;
  const conLai = tongToiDa - daTonTai.size;

  if (conLai <= 0) {
    return [];
  }

  const mucTieuTao = Math.min(
    soLuong,
    conLai
  );

  let soLanThu = 0;
  const gioiHanThu = Math.max(
    1000,
    mucTieuTao * 100
  );

  while (
    ketQua.size < mucTieuTao &&
    soLanThu < gioiHanThu
  ) {
    soLanThu++;

    let ten = "";

    for (let i = 0; i < 4; i++) {
      ten += kyTu[
        Math.floor(Math.random() * kyTu.length)
      ];
    }

    if (
      !daTonTai.has(ten) &&
      !ketQua.has(ten)
    ) {
      ketQua.add(ten);
    }
  }

  return [...ketQua];
}

// ==========================================
// BỘ TẠO TỰ ĐỘNG
// ==========================================

function batDauTao(soLuong) {
  if (boTaoDangChay) {
    return false;
  }

  boTaoDangChay = true;
  mucTieu = soLuong;
  tongDaTao = 0;

  console.log("Đã bắt đầu tạo tên tự động.");

  boTaoTimer = setInterval(() => {
    try {
      chuanHoaDuLieu();

      const conLai = mucTieu - tongDaTao;

      if (conLai <= 0) {
        dungTao();
        return;
      }

      const lo = taoDanhSach(
        Math.min(50, conLai)
      );

      if (lo.length === 0) {
        dungTao();
        console.log("Không còn tên mới để tạo.");
        return;
      }

      data.queue.push(...lo);
      tongDaTao += lo.length;

      if (!luuDuLieu()) {
        dungTao();
        console.error("Đã dừng do không thể lưu dữ liệu.");
        return;
      }

      console.log(
        `Đã tạo ${tongDaTao}/${mucTieu} tên.`
      );

      if (tongDaTao >= mucTieu) {
        dungTao();
        console.log("Đã hoàn tất tạo tên.");
      }
    } catch (error) {
      console.error("LỖI BỘ TẠO:", error);
      dungTao();
    }
  }, 2000);

  return true;
}

function dungTao() {
  const dangHoatDong = boTaoDangChay || boTaoTimer !== null;

  if (boTaoTimer) {
    clearInterval(boTaoTimer);
  }

  boTaoTimer = null;
  boTaoDangChay = false;

  if (dangHoatDong) {
    luuDuLieu();
    console.log("Đã dừng bộ tạo tên.");
  }

  return dangHoatDong;
}

// ==========================================
// GỬI THÔNG BÁO RIÊNG
// ==========================================

async function guiThongBao(ten, nguoiXacNhan) {
  if (!data.dmUserId) {
    return {
      thanhCong: false,
      loi: "Bạn chưa đăng ký tài khoản nhận thông báo."
    };
  }

  try {
    const nguoiNhan = await client.users.fetch(
      data.dmUserId
    );

    const embed = new EmbedBuilder()
      .setColor(0xD6A64F)
      .setTitle("0PA8 — PHÁT HIỆN TÊN 4C")
      .setDescription(
        `Tên người dùng: **${ten}**`
      )
      .addFields(
        {
          name: "Trạng thái",
          value: "Đã xác minh thủ công",
          inline: true
        },
        {
          name: "Người xác nhận",
          value: nguoiXacNhan.username,
          inline: true
        }
      )
      .setTimestamp()
      .setFooter({
        text: "0PA8 4C Checker"
      });

    await nguoiNhan.send({
      embeds: [embed]
    });

    return {
      thanhCong: true
    };
  } catch (error) {
    console.error("LỖI GỬI THÔNG BÁO:", error);

    return {
      thanhCong: false,
      loi: "Không gửi được tin nhắn riêng. Hãy kiểm tra quyền riêng tư Discord."
    };
  }
}

// ==========================================
// BOT SẴN SÀNG
// ==========================================

client.once(Events.ClientReady, bot => {
  console.log(
    `Bot đã trực tuyến: ${bot.user.tag}`
  );

  console.log(
    `Đã tải ${data.queue.length} tên trong danh sách chờ.`
  );

  console.log(
    `Đã ghi nhận ${data.hits.length} tên.`
  );
});

// ==========================================
// XỬ LÝ LỆNH
// ==========================================

client.on(
  Events.InteractionCreate,
  async interaction => {
    if (!interaction.isChatInputCommand()) {
      return;
    }

    const lenh = interaction.commandName;

    try {
      chuanHoaDuLieu();

      // ĐĂNG KÝ DM
      if (lenh === "setdm") {
        if (
          data.dmUserId &&
          data.dmUserId !== interaction.user.id
        ) {
          return interaction.reply({
            content: "❌ Tài khoản nhận thông báo đã được đăng ký bởi người khác.",
            ...PHAN_HOI_RIENG
          });
        }

        data.dmUserId = interaction.user.id;

        if (!luuDuLieu()) {
          return interaction.reply({
            content: "❌ Không thể lưu cài đặt nhận thông báo.",
            ...PHAN_HOI_RIENG
          });
        }

        return interaction.reply({
          content: "✅ Đã đăng ký thành công! Bot sẽ gửi thông báo riêng cho bạn.",
          ...PHAN_HOI_RIENG
        });
      }

      // HƯỚNG DẪN
      if (lenh === "help") {
        return interaction.reply({
          content:
            "**0PA8 — HƯỚNG DẪN SỬ DỤNG**\n\n" +
            "`/setdm` — Đăng ký nhận thông báo riêng.\n" +
            "`/generate` — Tạo tên 4 ký tự.\n" +
            "`/start` — Bắt đầu tạo tên hàng loạt.\n" +
            "`/stop` — Dừng tạo tên.\n" +
            "`/status` — Xem trạng thái.\n" +
            "`/queueadd` — Thêm tên vào danh sách chờ.\n" +
            "`/queuelist` — Xem danh sách chờ.\n" +
            "`/queueremove` — Xóa tên khỏi danh sách chờ.\n" +
            "`/hit` — Xác nhận thủ công và gửi thông báo.",
          ...PHAN_HOI_RIENG
        });
      }

      // TẠO TÊN THỦ CÔNG
      if (lenh === "generate") {
        const soLuong =
          interaction.options.getInteger("amount") || 10;

        const danhSach = taoDanhSach(soLuong);

        if (danhSach.length === 0) {
          return interaction.reply({
            content: "Không còn tên mới để tạo.",
            ...PHAN_HOI_RIENG
          });
        }

        data.queue.push(...danhSach);

        if (!luuDuLieu()) {
          data.queue = data.queue.filter(ten => !danhSach.includes(ten));
          return interaction.reply({
            content: "❌ Đã tạo danh sách nhưng không thể lưu dữ liệu. Vui lòng thử lại.",
            ...PHAN_HOI_RIENG
          });
        }

        return interaction.reply({
          content:
            `**ĐÃ TẠO VÀ LƯU ${danhSach.length} TÊN VÀO DANH SÁCH CHỜ**\\n` +
            "```text\\n" +
            danhSach.join("\\n") +
            "\\n```",
          ...PHAN_HOI_RIENG
        });
      }

      // KIỂM TRA QUYỀN
      const lenhChuBot = [
        "start",
        "stop",
        "status",
        "queueadd",
        "queuelist",
        "queueremove",
        "hit"
      ];

      if (
        lenhChuBot.includes(lenh) &&
        !laChuBot(interaction.user.id)
      ) {
        return interaction.reply({
          content: "❌ Bạn không có quyền sử dụng lệnh này. Chủ bot cần đăng ký bằng `/setdm` trước.",
          ...PHAN_HOI_RIENG
        });
      }

      // BẮT ĐẦU
      if (lenh === "start") {
        const soLuong =
          interaction.options.getInteger("amount") || 1000;

        const thanhCong = batDauTao(soLuong);

        return interaction.reply({
          content: thanhCong
            ? `🚀 **ĐÃ BẮT ĐẦU TẠO TÊN**\nMục tiêu: ${soLuong} tên.\nCác tên mới sẽ được tự động thêm vào danh sách chờ.`
            : "⚠️ Bộ tạo đang hoạt động. Hãy dùng `/status` để xem tiến trình.",
          ...PHAN_HOI_RIENG
        });
      }

      // DỪNG
      if (lenh === "stop") {
        const daDung = dungTao();

        return interaction.reply({
          content: daDung
            ? "🛑 Đã dừng quá trình tạo tên."
            : "⚠️ Bộ tạo hiện không hoạt động.",
          ...PHAN_HOI_RIENG
        });
      }

      // TRẠNG THÁI
      if (lenh === "status") {
        return interaction.reply({
          content:
            "**TRẠNG THÁI 0PA8**\n\n" +
            `Hoạt động: ${boTaoDangChay ? "🟢 Đang chạy" : "🔴 Đã dừng"}\n` +
            `Đã tạo: ${tongDaTao}/${mucTieu}\n` +
            `Tên trong danh sách chờ: ${data.queue.length}\n` +
            `Tên đã ghi nhận: ${data.hits.length}`,
          ...PHAN_HOI_RIENG
        });
      }

      // THÊM TÊN
      if (lenh === "queueadd") {
        const ten = interaction.options
          .getString("username")
          .toLowerCase();

        if (!tenHopLe(ten)) {
          return interaction.reply({
            content: "❌ Tên phải gồm đúng 4 chữ cái hoặc số.",
            ...PHAN_HOI_RIENG
          });
        }

        if (
          data.queue.includes(ten) ||
          data.hits.includes(ten)
        ) {
          return interaction.reply({
            content: "⚠️ Tên này đã tồn tại trong dữ liệu.",
            ...PHAN_HOI_RIENG
          });
        }

        data.queue.push(ten);

        if (!luuDuLieu()) {
          data.queue.pop();

          return interaction.reply({
            content: "❌ Không thể lưu tên vào danh sách.",
            ...PHAN_HOI_RIENG
          });
        }

        return interaction.reply({
          content: `✅ Đã thêm **${ten}** vào danh sách chờ.`,
          ...PHAN_HOI_RIENG
        });
      }

      // XEM DANH SÁCH
      if (lenh === "queuelist") {
        if (data.queue.length === 0) {
          return interaction.reply({
            content: "Danh sách chờ hiện đang trống.",
            ...PHAN_HOI_RIENG
          });
        }

        const danhSach = data.queue.slice(0, 80);

        return interaction.reply({
          content:
            `**DANH SÁCH CHỜ — ${data.queue.length} TÊN**\n` +
            "```text\n" +
            danhSach.join("\n") +
            "\n```" +
            (
              data.queue.length > 80
                ? `\nCòn ${data.queue.length - 80} tên chưa hiển thị.`
                : ""
            ),
          ...PHAN_HOI_RIENG
        });
      }

      // XÓA TÊN
      if (lenh === "queueremove") {
        const ten = interaction.options
          .getString("username")
          .toLowerCase();

        const viTri = data.queue.indexOf(ten);

        if (viTri === -1) {
          return interaction.reply({
            content: "❌ Không tìm thấy tên trong danh sách chờ.",
            ...PHAN_HOI_RIENG
          });
        }

        const daXoa = data.queue.splice(viTri, 1);

        if (!luuDuLieu()) {
          data.queue.splice(viTri, 0, ...daXoa);

          return interaction.reply({
            content: "❌ Không thể lưu thay đổi.",
            ...PHAN_HOI_RIENG
          });
        }

        return interaction.reply({
          content: `✅ Đã xóa **${ten}** khỏi danh sách chờ.`,
          ...PHAN_HOI_RIENG
        });
      }

      // XÁC NHẬN TÊN VÀ GỬI DM
      if (lenh === "hit") {
        const ten = interaction.options
          .getString("username")
          .toLowerCase();

        if (!tenHopLe(ten)) {
          return interaction.reply({
            content: "❌ Tên không hợp lệ.",
            ...PHAN_HOI_RIENG
          });
        }

        if (data.hits.includes(ten)) {
          return interaction.reply({
            content: "⚠️ Tên này đã được ghi nhận trước đó.",
            ...PHAN_HOI_RIENG
          });
        }

        const ketQua = await guiThongBao(
          ten,
          interaction.user
        );

        if (!ketQua.thanhCong) {
          return interaction.reply({
            content: `❌ ${ketQua.loi}`,
            ...PHAN_HOI_RIENG
          });
        }

        const queueCu = [...data.queue];
        const hitsCu = [...data.hits];

        dungTao();

        data.hits.push(ten);

        data.queue = data.queue.filter(
          item => item !== ten
        );

        if (!luuDuLieu()) {
          data.queue = queueCu;
          data.hits = hitsCu;

          return interaction.reply({
            content: "⚠️ Đã gửi thông báo nhưng không lưu được dữ liệu.",
            ...PHAN_HOI_RIENG
          });
        }

        return interaction.reply({
          content:
            `✅ Đã gửi thông báo riêng cho **${ten}**.\n` +
            "🛑 Quá trình tạo tên đã dừng.",
          ...PHAN_HOI_RIENG
        });
      }

    } catch (error) {
      console.error(
        `LỖI LỆNH ${lenh}:`,
        error
      );

      const phanHoi = {
        content: "❌ Đã xảy ra lỗi. Vui lòng thử lại.",
        ...PHAN_HOI_RIENG
      };

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(phanHoi).catch(() => {});
      } else {
        await interaction.reply(phanHoi).catch(() => {});
      }
    }
  }
);

// ==========================================
// KHỞI ĐỘNG
// ==========================================

async function khoiDongBot() {
  console.log("Đang khởi động 0PA8 4C Checker...");

  await dangKyLenh();

  await client.login(TOKEN);
}

process.on("SIGINT", () => {
  dungTao();
  client.destroy();
  process.exit(0);
});

process.on("SIGTERM", () => {
  dungTao();
  client.destroy();
  process.exit(0);
});

khoiDongBot().catch(error => {
  console.error("LỖI KHỞI ĐỘNG BOT:", error);
  process.exit(1);
});

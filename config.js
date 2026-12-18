/* =====================================================================
 * SUN52 — FILE CẤU HÌNH TỈ LỆ GAME & CHAT BOT
 * Chỉnh sửa trực tiếp các con số bên dưới rồi lưu & push lên GitHub.
 * ===================================================================== */
window.GAME_CONFIG = {
  // ===== 1. TỈ LỆ MÁY BAY (TIÊM KÍCH F-35 CRASH) =====
  crash: {
    // 8 khoảng hệ số nổ tương ứng với mảng weights phía dưới:
    // [1.0–1.2x, 1.2–1.5x, 1.5–2x, 2–3x, 3–5x, 5–10x, 10–45x, 45–150x]
    buckets: [
      [1.0, 1.2],
      [1.2, 1.5],
      [1.5, 2],
      [2, 3],
      [3, 5],
      [5, 10],
      [10, 45],
      [45, 150]
    ],
    // Trọng số càng cao -> càng dễ ra khoảng đó (tổng không bắt buộc = 100)
    // Bản mới dễ thở hơn bản cũ (giảm 1.0–1.5x, tăng 2x–10x):
    weights: [8, 18, 25, 20, 15, 10, 7, 2],
    // Tỉ lệ nổ thẳng 1.00x khi rơi vào khoảng đầu tiên (0.04 = 4%)
    instantCrashChance: 0.05,
    // Chỉ dùng khi chơi offline (không kết nối Supabase)
    regimes: {
      nha: { weights: [3, 7, 11, 27, 26, 14, 11.3, 0.7], rounds: [3, 6] },
      an:  { weights: [14, 18, 21, 21, 13, 8, 4.5, 0.5], rounds: [3, 6] }
    }
  },

  // ===== 2. TỈ LỆ ĐÁ BÓNG (TIỀN ĐẠO ĐÁ BÓNG) =====
  striker: {
    // saveChance = xác suất thủ môn bắt được bóng (càng NHỎ càng DỄ thắng)
    // Ví dụ: 0.25 = 25% bị bắt (75% sút vào lưới)
    amateur: {
      name: 'NGHIỆP DƯ',
      mults: [1.2, 1.6, 2.2, 3.5, 5.8, 10.5, 21.1, 47.5, 117.0],
      saveChance: 0.25 // cũ: 0.333
    },
    club: {
      name: 'CÂU LẠC BỘ',
      mults: [1.3, 2.1, 3.5, 6.4, 12.6, 28.2, 71.2, 204.0, 662.0],
      saveChance: 0.35 // cũ: 0.42
    },
    pro: {
      name: 'NGOẠI HẠNG',
      mults: [1.7, 3.5, 7.6, 19.3, 55.5, 184.0, 725.0, 3700.0, 24200.0],
      saveChance: 0.45 // cũ: 0.56
    }
  },

  // ===== 3. CẤU HÌNH CHAT BOT (TÊN BOT MÀU XANH LÁ) =====
  bots: {
    enabled: true,
    intervalMs: 3800,   // Chu kỳ bot kiểm tra nhắn (mili-giây)
    crashChance: 0.65,  // Xác suất bot nhắn phòng Máy bay mỗi nhịp (0 -> 1)
    taixiuChance: 0.65, // Xác suất bot nhắn phòng Tài Xỉu mỗi nhịp (0 -> 1)

    names: [
      'Nhilop', 'PhanDuyKhanh', 'Xhamster', 'Messi7hoc', 'TuanVlxx', 'HungVip',
      'MinhBeo', 'Khoa88', 'Long69', 'BinDepZai', 'NamTokuda', 'DuyBet',
      'HoangPro', 'SonTung99', 'KhanhSky', 'PhongLe', 'DatCoi', 'TienBip'
    ],

    // Câu thoại bot phòng Máy bay (Crash)
    crashMessages: [
      'đm web bịp vl',
      'vcl bịp rõ',
      'hết tay này nghỉ',
      'bay nữa đi ae',
      'cầu cc gãy liên tục',
      'sợ thế',
      'x2 thôi rút vội ae ơi',
      'nổ thế đel nào đc dừng lại là thất bại',
      'húp nhẹ như húp hàu',
      'nốt tay cuối gỡ vốn',
      'ko lên 10x ko lm ng',
      'mới vào đã nổ 1.0x rồi à'
    ],

    // Câu thoại bot phòng Tài Xỉu
    taixiuMessages: [
      'phiên này theo tài hay xỉu ae',
      'xỉu đi ae cầu đang bệt',
      'tài sáng cửa quá',
      'vừa gãy tay trước, tay này tất tay tài',
      'bẻ cầu xỉu nào ae ơi',
      'đợi nặn bát hồi hộp vcl',
      'thông 3 tay rồi thơm quá',
      'cầu 1-1 rõ thế mà ae còn theo bệt à',
      'xỉu 9 cay thật sự',
      'tài 14 húp đậm luôn',
      'đm tay này xỉu rõ',
      'ai đang dây đỏ cho bám càng với'
	    'Húppppp'
	    'Húppp'
	    'Húp'
	  
    ]
  }
};

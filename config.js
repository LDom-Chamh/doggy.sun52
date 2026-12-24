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
    // Mức cược tối thiểu (mặc định 5,000đ)
    minBet: 5000,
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

  // ===== 3. TỈ LỆ DÒ MÌN (MINES 4x4 = 16 Ô) =====
  mines: {
    gridSize: 16,     // 4x4 = 16 ô
    houseEdge: 0.96,  // RTP 96% (càng gần 1.0 càng dễ lời / hệ số càng cao)
    minBet: 5000,
    defaultMines: 5,  // Mặc định 5 mìn / 11 vàng
    presets: [
      { id: 'easy',   name: 'DỄ (3 MÌN)',      mines: 3 },
      { id: 'medium', name: 'VỪA (5 MÌN)',     mines: 5 },
      { id: 'hard',   name: 'KHÓ (7 MÌN)',     mines: 7 },
      { id: 'expert', name: 'SIÊU KHÓ (10 MÌN)', mines: 10 }
    ]
  },

  // ===== 4. TỈ LỆ VÒNG QUAY MAY MẮN (LUCKY WHEEL) =====
  wheel: {
    minBet: 5000,
    // weight càng cao -> càng dễ quay trúng ô đó
    segments: [
      { label: 'x0',   mult: 0,   weight: 22, color: '#27272a', textColor: '#a1a1aa' },
      { label: 'x1.2', mult: 1.2, weight: 20, color: '#0f766e', textColor: '#f0fdfa' },
      { label: 'x0.5', mult: 0.5, weight: 16, color: '#334155', textColor: '#e2e8f0' },
      { label: 'x2',   mult: 2,   weight: 13, color: '#b45309', textColor: '#fef3c7' },
      { label: 'x0',   mult: 0,   weight: 20, color: '#1f2937', textColor: '#9ca3af' },
      { label: 'x1.5', mult: 1.5, weight: 17, color: '#15803d', textColor: '#dcfce7' },
      { label: 'x3',   mult: 3,   weight: 10,  color: '#7c2d12', textColor: '#ffedd5' },
      { label: 'x0.25', mult: 0.25, weight: 15, color: '#334155', textColor: '#e2e8f0' },
      { label: 'x5',   mult: 5,   weight: 3.5, color: '#6d28d9', textColor: '#f5f3ff' },
      { label: 'x1.2', mult: 1.2, weight: 19, color: '#0e7490', textColor: '#ecfeff' },
      { label: 'nổ hũ',   mult: 99,   weight: 0.2, color: '#d97706', textColor: '#a1a1aa' },
      { label: 'x10',  mult: 10,  weight: 1.2, color: '#d97706', textColor: '#fef9c3' }
    ]
  },

  // ===== 5. CẤU HÌNH CHAT BOT (TÊN BOT MÀU XANH LÁ) =====
  // Bot chat được đồng bộ giữa mọi thiết bị bằng seed + clockOffsetMs (không tốn DB)
  bots: {
    enabled: true,
    intervalMs: 3800,   // Chu kỳ bot kiểm tra nhắn (mili-giây)
    crashChance: 0.65,  // Xác suất bot nhắn phòng Máy bay mỗi nhịp (0 -> 1)
    taixiuChance: 0.65, // Xác suất bot nhắn phòng Tài Xỉu mỗi nhịp (0 -> 1)

    names: [
      'KhanhBua.cb', 'PhanDuyKhanh', 'Xhamster', 'Messi7hoc', 'TuanVlxx', 'TungMom',
      'MinhBeo', 'Khoa88', 'Long9ngon', 'Bin69dzai', 'NamTokuda', 'DuyBet',
      'HoangPro', 'SonTung99', 'KhanhSky', 'PhongLe', 'TruongconNamDinh', 'TienBip'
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
      'xỉu thế đ nào đc',
      'Ra tài t chặt chim',
      'đm tay này xỉu rõ',
      'ai đang dây đỏ cho bám càng với',
      'Húppppp',
      'Húppp',
      'Húp'
    ]
  },

  // ===== 6. CẤU HÌNH SICBO (TÀI XỈU BÃO) =====
  sicbo: {
    // Khoảng cách giữa mỗi đợt chip bot bay vào bàn (tính bằng GIÂY)
    // Tăng lên nếu thấy lag trên máy yếu (mặc định: 2 giây/đợt)
    chipWaveSeconds: 2,
    // Số chip bot bay trong mỗi đợt
    chipsPerWaveMin: 7,
    chipsPerWaveMax: 14
  },


  // ===== 7. MÀN HÌNH LOADING KHI VÀO GAME =====
  loader: {
    enabled: true,
    durationMs: 2500   // Thời gian chiếu loading (2500 = 2.5 giây)
  },

  // ===== 8. THÔNG BÁO HỆ THỐNG =====
  announcements: {
    enabled: true,    
    showOnce: true,        // true: mỗi bài (theo id) chỉ tự hiện 1 lần, F5 không hiện lại	// true: tự động hiện khi vào game | false: tắt tự động hiện
    autoCloseSeconds: 10,  // Tự động tắt sau 10 giây (không cho tắt trước khi hết giờ)
    items: [
      {
        id: 'anti-cheat-notice',
        title: 'Thông báo về hành vi gian lận / buff tiền',
        date: '21/12/2026',
        pinned: false,
        preview: 'Game này lập ra là để chơi vui vẻ, không ngờ lại có một số anh em cheat...',
        content:
          'Game này lập ra là để chơi vui vẻ. Không ngờ lại có một số anh em cheat.\n\n' +
          'Mục đích lập ra là để anh em thử được xác suất các game mà không phải mất tiền. ' +
          'Mình thấy vô cùng thất vọng khi thấy các hành động chỉnh / gian lận để buff tiền.'
      }
    ]
  }
};

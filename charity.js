/* =====================================================================
 * SUN52 — ĐI TỪ THIỆN (CHARITY) & BẢNG XẾP HẠNG ĐA TAB
 *   - Top Hũ / Master Flappy Bird / Top Nghiện / Top Mạnh Thường Quân
 *   - Giao diện quyên góp ngay trong Hồ sơ (cạnh Rút két / Gửi két)
 *   - Cảnh phát quà vùng cao (núi non trùng điệp, tuyết rơi, các em nhỏ)
 *   - Popup liquid glass tuần tự + nhạc riêng: assets/audio/charity_bgm.mp3
 * ===================================================================== */
(() => {
  'use strict';

  const PRICES = {
    milk_case: 288000, // 1 thùng sữa = 48 hộp
    clothes: 150000,   // 1 bộ quần áo
    rice_kg: 15000,    // 1 kg gạo
    milk_box: 6000     // 1 hộp sữa
  };

  const CHARITY_QUOTES = [
    'Có thể có những thứ bạn cho là không cần hoặc bình thường',
    'Nhưng đó lại có thể là cả 1 ước mơ của người khác',
    'Hãy cảm thấy may mắn vì ngoài kia có những mảnh đời khổ cực hơn bạn nhiều'
  ];

  const BGM_CANDIDATES = [
    'assets/audio/charity_bgm.mp3',
    'assets/audio/charity_bgm.ogg',
    'assets/audio/charity_bgm.m4a',
    'assets/audio/charity_bgm.wav',
    'assets/charity_bgm.mp3',
    'assets/charity_bgm.ogg',
    'assets/charity_bgm.m4a',
    'assets/charity_bgm.wav'
  ];

  function fmt(n) {
    return Math.round(Number(n) || 0).toLocaleString('en-US');
  }

  function fmtShort(n) {
    const v = Math.abs(Number(n) || 0);
    if (v >= 1e18) return (v / 1e18).toFixed(2).replace(/\.?0+$/, '') + 'Qi';
    if (v >= 1e15) return (v / 1e15).toFixed(2).replace(/\.?0+$/, '') + 'Qa';
    if (v >= 1e12) return (v / 1e12).toFixed(2).replace(/\.?0+$/, '') + 'T';
    if (v >= 1e9)  return (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    return fmt(n);
  }

  function parseAmt(str) {
    const d = String(str || '').replace(/[^\d]/g, '');
    return d ? parseInt(d, 10) : 0;
  }

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function getHost() {
    return window.SunHost || null;
  }

  function getSecure() {
    return window.SkyAceSecure || null;
  }

  // ==================== TÍNH ĐỒ TỪ THIỆN TỰ ĐỘNG ====================
  // Ví dụ: 500,000đ -> 1 thùng sữa (288k) + 1 bộ quần áo (150k) + 4.13 kg gạo (62k)
  function autoAllocateItems(budget) {
    let rem = Math.max(0, Math.floor(Number(budget) || 0));
    const milk_case = Math.floor(rem / PRICES.milk_case);
    rem -= milk_case * PRICES.milk_case;

    const clothes = Math.floor(rem / PRICES.clothes);
    rem -= clothes * PRICES.clothes;

    // Ưu tiên đổi phần dư sang kg gạo (lấy 2 chữ số thập phân)
    const rice_kg = rem > 0 ? Math.floor((rem / PRICES.rice_kg) * 100) / 100 : 0;
    const milk_box = 0;

    return { milk_box, milk_case, rice_kg, clothes };
  }

  function calcItemsTotal(items) {
    return Math.round(
      (Number(items.milk_box) || 0) * PRICES.milk_box +
      (Number(items.milk_case) || 0) * PRICES.milk_case +
      (Number(items.rice_kg) || 0) * PRICES.rice_kg +
      (Number(items.clothes) || 0) * PRICES.clothes
    );
  }

  function summarizeItemsText(items) {
    const parts = [];
    if (items.milk_case > 0) parts.push(`${items.milk_case} thùng sữa (${items.milk_case * 48} hộp)`);
    if (items.milk_box > 0) parts.push(`${items.milk_box} hộp sữa`);
    if (items.clothes > 0) parts.push(`${items.clothes} bộ quần áo`);
    if (items.rice_kg > 0) {
      const rStr = Number(items.rice_kg).toFixed(2).replace(/\.?0+$/, '');
      parts.push(`${rStr.replace('.', ',')} kg gạo`);
    }
    return parts.length ? parts.join(', ') : 'Chưa chọn phần quà';
  }

  // ==================== NHẠC TÌNH CẢM CHO CẢNH PHÁT QUÀ ====================
  let charityAudio = null;
  let charityAudioUrl = null;
  let charityAudioChecked = false;

  function probeAudio(url) {
    return new Promise(resolve => {
      const a = new Audio();
      let done = false;
      const finish = ok => {
        if (done) return;
        done = true;
        clearTimeout(t);
        a.removeAttribute('src');
        resolve(ok);
      };
      const t = setTimeout(() => finish(false), 3500);
      a.preload = 'metadata';
      a.addEventListener('loadedmetadata', () => finish(true), { once: true });
      a.addEventListener('error', () => finish(false), { once: true });
      a.src = url;
    });
  }

  async function playCharityMusic() {
    const host = getHost();
    if (host && host.userState && host.userState.musicOn === false) return;

    if (!charityAudioChecked) {
      charityAudioChecked = true;
      for (const u of BGM_CANDIDATES) {
        if (await probeAudio(u)) {
          charityAudioUrl = u;
          break;
        }
      }
    }
    if (!charityAudioUrl) return;
    if (!charityAudio) {
      charityAudio = new Audio(charityAudioUrl);
      charityAudio.loop = true;
      charityAudio.volume = 0.55;
    }
    charityAudio.currentTime = 0;
    charityAudio.play().catch(() => {});
  }

  function stopCharityMusic() {
    if (charityAudio) {
      charityAudio.pause();
      charityAudio.currentTime = 0;
    }
  }

  // ==================== BẢNG XẾP HẠNG ĐA TAB & TOP MẠNH THƯỜNG QUÂN ====================
  let activeLbTab = 'wealth';

  async function loadAndRenderLeaderboard(type) {
    const modal = document.getElementById('leaderboard-modal');
    const listEl = document.getElementById('lb-list');
    const titleEl = document.getElementById('lb-modal-title');
    if (!modal || !listEl) return;

    activeLbTab = type || 'wealth';
    modal.querySelectorAll('.lb-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lbTab === activeLbTab);
    });
    modal.classList.toggle('lb-donate-accent', activeLbTab === 'donate');

    const titles = {
      wealth: 'Top Hũ (Tổng tài sản)',
      flappy: 'Master Flappy Bird',
      bets: 'Top Nghiện (Số lần cược)',
      donate: 'Top Mạnh Thường Quân'
    };
    if (titleEl) titleEl.textContent = titles[activeLbTab] || 'Bảng xếp hạng';

    listEl.innerHTML = '<div class="lb-empty">Đang tải bảng xếp hạng...</div>';
    modal.classList.remove('hidden');

    const sec = getSecure();
    const host = getHost();
    let rows = null;

    if (sec && typeof sec.getLeaderboardByType === 'function') {
      rows = await sec.getLeaderboardByType(activeLbTab);
    }

    // Fallback khi offline hoặc chưa chạy SQL mới
    if ((!rows || !rows.length) && activeLbTab === 'wealth' && window.SkyAceSync && typeof window.SkyAceSync.fetchLeaderboard === 'function') {
      const legacy = await window.SkyAceSync.fetchLeaderboard();
      if (Array.isArray(legacy) && legacy.length) {
        rows = legacy.map(e => ({ username: e.name, score: Number(e.score) || 0, total_bets: 0, flappy_best: 0, total_donated: 0 }));
      }
    }

    if (!rows || !rows.length) {
      const me = (host && host.getUsername && host.getUsername()) || 'Bạn';
      const st = (host && host.userState) || {};
      if (activeLbTab === 'donate') {
        const d = Number(localStorage.getItem('sun52_local_donated_v1') || 0);
        rows = d > 0 ? [{ username: me, score: d, total_donated: d }] : [];
      } else if (activeLbTab === 'flappy') {
        rows = st.flappyBest > 0 ? [{ username: me, score: st.flappyBest, flappy_best: st.flappyBest }] : [];
      } else if (activeLbTab === 'bets') {
        rows = st.totalBets > 0 ? [{ username: me, score: st.totalBets, total_bets: st.totalBets }] : [];
      } else {
        rows = [{ username: me, score: (st.balance || 0) + (st.safeBalance || 0) }];
      }
    }

    if (!rows.length) {
      const emptyMsgs = {
        donate: 'Chưa có mạnh thường quân nào. Hãy là người đầu tiên!',
        flappy: 'Chưa có kỷ lục Flappy Bird nào.',
        bets: 'Chưa có dữ liệu lượt cược.',
        wealth: 'Chưa có dữ liệu bảng xếp hạng.'
      };
      listEl.innerHTML = `<div class="lb-empty">${emptyMsgs[activeLbTab]}</div>`;
      return;
    }

    listEl.innerHTML = rows.map((r, i) => {
      let scoreText = '';
      let subText = '';
      if (activeLbTab === 'flappy') {
        scoreText = `${fmt(r.score)} điểm`;
      } else if (activeLbTab === 'bets') {
        scoreText = `${fmt(r.score)} lượt`;
        subText = `Số lần đã cược: ${fmt(r.total_bets || r.score)}`;
      } else if (activeLbTab === 'donate') {
        scoreText = `❤️ ${fmtShort(r.score)}đ`;
        subText = 'Mạnh thường quân';
      } else {
        scoreText = `$ ${fmtShort(r.score)}`;
      }
      return `
        <div class="lb-row ${i === 0 ? 'top1' : ''}">
          <span class="lb-rank">#${i + 1}</span>
          <span class="lb-name">${esc(r.username)}</span>
          <div class="lb-row-meta">
            <span class="lb-score">${scoreText}</span>
            ${subText ? `<span class="lb-sub-line">${subText}</span>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  // ==================== GUI PHÁT ĐỒ CHO CÁC EM NHỎ VÙNG CAO ====================
  let sceneRaf = 0;
  let quoteTimers = [];

  function startCharityScene(amount, items) {
    const scene = document.getElementById('charity-scene');
    const canvas = document.getElementById('charity-canvas');
    const quotesLayer = document.getElementById('charity-quotes-layer');
    const badgeEl = document.getElementById('charity-summary-badge');
    if (!scene || !canvas || !quotesLayer) return;

    const host = getHost();
    if (badgeEl) {
      badgeEl.textContent = `Bạn đã gửi tặng ${fmtShort(amount)}đ • ${summarizeItemsText(items)}`;
    }

    // Dừng toàn bộ nhạc nền game (bgmEl + synth trong app.js + thẻ <audio>) và chỉ phát nhạc từ thiện
    if (host && typeof host.setBgmSuspended === 'function') {
      host.setBgmSuspended(true);
    }
    document.querySelectorAll('audio').forEach(a => {
      if (a !== charityAudio) {
        a.dataset.wasPlaying = a.paused ? '' : '1';
        a.pause();
      }
    });
    playCharityMusic();

    scene.classList.remove('hidden');
    quotesLayer.innerHTML = '';
    quoteTimers.forEach(clearTimeout);
    quoteTimers = [];

    // Hiện tuần tự 3 câu popup liquid glass
    CHARITY_QUOTES.forEach((text, idx) => {
      const t = setTimeout(() => {
        const card = document.createElement('div');
        card.className = 'charity-liquid-popup';
        card.textContent = text;
        quotesLayer.appendChild(card);
        requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('is-visible')));
      }, 900 + idx * 3800);
      quoteTimers.push(t);
    });

    const ctx = canvas.getContext('2d');
    const startT = performance.now();
    let snow = [];

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      snow = Array.from({ length: 110 }, () => ({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: 1 + Math.random() * 2.8,
        vy: 0.6 + Math.random() * 1.4,
        vx: -0.4 + Math.random() * 0.8,
        a: 0.35 + Math.random() * 0.55
      }));
    }
    resize();
    window.addEventListener('resize', resize);

    function drawMountainLayer(w, h, baseY, amp, freq, color, phase) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 18) {
        const n =
          Math.sin(x * freq + phase) * amp +
          Math.sin(x * freq * 2.1 + phase * 1.7) * (amp * 0.35);
        ctx.lineTo(x, baseY - Math.abs(n));
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }

    function drawChild(x, y, scale, warmth, now, idx) {
      ctx.save();
      // Khi trời lạnh (warmth=0): run nhẹ. Khi nhận quà (warmth->1): hết run, tươi cười vẫy tay!
      const shiver = (1 - warmth) * Math.sin(now * 0.045 + idx * 2.1) * 2.2;
      const bounce = warmth * Math.abs(Math.sin(now * 0.005 + idx)) * 4;
      ctx.translate(x + shiver, y - bounce);
      ctx.scale(scale, scale);

      // Bóng dưới tuyết
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 38, 16, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Chân
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5, 16); ctx.lineTo(-7, 36);
      ctx.moveTo(5, 16); ctx.lineTo(7, 36);
      ctx.stroke();

      // Áo: ban đầu mỏng màu xanh xám lạnh, khi nhận đồ đổi sang áo khoác ấm đỏ/cam
      ctx.fillStyle = warmth > 0.45 ? (idx % 2 === 0 ? '#e11d48' : '#ea580c') : '#64748b';
      ctx.beginPath();
      ctx.roundRect(-12, -8, 24, 28, 7);
      ctx.fill();

      // Tay (co ro khi lạnh, giơ lên vẫy khi vui)
      const armY = warmth > 0.45 ? -14 + Math.sin(now * 0.01 + idx) * 6 : 6;
      ctx.strokeStyle = warmth > 0.45 ? (idx % 2 === 0 ? '#fb7185' : '#fdba74') : '#94a3b8';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(-10, -2); ctx.lineTo(-18 * (warmth > 0.45 ? 1 : 0.6), armY);
      ctx.moveTo(10, -2); ctx.lineTo(18 * (warmth > 0.45 ? 1 : 0.6), armY);
      ctx.stroke();

      // Đầu
      ctx.fillStyle = '#f3cfb3';
      ctx.beginPath();
      ctx.arc(0, -18, 10, 0, Math.PI * 2);
      ctx.fill();
      // Tóc / mũ len
      ctx.fillStyle = warmth > 0.45 ? '#fde047' : '#1e1b18';
      ctx.beginPath();
      ctx.arc(0, -21, 10.2, Math.PI, Math.PI * 2);
      ctx.fill();

      // Má hồng khi ấm
      if (warmth > 0.35) {
        ctx.fillStyle = `rgba(244, 63, 94, ${0.45 * warmth})`;
        ctx.beginPath();
        ctx.arc(-5, -16, 2.2, 0, Math.PI * 2);
        ctx.arc(5, -16, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Mắt
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-3.5, -18, 1.4, 0, Math.PI * 2);
      ctx.arc(3.5, -18, 1.4, 0, Math.PI * 2);
      ctx.fill();

      // Miệng (run mím khi lạnh -> cười tươi khi ấm)
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (warmth > 0.45) {
        ctx.arc(0, -14.5, 4, 0.1 * Math.PI, 0.9 * Math.PI);
      } else {
        ctx.moveTo(-3, -13); ctx.lineTo(3, -13);
      }
      ctx.stroke();

      // Trái tim ấm bay lên khi nhận quà
      if (warmth > 0.6) {
        const hy = -42 - ((now * 0.03 + idx * 14) % 28);
        const ha = Math.max(0, 1 - Math.abs(hy + 55) / 28);
        ctx.fillStyle = `rgba(244, 114, 182, ${ha * 0.9})`;
        ctx.font = '14px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('❤', 0, hy);
      }

      ctx.restore();
    }

    function drawGiftBox(x, y, label, bg, fg) {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = bg;
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-22, -16, 44, 32, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = fg;
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 1);
      ctx.restore();
    }

    function frame(now) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const elapsed = (now - startT) / 1000;
      const deliverP = Math.min(1, Math.max(0, (elapsed - 1.5) / 3.2));
      const warmth = Math.min(1, Math.max(0, (elapsed - 3.6) / 2.2));

      // Bầu trời mùa đông vùng cao (ấm dần nhẹ khi trao quà)
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#071426');
      sky.addColorStop(0.48, warmth > 0.5 ? '#1e3552' : '#12263f');
      sky.addColorStop(1, '#314b68');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Núi non trùng điệp 3 lớp
      drawMountainLayer(w, h, h * 0.66, h * 0.17, 0.0032, 'rgba(30, 50, 74, 0.85)', 0.4);
      drawMountainLayer(w, h, h * 0.72, h * 0.13, 0.0046, 'rgba(43, 66, 94, 0.92)', 1.9);
      drawMountainLayer(w, h, h * 0.79, h * 0.09, 0.0064, '#cbd5e1', 3.4);

      // Mái nhà gỗ nhỏ mờ xa
      ctx.fillStyle = '#334155';
      ctx.fillRect(w * 0.14, h * 0.73, 46, 26);
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(w * 0.14 - 8, h * 0.73);
      ctx.lineTo(w * 0.14 + 23, h * 0.73 - 20);
      ctx.lineTo(w * 0.14 + 54, h * 0.73);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(w * 0.14 + 14, h * 0.73 + 9, 10, 10);

      // Mặt tuyết
      const groundY = h * 0.82;
      const gGrad = ctx.createLinearGradient(0, groundY - 20, 0, h);
      gGrad.addColorStop(0, '#e2e8f0');
      gGrad.addColorStop(1, '#94a3b8');
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, groundY - 8, w, h - groundY + 12);

      // 4 em nhỏ vùng cao
      const positions = [0.30, 0.43, 0.57, 0.70];
      const sc = Math.max(0.85, Math.min(1.25, w / 900));
      positions.forEach((fx, i) => {
        drawChild(w * fx, groundY - 10, sc, warmth, now, i);
      });

      // Thùng quà (sữa, áo ấm, gạo) bay tới đặt trước mặt các em
      const gifts = [];
      if (items.milk_case > 0 || items.milk_box > 0) gifts.push({ label: 'SỮA', bg: '#0284c7', fg: '#fff' });
      if (items.clothes > 0) gifts.push({ label: 'ÁO ẤM', bg: '#dc2626', fg: '#fff' });
      if (items.rice_kg > 0) gifts.push({ label: 'GẠO', bg: '#d97706', fg: '#fff' });
      if (!gifts.length) gifts.push({ label: 'QUÀ', bg: '#ec4899', fg: '#fff' });

      const ease = 1 - Math.pow(1 - deliverP, 3);
      gifts.forEach((g, idx) => {
        const tx = w * (0.5 + (idx - (gifts.length - 1) / 2) * 0.13);
        const ty = groundY + 26;
        const sx = -40 + (tx + 40) * ease;
        const sy = h * 0.48 + (ty - h * 0.48) * ease - Math.sin(ease * Math.PI) * 58;
        drawGiftBox(sx, sy, g.label, g.bg, g.fg);
      });

      // Tuyết rơi
      snow.forEach(s => {
        s.x += s.vx + Math.sin(now * 0.001 + s.r) * 0.25;
        s.y += s.vy;
        if (s.y > h + 8) { s.y = -8; s.x = Math.random() * w; }
        if (s.x < -8) s.x = w + 8;
        if (s.x > w + 8) s.x = -8;
        ctx.fillStyle = `rgba(255, 255, 255, ${s.a})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      });

      sceneRaf = requestAnimationFrame(frame);
    }

    sceneRaf = requestAnimationFrame(frame);

    const closeBtn = document.getElementById('btn-close-charity-scene');
    const closeScene = () => {
      cancelAnimationFrame(sceneRaf);
      quoteTimers.forEach(clearTimeout);
      quoteTimers = [];
      window.removeEventListener('resize', resize);
      stopCharityMusic();
      // Bật lại nhạc nền game nếu trước đó đang bật
      if (host && typeof host.setBgmSuspended === 'function') {
        host.setBgmSuspended(false);
      }
      document.querySelectorAll('audio').forEach(a => {
        if (a !== charityAudio && a.dataset.wasPlaying === '1') {
          a.dataset.wasPlaying = '';
          if (!host || !host.userState || host.userState.musicOn !== false) {
            a.play().catch(() => {});
          }
        }
      });
      scene.classList.add('hidden');
    };
    if (closeBtn) closeBtn.onclick = closeScene;
  }

  // ==================== LOGIC GIAO DIỆN ĐI TỪ THIỆN TRONG HỒ SƠ ====================
  function initCharityUI() {
    // 1. Ghi đè nút TOP HŨ & gán sự kiện các tab bảng xếp hạng
    const lbModal = document.getElementById('leaderboard-modal');
    if (lbModal) {
      lbModal.querySelectorAll('.lb-tab').forEach(btn => {
        btn.addEventListener('click', () => loadAndRenderLeaderboard(btn.dataset.lbTab));
      });
    }

    // Chặn listener cũ của app.js trong capture phase để mở bản đa tab sạch đẹp
    ['btn-top-leaderboard', 'btn-dock-top'].forEach(id => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', e => {
        e.stopPropagation();
        e.preventDefault();
        loadAndRenderLeaderboard('wealth');
      }, true);
    });

    // Nút TOP DONATE thay thế LUẬT CHƠI ở thanh dock
    const dockDonateBtn = document.getElementById('btn-dock-donate');
    if (dockDonateBtn) {
      dockDonateBtn.addEventListener('click', () => loadAndRenderLeaderboard('donate'));
    }

    // 2. Nút ĐI TỪ THIỆN trong tab Két sắt
    const safePane = document.getElementById('vtab-safe');
    const donatePane = document.getElementById('vtab-donate');
    const openDonateBtn = document.getElementById('btn-open-donate-pane');
    const backSafeBtn = document.getElementById('btn-donate-back-safe');
    const donateInput = document.getElementById('donate-amount-input');
    const donateTotalEl = document.getElementById('donate-total-calc');
    const donateFeedback = document.getElementById('donate-feedback');
    const donateSubmitBtn = document.getElementById('btn-donate-submit');
    const donateConfirmBox = document.getElementById('donate-confirm-box');
    const donateConfirmList = document.getElementById('donate-confirm-list');
    const donateConfirmYes = document.getElementById('btn-donate-confirm-yes');
    const donateConfirmNo = document.getElementById('btn-donate-confirm-no');

    if (!openDonateBtn || !donatePane || !safePane) return;

    const items = { milk_box: 0, milk_case: 0, rice_kg: 0, clothes: 0 };

    function showMsg(msg, ok) {
      if (!donateFeedback) return;
      donateFeedback.textContent = msg;
      donateFeedback.className = `vault-feedback ${ok ? 'ok' : 'err'}`;
      donateFeedback.classList.remove('hidden');
    }

    function renderItemsUI(syncInput = false) {
      document.getElementById('qty-milk_box').textContent = `${items.milk_box}`;
      document.getElementById('qty-milk_case').textContent = `${items.milk_case}`;
      document.getElementById('qty-clothes').textContent = `${items.clothes}`;
      const riceDisplay = Number(items.rice_kg || 0).toFixed(2).replace(/\.?0+$/, '');
      document.getElementById('qty-rice_kg').textContent = `${riceDisplay.replace('.', ',')}`;

      document.getElementById('sub-milk_box').textContent = fmtShort(items.milk_box * PRICES.milk_box);
      document.getElementById('sub-milk_case').textContent = fmtShort(items.milk_case * PRICES.milk_case);
      document.getElementById('sub-clothes').textContent = fmtShort(items.clothes * PRICES.clothes);
      document.getElementById('sub-rice_kg').textContent = fmtShort(items.rice_kg * PRICES.rice_kg);

      const total = calcItemsTotal(items);
      if (donateTotalEl) donateTotalEl.textContent = `${fmt(total)}đ`;
      if (syncInput && donateInput) {
        donateInput.value = total > 0 ? fmt(total) : '0';
      }
    }

    function openDonateView() {
      safePane.classList.add('hidden');
      donatePane.classList.remove('hidden');
      if (donateConfirmBox) donateConfirmBox.classList.add('hidden');
      if (donateFeedback) donateFeedback.classList.add('hidden');
      // Mặc định 0đ
      if (donateInput) donateInput.value = '0';
      Object.assign(items, { milk_box: 0, milk_case: 0, rice_kg: 0, clothes: 0 });
      renderItemsUI(false);
    }

    function closeDonateView() {
      donatePane.classList.add('hidden');
      safePane.classList.remove('hidden');
      if (donateConfirmBox) donateConfirmBox.classList.add('hidden');
    }

    openDonateBtn.addEventListener('click', openDonateView);
    if (backSafeBtn) backSafeBtn.addEventListener('click', closeDonateView);

    // Khi bấm chuyển sang các tab khác trong Hồ sơ thì ẩn pane donate
    document.querySelectorAll('.vault-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        donatePane.classList.add('hidden');
      });
    });

    if (donateInput) {
      donateInput.addEventListener('input', () => {
        const val = parseAmt(donateInput.value);
        donateInput.value = val > 0 ? fmt(val) : '0';
        Object.assign(items, autoAllocateItems(val));
        renderItemsUI(false);
      });
    }

    donatePane.querySelectorAll('.donate-preset[data-val]').forEach(btn => {
      btn.addEventListener('click', () => {
        const add = Number(btn.dataset.val) || 0;
        const cur = parseAmt(donateInput ? donateInput.value : 0);
        const next = Math.max(0, cur + add);
        if (donateInput) donateInput.value = next > 0 ? fmt(next) : '0';
        Object.assign(items, autoAllocateItems(next));
        renderItemsUI(false);
      });
    });

    const resetDonateBtn = document.getElementById('btn-donate-reset');
    if (resetDonateBtn) {
      resetDonateBtn.addEventListener('click', () => {
        if (donateInput) donateInput.value = '0';
        Object.assign(items, { milk_box: 0, milk_case: 0, rice_kg: 0, clothes: 0 });
        renderItemsUI(false);
        if (donateFeedback) donateFeedback.classList.add('hidden');
        if (donateConfirmBox) donateConfirmBox.classList.add('hidden');
      });
    }

    // Cộng / trừ từng loại đồ
    donatePane.querySelectorAll('.donate-step-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.item;
        const delta = Number(btn.dataset.delta) || 0;
        if (!(key in items)) return;
        const next = Math.max(0, Math.round(((Number(items[key]) || 0) + delta) * 100) / 100);
        items[key] = next;
        renderItemsUI(true);
      });
    });

    if (donateSubmitBtn) {
      donateSubmitBtn.addEventListener('click', () => {
        const host = getHost();
        const st = (host && host.userState) || { balance: 0 };
        const amount = parseAmt(donateInput ? donateInput.value : 0) || calcItemsTotal(items);
        if (amount < 6000) return showMsg('Số tiền từ thiện tối thiểu là 6.000đ (1 hộp sữa)!', false);
        if (amount > st.balance) return showMsg('Số dư ví không đủ để từ thiện!', false);
        if (donateFeedback) donateFeedback.classList.add('hidden');
        if (donateConfirmList) {
          donateConfirmList.innerHTML =
            `<div>Số tiền quyên góp: <strong style="color:#fde047">${fmt(amount)}đ</strong></div>` +
            `<div>Phần quà gửi tới các em: <strong>${esc(summarizeItemsText(items))}</strong></div>`;
        }
        if (donateConfirmBox) donateConfirmBox.classList.remove('hidden');
      });
    }

    if (donateConfirmNo) {
      donateConfirmNo.addEventListener('click', () => {
        if (donateConfirmBox) donateConfirmBox.classList.add('hidden');
      });
    }

    if (donateConfirmBox) {
      donateConfirmBox.addEventListener('click', e => {
        if (e.target === donateConfirmBox) donateConfirmBox.classList.add('hidden');
      });
    }

    if (donateConfirmYes) {
      donateConfirmYes.addEventListener('click', async () => {
        const host = getHost();
        const sec = getSecure();
        const st = (host && host.userState) || { balance: 0 };
        const amount = parseAmt(donateInput ? donateInput.value : 0) || calcItemsTotal(items);
        const snapshotItems = { ...items };

        if (amount < 6000) return showMsg('Số tiền từ thiện tối thiểu là 6.000đ!', false);
        if (amount > st.balance) return showMsg('Số dư ví không đủ!', false);

        if (sec && sec.isReady()) {
          const res = await sec.donateCharity(amount, snapshotItems);
          if (!res || !res.ok) {
            return showMsg((res && res.error) || 'Không thực hiện được giao dịch từ thiện.', false);
          }
          st.balance = Number(res.balance);
          if (host && host.syncBalanceAndStats) host.syncBalanceAndStats(true);
        } else {
          st.balance -= amount;
          const prev = Number(localStorage.getItem('sun52_local_donated_v1') || 0);
          localStorage.setItem('sun52_local_donated_v1', String(prev + amount));
          if (host && host.syncBalanceAndStats) host.syncBalanceAndStats();
        }

        // Đóng hồ sơ & mở cảnh phát quà cho các em vùng cao
        const vaultModal = document.getElementById('vault-modal');
        if (vaultModal) vaultModal.classList.add('hidden');
        closeDonateView();
        startCharityScene(amount, snapshotItems);
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCharityUI);
  } else {
    initCharityUI();
  }
})();

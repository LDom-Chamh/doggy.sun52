/* =====================================================================
 * SICBO — UI + VÒNG CHƠI
 * Phụ thuộc: sicbo-logic.js (luật) và window.SunHost (cầu nối từ app.js: số dư, âm thanh, sân khấu co giãn).
 * Vòng chơi: CƯỢC 35s → LẮC BÁT → (NẶN) → MỞ BÁT → TRẢ THƯỞNG → ván mới.
 * ===================================================================== */
(() => {
  'use strict';
  const L = window.SicBoLogic;
  const H = window.SunHost;
  const SYNC = window.SkyAceSync;
  const SECURE = window.SkyAceSecure || null;
  const secActive = () => Boolean(SECURE && typeof SECURE.isReady === 'function' && SECURE.isReady());
  function secApplyBalance(res) {
    if (!res || !res.ok) return;
    if (typeof res.balance === 'number' || (typeof res.balance === 'string' && res.balance !== '')) {
      H.userState.balance = Number(res.balance);
    }
    if (typeof res.totalBets === 'number' || (typeof res.totalBets === 'string' && res.totalBets !== '')) {
      H.userState.totalBets = Number(res.totalBets);
    }
    H.syncBalanceAndStats(true);
    if (typeof renderAccount === 'function') renderAccount();
    if (typeof renderChips === 'function') renderChips();
  }
  function secTrackBet(key, amt) {
    if (!secActive() || !S.round) return;
    if (!S.betPromises[key]) S.betPromises[key] = [];
    const rid = S.round.id;
    const p = SECURE.placeBet('sicbo', amt, rid, key).then(res => {
      if (res && res.ok) {
        secApplyBalance(res);
        return res;
      }
      if (S.round && S.round.id === rid && S.bets[key] >= amt) {
        H.userState.balance += amt;
        S.bets[key] -= amt;
        if (S.bets[key] <= 0) delete S.bets[key];
        H.syncBalanceAndStats(true);
        renderMine(key); renderChips(); renderActions(); renderAccount();
      }
      toast((res && res.error) || 'Không đặt cược Sicbo được trên server!', 'err');
      return null;
    }).catch(() => ({ ok: false, error: 'Lỗi kết nối server.' }));
    S.betPromises[key].push(p);
  }
  function secSettleAll(res) {
    if (!secActive()) return;
    const promises = S.betPromises || {};
    S.betPromises = {};
    Object.keys(promises).forEach(key => {
      const info = res && res.per && res.per[key];
      const won = info && info.mult > 0;
      const outcome = won ? 'won' : 'lost';
      const mult = won ? Number(info.mult) : 0;
      promises[key].forEach(p => {
        Promise.resolve(p).then(r => {
          if (!r || !r.betId) return;
          return SECURE.settleBet(r.betId, outcome, mult).then(sr => {
            if (sr && sr.ok) secApplyBalance(sr);
            else if (sr && sr.error) toast(sr.error, 'err');
          });
        }).catch(() => {});
      });
    });
  }
  function secRefundAll() {
    if (!secActive()) return;
    const promises = S.betPromises || {};
    S.betPromises = {};
    Object.keys(promises).forEach(key => {
      promises[key].forEach(p => {
        Promise.resolve(p).then(r => {
          if (!r || !r.betId) return;
          return SECURE.settleBet(r.betId, 'refunded', 1).then(sr => {
            if (sr && sr.ok) secApplyBalance(sr);
          });
        }).catch(() => {});
      });
    });
  }
  const screen = document.getElementById('sicbo-screen');
  const stageEl = document.getElementById('sicbo-stage');
  if (!L || !H || !screen || !stageEl) return;

  // ---------- Cấu hình dễ chỉnh ----------
  const TS = Number(window.__SICBO_TS) > 0 ? Number(window.__SICBO_TS) : 1; // chỉ dùng khi test (tua nhanh)
  const GCFG_SB = (window.GAME_CONFIG && window.GAME_CONFIG.sicbo) || {};
  const CFG = {
    chipWaveSeconds: Number(GCFG_SB.chipWaveSeconds) > 0 ? Number(GCFG_SB.chipWaveSeconds) : 2,
    chipsPerWaveMin: Math.max(1, Number(GCFG_SB.chipsPerWaveMin) || 4),
    chipsPerWaveMax: Math.max(1, Number(GCFG_SB.chipsPerWaveMax) || 8),
    betMs: 35000,       // thời gian cược (luật: 35s)
    shakeMs: 4000,      // lắc bát
    nanWaitMs: 12000,   // chờ người chơi "nặn" giống Tài Xỉu (tự mở nếu quá 12s)
    revealMs: 4000,     // mở bát, hiện tổng
    payoutMs: 8000,     // trả thưởng / hiện kết quả
    bonusProb: 0.15,    // xác suất một ván có Thiềm Thử tặng thưởng
    minBet: 1000,
    seedRounds: 120
  };
  const CHIPS = [1e3, 5e3, 1e4, 5e4, 1e5, 5e5, 1e6, 5e6, 1e7, 5e7];
  const CHIP_COLOR = { 1e3: '#d1242f', 5e3: '#1f6fe0', 1e4: '#1f9d4c', 5e4: '#7a3bd0', 1e5: '#5b2a9c', 5e5: '#d9701a', 1e6: '#0f88d9', 5e6: '#0f8a3b', 1e7: '#c0187a', 5e7: '#8a5a12' };
  const STORE_KEY = 'sicbo_v1';
  const WIN_PER_VIEW = 4;

  // ---------- Tiện ích ----------
  const $ = (s, r = stageEl) => r.querySelector(s);
  const $$ = (s, r = stageEl) => Array.from(r.querySelectorAll(s));
  const mk = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const fmt = n => H.fmtNum(n);
  const trimNum = x => { const s = x >= 100 ? x.toFixed(0) : x.toFixed(2); return s.includes('.') ? s.replace(/\.?0+$/, '') : s; };
  const short = n => n >= 1e9 ? trimNum(n / 1e9) + 'B' : n >= 1e6 ? trimNum(n / 1e6) + 'M' : n >= 1e3 ? trimNum(n / 1e3) + 'K' : String(Math.round(n));
  const rnd = n => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296 * n; };
  const rndInt = (a, b) => a + Math.floor(rnd(b - a + 1));
  const pick = arr => arr[Math.floor(rnd(arr.length))];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const die = (v, cls = '') => `<i class="sb-die ${cls}" data-v="${v}"></i>`;
  function createTxDiceSvg(val) {
    const pips = {
      1: [[16, 16]], 2: [[9, 9], [23, 23]], 3: [[9, 9], [16, 16], [23, 23]],
      4: [[9, 9], [23, 9], [9, 23], [23, 23]], 5: [[9, 9], [23, 9], [16, 16], [9, 23], [23, 23]],
      6: [[9, 8], [23, 8], [9, 16], [23, 16], [9, 24], [23, 24]]
    }[val] || [[16, 16]];
    return `<svg viewBox="0 0 32 32" width="44" height="44"><rect x="1" y="1" width="30" height="30" rx="6" fill="#dc2626" stroke="#fca5a5" stroke-width="1.2"/>${pips.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="3.1" fill="#fff"/>`).join('')}</svg>`;
  }
  const chipColor = amt => { let c = CHIP_COLOR[CHIPS[0]]; for (const v of CHIPS) if (amt >= v) c = CHIP_COLOR[v]; return c; };
  const randKey = (n = 24) => { const al = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; let s = ''; for (let i = 0; i < n; i++) s += al[Math.floor(rnd(al.length))]; return s; };
  /** Ảnh tùy chọn: có file trong assets/sicbo/ thì phủ lên bản vẽ dự phòng, không có thì giữ bản dự phòng. */
  const skin = (file, fallback, cls = '') =>
    `<span class="sb-fb">${fallback}</span><img class="${cls}" src="assets/sicbo/${file}" alt="" onload="this.previousElementSibling.style.display='none'" onerror="this.remove()">`;

  // ---------- Lưu trữ ----------
  let store;
  function loadStore() {
    try { store = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (_) { store = {}; }
    store.seq = store.seq || (1000000 + rndInt(0, 899999));
    store.hist = Array.isArray(store.hist) ? store.hist : [];
    store.mine = Array.isArray(store.mine) ? store.mine : [];
    store.nan = typeof store.nan === 'boolean' ? store.nan : true; store.lowfx = !!store.lowfx;
    if (!store.hist.length) {            // làm sẵn lịch sử để thống kê không trống rỗng
      for (let i = CFG.seedRounds; i >= 1; i--) {
        const d = [rndInt(1, 6), rndInt(1, 6), rndInt(1, 6)];
        const key = d.join('-') + '|' + randKey();
        store.hist.unshift({ id: store.seq - i, d, k: key, h: L.md5(key) });
      }
    }
  }
  const saveStore = () => { try { store.hist = store.hist.slice(0, 200); store.mine = store.mine.slice(0, 60); localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (_) {} };
  loadStore();

  // ---------- Người chơi giả lập (chỉ để bàn có không khí; không ảnh hưởng tiền thật) ----------
  const BOTS = [
    { n: 'rongvang88', bal: 26.64e6 }, { n: 'xin1bthoi', bal: 4.92e6 }, { n: 'taixiu_pro', bal: 1.13e6 },
    { n: 'cadai44', bal: 44.3e6 }, { n: 'mrbeanvn', bal: 4.11e6 }, { n: 'hieumo99', bal: 2.79e6 }
  ];
  const CHAT_LINES = ['tài hết nha ae', 'xỉu đi chứ', 'bão rồi trời ơi', 'húp nhẹ 10k', 'cầu này đẹp quá', 'all in tài luôn', 'thua đau vl', 'mở bát đi nào', 'đôi 3 ngon', 'nay đỏ quá', 'lẻ lẻ lẻ', 'cứu tôi với', 'ăn rồi ae ơi'];

  // ---------- Trạng thái ----------
  const S = {
    active: false, phase: 'idle', phaseEnd: 0, phaseStart: 0, round: null, bets: {}, betPromises: {}, prevBets: null, bonus: null,
    chipIdx: 2, chipOff: 0, pool: {}, botChipCount: {}, settled: true, counted: false, lastKeyShown: false,
    tickTimer: 0, botTimer: 0, shakeTimer: 0, nanTimer: 0, toastTimer: 0
  };

  // ---------- Dựng giao diện ----------
  const ico = {
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
    graph: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="14" r="2"/><circle cx="12" cy="6" r="2"/><circle cx="19" cy="15" r="2"/><path d="M6.5 12.5l4-5M13.5 7.5l4 6"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="#fff" stroke="none"><path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><circle cx="8" cy="10.5" r="1.4" fill="#0b7a2b"/><circle cx="12" cy="10.5" r="1.4" fill="#0b7a2b"/><circle cx="16" cy="10.5" r="1.4" fill="#0b7a2b"/></svg>',
    hand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v1M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.3 16.3a2 2 0 0 1 3-2.6L8 15"/></svg>',
    repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/></svg>',
    exit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 6h14M5 12h14M5 18h9"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4"/><path d="M12 8v13M5 12v9h14v-9M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>',
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'
  };
  const SVG_TOAD = '<svg viewBox="0 0 120 70"><defs><linearGradient id="sbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0a0"/><stop offset=".55" stop-color="#f0b429"/><stop offset="1" stop-color="#9a5a12"/></linearGradient></defs><ellipse cx="60" cy="60" rx="52" ry="9" fill="#9a5a12"/><g fill="#f0b429"><circle cx="22" cy="56" r="7"/><circle cx="36" cy="58" r="7"/><circle cx="84" cy="58" r="7"/><circle cx="98" cy="56" r="7"/></g><ellipse cx="60" cy="40" rx="34" ry="22" fill="url(#sbg)" stroke="#7a3f0a" stroke-width="2"/><circle cx="43" cy="22" r="9" fill="url(#sbg)" stroke="#7a3f0a" stroke-width="2"/><circle cx="77" cy="22" r="9" fill="url(#sbg)" stroke="#7a3f0a" stroke-width="2"/><circle cx="43" cy="22" r="3.5" fill="#2a0a05"/><circle cx="77" cy="22" r="3.5" fill="#2a0a05"/><path d="M42 44q18 12 36 0" fill="none" stroke="#7a3f0a" stroke-width="3" stroke-linecap="round"/><circle cx="60" cy="52" r="5" fill="#1fc060" stroke="#0b6b30" stroke-width="1.5"/></svg>';
  const SVG_VASE = '<svg viewBox="0 0 210 190"><defs><linearGradient id="sbv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0a0"/><stop offset=".5" stop-color="#e8a82a"/><stop offset="1" stop-color="#8a4d12"/></linearGradient><radialGradient id="sbgem" cx=".35" cy=".3"><stop offset="0" stop-color="#9dffb4"/><stop offset=".6" stop-color="#14b85a"/><stop offset="1" stop-color="#06602c"/></radialGradient></defs><path d="M22 36q-18 4-14 26 10-8 22-6zM188 36q18 4 14 26-10-8-22-6z" fill="url(#sbv)" stroke="#6a3508" stroke-width="3"/><path d="M28 168q-4-112 77-128 81 16 77 128z" fill="url(#sbv)" stroke="#6a3508" stroke-width="4"/><ellipse cx="105" cy="172" rx="82" ry="14" fill="#a9631a" stroke="#6a3508" stroke-width="4"/><circle cx="105" cy="104" r="26" fill="url(#sbgem)" stroke="#fff3b0" stroke-width="5"/><path d="M70 60q35-26 70 0" fill="none" stroke="#fff6c8" stroke-width="5" stroke-linecap="round" opacity=".7"/></svg>';
  const SVG_MINIVASE = '<svg viewBox="0 0 44 40"><path d="M5 36Q3 8 22 4q19 4 17 32z" fill="#e8a82a" stroke="#6a3508" stroke-width="2"/><circle cx="22" cy="22" r="6" fill="#14b85a" stroke="#fff3b0" stroke-width="1.5"/></svg>';

  const extras = '<span class="sb-chips"></span><span class="sb-mine"></span><span class="sb-bonus"></span>';
  const cellBtn = (key, cls, inner) => {
    const info = L.cellInfo(key);
    return `<button type="button" class="sb-cell ${cls}" data-key="${key}" aria-label="${esc(info.label)}, 1 ăn ${info.ratio}">${inner}${extras}</button>`;
  };
  const pair3 = (from) => [from, from + 1, from + 2].map(k => cellBtn('pair' + k, 'sb-pair', `<span class="dice-col">${die(k)}${die(k)}</span>`)).join('');
  const tripleCells = (from) => `<div class="sb-triples">${[from, from + 1, from + 2].map(k => cellBtn('triple' + k, 'sb-tri', `<span class="dice-row">${die(k)}${die(k)}${die(k)}</span>`)).join('')}</div>`;
  const NAMES = ['MỘT', 'HAI', 'BA', 'BỐN', 'NĂM', 'SÁU'];

  function boardHTML() {
    const A = [
      cellBtn('xiu', 'sb-big xiu', '<span class="nm">Xỉu</span><span class="rt">1:2</span><strong class="sb-pool" data-pool="xiu"></strong>'),
      `<div class="sb-oddeven">${cellBtn('le', 'head', '<span class="nm">Lẻ</span><span><span class="rt">1:2</span> <b class="sb-pool" data-pool="le"></b></span>')}<div class="sb-sub3">${pair3(1)}</div></div>`,
      tripleCells(1),
      cellBtn('bao', 'sb-bao', '<span class="nm">Bão<br>Bất Kỳ</span><span class="rt">1:31</span>'),
      tripleCells(4),
      `<div class="sb-oddeven">${cellBtn('chan', 'head', '<span class="nm">Chẵn</span><span><span class="rt">1:2</span> <b class="sb-pool" data-pool="chan"></b></span>')}<div class="sb-sub3">${pair3(4)}</div></div>`,
      cellBtn('tai', 'sb-big tai', '<span class="nm">Tài</span><span class="rt">1:2</span><strong class="sb-pool" data-pool="tai"></strong>')
    ].join('');
    const sums = (a, b) => { let h = ''; for (let s = a; s <= b; s++) h += cellBtn('sum' + s, 'sb-sum', `<span class="num">${s}</span><span class="rt">1:${L.RATIO_SUM[s]}</span>`); return h; };
    const combos = L.COMBOS.map(([a, b]) => cellBtn('cp' + a + b, 'sb-combo', `<span class="dice-col">${die(a)}${die(b)}</span>`)).join('');
    const faces = NAMES.map((n, i) => cellBtn('face' + (i + 1), 'sb-face', `<span class="nm">${n}</span>${die(i + 1)}`)).join('');
    return `${skin('board-frame.png', '', 'sb-frame-img')}
      <div class="sb-rowA">${A}</div>
      <div class="sb-rowB"><div class="sb-sumgrp">${sums(4, 10)}</div><i class="sb-divider"></i><div class="sb-sumgrp">${sums(11, 17)}</div></div>
      <div class="sb-rowC"><span class="side">1:6</span>${combos}<span class="side">1:6</span></div>
      <div class="sb-rowD">${faces}</div>
      <div class="sb-caption"><span>1:2 KHI CÓ 1 VIÊN</span><span>1:3 KHI CÓ 2 VIÊN</span><span>1:4 KHI CÓ 3 VIÊN</span></div>
      <div class="sb-fx" id="sb-fx">
        <div class="sb-minivase" id="sb-minivase">${skin('vase.png', SVG_MINIVASE)}</div>
        <div class="sb-vase" id="sb-vase"><div class="in">${skin('vase.png', SVG_VASE)}</div></div>
        <div class="sb-tx-bowl" id="sb-tx-bowl">
          <div class="sb-tx-dice-group" id="sb-tx-dice-group"></div>
          <div class="sb-tx-lid hidden" id="sb-tx-lid" title="Kéo nắp để nặn từng viên xúc xắc">
            <div class="sb-tx-lid-inner"></div>
          </div>
        </div>
        <div class="sb-hint">Kéo bát để nặn từng viên xúc xắc!</div>
        <div class="sb-banner" id="sb-banner"></div>
        <div class="sb-toadcall" id="sb-toadcall"></div>
      </div>`;
  }

  const avatarHTML = (i, name) => `<div class="sb-avatar" style="background:hsl(${(i * 57) % 360} 55% 32%)"><span class="ini">${esc(name[0].toUpperCase())}</span><img src="assets/sicbo/avatar-${i}.jpg" alt="" onerror="this.remove()"></div>`;
  // 6 ghế quanh bàn. Người chơi thật cùng vào bàn sẽ thấy nhau ngồi trên ghế; ghế trống còn lại là bot.
  const myClientId = 'sb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const seenJoinIds = new Set();
  const seatState = { me: -1, peers: {}, joinedAt: 0 };

  function getMyVipNumber() {
    const bets = Number((H.userState && H.userState.totalBets) || 0);
    return String(Math.min(9, Math.max(0, Math.floor(bets / 20))));
  }

  function sanitizeVipNumber(vip) {
    const m = String(vip == null ? '' : vip).match(/\d+/);
    return m ? m[0] : '0';
  }
  function formatVipLabel(vip) {
    return 'Vip ' + sanitizeVipNumber(vip);
  }

  function getMyPresenceInfo() {
    return {
      clientId: myClientId,
      name: H.getUsername() || 'Khách',
      vip: getMyVipNumber(),
      balance: Math.round(H.userState.balance || 0),
      seat: seatState.me,
      joinedAt: seatState.joinedAt || Date.now()
    };
  }

  function assignPeerSeats(players) {
    const next = {};
    const used = new Set();
    if (seatState.me >= 0) used.add(seatState.me);
    const others = (Array.isArray(players) ? players : []).filter(p => p && p.clientId && p.clientId !== myClientId);
    others.sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    others.forEach(p => {
      let s = (Number.isInteger(p.seat) && p.seat >= 0 && p.seat < BOTS.length && !used.has(p.seat)) ? p.seat : -1;
      if (s === -1) {
        for (let k = 0; k < BOTS.length; k++) {
          if (!used.has(k)) { s = k; break; }
        }
      }
      if (s >= 0) {
        used.add(s);
        next[s] = p;
      }
    });
    seatState.peers = next;
  }

  function seatInner(i) {
    if (i === seatState.me) {
      const name = H.getUsername() || 'Khách';
      return `<div class="sb-avatar" style="background:#7a3bd0"><span class="ini">${esc(name[0].toUpperCase())}</span><img src="assets/sicbo/avatar-me.jpg" alt="" onerror="this.remove()"></div><span class="sb-lvl" title="Cấp của bạn">${esc(H.getLevelBadge())}</span><div class="sb-pname me">${esc(name)}</div><div class="sb-pbal"><i>$</i><span>${short(H.userState.balance)}</span></div><div class="sb-youtag">BẠN</div>`;
    }
    const peer = seatState.peers[i];
    if (peer) {
      const name = peer.name || 'Khách';
      const vipTxt = sanitizeVipNumber(peer.vip);
      return `<div class="sb-avatar" style="background:linear-gradient(135deg,#0ea5e9,#6366f1)"><span class="ini">${esc(name[0].toUpperCase())}</span></div><span class="sb-lvl sb-lvl-real" title="VIP ${esc(vipTxt)}">${esc(vipTxt)}</span><div class="sb-pname real">${esc(name)}</div><div class="sb-pbal"><i>$</i><span>${short(peer.balance || 0)}</span></div><div class="sb-realtag">VIP ${esc(vipTxt)}</div>`;
    }
    const b = BOTS[i];
    return `${avatarHTML(i + 1, b.n)}<div class="sb-pname">${esc(b.n)}</div><div class="sb-pbal"><i>$</i><span>${short(b.bal)}</span></div>`;
  }
  const seatHTML = i => `<div class="sb-player" data-seat="${i}">${seatInner(i)}</div>`;
  function renderSeats() {
    $$('.sb-player').forEach(p => {
      const i = +p.dataset.seat;
      const peer = seatState.peers[i];
      p.classList.toggle('me', i === seatState.me);
      p.classList.toggle('real', i !== seatState.me && !!peer);
      if (peer && i !== seatState.me) p.dataset.clientId = peer.clientId;
      else delete p.dataset.clientId;
      p.innerHTML = seatInner(i);
    });
  }

  function showJoinPopup(peer) {
    if (!S.active || !peer || !peer.clientId || peer.clientId === myClientId) return;
    const key = peer.clientId + ':' + (peer.joinedAt || '');
    if (seenJoinIds.has(key)) return;
    seenJoinIds.add(key);
    if (seenJoinIds.size > 100) {
      const first = seenJoinIds.values().next().value;
      seenJoinIds.delete(first);
    }
    const stack = $('#sb-join-stack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'sb-join-pop';
    const vipText = formatVipLabel(peer.vip);
    const nameSub = peer.name ? `<span class="sb-join-sub">${esc(peer.name)} vừa ngồi vào bàn</span>` : '';
    el.innerHTML = `<span class="sb-join-ico">👑</span><span class="sb-join-txt"><b>Real player ${esc(vipText)} đã vào</b>${nameSub}</span>`;
    stack.appendChild(el);
    while (stack.children.length > 3) stack.firstElementChild.remove();
    setTimeout(() => el.classList.add('out'), 2900);
    setTimeout(() => el.remove(), 3400);
  }

  function buildStage() {
    stageEl.classList.add('sb-stage');
    stageEl.innerHTML = `
      <header class="sb-top">
        <div class="sb-top-left">
          <button type="button" class="sb-btn-copy" id="sb-copy" aria-label="Sao chép mã">COPY</button>
          <div class="sb-idbox">
            <div class="sb-pill">Phiên: <b id="sb-phien">#0</b></div>
            <div class="sb-hash" id="sb-hash"></div>
          </div>
        </div>
        <div class="sb-top-center">
          <div class="sb-status-wrap">
            <div class="sb-status" id="sb-status" role="status">CHỜ CƯỢC</div>
            <div class="sb-timer" id="sb-timer"><svg viewBox="0 0 50 50"><circle class="trk" cx="25" cy="25" r="21" fill="none"/><circle class="bar" id="sb-ring" cx="25" cy="25" r="21" fill="none" stroke-dasharray="131.95" stroke-dashoffset="0"/></svg><span class="sb-timer-num" id="sb-timer-num">0</span></div>
          </div>
          <div class="sb-toad">${skin('toad.png', SVG_TOAD)}</div>
          <button type="button" class="sb-nan" id="sb-nan" aria-pressed="true" aria-label="Bật tắt nặn bài" title="Nặn bài">${ico.hand}</button>
        </div>
        <div class="sb-top-right">
          <div class="sb-road" id="sb-road-box" role="button" tabindex="0" aria-label="Soi cầu: xem thống kê các phiên trước" title="Bấm để soi cầu">
            <div class="sb-road-legend"><span><i class="sb-bead tai"></i><b style="color:#ff6b5b">Tài</b></span><span><i class="sb-bead xiu"></i><b style="color:#6fc2ff">Xỉu</b></span><span><i class="sb-bead bao"></i><b style="color:#ffd23f">Bão</b></span></div>
            <div class="sb-road-beads" id="sb-road"></div>
            <div class="sb-hot" id="sb-hot"></div>
          </div>
          <div class="sb-last"><b id="sb-last-txt">--</b><div class="sb-last-dice" id="sb-last-dice"></div></div>
        </div>
      </header>
      <div class="sb-body">
        <aside class="sb-side" id="sb-left">
          <button type="button" class="sb-roundbtn" id="sb-menu-btn" aria-label="Mở menu" aria-expanded="false">${ico.arrow}</button>
          <div class="sb-players">${[0, 1, 2].map(seatHTML).join('')}</div>
          <div style="display:flex;gap:8px"><button type="button" class="sb-roundbtn" id="sb-stat-btn" aria-label="Thống kê">${ico.graph}</button><button type="button" class="sb-roundbtn gold" id="sb-rank-btn" aria-label="Xếp hạng">${ico.trophy}</button></div>
        </aside>
        <main class="sb-board" id="sb-board">${boardHTML()}</main>
        <aside class="sb-side" id="sb-right">
          <button type="button" class="sb-roundbtn chat" id="sb-chat-btn" aria-label="Trò chuyện">${ico.chat}</button>
          <div class="sb-players">${[3, 4, 5].map(seatHTML).join('')}</div>
          <div class="sb-online" id="sb-online" title="Đang online">900</div>
        </aside>
      </div>
      <footer class="sb-bottom">
        <div class="sb-me">
          <div class="sb-avatar" style="background:#7a3bd0"><span class="ini" id="sb-me-ini">K</span><img src="assets/sicbo/avatar-me.jpg" alt="" onerror="this.remove()"></div>
          <div class="info"><span class="nm" id="sb-me-name">Khách</span><span class="bal"><i>$</i><span id="sicbo-balance">0</span></span></div>
        </div>
        <div class="sb-rack">
          <button type="button" class="sb-arrow" id="sb-chip-prev" aria-label="Chip nhỏ hơn">‹</button>
          <div class="sb-chipwin" id="sb-chipwin"></div>
          <button type="button" class="sb-arrow" id="sb-chip-next" aria-label="Chip lớn hơn">›</button>
        </div>
        <div class="sb-actions">
          <button type="button" class="sb-act" id="sb-repeat" aria-label="Lặp lại cược ván trước" title="Lặp lại ván trước">${ico.repeat}</button>
          <button type="button" class="sb-act" id="sb-double" aria-label="Nhân đôi cược">x2</button>
        </div>
      </footer>
      <div class="sb-menu" id="sb-menu">
        <button type="button" data-act="close" class="sb-menu-close">‹ Thu vào</button>
        <button type="button" data-act="exit">${ico.exit}Thoát bàn</button>
        <button type="button" data-act="history">${ico.list}Lịch sử</button>
        <button type="button" data-act="rank">${ico.trophy}Xếp hạng</button>
        <button type="button" data-act="bonus">${ico.gift}Nhân thưởng</button>
        <button type="button" data-act="rules">${ico.help}Luật chơi</button>
        <button type="button" data-act="maxbet"><span style="width:24px;text-align:center;font-size:11px;line-height:1.1">MAX<br>BET</span>Max bet</button>
        <button type="button" data-act="settings">${ico.gear}Cài đặt</button>
      </div>
      <div class="sb-chatpanel" id="sb-chat"><div class="head"><b>Trò chuyện</b><button type="button" id="sb-chat-close" aria-label="Thu vào">Thu vào ›</button></div><div class="msgs" id="sb-chat-msgs"></div><form id="sb-chat-form"><input id="sb-chat-in" maxlength="60" placeholder="Nhập tin nhắn..." autocomplete="off"><button type="submit">Gửi</button></form></div>
      <div class="sb-fly" id="sb-fly"></div>
      <div class="sb-join-stack" id="sb-join-stack" aria-live="polite"></div>
      <div class="sb-toast" id="sb-toast" role="status" aria-live="polite"></div>
      <div id="sb-modals"></div>`;
  }

  // ---------- Modal ----------
  function openModal(id, title, body, narrow) {
    closeModals();
    const m = mk(`<div class="sb-modal open" id="sb-m-${id}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sb-panel ${narrow ? 'narrow' : ''}"><button type="button" class="sb-x" aria-label="Đóng">✕</button><h2>${esc(title)}</h2>${body}</div></div>`);
    m.addEventListener('click', e => { if (e.target === m) closeModals(); });
    $('.sb-x', m).addEventListener('click', closeModals);
    $('#sb-modals').appendChild(m);
    const f = $('.sb-x', m); if (f) f.focus({ preventScroll: true });
    return m;
  }
  function closeModals() { $$('.sb-modal').forEach(m => m.remove()); }

  const TABLE_ROWS = [
    ['Tài / Xỉu / Chẵn / Lẻ', '500M', '1 : 2'], ['Đôi', '60M', '1 : 11'], ['Bão bất kỳ', '60M', '1 : 31'], ['Bộ ba', '6M', '1 : 181'],
    ['Cặp số', '120M', '1 : 6'], ['Cược 1 mặt', '60M', '1 : 2'], ['Tổng 4, 17', '12M', '1 : 61'], ['Tổng 5, 16', '25M', '1 : 31'],
    ['Tổng 6, 15', '60M', '1 : 18'], ['Tổng 7, 14', '120M', '1 : 13'], ['Tổng 8, 13', '120M', '1 : 9'], ['Tổng 9, 12', '120M', '1 : 7'], ['Tổng 10, 11', '120M', '1 : 7']
  ];
  const tableHTML = () => `<table class="sb-table"><thead><tr><th>Tụ</th><th>Cược tối đa</th><th>Tỉ lệ</th></tr></thead><tbody>${TABLE_ROWS.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table>`;
  const ex = (...v) => `<div class="sb-ex">${v.map(x => die(x)).join('')}</div>`;

  function rulesHTML() {
    return `<div class="sb-scroll" id="sb-rules-body" style="max-height:372px">
      <h3>CÁCH ĐẶT CƯỢC</h3>
      <ul><li>Chạm vào <b>tụ</b> muốn cược. <span class="warn">Lưu ý:</span> đã chạm thì không thể hoàn tác.</li><li>Chọn mệnh giá chip muốn cược ở thanh dưới.</li><li><b>Lặp lại</b>: đặt lại cách cược của ván trước. <b>x2</b>: nhân đôi tiền trên tất cả các tụ đã cược.</li><li>Biểu tượng bàn tay: bật/tắt tính năng <b>nặn</b> (kéo bát để soi từng viên xúc xắc giống Tài Xỉu).</li><li>Số tiền cược không thành công sẽ được <span class="green">hoàn lại</span> vào ví.</li></ul>
      <h3>TỤ CƯỢC</h3>
      <div class="sb-grid2">
        <div><h4><span class="warn">Tài</span>/<span style="color:#6fc2ff">Xỉu</span> - 1 ăn 2</h4><ul><li>Tài: tổng 3 mặt xúc xắc từ 11 - 17 điểm.</li><li>Xỉu: tổng 3 mặt xúc xắc từ 4 - 10 điểm.</li></ul></div>
        <div><h4>Chẵn/Lẻ - 1 ăn 2</h4><ul><li>Chẵn: tổng 3 mặt xúc xắc là số chẵn.</li><li>Lẻ: tổng 3 mặt xúc xắc là số lẻ.</li></ul>${ex(6, 6, 4)}<small>16 chẵn</small>${ex(1, 2, 4)}<small>7 lẻ</small></div>
        <div><h4>Đôi - 1 ăn 11</h4><ul><li>2 trong 3 mặt xúc xắc ra trùng số đã cược.</li></ul>${ex(6, 6, 4)}<small>(Đôi 6)</small></div>
        <div><h4>Cặp số - 1 ăn 6</h4><ul><li>2 trong 3 mặt xúc xắc ra một cặp số cụ thể.</li></ul><small>Đặt 1 &amp; 4, ra kết quả:</small>${ex(1, 2, 4)}</div>
        <div><h4>Bão bất kỳ - 1 ăn 31</h4><ul><li>3 viên xúc xắc ra số trùng nhau (bất kỳ).</li></ul><p class="warn">Lưu ý: Tài/Xỉu, Chẵn/Lẻ, Đôi sẽ bị tính là thua.</p></div>
        <div><h4>Số cụ thể</h4><ul><li>1 trong 3 viên xúc xắc có kết quả trùng số đã đặt.</li><li>Trùng 1 số: <b>1 ăn 2</b></li><li>Trùng 2 số: <b>1 ăn 3</b></li><li>Trùng 3 số: <b>1 ăn 4</b></li></ul></div>
        <div><h4>Bộ ba - 1 ăn 181</h4><ul><li>3 mặt xúc xắc ra số trùng nhau và đúng với số đã cược.</li></ul>${ex(1, 1, 1)}${ex(3, 3, 3)}<p class="warn">Lưu ý: Tài/Xỉu, Chẵn/Lẻ, Đôi sẽ bị tính là thua.</p></div>
        <div><h4>Tổng điểm</h4><ul><li>Cược vào tổng 3 viên xúc xắc từ 4 đến 17. Tỉ lệ ghi ngay trên từng ô.</li></ul></div>
      </div>
      <h3>BẢNG TỈ LỆ TRẢ THƯỞNG VÀ CƯỢC TỐI ĐA</h3>${tableHTML()}
      <h3>MD5 - MINH BẠCH TUYỆT ĐỐI</h3>
      <h4>MD5 là gì?</h4><ul><li>MD5 là thuật toán mã hóa tạo ra 1 chuỗi 128-bit duy nhất từ 1 chuỗi dữ liệu bất kì.</li><li>Một MD5 thường được diễn tả bằng một dãy số hệ thập lục phân dài 32 ký tự.</li><li>MD5 không thể dịch ngược, chỉ tồn tại duy nhất 1 mã cố định.</li></ul>
      <h4>Cách sử dụng</h4><ul><li>Nhà cái cho 3 viên xúc xắc vào hũ đáy kín và lắc mạnh.</li><li>Mã MD5 xuất hiện chứa kết quả <span class="warn">không thể thay đổi</span> đã mã hóa của phiên.</li><li>Người chơi có 35s để cược.</li><li>Sau khi có kết quả sẽ xuất hiện mã <b>KEY</b>.</li><li>Người chơi có thể copy mã KEY và dùng bất kỳ công cụ tạo MD5 nào để so sánh với đoạn mã MD5. Nếu 2 chuỗi giống nhau thì kết quả nhà cái là <span class="green">MINH BẠCH</span> và <span class="green">CHÍNH XÁC</span>. Ngay trong game, bấm vào mã KEY để tự kiểm tra.</li></ul>
    </div>`;
  }
  function bonusHTML() {
    return `<div class="sb-scroll" style="max-height:372px"><h3>CÁCH CHƠI</h3>
      <p>Mỗi ván chơi <b class="gold">Thiềm Thử</b> có thể ngẫu nhiên tặng thưởng cho 1 tụ bất kỳ. Người chơi cược vào tụ có thưởng sẽ thắng gấp <b class="gold">x2, x5, x10</b> hoặc <b class="gold">x88</b> lần tùy vào vận may.</p>
      <div class="sb-cardsx"><span>x2</span><span>x5</span><span>x10</span><span>x88</span></div>
      <h3>TÍNH TIỀN</h3>
      <p>Tiền thắng ở tụ có thưởng của Thiềm Thử được nhân lên với tỷ lệ thưởng tương ứng theo công thức:</p>
      <p class="green">Tiền thắng = Tiền cược x Tỷ lệ trả của tụ x Tỷ lệ nhân thưởng</p>
      <p>Ví dụ: Người chơi đặt cược 10K vào tụ Tài, tụ Tài thắng và được nhân thưởng <b class="gold">x10</b></p>
      <p class="gold">Tiền thắng người chơi nhận được = 10K x 2 x 10 = 200K</p>
      <p><small>Thiềm Thử được chọn ngẫu nhiên sau khi đóng cược, hoàn toàn độc lập với kết quả xúc xắc.</small></p></div>`;
  }
  const tabsHTML = on => `<div class="sb-tabs"><button type="button" data-tab="rules" class="${on === 'rules' ? 'on' : ''}">LUẬT CHƠI</button><button type="button" data-tab="bonus" class="${on === 'bonus' ? 'on' : ''}">NHÂN THƯỞNG</button></div>`;
  function openRules(tab = 'rules') {
    const m = openModal('rules', tab === 'rules' ? 'LUẬT CHƠI' : 'NHÂN THƯỞNG', (tab === 'rules' ? rulesHTML() : bonusHTML()) + tabsHTML(tab));
    $$('.sb-tabs button', m).forEach(b => b.addEventListener('click', () => openRules(b.dataset.tab)));
  }

  // ---------- Hiển thị cơ bản ----------
  function setStatus(t) { $('#sb-status').textContent = t; }
  function toast(msg, type = '') {
    const t = $('#sb-toast'); t.textContent = msg; t.className = 'sb-toast on ' + type;
    clearTimeout(S.toastTimer); S.toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
  }
  const cellEl = key => stageEl.querySelector(`.sb-cell[data-key="${key}"]`);
  function resultLabel(d) { const c = L.classify(d); const s = d[0] + d[1] + d[2]; return c === 'bao' ? `Bão ${d[0]}` : `${s} / ${c === 'tai' ? 'Tài' : 'Xỉu'}`; }

  function renderRoad() {
    const last = store.hist.slice(0, 12).reverse();
    $('#sb-road').innerHTML = last.map(h => `<i class="sb-bead ${L.classify(h.d)}" title="#${h.id}: ${h.d.join('-')}"></i>`).join('');
    // "Số nóng": lần gần nhất ra đôi/bão và cách đây bao nhiêu phiên
    let html = '';
    for (let i = 0; i < store.hist.length; i++) {
      const d = store.hist[i].d; let face = 0, n = 0;
      for (let f = 1; f <= 6; f++) { const c = d.filter(x => x === f).length; if (c >= 2) { face = f; n = c; } }
      if (face) { html = `<span class="face">${NAMES[face - 1]}</span>${die(face, 'tx')}<em>x${n}</em><span>${i + 1} Phiên trước</span>`; break; }
    }
    $('#sb-hot').innerHTML = html.replace('<i class="sb-die', '<i style="font-size:17px" class="sb-die');
    if (store.hist[0]) {
      $('#sb-last-txt').textContent = resultLabel(store.hist[0].d);
      $('#sb-last-dice').innerHTML = store.hist[0].d.map(v => die(v, 'tx')).join('');
    }
  }

  function renderChips() {
    const bal = H.userState.balance;
    const vis = CHIPS.slice(S.chipOff, S.chipOff + WIN_PER_VIEW);
    $('#sb-chipwin').innerHTML = vis.map(v => {
      const idx = CHIPS.indexOf(v);
      return `<button type="button" class="sb-chip ${idx === S.chipIdx ? 'sel' : ''}" data-idx="${idx}" style="--c:${CHIP_COLOR[v]}" aria-label="Chip ${short(v)}" ${bal < v ? 'disabled' : ''}>${skin(`chip-${short(v).toLowerCase()}.png`, '', '')}<span class="lbl">${short(v)}</span></button>`;
    }).join('');
    $('#sb-chip-prev').disabled = S.chipOff <= 0;
    $('#sb-chip-next').disabled = S.chipOff + WIN_PER_VIEW >= CHIPS.length;
    $('#sb-chip-prev').style.opacity = S.chipOff <= 0 ? .35 : 1;
    $('#sb-chip-next').style.opacity = S.chipOff + WIN_PER_VIEW >= CHIPS.length ? .35 : 1;
  }
  function ensureAffordableChip() {
    const bal = H.userState.balance;
    if (CHIPS[S.chipIdx] > bal) { let i = S.chipIdx; while (i > 0 && CHIPS[i] > bal) i--; S.chipIdx = i; if (S.chipIdx < S.chipOff) S.chipOff = S.chipIdx; }
  }
  function renderActions() {
    const betting = S.phase === 'bet';
    const myTotal = Object.values(S.bets).reduce((a, b) => a + b, 0);
    $('#sb-repeat').disabled = !(betting && !myTotal && S.prevBets && Object.keys(S.prevBets).length);
    $('#sb-double').disabled = !(betting && myTotal > 0);
  }
  function renderPools() {
    ['tai', 'xiu', 'le', 'chan'].forEach(k => { const e = stageEl.querySelector(`[data-pool="${k}"]`); if (e) e.textContent = S.pool[k] ? short(S.pool[k]) : ''; });
  }
  function renderMine(key) {
    const c = cellEl(key); if (!c) return;
    const m = $('.sb-mine', c); const amt = S.bets[key] || 0;
    if (amt) { m.textContent = short(amt); m.style.setProperty('--c', chipColor(amt)); m.classList.add('on'); } else { m.textContent = ''; m.classList.remove('on'); }
  }
  function renderAccount() {
    const name = H.getUsername() || 'Khách';
    $('#sb-me-name').textContent = name; $('#sb-me-ini').textContent = name[0].toUpperCase();
    $('#sicbo-balance').textContent = fmt(H.userState.balance);
    const seatBal = $('.sb-player.me .sb-pbal span'); if (seatBal) seatBal.textContent = short(H.userState.balance);
  }
  const denomFor = amt => { let d = CHIPS[0]; for (const v of CHIPS) if (amt >= v) d = v; return d; };
  // Ruột chip: màu dự phòng, có ảnh chip trong assets/sicbo/ thì tự phủ lên
  const chipFace = amt => `<img src="assets/sicbo/chip-${short(denomFor(amt)).toLowerCase()}.png" alt="" onload="this.parentNode.classList.add('img')" onerror="this.remove()">`;
  let lastChipSfx = 0;
  const playChipSfx = () => { const now = performance.now(); if (now - lastChipSfx >= 75) { lastChipSfx = now; H.playChipSound(); } };
  const gauss = () => (rnd(1) + rnd(1)) / 2; // phân bố tụ về tâm, tránh rải rác sát mép ô
  const chipMaxFor = key => (key === 'tai' || key === 'xiu') ? 36 : (key === 'le' || key === 'chan' || key === 'bao' || key.startsWith('sum') || key.startsWith('face')) ? 20 : 12;
  const chipPos = key => {
    const c = cellEl(key);
    const w = c ? c.clientWidth : 60;
    const h = c ? c.clientHeight : 50;
    const chipSize = 18;
    if (key === 'tai' || key === 'xiu') {
      // Dồn thành cụm dày đẹp ở nửa dưới ô Tài/Xỉu để không che chữ lớn
      const pileX = (rnd(1) < 0.5 ? 0.34 : 0.66) * w;
      const l = pileX + (gauss() - 0.5) * Math.min(48, w * 0.42) - chipSize / 2;
      const t = h * 0.72 + (gauss() - 0.5) * Math.min(26, h * 0.28) - chipSize / 2;
      return { l: Math.max(4, Math.min(w - chipSize - 4, l)), t: Math.max(h * 0.42, Math.min(h - chipSize - 4, t)) };
    }
    if (key === 'le' || key === 'chan') {
      const l = w * 0.5 + (gauss() - 0.5) * Math.min(48, w * 0.48) - chipSize / 2;
      const t = h * 0.55 + (gauss() - 0.5) * Math.min(12, h * 0.28) - chipSize / 2;
      return { l: Math.max(4, Math.min(w - chipSize - 4, l)), t: Math.max(2, Math.min(h - chipSize - 2, t)) };
    }
    const l = w * 0.5 + (gauss() - 0.5) * Math.max(8, w * 0.38) - chipSize / 2;
    const t = h * 0.56 + (gauss() - 0.5) * Math.max(8, h * 0.36) - chipSize / 2;
    return { l: Math.max(3, Math.min(w - chipSize - 3, l)), t: Math.max(3, Math.min(h - chipSize - 3, t)) };
  };
  function addBotChip(key, amt, pos) {
    const c = cellEl(key); if (!c) return;
    const wrap = $('.sb-chips', c); if (!wrap) return;
    const max = chipMaxFor(key);
    S.botChipCount[key] = (S.botChipCount[key] || 0) + 1;
    // Khi đầy thì thay thế chip cũ nhất để bàn luôn sinh động nhưng không nặng máy
    while (wrap.children.length >= max) wrap.firstElementChild.remove();
    const ch = document.createElement('i'); ch.className = 'sb-bchip';
    ch.style.setProperty('--c', chipColor(amt)); ch.innerHTML = chipFace(amt);
    const q = pos || chipPos(key); ch.style.left = q.l + 'px'; ch.style.top = q.t + 'px';
    wrap.appendChild(ch);
  }
  /** Chip bay từ avatar người chơi (hoặc nút "đang online") tới ô cược, xong mới tính vào ô + phát tiếng chip. */
  function flyChip(srcEl, key, amt, pos, onLand) {
    const cell = cellEl(key); const layer = $('#sb-fly');
    if (!srcEl || !cell || !layer || !layer.animate || layer.children.length >= 48) { if (onLand) onLand(); return; }
    const sr = srcEl.getBoundingClientRect(), cr = cell.getBoundingClientRect(), st = stageEl.getBoundingClientRect(), k = stageCtl.scale || 1;
    const ax = (sr.left - st.left + sr.width / 2) / k, ay = (sr.top - st.top + sr.height / 2) / k;
    const tx = (cr.left - st.left) / k + pos.l + 10, ty = (cr.top - st.top) / k + pos.t + 10;
    const el = document.createElement('i'); el.className = 'sb-flychip';
    el.style.setProperty('--c', chipColor(amt)); el.innerHTML = chipFace(amt);
    el.style.left = (ax - 10) + 'px'; el.style.top = (ay - 10) + 'px';
    layer.appendChild(el);
    const dx = tx - ax, dy = ty - ay;
    const dur = (380 + rnd(260)) * Math.max(TS, 0.35);
    const anim = el.animate([
      { transform: 'translate(0,0) scale(.55) rotate(0deg)', opacity: .15 },
      { transform: `translate(${dx * .55}px, ${dy * .55 - 46}px) scale(1.25) rotate(200deg)`, opacity: 1, offset: .55 },
      { transform: `translate(${dx}px, ${dy}px) scale(1) rotate(360deg)`, opacity: 1 }
    ], { duration: dur, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' });
    // Đáp xuống đúng một lần: bằng sự kiện hoạt ảnh, hoặc đồng hồ dự phòng nếu tab bị làm chậm/máy yếu
    let landed = false;
    const land = () => { if (landed) return; landed = true; el.remove(); if (onLand) onLand(); };
    anim.onfinish = land;
    anim.oncancel = () => el.remove();
    setTimeout(land, dur + 150);
  }
  const mySeatAvatar = () => $('.sb-player.me .sb-avatar') || $('.sb-me .sb-avatar');

  // ---------- Vòng chơi ----------
  function setPhase(p, ms) {
    S.phase = p; S.phaseStart = performance.now(); S.phaseEnd = S.phaseStart + ms * TS;
    stageEl.dataset.phase = p; renderActions();
  }
  function updateTimer() {
    const now = performance.now();
    const total = S.phaseEnd - S.phaseStart; const rem = Math.max(0, S.phaseEnd - now);
    const secs = Math.ceil(rem / (1000 * TS));
    $('#sb-timer-num').textContent = String(secs).padStart(2, '0');
    $('#sb-ring').style.strokeDashoffset = String(131.95 * (1 - (total ? rem / total : 0)));
    const t = $('#sb-timer'); const warn = S.phase === 'bet' && secs <= 10; const dang = S.phase === 'bet' && secs <= 5;
    t.classList.toggle('warn', warn && !dang); t.classList.toggle('danger', dang);
  }
  function startLoop() { stopLoop(); S.tickTimer = setInterval(tick, 120); }
  function stopLoop() { clearInterval(S.tickTimer); clearTimeout(S.botTimer); clearInterval(S.shakeTimer); clearTimeout(S.nanTimer); }
  const isSynced = () => !!(SYNC && SYNC.isConfigured && SYNC.state && SYNC.state.ready && typeof SYNC.getCurrentSicboState === 'function');
  function resetVaseTransform(showLid = false) {
    const lid = $('#sb-tx-lid');
    if (!lid) return;
    lidState.dragging = false; lidState.x = 0; lidState.y = 0; lidState.vx = 0; lidState.vy = 0;
    lid.style.transition = 'none';
    lid.style.transform = 'translate3d(0, 0, 0)';
    lid.style.opacity = '1';
    lid.classList.toggle('hidden', !showLid);
  }

  function tick() {
    if (!S.active) return;
    if (isSynced()) {
      const ss = SYNC.getCurrentSicboState();
      if (!S.round || S.round.id !== ss.roundId) {
        startRound(ss);
        return;
      }
      S.phaseStart = performance.now() - ss.phaseElapsedMs;
      S.phaseEnd = performance.now() + ss.phaseRemainingMs;
      updateTimer();
      if (ss.phase !== S.phase) {
        if (ss.phase === 'bet' && S.phase === 'shake') beginBetting(ss);
        else if (ss.phase === 'nan' && S.phase !== 'reveal') closeBets(ss);
        else if (ss.phase === 'reveal') reveal(ss);
        else if (ss.phase === 'payout') payout(ss);
        else if (ss.phase === 'bet') beginBetting(ss);
      }
      return;
    }
    updateTimer();
    if (performance.now() < S.phaseEnd) return;
    if (S.phase === 'shake') beginBetting();
    else if (S.phase === 'bet') closeBets();
    else if (S.phase === 'nan') reveal();
    else if (S.phase === 'reveal') payout();
    else if (S.phase === 'payout') startRound();
  }

  function startRound(syncState) {
    $$('.sb-cell').forEach(c => { c.classList.remove('sb-win'); $('.sb-chips', c).innerHTML = ''; $('.sb-bonus', c).classList.remove('on'); $('.sb-mine', c).classList.remove('on'); c.disabled = true; });
    $('#sb-fly').innerHTML = '';
    $('#sb-board').classList.remove('sb-settled');
    stageEl.classList.remove('sb-bonus-on');
    $('#sb-banner').classList.remove('on'); $('#sb-toadcall').classList.remove('on');
    resetVaseTransform();
    S.bets = {}; S.betPromises = {}; S.pool = {}; S.botChipCount = {}; S.bonus = null; S.settled = false; S.counted = false; S.lastKeyShown = false;
    let id, dice, key;
    if (syncState) {
      id = syncState.roundId; dice = syncState.dice; key = syncState.key;
      store.seq = id;
    } else {
      store.seq += 1;
      id = store.seq;
      dice = [rndInt(1, 6), rndInt(1, 6), rndInt(1, 6)];
      key = dice.join('-') + '|' + randKey();
    }
    S.round = { id, dice, key, md5: L.md5(key) };
    saveStore();
    $('#sb-phien').textContent = '#' + S.round.id;
    renderPools(); renderChips(); renderActions(); renderAccount();
    if (syncState && syncState.phase !== 'shake') {
      S.phaseStart = performance.now() - syncState.phaseElapsedMs;
      S.phaseEnd = performance.now() + syncState.phaseRemainingMs;
      if (syncState.phase === 'bet') beginBetting(syncState);
      else if (syncState.phase === 'nan') closeBets(syncState);
      else if (syncState.phase === 'reveal') reveal(syncState);
      else if (syncState.phase === 'payout') payout(syncState);
      return;
    }
    // Xúc xắc được LẮC NGAY ĐẦU VÁN: lắc xong úp bát xuống, để đó trong lúc mọi người cược, hết giờ cược mới mở
    setStatus('ĐANG LẮC'); setPhase('shake', CFG.shakeMs);
    if (syncState) { S.phaseStart = performance.now() - syncState.phaseElapsedMs; S.phaseEnd = performance.now() + syncState.phaseRemainingMs; }
    updateTimer();
    H.playDiceRollSound(CFG.shakeMs * TS / 1000);
  }

  function beginBetting(syncState) {
    if (!syncState || syncState.phaseElapsedMs < 1500) H.playDiceLandSound(); // bát úp xuống bàn
    resetVaseTransform();
    $$('.sb-cell').forEach(c => { c.disabled = false; });
    $('#sb-hash').innerHTML = `<span class="k">MD5:</span><span class="k-md5">${S.round.md5}</span>`;
    setStatus('CHỜ CƯỢC'); setPhase('bet', CFG.betMs);
    if (syncState) { S.phaseStart = performance.now() - syncState.phaseElapsedMs; S.phaseEnd = performance.now() + syncState.phaseRemainingMs; }
    renderActions(); updateTimer(); scheduleBots(true);
  }

  const BOT_W = (() => {
    const w = [['tai', 18], ['xiu', 18], ['le', 7], ['chan', 7], ['bao', 2]];
    for (let i = 1; i <= 6; i++) { w.push(['triple' + i, 1], ['pair' + i, 1.5], ['face' + i, 2.5]); }
    L.COMBOS.forEach(([a, b]) => w.push(['cp' + a + b, 1]));
    for (let s = 4; s <= 17; s++) w.push(['sum' + s, 1.6]);
    return w;
  })();
  const BOT_TOTAL_W = BOT_W.reduce((s, x) => s + x[1], 0);
  const BOT_CHIP_W = [[1e3, 30], [5e3, 25], [1e4, 18], [5e4, 10], [1e5, 8], [5e5, 5], [1e6, 3], [5e6, 1]];
  const BOT_CHIP_TOTAL = BOT_CHIP_W.reduce((s, x) => s + x[1], 0);
  function weighted(list, total) { let r = rnd(total); for (const [v, w] of list) { if ((r -= w) < 0) return v; } return list[0][0]; }

  /** Một bot đặt chip: mô phỏng bàn đông hơn 900 người chơi (từ ghế + nút online). */
  function botBet() {
    if (!S.active || S.phase !== 'bet' || !S.round) return;
    const small = rnd(1) < 0.62;
    const key = weighted(BOT_W, BOT_TOTAL_W);
    const amt = small ? pick([1e3, 1e3, 5e3, 5e3, 1e4, 1e4, 5e4]) : weighted(BOT_CHIP_W, BOT_CHIP_TOTAL);
    const seats = $$('.sb-player:not(.me):not(.real)');
    const src = (small || !seats.length) ? $('#sb-online') : $('.sb-avatar', pick(seats));
    const pos = chipPos(key); const rid = S.round.id;
    flyChip(src, key, amt, pos, () => {
      if (!S.active || !S.round || S.round.id !== rid) return;
      S.pool[key] = (S.pool[key] || 0) + amt; addBotChip(key, amt, pos); renderPools(); playChipSfx();
    });
  }
  function scheduleBots(burstStart) {
    clearTimeout(S.botTimer);
    const waveMs = Math.max(0.25, CFG.chipWaveSeconds) * 1000 * TS;
    const minN = Math.min(CFG.chipsPerWaveMin, CFG.chipsPerWaveMax);
    const maxN = Math.max(CFG.chipsPerWaveMin, CFG.chipsPerWaveMax);
    const fireWave = () => {
      if (!S.active || S.phase !== 'bet') return;
      const n = rndInt(minN, maxN);
      for (let i = 0; i < n; i++) setTimeout(botBet, i * 55 * TS);
    };
    if (burstStart) fireWave();
    const step = () => {
      if (!S.active || S.phase !== 'bet') return;
      fireWave();
      S.botTimer = setTimeout(step, waveMs);
    };
    S.botTimer = setTimeout(step, waveMs);
  }

  function closeBets(syncState) {
    clearTimeout(S.botTimer);
    $$('.sb-cell').forEach(c => { c.disabled = true; });
    if (isSynced()) {
      let bi = 0; S.bonus = L.rollBonus(() => SYNC.seededRand(`sb:${S.round.id}:bonus:${bi++}`), CFG.bonusProb);
    } else {
      S.bonus = L.rollBonus(() => rnd(1), CFG.bonusProb);     // Thiềm Thử chọn sau khi đóng cược, độc lập với xúc xắc
    }
    resetVaseTransform();
    if (store.nan) {
      // Nặn bát top-down giống hệt Tài Xỉu: hiện 3 viên xúc xắc đỏ-trắng dưới nắp bát màu vase
      $('#sb-tx-dice-group').innerHTML = S.round.dice.map(v => createTxDiceSvg(v)).join('');
      resetVaseTransform(true);
      setStatus('NẶN BÀI'); setPhase('nan', CFG.nanWaitMs);
      if (syncState) { S.phaseStart = performance.now() - syncState.phaseElapsedMs; S.phaseEnd = performance.now() + syncState.phaseRemainingMs; }
      toast('Kéo bát để nặn từng viên xúc xắc!');
    } else reveal(syncState);
  }

  function reveal(syncState) {
    if (S.phase === 'reveal' && syncState) return;
    resetVaseTransform();
    setStatus('MỞ BÁT'); setPhase('reveal', CFG.revealMs);
    if (syncState) { S.phaseStart = performance.now() - syncState.phaseElapsedMs; S.phaseEnd = performance.now() + syncState.phaseRemainingMs; }
    const r = S.round; const cls = L.classify(r.dice); const sum = r.dice[0] + r.dice[1] + r.dice[2];
    $('#sb-tx-dice-group').innerHTML = r.dice.map(v => createTxDiceSvg(v)).join('');
    resetVaseTransform(false);
    const bn = $('#sb-banner');
    bn.innerHTML = cls === 'bao' ? `<span class="b">BÃO ${r.dice[0]}</span>` : `${sum} - <span class="${cls === 'tai' ? 't' : 'x'}">${cls === 'tai' ? 'Tài' : 'Xỉu'}</span>`;
    bn.classList.add('on');
    // KEY: lộ ra để người chơi đối chiếu với MD5 đã công bố từ đầu ván
    const [dp, rp] = [r.dice.join('-'), r.key.split('|')[1]];
    $('#sb-hash').innerHTML = `<span class="k">KEY:</span> <span class="k-dice">${dp}</span>|<span class="k-rand">${rp}</span>`;
    S.lastKeyShown = true;
    if (S.bonus) {
      const info = L.cellInfo(S.bonus.key);
      setTimeout(() => {
        if (!S.active || (S.phase !== 'reveal' && S.phase !== 'payout')) return;
        const tc = $('#sb-toadcall'); tc.textContent = `THIỀM THỬ x${S.bonus.mul} • ${info.label}`; tc.classList.add('on');
        const c = cellEl(S.bonus.key); if (c) { const b = $('.sb-bonus', c); b.textContent = 'x' + S.bonus.mul; b.classList.add('on'); }
        stageEl.classList.add('sb-bonus-on');
        H.playTone(980, 0.2, 'sine', 0.07, 1400);
      }, 900 * TS);
    }
  }

  function settleRound(silent) {
    if (S.settled) return null;
    S.settled = true;
    const r = S.round; const res = L.settle(S.bets, r.dice, S.bonus);
    const st = H.userState;
    st.balance += res.ret;
    Object.values(res.per).forEach(p => { if (p.mult > st.bestMult) st.bestMult = p.mult; });
    store.hist.unshift({ id: r.id, d: r.dice, k: r.key, h: r.md5 });
    if (res.stake > 0) store.mine.unshift({ id: r.id, d: r.dice, bet: res.stake, ret: res.ret, bonus: S.bonus && res.per[S.bonus.key] && res.per[S.bonus.key].mult ? S.bonus.mul : 0 });
    saveStore();
    if (res.stake > 0 && secActive()) secSettleAll(res);
    H.syncBalanceAndStats(secActive());
    return res;
  }

  function payout(syncState) {
    setStatus('TRẢ THƯỞNG'); setPhase('payout', CFG.payoutMs);
    if (syncState) { S.phaseStart = performance.now() - syncState.phaseElapsedMs; S.phaseEnd = performance.now() + syncState.phaseRemainingMs; }
    const res = settleRound(false);
    const win = res ? res.win : L.evaluate(S.round.dice);
    Object.keys(win).forEach(k => { const c = cellEl(k); if (c) c.classList.add('sb-win'); });
    $('#sb-board').classList.add('sb-settled');
    $('#sb-banner').classList.remove('on');
    let myNet = 0;
    if (res && res.stake > 0) {
      const board = $('#sb-board');
      Object.entries(res.per).forEach(([k, p], i) => {
        if (p.ret <= 0) return; const c = cellEl(k); if (!c) return;
        const f = document.createElement('div'); f.className = 'sb-float'; f.textContent = '+' + short(p.ret);
        const cr = c.getBoundingClientRect(), br = board.getBoundingClientRect(), sc = stageCtl.scale || 1;   // toạ độ thật / hệ số co sân khấu
        f.style.left = ((cr.left - br.left + cr.width / 2) / sc) + 'px'; f.style.top = ((cr.top - br.top) / sc + 4) + 'px'; f.style.animationDelay = (i * 120) + 'ms';
        board.appendChild(f); setTimeout(() => f.remove(), 2600 / Math.max(TS, .1));
      });
      myNet = res.net;
      if (res.ret > 0) H.playCashoutSound(res.ret);           // đúng tiếng ăn tiền của Tài Xỉu
      if (res.net > 0) toast(`THẮNG +${fmt(res.net)}đ`, 'win');
      else if (res.net === 0) toast('HÒA VỐN');
      else toast(`THUA -${fmt(-res.net)}đ`, 'err');
      S.prevBets = { ...S.bets };
    }
    // bong bóng "ăn thưởng" trên các ghế (ghế của mình hiện đúng số tiền thật)
    $$('.sb-player').forEach((p, i) => {
      let txt = '';
      if (p.classList.contains('me')) { if (myNet > 0) txt = '+' + short(myNet); }
      else if (rnd(1) < .6) txt = '+' + short(pick([1e5, 2e5, 5e5, 1e6, 2.05e6, 2.2e6, 5e4, 1e4]));
      if (!txt) return;
      const b = document.createElement('div'); b.className = 'sb-bubble'; b.textContent = txt; b.style.animationDelay = (i * 160) + 'ms'; p.appendChild(b); setTimeout(() => b.remove(), 2800);
    });
    BOTS.forEach(b => { b.bal = Math.max(1e3, Math.round(b.bal * (0.93 + rnd(0.16)))); });
    $$('.sb-player:not(.me):not(.real)').forEach(p => { $('.sb-pbal span', p).textContent = short(BOTS[+p.dataset.seat].bal); });
    renderRoad(); renderChips(); renderActions(); renderAccount();
  }

  // ---------- Đặt cược ----------
  function throwMyChip(key, amt) {
    const pos = chipPos(key);
    flyChip(mySeatAvatar(), key, amt, pos, () => H.playChipSound());
  }
  function placeBet(key, amtOverride) {
    if (S.phase !== 'bet') return toast(S.phase === 'shake' ? 'Đang lắc xúc xắc, chờ mở cược' : 'Đã hết thời gian đặt cược', 'err');
    const info = L.cellInfo(key); if (!info) return;
    const amt = amtOverride || CHIPS[S.chipIdx];
    const cur = S.bets[key] || 0;
    if (cur + amt > info.max) return toast(`Tụ này cược tối đa ${short(info.max)}`, 'err');
    if (H.userState.balance < amt) { toast('Số dư không đủ', 'err'); return false; }
    H.userState.balance -= amt; S.bets[key] = cur + amt;
    if (!S.counted) { S.counted = true; H.userState.totalBets += 1; }
    if (secActive()) secTrackBet(key, amt);
    if (isSynced()) { SYNC.broadcastSicboBet(S.round.id, key, amt, myClientId); if (SYNC.trackSicboPlayer) SYNC.trackSicboPlayer(getMyPresenceInfo()); }
    H.syncBalanceAndStats(secActive());
    throwMyChip(key, amt);
    renderMine(key); renderChips(); renderActions(); renderAccount(); ensureAffordableChip(); renderChips();
    return true;
  }
  function repeatBets() {
    if (S.phase !== 'bet' || !S.prevBets) return;
    const total = Object.values(S.prevBets).reduce((a, b) => a + b, 0);
    if (!total) return;
    if (H.userState.balance < total) return toast('Số dư không đủ để lặp lại', 'err');
    Object.entries(S.prevBets).forEach(([k, v], i) => { const info = L.cellInfo(k); const a = Math.min(v, info.max); H.userState.balance -= a; S.bets[k] = (S.bets[k] || 0) + a; if (secActive()) secTrackBet(k, a); renderMine(k); if (i < 8) setTimeout(() => throwMyChip(k, a), i * 70); });
    if (!S.counted) { S.counted = true; H.userState.totalBets += 1; }
    H.syncBalanceAndStats(secActive()); renderChips(); renderActions(); renderAccount();
  }
  function doubleBets() {
    if (S.phase !== 'bet') return;
    const total = Object.values(S.bets).reduce((a, b) => a + b, 0);
    if (!total) return;
    for (const [k, v] of Object.entries(S.bets)) if (v * 2 > L.cellInfo(k).max) return toast('Có tụ vượt mức cược tối đa', 'err');
    if (H.userState.balance < total) return toast('Số dư không đủ để nhân đôi', 'err');
    Object.entries(S.bets).forEach(([k, v], i) => { H.userState.balance -= v; S.bets[k] = v * 2; if (secActive()) secTrackBet(k, v); renderMine(k); if (i < 8) setTimeout(() => throwMyChip(k, v), i * 70); });
    H.syncBalanceAndStats(secActive()); renderChips(); renderActions(); renderAccount();
  }

  // ---------- Thống kê / lịch sử / xếp hạng / cài đặt ----------
  let statPage = 0;
  const COIN = { tai: ['#ffb3a6', '#e0242b', '#7d0d12'], xiu: ['#a9ccff', '#2f6bff', '#10307a'], bao: ['#fff0b0', '#f0b429', '#8f5a00'], d1: ['#fff0b0', '#f0b429', '#8f5a00'], d2: ['#a8ffb8', '#1fb85a', '#0a5f28'], d3: ['#b8ecff', '#2f9bff', '#0f4d99'] };
  /** Vẽ một "đồng xu" (viền sáng, lỗ giữa) lên canvas */
  function coin(g, x, y, r, kind, hilite) {
    const c = COIN[kind];
    if (hilite) { g.beginPath(); g.arc(x, y, r + 6, 0, 7); g.fillStyle = 'rgba(255,210,63,.35)'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#ffd23f'; g.stroke(); }
    const gr = g.createRadialGradient(x - r * .35, y - r * .4, r * .08, x, y, r);
    gr.addColorStop(0, c[0]); gr.addColorStop(.55, c[1]); gr.addColorStop(1, c[2]);
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = gr; g.fill();
    g.lineWidth = Math.max(2, r * .15); g.strokeStyle = 'rgba(255,255,255,.85)'; g.stroke();
    g.beginPath(); g.arc(x, y, r * .2, 0, 7); g.fillStyle = 'rgba(10,0,10,.7)'; g.fill();
    g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.55)'; g.stroke();
  }
  function openStats(page = 0) {
    statPage = page;
    const last = store.hist[0]; const lc = L.classify(last.d);
    const m = openModal('stats', 'THỐNG KÊ', `<div class="sb-stats"><div class="sub">PHIÊN GẦN NHẤT: <b>#${last.id}</b></div><div class="big">${lc === 'bao' ? 'BÃO' : (lc === 'tai' ? 'TÀI' : 'XỈU')} (${last.d.join('-')})</div><div id="sb-statbody"></div><button type="button" class="sb-statnav l" id="sb-st-l" aria-label="Trang trước">‹</button><button type="button" class="sb-statnav r" id="sb-st-r" aria-label="Trang sau">›</button></div>`);
    const flip = () => { statPage = (statPage + 1) % 2; drawStats(m); };
    $('#sb-st-l', m).addEventListener('click', flip); $('#sb-st-r', m).addEventListener('click', flip);
    drawStats(m);
  }
  function drawStats(m) {
    const body = $('#sb-statbody', m);
    if (statPage === 0) {
      const data = store.hist.slice(0, 22).reverse(); const n = data.length;
      body.innerHTML = `<canvas id="sb-cv" width="1400" height="640" role="img" aria-label="Biểu đồ tổng điểm và 3 xúc xắc của các phiên gần nhất"></canvas><div class="sb-legend"><span><i class="sb-bead d1"></i>XÚC XẮC 1</span><span><i class="sb-bead d2"></i>XÚC XẮC 2</span><span><i class="sb-bead d3"></i>XÚC XẮC 3</span></div>`;
      const cv = $('#sb-cv', m); const g = cv.getContext('2d'); const W = cv.width, Hh = cv.height, padL = 70, padR = 30;
      const x = i => padL + 26 + (W - padL - padR - 52) * (n <= 1 ? .5 : i / (n - 1));
      const topY = v => 30 + (18 - v) / 15 * 240; const botY = v => 350 + (6 - v) / 5 * 230;
      g.fillStyle = '#130423'; g.fillRect(0, 0, W, Hh);
      g.font = 'bold 22px system-ui'; g.fillStyle = '#e8d3a0'; g.textAlign = 'right';
      g.strokeStyle = 'rgba(160,110,60,.75)'; g.lineWidth = 1.5;
      // khung lưới nâu giống bảng gốc: đường ngang theo giá trị + đường dọc theo từng phiên
      [[3, 18, 3, topY], [1, 6, 1, botY]].forEach(([a, b, st, fy]) => {
        const y0 = fy(b), y1 = fy(a);
        g.strokeRect(padL, y0, W - padL - padR, y1 - y0);
        for (let v = a; v <= b; v += st) { g.beginPath(); g.moveTo(padL, fy(v)); g.lineTo(W - padR, fy(v)); g.stroke(); g.fillText(String(v), padL - 12, fy(v) + 8); }
        for (let i = 0; i < n; i++) { g.beginPath(); g.moveTo(x(i), y0); g.lineTo(x(i), y1); g.stroke(); }
      });
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath();
      data.forEach((h, i) => { const y = topY(h.d[0] + h.d[1] + h.d[2]); i ? g.lineTo(x(i), y) : g.moveTo(x(i), y); }); g.stroke();
      data.forEach((h, i) => coin(g, x(i), topY(h.d[0] + h.d[1] + h.d[2]), 15, L.classify(h.d), i === n - 1));
      [['d1', '#e8b830'], ['d2', '#1f9d3a'], ['d3', '#22b8cf']].forEach(([kind, col], k) => {
        g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); data.forEach((h, i) => { const y = botY(h.d[k]); i ? g.lineTo(x(i), y) : g.moveTo(x(i), y); }); g.stroke();
      });
      [['d1', 0], ['d2', 1], ['d3', 2]].forEach(([kind, k]) => data.forEach((h, i) => coin(g, x(i), botY(h.d[k]), 13, kind, false)));
    } else {
      const cnt = arr => arr.reduce((a, h) => { a[L.classify(h.d)]++; return a; }, { tai: 0, xiu: 0, bao: 0 });
      const nb = (kind, v, last) => `<i class="sb-nb ${kind} ${last ? 'last' : ''}">${v}</i>`;
      // Bảng 1: 100 phiên gần nhất, mỗi cột 5 phiên, phiên mới nhất ở góc trên bên phải
      const c100 = cnt(store.hist.slice(0, 100));
      const plate = store.hist.slice(0, 100).map((h, i) => { const col = 19 - Math.floor(i / 5), row = (i % 5) + 1; const s = h.d[0] + h.d[1] + h.d[2]; return `<span style="grid-area:${row}/${col + 1}">${nb(L.classify(h.d), s, i === 0)}</span>`; }).join('');
      // Bảng 2: cầu theo chuỗi (cùng kết quả xếp thành một cột, tối đa 5 ô)
      const cols = []; let lastT = null;
      store.hist.slice(0, 160).reverse().forEach(h => {
        const c = L.classify(h.d), s = h.d[0] + h.d[1] + h.d[2];
        if (c === 'bao') { if (!cols.length) cols.push([]); cols[cols.length - 1].push({ c, s }); return; }
        if (c !== lastT || !cols.length || cols[cols.length - 1].length >= 5) { cols.push([]); lastT = c; }
        cols[cols.length - 1].push({ c, s });
      });
      const shown = cols.slice(-20); const flat = shown.flat(); const cs = { tai: 0, xiu: 0, bao: 0 }; flat.forEach(o => cs[o.c]++);
      const lastCol = shown.length - 1;
      const road = shown.map((col, ci) => col.map((o, ri) => `<span style="grid-area:${ri + 1}/${ci + 1}">${nb(o.c, o.s, ci === lastCol && ri === col.length - 1)}</span>`).join('')).join('');
      body.innerHTML = `<div class="sb-counts"><span class="t">TÀI: ${c100.tai}</span><span class="x">XỈU: ${c100.xiu}</span><span class="b">BÃO: ${c100.bao}</span></div><div class="sb-plate5">${plate}</div>
        <div class="sb-counts"><span class="t">TÀI: ${cs.tai}</span><span class="x">XỈU: ${cs.xiu}</span><span class="b">BÃO: ${cs.bao}</span></div><div class="sb-road5">${road}</div>`;
    }
  }
  function openHistory() {
    const rows = store.mine.slice(0, 30).map(h => {
      const net = h.ret - h.bet; const cls = L.classify(h.d);
      return `<tr><td>#${h.id}</td><td>${h.d.join('-')} <small>(${cls === 'bao' ? 'Bão' : h.d[0] + h.d[1] + h.d[2] + (cls === 'tai' ? ' Tài' : ' Xỉu')})</small></td><td>${fmt(h.bet)}</td><td class="${net >= 0 ? 'sb-win-t' : 'sb-lose-t'}">${net >= 0 ? '+' : ''}${fmt(net)}${h.bonus ? ' <small>(x' + h.bonus + ')</small>' : ''}</td></tr>`;
    }).join('');
    openModal('history', 'LỊCH SỬ', `<div class="sb-scroll" style="max-height:380px">${rows ? `<table class="sb-table hist"><thead><tr><th>Phiên</th><th>Kết quả</th><th>Tiền cược</th><th>Thắng / Thua</th></tr></thead><tbody>${rows}</tbody></table>` : '<p style="text-align:center;padding:40px 0">Bạn chưa có ván cược nào.</p>'}</div>`);
  }
  async function openRank() {
    const m = openModal('rank', 'XẾP HẠNG', '<div class="sb-scroll" style="max-height:340px"><p style="text-align:center;padding:44px 0">Đang tải bảng xếp hạng...</p></div>', true);
    let list = [];
    try { list = await H.getRealLeaderboard(); } catch (_) { list = []; }
    if (!m.isConnected) return;                       // người chơi đã đóng trong lúc chờ
    const guest = !H.getUsername();
    const rows = list.map((p, i) => `<tr ${p.me ? 'style="background:#ffd23f22"' : ''}><td>${i + 1}</td><td>${esc(p.name)}${p.me ? ' <small>(bạn)</small>' : ''}</td><td class="sb-win-t">${fmt(p.score)}</td></tr>`).join('');
    $('.sb-scroll', m).innerHTML = `${rows ? `<table class="sb-table hist"><thead><tr><th>Hạng</th><th>Tài khoản</th><th>Tổng số dư</th></tr></thead><tbody>${rows}</tbody></table>` : '<p style="text-align:center;padding:36px 0">Chưa có tài khoản nào trên bảng xếp hạng.</p>'}<p style="text-align:center"><small>Chỉ hiện tài khoản thật đã đăng ký.${guest ? ' Hãy đăng nhập để tên của bạn có mặt trên bảng.' : ''}</small></p>`;
  }
  function openSettings() {
    const row = (id, t, d, on) => `<div class="sb-setrow"><div>${t}<small>${d}</small></div><button type="button" class="sb-switch" role="switch" id="${id}" aria-checked="${on}" aria-label="${t}"></button></div>`;
    const m = openModal('set', 'CÀI ĐẶT', `<div class="sb-scroll">${row('sw-sound', 'Âm thanh', 'Bật/tắt hiệu ứng âm thanh toàn game', !!H.userState.soundOn)}${row('sw-nan', 'Nặn bài', 'Kéo bát để soi từng viên xúc xắc giống Tài Xỉu', store.nan)}${row('sw-lowfx', 'Hiệu ứng nhẹ', 'Giảm chớp sáng, phù hợp máy yếu', store.lowfx)}</div>`, true);
    const bind = (id, fn) => $('#' + id, m).addEventListener('click', e => { const on = e.currentTarget.getAttribute('aria-checked') !== 'true'; e.currentTarget.setAttribute('aria-checked', on); fn(on); });
    bind('sw-sound', on => { H.userState.soundOn = on; H.saveState(); });
    bind('sw-nan', on => { store.nan = on; saveStore(); applyToggles(); });
    bind('sw-lowfx', on => { store.lowfx = on; saveStore(); applyToggles(); });
  }
  function applyToggles() {
    $('#sb-nan').setAttribute('aria-pressed', String(store.nan));
    stageEl.classList.toggle('sb-lowfx', store.lowfx);
  }

  // Kiểm tra MD5 ngay trong game (bấm vào chuỗi KEY)
  function verifyKey() {
    // Luôn kiểm tra đúng ván đang hiện KEY (ở pha mở bát, ván này chưa kịp vào lịch sử)
    if (!S.round || !S.lastKeyShown) return;
    const r = { id: S.round.id, k: S.round.key, h: S.round.md5 };
    const calc = L.md5(r.k);
    openModal('verify', 'KIỂM TRA MD5', `<div class="sb-scroll"><p>Phiên <b>#${r.id}</b></p><h4>KEY</h4><p class="mono">${esc(r.k)}</p><h4>MD5 đã công bố trước khi lắc</h4><p class="mono">${r.h}</p><h4>MD5 tính lại từ KEY</h4><p class="mono">${calc}</p><p class="${calc === r.h ? 'green' : 'warn'}" style="font-size:17px">${calc === r.h ? '✔ KHỚP — kết quả minh bạch, không bị thay đổi.' : '✘ KHÔNG KHỚP'}</p></div>`, true);
  }

  // ---------- Chat giả lập ----------
  function addChat(name, text) {
    const box = $('#sb-chat-msgs'); if (!box) return;
    const d = document.createElement('div'); d.innerHTML = `<b>${esc(name)}:</b>${esc(text)}`; box.appendChild(d);
    while (box.children.length > 40) box.firstChild.remove(); box.scrollTop = box.scrollHeight;
  }
  let chatTimer = 0;
  function startChat() { stopChat(); chatTimer = setInterval(() => addChat(pick(BOTS).n, pick(CHAT_LINES)), 4200); }
  function stopChat() { clearInterval(chatTimer); }

  // ---------- Vào / ra bàn ----------
  const lobby = document.getElementById('lobby-screen');
  let stageCtl;
  function enter() {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    screen.classList.add('active');
    S.active = true;
    seatState.me = rndInt(0, BOTS.length - 1);          // người thật vào bàn: ngồi thế chỗ một bot
    seatState.peers = {};
    seatState.joinedAt = Date.now();
    renderSeats();
    H.fitMiniStage(stageCtl);
    H.syncBalanceAndStats(true);
    renderAccount(); renderRoad(); ensureAffordableChip(); renderChips(); applyToggles();
    if (isSynced()) {
      const ss = SYNC.getCurrentSicboState();
      const hist = SYNC.getSicboHistory(ss.roundId, 120);
      store.hist = hist.map(h => ({ id: h.id, d: h.d, k: h.k, h: L.md5(h.k) }));
      renderRoad();
      let initialSyncDone = false;
      SYNC.joinSicboPoolChannel(
        ev => {
          if (!S.active || !S.round || ev.roundId !== S.round.id || !ev.key || !ev.amount) return;
          S.pool[ev.key] = (S.pool[ev.key] || 0) + ev.amount;
          renderPools();
          const pos = chipPos(ev.key);
          const peerSeat = ev.clientId ? stageEl.querySelector(`.sb-player[data-client-id="${ev.clientId}"] .sb-avatar`) : null;
          flyChip(peerSeat || $('#sb-online'), ev.key, ev.amount, pos, () => { addBotChip(ev.key, ev.amount, pos); playChipSfx(); });
        },
        {
          clientId: myClientId,
          onJoin: peer => {
            if (!S.active || !peer || peer.clientId === myClientId) return;
            showJoinPopup(peer);
            const cur = Object.values(seatState.peers);
            if (!cur.some(x => x.clientId === peer.clientId)) {
              cur.push(peer);
              assignPeerSeats(cur);
              renderSeats();
            }
          },
          onPresence: players => {
            if (!S.active) return;
            const prevIds = new Set(Object.values(seatState.peers).map(x => x.clientId));
            assignPeerSeats(players);
            renderSeats();
            if (initialSyncDone) {
              Object.values(seatState.peers).forEach(p => {
                if (!prevIds.has(p.clientId)) showJoinPopup(p);
              });
            }
            initialSyncDone = true;
          }
        }
      );
      const myInfo = getMyPresenceInfo();
      if (SYNC.trackSicboPlayer) SYNC.trackSicboPlayer(myInfo);
      if (SYNC.broadcastSicboJoin) setTimeout(() => { if (S.active) SYNC.broadcastSicboJoin(getMyPresenceInfo()); }, 350);
      startChat(); startLoop(); startRound(ss);
    } else {
      startChat(); startLoop(); startRound();
    }
    $('#sb-online').textContent = String(rndInt(902, 985));
  }
  function exit() {
    // Rời bàn: đang cược thì hoàn tiền; đã khóa cược thì tính kết quả luôn để không mất tiền oan
    if (S.phase === 'bet') {
      const refund = Object.values(S.bets).reduce((a, b) => a + b, 0);
      if (refund) {
        if (secActive()) secRefundAll();
        H.userState.balance += refund;
        if (S.counted) H.userState.totalBets = Math.max(0, H.userState.totalBets - 1);
      }
      S.bets = {};
    } else if (S.phase !== 'shake' && !S.settled && S.round) settleRound(true);
    S.active = false; stopLoop(); stopChat(); closeModals();
    $('#sb-menu').classList.remove('open'); $('#sb-chat').classList.remove('open');
    $('#sb-fly').innerHTML = '';
    if (isSynced() && SYNC.untrackSicboPlayer) SYNC.untrackSicboPlayer();
    const jStack = $('#sb-join-stack'); if (jStack) jStack.innerHTML = '';
    S.phase = 'idle'; stageEl.dataset.phase = 'idle'; seatState.me = -1; seatState.peers = {};
    screen.classList.remove('active'); lobby.classList.add('active');
    H.syncBalanceAndStats(secActive());
  }

  // ---------- Khởi tạo ----------
  buildStage();
  stageCtl = H.registerMiniStage(stageEl);
  setPhase('bet', CFG.betMs); S.phase = 'idle'; stageEl.dataset.phase = 'idle';

  $('#sb-board').addEventListener('click', e => { const c = e.target.closest('.sb-cell'); if (c && !c.disabled) placeBet(c.dataset.key); });
  $('#sb-chipwin').addEventListener('click', e => { const b = e.target.closest('.sb-chip'); if (!b || b.disabled) return; S.chipIdx = +b.dataset.idx; renderChips(); H.playTone(700, 0.04, 'triangle', 0.05); });
  $('#sb-chip-prev').addEventListener('click', () => { S.chipOff = Math.max(0, S.chipOff - 1); renderChips(); });
  $('#sb-chip-next').addEventListener('click', () => { S.chipOff = Math.min(CHIPS.length - WIN_PER_VIEW, S.chipOff + 1); renderChips(); });
  $('#sb-repeat').addEventListener('click', repeatBets);
  $('#sb-double').addEventListener('click', doubleBets);
  $('#sb-nan').addEventListener('click', () => { store.nan = !store.nan; saveStore(); applyToggles(); toast(store.nan ? 'Đã bật nặn bài: kéo bát để nặn từng viên xúc xắc' : 'Đã tắt nặn bài'); });

  // Cơ chế nặn bát top-down Y ĐÚC Tài Xỉu (kéo để soi từng viên xúc xắc, hất/kéo > 68px để mở)
  const lidState = { dragging: false, x: 0, y: 0, startX: 0, startY: 0, vx: 0, vy: 0, lastT: 0 };
  const txLidEl = $('#sb-tx-lid');
  txLidEl.addEventListener('pointerdown', e => {
    if (S.phase !== 'nan') return;
    e.preventDefault();
    const sc = stageCtl.scale || 1;
    lidState.dragging = true;
    lidState.startX = e.clientX / sc - lidState.x;
    lidState.startY = e.clientY / sc - lidState.y;
    lidState.lastT = performance.now();
    lidState.vx = 0; lidState.vy = 0;
    txLidEl.style.transition = 'none';
    try { txLidEl.setPointerCapture(e.pointerId); } catch (_) {}
  });
  txLidEl.addEventListener('pointermove', e => {
    if (!lidState.dragging || S.phase !== 'nan') return;
    const sc = stageCtl.scale || 1;
    const now = performance.now(), dt = Math.max(8, now - lidState.lastT);
    const nx = e.clientX / sc - lidState.startX;
    const ny = e.clientY / sc - lidState.startY;
    lidState.vx = ((nx - lidState.x) / dt) * 1000;
    lidState.vy = ((ny - lidState.y) / dt) * 1000;
    lidState.x = nx; lidState.y = ny; lidState.lastT = now;
    txLidEl.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
  });
  const endLidDrag = e => {
    if (!lidState.dragging) return;
    lidState.dragging = false;
    try { txLidEl.releasePointerCapture(e.pointerId); } catch (_) {}
    const projX = lidState.x + (lidState.vx / 1000) * 99;
    const projY = lidState.y + (lidState.vy / 1000) * 99;
    if (Math.hypot(projX, projY) > 68) {
      txLidEl.style.transition = 'transform 260ms ease, opacity 220ms ease';
      txLidEl.style.transform = `translate3d(${projX * 1.4}px, ${projY * 1.4}px, 0)`;
      txLidEl.style.opacity = '0';
      setTimeout(() => {
        txLidEl.classList.add('hidden');
        txLidEl.style.opacity = '1';
        if (S.phase === 'nan') reveal();
      }, 220);
    } else {
      lidState.x = 0; lidState.y = 0;
      txLidEl.style.transition = 'transform 320ms ease';
      txLidEl.style.transform = 'translate3d(0, 0, 0)';
    }
  };
  txLidEl.addEventListener('pointerup', endLidDrag);
  txLidEl.addEventListener('pointercancel', endLidDrag);
  $('#sb-copy').addEventListener('click', () => {
    if (S.phase === 'shake' || !S.round) return toast('Đang lắc xúc xắc, chưa có mã MD5');
    const txt = S.lastKeyShown ? S.round.key : S.round.md5;
    try { navigator.clipboard.writeText(txt); toast(S.lastKeyShown ? 'Đã sao chép KEY' : 'Đã sao chép MD5'); } catch (_) { toast(txt); }
  });
  $('#sb-hash').addEventListener('click', () => { if (S.lastKeyShown) verifyKey(); });
  $('#sb-menu-btn').addEventListener('click', () => { const m = $('#sb-menu'); const open = !m.classList.contains('open'); m.classList.toggle('open', open); $('#sb-menu-btn').setAttribute('aria-expanded', String(open)); });
  $('#sb-menu').addEventListener('click', e => {
    const b = e.target.closest('button[data-act]'); if (!b) return; $('#sb-menu').classList.remove('open'); $('#sb-menu-btn').setAttribute('aria-expanded', 'false');
    ({ close: () => {}, exit, history: openHistory, rank: openRank, bonus: () => openRules('bonus'), rules: () => openRules('rules'), maxbet: () => openModal('max', 'MAX BET', `<div class="sb-scroll">${tableHTML()}</div>`, true), settings: openSettings })[b.dataset.act]();
  });
  $('#sb-stat-btn').addEventListener('click', () => openStats(0));
  $('#sb-rank-btn').addEventListener('click', openRank);
  $('#sb-chat-btn').addEventListener('click', () => $('#sb-chat').classList.toggle('open'));
  $('#sb-chat-form').addEventListener('submit', e => { e.preventDefault(); const i = $('#sb-chat-in'); const v = i.value.trim(); if (v) addChat(H.getUsername() || 'Bạn', v); i.value = ''; });
  $('#sb-road-box').addEventListener('click', () => openStats(0));
  $('#sb-road-box').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStats(0); } });
  $('#sb-chat-close').addEventListener('click', () => $('#sb-chat').classList.remove('open'));
  const closeSidePanels = () => { $('#sb-menu').classList.remove('open'); $('#sb-menu-btn').setAttribute('aria-expanded', 'false'); $('#sb-chat').classList.remove('open'); };
  // bấm ra ngoài menu / khung chat thì tự thu vào (không phải đi tìm nút tắt)
  stageEl.addEventListener('pointerdown', e => {
    const t = e.target;
    if (!t.closest('#sb-menu') && !t.closest('#sb-menu-btn')) { $('#sb-menu').classList.remove('open'); $('#sb-menu-btn').setAttribute('aria-expanded', 'false'); }
    if (!t.closest('#sb-chat') && !t.closest('#sb-chat-btn')) $('#sb-chat').classList.remove('open');
  });
  document.getElementById('btn-sicbo-rotate-back')?.addEventListener('click', exit);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.active) { if ($('.sb-modal')) closeModals(); else closeSidePanels(); } });

  document.getElementById('card-sicbo')?.addEventListener('click', enter);

  // số liệu sảnh
  const lobOnline = document.getElementById('lobby-sicbo-online');
  const lobPool = document.getElementById('lobby-sicbo-pool');
  const lobTick = () => { if (lobOnline) lobOnline.textContent = String(rndInt(780, 960)); if (lobPool) lobPool.textContent = fmt(60000000 + rndInt(0, 9500000)); };
  lobTick(); setInterval(lobTick, 6000);

  // Cho phép kiểm thử tự động (không ảnh hưởng người chơi)
  window.__sicbo = { S, CFG, store, enter, exit, placeBet, closeBets: () => { S.phaseEnd = 0; }, setDice: d => { S.round.dice = d; S.round.key = d.join('-') + '|' + S.round.key.split('|')[1]; S.round.md5 = L.md5(S.round.key); $('#sb-hash').innerHTML = `<span class="k">MD5:</span><span class="k-md5">${S.round.md5}</span>`; }, forceBonus: b => { S.bonus = b; } };
})();
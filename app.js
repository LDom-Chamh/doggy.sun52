(() => {
  'use strict';

  // ==================== STORAGE, ACCOUNTS & PERSISTENT STATE ====================
  const GUEST_STORAGE_KEY = 'skyace_minigame_v1';
  const ACCOUNTS_KEY = 'skyace_accounts_v1';
  const SESSION_KEY = 'skyace_session_v1';
  const SESSION_HASH_KEY = 'skyace_session_hash_v1';
  const SYNC = window.SkyAceSync || { isConfigured: false };
  const SECURE = window.SkyAceSecure || null;

  // Wrapper an toàn gọi RPC đặt/chốt cược server-side (chống F12 sửa tiền)
  function secActive() {
    return Boolean(SECURE && typeof SECURE.isReady === 'function' && SECURE.isReady());
  }
  function secApplyBalance(res) {
    if (!res || !res.ok) return;
    if (typeof res.balance === 'number' || (typeof res.balance === 'string' && res.balance !== '')) {
      userState.balance = Number(res.balance);
    }
    if (typeof res.safeBalance === 'number' || (typeof res.safeBalance === 'string' && res.safeBalance !== '')) {
      userState.safeBalance = Number(res.safeBalance);
    }
    if (typeof res.totalBets === 'number' || (typeof res.totalBets === 'string' && res.totalBets !== '')) {
      userState.totalBets = Number(res.totalBets);
    }
    if (typeof syncBalanceAndStats === 'function') syncBalanceAndStats(true);
  }
  function secPlaceBet(game, amount, roundId, pick) {
    if (!secActive()) return Promise.resolve(null);
    return SECURE.placeBet(game, amount, roundId, pick).then(res => {
      if (res && res.ok) secApplyBalance(res);
      return res;
    }).catch(() => ({ ok: false, error: 'Lỗi kết nối server.' }));
  }
  function secSettleBet(betPromiseOrId, outcome, mult) {
    if (!secActive() || !betPromiseOrId) return Promise.resolve(null);
    return Promise.resolve(betPromiseOrId).then(idOrRes => {
      const betId = typeof idOrRes === 'string' ? idOrRes : (idOrRes && idOrRes.betId);
      if (!betId) return null;
      return SECURE.settleBet(betId, outcome, mult).then(res => {
        if (res && res.ok) secApplyBalance(res);
        return res;
      });
    }).catch(() => ({ ok: false, error: 'Lỗi kết nối server.' }));
  }
  function secRefundTxBet(betPromiseOrId, refundAmount) {
    if (!secActive() || !betPromiseOrId || refundAmount <= 0 || !SECURE.refundTxBet) return Promise.resolve(null);
    return Promise.resolve(betPromiseOrId).then(idOrRes => {
      const betId = typeof idOrRes === 'string' ? idOrRes : (idOrRes && idOrRes.betId);
      if (!betId) return null;
      return SECURE.refundTxBet(betId, refundAmount).then(res => {
        if (res && res.ok) secApplyBalance(res);
        return res;
      });
    }).catch(() => ({ ok: false, error: 'Lỗi kết nối server.' }));
  }

  const INITIAL_HISTORY = [
    1.75, 3.11, 3.37, 1.64, 1.80, 2.25, 2.63, 1.05, 1.80, 1.22,
    1.65, 55.08, 10.79, 2.01, 1.43, 4.81, 17.21, 8.03, 1.31, 43.25
  ];

  function createDefaultUserData() {
    return {
      balance: 10000,
      safeBalance: 0,
      phone: '',
      flappyBest: 0,
      totalBets: 0,
      bestMult: 0,
      soundOn: true,
      musicOn: true,
      history: [...INITIAL_HISTORY]
    };
  }

  function loadAccounts() {
    try {
      const raw = localStorage.getItem(ACCOUNTS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveAccounts(accounts) {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    } catch (_) {}
  }

  function getSessionUsername() {
    try {
      return localStorage.getItem(SESSION_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function setSessionUsername(username, pwHash = null) {
    try {
      if (username) {
        localStorage.setItem(SESSION_KEY, username);
        if (pwHash !== null) localStorage.setItem(SESSION_HASH_KEY, pwHash);
      } else {
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_HASH_KEY);
      }
    } catch (_) {}
  }

  function getSessionHash() {
    try {
      return localStorage.getItem(SESSION_HASH_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  async function hashPassword(pw) {
    if (window.crypto && crypto.subtle) {
      const data = new TextEncoder().encode('skyace_salt_v1:' + pw);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback hash for file:// origins without Web Crypto
    let h = 2166136261;
    const str = 'skyace_salt_v1:' + pw;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'fb_' + (h >>> 0).toString(16);
  }

  let currentUsername = getSessionUsername();
  let currentPasswordHash = getSessionHash();
  let cloudSaveTimer = null;
  let cloudHydrated = !(SYNC.isConfigured && currentUsername && currentPasswordHash);

  function loadUserStateFor(username) {
    try {
      if (username) {
        const accounts = loadAccounts();
        const acc = accounts[username];
        if (acc) {
          return {
            balance: typeof acc.balance === 'number' ? acc.balance : 0,
            safeBalance: typeof acc.safeBalance === 'number' ? acc.safeBalance : 0,
            phone: acc.phone || '',
            flappyBest: acc.flappyBest || 0,
            totalBets: acc.totalBets || 0,
            bestMult: acc.bestMult || 0,
            soundOn: acc.soundOn !== false,
            musicOn: acc.musicOn !== false,
            history: Array.isArray(acc.history) && acc.history.length ? acc.history : [...INITIAL_HISTORY]
          };
        }
        if (SYNC.isConfigured) {
          return createDefaultUserData();
        }
        currentUsername = '';
        setSessionUsername('');
      }
      const raw = localStorage.getItem(GUEST_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          balance: typeof parsed.balance === 'number' ? parsed.balance : 0,
          safeBalance: typeof parsed.safeBalance === 'number' ? parsed.safeBalance : 0,
          phone: parsed.phone || '',
          flappyBest: parsed.flappyBest || 0,
          totalBets: parsed.totalBets || 0,
          bestMult: parsed.bestMult || 0,
          soundOn: parsed.soundOn !== false,
          musicOn: parsed.musicOn !== false,
          history: Array.isArray(parsed.history) && parsed.history.length ? parsed.history : [...INITIAL_HISTORY]
        };
      }
    } catch (_) {}
    return createDefaultUserData();
  }

  const userState = loadUserStateFor(currentUsername);

  function saveState() {
    try {
      if (currentUsername) {
        const accounts = loadAccounts();
        if (accounts[currentUsername]) {
          accounts[currentUsername] = {
            ...accounts[currentUsername],
            balance: userState.balance,
            safeBalance: userState.safeBalance,
            phone: userState.phone,
            flappyBest: userState.flappyBest,
            totalBets: userState.totalBets,
            bestMult: userState.bestMult,
            soundOn: userState.soundOn,
            musicOn: userState.musicOn,
            history: userState.history
          };
          saveAccounts(accounts);
        }
        if (SYNC.isConfigured && currentPasswordHash && cloudHydrated) {
          clearTimeout(cloudSaveTimer);
          cloudSaveTimer = setTimeout(() => {
            if (SECURE && SECURE.isReady()) {
              SECURE.savePrefs({
                phone: userState.phone,
                soundOn: userState.soundOn,
                musicOn: userState.musicOn,
                history: userState.history
              });
            } else {
              SYNC.savePlayerState(currentUsername, currentPasswordHash, userState);
            }
          }, 280);
        }
        return;
      }
      localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(userState));
    } catch (_) {}
  }

  // ==================== AUDIO SYNTHESIZER & BGM ====================
  let audioCtx = null;
  let masterComp = null;

  function getAudioCtx(force = false) {
    if (!force && !userState.soundOn && !userState.musicOn) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        masterComp = audioCtx.createDynamicsCompressor();
        masterComp.threshold.setValueAtTime(-10, audioCtx.currentTime);
        masterComp.ratio.setValueAtTime(6, audioCtx.currentTime);
        masterComp.connect(audioCtx.destination);
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function ensureAudio() {
    if (!userState.soundOn) return null;
    return getAudioCtx();
  }

  function playTone(freq, duration, type = 'sine', gainVal = 0.08, slideTo = null) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(masterComp || ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playExplosionSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;

    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(125, now);
    subOsc.frequency.exponentialRampToValueAtTime(24, now + 0.68);
    subGain.gain.setValueAtTime(0.95, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    subOsc.connect(subGain);
    subGain.connect(dest);
    subOsc.start(now);
    subOsc.stop(now + 0.75);

    const dur = 0.9;
    const bufferSize = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.24));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(85, now + 0.85);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.9, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(dest);
    noise.start(now);
  }

  let reverbIn = null;
  function getReverb(ctx) {
    if (reverbIn) return reverbIn;
    const len = Math.floor(ctx.sampleRate * 1.8);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    const conv = ctx.createConvolver();
    conv.buffer = buf;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    conv.connect(wet);
    wet.connect(masterComp || ctx.destination);
    reverbIn = conv;
    return conv;
  }

  function playBell(ctx, freq, at, vol, ring) {
    const dest = masterComp || ctx.destination;
    const rev = getReverb(ctx);
    [[1, 1, ring], [2.01, 0.38, ring * 0.6], [3.02, 0.2, ring * 0.35]].forEach(([mul, amp, dec]) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * mul, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(vol * amp, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dec);
      osc.connect(g);
      g.connect(dest);
      g.connect(rev);
      osc.start(at);
      osc.stop(at + dec + 0.05);
    });
  }

  function playCoinClink(ctx, at, vol) {
    const dest = masterComp || ctx.destination;
    const len = Math.floor(ctx.sampleRate * 0.06);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.008));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 6500 + Math.random() * 3000;
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(at);
    playBell(ctx, 2600 + Math.random() * 1400, at, vol * 0.22, 0.25);
  }

  function playCashoutSound(amount = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const big = amount >= 5000000;
    const mid = amount >= 500000;
    const notes = [1046.5, 1318.5, 1568.0, 2093.0];
    if (mid) notes.push(2637.0);
    if (big) notes.push(3136.0);
    notes.forEach((f, i) => {
      const last = i === notes.length - 1;
      playBell(ctx, f, t + i * 0.075, last ? 0.2 : 0.15, last ? 1.7 : 0.7);
    });
    const coins = big ? 14 : (mid ? 9 : 5);
    for (let i = 0; i < coins; i++) {
      playCoinClink(ctx, t + 0.16 + i * (0.05 + Math.random() * 0.04), 0.1 + Math.random() * 0.08);
    }
  }

  let lastChipSoundAt = 0;
  function playChipSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const nowMs = performance.now();
    if (nowMs - lastChipSoundAt < 45) return;      // nhiều chip rơi cùng lúc thì không chồng tiếng
    lastChipSoundAt = nowMs;
    const t = ctx.currentTime + 0.005;
    playDiceClack(ctx, t, 0.16 + Math.random() * 0.06, 650 + Math.random() * 350);   // tiếng "cạch" của chip chạm bàn
    playCoinClink(ctx, t, 0.07 + Math.random() * 0.05);
  }

  function playRefundSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    playBell(ctx, 783.99, t, 0.14, 0.7);
    playBell(ctx, 1174.66, t + 0.11, 0.16, 1.1);
  }

  function playDiceClack(ctx, at, vol, freq) {
    const dest = masterComp || ctx.destination;
    const len = Math.floor(ctx.sampleRate * 0.05);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.007));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(at);
  }

  function playDiceRollSound(duration = 1.0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    let x = 0;
    while (x < duration - 0.1) {
      const fade = 1 - (x / duration) * 0.45;
      playDiceClack(ctx, t + x, (0.22 + Math.random() * 0.2) * fade, 1400 + Math.random() * 2200);
      x += 0.035 + Math.random() * 0.06;
    }
  }

  function playDiceLandSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    playDiceClack(ctx, t, 0.5, 900);
    playDiceClack(ctx, t + 0.07, 0.32, 1800);
  }

  function playLaserSound() {
    playTone(1150, 0.18, 'sawtooth', 0.16, 180);
  }

  const BGM_CHORDS = [
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [130.81, 164.81, 196.0],
    [196.0, 246.94, 293.66]
  ];
  const BGM_ARP = [440, 523.25, 659.25, 523.25, 349.23, 440, 523.25, 440, 261.63, 329.63, 392.0, 329.63, 392.0, 493.88, 587.33, 493.88];
  let bgmStep = 0;
  let bgmTimer = null;

  function tickBgm() {
    if (!userState.musicOn || bgmFileMode || bgmSuspended) return;      // đang phát nhạc từ file hoặc tạm dừng khi từ thiện
    const ctx = getAudioCtx(true);
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;

    if (bgmStep % 4 === 0) {
      const chordIdx = Math.floor(bgmStep / 4) % BGM_CHORDS.length;
      BGM_CHORDS[chordIdx].forEach(freq => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.028, now + 0.18);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
        osc.connect(g);
        g.connect(dest);
        osc.start(now);
        osc.stop(now + 1.6);
      });
    }

    const note = BGM_ARP[bgmStep % BGM_ARP.length];
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(note, now);
    g.gain.setValueAtTime(0.026, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.34);
    bgmStep = (bgmStep + 1) % 16;
  }

  function startBgmLoop() {
    if (bgmTimer) return;
    bgmTimer = setInterval(tickBgm, 400);
  }

  // ---- Nhạc nền theo file trong assets ----
  // Mỗi màn có thể có nhạc riêng (xem BGM_BY_SCREEN). Màn nào không có file riêng thì dùng
  // default_backgroundsound. Nếu không có file nào thì dùng lại nhạc tổng hợp cũ ở trên.
  // Thả file vào assets/audio/ (hoặc assets/), đuôi .mp3 .ogg .m4a .wav đều được.
  const BGM_BY_SCREEN = { 'game-screen': 'bgm-f35', 'sicbo-screen': 'bgm-sicbo' };
  const BGM_DEFAULT = 'default_backgroundsound';
  const BGM_DIRS = ['assets/audio/', 'assets/'];
  const BGM_EXTS = ['mp3', 'ogg', 'm4a', 'wav'];
  const BGM_VOLUME = 0.4;
  const bgmUrlCache = {};
  let bgmEl = null;
  let bgmName = '';
  let bgmFileMode = false;
  let bgmReq = 0;
  let bgmKey = '';
  let bgmSwitchTimer = 0;
  let bgmSuspended = false;

  // Dò file bằng chính thẻ audio (không dùng fetch) nên chạy được cả khi mở index.html trực tiếp (file://)
  function probeAudio(url) {
    return new Promise(resolve => {
      const a = new Audio();
      let done = false;
      const end = ok => { if (done) return; done = true; clearTimeout(timer); a.removeAttribute('src'); resolve(ok); };
      const timer = setTimeout(() => end(false), 5000);
      a.preload = 'metadata';
      a.addEventListener('loadedmetadata', () => end(true), { once: true });
      a.addEventListener('error', () => end(false), { once: true });
      a.src = url;
    });
  }

  async function resolveBgmUrl(name) {
    if (name in bgmUrlCache) return bgmUrlCache[name];
    let found = null;
    outer: for (const dir of BGM_DIRS) {
      for (const ext of BGM_EXTS) {
        const url = `${dir}${name}.${ext}`;
        if (await probeAudio(url)) { found = url; break outer; }
      }
    }
    bgmUrlCache[name] = found;
    return found;
  }

  async function updateBgm(force = false) {
    const sid = (document.querySelector('.screen.active') || {}).id || '';
    const key = sid + '|' + (userState.musicOn ? 1 : 0);
    if (!force && key === bgmKey) return;
    bgmKey = key;
    const req = ++bgmReq;
    if (!userState.musicOn || bgmSuspended) { if (bgmEl) bgmEl.pause(); return; }
    let name = BGM_BY_SCREEN[sid] || BGM_DEFAULT;
    let url = await resolveBgmUrl(name);
    if (!url && name !== BGM_DEFAULT) { name = BGM_DEFAULT; url = await resolveBgmUrl(name); }
    if (req !== bgmReq) return;                       // đã có yêu cầu mới hơn (đổi màn nhanh)
    if (!url) { bgmFileMode = false; if (bgmEl) bgmEl.pause(); return; }
    bgmFileMode = true;
    if (!bgmEl) { bgmEl = new Audio(); bgmEl.loop = true; bgmEl.preload = 'auto'; bgmEl.volume = BGM_VOLUME; }
    if (bgmName !== name) { bgmName = name; bgmEl.src = url; }
    if (bgmEl.paused) bgmEl.play().catch(() => { bgmKey = ''; });   // chưa có cú chạm đầu tiên thì thử lại sau
  }
  function setBgmSuspended(suspended) {
    bgmSuspended = !!suspended;
    if (bgmSuspended) {
      bgmKey = '';
      if (bgmEl) bgmEl.pause();
    } else if (userState.musicOn) {
      updateBgm(true);
    }
  }
  const scheduleBgm = () => { clearTimeout(bgmSwitchTimer); bgmSwitchTimer = setTimeout(() => updateBgm(false), 120); };
  new MutationObserver(scheduleBgm).observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });
  document.addEventListener('visibilitychange', () => {
    if (!bgmEl || !bgmFileMode) return;
    if (document.hidden) bgmEl.pause();
    else if (userState.musicOn && !bgmSuspended) bgmEl.play().catch(() => {});
  });

  document.addEventListener('pointerdown', () => {
    getAudioCtx(true);
    startBgmLoop();
    updateBgm(true);
  }, { once: true });

  // ==================== FORMAT HELPERS ====================
  function fmtNum(n) {
    const val = Number(n) || 0;
    return Math.round(val).toLocaleString('en-US');
  }

  function fmtCompact(n) {
    const v = Math.abs(Number(n) || 0);
    const sign = (Number(n) || 0) < 0 ? '-' : '';
    const units = [
      [1e18, 'Qi'], // tỉ tỉ (Quintillion)
      [1e15, 'Qa'], // triệu tỉ (Quadrillion)
      [1e12, 'T'],  // nghìn tỉ (Trillion)
      [1e9,  'B'],  // tỉ (Billion)
      [1e6,  'M'],  // triệu (Million)
      [1e3,  'K']   // nghìn (Thousand)
    ];
    for (const [div, suffix] of units) {
      if (v >= div) {
        const s = (v / div).toFixed(2).replace(/\.?0+$/, '');
        return sign + s + suffix;
      }
    }
    return sign + String(Math.round(v));
  }

  // Dùng cho các ô HIỂN THỊ số dư / BXH (không dùng cho ô <input> nhập cược)
  function fmtDisplay(n) {
    const v = Math.abs(Number(n) || 0);
    if (v >= 1e9) return fmtCompact(n);
    return fmtNum(n);
  }

  function parseBetInput(str) {
    const digits = String(str).replace(/[^\d]/g, '');
    return digits ? parseInt(digits, 10) : 0;
  }

  function pillClass(m) {
    if (m >= 20) return 'mega';
    if (m >= 10) return 'high';
    if (m >= 2) return 'mid';
    return 'low';
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  // ==================== DOM ELEMENTS ====================
  const lobbyScreen = document.getElementById('lobby-screen');
  const gameScreen = document.getElementById('game-screen');

  const lobbyBalanceEl = document.getElementById('lobby-balance');
  const statBalanceEl = document.getElementById('stat-balance');
  const statBetsEl = document.getElementById('stat-bets');
  const statBestMultEl = document.getElementById('stat-best-mult');
  const statLastCrashEl = document.getElementById('stat-last-crash');

  const dockUsernameEl = document.getElementById('dock-username');
  const dockLvlBadgeEl = document.getElementById('dock-lvl-badge');
  const btnAuthTrigger = document.getElementById('btn-auth-trigger');
  const lobbyF35OnlineEl = document.getElementById('lobby-f35-online');
  const lobbyF35PoolEl = document.getElementById('lobby-f35-pool');
  const lobbyTxOnlineEl = document.getElementById('lobby-tx-online');
  const lobbyTxTaiEl = document.getElementById('lobby-tx-tai');
  const lobbyTxXiuEl = document.getElementById('lobby-tx-xiu');

  const gameBalanceEl = document.getElementById('game-balance');
  const roundIdEl = document.getElementById('round-id');
  const roundTotalBetEl = document.getElementById('round-total-bet');
  const playersListEl = document.getElementById('players-list');

  const historyStripEl = document.getElementById('history-strip');
  const historyDropdownEl = document.getElementById('history-dropdown');
  const historyGridEl = document.getElementById('history-grid');

  const canvas = document.getElementById('flight-canvas');
  const ctx = canvas.getContext('2d');
  const multiplierEl = document.getElementById('multiplier-display');
  const phaseStatusEl = document.getElementById('phase-status-text');
  const waitingBoxEl = document.getElementById('waiting-box');
  const waitingBarFillEl = document.getElementById('waiting-bar-fill');
  const stageToastEl = document.getElementById('stage-toast');

  const chatMessagesEl = document.getElementById('chat-messages');
  const chatFormEl = document.getElementById('chat-form');
  const chatInputEl = document.getElementById('chat-input');
  const onlineCountEl = document.getElementById('online-count');

  const soundBtns = [
    document.getElementById('btn-lobby-sound'),
    document.getElementById('btn-game-sound'),
    document.getElementById('btn-striker-sound'),
    document.getElementById('btn-flappy-sound')
  ];
  const musicBtns = [
    document.getElementById('btn-lobby-music'),
    document.getElementById('btn-game-music'),
    document.getElementById('btn-striker-music')
  ];

  // ==================== GLOBAL FULLSCREEN BUTTON (RÌA GIỮA CÁNH TRÁI) ====================
  const globalFsBtn = document.getElementById('btn-global-fullscreen');
  const fsExpandIcon = globalFsBtn.querySelector('.fs-icon-expand');
  const fsExitIcon = globalFsBtn.querySelector('.fs-icon-exit');
  const fsRoot = document.documentElement;
  const fsRequest = fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen;
  const fsExit = document.exitFullscreen || document.webkitExitFullscreen;
  const fsActive = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

  function syncFsIcon() {
    const active = fsActive();
    fsExpandIcon.classList.toggle('hidden', active);
    fsExitIcon.classList.toggle('hidden', !active);
    globalFsBtn.title = active ? 'Thoát toàn màn hình' : 'Toàn màn hình';
    globalFsBtn.querySelector('.global-fs-label').textContent = active ? 'THOÁT' : 'FULL';
  }

  if (!fsRequest) {
    globalFsBtn.classList.add('hidden');
  }

  async function toggleFullscreen() {
    try {
      if (fsActive()) {
        fsExit.call(document);
        if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
      } else {
        await fsRequest.call(fsRoot);
        const needsLandscape = document.querySelector('#game-screen.active, #mines-screen.active, #wheel-screen.active');
        if (needsLandscape && screen.orientation && screen.orientation.lock) {
          try { await screen.orientation.lock('landscape'); } catch (_) {}
        }
      }
    } catch (_) {}
  }

  globalFsBtn.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', () => {
    syncFsIcon();
    fitStage();
  });
  document.addEventListener('webkitfullscreenchange', () => {
    syncFsIcon();
    fitStage();
  });

  // ==================== LOBBY TICKER, TABS & PROMO SLIDER ====================
  const TICKER_MESSAGES = [
    'Chào mừng đến sun52 — doggy lobby!',
    'Tiêm Kích F-35 đang mở • Phiên nổ tối đa 150.00x!',
    'Tiền Đạo Đá Bóng MỚI • Sút 9 bàn liên tiếp nổ Độc Đắc x24,200!',
    'Đăng nhập / Đăng ký để lưu riêng số dư & lịch sử từng tài khoản!',
    'Tài Xỉu Mini • Cân cửa tự động & nặn bát 3D cực mượt!'
  ];
  const tickerEl = document.getElementById('lobby-ticker-text');
  let tickerIdx = 0;
  setInterval(() => {
    if (!tickerEl) return;
    tickerEl.style.opacity = '0';
    setTimeout(() => {
      tickerIdx = (tickerIdx + 1) % TICKER_MESSAGES.length;
      tickerEl.textContent = TICKER_MESSAGES[tickerIdx];
      tickerEl.style.opacity = '1';
    }, 280);
  }, 4500);

  // Category Tabs filtering
  const lobbyTabs = document.querySelectorAll('.lobby-tab');
  const arcadeCards = document.querySelectorAll('.arcade-card');
  lobbyTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      lobbyTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const filter = tab.dataset.filter;
      arcadeCards.forEach(card => {
        const show = filter === 'all' || card.dataset.category === filter;
        card.classList.toggle('hidden', !show);
      });
    });
  });

  // Promo Slider
  const promoSlides = document.querySelectorAll('.promo-slide');
  const promoDots = document.querySelectorAll('.promo-dot');
  let promoIdx = 0;
  function showPromoSlide(idx) {
    promoIdx = idx % promoSlides.length;
    promoSlides.forEach((s, i) => s.classList.toggle('active', i === promoIdx));
    promoDots.forEach((d, i) => d.classList.toggle('active', i === promoIdx));
  }
  promoDots.forEach(dot => {
    dot.addEventListener('click', () => showPromoSlide(Number(dot.dataset.slide)));
  });
  setInterval(() => {
    if (lobbyScreen.classList.contains('active')) {
      showPromoSlide(promoIdx + 1);
    }
  }, 4200);

  // ==================== AUTH MODAL (REGISTER / LOGIN / LOGOUT) ====================
  const authModal = document.getElementById('auth-modal');
  const authGuestView = document.getElementById('auth-guest-view');
  const authProfileView = document.getElementById('auth-profile-view');
  const authTabs = document.querySelectorAll('.auth-tab');
  const loginForm = document.getElementById('auth-login-form');
  const regForm = document.getElementById('auth-register-form');
  const loginErrorEl = document.getElementById('login-error');
  const regErrorEl = document.getElementById('reg-error');

  function syncAccountUI() {
    if (currentUsername) {
      dockUsernameEl.textContent = currentUsername;
      dockLvlBadgeEl.textContent = currentUsername.charAt(0).toUpperCase();
      btnAuthTrigger.textContent = 'Hồ sơ';
    } else {
      dockUsernameEl.textContent = 'Khách';
      dockLvlBadgeEl.textContent = 'G';
      btnAuthTrigger.textContent = 'Đăng nhập';
    }
    const profileUsername = document.getElementById('profile-username');
    const profileBalance = document.getElementById('profile-balance');
    const profileBets = document.getElementById('profile-bets');
    const profileBest = document.getElementById('profile-best');
    if (profileUsername) profileUsername.textContent = currentUsername || 'Khách';
    if (profileBalance) profileBalance.textContent = `${fmtDisplay(userState.balance)} xu`;
    if (profileBets) profileBets.textContent = fmtNum(userState.totalBets);
    if (profileBest) profileBest.textContent = `${userState.bestMult.toFixed(2)}x`;
  }

  const authReasonEl = document.getElementById('auth-reason');

  function openAuthModal(defaultTab = 'login', reason = '') {
    authReasonEl.textContent = reason;
    authReasonEl.classList.toggle('hidden', !reason);
    loginErrorEl.classList.add('hidden');
    regErrorEl.classList.add('hidden');
    if (currentUsername) {
      authGuestView.classList.add('hidden');
      authProfileView.classList.remove('hidden');
      syncAccountUI();
    } else {
      authGuestView.classList.remove('hidden');
      authProfileView.classList.add('hidden');
      switchAuthTab(defaultTab);
    }
    authModal.classList.remove('hidden');
  }

  function switchAuthTab(tabName) {
    authTabs.forEach(t => t.classList.toggle('active', t.dataset.authTab === tabName));
    loginForm.classList.toggle('hidden', tabName !== 'login');
    regForm.classList.toggle('hidden', tabName !== 'register');
    loginErrorEl.classList.add('hidden');
    regErrorEl.classList.add('hidden');
  }

  authTabs.forEach(t => t.addEventListener('click', () => switchAuthTab(t.dataset.authTab)));

  ['btn-dock-account', 'btn-promo-action'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => {
      if (currentUsername) openVaultModal();
      else openAuthModal('login');
    });
  });
  const btnAuthTrig = document.getElementById('btn-auth-trigger');
  if (btnAuthTrig) btnAuthTrig.addEventListener('click', () => {
    if (currentUsername) openVaultModal();
    else openAuthModal('login');
  });
  const btnDockAv = document.getElementById('btn-dock-avatar');
  if (btnDockAv) btnDockAv.addEventListener('click', () => openVaultModal());
  document.getElementById('btn-close-auth-modal').addEventListener('click', () => authModal.classList.add('hidden'));
  authModal.addEventListener('click', e => {
    if (e.target === authModal) authModal.classList.add('hidden');
  });

  function applyLoadedState(nextData) {
    userState.balance = nextData.balance;
    userState.safeBalance = nextData.safeBalance || 0;
    userState.phone = nextData.phone || '';
    userState.flappyBest = nextData.flappyBest || 0;
    userState.totalBets = nextData.totalBets;
    userState.bestMult = nextData.bestMult;
    userState.soundOn = nextData.soundOn;
    userState.musicOn = nextData.musicOn;
    userState.history = nextData.history;
    syncBalanceAndStats(true);
    renderHistory();
  }

  regForm.addEventListener('submit', async e => {
    e.preventDefault();
    const uname = document.getElementById('reg-username').value.trim();
    const pw = document.getElementById('reg-password').value;
    const pw2 = document.getElementById('reg-password2').value;

    if (!/^[a-zA-Z0-9_]{3,18}$/.test(uname)) {
      regErrorEl.textContent = 'Tên đăng nhập gồm 3–18 ký tự (chữ, số hoặc dấu _).';
      regErrorEl.classList.remove('hidden');
      return;
    }
    if (pw.length < 4) {
      regErrorEl.textContent = 'Mật khẩu phải có ít nhất 4 ký tự.';
      regErrorEl.classList.remove('hidden');
      return;
    }
    if (pw !== pw2) {
      regErrorEl.textContent = 'Mật khẩu xác nhận không khớp.';
      regErrorEl.classList.remove('hidden');
      return;
    }

    const key = uname.toLowerCase();
    const passwordHash = await hashPassword(pw);
    let freshData = createDefaultUserData();

    if (SYNC.isConfigured) {
      const res = await SYNC.register(uname, passwordHash);
      if (!res || !res.ok) {
        regErrorEl.textContent = (res && res.error) || 'Không thể đăng ký tài khoản.';
        regErrorEl.classList.remove('hidden');
        return;
      }
      freshData = {
        ...createDefaultUserData(),
        ...res.user,
        history: Array.isArray(res.user.history) && res.user.history.length ? res.user.history : userState.history
      };
    } else {
      const accounts = loadAccounts();
      if (accounts[key]) {
        regErrorEl.textContent = 'Tên đăng nhập này đã tồn tại!';
        regErrorEl.classList.remove('hidden');
        return;
      }
      accounts[key] = {
        username: uname,
        passwordHash,
        createdAt: Date.now(),
        ...freshData
      };
      saveAccounts(accounts);
    }

    // Luôn đảm bảo tân thủ nhận đúng 10,000đ khởi tạo (tránh DB cũ default 10M)
    freshData.balance = 10000;
    freshData.safeBalance = 0;

    currentUsername = key;
    currentPasswordHash = passwordHash;
    cloudHydrated = true;
    setSessionUsername(key, passwordHash);
    applyLoadedState(freshData);
    saveState(); // Ghi đè ngay 10,000đ lên Supabase nếu DB chưa cập nhật default
    regForm.reset();
    authModal.classList.add('hidden');
    playCashoutSound(500000);
    showToast(`Chào mừng ${uname}! Đã cộng 10,000đ thưởng tân thủ.`, 'win');

    const wbModal = document.getElementById('welcome-bonus-modal');
    const wbUser = document.getElementById('welcome-bonus-user');
    if (wbUser) wbUser.textContent = uname;
    if (wbModal) wbModal.classList.remove('hidden');
  });

  const welcomeBonusModal = document.getElementById('welcome-bonus-modal');
  document.getElementById('btn-close-welcome-bonus')?.addEventListener('click', () => {
    welcomeBonusModal?.classList.add('hidden');
    playTone(620, 0.06, 'triangle', 0.06);
  });
  welcomeBonusModal?.addEventListener('click', e => {
    if (e.target === welcomeBonusModal) welcomeBonusModal.classList.add('hidden');
  });

  loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const uname = document.getElementById('login-username').value.trim();
    const pw = document.getElementById('login-password').value;
    const key = uname.toLowerCase();
    const passwordHash = await hashPassword(pw);
    let loadedData = null;

    if (SYNC.isConfigured) {
      const res = await SYNC.login(uname, passwordHash);
      if (!res || !res.ok) {
        loginErrorEl.textContent = (res && res.error) || 'Đăng nhập thất bại.';
        loginErrorEl.classList.remove('hidden');
        return;
      }
      loadedData = {
        ...createDefaultUserData(),
        ...res.user,
        history: Array.isArray(res.user.history) && res.user.history.length ? res.user.history : userState.history
      };
    } else {
      const accounts = loadAccounts();
      const acc = accounts[key];
      if (!acc) {
        loginErrorEl.textContent = 'Tài khoản không tồn tại.';
        loginErrorEl.classList.remove('hidden');
        return;
      }
      if (acc.passwordHash !== passwordHash) {
        loginErrorEl.textContent = 'Sai mật khẩu, vui lòng thử lại.';
        loginErrorEl.classList.remove('hidden');
        return;
      }
      loadedData = loadUserStateFor(key);
    }

    currentUsername = key;
    currentPasswordHash = passwordHash;
    cloudHydrated = true;
    setSessionUsername(key, passwordHash);
    applyLoadedState(loadedData);
    loginForm.reset();
    authModal.classList.add('hidden');
    playTone(640, 0.1, 'triangle', 0.08);
  });

  document.getElementById('btn-logout').addEventListener('click', () => {
    if (cloudHydrated) saveState();
    clearTimeout(cloudSaveTimer);
    currentUsername = '';
    currentPasswordHash = '';
    cloudHydrated = true;
    setSessionUsername('');
    applyLoadedState(loadUserStateFor(''));
    authModal.classList.add('hidden');
  });

  // ==================== STATS & LEADERBOARD MODALS ====================
  const statsModal = document.getElementById('stats-modal');
  document.getElementById('btn-dock-stats').addEventListener('click', () => {
    syncBalanceAndStats();
    statsModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-stats-modal').addEventListener('click', () => statsModal.classList.add('hidden'));
  statsModal.addEventListener('click', e => {
    if (e.target === statsModal) statsModal.classList.add('hidden');
  });

  const lbModal = document.getElementById('leaderboard-modal');
  const lbListEl = document.getElementById('lb-list');
  async function openLeaderboard() {
    let entries = null;
    if (SYNC.isConfigured) {
      entries = await SYNC.fetchLeaderboard();
    }
    if (!entries || !entries.length) {
      entries = [
        { name: 'PhiCongPro', score: 248500000 },
        { name: 'Hieu88_VIP', score: 192400000 },
        { name: 'Messi7', score: 154800000 },
        { name: 'Pearl9', score: 118200000 },
        { name: currentUsername || 'Bạn (Khách)', score: userState.balance + userState.safeBalance }
      ].sort((a, b) => b.score - a.score);
    }

    lbListEl.innerHTML = entries.map((e, i) => `
      <div class="lb-row ${i === 0 ? 'top1' : ''}">
        <span class="lb-rank">#${i + 1}</span>
        <span class="lb-name">${escapeHtml(e.name)}</span>
        <span class="lb-score">$ ${fmtDisplay(e.score)}</span>
      </div>
    `).join('');
    lbModal.classList.remove('hidden');
  }
  document.getElementById('btn-top-leaderboard').addEventListener('click', openLeaderboard);
  document.getElementById('btn-dock-top').addEventListener('click', openLeaderboard);
  document.getElementById('btn-close-lb-modal').addEventListener('click', () => lbModal.classList.add('hidden'));
  lbModal.addEventListener('click', e => {
    if (e.target === lbModal) lbModal.classList.add('hidden');
  });

  // Bảng xếp hạng TÀI KHOẢN THẬT (dùng cho Sicbo): ưu tiên máy chủ, không có thì chỉ lấy tài khoản đã đăng ký trên máy này
  async function getRealLeaderboard() {
    let list = null;
    if (SYNC.isConfigured) list = await SYNC.fetchLeaderboard();
    if (!list || !list.length) {
      const acc = loadAccounts();
      list = Object.keys(acc).map(u => ({ name: u, score: Math.round((acc[u].balance || 0) + (acc[u].safeBalance || 0)) }));
    }
    list = list.map(e => ({ name: e.name, score: e.score }));
    if (currentUsername) {
      const mine = userState.balance + userState.safeBalance;
      const found = list.find(e => e.name === currentUsername);
      if (found) found.score = mine; else list.push({ name: currentUsername, score: mine });
    }
    return list.sort((a, b) => b.score - a.score).slice(0, 20).map(e => ({ ...e, me: e.name === currentUsername }));
  }

  // ==================== TOAST ====================
  let toastTimer = null;
  function showToast(msg, type = '') {
    stageToastEl.textContent = msg;
    stageToastEl.className = `stage-toast ${type}`;
    stageToastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      stageToastEl.classList.add('hidden');
    }, 2600);
  }

  // ==================== UI SYNC ====================
  function syncBalanceAndStats(skipSave = false) {
    const formatted = fmtDisplay(userState.balance);
    if (lobbyBalanceEl) lobbyBalanceEl.textContent = formatted;
    if (statBalanceEl) statBalanceEl.textContent = formatted;
    if (gameBalanceEl) gameBalanceEl.textContent = formatted;
    const sb1 = document.getElementById('striker-balance');
    const sb2 = document.getElementById('striker-foot-balance');
    if (sb1) sb1.textContent = formatted;
    if (sb2) sb2.textContent = formatted;
    const mbEl = document.getElementById('mines-balance');
    const wbEl = document.getElementById('wheel-balance');
    if (mbEl) mbEl.textContent = formatted;
    if (wbEl) wbEl.textContent = formatted;
    const sbalEl = document.getElementById('sicbo-balance');
    if (sbalEl) sbalEl.textContent = formatted;
    if (statBetsEl) statBetsEl.textContent = fmtNum(userState.totalBets);
    if (statBestMultEl) statBestMultEl.textContent = userState.bestMult.toFixed(2) + 'x';
    if (statLastCrashEl) {
      statLastCrashEl.textContent = userState.history.length
        ? userState.history[0].toFixed(2) + 'x'
        : '--';
    }

    syncAccountUI();

    soundBtns.forEach(btn => {
      if (btn) btn.classList.toggle('is-off', !userState.soundOn);
    });
    musicBtns.forEach(btn => {
      if (btn) btn.classList.toggle('is-off', !userState.musicOn);
    });
    scheduleBgm();
    if (!skipSave) saveState();
  }

  function renderHistory() {
    historyStripEl.innerHTML = '';
    historyGridEl.innerHTML = '';
    userState.history.slice(0, 22).forEach(val => {
      const span = document.createElement('span');
      span.className = `hist-pill ${pillClass(val)}`;
      span.textContent = `${val.toFixed(2)}x`;
      historyStripEl.appendChild(span);
    });
    userState.history.slice(0, 60).forEach(val => {
      const span = document.createElement('span');
      span.className = `hist-pill ${pillClass(val)}`;
      span.textContent = `${val.toFixed(2)}x`;
      historyGridEl.appendChild(span);
    });
  }

  // Nút KIẾM TIỀN ở sảnh mở Flappy Bird (đã xóa hoàn toàn modal sửa số dư cũ)
  document.getElementById('btn-edit-balance').addEventListener('click', () => {
    // Khách chưa có tài khoản thì không được kiếm tiền: mở đăng nhập/đăng ký trước
    if (!currentUsername) {
      openAuthModal('login', 'Hãy đăng nhập hoặc đăng ký để chơi Kiếm tiền và lưu xu bạn kiếm được.');
      return;
    }
    enterFlappyGame();
  });

  // ==================== LOBBY / SCREEN NAVIGATION ====================
  let gameLoopStarted = false;
  function enterCrashGame() {
    lobbyScreen.classList.remove('active');
    gameScreen.classList.add('active');
    fitStage();
    if (!gameLoopStarted) {
      gameLoopStarted = true;
      startWaitingPhase();
      requestAnimationFrame(loop);
    }
  }

  function backToLobby() {
    historyDropdownEl.classList.add('hidden');
    gameScreen.classList.remove('active');
    lobbyScreen.classList.add('active');
    syncBalanceAndStats();
  }

  document.getElementById('card-crash').addEventListener('click', enterCrashGame);
  document.getElementById('card-taixiu').addEventListener('click', () => {
    txPopup.classList.remove('hidden');
  });
  document.getElementById('btn-back-lobby').addEventListener('click', backToLobby);
  document.getElementById('btn-game-close').addEventListener('click', backToLobby);

  soundBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      userState.soundOn = !userState.soundOn;
      syncBalanceAndStats();
    });
  });

  musicBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      userState.musicOn = !userState.musicOn;
      if (userState.musicOn) {
        getAudioCtx(true);
        startBgmLoop();
      }
      syncBalanceAndStats();
    });
  });

  // Rules Modal
  const rulesModal = document.getElementById('rules-modal');
  document.getElementById('btn-show-rules')?.addEventListener('click', () => rulesModal.classList.remove('hidden'));
  document.getElementById('btn-game-help').addEventListener('click', () => rulesModal.classList.remove('hidden'));
  document.getElementById('btn-close-rules').addEventListener('click', () => rulesModal.classList.add('hidden'));
  rulesModal.addEventListener('click', e => {
    if (e.target === rulesModal) rulesModal.classList.add('hidden');
  });

  // History Dropdown
  document.getElementById('btn-toggle-history').addEventListener('click', () => {
    historyDropdownEl.classList.toggle('hidden');
  });
  document.getElementById('btn-close-history').addEventListener('click', () => {
    historyDropdownEl.classList.add('hidden');
  });

  // ==================== CRASH GAME ENGINE ====================
  const WAITING_DURATION = 5500;
  const CRASHED_PAUSE = 2400;

  const game = {
    phase: 'waiting',
    roundId: 6653635,
    phaseStart: performance.now(),
    crashPoint: 2.0,
    multiplier: 1.0,
    totalBetPool: 0,
    bots: [],
    particles: [],
    shockwave: null,
    enemyBullets: [],
    nextFakeShotAt: 0,
    crashLaser: null,
    stars: Array.from({ length: 55 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: Math.random() * 1.5 + 0.4,
      speed: Math.random() * 0.04 + 0.015
    }))
  };

  const panels = [0, 1].map(idx => ({
    idx,
    amount: 10000,
    activeBet: 0,
    queuedBet: 0,
    activeBetPromise: null,
    queuedBetPromise: null,
    cashedOut: false,
    cashoutMult: 0,
    autoBet: false,
    autoCash: false,
    autoCashMult: 2.00,
    inputEl: document.getElementById(`bet-input-${idx}`),
    btnEl: document.getElementById(`bet-btn-${idx}`),
    autoBetEl: document.getElementById(`auto-bet-${idx}`),
    autoCashEl: document.getElementById(`auto-cash-${idx}`),
    autoMultValEl: document.getElementById(`auto-mult-val-${idx}`)
  }));

  const GCFG = window.GAME_CONFIG || {};
  const GCFG_CRASH = GCFG.crash || {};
  const GCFG_BOTS = GCFG.bots || {};
  const CRASH_BUCKETS = Array.isArray(GCFG_CRASH.buckets) && GCFG_CRASH.buckets.length === 8
    ? GCFG_CRASH.buckets
    : [[1.0, 1.2], [1.2, 1.5], [1.5, 2], [2, 3], [3, 5], [5, 10], [10, 45], [45, 150]];
  const CRASH_REGIMES = GCFG_CRASH.regimes || {
    nha: { weights: [3, 7, 11, 27, 26, 14, 11.3, 0.7], rounds: [3, 6] },
    an:  { weights: [14, 18, 21, 21, 13, 8, 4.5, 0.5], rounds: [3, 6] }
  };
  let crashRegime = Math.random() < 0.5 ? 'nha' : 'an';
  let crashRegimeLeft = 0;

  function pickWeightedIndex(weights) {
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  function generateCrashPoint() {
    if (crashRegimeLeft <= 0) {
      crashRegime = crashRegime === 'nha' ? 'an' : 'nha';
      const [lo, hi] = CRASH_REGIMES[crashRegime].rounds;
      crashRegimeLeft = lo + Math.floor(Math.random() * (hi - lo + 1));
    }
    crashRegimeLeft -= 1;
    const idx = pickWeightedIndex(CRASH_REGIMES[crashRegime].weights);
    const [lo, hi] = CRASH_BUCKETS[idx];
    if (idx === 0 && Math.random() < (typeof GCFG_CRASH.instantCrashChance === 'number' ? GCFG_CRASH.instantCrashChance : 0.04)) return 1.00;
    const v = lo * Math.pow(hi / lo, Math.random());
    return Math.min(150.0, Math.max(1.01, Math.floor(v * 100) / 100));
  }

  // ==================== SIMULATED PLAYERS & CHAT ====================
  const BOT_NAMES = [
    'Doanh1...', 'Bkjlug...', 'Bjshsj...', 'fghfjj...', 'Bullet1...',
    'Ngay21...', 'ckmen6...', 'Nhilop...', 'anhckn...', 'Messi7...',
    'Nvt329...', 'Pearl9...', 'Yeuxuu...', 'Chuotk...', 'Minh2k...'
  ];

  const CHAT_LINES = [
    'đm nhà cái', 'vcl bịp rõ', 'hết tay này nghỉ', 'bay nữa đi ae',
    'cầu này gãy liên tục', 'sợ thế', 'x2 thôi rút vội ae ơi',
    'vừa rút xong nó nổ', 'húp nhẹ thơm', 'nốt tay cuối gỡ lại vốn'
  ];

  const BOT_NAME_POOL = Array.isArray(GCFG_BOTS.names) && GCFG_BOTS.names.length
    ? GCFG_BOTS.names
    : BOT_NAMES.map(n => n.replace('...', ''));
  const CRASH_BOT_LINES = Array.isArray(GCFG_BOTS.crashMessages) && GCFG_BOTS.crashMessages.length
    ? GCFG_BOTS.crashMessages
    : CHAT_LINES;
  const TX_BOT_LINES = Array.isArray(GCFG_BOTS.taixiuMessages) && GCFG_BOTS.taixiuMessages.length
    ? GCFG_BOTS.taixiuMessages
    : ['phiên này theo tài hay xỉu ae', 'xỉu đi ae cầu đang bệt', 'tài sáng cửa quá', 'bẻ cầu xỉu nào ae ơi'];
  const BOT_INTERVAL_MS = typeof GCFG_BOTS.intervalMs === 'number' && GCFG_BOTS.intervalMs >= 1000
    ? GCFG_BOTS.intervalMs
    : 3800;

  function appendChat(user, text, isReal = false) {
    const div = document.createElement('div');
    div.className = 'chat-msg';
    div.innerHTML = `<span class="chat-user ${isReal ? 'real' : ''}">${escapeHtml(user)}:</span><span>${escapeHtml(text)}</span>`;
    chatMessagesEl.appendChild(div);
    while (chatMessagesEl.children.length > 45) chatMessagesEl.removeChild(chatMessagesEl.firstChild);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function getBotMsgDeterministic(room, bucketIdx) {
    if (SYNC && typeof SYNC.getBotMessageForBucket === 'function') {
      return SYNC.getBotMessageForBucket(room, bucketIdx, GCFG_BOTS);
    }
    if (GCFG_BOTS.enabled === false) return null;
    const msgs = room === 'crash' ? CRASH_BOT_LINES : TX_BOT_LINES;
    const chance = room === 'crash'
      ? (typeof GCFG_BOTS.crashChance === 'number' ? GCFG_BOTS.crashChance : 0.65)
      : (typeof GCFG_BOTS.taixiuChance === 'number' ? GCFG_BOTS.taixiuChance : 0.65);
    if (Math.random() >= chance) return null;
    const name = BOT_NAME_POOL[Math.floor(Math.random() * BOT_NAME_POOL.length)];
    return { name, text: msgs[Math.floor(Math.random() * msgs.length)], bucketIdx };
  }

  function getSyncedNowMs() {
    return (SYNC && typeof SYNC.getServerNowMs === 'function') ? SYNC.getServerNowMs() : Date.now();
  }

  let lastCrashBotBucket = Math.floor(getSyncedNowMs() / BOT_INTERVAL_MS);
  // Preload 6 nhịp gần nhất để PC & điện thoại vừa mở lên đã thấy cùng tin nhắn bot
  for (let b = lastCrashBotBucket - 6; b <= lastCrashBotBucket; b++) {
    const m = getBotMsgDeterministic('crash', b);
    if (m) appendChat(m.name, m.text, false);
  }

  setInterval(() => {
    const bucket = Math.floor(getSyncedNowMs() / BOT_INTERVAL_MS);
    if (bucket > lastCrashBotBucket) {
      lastCrashBotBucket = bucket;
      if (gameScreen.classList.contains('active')) {
        const m = getBotMsgDeterministic('crash', bucket);
        if (m) appendChat(m.name, m.text, false);
      }
      const baseOnline = 115 + Math.floor(Math.random() * 20);
      onlineCountEl.textContent = String(baseOnline);
    }
  }, 500);

  chatFormEl.addEventListener('submit', e => {
    e.preventDefault();
    const txt = chatInputEl.value.trim();
    if (!txt) return;
    const sender = currentUsername || 'Bạn';
    if (SYNC.isConfigured) {
      SYNC.sendChat('crash', sender, txt);
    } else {
      appendChat(sender, txt, true);
    }
    chatInputEl.value = '';
  });

  function spawnBotsForRound() {
    const count = 11 + Math.floor(Math.random() * 5);
    const shuffled = [...BOT_NAMES].sort(() => Math.random() - 0.5).slice(0, count);
    game.bots = shuffled.map(name => {
      const chips = [100000, 200000, 500000, 510000, 1010000, 1420000, 2010000, 3510000];
      return {
        name,
        bet: chips[Math.floor(Math.random() * chips.length)],
        targetMult: +(1.2 + Math.random() * 6.5).toFixed(2),
        cashedOut: false,
        cashMult: 0
      };
    });
    recomputeTotalBet();
    renderPlayersList();
  }

  function recomputeTotalBet() {
    let total = game.bots.reduce((sum, b) => sum + b.bet, 0);
    panels.forEach(p => { total += p.activeBet; });
    game.totalBetPool = total;
    roundTotalBetEl.textContent = fmtNum(total);
  }

  function renderPlayersList() {
    playersListEl.innerHTML = '';
    panels.forEach(p => {
      if (p.activeBet > 0) {
        const row = document.createElement('div');
        row.className = `player-row is-me ${p.cashedOut ? 'cashed' : ''}`;
        row.innerHTML = `
          <span class="player-name">${escapeHtml(currentUsername || 'Bạn')} (C${p.idx + 1})</span>
          <span class="player-bet-info">
            <span class="p-bet">${fmtCompact(p.activeBet)}</span>
            ${p.cashedOut ? `<span class="p-mult">${p.cashoutMult.toFixed(2)}x</span><span class="p-win">${fmtCompact(p.activeBet * p.cashoutMult)}</span>` : ''}
          </span>
        `;
        playersListEl.appendChild(row);
      }
    });

    game.bots.forEach(b => {
      const row = document.createElement('div');
      row.className = `player-row ${b.cashedOut ? 'cashed' : ''}`;
      row.innerHTML = `
        <span class="player-name">${b.name}</span>
        <span class="player-bet-info">
          <span class="p-bet">${fmtCompact(b.bet)}</span>
          ${b.cashedOut ? `<span class="p-mult">${b.cashMult.toFixed(2)}x</span><span class="p-win">${fmtCompact(b.bet * b.cashMult)}</span>` : ''}
        </span>
      `;
      playersListEl.appendChild(row);
    });
  }

  // ==================== BETTING LOGIC ====================
  function placeBetNow(p, amount) {
    if (amount < 1000) {
      showToast('Cược tối thiểu là 1,000 xu!', 'error');
      return false;
    }
    if (userState.balance < amount) {
      showToast('Không đủ số dư! Hãy chỉnh số dư ở sảnh.', 'error');
      return false;
    }
    userState.balance -= amount;
    userState.totalBets += 1;
    p.activeBet = amount;
    p.cashedOut = false;
    p.cashoutMult = 0;
    p.activeBetPromise = secActive() ? secPlaceBet('crash', amount, game.roundId, '').then(res => {
      if (res && !res.ok) {
        if (p.activeBet === amount && !p.cashedOut) {
          userState.balance += amount;
          p.activeBet = 0;
          syncBalanceAndStats(true);
          recomputeTotalBet();
          renderPlayersList();
          updateBetButtons();
        }
        showToast(res.error || 'Không đặt cược được trên server!', 'error');
        return null;
      }
      return res;
    }) : null;
    syncBalanceAndStats(secActive());
    recomputeTotalBet();
    renderPlayersList();
    playTone(440, 0.06, 'sine', 0.07);
    return true;
  }

  function cashOutPanel(p, mult) {
    if (p.activeBet <= 0 || p.cashedOut || game.phase !== 'flying') return;
    p.cashedOut = true;
    p.cashoutMult = mult;
    const winAmount = Math.round(p.activeBet * mult);
    userState.balance += winAmount;
    if (mult > userState.bestMult) userState.bestMult = mult;
    if (p.activeBetPromise) {
      const bp = p.activeBetPromise;
      p.activeBetPromise = null;
      secSettleBet(bp, 'won', Number(mult.toFixed(4))).then(res => {
        if (res && !res.ok) showToast(res.error || 'Không đối chiếu được tiền thắng!', 'error');
      });
    }
    syncBalanceAndStats(secActive());
    renderPlayersList();
    updateBetButtons();
    playCashoutSound(winAmount);
    showToast(`Rút thành công ${mult.toFixed(2)}x (+${fmtNum(winAmount)} xu)`, 'win');
  }

  function updateBetButtons() {
    panels.forEach(p => {
      const btn = p.btnEl;
      const titleEl = btn.querySelector('.btn-title');
      const subEl = btn.querySelector('.btn-sub');
      btn.classList.remove('state-bet', 'state-cancel', 'state-cashout');

      if (game.phase === 'waiting') {
        if (p.activeBet > 0) {
          btn.classList.add('state-cancel');
          titleEl.textContent = 'HỦY';
          subEl.textContent = fmtNum(p.activeBet);
        } else {
          btn.classList.add('state-bet');
          titleEl.textContent = 'CƯỢC';
          subEl.textContent = '';
        }
      } else if (game.phase === 'flying') {
        if (p.activeBet > 0 && !p.cashedOut) {
          btn.classList.add('state-cashout');
          titleEl.textContent = 'RÚT';
          subEl.textContent = fmtNum(p.activeBet * game.multiplier);
        } else if (p.queuedBet > 0) {
          btn.classList.add('state-cancel');
          titleEl.textContent = 'HỦY';
          subEl.textContent = 'Phiên sau';
        } else {
          btn.classList.add('state-bet');
          titleEl.textContent = 'CƯỢC';
          subEl.textContent = 'Phiên sau';
        }
      } else {
        if (p.queuedBet > 0) {
          btn.classList.add('state-cancel');
          titleEl.textContent = 'HỦY';
          subEl.textContent = 'Phiên sau';
        } else {
          btn.classList.add('state-bet');
          titleEl.textContent = 'CƯỢC';
          subEl.textContent = 'Phiên sau';
        }
      }
    });
  }

  panels.forEach(p => {
    p.inputEl.addEventListener('input', () => {
      const val = parseBetInput(p.inputEl.value);
      p.amount = val;
      p.inputEl.value = val ? fmtNum(val) : '';
    });
    p.inputEl.addEventListener('blur', () => {
      if (p.amount < 1000) p.amount = 1000;
      p.inputEl.value = fmtNum(p.amount);
    });
    p.btnEl.addEventListener('click', () => {
      const inputAmt = parseBetInput(p.inputEl.value) || p.amount;
      p.amount = inputAmt;
      if (game.phase === 'waiting') {
        if (p.activeBet > 0) {
          if (p.activeBetPromise) {
            const bp = p.activeBetPromise;
            p.activeBetPromise = null;
            secSettleBet(bp, 'refunded', 1);
          }
          userState.balance += p.activeBet;
          p.activeBet = 0;
          syncBalanceAndStats(secActive());
          recomputeTotalBet();
          renderPlayersList();
          updateBetButtons();
        } else {
          placeBetNow(p, p.amount);
          updateBetButtons();
        }
      } else if (game.phase === 'flying' && p.activeBet > 0 && !p.cashedOut) {
        cashOutPanel(p, game.multiplier);
      } else {
        if (p.queuedBet > 0) {
          if (p.queuedBetPromise) {
            const bp = p.queuedBetPromise;
            p.queuedBetPromise = null;
            secSettleBet(bp, 'refunded', 1);
          }
          userState.balance += p.queuedBet;
          p.queuedBet = 0;
          syncBalanceAndStats(secActive());
          updateBetButtons();
        } else {
          if (p.amount < 1000) return showToast('Cược tối thiểu là 1,000 xu!', 'error');
          if (userState.balance < p.amount) return showToast('Không đủ số dư!', 'error');
          const qAmt = p.amount;
          userState.balance -= qAmt;
          p.queuedBet = qAmt;
          p.queuedBetPromise = secActive() ? secPlaceBet('crash', qAmt, game.roundId + 1, '').then(res => {
            if (res && !res.ok) {
              if (p.queuedBet === qAmt) {
                userState.balance += qAmt;
                p.queuedBet = 0;
                syncBalanceAndStats(true);
                updateBetButtons();
              }
              showToast(res.error || 'Không đặt cược được trên server!', 'error');
              return null;
            }
            return res;
          }) : null;
          syncBalanceAndStats(secActive());
          updateBetButtons();
        }
      }
    });
    p.autoBetEl.addEventListener('change', () => { p.autoBet = p.autoBetEl.checked; });
    p.autoCashEl.addEventListener('change', () => { p.autoCash = p.autoCashEl.checked; });
  });

  document.querySelectorAll('.chip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = panels[Number(btn.dataset.panel)];
      if (btn.dataset.action === 'allin') {
        if (userState.balance < 1000) return showToast('Không đủ số dư để ALL-IN!', 'error');
        p.amount = userState.balance;
      } else {
        p.amount = (parseBetInput(p.inputEl.value) || p.amount || 0) + Number(btn.dataset.amount);
      }
      p.inputEl.value = fmtNum(p.amount);
      playTone(520, 0.04, 'sine', 0.04);
    });
  });

  document.querySelectorAll('.step-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = panels[Number(btn.dataset.panel)];
      p.amount = btn.dataset.action === 'reset'
        ? 10000
        : Math.max(1000, (parseBetInput(p.inputEl.value) || p.amount) - 10000);
      p.inputEl.value = fmtNum(p.amount);
      playTone(460, 0.04, 'sine', 0.04);
    });
  });

  // ==================== AUTO CASHOUT MODAL PICKER ====================
  const autoModal = document.getElementById('auto-modal');
  const pickerPreviewEl = document.getElementById('picker-preview');
  const intWheelEl = document.getElementById('int-wheel');
  const decWheelEl = document.getElementById('dec-wheel');
  let activePickerPanel = 0;
  let pickerInt = 2;
  let pickerDec = 0;

  function renderPickerWheels() {
    pickerPreviewEl.textContent = `${(pickerInt + pickerDec / 100).toFixed(2)}X`;
    intWheelEl.innerHTML = '';
    for (let offset = -2; offset <= 2; offset++) {
      const v = pickerInt + offset;
      const cell = document.createElement('div');
      cell.className = `wheel-cell ${offset === 0 ? 'active' : ''}`;
      if (v >= 1 && v <= 99) {
        cell.textContent = String(v);
        cell.addEventListener('click', () => {
          pickerInt = v;
          if (pickerInt === 1 && pickerDec < 1) pickerDec = 1;
          renderPickerWheels();
        });
      }
      intWheelEl.appendChild(cell);
    }
    decWheelEl.innerHTML = '';
    for (let offset = -2; offset <= 2; offset++) {
      const v = (pickerDec + offset + 100) % 100;
      const cell = document.createElement('div');
      cell.className = `wheel-cell ${offset === 0 ? 'active' : ''}`;
      cell.textContent = '.' + String(v).padStart(2, '0');
      cell.addEventListener('click', () => {
        pickerDec = v;
        if (pickerInt === 1 && pickerDec < 1) pickerDec = 1;
        renderPickerWheels();
      });
      decWheelEl.appendChild(cell);
    }
  }

  document.querySelectorAll('.auto-mult-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      activePickerPanel = Number(btn.dataset.panel);
      const cur = panels[activePickerPanel].autoCashMult;
      pickerInt = Math.floor(cur);
      pickerDec = Math.round((cur - pickerInt) * 100);
      renderPickerWheels();
      autoModal.classList.remove('hidden');
    });
  });

  document.getElementById('int-prev').addEventListener('click', () => { pickerInt = Math.max(1, pickerInt - 1); if (pickerInt === 1 && pickerDec < 1) pickerDec = 1; renderPickerWheels(); });
  document.getElementById('int-next').addEventListener('click', () => { pickerInt = Math.min(99, pickerInt + 1); renderPickerWheels(); });
  document.getElementById('dec-prev').addEventListener('click', () => { pickerDec = (pickerDec - 1 + 100) % 100; if (pickerInt === 1 && pickerDec < 1) pickerDec = 1; renderPickerWheels(); });
  document.getElementById('dec-next').addEventListener('click', () => { pickerDec = (pickerDec + 1) % 100; if (pickerInt === 1 && pickerDec < 1) pickerDec = 1; renderPickerWheels(); });
  document.getElementById('btn-picker-reset').addEventListener('click', () => { pickerInt = 2; pickerDec = 0; renderPickerWheels(); });
  document.getElementById('btn-picker-save').addEventListener('click', () => {
    const val = Math.max(1.01, +(pickerInt + pickerDec / 100).toFixed(2));
    panels[activePickerPanel].autoCashMult = val;
    panels[activePickerPanel].autoMultValEl.textContent = val.toFixed(2);
    autoModal.classList.add('hidden');
  });
  document.getElementById('btn-close-auto-modal').addEventListener('click', () => autoModal.classList.add('hidden'));
  autoModal.addEventListener('click', e => { if (e.target === autoModal) autoModal.classList.add('hidden'); });

  // ==================== ROUND LIFECYCLE ====================
  function startWaitingPhase() {
    game.phase = 'waiting';
    game.roundId += 1;
    game.phaseStart = performance.now();
    game.multiplier = 1.00;
    game.particles = [];
    game.shockwave = null;
    roundIdEl.textContent = `#${game.roundId}`;
    multiplierEl.classList.remove('crashed');
    multiplierEl.classList.add('hidden');
    phaseStatusEl.classList.add('hidden');
    waitingBoxEl.classList.remove('hidden');

    panels.forEach(p => {
      p.activeBet = 0;
      p.cashedOut = false;
      p.cashoutMult = 0;
      if (p.queuedBet > 0) {
        p.activeBet = p.queuedBet;
        p.activeBetPromise = p.queuedBetPromise;
        p.queuedBet = 0;
        p.queuedBetPromise = null;
        userState.totalBets += 1;
      } else if (p.autoBet) {
        const amt = parseBetInput(p.inputEl.value) || p.amount;
        if (amt >= 1000 && userState.balance >= amt) placeBetNow(p, amt);
        else if (userState.balance < amt) {
          p.autoBet = false;
          p.autoBetEl.checked = false;
          showToast('Không đủ tiền bật Auto cược!', 'error');
        }
      }
    });

    spawnBotsForRound();
    updateBetButtons();
  }

  function startFlyingPhase() {
    game.phase = 'flying';
    game.phaseStart = performance.now();
    game.crashPoint = generateCrashPoint();
    game.multiplier = 1.00;
    game.enemyBullets = [];
    game.crashLaser = null;
    game.nextFakeShotAt = performance.now() + 4200 + Math.random() * 3500;
    waitingBoxEl.classList.add('hidden');
    phaseStatusEl.classList.add('hidden');
    multiplierEl.classList.remove('hidden', 'crashed');
    multiplierEl.textContent = '1.00x';
    updateBetButtons();
  }

  function triggerCrash() {
    game.phase = 'crashed';
    game.phaseStart = performance.now();
    game.multiplier = game.crashPoint;
    multiplierEl.textContent = `${game.crashPoint.toFixed(2)}x`;
    multiplierEl.classList.add('crashed');
    phaseStatusEl.classList.remove('hidden');
    userState.history.unshift(game.crashPoint);
    if (userState.history.length > 60) userState.history.pop();
    renderHistory();
    panels.forEach(p => {
      if (p.activeBet > 0 && !p.cashedOut && p.activeBetPromise) {
        const bp = p.activeBetPromise;
        p.activeBetPromise = null;
        secSettleBet(bp, 'lost', 0);
      }
    });
    syncBalanceAndStats(secActive());
    updateBetButtons();
    playLaserSound();
    playExplosionSound();

    const { px, py } = getPlaneScreenPos();
    const { ex, ey } = getEnemyPos(px, py);
    game.crashLaser = { x1: ex + 20, y1: ey - 2, x2: px, y2: py, life: 1.0 };
    game.shockwave = { x: px, y: py, r: 8, alpha: 1 };
    for (let i = 0; i < 42; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.5 + Math.random() * 6.0;
      game.particles.push({
        x: px, y: py, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
        life: 1, size: 2 + Math.random() * 4.5,
        color: Math.random() < 0.35 ? '#22ff66' : (Math.random() < 0.5 ? '#ef4444' : '#fbbf24')
      });
    }
  }

  // ==================== STAGE SCALING ====================
  const stageEl = document.getElementById('game-stage');
  let stageScale = 1;

  function fitStage() {
    const cs = getComputedStyle(document.documentElement);
    const sw = parseFloat(cs.getPropertyValue('--stage-w')) || 1100;
    const sh = parseFloat(cs.getPropertyValue('--stage-h')) || 500;
    stageScale = Math.min(window.innerWidth / sw, window.innerHeight / sh);
    stageEl.style.setProperty('--stage-scale', stageScale);
    resizeCanvas();
  }

  function resizeCanvas() {
    const parent = canvas.parentElement;
    if (!parent) return;
    const k = Math.min((window.devicePixelRatio || 1) * stageScale, 3);
    canvas.width = Math.max(300, Math.floor(parent.offsetWidth * k));
    canvas.height = Math.max(220, Math.floor(parent.offsetHeight * k));
    ctx.setTransform(k, 0, 0, k, 0, 0);
  }
  window.addEventListener('resize', fitStage);
  window.addEventListener('orientationchange', fitStage);
  fitStage();
  document.getElementById('btn-rotate-back').addEventListener('click', backToLobby);

  function getPlaneScreenPos() {
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 340;
    if (game.phase === 'waiting') return { px: w * 0.14, py: h * 0.78, angle: -0.15 };
    const elapsed = (performance.now() - game.phaseStart) / 1000;
    const progress = Math.min(1, elapsed / 7.5);
    const startX = w * 0.08, endX = w * 0.80, startY = h * 0.86, endY = h * 0.22;
    const px = startX + (endX - startX) * (1 - Math.pow(1 - progress, 1.4));
    const py = startY - (startY - endY) * Math.pow(progress, 1.15);
    return { px, py, angle: -0.22 - progress * 0.25 };
  }

  function drawPlane(x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const flicker = 12 + Math.random() * 10;
    const flameGrad = ctx.createLinearGradient(-22, 0, -22 - flicker, 0);
    flameGrad.addColorStop(0, '#fef08a');
    flameGrad.addColorStop(0.5, '#f97316');
    flameGrad.addColorStop(1, 'rgba(239,68,68,0)');
    ctx.fillStyle = flameGrad;
    ctx.beginPath(); ctx.moveTo(-18, -4); ctx.lineTo(-18 - flicker, 0); ctx.lineTo(-18, 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(4, -7); ctx.lineTo(-20, -5); ctx.lineTo(-16, 4); ctx.lineTo(8, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(-14, -2); ctx.lineTo(-14, 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath(); ctx.moveTo(4, -2); ctx.lineTo(-12, -16); ctx.lineTo(-18, -16); ctx.lineTo(-8, -2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath(); ctx.moveTo(-14, -4); ctx.lineTo(-24, -14); ctx.lineTo(-20, -2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.ellipse(8, -3, 6, 2.5, 0.15, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function getEnemyPos(px, py) {
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 340;
    const ex = w * 0.10, ey = h * 0.16;
    return { ex, ey, aimAngle: Math.atan2(py - ey, px - ex) };
  }

  function drawEnemyJet(x, y, angle) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const flicker = 8 + Math.random() * 7;
    ctx.fillStyle = 'rgba(244, 63, 94, 0.85)';
    ctx.beginPath(); ctx.moveTo(-15, -3); ctx.lineTo(-15 - flicker, 0); ctx.lineTo(-15, 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(2, -6); ctx.lineTo(-16, -4); ctx.lineTo(-13, 4); ctx.lineTo(6, 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.moveTo(2, -1); ctx.lineTo(-10, -13); ctx.lineTo(-15, -13); ctx.lineTo(-7, -1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#22ff66';
    ctx.beginPath(); ctx.arc(20, 0, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawScene(now) {
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 340;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 48) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke(); }
    for (let gy = 0; gy < h; gy += 48) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke(); }

    const speedFactor = game.phase === 'flying' ? 2.8 : 0.35;
    ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
    game.stars.forEach(s => {
      s.x -= s.speed * 0.004 * speedFactor;
      if (s.x < 0) { s.x = 1; s.y = Math.random(); }
      ctx.beginPath(); ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2); ctx.fill();
    });

    if (game.phase === 'flying') {
      const { px, py, angle } = getPlaneScreenPos();
      const startX = w * 0.08, startY = h * 0.86;
      const ctrlX = startX + (px - startX) * 0.55;
      const grad = ctx.createLinearGradient(0, py, 0, startY);
      grad.addColorStop(0, 'rgba(239, 68, 68, 0.38)');
      grad.addColorStop(1, 'rgba(239, 68, 68, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.moveTo(startX, startY); ctx.quadraticCurveTo(ctrlX, startY, px, py); ctx.lineTo(px, startY); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(startX, startY); ctx.quadraticCurveTo(ctrlX, startY, px, py); ctx.stroke();

      const { ex, ey, aimAngle } = getEnemyPos(px, py);
      drawEnemyJet(ex, ey, aimAngle);

      if (now >= game.nextFakeShotAt) {
        game.nextFakeShotAt = now + 4500 + Math.random() * 3800;
        for (let b = 0; b < 3; b++) {
          const dx = (px - ex) + 30;
          const dy = (py - ey) + (Math.random() - 0.5) * 34;
          const len = Math.hypot(dx, dy) || 1;
          game.enemyBullets.push({ x: ex + 20 + b * 12, y: ey, vx: (dx / len) * 11.5, vy: (dy / len) * 11.5, life: 1 });
        }
        playTone(720, 0.05, 'square', 0.04, 360);
      }

      for (let i = game.enemyBullets.length - 1; i >= 0; i--) {
        const blt = game.enemyBullets[i];
        blt.x += blt.vx; blt.y += blt.vy; blt.life -= 0.032;
        if (blt.life <= 0) { game.enemyBullets.splice(i, 1); continue; }
        ctx.strokeStyle = `rgba(250, 204, 21, ${blt.life})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(blt.x, blt.y); ctx.lineTo(blt.x - blt.vx * 1.8, blt.y - blt.vy * 1.8); ctx.stroke();
      }
      drawPlane(px, py, angle);
    } else if (game.phase === 'waiting') {
      const { px, py, angle } = getPlaneScreenPos();
      drawPlane(px, py + Math.sin(now / 260) * 3, angle);
    }

    if (game.crashLaser) {
      const l = game.crashLaser;
      ctx.save(); ctx.globalAlpha = l.life; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(34, 255, 102, 0.42)'; ctx.lineWidth = 34;
      ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke();
      ctx.strokeStyle = '#22ff66'; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(l.x1, l.y1); ctx.lineTo(l.x2, l.y2); ctx.stroke();
      ctx.restore();
      l.life -= 0.04;
      if (l.life <= 0) game.crashLaser = null;
    }

    if (game.shockwave) {
      game.shockwave.r += 4.2; game.shockwave.alpha *= 0.92;
      ctx.strokeStyle = `rgba(248, 113, 113, ${game.shockwave.alpha})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(game.shockwave.x, game.shockwave.y, game.shockwave.r, 0, Math.PI * 2); ctx.stroke();
      if (game.shockwave.alpha < 0.03) game.shockwave = null;
    }

    for (let i = game.particles.length - 1; i >= 0; i--) {
      const pt = game.particles[i];
      pt.x += pt.vx; pt.y += pt.vy; pt.life -= 0.025;
      if (pt.life <= 0) { game.particles.splice(i, 1); continue; }
      ctx.globalAlpha = pt.life; ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    }
  }

  function loop(now) {
    if (gameScreen.classList.contains('active')) {
      if (SYNC.isConfigured && SYNC.state && SYNC.state.ready) {
        const s = SYNC.getCurrentCrashState();
        if (s.roundId !== game.roundId) {
          game.roundId = s.roundId - 1;
          startWaitingPhase();
          game.roundId = s.roundId;
          roundIdEl.textContent = `#${game.roundId}`;
          userState.history = SYNC.getCrashHistory(s.roundId, 60);
          renderHistory();
        }
        game.crashPoint = s.crashPoint;
        if (s.phase === 'waiting') {
          if (game.phase !== 'waiting') {
            game.phase = 'waiting';
            multiplierEl.classList.remove('crashed');
            multiplierEl.classList.add('hidden');
            phaseStatusEl.classList.add('hidden');
            waitingBoxEl.classList.remove('hidden');
            updateBetButtons();
          }
          waitingBarFillEl.style.width = `${Math.max(0, 100 - (s.elapsedMs / s.waitMs) * 100)}%`;
        } else if (s.phase === 'flying') {
          if (game.phase !== 'flying') {
            startFlyingPhase();
            game.crashPoint = s.crashPoint;
          }
          const flightSec = Math.max(0, (s.elapsedMs - s.waitMs) / 1000);
          game.phaseStart = now - flightSec * 1000;
          game.multiplier = Math.min(s.crashPoint, Math.floor(Math.exp(0.072 * flightSec) * 100) / 100);
          multiplierEl.textContent = `${game.multiplier.toFixed(2)}x`;
          panels.forEach(p => {
            if (p.activeBet > 0 && !p.cashedOut && p.autoCash && game.multiplier >= p.autoCashMult) {
              cashOutPanel(p, p.autoCashMult);
            }
          });
          let botChanged = false;
          game.bots.forEach(b => {
            if (!b.cashedOut && game.multiplier >= b.targetMult) {
              b.cashedOut = true; b.cashMult = b.targetMult; botChanged = true;
            }
          });
          if (botChanged) renderPlayersList();
          updateBetButtons();
        } else if (s.phase === 'crashed' && game.phase !== 'crashed') {
          triggerCrash();
        }
      } else {
        const elapsed = now - game.phaseStart;
        if (game.phase === 'waiting') {
          waitingBarFillEl.style.width = `${Math.max(0, 100 - (elapsed / WAITING_DURATION) * 100)}%`;
          if (elapsed >= WAITING_DURATION) startFlyingPhase();
        } else if (game.phase === 'flying') {
          game.multiplier = Math.floor(Math.exp(0.072 * (elapsed / 1000)) * 100) / 100;
          if (game.multiplier >= game.crashPoint) triggerCrash();
          else {
            multiplierEl.textContent = `${game.multiplier.toFixed(2)}x`;
            panels.forEach(p => {
              if (p.activeBet > 0 && !p.cashedOut && p.autoCash && game.multiplier >= p.autoCashMult) {
                cashOutPanel(p, p.autoCashMult);
              }
            });
            let botChanged = false;
            game.bots.forEach(b => {
              if (!b.cashedOut && game.multiplier >= b.targetMult) {
                b.cashedOut = true; b.cashMult = b.targetMult; botChanged = true;
              }
            });
            if (botChanged) renderPlayersList();
            updateBetButtons();
          }
        } else if (game.phase === 'crashed' && elapsed >= CRASHED_PAUSE) {
          startWaitingPhase();
        }
      }
      drawScene(now);
    }
    requestAnimationFrame(loop);
  }

  syncBalanceAndStats(true);
  renderHistory();

  // ==================== DRAGGABLE FLOATING ICON & TÀI XỈU MINI GAME ====================
  const floatingBtn = document.getElementById('floating-minigame-btn');
  const fmStatusPill = document.getElementById('fm-status-pill');
  const txPopup = document.getElementById('taixiu-popup');
  const txDragHandle = document.getElementById('tx-drag-handle');

  function makeDraggable(el, handleEl, onClickWithoutDrag) {
    let dragging = false, moved = false, startX = 0, startY = 0, origLeft = 0, origTop = 0, dragScale = 1;
    const isScaled = el.classList.contains('taixiu-popup');

    handleEl.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      dragging = true; moved = false; startX = e.clientX; startY = e.clientY;
      const rect = el.getBoundingClientRect();
      dragScale = el.offsetWidth ? rect.width / el.offsetWidth : 1;
      origLeft = rect.left - (el.offsetWidth - rect.width) / 2;
      origTop = rect.top - (el.offsetHeight - rect.height) / 2;
      el.style.left = `${origLeft}px`;
      el.style.top = `${origTop}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.transform = isScaled ? 'scale(var(--tx-scale, 1))' : 'none';
      handleEl.setPointerCapture(e.pointerId);
    });

    handleEl.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true;
      if (moved) {
        const sideChat = el.querySelector(':scope > .tx-chat');
        const extraW = sideChat && getComputedStyle(sideChat).position === 'absolute' ? (sideChat.offsetWidth + 12) * dragScale : 0;
        const offX = (el.offsetWidth - el.offsetWidth * dragScale) / 2;
        const offY = (el.offsetHeight - el.offsetHeight * dragScale) / 2;
        const vLeft = Math.max(0, Math.min(window.innerWidth - el.offsetWidth * dragScale - extraW, origLeft + offX + dx));
        const vTop = Math.max(0, Math.min(window.innerHeight - el.offsetHeight * dragScale, origTop + offY + dy));
        el.style.left = `${vLeft - offX}px`;
        el.style.top = `${vTop - offY}px`;
      }
    });

    handleEl.addEventListener('pointerup', e => {
      if (!dragging) return;
      dragging = false;
      try { handleEl.releasePointerCapture(e.pointerId); } catch (_) {}
      if (!moved && onClickWithoutDrag) onClickWithoutDrag();
    });
  }

  makeDraggable(floatingBtn, floatingBtn, () => txPopup.classList.toggle('hidden'));
  makeDraggable(txPopup, txDragHandle, null);

  function fitTxPopup() {
    if (txPopup.classList.contains('hidden')) return;
    txPopup.style.setProperty('--tx-scale', 1);
    const chat = txPopup.querySelector(':scope > .tx-chat');
    const sideChat = chat && getComputedStyle(chat).position === 'absolute';
    const w = txPopup.offsetWidth + (sideChat ? chat.offsetWidth + 12 : 0);
    const h = txPopup.offsetHeight;
    const s = Math.min(1, (window.innerWidth - 12) / w, (window.innerHeight - 12) / h);
    txPopup.style.setProperty('--tx-scale', s.toFixed(3));
  }
  window.addEventListener('resize', fitTxPopup);
  window.addEventListener('orientationchange', fitTxPopup);

  const txScrim = document.getElementById('tx-scrim');
  const syncTxScrim = () => {
    txScrim.classList.toggle('show', !txPopup.classList.contains('hidden'));
    fitTxPopup();
  };
  new MutationObserver(syncTxScrim).observe(txPopup, { attributes: true, attributeFilter: ['class'] });
  syncTxScrim();

  document.getElementById('tx-btn-close').addEventListener('click', () => txPopup.classList.add('hidden'));

  const txIsOpen = () => !txPopup.classList.contains('hidden');
  const txIsActive = () => txIsOpen() || tx.myBets.length > 0;
  const TX_BET_SECONDS = 30;
  const TX_RESULT_SECONDS = 12;
  const TX_LOCK_SECONDS = 5;
  const TX_PAYOUT = 1.98;
  const txIsLocked = () => tx.phase === 'betting' && tx.secondsLeft <= TX_LOCK_SECONDS;

  const tx = {
    roundId: 4239434,
    phase: 'betting',
    secondsLeft: TX_BET_SECONDS,
    selectedSide: null,
    pendingAmount: 0,
    betTai: 0,
    betXiu: 0,
    poolTai: 420150000,
    poolXiu: 398420000,
    baseTai: 0,
    baseXiu: 0,
    basePlayersTai: 0,
    basePlayersXiu: 0,
    realTai: 0,
    realXiu: 0,
    realPlayersTai: 0,
    realPlayersXiu: 0,
    lastPoolSyncAt: 0,
    playersTai: 1420,
    playersXiu: 1385,
    moBat: true,
    revealed: false,
    myBets: [],
    dice: [3, 3, 5],
    visibleDiceLines: [true, true, true],
    history: [
      { round: 4239433, dice: [3, 3, 5], sum: 11, res: 'tai' },
      { round: 4239432, dice: [1, 2, 4], sum: 7, res: 'xiu' },
      { round: 4239431, dice: [5, 4, 3], sum: 12, res: 'tai' },
      { round: 4239430, dice: [2, 2, 5], sum: 9, res: 'xiu' },
      { round: 4239429, dice: [6, 4, 2], sum: 12, res: 'tai' },
      { round: 4239428, dice: [1, 1, 3], sum: 5, res: 'xiu' },
      { round: 4239427, dice: [4, 4, 3], sum: 11, res: 'tai' },
      { round: 4239426, dice: [6, 5, 3], sum: 14, res: 'tai' },
      { round: 4239425, dice: [2, 3, 5], sum: 10, res: 'xiu' },
      { round: 4239424, dice: [3, 3, 4], sum: 10, res: 'xiu' }
    ]
  };

  const txRoundIdEl = document.getElementById('tx-round-id');
  const txTimerEl = document.getElementById('tx-timer');
  const txDiceGroupEl = document.getElementById('tx-dice-group');
  const txLidEl = document.getElementById('tx-lid');
  const txResultTextEl = document.getElementById('tx-result-text');
  const txSideTaiEl = document.getElementById('tx-side-tai');
  const txSideXiuEl = document.getElementById('tx-side-xiu');
  const txPickTaiBtn = document.getElementById('tx-pick-tai');
  const txPickXiuBtn = document.getElementById('tx-pick-xiu');
  const txTaiPlayersEl = document.getElementById('tx-tai-players');
  const txXiuPlayersEl = document.getElementById('tx-xiu-players');
  const txTaiPoolEl = document.getElementById('tx-tai-pool');
  const txXiuPoolEl = document.getElementById('tx-xiu-pool');
  const txTaiMyBetEl = document.getElementById('tx-tai-mybet');
  const txXiuMyBetEl = document.getElementById('tx-xiu-mybet');
  const txSelectedSideLabelEl = document.getElementById('tx-selected-side-label');
  const txPendingAmountEl = document.getElementById('tx-pending-amount');
  const txHistoryDotsEl = document.getElementById('tx-history-dots');
  const txHistoryModalEl = document.getElementById('tx-history-modal');
  const txChartSummaryEl = document.getElementById('tx-chart-summary');
  const txSumCanvas = document.getElementById('tx-sum-chart');
  const txDiceCanvas = document.getElementById('tx-dice-chart');
  const txBtnHand = document.getElementById('tx-btn-hand');
  const svgHandOn = document.getElementById('svg-hand-on');
  const svgHandOff = document.getElementById('svg-hand-off');

  function createDiceSvg(val) {
    const pips = {
      1: [[16, 16]], 2: [[9, 9], [23, 23]], 3: [[9, 9], [16, 16], [23, 23]],
      4: [[9, 9], [23, 9], [9, 23], [23, 23]], 5: [[9, 9], [23, 9], [16, 16], [9, 23], [23, 23]],
      6: [[9, 8], [23, 8], [9, 16], [23, 16], [9, 24], [23, 24]]
    }[val] || [[16, 16]];
    return `<svg viewBox="0 0 32 32" width="32" height="32"><rect x="1" y="1" width="30" height="30" rx="6" fill="#dc2626" stroke="#fca5a5" stroke-width="1.2"/>${pips.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="3.1" fill="#fff"/>`).join('')}</svg>`;
  }

  function drawTxCharts() {
    const recent = tx.history.slice(0, 16).reverse();
    if (!recent.length) return;
    const latest = recent[recent.length - 1];
    txChartSummaryEl.textContent = `Gần nhất #${latest.round}: ${latest.res === 'tai' ? 'TÀI' : 'XỈU'} (${latest.dice.join('-')})  •  Phiên #${tx.roundId}: ${tx.phase === 'betting' ? tx.secondsLeft + 's' : 'Mở bát'}`;

    const sCtx = txSumCanvas.getContext('2d');
    const sw = txSumCanvas.width, sh = txSumCanvas.height;
    sCtx.clearRect(0, 0, sw, sh);
    const padL = 26, padR = 14, padT = 14, padB = 14, plotW = sw - padL - padR, plotH = sh - padT - padB;
    sCtx.strokeStyle = 'rgba(255,255,255,0.12)'; sCtx.fillStyle = '#94a3b8'; sCtx.font = '10px system-ui';
    [3, 6, 9, 12, 15, 18].forEach(val => {
      const y = padT + plotH - ((val - 3) / 15) * plotH;
      sCtx.beginPath(); sCtx.moveTo(padL, y); sCtx.lineTo(sw - padR, y); sCtx.stroke();
      sCtx.fillText(String(val), 4, y + 3);
    });
    const stepX = recent.length > 1 ? plotW / (recent.length - 1) : plotW;
    sCtx.strokeStyle = 'rgba(255,255,255,0.75)'; sCtx.lineWidth = 1.6;
    sCtx.beginPath();
    recent.forEach((h, i) => {
      const x = padL + i * stepX, y = padT + plotH - ((h.sum - 3) / 15) * plotH;
      if (i === 0) sCtx.moveTo(x, y); else sCtx.lineTo(x, y);
    });
    sCtx.stroke();
    recent.forEach((h, i) => {
      const x = padL + i * stepX, y = padT + plotH - ((h.sum - 3) / 15) * plotH;
      sCtx.beginPath(); sCtx.arc(x, y, 8.5, 0, Math.PI * 2);
      sCtx.fillStyle = h.res === 'tai' ? '#0f172a' : '#f8fafc'; sCtx.fill();
      sCtx.strokeStyle = h.res === 'tai' ? '#fbbf24' : '#94a3b8'; sCtx.stroke();
      sCtx.fillStyle = h.res === 'tai' ? '#fbbf24' : '#0f172a';
      sCtx.font = 'bold 9px system-ui'; sCtx.textAlign = 'center'; sCtx.textBaseline = 'middle';
      sCtx.fillText(String(h.sum), x, y + 0.5);
    });
    sCtx.textAlign = 'left'; sCtx.textBaseline = 'alphabetic';

    const dCtx = txDiceCanvas.getContext('2d');
    const dw = txDiceCanvas.width, dh = txDiceCanvas.height, dPlotH = dh - padT - padB;
    dCtx.clearRect(0, 0, dw, dh);
    dCtx.strokeStyle = 'rgba(255,255,255,0.12)'; dCtx.fillStyle = '#94a3b8';
    [1, 2, 3, 4, 5, 6].forEach(val => {
      const y = padT + dPlotH - ((val - 1) / 5) * dPlotH;
      dCtx.beginPath(); dCtx.moveTo(padL, y); dCtx.lineTo(dw - padR, y); dCtx.stroke();
      dCtx.fillText(String(val), 8, y + 3);
    });
    const dieColors = ['#c026d3', '#eab308', '#ef4444'];
    [0, 1, 2].forEach(dieIdx => {
      if (!tx.visibleDiceLines[dieIdx]) return;
      dCtx.strokeStyle = dieColors[dieIdx]; dCtx.lineWidth = 1.8; dCtx.beginPath();
      recent.forEach((h, i) => {
        const x = padL + i * stepX, y = padT + dPlotH - ((h.dice[dieIdx] - 1) / 5) * dPlotH;
        if (i === 0) dCtx.moveTo(x, y); else dCtx.lineTo(x, y);
      });
      dCtx.stroke();
    });
  }

  function renderTxHistory() {
    txHistoryDotsEl.innerHTML = '';
    tx.history.slice(0, 14).reverse().forEach(h => {
      const dot = document.createElement('span');
      dot.className = `tx-dot ${h.res}`;
      dot.title = `#${h.round}: ${h.sum} (${h.res === 'tai' ? 'TÀI' : 'XỈU'})`;
      txHistoryDotsEl.appendChild(dot);
    });
    drawTxCharts();
  }

  function renderTxUI() {
    txRoundIdEl.textContent = `#${tx.roundId}`;
    txTaiPlayersEl.textContent = String(tx.playersTai);
    txXiuPlayersEl.textContent = String(tx.playersXiu);
    txTaiPoolEl.textContent = fmtNum(tx.poolTai);
    txXiuPoolEl.textContent = fmtNum(tx.poolXiu);

    // Sync live pools to the lobby Tài Xỉu card!
    if (lobbyTxTaiEl) lobbyTxTaiEl.textContent = fmtNum(tx.poolTai);
    if (lobbyTxXiuEl) lobbyTxXiuEl.textContent = fmtNum(tx.poolXiu);
    if (lobbyTxOnlineEl) lobbyTxOnlineEl.textContent = String(tx.playersTai + tx.playersXiu > 0 ? Math.min(999, Math.floor((tx.playersTai + tx.playersXiu) / 5)) : 584);
    if (lobbyF35PoolEl) lobbyF35PoolEl.textContent = fmtNum(145000000 + Math.floor(game.totalBetPool * 1.4));

    const myBetHtml = (bet, side) => {
      const confirmed = bet > 0 ? `<span class="tx-mybet-confirmed">${fmtNum(bet)}</span>` : '';
      const showPending = tx.phase === 'betting' && tx.selectedSide === side && tx.pendingAmount > 0;
      const pending = showPending ? `<span class="tx-mybet-pending">${bet > 0 ? '+' : ''}${fmtNum(tx.pendingAmount)}</span>` : '';
      return confirmed + pending;
    };
    txTaiMyBetEl.innerHTML = myBetHtml(tx.betTai, 'tai');
    txXiuMyBetEl.innerHTML = myBetHtml(tx.betXiu, 'xiu');
    txSideTaiEl.classList.toggle('selected', tx.selectedSide === 'tai');
    txSideXiuEl.classList.toggle('selected', tx.selectedSide === 'xiu');
    txPickTaiBtn.textContent = tx.selectedSide === 'tai' ? '✓ ĐÃ CHỌN' : 'ĐẶT CƯỢC';
    txPickXiuBtn.textContent = tx.selectedSide === 'xiu' ? '✓ ĐÃ CHỌN' : 'ĐẶT CƯỢC';
    txSelectedSideLabelEl.textContent = tx.selectedSide === 'tai' ? 'TÀI' : (tx.selectedSide === 'xiu' ? 'XỈU' : 'Chưa chọn cửa');
    txPendingAmountEl.textContent = fmtNum(tx.pendingAmount);

    const locked = txIsLocked();
    const txConfirmBtnEl = document.getElementById('tx-btn-confirm');
    const txAllInBtnEl = document.getElementById('tx-btn-allin');
    if (txConfirmBtnEl) {
      txConfirmBtnEl.disabled = locked || tx.phase !== 'betting';
      txConfirmBtnEl.textContent = locked ? `KHÓA CƯỢC (${tx.secondsLeft}s)` : 'ĐẶT CƯỢC';
      txConfirmBtnEl.style.opacity = locked ? '0.55' : '';
    }
    if (txAllInBtnEl) txAllInBtnEl.disabled = locked || tx.phase !== 'betting';
    txPickTaiBtn.disabled = locked || tx.phase !== 'betting';
    txPickXiuBtn.disabled = locked || tx.phase !== 'betting';
    document.querySelectorAll('.tx-chip').forEach(b => { b.disabled = locked || tx.phase !== 'betting'; });

    if (tx.phase === 'betting') {
      txTimerEl.classList.remove('hidden');
      txDiceGroupEl.classList.add('hidden');
      txLidEl.classList.add('hidden');
      txTimerEl.textContent = String(tx.secondsLeft).padStart(2, '0');
      txTimerEl.style.color = locked ? '#fb7185' : '';
      txTimerEl.style.textShadow = locked ? '0 0 12px rgba(244,63,94,0.8)' : '';
      fmStatusPill.textContent = locked ? `🔒${tx.secondsLeft}` : String(tx.secondsLeft);
      fmStatusPill.classList.remove('is-tai', 'is-xiu');
    } else {
      txTimerEl.style.color = '';
      txTimerEl.style.textShadow = '';
    }
  }

  txBtnHand.addEventListener('click', () => {
    tx.moBat = !tx.moBat;
    svgHandOn.classList.toggle('hidden', !tx.moBat);
    svgHandOff.classList.toggle('hidden', tx.moBat);
    txBtnHand.classList.toggle('off', !tx.moBat);
  });

  let lidState = { dragging: false, x: 0, y: 0, startX: 0, startY: 0, vx: 0, vy: 0, lastT: 0 };
  txLidEl.addEventListener('pointerdown', e => {
    if (tx.phase !== 'result' || tx.revealed) return;
    lidState.dragging = true;
    lidState.startX = e.clientX - lidState.x;
    lidState.startY = e.clientY - lidState.y;
    lidState.lastT = performance.now();
    txLidEl.style.transition = 'none';
    txLidEl.setPointerCapture(e.pointerId);
  });
  txLidEl.addEventListener('pointermove', e => {
    if (!lidState.dragging) return;
    const now = performance.now(), dt = Math.max(8, now - lidState.lastT);
    const nx = e.clientX - lidState.startX, ny = e.clientY - lidState.startY;
    lidState.vx = ((nx - lidState.x) / dt) * 1000;
    lidState.vy = ((ny - lidState.y) / dt) * 1000;
    lidState.x = nx; lidState.y = ny; lidState.lastT = now;
    txLidEl.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
  });
  txLidEl.addEventListener('pointerup', e => {
    if (!lidState.dragging) return;
    lidState.dragging = false;
    try { txLidEl.releasePointerCapture(e.pointerId); } catch (_) {}
    const projX = lidState.x + (lidState.vx / 1000) * 99;
    const projY = lidState.y + (lidState.vy / 1000) * 99;
    if (Math.hypot(projX, projY) > 68) {
      txLidEl.style.transition = 'transform 260ms ease, opacity 220ms ease';
      txLidEl.style.transform = `translate3d(${projX * 1.4}px, ${projY * 1.4}px, 0)`;
      txLidEl.style.opacity = '0';
      setTimeout(() => { txLidEl.classList.add('hidden'); txLidEl.style.opacity = '1'; }, 220);
      revealTaiXiuResult();
    } else {
      lidState.x = 0; lidState.y = 0;
      txLidEl.style.transition = 'transform 320ms ease';
      txLidEl.style.transform = 'translate3d(0, 0, 0)';
    }
  });

  document.querySelectorAll('.tx-die-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.die);
      tx.visibleDiceLines[idx] = !tx.visibleDiceLines[idx];
      btn.classList.toggle('active', tx.visibleDiceLines[idx]);
      drawTxCharts();
    });
  });

  txPickTaiBtn.addEventListener('click', () => {
    if (txIsLocked()) return showToast('Đã khóa cược (5 giây cuối)!', 'error');
    tx.selectedSide = tx.selectedSide === 'tai' ? null : 'tai';
    renderTxUI();
  });
  txPickXiuBtn.addEventListener('click', () => {
    if (txIsLocked()) return showToast('Đã khóa cược (5 giây cuối)!', 'error');
    tx.selectedSide = tx.selectedSide === 'xiu' ? null : 'xiu';
    renderTxUI();
  });
  document.querySelectorAll('.tx-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      if (tx.phase !== 'betting' || txIsLocked()) return showToast('Đã khóa cược (5 giây cuối)!', 'error');
      if (!tx.selectedSide) tx.selectedSide = 'tai';
      tx.pendingAmount += Number(btn.dataset.val);
      playTone(540, 0.04, 'sine', 0.05);
      renderTxUI();
    });
  });
  document.getElementById('tx-btn-allin').addEventListener('click', () => {
    if (tx.phase !== 'betting' || txIsLocked()) return showToast('Đã khóa cược (5 giây cuối)!', 'error');
    if (!tx.selectedSide) tx.selectedSide = 'tai';
    tx.pendingAmount = userState.balance;
    renderTxUI();
  });
  document.getElementById('tx-btn-cancel').addEventListener('click', () => { tx.pendingAmount = 0; renderTxUI(); });
  document.getElementById('tx-btn-confirm').addEventListener('click', () => {
    if (tx.phase !== 'betting') return showToast('Hết thời gian đặt cược Tài Xỉu!', 'error');
    if (txIsLocked()) return showToast('Đã khóa cược trong 5 giây cuối!', 'error');
    if (!tx.selectedSide) return showToast('Hãy chọn cửa TÀI hoặc XỈU!', 'error');
    if (tx.pendingAmount < 1000) return showToast('Tiền cược tối thiểu 1,000!', 'error');
    if (userState.balance < tx.pendingAmount) return showToast('Không đủ số dư!', 'error');
    const betAmt = tx.pendingAmount;
    const betSide = tx.selectedSide;
    const betRound = tx.roundId;
    userState.balance -= betAmt;
    userState.totalBets += 1;
    const isTai = betSide === 'tai';
    const txBetPromise = secActive() ? secPlaceBet('taixiu', betAmt, betRound, betSide).then(res => {
      if (res && !res.ok) {
        showToast(res.error || 'Không đặt cược Tài Xỉu được!', 'error');
        return null;
      }
      return res;
    }) : null;
    tx.myBets.push({ side: betSide, start: isTai ? tx.poolTai : tx.poolXiu, amt: betAmt, betPromise: txBetPromise, settled: false });
    if (isTai) {
      tx.betTai += betAmt;
      tx.realTai += betAmt;
      tx.realPlayersTai += 1;
      tx.poolTai = (tx.baseTai || tx.poolTai) + tx.realTai;
      tx.playersTai = (tx.basePlayersTai || tx.playersTai) + tx.realPlayersTai;
    } else {
      tx.betXiu += betAmt;
      tx.realXiu += betAmt;
      tx.realPlayersXiu += 1;
      tx.poolXiu = (tx.baseXiu || tx.poolXiu) + tx.realXiu;
      tx.playersXiu = (tx.basePlayersXiu || tx.playersXiu) + tx.realPlayersXiu;
    }
    if (SYNC.isConfigured) {
      SYNC.broadcastTxBet(betRound, betSide, betAmt);
      if (typeof SYNC.recordTxRoundBet === 'function') {
        SYNC.recordTxRoundBet(betRound, currentUsername || 'Khách', betSide, betAmt).then(pool => {
          if (pool && pool.roundId === tx.roundId) {
            tx.realTai = Math.max(tx.realTai, pool.totalTai);
            tx.realXiu = Math.max(tx.realXiu, pool.totalXiu);
            tx.realPlayersTai = Math.max(tx.realPlayersTai, pool.countTai);
            tx.realPlayersXiu = Math.max(tx.realPlayersXiu, pool.countXiu);
            if (tx.baseTai || tx.baseXiu) {
              tx.poolTai = tx.baseTai + tx.realTai;
              tx.poolXiu = tx.baseXiu + tx.realXiu;
              tx.playersTai = tx.basePlayersTai + tx.realPlayersTai;
              tx.playersXiu = tx.basePlayersXiu + tx.realPlayersXiu;
              renderTxUI();
            }
          }
        });
      }
    }
    tx.pendingAmount = 0;
    syncBalanceAndStats();
    playTone(620, 0.06, 'triangle', 0.08);
    renderTxUI();
  });

  document.getElementById('tx-btn-history').addEventListener('click', () => {
    txHistoryModalEl.classList.toggle('hidden');
    if (!txHistoryModalEl.classList.contains('hidden')) drawTxCharts();
  });
  document.getElementById('tx-close-history').addEventListener('click', () => txHistoryModalEl.classList.add('hidden'));

  const txNotifyStack = document.createElement('div');
  txNotifyStack.className = 'tx-notify-stack';
  document.body.appendChild(txNotifyStack);

  function showTxNotify({ type, title, amount, lines = [] }) {
    const card = document.createElement('div');
    card.className = `tx-notify ${type}`;
    card.innerHTML = `<div class="tx-notify-title">${title}</div>${amount ? `<div class="tx-notify-amount">${amount}</div>` : ''}${lines.map(l => `<div class="tx-notify-line">${l}</div>`).join('')}`;
    const close = () => { if (!card.isConnected) return; card.classList.add('leaving'); setTimeout(() => card.remove(), 260); };
    card.addEventListener('click', close);
    txNotifyStack.appendChild(card);
    setTimeout(close, 5000);
  }

  function balanceTxPools() {
    const matched = Math.min(tx.poolTai, tx.poolXiu);
    const excessTai = tx.poolTai - matched, excessXiu = tx.poolXiu - matched;
    const refundFor = (side, poolEnd, excess, total) => {
      if (excess <= 0) return 0;
      let r = 0;
      const cap = poolEnd - excess;
      tx.myBets.forEach(bt => {
        if (bt.side !== side) return;
        const btRefund = Math.max(0, bt.start + bt.amt - Math.max(bt.start, cap));
        if (btRefund > 0) {
          const clamped = Math.min(btRefund, bt.amt);
          r += clamped;
          bt.refunded = (bt.refunded || 0) + clamped;
          if (bt.refunded >= bt.amt) bt.settled = true;
          if (bt.betPromise) {
            bt.betPromise = bt.betPromise.then(res => {
              if (!res || !res.betId) return res;
              return secRefundTxBet(res.betId, clamped).then(() => res);
            });
          }
        }
      });
      return Math.min(r, total);
    };
    const refundTai = refundFor('tai', tx.poolTai, excessTai, tx.betTai);
    const refundXiu = refundFor('xiu', tx.poolXiu, excessXiu, tx.betXiu);
    tx.poolTai = matched; tx.poolXiu = matched;
    const refund = refundTai + refundXiu;
    if (refund > 0) {
      tx.betTai -= refundTai; tx.betXiu -= refundXiu;
      userState.balance += refund;
      syncBalanceAndStats(secActive());
      if (txIsActive()) playRefundSound();
      showTxNotify({ type: 'refund', title: 'Hoàn tiền cân cửa', amount: `+${fmtNum(refund)}` });
    }
  }

  function revealTaiXiuResult() {
    if (tx.revealed) return;
    tx.revealed = true;
    const [d1, d2, d3] = tx.dice, sum = d1 + d2 + d3, res = sum >= 11 ? 'tai' : 'xiu';
    txSideTaiEl.classList.toggle('winner', res === 'tai');
    txSideXiuEl.classList.toggle('winner', res === 'xiu');
    txResultTextEl.textContent = `${res === 'tai' ? 'TÀI' : 'XỈU'} • ${sum} điểm (${d1}-${d2}-${d3})`;
    fmStatusPill.textContent = res === 'tai' ? 'TÀI' : 'XỈU';
    fmStatusPill.classList.remove('is-tai', 'is-xiu');
    fmStatusPill.classList.add(res === 'tai' ? 'is-tai' : 'is-xiu');

    const stake = res === 'tai' ? tx.betTai : tx.betXiu;
    // Chốt từng tay cược Tài Xỉu lên server để server tự đối chiếu xúc xắc & lưu balance thật
    tx.myBets.forEach(bt => {
      if (bt.settled || !bt.betPromise) return;
      bt.settled = true;
      const won = bt.side === res;
      secSettleBet(bt.betPromise, won ? 'won' : 'lost', won ? TX_PAYOUT : 0);
    });
    if (stake > 0) {
      const winTotal = Math.round(stake * TX_PAYOUT);
      userState.balance += winTotal;
      syncBalanceAndStats(secActive());
      playCashoutSound(winTotal);
      showTxNotify({ type: 'win', title: `THẮNG • ${res === 'tai' ? 'TÀI' : 'XỈU'} ${sum}`, amount: `+${fmtNum(winTotal)}`, lines: [`Tiền cược ${fmtNum(stake)} • Lãi ${fmtNum(winTotal - stake)}`] });
    }
    tx.history.unshift({ round: tx.roundId, dice: [d1, d2, d3], sum, res });
    if (tx.history.length > 30) tx.history.pop();
    renderTxHistory();
  }

  function rollTaiXiu() {
    balanceTxPools();
    renderTxUI();
    if (txIsActive()) playDiceRollSound(1.0);
    tx.phase = 'result'; tx.revealed = false; tx.secondsLeft = TX_RESULT_SECONDS;
    txTimerEl.classList.add('hidden');
    txDiceGroupEl.classList.remove('hidden'); txDiceGroupEl.classList.add('rolling');
    txResultTextEl.textContent = 'Đang lắc...';
    const animIv = setInterval(() => {
      txDiceGroupEl.innerHTML = createDiceSvg(1 + Math.floor(Math.random() * 6)) + createDiceSvg(1 + Math.floor(Math.random() * 6)) + createDiceSvg(1 + Math.floor(Math.random() * 6));
    }, 100);
    setTimeout(() => {
      clearInterval(animIv);
      txDiceGroupEl.classList.remove('rolling');
      if (txIsActive()) playDiceLandSound();
      tx.dice = (SYNC.isConfigured && SYNC.state && SYNC.state.ready) ? SYNC.getTxDiceForRound(tx.roundId) : [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
      txDiceGroupEl.innerHTML = createDiceSvg(tx.dice[0]) + createDiceSvg(tx.dice[1]) + createDiceSvg(tx.dice[2]);
      if (tx.moBat) {
        lidState.x = 0; lidState.y = 0;
        txLidEl.style.transition = 'none'; txLidEl.style.transform = 'translate3d(0, 0, 0)'; txLidEl.style.opacity = '1';
        txLidEl.classList.remove('hidden');
        txResultTextEl.textContent = 'Kéo bát để mở!';
      } else revealTaiXiuResult();
    }, 1000);
  }

  function applyTxSyncedPool(pool) {
    if (!pool || pool.roundId !== tx.roundId) return;
    tx.realTai = Math.max(0, Number(pool.totalTai) || 0);
    tx.realXiu = Math.max(0, Number(pool.totalXiu) || 0);
    tx.realPlayersTai = Math.max(0, Number(pool.countTai) || 0);
    tx.realPlayersXiu = Math.max(0, Number(pool.countXiu) || 0);
    if (tx.baseTai || tx.baseXiu) {
      tx.poolTai = tx.baseTai + tx.realTai;
      tx.poolXiu = tx.baseXiu + tx.realXiu;
      tx.playersTai = tx.basePlayersTai + tx.realPlayersTai;
      tx.playersXiu = tx.basePlayersXiu + tx.realPlayersXiu;
    }
    renderTxUI();
  }

  function refreshTxRoundPool(roundId) {
    if (!SYNC.isConfigured || typeof SYNC.getTxRoundPool !== 'function') return;
    tx.lastPoolSyncAt = Date.now();
    SYNC.getTxRoundPool(roundId).then(pool => {
      if (pool) applyTxSyncedPool(pool);
    });
  }

  function startNewTxRound() {
    tx.roundId += 1; tx.phase = 'betting'; tx.revealed = false; tx.secondsLeft = TX_BET_SECONDS;
    tx.betTai = 0; tx.betXiu = 0; tx.myBets = [];
    tx.realTai = 0; tx.realXiu = 0; tx.realPlayersTai = 0; tx.realPlayersXiu = 0;
    tx.lastPoolSyncAt = 0;
    if (SYNC.isConfigured && SYNC.state && SYNC.state.ready && typeof SYNC.getTxBasePool === 'function') {
      const bp = SYNC.getTxBasePool(tx.roundId, TX_BET_SECONDS);
      tx.baseTai = bp.baseTai; tx.baseXiu = bp.baseXiu;
      tx.basePlayersTai = bp.playersTai; tx.basePlayersXiu = bp.playersXiu;
      tx.poolTai = bp.baseTai; tx.poolXiu = bp.baseXiu;
      tx.playersTai = bp.playersTai; tx.playersXiu = bp.playersXiu;
    } else {
      tx.baseTai = 0; tx.baseXiu = 0; tx.basePlayersTai = 0; tx.basePlayersXiu = 0;
      tx.poolTai = 15000000 + Math.floor(Math.random() * 45000000);
      tx.poolXiu = 15000000 + Math.floor(Math.random() * 45000000);
      tx.playersTai = 180 + Math.floor(Math.random() * 220);
      tx.playersXiu = 180 + Math.floor(Math.random() * 220);
    }
    txSideTaiEl.classList.remove('winner'); txSideXiuEl.classList.remove('winner');
    txLidEl.classList.add('hidden'); txResultTextEl.textContent = '';
    renderTxUI();
  }

  setInterval(() => {
    if (SYNC.isConfigured && SYNC.state && SYNC.state.ready) {
      const s = SYNC.getCurrentTxState();
      if (s.roundId !== tx.roundId) {
        tx.roundId = s.roundId - 1;
        startNewTxRound();
        tx.roundId = s.roundId;
        tx.history = SYNC.getTxHistory(s.roundId, 30);
        renderTxHistory();
      }
      if (s.phase === 'betting') {
        tx.phase = 'betting';
        tx.secondsLeft = s.secondsLeft;
        if (typeof SYNC.getTxBasePool === 'function') {
          const bp = SYNC.getTxBasePool(tx.roundId, s.secondsLeft);
          tx.baseTai = bp.baseTai; tx.baseXiu = bp.baseXiu;
          tx.basePlayersTai = bp.playersTai; tx.basePlayersXiu = bp.playersXiu;
          tx.poolTai = bp.baseTai + tx.realTai;
          tx.poolXiu = bp.baseXiu + tx.realXiu;
          tx.playersTai = bp.playersTai + tx.realPlayersTai;
          tx.playersXiu = bp.playersXiu + tx.realPlayersXiu;
        }
        // Đồng bộ tổng tiền cược thật từ Supabase khi mới vào phiên, định kỳ 2.5s và đúng lúc khóa cược 5s cuối
        const now = Date.now();
        if (!tx.lastPoolSyncAt || now - tx.lastPoolSyncAt > 2500 || s.secondsLeft === TX_LOCK_SECONDS) {
          refreshTxRoundPool(tx.roundId);
        }
        renderTxUI();
      } else {
        tx.secondsLeft = s.secondsLeft;
        if (tx.phase !== 'result') {
          rollTaiXiu();
        }
        if (tx.secondsLeft <= 1 && !tx.revealed) {
          txLidEl.classList.add('hidden');
          revealTaiXiuResult();
        }
      }
    } else {
      if (tx.phase === 'betting') {
        tx.secondsLeft -= 1;
        tx.poolTai += Math.floor(Math.random() * 28000000);
        tx.poolXiu += Math.floor(Math.random() * 28000000);
        tx.playersTai += Math.floor(Math.random() * 65);
        tx.playersXiu += Math.floor(Math.random() * 65);
        if (tx.secondsLeft <= 0) rollTaiXiu();
        else renderTxUI();
      } else {
        tx.secondsLeft -= 1;
        if (tx.secondsLeft <= 1 && !tx.revealed) { txLidEl.classList.add('hidden'); revealTaiXiuResult(); }
        if (tx.secondsLeft <= 0) startNewTxRound();
      }
    }
    if (lobbyF35OnlineEl) lobbyF35OnlineEl.textContent = String(182 + Math.floor(Math.random() * 28));
  }, 1000);

  // Tài Xỉu Chat
  const txChatMessagesEl = document.getElementById('tx-chat-messages');
  const txChatFormEl = document.getElementById('tx-chat-form');
  const txChatInputEl = document.getElementById('tx-chat-input');
  const txOnlineEl = document.getElementById('tx-online-count');

  function txChatAppend(user, text, isReal = false) {
    const div = document.createElement('div');
    div.className = 'tx-chat-msg';
    div.innerHTML = `<span class="tx-chat-user ${isReal ? 'real' : ''}">${escapeHtml(user)}:</span><span>${escapeHtml(text)}</span>`;
    txChatMessagesEl.appendChild(div);
    while (txChatMessagesEl.children.length > 40) txChatMessagesEl.removeChild(txChatMessagesEl.firstChild);
    txChatMessagesEl.scrollTop = txChatMessagesEl.scrollHeight;
  }

  let lastTxBotBucket = Math.floor(getSyncedNowMs() / BOT_INTERVAL_MS);
  for (let b = lastTxBotBucket - 5; b <= lastTxBotBucket; b++) {
    const m = getBotMsgDeterministic('taixiu', b);
    if (m) txChatAppend(m.name, m.text, false);
  }
  setInterval(() => {
    const bucket = Math.floor(getSyncedNowMs() / BOT_INTERVAL_MS);
    if (bucket > lastTxBotBucket) {
      lastTxBotBucket = bucket;
      if (txPopup.classList.contains('hidden')) return;
      const m = getBotMsgDeterministic('taixiu', bucket);
      if (m) txChatAppend(m.name, m.text, false);
    }
  }, 500);
  txChatFormEl.addEventListener('submit', e => {
    e.preventDefault();
    const txt = txChatInputEl.value.trim();
    if (!txt) return;
    const sender = currentUsername || 'Bạn';
    if (SYNC.isConfigured) {
      SYNC.sendChat('taixiu', sender, txt);
    } else {
      txChatAppend(sender, txt, true);
    }
    txChatInputEl.value = '';
  });
  let txOnline = 1180 + Math.floor(Math.random() * 160);
  txOnlineEl.textContent = fmtNum(txOnline);
  setInterval(() => {
    txOnline = Math.max(1050, Math.min(1500, txOnline + Math.floor(Math.random() * 25) - 12));
    txOnlineEl.textContent = fmtNum(txOnline);
  }, 3500);

  renderTxHistory();
  renderTxUI();

  // ==================== SOCCER STRIKER (TIỀN ĐẠO ĐÁ BÓNG) ====================
  const strikerScreen = document.getElementById('striker-screen');
  const strikerCanvas = document.getElementById('striker-canvas');
  const sCtx = strikerCanvas.getContext('2d');
  const strikerLadderRowsEl = document.getElementById('striker-ladder-rows');
  const strikerPromptEl = document.getElementById('striker-prompt');
  const strikerArrowsEl = document.getElementById('striker-arrows');
  const strikerBetControlsEl = document.getElementById('striker-bet-controls');
  const strikerBetDisplayEl = document.getElementById('striker-bet-display');
  const strikerFootBetEl = document.getElementById('striker-foot-bet');
  const strikerFootWinEl = document.getElementById('striker-foot-win');
  const strikerCashLandBtn = document.getElementById('striker-cashout-land');
  const strikerCashPortBtn = document.getElementById('striker-cashout-port');
  const strikerCashValLandEl = document.getElementById('striker-cashout-val-land');
  const strikerCashValPortEl = document.getElementById('striker-cashout-val-port');
  const strikerBannerEl = document.getElementById('striker-banner');
  const strikerBannerTextEl = document.getElementById('striker-banner-text');
  const strikerBannerSubEl = document.getElementById('striker-banner-sub');
  const strikerWinOverlayEl = document.getElementById('striker-win-overlay');
  const strikerWinLabelEl = document.getElementById('striker-win-label');
  const strikerWinAmountEl = document.getElementById('striker-win-amount');
  const strikerToastEl = document.getElementById('striker-toast');
  const strikerRulesModal = document.getElementById('striker-rules-modal');
  const strikerModeBtns = document.querySelectorAll('.striker-mode-btn');
  const strikerArrowBtns = document.querySelectorAll('.striker-arrow-btn');

  // Exact multipliers grounded from uploaded gameplay video & screenshots
  const STRIKER_MODES = {
    amateur: {
      name: (GCFG.striker && GCFG.striker.amateur && GCFG.striker.amateur.name) || 'NGHIỆP DƯ',
      mults: (GCFG.striker && GCFG.striker.amateur && Array.isArray(GCFG.striker.amateur.mults) ? GCFG.striker.amateur.mults : [1.2, 1.6, 2.2, 3.5, 5.8, 10.5, 21.1, 47.5, 117.0]),
      saveChance: (GCFG.striker && GCFG.striker.amateur && typeof GCFG.striker.amateur.saveChance === 'number' ? GCFG.striker.amateur.saveChance : 0.25),
      kit: { jersey: '#16a34a', shade: '#14532d', trim: '#86efac', shorts: '#15803d', glove: '#facc15' }
    },
    club: {
      name: (GCFG.striker && GCFG.striker.club && GCFG.striker.club.name) || 'CÂU LẠC BỘ',
      mults: (GCFG.striker && GCFG.striker.club && Array.isArray(GCFG.striker.club.mults) ? GCFG.striker.club.mults : [1.3, 2.1, 3.5, 6.4, 12.6, 28.2, 71.2, 204.0, 662.0]),
      saveChance: (GCFG.striker && GCFG.striker.club && typeof GCFG.striker.club.saveChance === 'number' ? GCFG.striker.club.saveChance : 0.34),
      kit: { jersey: '#f59e0b', shade: '#92400e', trim: '#fef08a', shorts: '#d97706', glove: '#fde047' }
    },
    premier: {
      name: (GCFG.striker && GCFG.striker.pro && GCFG.striker.pro.name) || 'NGOẠI HẠNG',
      mults: (GCFG.striker && GCFG.striker.pro && Array.isArray(GCFG.striker.pro.mults) ? GCFG.striker.pro.mults : [1.7, 3.5, 7.6, 19.3, 55.5, 184.0, 725.0, 3700.0, 24200.0]),
      saveChance: (GCFG.striker && GCFG.striker.pro && typeof GCFG.striker.pro.saveChance === 'number' ? GCFG.striker.pro.saveChance : 0.46),
      kit: { jersey: '#dc2626', shade: '#7f1d1d', trim: '#fca5a5', shorts: '#b91c1c', glove: '#fef08a' }
    }
  };

  const STRIKER_BETS = [5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000, 5000000, 10000000, 20000000];

  const striker = {
    mode: 'amateur',
    betIdx: 3, // 50,000 (tối thiểu 5,000)
    bet: 50000,
    phase: 'idle', // idle | aiming | kicking | celebrating
    step: 0, // 0..9 goals scored
    lastWin: 0,
    rafId: 0,
    isActive: false,
    toastTimer: 0,
    bannerTimer: 0,
    gk: { dive: 0, targetDive: 0, pose: 'idle', flash: 0 }, // -1 left, 0 center, +1 right
    ball: { active: false, t: 0, startX: 0, startY: 0, endX: 0, endY: 0, spin: 0, result: 'goal', dir: 1, visible: true, trail: [] },
    netRipple: { power: 0, x: 0.5, y: 0.5 },
    particles: [],
    fireworks: [],
    crowdCache: null,
    crowdKey: ''
  };

  function showStrikerToast(msg, type = '') {
    strikerToastEl.textContent = msg;
    strikerToastEl.className = `stage-toast ${type}`;
    strikerToastEl.classList.remove('hidden');
    clearTimeout(striker.toastTimer);
    striker.toastTimer = setTimeout(() => strikerToastEl.classList.add('hidden'), 2300);
  }

  function showStrikerBanner(text, sub = '', isSaved = false, duration = 1150) {
    strikerBannerTextEl.textContent = text;
    strikerBannerSubEl.textContent = sub;
    strikerBannerEl.classList.toggle('is-saved', isSaved);
    strikerBannerEl.classList.remove('hidden');
    strikerBannerEl.style.animation = 'none';
    void strikerBannerEl.offsetWidth;
    strikerBannerEl.style.animation = '';
    clearTimeout(striker.bannerTimer);
    striker.bannerTimer = setTimeout(() => strikerBannerEl.classList.add('hidden'), duration);
  }

  function playKickSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    g.gain.setValueAtTime(0.65, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g); g.connect(dest);
    osc.start(now); osc.stop(now + 0.18);
  }

  function playGoalCheerSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;
    // Stadium roar noise
    const dur = 0.9;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const env = Math.sin(Math.min(1, i / (ctx.sampleRate * 0.12)) * Math.PI * 0.5) * Math.exp(-Math.max(0, i - ctx.sampleRate * 0.2) / (ctx.sampleRate * 0.35));
      d[i] = (Math.random() * 2 - 1) * env * 0.35;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(880, now);
    bp.Q.value = 0.8;
    noise.connect(bp); bp.connect(dest);
    noise.start(now);
    // Victory chime
    playBell(ctx, 523.25, now, 0.14, 0.45);
    playBell(ctx, 659.25, now + 0.08, 0.16, 0.55);
    playBell(ctx, 783.99, now + 0.16, 0.18, 0.75);
  }

  function playSaveSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.32);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc.connect(g); g.connect(dest);
    osc.start(now); osc.stop(now + 0.38);
  }

  function playFireworkPop() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dest = masterComp || ctx.destination;
    const len = Math.floor(ctx.sampleRate * 0.18);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.04));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1200 + Math.random() * 1400;
    const g = ctx.createGain();
    g.gain.value = 0.18;
    src.connect(hp); hp.connect(g); g.connect(dest);
    src.start(now);
  }

  function currentCashoutValue() {
    if (striker.step <= 0) return 0;
    const mult = STRIKER_MODES[striker.mode].mults[striker.step - 1];
    return Math.round(striker.bet * mult);
  }

  function renderStrikerLadder() {
    const modeObj = STRIKER_MODES[striker.mode];
    const rows = [];
    for (let s = 9; s >= 1; s--) {
      const val = Math.round(striker.bet * modeObj.mults[s - 1]);
      const isJackpot = s === 9;
      const isCleared = striker.step >= s;
      const isCurrent = striker.phase !== 'idle' && striker.phase !== 'celebrating' && striker.step + 1 === s;
      rows.push(`
        <div class="ladder-row ${isJackpot ? 'is-jackpot' : ''} ${isCleared ? 'is-cleared' : ''} ${isCurrent ? 'is-current' : ''}">
          <span class="l-step">${s}${isCleared ? ' ✓' : ''}</span>
          <span class="l-val">${fmtNum(val)}</span>
        </div>
      `);
    }
    strikerLadderRowsEl.innerHTML = rows.join('');
  }

  function renderStrikerUI() {
    strikerScreen.classList.remove('mode-amateur', 'mode-club', 'mode-premier');
    strikerScreen.classList.add(`mode-${striker.mode}`);
    strikerScreen.dataset.phase = striker.phase;

    strikerModeBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === striker.mode);
      btn.disabled = striker.phase !== 'idle';
    });

    strikerBetDisplayEl.textContent = fmtNum(striker.bet);
    strikerFootBetEl.textContent = fmtNum(striker.bet);
    strikerFootWinEl.textContent = fmtNum(striker.lastWin);

    const isIdle = striker.phase === 'idle';
    strikerBetControlsEl.classList.toggle('hidden', !isIdle);
    strikerArrowsEl.classList.toggle('hidden', striker.phase !== 'aiming');
    strikerArrowBtns.forEach(b => { b.disabled = striker.phase !== 'aiming'; });

    const showCashout = !isIdle;
    strikerCashLandBtn.classList.toggle('hidden', !showCashout);
    strikerCashPortBtn.classList.toggle('hidden', !showCashout);

    const cashVal = currentCashoutValue();
    const canCashout = striker.phase === 'aiming' && striker.step >= 1;
    strikerCashLandBtn.disabled = !canCashout;
    strikerCashPortBtn.disabled = !canCashout;
    strikerCashValLandEl.textContent = cashVal > 0 ? fmtNum(cashVal) : '';
    strikerCashValPortEl.textContent = cashVal > 0 ? fmtNum(cashVal) : '';

    if (isIdle) {
      strikerPromptEl.innerHTML = 'Hãy thử tính năng <span class="prompt-club">CÂU LẠC BỘ</span> hoặc <span class="prompt-prem">NGOẠI HẠNG</span> để nhận giải <span class="prompt-jackpot">ĐỘC ĐẮC</span> lớn hơn!';
    } else if (striker.phase === 'aiming' || striker.phase === 'kicking') {
      const rem = 9 - striker.step;
      strikerPromptEl.innerHTML = `Ghi bàn <span class="prompt-count">${rem}</span> lần để chiến thắng GIẢI <span class="prompt-jackpot">ĐỘC ĐẮC !</span>`;
    } else {
      strikerPromptEl.innerHTML = '';
    }

    renderStrikerLadder();
  }

  function spawnFireworks(count = 5) {
    const w = strikerCanvas.clientWidth || 800;
    const h = strikerCanvas.clientHeight || 500;
    const palette = ['#fde047', '#4ade80', '#f97316', '#f43f5e', '#38bdf8', '#e879f9'];
    for (let f = 0; f < count; f++) {
      const delay = f * 180;
      setTimeout(() => {
        if (!striker.isActive) return;
        playFireworkPop();
        const cx = w * (0.2 + Math.random() * 0.6);
        const cy = h * (0.14 + Math.random() * 0.34);
        const color = palette[Math.floor(Math.random() * palette.length)];
        for (let i = 0; i < 36; i++) {
          const ang = (Math.PI * 2 * i) / 36 + (Math.random() - 0.5) * 0.14;
          const spd = 1.6 + Math.random() * 4.2;
          striker.fireworks.push({
            x: cx, y: cy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
            life: 1, decay: 0.014 + Math.random() * 0.012, size: 2 + Math.random() * 2.5, color
          });
        }
      }, delay);
    }
  }

  function strikerCelebratePayout(amount, labelText) {
    striker.phase = 'celebrating';
    striker.lastWin = amount;
    userState.balance += amount;
    const mult = amount / striker.bet;
    if (mult > userState.bestMult) userState.bestMult = mult;
    if (striker.betPromise) {
      const bp = striker.betPromise;
      striker.betPromise = null;
      secSettleBet(bp, 'won', Number(mult.toFixed(4)));
    }
    syncBalanceAndStats(secActive());
    renderStrikerUI();
    playCashoutSound(amount);
    spawnFireworks(labelText === 'ĐỘC ĐẮC!' ? 8 : 4);

    strikerWinLabelEl.textContent = labelText;
    strikerWinAmountEl.textContent = fmtNum(amount);
    strikerWinOverlayEl.classList.remove('hidden');

    setTimeout(() => {
      strikerWinOverlayEl.classList.add('hidden');
      striker.phase = 'idle';
      striker.step = 0;
      striker.ball.visible = true;
      striker.ball.active = false;
      striker.ball.trail = [];
      striker.gk.dive = 0;
      striker.gk.targetDive = 0;
      striker.gk.pose = 'idle';
      renderStrikerUI();
    }, labelText === 'ĐỘC ĐẮC!' ? 3200 : 2100);
  }

  function startStrikerRound() {
    if (striker.phase !== 'idle') return;
    if (userState.balance < striker.bet) {
      showStrikerToast('Không đủ số dư! Hãy chỉnh số dư ở sảnh.', 'error');
      return;
    }
    userState.balance -= striker.bet;
    userState.totalBets += 1;
    striker.betPromise = secActive() ? secPlaceBet('striker', striker.bet, Date.now(), striker.mode || 'amateur').then(res => {
      if (res && !res.ok) {
        showStrikerToast(res.error || 'Không đặt cược được!', 'error');
        return null;
      }
      return res;
    }) : null;
    striker.step = 0;
    striker.lastWin = 0;
    striker.phase = 'aiming';
    striker.gk.dive = 0;
    striker.gk.targetDive = 0;
    striker.gk.pose = 'idle';
    striker.ball.visible = true;
    striker.ball.active = false;
    striker.ball.trail = [];
    syncBalanceAndStats();
    playTone(540, 0.08, 'triangle', 0.08);
    renderStrikerUI();
  }

  function getStrikerLayout() {
    const w = strikerCanvas.clientWidth || 800;
    const h = strikerCanvas.clientHeight || 500;
    const isPort = h > w * 0.92 || w < 720;
    const horizonY = isPort ? h * 0.56 : h * 0.42;
    const goalCx = isPort ? w * 0.50 : w * 0.63;
    const goalW = isPort ? Math.min(w * 0.72, 340) : Math.min(w * 0.42, 420);
    const goalH = goalW * (isPort ? 0.36 : 0.34);
    const goalTop = horizonY - goalH * 0.78;
    const goalBot = goalTop + goalH;
    const ballX = goalCx;
    const ballY = isPort ? h * 0.76 : h * 0.80;
    return { w, h, isPort, horizonY, goalCx, goalW, goalH, goalTop, goalBot, ballX, ballY };
  }

  function shootStriker(dirIdx) {
    if (striker.phase !== 'aiming') return;
    striker.phase = 'kicking';
    renderStrikerUI();
    playKickSound();

    const L = getStrikerLayout();
    const modeObj = STRIKER_MODES[striker.mode];
    const isSaved = Math.random() < modeObj.saveChance;
    const dirSign = dirIdx === 0 ? -1 : (dirIdx === 2 ? 1 : 0);

    let gkDive = 0;
    if (isSaved) {
      gkDive = dirSign;
    } else {
      const others = [-1, 0, 1].filter(d => d !== dirSign);
      gkDive = others[Math.floor(Math.random() * others.length)];
    }

    const targetX = L.goalCx + dirSign * (L.goalW * (isSaved ? 0.34 : 0.38));
    const targetY = L.goalTop + L.goalH * (isSaved ? 0.46 : (dirIdx === 1 ? 0.28 : 0.42));

    striker.gk.targetDive = gkDive;
    striker.gk.pose = gkDive === 0 ? 'center' : (gkDive < 0 ? 'left' : 'right');
    striker.ball = {
      active: true,
      t: 0,
      startX: L.ballX,
      startY: L.ballY,
      endX: targetX,
      endY: targetY,
      spin: 0,
      result: isSaved ? 'saved' : 'goal',
      dir: dirIdx,
      visible: true,
      trail: []
    };
  }

  function finishKickAnimation() {
    const res = striker.ball.result;
    const L = getStrikerLayout();
    if (res === 'goal') {
      striker.step += 1;
      striker.netRipple = {
        power: 1.0,
        x: (striker.ball.endX - (L.goalCx - L.goalW / 2)) / L.goalW,
        y: (striker.ball.endY - L.goalTop) / L.goalH
      };
      for (let i = 0; i < 24; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.2 + Math.random() * 4;
        striker.particles.push({
          x: striker.ball.endX, y: striker.ball.endY,
          vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
          life: 1, size: 2 + Math.random() * 3,
          color: Math.random() < 0.5 ? '#fde047' : '#4ade80'
        });
      }
      playGoalCheerSound();

      if (striker.step >= 9) {
        const jackpot = currentCashoutValue();
        showStrikerBanner('ĐỘC ĐẮC!', `9/9 BÀN • +${fmtNum(jackpot)}`, false, 2000);
        strikerCelebratePayout(jackpot, 'ĐỘC ĐẮC!');
        return;
      }

      const nextVal = currentCashoutValue();
      showStrikerBanner('VÀO!!', `Bậc ${striker.step}/9 • ${fmtNum(nextVal)}`, false, 950);
      setTimeout(() => {
        if (striker.phase !== 'kicking') return;
        striker.phase = 'aiming';
        striker.ball.active = false;
        striker.ball.trail = [];
        striker.gk.dive = 0;
        striker.gk.targetDive = 0;
        striker.gk.pose = 'idle';
        renderStrikerUI();
      }, 950);
    } else {
      striker.gk.flash = 1;
      playSaveSound();
      if (striker.betPromise) {
        const bp = striker.betPromise;
        striker.betPromise = null;
        secSettleBet(bp, 'lost', 0);
      }
      showStrikerBanner('BẮT ĐƯỢC!', 'Chúc bạn may mắn lần sau', true, 1250);
      setTimeout(() => {
        striker.phase = 'idle';
        striker.step = 0;
        striker.ball.active = false;
        striker.ball.trail = [];
        striker.gk.dive = 0;
        striker.gk.targetDive = 0;
        striker.gk.pose = 'idle';
        renderStrikerUI();
      }, 1300);
    }
  }

  function buildCrowdCache(w, h, horizonY) {
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.floor(w));
    off.height = Math.max(1, Math.floor(horizonY + 10));
    const oc = off.getContext('2d');

    // Deep night stadium sky
    const sky = oc.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#020307');
    sky.addColorStop(0.55, '#0b1020');
    sky.addColorStop(1, '#111827');
    oc.fillStyle = sky;
    oc.fillRect(0, 0, off.width, off.height);

    // Crowd silhouette rows
    const standTop = horizonY * 0.22;
    const seatColors = ['#3b1d2e', '#6b1d2e', '#4c1d3d', '#1e293b', '#991b1b', '#e2e8f0', '#334155'];
    for (let y = standTop; y < horizonY - 12; y += 7) {
      const progress = (y - standTop) / Math.max(1, horizonY - standTop);
      oc.fillStyle = `rgba(15, 20, 34, ${0.4 + progress * 0.5})`;
      oc.fillRect(0, y, w, 6);
      for (let x = 2; x < w; x += 6 + (y % 3)) {
        if ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 > 0.25) {
          oc.fillStyle = seatColors[Math.abs(Math.floor(x * 7 + y * 13)) % seatColors.length];
          oc.globalAlpha = 0.25 + progress * 0.45;
          oc.beginPath();
          oc.arc(x, y + 3, 2.2 + progress * 1.1, 0, Math.PI * 2);
          oc.fill();
        }
      }
    }
    oc.globalAlpha = 1;

    // Dark ad boards along horizon
    const adGrad = oc.createLinearGradient(0, horizonY - 18, 0, horizonY);
    adGrad.addColorStop(0, '#020617');
    adGrad.addColorStop(1, '#0b1120');
    oc.fillStyle = adGrad;
    oc.fillRect(0, horizonY - 18, w, 18);

    // Subtle stadium floodlight cones
    const f1 = oc.createRadialGradient(w * 0.25, standTop, 8, w * 0.25, horizonY, w * 0.42);
    f1.addColorStop(0, 'rgba(254, 240, 138, 0.14)');
    f1.addColorStop(1, 'rgba(254, 240, 138, 0)');
    oc.fillStyle = f1;
    oc.fillRect(0, 0, w, horizonY);

    const f2 = oc.createRadialGradient(w * 0.78, standTop, 8, w * 0.78, horizonY, w * 0.42);
    f2.addColorStop(0, 'rgba(186, 230, 253, 0.12)');
    f2.addColorStop(1, 'rgba(186, 230, 253, 0)');
    oc.fillStyle = f2;
    oc.fillRect(0, 0, w, horizonY);

    striker.crowdCache = off;
    striker.crowdKey = `${Math.floor(w)}x${Math.floor(h)}`;
  }

  function drawSoccerBall(x, y, radius, spinAngle) {
    sCtx.save();
    sCtx.translate(x, y);
    sCtx.rotate(spinAngle);
    const bg = sCtx.createRadialGradient(-radius * 0.3, -radius * 0.3, radius * 0.1, 0, 0, radius);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.68, '#e2e8f0');
    bg.addColorStop(1, '#94a3b8');
    sCtx.fillStyle = bg;
    sCtx.beginPath();
    sCtx.arc(0, 0, radius, 0, Math.PI * 2);
    sCtx.fill();

    // Classic pentagon patches
    sCtx.fillStyle = '#0f172a';
    const drawPent = (px, py, pr) => {
      sCtx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
        const vx = px + Math.cos(a) * pr;
        const vy = py + Math.sin(a) * pr;
        if (i === 0) sCtx.moveTo(vx, vy); else sCtx.lineTo(vx, vy);
      }
      sCtx.closePath();
      sCtx.fill();
    };
    drawPent(0, 0, radius * 0.36);
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
      drawPent(Math.cos(a) * radius * 0.78, Math.sin(a) * radius * 0.78, radius * 0.24);
    }
    sCtx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    sCtx.lineWidth = 1.2;
    sCtx.beginPath();
    sCtx.arc(0, 0, radius, 0, Math.PI * 2);
    sCtx.stroke();
    sCtx.restore();
  }

  function drawGoalkeeper(L, now) {
    const kit = STRIKER_MODES[striker.mode].kit;
    const scale = Math.max(0.75, Math.min(1.25, L.goalH / 128));
    const gkBaseY = L.goalBot - 4 * scale;

    // Interpolate dive smoothly
    striker.gk.dive += (striker.gk.targetDive - striker.gk.dive) * 0.16;
    const diveOffset = striker.gk.dive * L.goalW * 0.32;
    const diveRot = striker.gk.dive * 0.92;
    const diveLift = Math.abs(striker.gk.dive) * 18 * scale;
    const idleBounce = striker.gk.pose === 'idle' ? Math.sin(now / 200) * 3 * scale : 0;

    sCtx.save();
    // Ground shadow
    sCtx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    sCtx.beginPath();
    sCtx.ellipse(L.goalCx + diveOffset, L.goalBot + 2, 26 * scale, 6 * scale, 0, 0, Math.PI * 2);
    sCtx.fill();

    sCtx.translate(L.goalCx + diveOffset, gkBaseY - 38 * scale - diveLift + idleBounce);
    sCtx.rotate(diveRot);

    // Legs
    sCtx.strokeStyle = '#fef3c7';
    sCtx.lineWidth = 9 * scale;
    sCtx.lineCap = 'round';
    sCtx.beginPath();
    sCtx.moveTo(-10 * scale, 14 * scale); sCtx.lineTo(-17 * scale, 34 * scale);
    sCtx.moveTo(10 * scale, 14 * scale); sCtx.lineTo(17 * scale, 34 * scale);
    sCtx.stroke();

    // Socks
    sCtx.strokeStyle = '#0f172a';
    sCtx.lineWidth = 9 * scale;
    sCtx.beginPath();
    sCtx.moveTo(-15 * scale, 26 * scale); sCtx.lineTo(-18 * scale, 38 * scale);
    sCtx.moveTo(15 * scale, 26 * scale); sCtx.lineTo(18 * scale, 38 * scale);
    sCtx.stroke();

    // Boots
    sCtx.fillStyle = '#ffffff';
    sCtx.beginPath();
    sCtx.ellipse(-20 * scale, 40 * scale, 8 * scale, 4 * scale, 0, 0, Math.PI * 2);
    sCtx.ellipse(20 * scale, 40 * scale, 8 * scale, 4 * scale, 0, 0, Math.PI * 2);
    sCtx.fill();

    // Shorts
    sCtx.fillStyle = kit.shorts;
    sCtx.beginPath();
    sCtx.roundRect(-17 * scale, 6 * scale, 34 * scale, 16 * scale, 4 * scale);
    sCtx.fill();

    // Jersey torso
    sCtx.fillStyle = kit.jersey;
    sCtx.beginPath();
    sCtx.roundRect(-18 * scale, -22 * scale, 36 * scale, 32 * scale, 7 * scale);
    sCtx.fill();
    sCtx.strokeStyle = kit.trim;
    sCtx.lineWidth = 2;
    sCtx.stroke();

    // Arms & gloves
    const armWave = striker.gk.pose === 'idle' ? Math.sin(now / 280) * 4 * scale : -10 * scale;
    sCtx.strokeStyle = kit.jersey;
    sCtx.lineWidth = 8.5 * scale;
    sCtx.beginPath();
    sCtx.moveTo(-16 * scale, -14 * scale);
    sCtx.lineTo(-34 * scale, -24 * scale + armWave);
    sCtx.moveTo(16 * scale, -14 * scale);
    sCtx.lineTo(34 * scale, -24 * scale - armWave);
    sCtx.stroke();

    // Gloves
    sCtx.fillStyle = kit.glove;
    sCtx.strokeStyle = '#0f172a';
    sCtx.lineWidth = 1.5;
    sCtx.beginPath();
    sCtx.arc(-36 * scale, -26 * scale + armWave, 7.5 * scale, 0, Math.PI * 2);
    sCtx.fill(); sCtx.stroke();
    sCtx.beginPath();
    sCtx.arc(36 * scale, -26 * scale - armWave, 7.5 * scale, 0, Math.PI * 2);
    sCtx.fill(); sCtx.stroke();

    // Head
    sCtx.fillStyle = '#f1c27d';
    sCtx.beginPath();
    sCtx.arc(0, -33 * scale, 11.5 * scale, 0, Math.PI * 2);
    sCtx.fill();
    // Hair
    sCtx.fillStyle = '#27170d';
    sCtx.beginPath();
    sCtx.arc(0, -36 * scale, 11.5 * scale, Math.PI, Math.PI * 2);
    sCtx.fill();
    // Eyes
    sCtx.fillStyle = '#0f172a';
    sCtx.beginPath();
    sCtx.arc(-4 * scale, -33 * scale, 1.8 * scale, 0, Math.PI * 2);
    sCtx.arc(4 * scale, -33 * scale, 1.8 * scale, 0, Math.PI * 2);
    sCtx.fill();

    if (striker.gk.flash > 0.05) {
      sCtx.strokeStyle = `rgba(250, 204, 21, ${striker.gk.flash})`;
      sCtx.lineWidth = 4;
      sCtx.beginPath();
      sCtx.arc(0, -10 * scale, 48 * scale * (1.2 - striker.gk.flash * 0.4), 0, Math.PI * 2);
      sCtx.stroke();
      striker.gk.flash *= 0.9;
    }

    sCtx.restore();
  }

  function resizeStrikerCanvas() {
    const parent = strikerCanvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, parent.offsetWidth);
    const h = Math.max(300, parent.offsetHeight);
    strikerCanvas.width = Math.floor(w * dpr);
    strikerCanvas.height = Math.floor(h * dpr);
    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    striker.crowdCache = null;
  }

  function drawStrikerScene(now) {
    const L = getStrikerLayout();
    const { w, h, horizonY, goalCx, goalW, goalH, goalTop, goalBot, ballX, ballY } = L;

    if (!striker.crowdCache || striker.crowdKey !== `${Math.floor(w)}x${Math.floor(h)}`) {
      buildCrowdCache(w, h, horizonY);
    }

    sCtx.clearRect(0, 0, w, h);
    sCtx.drawImage(striker.crowdCache, 0, 0, w, horizonY + 10);

    // Pitch base gradient
    const pitch = sCtx.createLinearGradient(0, horizonY, 0, h);
    pitch.addColorStop(0, '#4d7c0f');
    pitch.addColorStop(0.28, '#65a30d');
    pitch.addColorStop(0.75, '#84cc16');
    pitch.addColorStop(1, '#4d7c0f');
    sCtx.fillStyle = pitch;
    sCtx.fillRect(0, horizonY, w, h - horizonY);

    // Perspective grass mowing stripes
    const stripes = 8;
    for (let i = 0; i < stripes; i++) {
      if (i % 2 === 0) continue;
      const x1 = (w / stripes) * i;
      const x2 = (w / stripes) * (i + 1);
      sCtx.fillStyle = 'rgba(0, 0, 0, 0.065)';
      sCtx.fillRect(x1, horizonY, x2 - x1, h - horizonY);
    }

    // Spotlight sheen in center
    const sheen = sCtx.createRadialGradient(goalCx, h * 0.72, 20, goalCx, h * 0.72, Math.max(w, h) * 0.48);
    sheen.addColorStop(0, 'rgba(254, 249, 195, 0.24)');
    sheen.addColorStop(1, 'rgba(254, 249, 195, 0)');
    sCtx.fillStyle = sheen;
    sCtx.fillRect(0, horizonY, w, h - horizonY);

    // Goal line & 6-yard box
    sCtx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    sCtx.lineWidth = 2.4;
    sCtx.beginPath();
    sCtx.moveTo(0, goalBot + 1);
    sCtx.lineTo(w, goalBot + 1);
    sCtx.stroke();

    const boxTopW = goalW * 1.18;
    const boxBotW = goalW * 1.48;
    const boxH = goalH * 0.46;
    sCtx.beginPath();
    sCtx.moveTo(goalCx - boxTopW / 2, goalBot + 1);
    sCtx.lineTo(goalCx - boxBotW / 2, goalBot + boxH);
    sCtx.lineTo(goalCx + boxBotW / 2, goalBot + boxH);
    sCtx.lineTo(goalCx + boxTopW / 2, goalBot + 1);
    sCtx.stroke();

    // Penalty spot
    sCtx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    sCtx.beginPath();
    sCtx.ellipse(ballX, ballY + 12, 9, 3.5, 0, 0, Math.PI * 2);
    sCtx.fill();

    // Goal net with dynamic ripple
    const gLeft = goalCx - goalW / 2;
    const gRight = goalCx + goalW / 2;
    sCtx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    sCtx.fillRect(gLeft, goalTop, goalW, goalH);

    const rip = striker.netRipple;
    sCtx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    sCtx.lineWidth = 1;
    const cols = 22;
    const rows = 9;
    for (let c = 0; c <= cols; c++) {
      const fx = c / cols;
      const x = gLeft + fx * goalW;
      sCtx.beginPath();
      for (let r = 0; r <= rows; r++) {
        const fy = r / rows;
        const dist = Math.hypot(fx - rip.x, fy - rip.y);
        const bulge = rip.power * Math.max(0, 1 - dist * 2.8) * Math.sin(now / 30 + dist * 16) * 8;
        const px = x + bulge;
        const py = goalTop + fy * goalH + bulge * 0.4;
        if (r === 0) sCtx.moveTo(px, py); else sCtx.lineTo(px, py);
      }
      sCtx.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      const fy = r / rows;
      const y = goalTop + fy * goalH;
      sCtx.beginPath();
      for (let c = 0; c <= cols; c++) {
        const fx = c / cols;
        const dist = Math.hypot(fx - rip.x, fy - rip.y);
        const bulge = rip.power * Math.max(0, 1 - dist * 2.8) * Math.sin(now / 30 + dist * 16) * 8;
        const px = gLeft + fx * goalW + bulge * 0.4;
        const py = y + bulge;
        if (c === 0) sCtx.moveTo(px, py); else sCtx.lineTo(px, py);
      }
      sCtx.stroke();
    }
    if (rip.power > 0.01) rip.power *= 0.94;

    // White Goalposts & Crossbar
    sCtx.strokeStyle = '#f8fafc';
    sCtx.lineWidth = 7;
    sCtx.lineJoin = 'round';
    sCtx.beginPath();
    sCtx.moveTo(gLeft, goalBot + 2);
    sCtx.lineTo(gLeft, goalTop);
    sCtx.lineTo(gRight, goalTop);
    sCtx.lineTo(gRight, goalBot + 2);
    sCtx.stroke();

    // Goalkeeper
    drawGoalkeeper(L, now);

    // Ball physics & draw
    const baseRadius = L.isPort ? 22 : 24;
    if (striker.ball.active) {
      striker.ball.t += 0.055;
      const t = Math.min(1, striker.ball.t);
      const ease = 1 - Math.pow(1 - t, 2);
      const arc = Math.sin(t * Math.PI) * (L.goalH * 0.42);
      const bx = striker.ball.startX + (striker.ball.endX - striker.ball.startX) * ease;
      const by = striker.ball.startY + (striker.ball.endY - striker.ball.startY) * ease - arc;
      const br = baseRadius * (1 - ease * 0.56);
      striker.ball.spin += 0.35;
      striker.ball.trail.push({ x: bx, y: by, r: br });
      if (striker.ball.trail.length > 9) striker.ball.trail.shift();

      striker.ball.trail.forEach((tr, i) => {
        sCtx.fillStyle = `rgba(254, 240, 138, ${(i / striker.ball.trail.length) * 0.32})`;
        sCtx.beginPath();
        sCtx.arc(tr.x, tr.y, tr.r * 0.85, 0, Math.PI * 2);
        sCtx.fill();
      });

      drawSoccerBall(bx, by, br, striker.ball.spin);
      if (t >= 1 && striker.phase === 'kicking' && striker.ball.active) {
        striker.ball.active = false;
        finishKickAnimation();
      }
    } else if (striker.phase === 'aiming' || striker.phase === 'idle') {
      // Stationary ball on penalty spot with soft shadow
      const pulse = striker.phase === 'aiming' ? Math.sin(now / 260) * 1.6 : 0;
      sCtx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      sCtx.beginPath();
      sCtx.ellipse(ballX, ballY + baseRadius * 0.85, baseRadius * 0.9, baseRadius * 0.3, 0, 0, Math.PI * 2);
      sCtx.fill();
      drawSoccerBall(ballX, ballY - pulse, baseRadius, 0);
    }

    // Goal particles
    for (let i = striker.particles.length - 1; i >= 0; i--) {
      const p = striker.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += 0.08; p.life -= 0.024;
      if (p.life <= 0) { striker.particles.splice(i, 1); continue; }
      sCtx.globalAlpha = p.life;
      sCtx.fillStyle = p.color;
      sCtx.beginPath();
      sCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      sCtx.fill();
    }
    sCtx.globalAlpha = 1;

    // Fireworks particles
    for (let i = striker.fireworks.length - 1; i >= 0; i--) {
      const fw = striker.fireworks[i];
      fw.x += fw.vx; fw.y += fw.vy; fw.vy += 0.06; fw.life -= fw.decay;
      if (fw.life <= 0) { striker.fireworks.splice(i, 1); continue; }
      sCtx.globalAlpha = fw.life;
      sCtx.fillStyle = fw.color;
      sCtx.beginPath();
      sCtx.arc(fw.x, fw.y, fw.size, 0, Math.PI * 2);
      sCtx.fill();
    }
    sCtx.globalAlpha = 1;
  }

  function strikerLoop(now) {
    if (!striker.isActive) return;
    drawStrikerScene(now);
    striker.rafId = requestAnimationFrame(strikerLoop);
  }

  function enterStrikerGame() {
    lobbyScreen.classList.remove('active');
    gameScreen.classList.remove('active');
    document.getElementById('mines-screen')?.classList.remove('active');
    document.getElementById('wheel-screen')?.classList.remove('active');
    strikerScreen.classList.add('active');
    striker.isActive = true;
    resizeStrikerCanvas();
    syncBalanceAndStats();
    renderStrikerUI();
    cancelAnimationFrame(striker.rafId);
    striker.rafId = requestAnimationFrame(strikerLoop);
  }

  function exitStrikerGame() {
    striker.isActive = false;
    cancelAnimationFrame(striker.rafId);
    strikerScreen.classList.remove('active');
    lobbyScreen.classList.add('active');
    syncBalanceAndStats();
  }

  document.getElementById('card-striker').addEventListener('click', enterStrikerGame);
  document.getElementById('btn-striker-back').addEventListener('click', exitStrikerGame);
  document.getElementById('btn-striker-help').addEventListener('click', () => strikerRulesModal.classList.remove('hidden'));
  document.getElementById('btn-close-striker-rules').addEventListener('click', () => strikerRulesModal.classList.add('hidden'));
  strikerRulesModal.addEventListener('click', e => {
    if (e.target === strikerRulesModal) strikerRulesModal.classList.add('hidden');
  });

  strikerModeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      if (striker.phase !== 'idle') return;
      striker.mode = btn.dataset.mode;
      playTone(620, 0.05, 'triangle', 0.06);
      renderStrikerUI();
    });
  });

  document.getElementById('striker-bet-minus').addEventListener('click', () => {
    if (striker.phase !== 'idle') return;
    striker.betIdx = Math.max(0, striker.betIdx - 1);
    striker.bet = STRIKER_BETS[striker.betIdx];
    playTone(460, 0.04, 'sine', 0.04);
    renderStrikerUI();
  });

  document.getElementById('striker-bet-plus').addEventListener('click', () => {
    if (striker.phase !== 'idle') return;
    striker.betIdx = Math.min(STRIKER_BETS.length - 1, striker.betIdx + 1);
    striker.bet = STRIKER_BETS[striker.betIdx];
    playTone(540, 0.04, 'sine', 0.04);
    renderStrikerUI();
  });

  document.querySelectorAll('.striker-chip[data-bet]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (striker.phase !== 'idle') return;
      const addVal = Number(btn.dataset.bet) || 0;
      const nextBet = striker.bet + addVal;
      striker.bet = userState.balance > 0 ? Math.min(nextBet, Math.max(STRIKER_BETS[0], userState.balance)) : nextBet;
      const idx = STRIKER_BETS.indexOf(striker.bet);
      if (idx !== -1) striker.betIdx = idx;
      playTone(520, 0.04, 'sine', 0.05);
      renderStrikerUI();
    });
  });
  document.getElementById('striker-bet-reset')?.addEventListener('click', () => {
    if (striker.phase !== 'idle') return;
    striker.betIdx = 0;
    striker.bet = STRIKER_BETS[0];
    playTone(380, 0.04, 'sine', 0.04);
    renderStrikerUI();
  });

  document.getElementById('striker-play-btn').addEventListener('click', startStrikerRound);

  strikerArrowBtns.forEach(btn => {
    btn.addEventListener('click', () => shootStriker(Number(btn.dataset.dir)));
  });

  function handleStrikerCashout() {
    if (striker.phase !== 'aiming' || striker.step < 1) return;
    const val = currentCashoutValue();
    strikerCelebratePayout(val, `RÚT THÀNH CÔNG • ${striker.step}/9`);
  }
  strikerCashLandBtn.addEventListener('click', handleStrikerCashout);
  strikerCashPortBtn.addEventListener('click', handleStrikerCashout);

  // Keyboard support for shooting
  window.addEventListener('keydown', e => {
    if (!striker.isActive || striker.phase !== 'aiming') return;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') shootStriker(0);
    else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') { e.preventDefault(); shootStriker(1); }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') shootStriker(2);
  });

  window.addEventListener('resize', () => { if (striker.isActive) resizeStrikerCanvas(); });
  window.addEventListener('orientationchange', () => { if (striker.isActive) setTimeout(resizeStrikerCanvas, 120); });

  // Live lobby online fluctuation for Soccer Striker card
  const lobbyStrikerOnlineEl = document.getElementById('lobby-striker-online');
  const lobbyStrikerPoolEl = document.getElementById('lobby-striker-pool');
  setInterval(() => {
    if (lobbyStrikerOnlineEl) lobbyStrikerOnlineEl.textContent = String(290 + Math.floor(Math.random() * 55));
    if (lobbyStrikerPoolEl) lobbyStrikerPoolEl.textContent = fmtNum(245000000 + Math.floor(Math.random() * 8500000));
  }, 3200);

  renderStrikerUI();

  // ==================== FLAPPY BIRD (KIẾM TIỀN) ====================
  const flappyScreen = document.getElementById('flappy-screen');
  const flappyCanvas = document.getElementById('flappy-canvas');
  const fCtx = flappyCanvas.getContext('2d');
  const flappyScoreEl = document.getElementById('flappy-score');
  const flappyReadyEl = document.getElementById('flappy-ready');
  const flappyPausedEl = document.getElementById('flappy-paused');
  const flappyOverEl = document.getElementById('flappy-gameover');
  const flappySessionEarnedEl = document.getElementById('flappy-session-earned');
  const flappyEndScoreEl = document.getElementById('flappy-end-score');
  const flappyEndEarnEl = document.getElementById('flappy-end-earn');
  const flappyBestScoreEl = document.getElementById('flappy-best-score');
  const flappyEndSessionEl = document.getElementById('flappy-end-session');
  const lobbyBonusPillEl = document.getElementById('lobby-balance-bonus');

  const FLAPPY_REWARD_PER_POINT = 1500;
  let bonusPillTimer = 0;

  const flappy = {
    active: false,
    phase: 'ready', // ready | playing | paused | dead
    rafId: 0,
    lastTime: 0,
    score: 0,
    sessionEarned: 0,
    runId: null,
    groundScroll: 0,
    cloudScroll: 0,
    bird: { x: 0, y: 0, vy: 0, rot: 0, wing: 0 },
    pipes: [],
    pipeTimer: 0
  };

  function playFlapSound() {
    playTone(520, 0.08, 'sine', 0.08, 760);
  }
  function playFlappyPointSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    playBell(ctx, 987.77, t, 0.14, 0.25);
    playBell(ctx, 1318.51, t + 0.07, 0.16, 0.45);
  }
  function playFlappyHitSound() {
    playTone(170, 0.24, 'sawtooth', 0.14, 48);
  }

  function showLobbyBonusBadge(amount) {
    if (!lobbyBonusPillEl || amount <= 0) return;
    lobbyBonusPillEl.textContent = `+${fmtNum(amount)}`;
    lobbyBonusPillEl.classList.remove('hidden');
    lobbyBonusPillEl.style.animation = 'none';
    void lobbyBonusPillEl.offsetWidth;
    lobbyBonusPillEl.style.animation = '';
    clearTimeout(bonusPillTimer);
    bonusPillTimer = setTimeout(() => {
      lobbyBonusPillEl.classList.add('hidden');
    }, 8000);
  }

  function resizeFlappyCanvas() {
    const parent = flappyCanvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, parent.offsetWidth);
    const h = Math.max(320, parent.offsetHeight);
    flappyCanvas.width = Math.floor(w * dpr);
    flappyCanvas.height = Math.floor(h * dpr);
    fCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function resetFlappyRound() {
    const w = flappyCanvas.clientWidth || 600;
    const h = flappyCanvas.clientHeight || 500;
    const groundH = Math.max(58, Math.floor(h * 0.13));
    flappy.phase = 'ready';
    flappy.score = 0;
    flappy.runId = null;
    flappy.pipes = [];
    flappy.pipeTimer = 0;
    flappy.bird = {
      x: Math.max(85, Math.min(w * 0.28, 220)),
      y: (h - groundH) * 0.46,
      vy: 0,
      rot: 0,
      wing: 0
    };
    flappyScoreEl.textContent = '0';
    flappyReadyEl.classList.remove('hidden');
    flappyPausedEl.classList.add('hidden');
    flappyOverEl.classList.add('hidden');
    flappySessionEarnedEl.textContent = `+${fmtNum(flappy.sessionEarned)}`;
  }

  function flappyFlap() {
    if (!flappy.active || flappy.phase === 'paused' || flappy.phase === 'dead') return;
    if (flappy.phase === 'ready') {
      flappy.phase = 'playing';
      flappyReadyEl.classList.add('hidden');
      flappy.pipeTimer = 0.65;
      if (SYNC.isConfigured && SECURE && SECURE.isReady()) {
        const myRoundScore = flappy.score;
        flappy.runId = null;
        SECURE.startFlappy().then(res => {
          if (res && res.ok && res.runId && flappy.phase === 'playing' && flappy.score >= myRoundScore) {
            flappy.runId = res.runId;
          }
        });
      }
    }
    flappy.bird.vy = -410;
    playFlapSound();
  }

  async function flappyDie() {
    if (flappy.phase === 'dead') return;
    flappy.phase = 'dead';
    playFlappyHitSound();
    const finalScore = flappy.score;
    let earned = finalScore * FLAPPY_REWARD_PER_POINT;

    if (SYNC.isConfigured && SECURE && SECURE.isReady()) {
      if (finalScore > 0 && flappy.runId) {
        const res = await SECURE.endFlappy(flappy.runId, finalScore);
        flappy.runId = null;
        if (res && res.ok) {
          earned = Number(res.reward || 0);
          userState.balance = Number(res.balance);
          userState.flappyBest = Number(res.flappyBest || userState.flappyBest);
          flappy.sessionEarned += earned;
        } else {
          earned = 0;
          showToast((res && res.error) || 'Không xác thực được lượt Flappy Bird.', 'error');
        }
      } else {
        earned = 0;
      }
      syncBalanceAndStats(true);
    } else {
      if (finalScore > userState.flappyBest) userState.flappyBest = finalScore;
      if (earned > 0) {
        flappy.sessionEarned += earned;
        userState.balance += earned;
      }
      syncBalanceAndStats();
    }

    flappySessionEarnedEl.textContent = `+${fmtNum(flappy.sessionEarned)}`;
    flappyEndScoreEl.textContent = String(finalScore);
    flappyEndEarnEl.textContent = `+${fmtNum(earned)}`;
    flappyBestScoreEl.textContent = String(userState.flappyBest);
    flappyEndSessionEl.textContent = `+${fmtNum(flappy.sessionEarned)}`;
    flappyOverEl.classList.remove('hidden');
  }

  function spawnFlappyPipe(w, h, groundH) {
    const gap = Math.max(138, Math.min(182, (h - groundH) * 0.31));
    const minTop = 58;
    const maxTop = Math.max(minTop + 40, h - groundH - gap - 64);
    const topH = minTop + Math.random() * (maxTop - minTop);
    flappy.pipes.push({
      x: w + 18,
      w: Math.max(58, Math.min(72, w * 0.12)),
      topH,
      gap,
      scored: false
    });
  }

  function drawFlappyBg(w, h, groundH) {
    // Classic cyan sky
    fCtx.fillStyle = '#70c5ce';
    fCtx.fillRect(0, 0, w, h - groundH);

    // Distant clouds
    const cloudY = h - groundH - 88;
    fCtx.fillStyle = '#e6f9f0';
    for (let x = -(flappy.cloudScroll % 180) - 90; x < w + 180; x += 180) {
      fCtx.beginPath();
      fCtx.arc(x + 28, cloudY + 26, 26, 0, Math.PI * 2);
      fCtx.arc(x + 62, cloudY + 14, 34, 0, Math.PI * 2);
      fCtx.arc(x + 98, cloudY + 24, 28, 0, Math.PI * 2);
      fCtx.arc(x + 132, cloudY + 30, 22, 0, Math.PI * 2);
      fCtx.fillRect(x + 10, cloudY + 26, 140, 65);
      fCtx.fill();
    }

    // Subtle pixel city skyline
    fCtx.fillStyle = '#cbe6d8';
    const bStep = 56;
    for (let x = -((flappy.cloudScroll * 1.4) % (bStep * 4)) - bStep; x < w + bStep; x += bStep) {
      const idx = Math.abs(Math.floor(x / bStep)) % 4;
      const bh = [48, 70, 38, 60][idx];
      fCtx.fillRect(x, h - groundH - 18 - bh, bStep - 8, bh + 18);
      fCtx.fillStyle = '#b4dbca';
      fCtx.fillRect(x + 6, h - groundH - 12 - bh, 8, 8);
      fCtx.fillRect(x + 20, h - groundH - 12 - bh, 8, 8);
      fCtx.fillRect(x + 6, h - groundH + 2 - bh, 8, 8);
      fCtx.fillStyle = '#cbe6d8';
    }

    // Green bushes along ground
    fCtx.fillStyle = '#6ec46b';
    for (let x = -((flappy.groundScroll * 0.4) % 90) - 45; x < w + 90; x += 90) {
      fCtx.beginPath();
      fCtx.arc(x + 20, h - groundH - 8, 22, 0, Math.PI * 2);
      fCtx.arc(x + 48, h - groundH - 14, 26, 0, Math.PI * 2);
      fCtx.arc(x + 76, h - groundH - 6, 20, 0, Math.PI * 2);
      fCtx.fill();
    }
  }

  function drawFlappyPipes(h, groundH) {
    flappy.pipes.forEach(p => {
      const rimH = 26;
      const rimOver = 5;
      const grad = fCtx.createLinearGradient(p.x, 0, p.x + p.w, 0);
      grad.addColorStop(0, '#558c22');
      grad.addColorStop(0.22, '#9ce659');
      grad.addColorStop(0.55, '#73bf2e');
      grad.addColorStop(1, '#4b7a1f');

      // Top pipe body
      fCtx.fillStyle = grad;
      fCtx.strokeStyle = '#2d4a11';
      fCtx.lineWidth = 3;
      fCtx.fillRect(p.x, -4, p.w, p.topH + 4);
      fCtx.strokeRect(p.x, -4, p.w, p.topH + 4);
      // Top pipe lip
      fCtx.fillRect(p.x - rimOver, p.topH - rimH, p.w + rimOver * 2, rimH);
      fCtx.strokeRect(p.x - rimOver, p.topH - rimH, p.w + rimOver * 2, rimH);

      // Bottom pipe body
      const botY = p.topH + p.gap;
      const botH = h - groundH - botY;
      fCtx.fillRect(p.x, botY, p.w, botH + 4);
      fCtx.strokeRect(p.x, botY, p.w, botH + 4);
      // Bottom pipe lip
      fCtx.fillRect(p.x - rimOver, botY, p.w + rimOver * 2, rimH);
      fCtx.strokeRect(p.x - rimOver, botY, p.w + rimOver * 2, rimH);
    });
  }

  function drawFlappyGround(w, h, groundH) {
    const gy = h - groundH;
    // Top bright green grass band
    fCtx.fillStyle = '#73bf2e';
    fCtx.fillRect(0, gy, w, 14);
    fCtx.fillStyle = '#9ce659';
    fCtx.fillRect(0, gy, w, 4);
    fCtx.fillStyle = '#558c22';
    for (let x = -(flappy.groundScroll % 28); x < w + 28; x += 28) {
      fCtx.beginPath();
      fCtx.moveTo(x, gy + 14);
      fCtx.lineTo(x + 12, gy + 14);
      fCtx.lineTo(x + 18, gy + 4);
      fCtx.lineTo(x + 6, gy + 4);
      fCtx.closePath();
      fCtx.fill();
    }
    // Dirt base
    fCtx.fillStyle = '#ded895';
    fCtx.fillRect(0, gy + 14, w, groundH - 14);
    fCtx.fillStyle = '#c8be74';
    fCtx.fillRect(0, gy + 14, w, 4);
    // Dark outline
    fCtx.fillStyle = '#332418';
    fCtx.fillRect(0, gy - 2, w, 3);
  }

  function drawFlappyBird(now) {
    const b = flappy.bird;
    fCtx.save();
    fCtx.translate(b.x, b.y);
    fCtx.rotate(b.rot);

    // Body (retro yellow with thick outline)
    fCtx.fillStyle = '#facc15';
    fCtx.strokeStyle = '#2d1c10';
    fCtx.lineWidth = 3;
    fCtx.beginPath();
    fCtx.ellipse(0, 0, 20, 15, 0, 0, Math.PI * 2);
    fCtx.fill();
    fCtx.stroke();

    // Belly highlight
    fCtx.fillStyle = '#fef9c3';
    fCtx.beginPath();
    fCtx.ellipse(-2, 6, 12, 6, 0, 0, Math.PI * 2);
    fCtx.fill();

    // Wing
    const wingY = Math.sin(flappy.wing) * 5;
    fCtx.fillStyle = '#fffbeb';
    fCtx.beginPath();
    fCtx.ellipse(-8, 1 + wingY, 10, 6.5, -0.2, 0, Math.PI * 2);
    fCtx.fill();
    fCtx.stroke();

    // Eye
    fCtx.fillStyle = '#ffffff';
    fCtx.beginPath();
    fCtx.arc(8, -5, 6.5, 0, Math.PI * 2);
    fCtx.fill();
    fCtx.stroke();
    fCtx.fillStyle = '#0f172a';
    fCtx.beginPath();
    fCtx.arc(10.5, -5, 2.5, 0, Math.PI * 2);
    fCtx.fill();

    // Orange beak
    fCtx.fillStyle = '#f97316';
    fCtx.beginPath();
    fCtx.moveTo(13, 0);
    fCtx.lineTo(25, 2.5);
    fCtx.lineTo(13, 9);
    fCtx.closePath();
    fCtx.fill();
    fCtx.stroke();
    fCtx.beginPath();
    fCtx.moveTo(13, 4.5);
    fCtx.lineTo(23, 4.5);
    fCtx.stroke();

    fCtx.restore();
  }

  function flappyLoop(now) {
    if (!flappy.active) return;
    const dt = Math.min(0.05, (now - flappy.lastTime) / 1000 || 0.016);
    flappy.lastTime = now;

    const w = flappyCanvas.clientWidth || 600;
    const h = flappyCanvas.clientHeight || 500;
    const groundH = Math.max(58, Math.floor(h * 0.13));

    if (flappy.phase === 'ready') {
      flappy.groundScroll += 130 * dt;
      flappy.cloudScroll += 24 * dt;
      flappy.wing += dt * 10;
      flappy.bird.y = (h - groundH) * 0.46 + Math.sin(now / 180) * 10;
      flappy.bird.rot = 0;
    } else if (flappy.phase === 'playing') {
      const speed = Math.min(275, 195 + flappy.score * 2.5);
      flappy.groundScroll += speed * dt;
      flappy.cloudScroll += speed * 0.16 * dt;
      flappy.wing += dt * 14;

      flappy.bird.vy += 1160 * dt;
      flappy.bird.y += flappy.bird.vy * dt;
      flappy.bird.rot = Math.max(-0.5, Math.min(1.15, flappy.bird.vy / 480));

      flappy.pipeTimer -= dt;
      if (flappy.pipeTimer <= 0) {
        spawnFlappyPipe(w, h, groundH);
        flappy.pipeTimer = Math.max(1.25, 1.85 - flappy.score * 0.012);
      }

      const bR = 13;
      for (let i = flappy.pipes.length - 1; i >= 0; i--) {
        const p = flappy.pipes[i];
        p.x -= speed * dt;
        if (p.x + p.w < -16) {
          flappy.pipes.splice(i, 1);
          continue;
        }
        if (!p.scored && p.x + p.w < flappy.bird.x) {
          p.scored = true;
          flappy.score += 1;
          flappyScoreEl.textContent = String(flappy.score);
          playFlappyPointSound();
        }
        // Collision check
        if (flappy.bird.x + bR > p.x && flappy.bird.x - bR < p.x + p.w) {
          if (flappy.bird.y - bR < p.topH || flappy.bird.y + bR > p.topH + p.gap) {
            flappyDie();
          }
        }
      }

      if (flappy.bird.y + 14 >= h - groundH) {
        flappy.bird.y = h - groundH - 14;
        flappyDie();
      }
      if (flappy.bird.y < 14) {
        flappy.bird.y = 14;
        flappy.bird.vy = 0;
      }
    }

    drawFlappyBg(w, h, groundH);
    drawFlappyPipes(h, groundH);
    drawFlappyGround(w, h, groundH);
    drawFlappyBird(now);

    flappy.rafId = requestAnimationFrame(flappyLoop);
  }

  function enterFlappyGame() {
    lobbyScreen.classList.remove('active');
    gameScreen.classList.remove('active');
    strikerScreen.classList.remove('active');
    document.getElementById('mines-screen')?.classList.remove('active');
    document.getElementById('wheel-screen')?.classList.remove('active');
    flappyScreen.classList.add('active');
    flappy.active = true;
    flappy.sessionEarned = 0;
    resizeFlappyCanvas();
    resetFlappyRound();
    flappy.lastTime = performance.now();
    cancelAnimationFrame(flappy.rafId);
    flappy.rafId = requestAnimationFrame(flappyLoop);
  }

  function exitFlappyGame() {
    const totalEarned = flappy.sessionEarned;
    flappy.active = false;
    cancelAnimationFrame(flappy.rafId);
    flappyScreen.classList.remove('active');
    lobbyScreen.classList.add('active');
    syncBalanceAndStats();
    if (totalEarned > 0) {
      showLobbyBonusBadge(totalEarned);
      playCashoutSound(totalEarned);
    }
    flappy.sessionEarned = 0;
  }

  flappyCanvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    flappyFlap();
  });
  flappyReadyEl.addEventListener('pointerdown', e => {
    e.preventDefault();
    flappyFlap();
  });

  document.getElementById('btn-flappy-pause').addEventListener('click', e => {
    e.stopPropagation();
    if (flappy.phase === 'playing') {
      flappy.phase = 'paused';
      flappyPausedEl.classList.remove('hidden');
    } else if (flappy.phase === 'paused') {
      flappy.phase = 'playing';
      flappy.lastTime = performance.now();
      flappyPausedEl.classList.add('hidden');
    }
  });
  document.getElementById('btn-flappy-resume').addEventListener('click', () => {
    flappy.phase = 'playing';
    flappy.lastTime = performance.now();
    flappyPausedEl.classList.add('hidden');
  });
  document.getElementById('btn-flappy-retry').addEventListener('click', resetFlappyRound);
  document.getElementById('btn-flappy-back').addEventListener('click', exitFlappyGame);
  document.getElementById('btn-flappy-pause-exit').addEventListener('click', exitFlappyGame);
  document.getElementById('btn-flappy-exit-over').addEventListener('click', exitFlappyGame);

  window.addEventListener('keydown', e => {
    if (!flappy.active) return;
    if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      if (flappy.phase === 'dead') resetFlappyRound();
      else flappyFlap();
    }
  });
  window.addEventListener('resize', () => { if (flappy.active) resizeFlappyCanvas(); });

  // ==================== PROFILE & KÉT SẮT (SAFE / VAULT MODAL) ====================
  const vaultModal = document.getElementById('vault-modal');
  const vaultUsernameEl = document.getElementById('vault-username');
  const vaultSecPillEl = document.getElementById('vault-sec-pill');
  const vaultSecTextEl = document.getElementById('vault-sec-text');
  const vaultPhoneDisplayEl = document.getElementById('vault-phone-display');
  const vaultMainBalEl = document.getElementById('vault-main-balance');
  const vaultSafeBalEl = document.getElementById('vault-safe-balance');
  const vaultVipBadgeEl = document.getElementById('vault-vip-badge');
  const vaultAvatarLvlEl = document.getElementById('vault-avatar-lvl');
  const vaultLvlCurEl = document.getElementById('vault-lvl-cur');
  const vaultLvlNextEl = document.getElementById('vault-lvl-next');
  const vaultXpFillEl = document.getElementById('vault-xp-fill');
  const vaultAuthActionBtn = document.getElementById('btn-vault-auth-action');
  const vaultAmountInput = document.getElementById('vault-amount-input');
  const vaultFeedbackEl = document.getElementById('vault-feedback');
  const vaultSecMsgEl = document.getElementById('vault-sec-msg');
  const vaultPwMsgEl = document.getElementById('vault-pw-msg');

  function showVaultMsg(el, msg, ok = true) {
    el.textContent = msg;
    el.className = `vault-feedback ${ok ? 'ok' : 'err'}`;
    el.classList.remove('hidden');
  }

  function syncVaultUI() {
    const lvl = 1 + Math.floor(userState.totalBets / 5);
    const xpPct = Math.min(100, ((userState.totalBets % 5) / 5) * 100);
    const vipLevel = Math.min(9, Math.floor(userState.totalBets / 20));
    vaultUsernameEl.textContent = currentUsername || 'Khách';
    vaultMainBalEl.textContent = fmtDisplay(userState.balance);
    vaultSafeBalEl.textContent = fmtDisplay(userState.safeBalance);
    vaultVipBadgeEl.textContent = `VIP${vipLevel}`;
    vaultAvatarLvlEl.textContent = String(lvl);
    vaultLvlCurEl.textContent = `Lv.${lvl}`;
    vaultLvlNextEl.textContent = `Lv.${lvl + 1}`;
    vaultXpFillEl.style.width = `${Math.max(6, xpPct)}%`;
    vaultPhoneDisplayEl.textContent = userState.phone ? userState.phone : '---- --- ---';

    const verified = !!userState.phone;
    vaultSecPillEl.className = `vault-sec-pill ${verified ? 'verified' : 'unverified'}`;
    vaultSecTextEl.textContent = verified ? 'Đã kích hoạt bảo mật' : 'Chưa kích hoạt bảo mật';
    vaultAuthActionBtn.textContent = currentUsername ? 'ĐĂNG XUẤT' : 'ĐĂNG NHẬP';

    document.getElementById('vault-vip-name').textContent = `VIP${vipLevel}`;
    document.getElementById('vault-vip-bets').textContent = fmtNum(userState.totalBets);
    document.getElementById('vault-vip-flappy').textContent = `${userState.flappyBest} điểm`;
    document.getElementById('vault-vip-safe').textContent = fmtDisplay(userState.safeBalance);
  }

  function openVaultModal(defaultTab = 'safe') {
    vaultFeedbackEl.classList.add('hidden');
    vaultSecMsgEl.classList.add('hidden');
    vaultPwMsgEl.classList.add('hidden');
    syncVaultUI();
    switchVaultTab(defaultTab);
    vaultModal.classList.remove('hidden');
  }

  function switchVaultTab(name) {
    document.querySelectorAll('.vault-tab').forEach(b => b.classList.toggle('active', b.dataset.vtab === name));
    ['safe', 'security', 'password', 'vip'].forEach(t => {
      const pane = document.getElementById(`vtab-${t}`);
      if (pane) pane.classList.toggle('hidden', t !== name);
    });
  }

  document.querySelectorAll('.vault-tab').forEach(btn => {
    btn.addEventListener('click', () => switchVaultTab(btn.dataset.vtab));
  });
  document.getElementById('btn-close-vault-modal').addEventListener('click', () => vaultModal.classList.add('hidden'));
  vaultModal.addEventListener('click', e => {
    if (e.target === vaultModal) vaultModal.classList.add('hidden');
  });

  vaultAmountInput.addEventListener('input', () => {
    const val = parseBetInput(vaultAmountInput.value);
    vaultAmountInput.value = val ? fmtNum(val) : '';
  });
  document.getElementById('btn-vault-clear').addEventListener('click', () => {
    vaultAmountInput.value = '';
    vaultFeedbackEl.classList.add('hidden');
  });
  document.querySelectorAll('.vault-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      vaultAmountInput.value = fmtNum(Number(btn.dataset.val));
    });
  });

  // GỬI KÉT (Main balance -> Safe)
  document.getElementById('btn-vault-deposit').addEventListener('click', async () => {
    const amt = parseBetInput(vaultAmountInput.value);
    if (amt <= 0) return showVaultMsg(vaultFeedbackEl, 'Vui lòng nhập số tiền cần gửi két!', false);
    if (amt > userState.balance) return showVaultMsg(vaultFeedbackEl, 'Số dư tài khoản không đủ!', false);
    if (SYNC.isConfigured && SECURE && SECURE.isReady()) {
      const res = await SECURE.transferVault('deposit', amt);
      if (!res || !res.ok) return showVaultMsg(vaultFeedbackEl, (res && res.error) || 'Lỗi gửi két!', false);
      userState.balance = Number(res.balance);
      userState.safeBalance = Number(res.safeBalance);
      syncBalanceAndStats(true);
    } else {
      userState.balance -= amt;
      userState.safeBalance += amt;
      syncBalanceAndStats();
    }
    vaultAmountInput.value = '';
    syncVaultUI();
    playCashoutSound(amt);
    showVaultMsg(vaultFeedbackEl, `Đã gửi ${fmtNum(amt)} xu vào Két Sắt!`, true);
  });

  // RÚT KÉT (Safe -> Main balance)
  document.getElementById('btn-vault-withdraw').addEventListener('click', async () => {
    const amt = parseBetInput(vaultAmountInput.value);
    if (amt <= 0) return showVaultMsg(vaultFeedbackEl, 'Vui lòng nhập số tiền cần rút két!', false);
    if (amt > userState.safeBalance) return showVaultMsg(vaultFeedbackEl, 'Số tiền trong két không đủ!', false);
    if (SYNC.isConfigured && SECURE && SECURE.isReady()) {
      const res = await SECURE.transferVault('withdraw', amt);
      if (!res || !res.ok) return showVaultMsg(vaultFeedbackEl, (res && res.error) || 'Lỗi rút két!', false);
      userState.balance = Number(res.balance);
      userState.safeBalance = Number(res.safeBalance);
      syncBalanceAndStats(true);
    } else {
      userState.safeBalance -= amt;
      userState.balance += amt;
      syncBalanceAndStats();
    }
    vaultAmountInput.value = '';
    syncVaultUI();
    playTone(720, 0.12, 'triangle', 0.1);
    showVaultMsg(vaultFeedbackEl, `Đã rút ${fmtNum(amt)} xu từ Két Sắt về tài khoản!`, true);
  });

  // BẢO MẬT (Save phone)
  document.getElementById('btn-vault-save-phone').addEventListener('click', () => {
    const ph = document.getElementById('vault-phone-input').value.trim();
    if (!/^[0-9+\s]{9,15}$/.test(ph)) return showVaultMsg(vaultSecMsgEl, 'Số điện thoại không hợp lệ (9–15 chữ số).', false);
    userState.phone = ph;
    saveState();
    syncVaultUI();
    playTone(880, 0.1, 'sine', 0.08);
    showVaultMsg(vaultSecMsgEl, 'Đã kích hoạt bảo mật số điện thoại thành công!', true);
  });

  // MẬT KHẨU (Change password)
  document.getElementById('btn-vault-change-pw').addEventListener('click', async () => {
    if (!currentUsername) return showVaultMsg(vaultPwMsgEl, 'Hãy đăng nhập tài khoản trước khi đổi mật khẩu.', false);
    const oldPw = document.getElementById('vault-pw-old').value;
    const newPw = document.getElementById('vault-pw-new').value;
    const newPw2 = document.getElementById('vault-pw-new2').value;
    if (newPw.length < 4) return showVaultMsg(vaultPwMsgEl, 'Mật khẩu mới tối thiểu 4 ký tự.', false);
    if (newPw !== newPw2) return showVaultMsg(vaultPwMsgEl, 'Mật khẩu xác nhận không khớp.', false);
    const oldHash = await hashPassword(oldPw);
    const newHash = await hashPassword(newPw);
    if (SYNC.isConfigured) {
      const res = await SYNC.changePassword(currentUsername, oldHash, newHash);
      if (!res || !res.ok) {
        return showVaultMsg(vaultPwMsgEl, (res && res.error) || 'Mật khẩu hiện tại không đúng.', false);
      }
      currentPasswordHash = newHash;
      setSessionUsername(currentUsername, newHash);
    } else {
      const accounts = loadAccounts();
      const acc = accounts[currentUsername];
      if (!acc || oldHash !== acc.passwordHash) {
        return showVaultMsg(vaultPwMsgEl, 'Mật khẩu hiện tại không đúng.', false);
      }
      acc.passwordHash = newHash;
      saveAccounts(accounts);
      currentPasswordHash = newHash;
      setSessionUsername(currentUsername, newHash);
    }
    document.getElementById('vault-pw-old').value = '';
    document.getElementById('vault-pw-new').value = '';
    document.getElementById('vault-pw-new2').value = '';
    playTone(880, 0.1, 'sine', 0.08);
    showVaultMsg(vaultPwMsgEl, 'Đổi mật khẩu thành công!', true);
  });

  // Bottom sidebar auth button inside Vault modal
  vaultAuthActionBtn.addEventListener('click', () => {
    vaultModal.classList.add('hidden');
    if (currentUsername) {
      saveState();
      currentUsername = '';
      currentPasswordHash = '';
      setSessionUsername('');
      applyLoadedState(loadUserStateFor(''));
    } else {
      openAuthModal('login');
    }
  });

  // ==================== KHỞI ĐỘNG ĐỒNG BỘ SUPABASE ====================
  if (SYNC.isConfigured) {
    (async () => {
      await SYNC.init();

      // Đồng bộ phiên đăng nhập đã lưu trên trình duyệt
      if (currentUsername && currentPasswordHash) {
        const res = await SYNC.login(currentUsername, currentPasswordHash);
        if (res && res.ok) {
          cloudHydrated = true;
          clearTimeout(cloudSaveTimer);
          applyLoadedState({
            ...createDefaultUserData(),
            ...res.user,
            history: Array.isArray(res.user.history) && res.user.history.length ? res.user.history : userState.history
          });
        } else if (res && res.ok === false && res.error && !res.error.startsWith('Lỗi kết nối')) {
          clearTimeout(cloudSaveTimer);
          currentUsername = '';
          currentPasswordHash = '';
          cloudHydrated = true;
          setSessionUsername('');
          applyLoadedState(loadUserStateFor(''));
        }
      }

      // Đồng bộ cầu ban đầu cho Tài Xỉu & Crash
      const txNow = SYNC.getCurrentTxState();
      tx.roundId = txNow.roundId;
      tx.phase = txNow.phase;
      tx.secondsLeft = txNow.secondsLeft;
      tx.dice = txNow.dice;
      tx.history = SYNC.getTxHistory(txNow.roundId, 30);
      renderTxHistory();
      renderTxUI();

      const crNow = SYNC.getCurrentCrashState();
      game.roundId = crNow.roundId;
      roundIdEl.textContent = `#${game.roundId}`;
      userState.history = SYNC.getCrashHistory(crNow.roundId, 60);
      renderHistory();

      // Tải tin nhắn chat gần nhất (tất cả tin từ Supabase là real player -> màu vàng)
      const crashMsgs = await SYNC.loadRecentChat('crash', 25);
      if (crashMsgs.length) {
        chatMessagesEl.innerHTML = '';
        crashMsgs.forEach(m => appendChat(m.username, m.message, true));
      }
      const txMsgs = await SYNC.loadRecentChat('taixiu', 25);
      if (txMsgs.length) {
        txChatMessagesEl.innerHTML = '';
        txMsgs.forEach(m => txChatAppend(m.username, m.message, true));
      }

      // Nhận tin nhắn chat realtime (real player -> màu vàng)
      SYNC.subscribeChat(msg => {
        if (msg.room === 'crash') appendChat(msg.username, msg.message, true);
        else if (msg.room === 'taixiu') txChatAppend(msg.username, msg.message, true);
      });

      // Tải tổng tiền cược thật hiện tại của phiên (cho người vào giữa phiên cân cửa)
      refreshTxRoundPool(tx.roundId);

      // Nhận cược Tài Xỉu thật realtime từ người chơi khác
      SYNC.joinTxPoolChannel(evt => {
        if (evt.roundId !== tx.roundId) return;
        const amt = Math.max(0, Number(evt.amount) || 0);
        if (evt.side === 'tai') {
          tx.realTai += amt;
          tx.realPlayersTai += 1;
        } else if (evt.side === 'xiu') {
          tx.realXiu += amt;
          tx.realPlayersXiu += 1;
        }
        if (tx.baseTai || tx.baseXiu) {
          tx.poolTai = tx.baseTai + tx.realTai;
          tx.poolXiu = tx.baseXiu + tx.realXiu;
          tx.playersTai = tx.basePlayersTai + tx.realPlayersTai;
          tx.playersXiu = tx.basePlayersXiu + tx.realPlayersXiu;
        } else {
          if (evt.side === 'tai') { tx.poolTai += amt; tx.playersTai += 1; }
          else if (evt.side === 'xiu') { tx.poolXiu += amt; tx.playersXiu += 1; }
        }
        renderTxUI();
      });
    })();
  }

  // ==================== GAME: DÒ MÌN 4×4 (MINES) ====================
  // ==================== MINI-GAME STAGE SCALING (DÒ MÌN / VÒNG QUAY) ====================
  // Cùng cơ chế với fitStage() của Tiêm Kích F-35: sân khấu kích thước cố định
  // (--stage-w / --stage-h trong CSS) được co giãn bằng transform: scale() cho vừa
  // mọi màn hình, nên không bao giờ phải cuộn trang hay bị tràn khung hình.
  const miniStages = [];
  function fitMiniStage(stage) {
    const cs = getComputedStyle(stage.el);
    const sw = parseFloat(cs.getPropertyValue('--stage-w')) || 1040;
    const sh = parseFloat(cs.getPropertyValue('--stage-h')) || 500;
    stage.scale = Math.min(window.innerWidth / sw, window.innerHeight / sh);
    stage.el.style.setProperty('--stage-scale', stage.scale);
    if (stage.onFit) stage.onFit(stage.scale);
  }
  function registerMiniStage(el, onFit) {
    const stage = { el, onFit, scale: 1 };
    miniStages.push(stage);
    fitMiniStage(stage);
    return stage;
  }
  const refitMiniStages = () => miniStages.forEach(fitMiniStage);
  window.addEventListener('resize', refitMiniStages);
  window.addEventListener('orientationchange', () => setTimeout(refitMiniStages, 120));
  document.addEventListener('fullscreenchange', refitMiniStages);
  document.addEventListener('webkitfullscreenchange', refitMiniStages);

  const minesScreen = document.getElementById('mines-screen');
  if (minesScreen) {
    const MCFG = (window.GAME_CONFIG && window.GAME_CONFIG.mines) || {};
    const MINES_GRID_SIZE = Number(MCFG.gridSize) === 16 ? 16 : 16;
    const MINES_HOUSE_EDGE = typeof MCFG.houseEdge === 'number' ? MCFG.houseEdge : 0.96;
    const MINES_MIN_BET = typeof MCFG.minBet === 'number' ? MCFG.minBet : 5000;
    const MINES_PRESETS = Array.isArray(MCFG.presets) && MCFG.presets.length
      ? MCFG.presets
      : [
          { id: 'easy', name: 'DỄ (3 MÌN)', mines: 3 },
          { id: 'medium', name: 'VỪA (5 MÌN)', mines: 5 },
          { id: 'hard', name: 'KHÓ (7 MÌN)', mines: 7 },
          { id: 'expert', name: 'SIÊU KHÓ (10 MÌN)', mines: 10 }
        ];
    const MINES_BETS = [5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000, 5000000, 10000000];

    const minesGridEl = document.getElementById('mines-grid');
    const minesPresetsEl = document.getElementById('mines-presets');
    const minesCountValEl = document.getElementById('mines-count-val');
    const minesGoldValEl = document.getElementById('mines-gold-val');
    const minesBetInputEl = document.getElementById('mines-bet-input');
    const minesOpenedEl = document.getElementById('mines-opened-stat');
    const minesMultEl = document.getElementById('mines-mult-stat');
    const minesNextEl = document.getElementById('mines-next-stat');
    const minesActionBtn = document.getElementById('mines-action-btn');
    const minesLadderEl = document.getElementById('mines-ladder-rows');
    const GOLD_ICON_SVG = '<svg class="mine-gold-icon" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="#df9b00"/><polygon points="36,28 64,28 70,48 30,48" fill="#ffffff"/><polygon points="22,53 45,53 50,73 16,73" fill="#ffffff"/><polygon points="55,53 78,53 84,73 50,73" fill="#ffffff"/></svg>';
    const minesToastEl = document.getElementById('mines-toast');
    const minesBannerEl = document.getElementById('mines-result-banner');
    const minesBannerTitleEl = document.getElementById('mines-banner-title');
    const minesBannerSubEl = document.getElementById('mines-banner-sub');

    const mines = {
      active: false,
      mineCount: Math.max(1, Math.min(MINES_GRID_SIZE - 1, Number(MCFG.defaultMines) || 5)),
      bet: Math.max(MINES_MIN_BET, 10000),
      bombs: new Set(),
      revealed: new Set(),
      roundOver: false,
      toastTimer: 0,
      bannerTimer: 0
    };

    function calcMinesMult(safeRevealed, mineCount) {
      if (safeRevealed <= 0) return 1.0;
      let p = 1.0;
      for (let i = 0; i < safeRevealed; i++) {
        p *= (MINES_GRID_SIZE - i) / (MINES_GRID_SIZE - mineCount - i);
      }
      return Math.max(1.01, Math.floor(p * MINES_HOUSE_EDGE * 100) / 100);
    }

    function showMinesToast(msg, type = '') {
      minesToastEl.textContent = msg;
      minesToastEl.className = `mini-toast ${type}`;
      minesToastEl.classList.remove('hidden');
      clearTimeout(mines.toastTimer);
      mines.toastTimer = setTimeout(() => minesToastEl.classList.add('hidden'), 2400);
    }

    function showMinesBanner(title, sub, kind = 'win') {
      minesBannerTitleEl.textContent = title;
      minesBannerSubEl.textContent = sub;
      minesBannerEl.className = `mini-result-banner ${kind}`;
      minesBannerEl.classList.remove('hidden');
      clearTimeout(mines.bannerTimer);
      mines.bannerTimer = setTimeout(() => minesBannerEl.classList.add('hidden'), 2400);
    }

    function renderMinesPresets() {
      minesPresetsEl.innerHTML = '';
      MINES_PRESETS.forEach(p => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mines-preset-btn' + (mines.mineCount === p.mines ? ' active' : '');
        btn.textContent = p.name;
        btn.disabled = mines.active;
        btn.addEventListener('click', () => {
          if (mines.active) return;
          mines.mineCount = p.mines;
          playTone(540, 0.04, 'triangle', 0.05);
          renderMinesUI();
        });
        minesPresetsEl.appendChild(btn);
      });
    }

    function renderMinesLadder() {
      if (!minesLadderEl) return;
      const safeTotal = MINES_GRID_SIZE - mines.mineCount;
      minesLadderEl.innerHTML = '';
      const safeFound = (mines.active || mines.roundOver)
        ? Array.from(mines.revealed).filter(idx => !mines.bombs.has(idx)).length
        : 0;
      for (let k = safeTotal; k >= 1; k--) {
        const row = document.createElement('div');
        const classes = ['ladder-row'];
        if (k === safeTotal) classes.push('is-jackpot');
        if (k < safeFound) classes.push('is-cleared');
        else if (k === safeFound && safeFound > 0) classes.push('is-current');
        row.className = classes.join(' ');
        const payout = Math.round(mines.bet * calcMinesMult(k, mines.mineCount));
        row.innerHTML = `<span class="step">${k}</span><span class="val">${fmtNum(payout)}</span>`;
        minesLadderEl.appendChild(row);
      }
    }

    function renderMinesBoard() {
      minesGridEl.innerHTML = '';
      for (let i = 0; i < MINES_GRID_SIZE; i++) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'mine-tile';
        const isRev = mines.revealed.has(i);
        const isBomb = mines.bombs.has(i);

        if (isRev && !isBomb) {
          tile.classList.add('revealed', 'safe');
          tile.innerHTML = GOLD_ICON_SVG;
          tile.disabled = true;
        } else if (isRev && isBomb) {
          tile.classList.add('revealed', 'bomb');
          tile.innerHTML = '<span>💣</span><span class="tile-sub">MÌN</span>';
          tile.disabled = true;
        } else if (mines.roundOver) {
          tile.classList.add('peek');
          tile.innerHTML = isBomb ? '<span>💣</span>' : GOLD_ICON_SVG;
          tile.disabled = true;
        } else {
          tile.innerHTML = '<span>?</span>';
          tile.disabled = !mines.active;
          tile.addEventListener('click', () => handleMinesPick(i));
        }
        minesGridEl.appendChild(tile);
      }
    }

    function renderMinesUI() {
      const safeTotal = MINES_GRID_SIZE - mines.mineCount;
      const safeFound = Array.from(mines.revealed).filter(idx => !mines.bombs.has(idx)).length;
      const curMult = calcMinesMult(safeFound, mines.mineCount);
      const nextMult = safeFound < safeTotal ? calcMinesMult(safeFound + 1, mines.mineCount) : curMult;

      minesCountValEl.textContent = String(mines.mineCount);
      minesGoldValEl.textContent = String(safeTotal);
      minesOpenedEl.textContent = `${safeFound} / ${safeTotal}`;
      minesMultEl.textContent = `${curMult.toFixed(2)}x`;
      minesNextEl.textContent = safeFound < safeTotal ? `${nextMult.toFixed(2)}x` : 'MAX';

      if (document.activeElement !== minesBetInputEl) {
        minesBetInputEl.value = fmtNum(mines.bet);
      }

      document.getElementById('mines-count-minus').disabled = mines.active || mines.mineCount <= 1;
      document.getElementById('mines-count-plus').disabled = mines.active || mines.mineCount >= MINES_GRID_SIZE - 1;
      document.getElementById('mines-bet-minus').disabled = mines.active;
      document.getElementById('mines-bet-plus').disabled = mines.active;
      minesBetInputEl.disabled = mines.active;
      document.querySelectorAll('.mines-chip').forEach(btn => {
        btn.disabled = mines.active;
        const b = Number(btn.dataset.bet);
        btn.classList.toggle('active', b === mines.bet);
      });

      if (mines.active) {
        if (safeFound > 0) {
          const payout = Math.round(mines.bet * curMult);
          minesActionBtn.className = 'mines-action-btn cashout';
          minesActionBtn.textContent = `RÚT ${fmtNum(payout)}đ (${curMult.toFixed(2)}x)`;
          minesActionBtn.disabled = false;
        } else {
          minesActionBtn.className = 'mines-action-btn cashout';
          minesActionBtn.textContent = 'CHỌN 1 Ô ĐỂ ĐÀO...';
          minesActionBtn.disabled = true;
        }
      } else {
        minesActionBtn.className = 'mines-action-btn start';
        minesActionBtn.textContent = `BẮT ĐẦU ĐÀO • ${fmtNum(mines.bet)}đ`;
        minesActionBtn.disabled = false;
      }

      renderMinesPresets();
      renderMinesLadder();
      renderMinesBoard();
    }

    function startMinesRound() {
      const parsed = parseBetInput(minesBetInputEl.value);
      if (parsed >= MINES_MIN_BET) mines.bet = parsed;
      if (mines.bet < MINES_MIN_BET) {
        return showMinesToast(`Mức cược tối thiểu là ${fmtNum(MINES_MIN_BET)}đ!`, 'error');
      }
      if (userState.balance < mines.bet) {
        return showMinesToast('Số dư không đủ để cược!', 'error');
      }
      userState.balance -= mines.bet;
      userState.totalBets += 1;
      mines.betPromise = secActive() ? secPlaceBet('mines', mines.bet, Date.now(), String(mines.mineCount)).then(res => {
        if (res && !res.ok) {
          showMinesToast(res.error || 'Không đặt cược được!', 'error');
          return null;
        }
        return res;
      }) : null;
      syncBalanceAndStats(secActive());

      mines.bombs = new Set();
      while (mines.bombs.size < mines.mineCount) {
        mines.bombs.add(Math.floor(Math.random() * MINES_GRID_SIZE));
      }
      mines.revealed = new Set();
      mines.active = true;
      mines.roundOver = false;
      minesBannerEl.classList.add('hidden');
      playTone(480, 0.08, 'triangle', 0.08);
      renderMinesUI();
    }

    function cashoutMines() {
      if (!mines.active) return;
      const safeFound = Array.from(mines.revealed).filter(idx => !mines.bombs.has(idx)).length;
      if (safeFound < 1) return;
      const mult = calcMinesMult(safeFound, mines.mineCount);
      const payout = Math.round(mines.bet * mult);
      userState.balance += payout;
      if (mult > userState.bestMult) userState.bestMult = mult;
      mines.active = false;
      mines.roundOver = true;
      if (mines.betPromise) {
        const bp = mines.betPromise;
        mines.betPromise = null;
        secSettleBet(bp, 'won', Number(mult.toFixed(4)));
      }
      syncBalanceAndStats(secActive());
      playCashoutSound(payout);
      showMinesBanner(`+${fmtNum(payout)}đ`, `Rút thành công • ${mult.toFixed(2)}x`, 'win');
      showMinesToast(`Húp ${fmtNum(payout)}đ!`, 'win');
      renderMinesUI();
    }

    function handleMinesPick(idx) {
      if (!mines.active || mines.revealed.has(idx)) return;
      mines.revealed.add(idx);

      if (mines.bombs.has(idx)) {
        mines.active = false;
        mines.roundOver = true;
        playTone(130, 0.32, 'sawtooth', 0.14);
        if (mines.betPromise) {
          const bp = mines.betPromise;
          mines.betPromise = null;
          secSettleBet(bp, 'lost', 0);
        }
        showMinesBanner('NỔ MÌN!', `Mất ${fmtNum(mines.bet)}đ`, 'loss');
        showMinesToast('Đào trúng mìn rồi! Thử lại tay sau nhé.', 'error');
        renderMinesUI();
        return;
      }

      const safeTotal = MINES_GRID_SIZE - mines.mineCount;
      const safeFound = Array.from(mines.revealed).filter(i => !mines.bombs.has(i)).length;
      playTone(520 + safeFound * 55, 0.09, 'triangle', 0.08);

      if (safeFound >= safeTotal) {
        cashoutMines();
        return;
      }
      renderMinesUI();
    }

    const minesStageCtl = registerMiniStage(document.getElementById('mines-stage-root'));

    function enterMinesGame() {
      lobbyScreen.classList.remove('active');
      gameScreen.classList.remove('active');
      strikerScreen.classList.remove('active');
      flappyScreen.classList.remove('active');
      document.getElementById('wheel-screen')?.classList.remove('active');
      minesScreen.classList.add('active');
      fitMiniStage(minesStageCtl);
      syncBalanceAndStats(true);
      renderMinesUI();
    }

    function exitMinesGame() {
      minesScreen.classList.remove('active');
      lobbyScreen.classList.add('active');
      syncBalanceAndStats(true);
    }

    document.getElementById('card-mines')?.addEventListener('click', enterMinesGame);
    document.getElementById('btn-mines-back')?.addEventListener('click', exitMinesGame);
    document.getElementById('btn-mines-rotate-back')?.addEventListener('click', exitMinesGame);
    minesActionBtn.addEventListener('click', () => {
      if (mines.active) cashoutMines();
      else startMinesRound();
    });
    document.getElementById('mines-count-minus').addEventListener('click', () => {
      if (mines.active || mines.mineCount <= 1) return;
      mines.mineCount -= 1;
      renderMinesUI();
    });
    document.getElementById('mines-count-plus').addEventListener('click', () => {
      if (mines.active || mines.mineCount >= MINES_GRID_SIZE - 1) return;
      mines.mineCount += 1;
      renderMinesUI();
    });
    document.getElementById('mines-bet-minus').addEventListener('click', () => {
      if (mines.active) return;
      const prev = MINES_BETS.slice().reverse().find(v => v < mines.bet);
      mines.bet = prev || MINES_MIN_BET;
      renderMinesUI();
    });
    document.getElementById('mines-bet-plus').addEventListener('click', () => {
      if (mines.active) return;
      const next = MINES_BETS.find(v => v > mines.bet);
      mines.bet = next || MINES_BETS[MINES_BETS.length - 1];
      renderMinesUI();
    });
    minesBetInputEl.addEventListener('input', () => {
      const val = parseBetInput(minesBetInputEl.value);
      minesBetInputEl.value = val ? fmtNum(val) : '';
      if (val >= MINES_MIN_BET) mines.bet = val;
    });
    minesBetInputEl.addEventListener('blur', () => {
      const val = parseBetInput(minesBetInputEl.value);
      mines.bet = Math.max(MINES_MIN_BET, val || MINES_MIN_BET);
      renderMinesUI();
    });
    document.querySelectorAll('.mines-chip[data-bet]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (mines.active) return;
        const addVal = Number(btn.dataset.bet) || 0;
        const nextBet = mines.bet + addVal;
        mines.bet = userState.balance > 0 ? Math.min(nextBet, Math.max(MINES_MIN_BET, userState.balance)) : nextBet;
        playTone(500, 0.04, 'sine', 0.04);
        renderMinesUI();
      });
    });
    document.getElementById('mines-bet-reset')?.addEventListener('click', () => {
      if (mines.active) return;
      mines.bet = MINES_MIN_BET;
      playTone(380, 0.04, 'sine', 0.04);
      renderMinesUI();
    });
    document.getElementById('mines-bet-allin')?.addEventListener('click', () => {
      if (mines.active) return;
      if (userState.balance < MINES_MIN_BET) {
        return showMinesToast(`Số dư dưới ${fmtNum(MINES_MIN_BET)}đ không thể ALL-IN!`, 'error');
      }
      mines.bet = userState.balance;
      renderMinesUI();
    });

    const lobbyMinesOnlineEl = document.getElementById('lobby-mines-online');
    const lobbyMinesPoolEl = document.getElementById('lobby-mines-pool');
    setInterval(() => {
      if (lobbyMinesOnlineEl) lobbyMinesOnlineEl.textContent = String(165 + Math.floor(Math.random() * 48));
      if (lobbyMinesPoolEl) lobbyMinesPoolEl.textContent = fmtNum(52000000 + Math.floor(Math.random() * 9500000));
    }, 3400);

    renderMinesUI();
  }

  // ==================== GAME: VÒNG QUAY MAY MẮN (LUCKY WHEEL) ====================
  const wheelScreen = document.getElementById('wheel-screen');
  if (wheelScreen) {
    const WCFG = (window.GAME_CONFIG && window.GAME_CONFIG.wheel) || {};
    const WHEEL_MIN_BET = typeof WCFG.minBet === 'number' ? WCFG.minBet : 5000;
    const WHEEL_SEGMENTS = Array.isArray(WCFG.segments) && WCFG.segments.length >= 4
      ? WCFG.segments
      : [
          { label: 'x0', mult: 0, weight: 22, color: '#27272a', textColor: '#a1a1aa' },
          { label: 'x1.2', mult: 1.2, weight: 20, color: '#0f766e', textColor: '#f0fdfa' },
          { label: 'x0.5', mult: 0.5, weight: 16, color: '#334155', textColor: '#e2e8f0' },
          { label: 'x2', mult: 2, weight: 13, color: '#b45309', textColor: '#fef3c7' },
          { label: 'x0', mult: 0, weight: 20, color: '#1f2937', textColor: '#9ca3af' },
          { label: 'x1.5', mult: 1.5, weight: 16, color: '#15803d', textColor: '#dcfce7' },
          { label: 'x3', mult: 3, weight: 7, color: '#7c2d12', textColor: '#ffedd5' },
          { label: 'x0.5', mult: 0.5, weight: 15, color: '#334155', textColor: '#e2e8f0' },
          { label: 'x5', mult: 5, weight: 3.5, color: '#6d28d9', textColor: '#f5f3ff' },
          { label: 'x1.2', mult: 1.2, weight: 19, color: '#0e7490', textColor: '#ecfeff' },
          { label: 'x0', mult: 0, weight: 20, color: '#27272a', textColor: '#a1a1aa' },
          { label: 'x10', mult: 10, weight: 1.2, color: '#d97706', textColor: '#fef9c3' }
        ];
    const WHEEL_BETS = [5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000, 5000000, 10000000];

    const wheelCanvas = document.getElementById('wheel-canvas');
    const wCtx = wheelCanvas.getContext('2d');
    const wheelBetInputEl = document.getElementById('wheel-bet-input');
    const wheelSpinBtn = document.getElementById('wheel-spin-btn');
    const wheelCenterBtn = document.getElementById('wheel-center-btn');
    const wheelHistoryEl = document.getElementById('wheel-history-strip');
    const wheelLegendEl = document.getElementById('wheel-legend');
    const wheelToastEl = document.getElementById('wheel-toast');
    const wheelBannerEl = document.getElementById('wheel-result-banner');
    const wheelBannerTitleEl = document.getElementById('wheel-banner-title');
    const wheelBannerSubEl = document.getElementById('wheel-banner-sub');

    const wheel = {
      bet: Math.max(WHEEL_MIN_BET, 10000),
      angle: 0,
      spinning: false,
      history: [],
      lastTickIdx: -1,
      winIdx: -1,           // ô vừa trúng (để tô sáng sau khi quay xong)
      toastTimer: 0,
      bannerTimer: 0
    };
    const WHEEL_LOGICAL = 440;  // hệ toạ độ vẽ cố định; canvas được scale theo độ phân giải thật
    const reduceMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');

    function showWheelToast(msg, type = '') {
      wheelToastEl.textContent = msg;
      wheelToastEl.className = `mini-toast ${type}`;
      wheelToastEl.classList.remove('hidden');
      clearTimeout(wheel.toastTimer);
      wheel.toastTimer = setTimeout(() => wheelToastEl.classList.add('hidden'), 2400);
    }

    function showWheelBanner(title, sub, kind = 'win') {
      wheelBannerTitleEl.textContent = title;
      wheelBannerSubEl.textContent = sub;
      wheelBannerEl.className = `mini-result-banner ${kind}`;
      wheelBannerEl.classList.remove('hidden');
      clearTimeout(wheel.bannerTimer);
      wheel.bannerTimer = setTimeout(() => wheelBannerEl.classList.add('hidden'), 2300);
    }

    function drawWheel() {
      const size = WHEEL_LOGICAL;
      const k = wheelCanvas.width / size;
      wCtx.setTransform(k, 0, 0, k, 0, 0);
      const cx = size / 2;
      const cy = size / 2;
      const r = 192;
      const n = WHEEL_SEGMENTS.length;
      const slice = (Math.PI * 2) / n;

      wCtx.clearRect(0, 0, size, size);

      // Viền vàng ngoài (bezel) + vành tối chứa đèn
      const bezel = wCtx.createLinearGradient(0, 0, size, size);
      bezel.addColorStop(0, '#fde68a');
      bezel.addColorStop(0.5, '#b45309');
      bezel.addColorStop(1, '#fde68a');
      wCtx.beginPath();
      wCtx.arc(cx, cy, 219, 0, Math.PI * 2);
      wCtx.fillStyle = bezel;
      wCtx.fill();
      wCtx.beginPath();
      wCtx.arc(cx, cy, 208, 0, Math.PI * 2);
      wCtx.fillStyle = '#3b1d06';
      wCtx.fill();
      wCtx.lineWidth = 2;
      wCtx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
      wCtx.stroke();

      // Các ô thưởng (màu lấy từ config, thêm lớp bóng để có chiều sâu)
      const shade = wCtx.createRadialGradient(cx, cy, 20, cx, cy, r);
      shade.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
      shade.addColorStop(0.6, 'rgba(0, 0, 0, 0)');
      shade.addColorStop(1, 'rgba(255, 255, 255, 0.14)');
      for (let i = 0; i < n; i++) {
        const seg = WHEEL_SEGMENTS[i];
        const start = wheel.angle + i * slice - Math.PI / 2;
        const end = start + slice;

        wCtx.beginPath();
        wCtx.moveTo(cx, cy);
        wCtx.arc(cx, cy, r, start, end);
        wCtx.closePath();
        wCtx.fillStyle = seg.color || '#334155';
        wCtx.fill();
        wCtx.fillStyle = shade;
        wCtx.fill();
        wCtx.lineWidth = 2;
        wCtx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        wCtx.stroke();

        // Nhãn hệ số (có viền tối để dễ đọc trên mọi màu nền)
        wCtx.save();
        wCtx.translate(cx, cy);
        wCtx.rotate(start + slice / 2);
        wCtx.textAlign = 'right';
        wCtx.textBaseline = 'middle';
        wCtx.font = `900 ${seg.mult >= 5 ? 26 : 23}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
        wCtx.lineJoin = 'round';
        wCtx.lineWidth = 4;
        wCtx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        wCtx.strokeText(seg.label, r - 20, 0);
        wCtx.fillStyle = seg.textColor || '#fff';
        wCtx.fillText(seg.label, r - 20, 0);
        wCtx.restore();
      }

      // Tô sáng ô vừa trúng (không chỉ dựa vào màu: có viền vàng + lớp sáng)
      if (wheel.winIdx >= 0 && !wheel.spinning) {
        const start = wheel.angle + wheel.winIdx * slice - Math.PI / 2;
        wCtx.beginPath();
        wCtx.moveTo(cx, cy);
        wCtx.arc(cx, cy, r, start, start + slice);
        wCtx.closePath();
        wCtx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        wCtx.fill();
        wCtx.lineWidth = 4;
        wCtx.strokeStyle = '#fde047';
        wCtx.stroke();
      }

      // Đèn viền: nhấp nháy đuổi nhau khi đang quay (đứng yên nếu bật giảm chuyển động)
      const phase = wheel.spinning && !reduceMotionMQ.matches ? Math.floor(performance.now() / 90) : 0;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const lit = (i + phase) % 2 === 0;
        const bx = cx + Math.cos(a) * 200;
        const by = cy + Math.sin(a) * 200;
        if (lit) {
          // Quầng sáng vẽ tay (nhẹ hơn shadowBlur nhiều trên điện thoại yếu)
          wCtx.beginPath();
          wCtx.arc(bx, by, 8.5, 0, Math.PI * 2);
          wCtx.fillStyle = 'rgba(250, 204, 21, 0.32)';
          wCtx.fill();
        }
        wCtx.beginPath();
        wCtx.arc(bx, by, 4.4, 0, Math.PI * 2);
        wCtx.fillStyle = lit ? '#fef08a' : '#92400e';
        wCtx.fill();
      }

      // Trục giữa (nút QUAY HTML nằm đè lên đây)
      const hub = wCtx.createRadialGradient(cx - 10, cy - 10, 6, cx, cy, 58);
      hub.addColorStop(0, '#78350f');
      hub.addColorStop(1, '#1c0a02');
      wCtx.beginPath();
      wCtx.arc(cx, cy, 58, 0, Math.PI * 2);
      wCtx.fillStyle = hub;
      wCtx.fill();
      wCtx.lineWidth = 5;
      wCtx.strokeStyle = '#facc15';
      wCtx.stroke();
    }

    // Canvas nét trên mọi màn hình: độ phân giải thật = kích thước hiển thị × scale sân khấu × DPR
    function resizeWheelCanvas(stageScale) {
      const cssPx = wheelCanvas.clientWidth * (stageScale || 1);
      const px = Math.max(WHEEL_LOGICAL, Math.min(1200, Math.round(cssPx * (window.devicePixelRatio || 1))));
      if (wheelCanvas.width !== px) {
        wheelCanvas.width = px;
        wheelCanvas.height = px;
      }
      drawWheel();
    }

    function renderWheelLegend() {
      const seen = new Map();
      WHEEL_SEGMENTS.forEach(seg => {
        if (!seen.has(seg.label)) seen.set(seg.label, seg);
      });
      wheelLegendEl.innerHTML = '';
      Array.from(seen.values())
        .sort((a, b) => a.mult - b.mult)
        .forEach(seg => {
          const item = document.createElement('div');
          item.className = 'wheel-legend-item';
          item.style.background = seg.color;
          item.style.color = seg.textColor || '#fff';
          item.textContent = seg.label;
          wheelLegendEl.appendChild(item);
        });
    }

    function renderWheelHistory() {
      wheelHistoryEl.innerHTML = '';
      wheel.history.slice(0, 12).forEach(mult => {
        const pill = document.createElement('span');
        const cls = mult <= 0 ? 'zero' : (mult >= 3 ? 'big' : 'win');
        pill.className = `wheel-hist-pill ${cls}`;
        pill.textContent = `x${mult}`;
        wheelHistoryEl.appendChild(pill);
      });
    }

    function renderWheelUI() {
      if (document.activeElement !== wheelBetInputEl) {
        wheelBetInputEl.value = fmtNum(wheel.bet);
      }
      wheelScreen.classList.toggle('is-spinning', wheel.spinning);
      wheelSpinBtn.disabled = wheel.spinning;
      wheelCenterBtn.disabled = wheel.spinning;
      wheelBetInputEl.disabled = wheel.spinning;
      wheelSpinBtn.textContent = wheel.spinning ? 'ĐANG QUAY...' : `QUAY NGAY • ${fmtNum(wheel.bet)}đ`;
      document.querySelectorAll('.wheel-chip').forEach(btn => {
        btn.disabled = wheel.spinning;
        btn.classList.toggle('active', Number(btn.dataset.bet) === wheel.bet);
      });
      renderWheelHistory();
      drawWheel();
    }

    function pickWheelWinnerIdx() {
      const total = WHEEL_SEGMENTS.reduce((acc, s) => acc + Math.max(0, Number(s.weight) || 0), 0);
      let r = Math.random() * total;
      for (let i = 0; i < WHEEL_SEGMENTS.length; i++) {
        r -= Math.max(0, Number(WHEEL_SEGMENTS[i].weight) || 0);
        if (r <= 0) return i;
      }
      return 0;
    }

    function spinWheel(spinDir = 1, speedBoost = 0) {
      if (wheel.spinning) return;
      const parsed = parseBetInput(wheelBetInputEl.value);
      if (parsed >= WHEEL_MIN_BET) wheel.bet = parsed;
      if (wheel.bet < WHEEL_MIN_BET) {
        return showWheelToast(`Mức cược tối thiểu là ${fmtNum(WHEEL_MIN_BET)}đ!`, 'error');
      }
      if (userState.balance < wheel.bet) {
        return showWheelToast('Số dư không đủ để quay!', 'error');
      }

      userState.balance -= wheel.bet;
      userState.totalBets += 1;
      wheel.betPromise = secActive() ? secPlaceBet('wheel', wheel.bet, Date.now(), '').then(res => {
        if (res && !res.ok) {
          showWheelToast(res.error || 'Không đặt cược được!', 'error');
          return null;
        }
        return res;
      }) : null;
      syncBalanceAndStats(secActive());

      const winnerIdx = pickWheelWinnerIdx();
      const seg = WHEEL_SEGMENTS[winnerIdx];
      const n = WHEEL_SEGMENTS.length;
      const slice = (Math.PI * 2) / n;
      // Target angle so center of winnerIdx lands at pointer (-PI/2)
      const jitter = (Math.random() - 0.5) * slice * 0.65;
      const targetMod = (-(winnerIdx + 0.5) * slice + jitter) % (Math.PI * 2);
      const startAngle = wheel.angle;
      const curMod = startAngle % (Math.PI * 2);
      const dir = spinDir < 0 ? -1 : 1;
      let deltaMod = (targetMod - curMod) % (Math.PI * 2);
      if (dir > 0 && deltaMod < 0) deltaMod += Math.PI * 2;
      if (dir < 0 && deltaMod > 0) deltaMod -= Math.PI * 2;
      // Người dùng bật "giảm chuyển động": quay ngắn hơn, kết quả vẫn giữ nguyên
      const reduceMotion = reduceMotionMQ.matches;
      const extraTurns = reduceMotion ? 2 : 5 + Math.min(4, Math.floor(speedBoost * 2.5)) + Math.floor(Math.random() * 2);
      const endAngle = startAngle + dir * (extraTurns * Math.PI * 2) + deltaMod;
      const duration = reduceMotion ? 1200 : Math.min(5400, 4000 + Math.round(speedBoost * 450));
      const t0 = performance.now();

      wheel.spinning = true;
      wheel.winIdx = -1;
      wheel.lastTickIdx = -1;
      wheelBannerEl.classList.add('hidden');
      renderWheelUI();

      function step(now) {
        const p = Math.min(1, (now - t0) / duration);
        const eased = 1 - Math.pow(1 - p, 3.2);
        wheel.angle = startAngle + (endAngle - startAngle) * eased;
        drawWheel();

        // Tick sound when crossing segments
        const norm = ((-wheel.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const idx = Math.floor(norm / slice) % n;
        if (idx !== wheel.lastTickIdx) {
          wheel.lastTickIdx = idx;
          playTone(720 - p * 220, 0.025, 'triangle', 0.035);
        }

        if (p < 1) {
          requestAnimationFrame(step);
        } else {
          wheel.spinning = false;
          wheel.winIdx = winnerIdx;
          wheel.history.unshift(seg.mult);
          const payout = Math.round(wheel.bet * seg.mult);
          if (payout > 0) {
            userState.balance += payout;
            if (seg.mult > userState.bestMult) userState.bestMult = seg.mult;
            if (wheel.betPromise) {
              const bp = wheel.betPromise;
              wheel.betPromise = null;
              secSettleBet(bp, 'won', Number(seg.mult));
            }
            syncBalanceAndStats(secActive());
            playCashoutSound(payout);
            showWheelBanner(`+${fmtNum(payout)}đ`, `Trúng ô ${seg.label}!`, 'win');
            showWheelToast(`Trúng ${seg.label}! Cộng ${fmtNum(payout)}đ`, 'win');
          } else {
            if (wheel.betPromise) {
              const bp = wheel.betPromise;
              wheel.betPromise = null;
              secSettleBet(bp, 'lost', 0);
            }
            syncBalanceAndStats(secActive());
            playTone(170, 0.24, 'sawtooth', 0.1);
            showWheelBanner('x0', `Chúc may mắn tay sau!`, 'loss');
            showWheelToast('Ô x0 rồi, thử quay lại nhé!', 'error');
          }
          renderWheelUI();
        }
      }
      requestAnimationFrame(step);
    }

    const wheelStageCtl = registerMiniStage(document.getElementById('wheel-stage-root'), resizeWheelCanvas);

    function enterWheelGame() {
      lobbyScreen.classList.remove('active');
      gameScreen.classList.remove('active');
      strikerScreen.classList.remove('active');
      flappyScreen.classList.remove('active');
      document.getElementById('mines-screen')?.classList.remove('active');
      wheelScreen.classList.add('active');
      fitMiniStage(wheelStageCtl);
      syncBalanceAndStats(true);
      renderWheelUI();
    }

    function exitWheelGame() {
      if (wheel.spinning) return;
      wheelScreen.classList.remove('active');
      lobbyScreen.classList.add('active');
      syncBalanceAndStats(true);
    }

    document.getElementById('card-wheel')?.addEventListener('click', enterWheelGame);
    document.getElementById('btn-wheel-back')?.addEventListener('click', exitWheelGame);
    document.getElementById('btn-wheel-rotate-back')?.addEventListener('click', exitWheelGame);
    wheelSpinBtn.addEventListener('click', () => spinWheel(1, 0));
    wheelCenterBtn.addEventListener('click', () => spinWheel(1, 0));
    document.getElementById('wheel-bet-minus').addEventListener('click', () => {
      if (wheel.spinning) return;
      const prev = WHEEL_BETS.slice().reverse().find(v => v < wheel.bet);
      wheel.bet = prev || WHEEL_MIN_BET;
      renderWheelUI();
    });
    document.getElementById('wheel-bet-plus').addEventListener('click', () => {
      if (wheel.spinning) return;
      const next = WHEEL_BETS.find(v => v > wheel.bet);
      wheel.bet = next || WHEEL_BETS[WHEEL_BETS.length - 1];
      renderWheelUI();
    });
    wheelBetInputEl.addEventListener('input', () => {
      const val = parseBetInput(wheelBetInputEl.value);
      wheelBetInputEl.value = val ? fmtNum(val) : '';
      if (val >= WHEEL_MIN_BET) wheel.bet = val;
    });
    wheelBetInputEl.addEventListener('blur', () => {
      const val = parseBetInput(wheelBetInputEl.value);
      wheel.bet = Math.max(WHEEL_MIN_BET, val || WHEEL_MIN_BET);
      renderWheelUI();
    });
    document.querySelectorAll('.wheel-chip[data-bet]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (wheel.spinning) return;
        const addVal = Number(btn.dataset.bet) || 0;
        const nextBet = wheel.bet + addVal;
        wheel.bet = userState.balance > 0 ? Math.min(nextBet, Math.max(WHEEL_MIN_BET, userState.balance)) : nextBet;
        playTone(500, 0.04, 'sine', 0.04);
        renderWheelUI();
      });
    });
    document.getElementById('wheel-bet-reset')?.addEventListener('click', () => {
      if (wheel.spinning) return;
      wheel.bet = WHEEL_MIN_BET;
      playTone(380, 0.04, 'sine', 0.04);
      renderWheelUI();
    });

    // Kéo bánh xe bằng tay / chuột để quay (drag-to-spin)
    let wDragActive = false;
    let wLastPointerAngle = 0;
    let wSamples = [];

    function getCanvasPointerAngle(ev) {
      const rect = wheelCanvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return Math.atan2(ev.clientY - cy, ev.clientX - cx);
    }

    function unwrapAngleDelta(curr, prev) {
      let d = curr - prev;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    }

    wheelCanvas.addEventListener('pointerdown', ev => {
      if (wheel.spinning) return;
      wDragActive = true;
      wheel.winIdx = -1;
      wLastPointerAngle = getCanvasPointerAngle(ev);
      wSamples = [{ t: performance.now(), d: 0 }];
      wheelCanvas.classList.add('dragging');
      wheelCanvas.setPointerCapture?.(ev.pointerId);
      wheelBannerEl.classList.add('hidden');
    });

    wheelCanvas.addEventListener('pointermove', ev => {
      if (!wDragActive || wheel.spinning) return;
      const a = getCanvasPointerAngle(ev);
      const d = unwrapAngleDelta(a, wLastPointerAngle);
      wLastPointerAngle = a;
      wheel.angle += d;
      drawWheel();

      const now = performance.now();
      wSamples.push({ t: now, d });
      while (wSamples.length > 1 && now - wSamples[0].t > 120) wSamples.shift();

      const slice = (Math.PI * 2) / WHEEL_SEGMENTS.length;
      const norm = ((-wheel.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const idx = Math.floor(norm / slice) % WHEEL_SEGMENTS.length;
      if (idx !== wheel.lastTickIdx) {
        wheel.lastTickIdx = idx;
        playTone(680, 0.02, 'triangle', 0.03);
      }
    });

    function endWheelDrag(ev) {
      if (!wDragActive) return;
      wDragActive = false;
      wheelCanvas.classList.remove('dragging');
      wheelCanvas.releasePointerCapture?.(ev.pointerId);

      const now = performance.now();
      const recent = wSamples.filter(s => now - s.t <= 140);
      let totalD = 0;
      let dt = 16;
      if (recent.length >= 2) {
        totalD = recent.reduce((acc, s) => acc + s.d, 0);
        dt = Math.max(16, recent[recent.length - 1].t - recent[0].t);
      }
      const velocity = totalD / dt; // rad / ms
      if (Math.abs(velocity) >= 0.0022 && Math.abs(totalD) >= 0.14) {
        const dir = velocity >= 0 ? 1 : -1;
        const boost = Math.min(2.5, Math.abs(velocity) / 0.008);
        spinWheel(dir, boost);
      }
    }

    wheelCanvas.addEventListener('pointerup', endWheelDrag);
    wheelCanvas.addEventListener('pointercancel', endWheelDrag);
    document.getElementById('wheel-bet-allin')?.addEventListener('click', () => {
      if (wheel.spinning) return;
      if (userState.balance < WHEEL_MIN_BET) {
        return showWheelToast(`Số dư dưới ${fmtNum(WHEEL_MIN_BET)}đ không thể ALL-IN!`, 'error');
      }
      wheel.bet = userState.balance;
      renderWheelUI();
    });

    const lobbyWheelOnlineEl = document.getElementById('lobby-wheel-online');
    const lobbyWheelPoolEl = document.getElementById('lobby-wheel-pool');
    setInterval(() => {
      if (lobbyWheelOnlineEl) lobbyWheelOnlineEl.textContent = String(195 + Math.floor(Math.random() * 52));
      if (lobbyWheelPoolEl) lobbyWheelPoolEl.textContent = fmtNum(84000000 + Math.floor(Math.random() * 9500000));
    }, 3600);

    renderWheelLegend();
    renderWheelUI();
  }


  // Cầu nối cho các game viết ở file riêng (Sicbo...): dùng chung số dư, âm thanh và sân khấu co giãn
  window.SunHost = {
    userState, saveState, syncBalanceAndStats, playTone, playCashoutSound, fmtNum,
    playDiceRollSound, playDiceLandSound, playChipSound, playRefundSound,
    registerMiniStage, fitMiniStage, getRealLeaderboard,
    getUsername: () => currentUsername,
    setBgmSuspended,
    getLevelBadge: () => (document.getElementById('dock-lvl-badge') || {}).textContent || 'G'
  };
})();

// ==================== DRAG-SCROLL (chuột kéo ngang/dọc thay thanh cuộn) ====================
(() => {
  'use strict';
  const THRESHOLD = 5;
  function enableDragScroll(el, axis) {
    el.setAttribute('data-dragscroll', axis);
    let down = false, dragging = false, pid = null, sx = 0, sy = 0, sl = 0, st = 0, kx = 1, ky = 1;
    let lastX = 0, lastY = 0, lastT = 0, vx = 0, vy = 0, raf = 0;

    el.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (e.target.closest('input, textarea, select, [data-nodrag]')) return;
      cancelAnimationFrame(raf);
      down = true; dragging = false; pid = e.pointerId;
      sx = lastX = e.clientX; sy = lastY = e.clientY; sl = el.scrollLeft; st = el.scrollTop;
      lastT = performance.now(); vx = vy = 0;
      const r = el.getBoundingClientRect();
      kx = el.offsetWidth ? r.width / el.offsetWidth : 1;
      ky = el.offsetHeight ? r.height / el.offsetHeight : 1;
    });

    el.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragging) {
        if (Math.hypot(dx, dy) < THRESHOLD) return;
        dragging = true; el.classList.add('is-dragscrolling'); el.style.scrollSnapType = 'none';
        try { el.setPointerCapture(pid); } catch (_) {}
      }
      if (axis !== 'y') el.scrollLeft = sl - dx / kx;
      if (axis !== 'x') el.scrollTop = st - dy / ky;
      const now = performance.now(), dt = Math.max(1, now - lastT);
      vx = (e.clientX - lastX) / dt / kx; vy = (e.clientY - lastY) / dt / ky;
      lastX = e.clientX; lastY = e.clientY; lastT = now;
    });

    function end() {
      if (!down) return;
      down = false;
      if (!dragging) return;
      dragging = false;
      try { el.releasePointerCapture(pid); } catch (_) {}
      el.classList.remove('is-dragscrolling');
      const swallow = ev => { ev.stopPropagation(); ev.preventDefault(); };
      el.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => el.removeEventListener('click', swallow, true), 0);
      if (performance.now() - lastT > 80) vx = vy = 0;
      const step = () => {
        vx *= 0.94; vy *= 0.94;
        const l0 = el.scrollLeft, t0 = el.scrollTop;
        if (axis !== 'y') el.scrollLeft -= vx * 16;
        if (axis !== 'x') el.scrollTop -= vy * 16;
        if ((Math.abs(vx) > 0.02 || Math.abs(vy) > 0.02) && (el.scrollLeft !== l0 || el.scrollTop !== t0)) raf = requestAnimationFrame(step);
        else el.style.scrollSnapType = '';
      };
      raf = requestAnimationFrame(step);
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  [
    ['.lobby-showcase-row', 'x'],
    ['#history-strip', 'x'],
    ['#players-list', 'y'],
    ['#chat-messages', 'y'],
    ['.history-dropdown', 'y'],
    ['.tx-chat-messages', 'y'],
    ['.modal-card', 'y']
  ].forEach(([sel, axis]) => document.querySelectorAll(sel).forEach(el => enableDragScroll(el, axis)));
})();
/* =====================================================================
 * SKYACE MINIGAME — SUPABASE SYNC HELPER
 * Điền SUPABASE_URL và SUPABASE_ANON_KEY từ:
 * Supabase Dashboard -> Project Settings -> API
 * ===================================================================== */
(() => {
  'use strict';

  const SUPABASE_CONFIG = {
    url: 'https://sxayjwiuaudqnuktzzuf.supabase.co',
    anonKey: 'sb_publishable_VCLMnIafsADCBexv3gvMQQ_fjusTIcI'
  };

  const isConfigured =
    typeof window.supabase !== 'undefined' &&
    SUPABASE_CONFIG.url &&
    SUPABASE_CONFIG.anonKey &&
    !SUPABASE_CONFIG.url.includes('YOUR_PROJECT_REF') &&
    !SUPABASE_CONFIG.anonKey.includes('YOUR_SUPABASE_ANON_KEY');
  const client = isConfigured
    ? window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey)
    : null;

  // Đồng bộ đồng hồ & seed chung giữa mọi thiết bị
  const syncState = {
    enabled: !!client,
    ready: false,
    seed: 'skyace_local_fallback_seed',
    epochMs: 1700000000000,
    clockOffsetMs: 0 // serverNow - Date.now()
  };

  // ==================== DETERMINISTIC PRNG (CÙNG CẦU MỌI MÁY) ====================
  function fnv1a32(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function seededRand(label) {
    let x = fnv1a32(`${syncState.seed}:${label}`);
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17; x >>>= 0;
    x ^= x << 5; x >>>= 0;
    return (x >>> 0) / 4294967296;
  }

  const GCFG_CRASH = (window.GAME_CONFIG && window.GAME_CONFIG.crash) || {};
  const CRASH_BUCKETS = Array.isArray(GCFG_CRASH.buckets) && GCFG_CRASH.buckets.length === 8
    ? GCFG_CRASH.buckets
    : [[1.0, 1.2], [1.2, 1.5], [1.5, 2], [2, 3], [3, 5], [5, 10], [10, 45], [45, 150]];
  const CRASH_WEIGHTS_NORMAL = Array.isArray(GCFG_CRASH.weights) && GCFG_CRASH.weights.length === 8
    ? GCFG_CRASH.weights
    : [8, 12, 18, 25, 19, 10, 7, 1];
  const CRASH_INSTANT_CHANCE = typeof GCFG_CRASH.instantCrashChance === 'number'
    ? GCFG_CRASH.instantCrashChance
    : 0.04;
  const CRASH_WAIT_MS = 5500;
  const CRASH_PAUSE_MS = 2400;
  const CRASH_EXP_RATE = 0.072;
  const DAY_MS = 86400000;

  function pickWeightedIdx(weights, r01) {
    const sum = weights.reduce((a, b) => a + b, 0);
    let r = r01 * sum;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  function getCrashPointForRound(roundId) {
    const idx = pickWeightedIdx(CRASH_WEIGHTS_NORMAL, seededRand(`crash:b:${roundId}`));
    const [lo, hi] = CRASH_BUCKETS[idx];
    if (idx === 0 && seededRand(`crash:z:${roundId}`) < CRASH_INSTANT_CHANCE) return 1.00;
    const v = lo * Math.pow(hi / lo, seededRand(`crash:v:${roundId}`));
    return Math.min(150.0, Math.max(1.01, Math.floor(v * 100) / 100));
  }

  function getCrashFlightDurationMs(crashPoint) {
    if (crashPoint <= 1.0) return 120;
    return Math.max(200, Math.ceil((Math.log(crashPoint) / CRASH_EXP_RATE) * 1000));
  }

  function getCrashRoundDurationMs(crashPoint) {
    return CRASH_WAIT_MS + getCrashFlightDurationMs(crashPoint) + CRASH_PAUSE_MS;
  }

  function getServerNowMs() {
    return Date.now() + syncState.clockOffsetMs;
  }

  // Tìm phiên Crash hiện tại dựa trên mốc đầu ngày UTC (mọi máy cùng đồng hồ -> cùng phiên!)
  function getCurrentCrashState(nowMs = getServerNowMs()) {
    const dayIndex = Math.floor(nowMs / DAY_MS);
    const dayStartMs = dayIndex * DAY_MS;
    const baseRoundId = 6650000 + (dayIndex % 10000) * 10000;

    let t = dayStartMs;
    let offset = 0;
    while (offset < 12000) {
      const roundId = baseRoundId + offset;
      const crashPoint = getCrashPointForRound(roundId);
      const flightMs = getCrashFlightDurationMs(crashPoint);
      const totalMs = CRASH_WAIT_MS + flightMs + CRASH_PAUSE_MS;
      if (t + totalMs > nowMs) {
        const elapsedMs = Math.max(0, nowMs - t);
        let phase = 'waiting';
        if (elapsedMs >= CRASH_WAIT_MS + flightMs) phase = 'crashed';
        else if (elapsedMs >= CRASH_WAIT_MS) phase = 'flying';
        return {
          roundId,
          crashPoint,
          phase,
          startMs: t,
          elapsedMs,
          waitMs: CRASH_WAIT_MS,
          flightMs,
          pauseMs: CRASH_PAUSE_MS,
          totalMs
        };
      }
      t += totalMs;
      offset += 1;
    }
    const fallbackId = baseRoundId + offset;
    const cp = getCrashPointForRound(fallbackId);
    return {
      roundId: fallbackId,
      crashPoint: cp,
      phase: 'waiting',
      startMs: nowMs,
      elapsedMs: 0,
      waitMs: CRASH_WAIT_MS,
      flightMs: getCrashFlightDurationMs(cp),
      pauseMs: CRASH_PAUSE_MS,
      totalMs: getCrashRoundDurationMs(cp)
    };
  }

  function getCrashHistory(currentRoundId, count = 60) {
    const arr = [];
    for (let i = 1; i <= count; i++) {
      arr.push(getCrashPointForRound(currentRoundId - i));
    }
    return arr;
  }

  // ==================== TÀI XỈU (CÙNG CẦU, CÙNG ĐẾM NGƯỢC) ====================
  const TX_BET_SEC = 30;
  const TX_RESULT_SEC = 12;
  const TX_TOTAL_MS = (TX_BET_SEC + TX_RESULT_SEC) * 1000;

  function getTxDiceForRound(roundId) {
    const d1 = 1 + Math.floor(seededRand(`tx:${roundId}:1`) * 6);
    const d2 = 1 + Math.floor(seededRand(`tx:${roundId}:2`) * 6);
    const d3 = 1 + Math.floor(seededRand(`tx:${roundId}:3`) * 6);
    return [d1, d2, d3];
  }

  function getCurrentTxState(nowMs = getServerNowMs()) {
    const rel = nowMs - syncState.epochMs;
    const idx = Math.floor(rel / TX_TOTAL_MS);
    const roundId = 4239400 + idx;
    const elapsedMs = ((rel % TX_TOTAL_MS) + TX_TOTAL_MS) % TX_TOTAL_MS;
    const betMs = TX_BET_SEC * 1000;
    const phase = elapsedMs < betMs ? 'betting' : 'result';
    const secondsLeft = phase === 'betting'
      ? Math.max(1, Math.ceil((betMs - elapsedMs) / 1000))
      : Math.max(0, Math.ceil((TX_TOTAL_MS - elapsedMs) / 1000));
    const dice = getTxDiceForRound(roundId);
    return { roundId, phase, elapsedMs, secondsLeft, dice };
  }

  function getTxHistory(currentRoundId, count = 30) {
    const list = [];
    for (let i = 1; i <= count; i++) {
      const r = currentRoundId - i;
      const dice = getTxDiceForRound(r);
      const sum = dice[0] + dice[1] + dice[2];
      list.push({ round: r, dice, sum, res: sum >= 11 ? 'tai' : 'xiu' });
    }
    return list;
  }

  // ==================== API & REALTIME ====================
  async function init() {
    if (!client) {
      syncState.ready = true;
      return syncState;
    }
    try {
      const t0 = Date.now();
      const { data, error } = await client.rpc('get_game_sync');
      const t1 = Date.now();
      if (!error && data) {
        const midpoint = (t0 + t1) / 2;
        syncState.seed = String(data.seed || syncState.seed);
        syncState.epochMs = Number(data.epoch_ms || syncState.epochMs);
        syncState.clockOffsetMs = Number(data.server_now_ms || midpoint) - midpoint;
      }
    } catch (err) {
      console.warn('[SkyAceSync] Không lấy được seed server, dùng chế độ dự phòng:', err);
    }
    syncState.ready = true;
    return syncState;
  }

  async function register(username, passwordHash) {
    if (!client) return { ok: false, fallback: true };
    const { data, error } = await client.rpc('register_player', {
      p_username: username,
      p_password_hash: passwordHash
    });
    if (error) return { ok: false, error: 'Lỗi kết nối máy chủ: ' + error.message };
    return data;
  }

  async function login(username, passwordHash) {
    if (!client) return { ok: false, fallback: true };
    const { data, error } = await client.rpc('login_player', {
      p_username: username,
      p_password_hash: passwordHash
    });
    if (error) return { ok: false, error: 'Lỗi kết nối máy chủ: ' + error.message };
    return data;
  }

  async function savePlayerState(usernameKey, passwordHash, state) {
    if (!client || !usernameKey || !passwordHash) return { ok: false };
    try {
      const { data, error } = await client.rpc('save_player_state', {
        p_username_key: usernameKey,
        p_password_hash: passwordHash,
        p_balance: Math.round(state.balance || 0),
        p_safe_balance: Math.round(state.safeBalance || 0),
        p_phone: String(state.phone || ''),
        p_flappy_best: Math.round(state.flappyBest || 0),
        p_total_bets: Math.round(state.totalBets || 0),
        p_best_mult: Number((state.bestMult || 0).toFixed(2)),
        p_sound_on: state.soundOn !== false,
        p_music_on: state.musicOn !== false,
        p_history: Array.isArray(state.history) ? state.history.slice(0, 60) : []
      });
      if (error) return { ok: false, error: error.message };
      return data;
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  async function changePassword(usernameKey, oldHash, newHash) {
    if (!client) return { ok: false, fallback: true };
    const { data, error } = await client.rpc('change_player_password', {
      p_username_key: usernameKey,
      p_old_hash: oldHash,
      p_new_hash: newHash
    });
    if (error) return { ok: false, error: 'Lỗi kết nối máy chủ: ' + error.message };
    return data;
  }

  async function fetchLeaderboard() {
    if (!client) return null;
    try {
      const { data, error } = await client.rpc('get_leaderboard');
      if (error || !Array.isArray(data)) return null;
      return data.map(row => ({
        name: row.username,
        score: Number(row.score || 0)
      }));
    } catch (_) {
      return null;
    }
  }

  async function loadRecentChat(room, limit = 25) {
    if (!client) return [];
    try {
      const { data, error } = await client
        .from('chat_messages')
        .select('username, message, created_at')
        .eq('room', room)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error || !Array.isArray(data)) return [];
      return data.reverse();
    } catch (_) {
      return [];
    }
  }

  async function sendChat(room, username, message) {
    if (!client) return false;
    try {
      const { error } = await client
        .from('chat_messages')
        .insert({ room, username, message: String(message).slice(0, 120) });
      return !error;
    } catch (_) {
      return false;
    }
  }

  function subscribeChat(onMessage) {
    if (!client) return null;
    return client
      .channel('skyace-chat-room')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages' },
        payload => {
          if (payload && payload.new && typeof onMessage === 'function') {
            onMessage(payload.new);
          }
        }
      )
      .subscribe();
  }

  // ==================== SICBO (ĐỒNG BỘ CÙNG PHIÊN, XÚC XẮC, MD5 & KEY) ====================
  const SB_SHAKE_MS = 4000;
  const SB_BET_MS = 35000;
  const SB_NAN_MS = 12000;
  const SB_REVEAL_MS = 4000;
  const SB_PAYOUT_MS = 8000;
  const SB_TOTAL_MS = SB_SHAKE_MS + SB_BET_MS + SB_NAN_MS + SB_REVEAL_MS + SB_PAYOUT_MS;
  const SB_KEY_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

  function getSicboDiceForRound(roundId) {
    const d1 = 1 + Math.floor(seededRand(`sb:${roundId}:1`) * 6);
    const d2 = 1 + Math.floor(seededRand(`sb:${roundId}:2`) * 6);
    const d3 = 1 + Math.floor(seededRand(`sb:${roundId}:3`) * 6);
    return [d1, d2, d3];
  }

  function getSicboKeyForRound(roundId) {
    const dice = getSicboDiceForRound(roundId);
    let randPart = '';
    for (let i = 0; i < 24; i++) {
      randPart += SB_KEY_CHARS[Math.floor(seededRand(`sb:${roundId}:k:${i}`) * SB_KEY_CHARS.length)];
    }
    return dice.join('-') + '|' + randPart;
  }

  function getCurrentSicboState(nowMs = getServerNowMs()) {
    const rel = nowMs - syncState.epochMs;
    const idx = Math.floor(rel / SB_TOTAL_MS);
    const roundId = 1000000 + idx;
    const elapsedMs = ((rel % SB_TOTAL_MS) + SB_TOTAL_MS) % SB_TOTAL_MS;

    let phase = 'shake';
    let phaseStartOffset = 0;
    let phaseTotalMs = SB_SHAKE_MS;

    if (elapsedMs < SB_SHAKE_MS) {
      phase = 'shake'; phaseStartOffset = 0; phaseTotalMs = SB_SHAKE_MS;
    } else if (elapsedMs < SB_SHAKE_MS + SB_BET_MS) {
      phase = 'bet'; phaseStartOffset = SB_SHAKE_MS; phaseTotalMs = SB_BET_MS;
    } else if (elapsedMs < SB_SHAKE_MS + SB_BET_MS + SB_NAN_MS) {
      phase = 'nan'; phaseStartOffset = SB_SHAKE_MS + SB_BET_MS; phaseTotalMs = SB_NAN_MS;
    } else if (elapsedMs < SB_SHAKE_MS + SB_BET_MS + SB_NAN_MS + SB_REVEAL_MS) {
      phase = 'reveal'; phaseStartOffset = SB_SHAKE_MS + SB_BET_MS + SB_NAN_MS; phaseTotalMs = SB_REVEAL_MS;
    } else {
      phase = 'payout'; phaseStartOffset = SB_SHAKE_MS + SB_BET_MS + SB_NAN_MS + SB_REVEAL_MS; phaseTotalMs = SB_PAYOUT_MS;
    }

    const phaseElapsedMs = elapsedMs - phaseStartOffset;
    const phaseRemainingMs = Math.max(0, phaseTotalMs - phaseElapsedMs);
    const dice = getSicboDiceForRound(roundId);
    const key = getSicboKeyForRound(roundId);
    return {
      roundId,
      phase,
      elapsedMs,
      phaseElapsedMs,
      phaseRemainingMs,
      phaseTotalMs,
      dice,
      key
    };
  }

  function getSicboHistory(currentRoundId, count = 120) {
    const list = [];
    for (let i = 1; i <= count; i++) {
      const id = currentRoundId - i;
      const d = getSicboDiceForRound(id);
      const k = getSicboKeyForRound(id);
      list.push({ id, d, k });
    }
    return list;
  }

  // Realtime broadcast + Presence cho bàn Sicbo (cược thật + thấy nhau ngồi ghế + popup vào bàn)
  let sbPoolChannel = null;
  let sbPoolHandlers = { onBet: null, onJoin: null, onPresence: null };
  let sbMyPresence = null;
  let sbChannelSubscribed = false;

  function collectSicboPresenceList() {
    if (!sbPoolChannel || typeof sbPoolChannel.presenceState !== 'function') return [];
    const state = sbPoolChannel.presenceState() || {};
    const list = [];
    Object.keys(state).forEach(k => {
      const metas = state[k];
      if (Array.isArray(metas) && metas.length) {
        const latest = metas[metas.length - 1];
        if (latest && latest.clientId) list.push(latest);
      }
    });
    list.sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    return list;
  }

  function joinSicboPoolChannel(onBetEvent, options) {
    if (!client) return null;
    sbPoolHandlers.onBet = typeof onBetEvent === 'function' ? onBetEvent : null;
    sbPoolHandlers.onJoin = options && typeof options.onJoin === 'function' ? options.onJoin : null;
    sbPoolHandlers.onPresence = options && typeof options.onPresence === 'function' ? options.onPresence : null;
    const presenceKey = (options && options.clientId) ? String(options.clientId) : ('sb_' + Math.random().toString(36).slice(2, 10));

    if (sbPoolChannel) {
      if (sbPoolHandlers.onPresence) sbPoolHandlers.onPresence(collectSicboPresenceList());
      return sbPoolChannel;
    }

    sbChannelSubscribed = false;
    sbPoolChannel = client
      .channel('skyace-sb-pools', {
        config: {
          broadcast: { self: false },
          presence: { key: presenceKey }
        }
      })
      .on('broadcast', { event: 'sb_bet' }, ({ payload }) => {
        if (payload && sbPoolHandlers.onBet) sbPoolHandlers.onBet(payload);
      })
      .on('broadcast', { event: 'sb_join' }, ({ payload }) => {
        if (payload && sbPoolHandlers.onJoin) sbPoolHandlers.onJoin(payload);
      })
      .on('presence', { event: 'sync' }, () => {
        if (sbPoolHandlers.onPresence) sbPoolHandlers.onPresence(collectSicboPresenceList());
      })
      .subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          sbChannelSubscribed = true;
          if (sbMyPresence) {
            try { await sbPoolChannel.track(sbMyPresence); } catch (_) {}
          }
        }
      });
    return sbPoolChannel;
  }

  async function trackSicboPlayer(playerInfo) {
    if (!playerInfo || !playerInfo.clientId) return;
    sbMyPresence = {
      clientId: String(playerInfo.clientId),
      name: String(playerInfo.name || 'Khách'),
      vip: String(playerInfo.vip || '1'),
      balance: Math.round(Number(playerInfo.balance) || 0),
      seat: Number.isInteger(playerInfo.seat) ? playerInfo.seat : -1,
      joinedAt: Number(playerInfo.joinedAt) || Date.now()
    };
    if (sbPoolChannel && sbChannelSubscribed) {
      try { await sbPoolChannel.track(sbMyPresence); } catch (_) {}
    }
  }

  async function untrackSicboPlayer() {
    sbMyPresence = null;
    if (sbPoolChannel && sbChannelSubscribed) {
      try { await sbPoolChannel.untrack(); } catch (_) {}
    }
  }

  function broadcastSicboJoin(playerInfo) {
    if (!sbPoolChannel || !playerInfo || !playerInfo.clientId) return;
    sbPoolChannel.send({
      type: 'broadcast',
      event: 'sb_join',
      payload: {
        clientId: String(playerInfo.clientId),
        name: String(playerInfo.name || 'Khách'),
        vip: String(playerInfo.vip || '1'),
        balance: Math.round(Number(playerInfo.balance) || 0),
        seat: Number.isInteger(playerInfo.seat) ? playerInfo.seat : -1,
        joinedAt: Number(playerInfo.joinedAt) || Date.now()
      }
    });
  }

  function broadcastSicboBet(roundId, key, amount, clientId) {
    if (!sbPoolChannel) return;
    const payload = { roundId, key, amount: Math.round(amount) };
    if (clientId) payload.clientId = String(clientId);
    sbPoolChannel.send({
      type: 'broadcast',
      event: 'sb_bet',
      payload
    });
  }

  // Realtime broadcast cho tổng cược Tài Xỉu của người chơi thật
  let poolChannel = null;
  function joinTxPoolChannel(onBetEvent) {
    if (!client) return null;
    poolChannel = client
      .channel('skyace-tx-pools')
      .on('broadcast', { event: 'tx_bet' }, ({ payload }) => {
        if (payload && typeof onBetEvent === 'function') onBetEvent(payload);
      })
      .subscribe();
    return poolChannel;
  }

  function broadcastTxBet(roundId, side, amount) {
    if (!poolChannel) return;
    poolChannel.send({
      type: 'broadcast',
      event: 'tx_bet',
      payload: { roundId, side, amount: Math.round(amount) }
    });
  }

  // Pool nền đồng bộ theo seed (giống hệt nhau trên mọi thiết bị để player tiền to vào cân cửa)
  function getTxBasePool(roundId, secondsLeft) {
    const elapsed = Math.max(0, Math.min(TX_BET_SEC, TX_BET_SEC - Number(secondsLeft || 0)));
    const startTai = 45000000 + Math.floor(seededRand(`txpool:${roundId}:t0`) * 65000000);
    const startXiu = 45000000 + Math.floor(seededRand(`txpool:${roundId}:x0`) * 65000000);
    let baseTai = startTai;
    let baseXiu = startXiu;
    let playersTai = 240 + Math.floor(seededRand(`txpool:${roundId}:pt0`) * 180);
    let playersXiu = 240 + Math.floor(seededRand(`txpool:${roundId}:px0`) * 180);
    for (let s = 1; s <= elapsed; s++) {
      let addT = 6000000 + Math.floor(seededRand(`txpool:${roundId}:t:${s}`) * 20000000);
      let addX = 6000000 + Math.floor(seededRand(`txpool:${roundId}:x:${s}`) * 20000000);
      // Cơ chế đại gia vào lệnh lớn (đồng bộ theo seed trên mọi máy!)
      const wT = seededRand(`txwhale:${roundId}:t:${s}`);
      if (wT < 0.035) addT += 350000000 + Math.floor(seededRand(`txwhale:${roundId}:tv:${s}`) * 850000000);
      else if (wT < 0.11) addT += 90000000 + Math.floor(seededRand(`txwhale:${roundId}:tv:${s}`) * 190000000);

      const wX = seededRand(`txwhale:${roundId}:x:${s}`);
      if (wX < 0.035) addX += 350000000 + Math.floor(seededRand(`txwhale:${roundId}:xv:${s}`) * 850000000);
      else if (wX < 0.11) addX += 90000000 + Math.floor(seededRand(`txwhale:${roundId}:xv:${s}`) * 190000000);

      baseTai += addT;
      baseXiu += addX;
      playersTai += 8 + Math.floor(seededRand(`txpool:${roundId}:pt:${s}`) * 28);
      playersXiu += 8 + Math.floor(seededRand(`txpool:${roundId}:px:${s}`) * 28);
    }
    return { baseTai, baseXiu, playersTai, playersXiu };
  }

  async function getTxRoundPool(roundId) {
    if (!client) return null;
    try {
      const { data, error } = await client.rpc('get_tx_round_pool', { p_round_id: Number(roundId) });
      if (error || !data) return null;
      return {
        roundId: Number(data.roundId || roundId),
        totalTai: Number(data.totalTai || 0),
        totalXiu: Number(data.totalXiu || 0),
        countTai: Number(data.countTai || 0),
        countXiu: Number(data.countXiu || 0)
      };
    } catch (_) {
      return null;
    }
  }

  async function recordTxRoundBet(roundId, username, side, amount) {
    if (!client) return null;
    try {
      const { data, error } = await client.rpc('record_tx_round_bet', {
        p_round_id: Number(roundId),
        p_username: String(username || 'Khách'),
        p_side: String(side || ''),
        p_amount: Math.round(Number(amount) || 0)
      });
      if (error || !data || data.ok === false) return null;
      return {
        roundId: Number(data.roundId || roundId),
        totalTai: Number(data.totalTai || 0),
        totalXiu: Number(data.totalXiu || 0),
        countTai: Number(data.countTai || 0),
        countXiu: Number(data.countXiu || 0)
      };
    } catch (_) {
      return null;
    }
  }


  // ==================== DETERMINISTIC BOT CHAT (ĐỒNG BỘ MỌI THIẾT BỊ, 0 DB) ====================
  function getBotMessageForBucket(room, bucketIdx, cfg) {
    const botCfg = cfg || (window.GAME_CONFIG && window.GAME_CONFIG.bots) || {};
    if (botCfg.enabled === false) return null;
    const names = Array.isArray(botCfg.names) && botCfg.names.length
      ? botCfg.names
      : ['Nhilop', 'Messi7', 'Nvt329', 'HungVip'];
    const msgs = room === 'crash'
      ? (Array.isArray(botCfg.crashMessages) && botCfg.crashMessages.length ? botCfg.crashMessages : ['bay nữa đi ae'])
      : (Array.isArray(botCfg.taixiuMessages) && botCfg.taixiuMessages.length ? botCfg.taixiuMessages : ['phiên này theo tài hay xỉu ae']);
    const chance = room === 'crash'
      ? (typeof botCfg.crashChance === 'number' ? botCfg.crashChance : 0.65)
      : (typeof botCfg.taixiuChance === 'number' ? botCfg.taixiuChance : 0.65);
    if (seededRand(`bot:${room}:c:${bucketIdx}`) >= chance) return null;
    const name = names[Math.floor(seededRand(`bot:${room}:n:${bucketIdx}`) * names.length)];
    const text = msgs[Math.floor(seededRand(`bot:${room}:m:${bucketIdx}`) * msgs.length)];
    return { name, text, bucketIdx };
  }

  window.SkyAceSync = {
    isConfigured,
    getClient: () => client,
    state: syncState,
    init,
    getServerNowMs,
    seededRand,
    getBotMessageForBucket,
    getCrashPointForRound,
    getCurrentCrashState,
    getCrashHistory,
    getTxDiceForRound,
    getCurrentTxState,
    getTxHistory,
    register,
    login,
    savePlayerState,
    changePassword,
    fetchLeaderboard,
    loadRecentChat,
    sendChat,
    subscribeChat,
    joinTxPoolChannel,
    broadcastTxBet,
    getTxBasePool,
    getTxRoundPool,
    recordTxRoundBet,
    getSicboDiceForRound,
    getSicboKeyForRound,
    getCurrentSicboState,
    getSicboHistory,
    joinSicboPoolChannel,
    trackSicboPlayer,
    untrackSicboPlayer,
    broadcastSicboJoin,
    broadcastSicboBet
  };
})();
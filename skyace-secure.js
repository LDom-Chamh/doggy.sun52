/**
 * SKYACE MINIGAME — CLIENT HELPER CHO BỘ RPC CHỐNG BUFF TIỀN (v2)
 * Đã sửa key session khớp với app.js ('skyace_session_v1')
 * và hỗ trợ check thời gian Flappy Bird + đối chiếu kết quả Crash/Tài Xỉu/Sicbo.
 */

(function () {
  'use strict';

  function getClient() {
    if (window.SkyAceSync && typeof window.SkyAceSync.getClient === 'function') {
      return window.SkyAceSync.getClient();
    }
    return window.supabaseClient || null;
  }

  function getSession() {
    const key = (localStorage.getItem('skyace_session_v1') || '').trim().toLowerCase();
    const hash = localStorage.getItem('skyace_session_hash_v1') || '';
    return { usernameKey: key, passwordHash: hash };
  }

  function isReady() {
    const s = getSession();
    return Boolean(getClient() && s.usernameKey && s.passwordHash);
  }

  async function callRpc(name, params) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Chưa kết nối Supabase.' };
    const { data, error } = await sb.rpc(name, params);
    if (error) return { ok: false, error: error.message || String(error) };
    return data || { ok: false, error: 'Phản hồi rỗng từ server.' };
  }

  window.SkyAceSecure = {
    isReady,

    /**
     * Lưu cài đặt cá nhân (không gửi số dư lên server)
     */
    savePrefs({ phone, soundOn, musicOn, history }) {
      const s = getSession();
      if (!s.usernameKey || !s.passwordHash) {
        return Promise.resolve({ ok: false, error: 'Chưa đăng nhập.' });
      }
      return callRpc('save_player_prefs', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_phone: phone || '',
        p_sound_on: soundOn !== false,
        p_music_on: musicOn !== false,
        p_history: Array.isArray(history) ? history.slice(0, 50) : []
      });
    },

    /**
     * Nạp/rút két sắt nguyên tử trên server
     * @param {'deposit'|'withdraw'} direction
     * @param {number} amount
     */
    transferVault(direction, amount) {
      const s = getSession();
      return callRpc('transfer_vault', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_direction: direction,
        p_amount: Math.floor(Number(amount) || 0)
      });
    },

    /**
     * Đặt cược trước khi quay/bay (trả về betId + balance mới)
     * @param {'crash'|'taixiu'|'striker'|'wheel'|'mines'|'sicbo'} game
     * @param {number} amount
     * @param {string} [roundId]
     * @param {string} [pick] - Ví dụ 'tai' | 'xiu' cho Tài Xỉu / Sicbo
     */
    placeBet(game, amount, roundId, pick) {
      const s = getSession();
      return callRpc('place_game_bet', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_game: game,
        p_amount: Math.floor(Number(amount) || 0),
        p_round_id: roundId ? String(roundId) : '',
        p_pick: pick ? String(pick).toLowerCase() : ''
      });
    },

    /**
     * Chốt tay cược (server tự đối chiếu Crash/Tài Xỉu/Sicbo + chống replay)
     * @param {string} betId
     * @param {'won'|'lost'|'refunded'} outcome
     * @param {number} [mult]
     */
    settleBet(betId, outcome, mult) {
      const s = getSession();
      return callRpc('settle_game_bet', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_bet_id: betId,
        p_outcome: outcome,
        p_mult: Number(mult) || 0
      });
    },

    /**
     * Hoàn tiền cân cửa Tài Xỉu (hỗ trợ hoàn một phần hoặc toàn phần trên server)
     * @param {string} betId
     * @param {number} refundAmount
     */
    refundTxBet(betId, refundAmount) {
      const s = getSession();
      return callRpc('refund_tx_bet', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_bet_id: betId,
        p_refund_amount: Math.floor(Number(refundAmount) || 0)
      });
    },

    /**
     * Bắt đầu 1 ván Flappy Bird trên server để lưu mốc thời gian thực
     */
    startFlappy() {
      const s = getSession();
      return callRpc('start_flappy_run', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash
      });
    },

    /**
     * Kết thúc ván Flappy Bird (server kiểm tra điểm có khớp thời gian bay thật không)
     * @param {string} runId
     * @param {number} score
     */
    endFlappy(runId, score) {
      const s = getSession();
      return callRpc('end_flappy_run', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_run_id: runId,
        p_score: Math.floor(Number(score) || 0)
      });
    },

    /**
     * Đi từ thiện (nguyên tử trên server, trừ ví + cộng total_donated + lưu vật phẩm)
     * @param {number} amount
     * @param {object} items
     */
    donateCharity(amount, items) {
      const s = getSession();
      return callRpc('donate_charity', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_amount: Math.floor(Number(amount) || 0),
        p_items: items || {}
      });
    },

    /**
     * Lấy bảng xếp hạng theo loại: 'wealth' | 'flappy' | 'bets' | 'donate'
     */
    async getLeaderboardByType(type) {
      const sb = getClient();
      if (!sb) return null;
      const { data, error } = await sb.rpc('get_leaderboard_by_type', { p_type: type || 'wealth' });
      if (error || !Array.isArray(data)) return null;
      return data.map(row => ({
        username: row.username,
        score: Number(row.score) || 0,
        total_bets: Number(row.total_bets) || 0,
        flappy_best: Number(row.flappy_best) || 0,
        best_mult: Number(row.best_mult) || 0,
        total_donated: Number(row.total_donated) || 0
      }));
    },

    /**
     * Lấy bảng xếp hạng top 10 (score kiểu numeric -> ép Number())
     */
    async getLeaderboard() {
      const sb = getClient();
      if (!sb) return [];
      const { data, error } = await sb.rpc('get_leaderboard');
      if (error || !Array.isArray(data)) return [];
      return data.map(row => ({
        ...row,
        score: Number(row.score) || 0,
        best_mult: Number(row.best_mult) || 0
      }));
    }
  };
})();
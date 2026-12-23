/**
 * SKYACE MINIGAME — CLIENT HELPER CHO BỘ RPC CHỐNG BUFF TIỀN
 * Cách dùng:
 *   1. Chạy file schema.sql mới trên Supabase SQL Editor.
 *   2. Nhúng file này sau supabase-sync.js trong index.html (hoặc gộp các hàm vào SkyAceSync).
 *   3. Thay chỗ trừ/cộng tiền trực tiếp trong app.js / sicbo.js bằng các hàm bên dưới.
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
    // Khớp với key lưu session hiện có của dự án
    const key = (localStorage.getItem('skyace_session_user_v1') || '').trim().toLowerCase();
    const hash = localStorage.getItem('skyace_session_hash_v1') || '';
    return { usernameKey: key, passwordHash: hash };
  }

  async function callRpc(name, params) {
    const sb = getClient();
    if (!sb) return { ok: false, error: 'Chưa kết nối Supabase.' };
    const { data, error } = await sb.rpc(name, params);
    if (error) return { ok: false, error: error.message || String(error) };
    return data || { ok: false, error: 'Phản hồi rỗng từ server.' };
  }

  window.SkyAceSecure = {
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
        p_history: Array.isArray(history) ? history.slice(-50) : []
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
     */
    placeBet(game, amount, roundId) {
      const s = getSession();
      return callRpc('place_game_bet', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_game: game,
        p_amount: Math.floor(Number(amount) || 0),
        p_round_id: roundId ? String(roundId) : ''
      });
    },

    /**
     * Chốt kết quả tay cược (server tự kiểm tra trần hệ số + chống nhận thưởng 2 lần)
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
     * Nhận thưởng Flappy Bird (cooldown 10s, tối đa 200 điểm/lượt)
     * @param {number} score
     */
    claimFlappy(score) {
      const s = getSession();
      return callRpc('claim_flappy_reward', {
        p_username_key: s.usernameKey,
        p_password_hash: s.passwordHash,
        p_score: Math.floor(Number(score) || 0)
      });
    },

    /**
     * Lấy bảng xếp hạng top 10 (score trả về kiểu numeric, ép Number() khi hiển thị)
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
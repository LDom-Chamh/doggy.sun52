/* =====================================================================
 * SICBO — LOGIC THUẦN (không đụng DOM) — chạy được cả trong trình duyệt lẫn Node để kiểm thử.
 * Mọi tỉ lệ / mức cược tối đa lấy từ bảng "Tỉ lệ trả thưởng và cược tối đa" trong video.
 * "1 ăn N" = tổng tiền nhận về là N lần tiền cược (đã gồm vốn).
 * ===================================================================== */
(function (root) {
  'use strict';

  const RATIO_SUM = { 4: 61, 5: 31, 6: 18, 7: 13, 8: 9, 9: 7, 10: 7, 11: 7, 12: 7, 13: 9, 14: 13, 15: 18, 16: 31, 17: 61 };
  const MAX_SUM = { 4: 12e6, 5: 25e6, 6: 60e6, 7: 120e6, 8: 120e6, 9: 120e6, 10: 120e6, 11: 120e6, 12: 120e6, 13: 120e6, 14: 120e6, 15: 60e6, 16: 25e6, 17: 12e6 };

  // Cặp số: 15 tổ hợp 2 mặt khác nhau (a<b)
  const COMBOS = [];
  for (let a = 1; a <= 5; a++) for (let b = a + 1; b <= 6; b++) COMBOS.push([a, b]);

  /** Thông tin một "tụ" (ô cược): nhóm, tỉ lệ, mức cược tối đa, nhãn. */
  function cellInfo(key) {
    if (key === 'tai' || key === 'xiu' || key === 'chan' || key === 'le') {
      const label = { tai: 'Tài', xiu: 'Xỉu', chan: 'Chẵn', le: 'Lẻ' }[key];
      return { group: 'tx', ratio: 2, max: 500e6, label };
    }
    if (key === 'bao') return { group: 'bao', ratio: 31, max: 60e6, label: 'Bão bất kỳ' };
    let m;
    if ((m = /^triple([1-6])$/.exec(key))) return { group: 'triple', ratio: 181, max: 6e6, label: `Bộ ba ${m[1]}-${m[1]}-${m[1]}` };
    if ((m = /^pair([1-6])$/.exec(key))) return { group: 'pair', ratio: 11, max: 60e6, label: `Đôi ${m[1]}` };
    if ((m = /^cp([1-5])([2-6])$/.exec(key)) && +m[1] < +m[2]) return { group: 'combo', ratio: 6, max: 120e6, label: `Cặp số ${m[1]}-${m[2]}` };
    if ((m = /^sum(\d+)$/.exec(key)) && RATIO_SUM[m[1]]) return { group: 'sum', ratio: RATIO_SUM[m[1]], max: MAX_SUM[m[1]], label: `Tổng ${m[1]}` };
    if ((m = /^face([1-6])$/.exec(key))) return { group: 'face', ratio: 2, ratioMax: 4, max: 60e6, label: `Mặt ${m[1]}` };
    return null;
  }

  function allKeys() {
    const k = ['tai', 'xiu', 'chan', 'le', 'bao'];
    for (let i = 1; i <= 6; i++) k.push('triple' + i, 'pair' + i, 'face' + i);
    COMBOS.forEach(([a, b]) => k.push('cp' + a + b));
    for (let s = 4; s <= 17; s++) k.push('sum' + s);
    return k;
  }

  /**
   * Tính hệ số nhận về (đã gồm vốn) của từng tụ cho một kết quả xúc xắc.
   * Chỉ trả về các tụ THẮNG (hệ số > 0).
   */
  function evaluate(dice) {
    const [a, b, c] = dice;
    const sum = a + b + c;
    const triple = a === b && b === c;
    const count = f => dice.filter(d => d === f).length;
    const out = {};

    if (!triple) {                               // Bão: Tài/Xỉu, Chẵn/Lẻ, Đôi đều thua
      out[sum >= 11 ? 'tai' : 'xiu'] = 2;
      out[sum % 2 === 0 ? 'chan' : 'le'] = 2;
    }
    if (triple) {
      out.bao = 31;
      out['triple' + a] = 181;
    }
    for (let f = 1; f <= 6; f++) {
      const n = count(f);
      if (n === 2) out['pair' + f] = 11;         // đúng 2 viên trùng số đã cược
      if (n > 0) out['face' + f] = n + 1;        // 1 viên 1:2 • 2 viên 1:3 • 3 viên 1:4
    }
    COMBOS.forEach(([x, y]) => { if (count(x) > 0 && count(y) > 0) out['cp' + x + y] = 6; });
    if (RATIO_SUM[sum]) out['sum' + sum] = RATIO_SUM[sum];
    return out;
  }

  function classify(dice) {
    const [a, b, c] = dice;
    if (a === b && b === c) return 'bao';
    return a + b + c >= 11 ? 'tai' : 'xiu';
  }

  /** Thiềm Thử: tụ + hệ số nhân thưởng ngẫu nhiên (hoặc null nếu ván này không có). */
  const BONUS_MULTS = [{ m: 2, w: 55 }, { m: 5, w: 28 }, { m: 10, w: 14 }, { m: 88, w: 3 }];
  function rollBonus(rand, prob) {
    if (rand() >= prob) return null;
    const keys = allKeys();
    const key = keys[Math.floor(rand() * keys.length)];
    let r = rand() * BONUS_MULTS.reduce((s, x) => s + x.w, 0);
    for (const x of BONUS_MULTS) { if ((r -= x.w) < 0) return { key, mul: x.m }; }
    return { key, mul: 2 };
  }

  /** Tính tiền một ván: bets = {key: số tiền}. */
  function settle(bets, dice, bonus) {
    const win = evaluate(dice);
    let stake = 0, ret = 0;
    const per = {};
    for (const key of Object.keys(bets)) {
      const amt = bets[key];
      stake += amt;
      let mult = win[key] || 0;
      if (mult && bonus && bonus.key === key) mult *= bonus.mul;
      const r = Math.round(amt * mult);
      per[key] = { bet: amt, ret: r, mult };
      ret += r;
    }
    return { stake, ret, net: ret - stake, per, win };
  }

  // ---------- MD5 (RFC 1321) — dùng để chứng minh kết quả đã được định trước ----------
  function md5(str) {
    const utf8 = unescape(encodeURIComponent(str));
    const n = utf8.length;
    const words = [];
    for (let i = 0; i < n; i++) words[i >> 2] |= utf8.charCodeAt(i) << ((i % 4) * 8);
    words[n >> 2] |= 0x80 << ((n % 4) * 8);
    const len = (((n + 8) >> 6) + 1) * 16;
    for (let i = words.length; i < len; i++) words[i] = 0;
    words[len - 2] = n * 8;
    const K = [], S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    const rol = (x, c) => (x << c) | (x >>> (32 - c));
    for (let off = 0; off < len; off += 16) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        const tmp = D; D = C; C = B;
        B = (B + rol((A + F + K[i] + (words[off + g] | 0)) | 0, S[((i >> 4) << 2) | (i & 3)])) | 0;
        A = tmp;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const hex = v => { let s = ''; for (let i = 0; i < 4; i++) s += ((v >>> (i * 8)) & 255).toString(16).padStart(2, '0'); return s; };
    return hex(a0) + hex(b0) + hex(c0) + hex(d0);
  }

  const api = { RATIO_SUM, MAX_SUM, COMBOS, cellInfo, allKeys, evaluate, classify, rollBonus, settle, md5, BONUS_MULTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SicBoLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);

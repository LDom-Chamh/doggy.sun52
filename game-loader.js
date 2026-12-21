/* =====================================================================
 * SUN52 — MÀN HÌNH LOADING KHI ẤN VÀO BẤT KỲ GAME NÀO (MẶC ĐỊNH 2.5 GIÂY)
 * Dùng ảnh nền assets/loading/splash-bg.png, chữ ký assets/loading/ronaldo-sign.png,
 * và tự lấy logo SVG hiện tại ở sảnh (.lobby-brand).
 * ===================================================================== */
(() => {
  'use strict';

  const GAME_CARD_IDS = ['card-crash', 'card-taixiu', 'card-striker', 'card-wheel', 'card-mines', 'card-sicbo'];
  const CIRC = 2 * Math.PI * 38; // r = 38 trong viewBox 0 0 90 90

  let overlay = null;
  let barEl = null;
  let pctEl = null;
  let loading = false;
  let bypassCardId = null;

  function getConfig() {
    const cfg = (window.GAME_CONFIG && window.GAME_CONFIG.loader) || {};
    return {
      enabled: cfg.enabled !== false,
      durationMs: Math.max(400, Number(cfg.durationMs) || 2500)
    };
  }

  function getLobbyLogoMarkup() {
    const svgEl = document.querySelector('.lobby-brand .brand-wing-logo svg');
    if (svgEl) {
      // Đổi id gradient tránh trùng với logo sảnh
      return svgEl.outerHTML.replace(/logoGold/g, 'glLogoGold');
    }
    return '';
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'game-loader-overlay';
    overlay.className = 'gl-overlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = `
      <img class="gl-bg" src="assets/loading/splash-bg.png" alt="" />
      <div class="gl-vignette" aria-hidden="true"></div>
      <div class="gl-logo-wrap">
        ${getLobbyLogoMarkup()}
        <div class="gl-logo-title">sun52</div>
        <div class="gl-logo-sub">doggy lobby</div>
      </div>
      <div class="gl-sign-wrap">
        <img class="gl-sign-img" src="assets/loading/ronaldo-sign.png" alt="Chữ ký Cristiano Ronaldo" />
        <div class="gl-sign-name">CRISTIANO<br />RONALDO</div>
      </div>
      <div class="gl-progress" aria-label="Đang tải game">
        <svg viewBox="0 0 90 90">
          <defs>
            <linearGradient id="glRingGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#6ee7b7" />
              <stop offset="50%" stop-color="#fde047" />
              <stop offset="100%" stop-color="#f59e0b" />
            </linearGradient>
          </defs>
          <circle class="gl-trk" cx="45" cy="45" r="38" />
          <circle class="gl-bar" id="gl-bar" cx="45" cy="45" r="38" stroke-dasharray="${CIRC.toFixed(2)}" stroke-dashoffset="${CIRC.toFixed(2)}" />
        </svg>
        <div class="gl-pct" id="gl-pct">0%</div>
      </div>
    `;
    document.body.appendChild(overlay);
    barEl = overlay.querySelector('#gl-bar');
    pctEl = overlay.querySelector('#gl-pct');
    return overlay;
  }

  function playLoaderAndEnter(cardEl) {
    const { durationMs } = getConfig();
    ensureOverlay();
    loading = true;
    barEl.style.strokeDashoffset = CIRC.toFixed(2);
    pctEl.textContent = '0%';
    overlay.classList.add('open');

    const start = performance.now();
    function frame(now) {
      const t = Math.min(1, (now - start) / durationMs);
      // Ease-out nhẹ ở cuối cho cảm giác tải thật
      const eased = 1 - Math.pow(1 - t, 1.8);
      const pct = Math.round(eased * 100);
      barEl.style.strokeDashoffset = (CIRC * (1 - eased)).toFixed(2);
      pctEl.textContent = pct + '%';

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        setTimeout(() => {
          overlay.classList.remove('open');
          loading = false;
          bypassCardId = cardEl.id;
          cardEl.click();
          setTimeout(() => { bypassCardId = null; }, 50);
        }, 120);
      }
    }
    requestAnimationFrame(frame);
  }

  // Bắt click ở capture phase cho cả 6 game (Crash, Tài Xỉu, Đá Bóng, Vòng Quay, Dò Mìn, Sicbo)
  document.addEventListener('click', (e) => {
    const card = e.target.closest(GAME_CARD_IDS.map(id => '#' + id).join(','));
    if (!card) return;
    if (bypassCardId === card.id) return;
    const { enabled } = getConfig();
    if (!enabled) return;

    e.preventDefault();
    e.stopPropagation();
    if (loading) return;
    playLoaderAndEnter(card);
  }, true);

  window.SunGameLoader = {
    show: (cardId) => {
      const el = document.getElementById(cardId);
      if (el && !loading) playLoaderAndEnter(el);
    }
  };
})();

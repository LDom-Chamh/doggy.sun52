(function () {
  'use strict';

  function getConfig() {
    const raw = (window.GAME_CONFIG && window.GAME_CONFIG.announcements) || {};
    const items = Array.isArray(raw.items) ? raw.items.filter(Boolean) : [];
    const autoSec = Number(raw.autoCloseSeconds);
    return {
      enabled: raw.enabled === true,
      showOnce: raw.showOnce !== false, // Mặc định: chỉ tự hiện 1 lần cho mỗi bài (lưu theo id)
      autoCloseSeconds: Number.isFinite(autoSec) && autoSec > 0 ? Math.round(autoSec) : 10,
      items
    };

  }

  const SEEN_STORAGE_KEY = 'sun52_seen_announcement_id';

  function getItemKey(item) {
    return String((item && (item.id || item.title)) || 'default').trim();
  }

  function hasSeenItem(item) {
    try {
      return localStorage.getItem(SEEN_STORAGE_KEY) === getItemKey(item);
    } catch (_) {
      return false;
    }
  }

  function markItemSeen(item) {
    try {
      localStorage.setItem(SEEN_STORAGE_KEY, getItemKey(item));
    } catch (_) {}
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getPreviewText(item) {
    if (item.preview && String(item.preview).trim()) {
      return String(item.preview).trim();
    }
    const clean = String(item.content || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= 105) return clean;
    return clean.slice(0, 105).replace(/\s+\S*$/, '') + '...';
  }

  const bellSvg =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>' +
    '<path d="M13.73 21a2 2 0 0 1-3.46 0"/>' +
    '</svg>';

  let isLocked = false;
  let countdownTimer = null;

  function buildModalElements() {
    const backdrop = document.createElement('div');
    backdrop.id = 'ann-modal-backdrop';
    backdrop.className = 'ann-backdrop ann-hidden';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Thông báo');

    backdrop.innerHTML =
      '<div class="ann-card">' +
        '<div id="ann-progress-track" class="ann-progress-track" style="display:none;">' +
          '<div id="ann-progress-bar" class="ann-progress-bar"></div>' +
        '</div>' +
        '<div class="ann-header">' +
          '<div class="ann-header-left">' +
            '<div class="ann-header-icon">' + bellSvg + '</div>' +
            '<div>' +
              '<h3 id="ann-modal-title" class="ann-title">Thông báo</h3>' +
              '<p id="ann-modal-subtitle" class="ann-subtitle"></p>' +
            '</div>' +
          '</div>' +
          '<button id="ann-close-btn" class="ann-close-btn" type="button" title="Đóng">&times;</button>' +
        '</div>' +
        '<div id="ann-modal-body" class="ann-body"></div>' +
        '<div id="ann-modal-footer" class="ann-footer" style="display:none;">' +
          '<span id="ann-countdown-pill" class="ann-countdown-pill">Tự động đóng sau 10s</span>' +
          '<span class="ann-lock-note">Vui lòng đọc trước khi tiếp tục</span>' +
        '</div>' +
      '</div>';

    document.body.appendChild(backdrop);
    return {
      backdrop,
      progressTrack: backdrop.querySelector('#ann-progress-track'),
      progressBar: backdrop.querySelector('#ann-progress-bar'),
      title: backdrop.querySelector('#ann-modal-title'),
      subtitle: backdrop.querySelector('#ann-modal-subtitle'),
      closeBtn: backdrop.querySelector('#ann-close-btn'),
      body: backdrop.querySelector('#ann-modal-body'),
      footer: backdrop.querySelector('#ann-modal-footer'),
      countdownPill: backdrop.querySelector('#ann-countdown-pill')
    };
  }

  function clearCountdown() {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function closeModal(ui, force) {
    if (isLocked && !force) return;
    clearCountdown();
    isLocked = false;
    ui.backdrop.classList.add('ann-hidden');
  }

  function openAutoPopup(ui, cfg) {
    if (!cfg.items.length) return;
    const item = cfg.items.find(x => x.pinned) || cfg.items[0];
    let remaining = cfg.autoCloseSeconds;

    clearCountdown();
    isLocked = true;

    ui.title.textContent = 'Thông báo từ Admin';
    ui.subtitle.textContent = item.date ? 'Cập nhật: ' + item.date : 'Thông báo mới';
    ui.closeBtn.disabled = true;
    ui.closeBtn.setAttribute('aria-disabled', 'true');
    ui.progressTrack.style.display = 'block';
    ui.footer.style.display = 'flex';
    ui.countdownPill.textContent = 'Tự động đóng sau ' + remaining + 's';

    ui.body.innerHTML =
      '<div class="ann-popup-box">' +
        '<h4 class="ann-popup-title">' + escapeHtml(item.title || 'Thông báo') + '</h4>' +
        '<p class="ann-popup-content">' + escapeHtml(item.content || '') + '</p>' +
      '</div>';

    ui.progressBar.style.transitionDuration = '0ms';
    ui.progressBar.style.transform = 'scaleX(1)';
    ui.backdrop.classList.remove('ann-hidden');

    // Khởi động thanh tiến trình thu nhỏ mượt theo đúng số giây
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        ui.progressBar.style.transitionDuration = cfg.autoCloseSeconds * 1000 + 'ms';
        ui.progressBar.style.transform = 'scaleX(0)';
      });
    });

    countdownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearCountdown();
        markItemSeen(item);
        isLocked = false;
        ui.closeBtn.disabled = false;
        ui.closeBtn.removeAttribute('aria-disabled');
        closeModal(ui, true);
      } else {
        ui.countdownPill.textContent = 'Tự động đóng sau ' + remaining + 's';
      }
    }, 1000);
  }

  function openListModal(ui, cfg) {
    if (isLocked) return;
    clearCountdown();

    ui.title.textContent = 'Thông báo';
    ui.subtitle.textContent = cfg.items.length
      ? 'Bấm vào từng bài để xem đầy đủ nội dung'
      : 'Hiện chưa có thông báo nào';
    ui.closeBtn.disabled = false;
    ui.closeBtn.removeAttribute('aria-disabled');
    ui.progressTrack.style.display = 'none';
    ui.footer.style.display = 'none';

    if (!cfg.items.length) {
      ui.body.innerHTML = '<div class="ann-empty">Chưa có bài thông báo nào.</div>';
    } else {
      ui.body.innerHTML = cfg.items.map((item, idx) => {
        const preview = getPreviewText(item);
        const pinHtml = item.pinned ? '<span class="ann-pin-badge">Ghim</span>' : '';
        const dateHtml = item.date ? '<span>' + escapeHtml(item.date) + '</span>' : '';
        return (
          '<article class="ann-item" data-ann-idx="' + idx + '">' +
            '<button class="ann-item-trigger" type="button" aria-expanded="false">' +
              '<div class="ann-item-top">' +
                '<div class="ann-item-title-row">' +
                  pinHtml +
                  '<span class="ann-item-title">' + escapeHtml(item.title || 'Thông báo') + '</span>' +
                '</div>' +
                '<div class="ann-item-meta">' +
                  dateHtml +
                  '<span class="ann-item-chevron">&#9662;</span>' +
                '</div>' +
              '</div>' +
              '<div class="ann-item-preview">' + escapeHtml(preview) + '</div>' +
              '<div class="ann-item-hint">Xem thêm nội dung &rarr;</div>' +
            '</button>' +
            '<div class="ann-item-full">' + escapeHtml(item.content || '') + '</div>' +
          '</article>'
        );
      }).join('');

      ui.body.querySelectorAll('.ann-item-trigger').forEach(btn => {
        btn.addEventListener('click', () => {
          const card = btn.closest('.ann-item');
          const willOpen = !card.classList.contains('is-open');
          card.classList.toggle('is-open', willOpen);
          btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        });
      });
    }

    ui.backdrop.classList.remove('ann-hidden');
  }

  function init() {
    const cfg = getConfig();
    const ui = buildModalElements();

    ui.closeBtn.addEventListener('click', () => closeModal(ui, false));
    ui.backdrop.addEventListener('click', (e) => {
      if (e.target === ui.backdrop) closeModal(ui, false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !ui.backdrop.classList.contains('ann-hidden')) {
        if (isLocked) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        closeModal(ui, false);
      }
    });

    const bellBtn = document.getElementById('btn-lobby-announcements');
    if (bellBtn) {
      bellBtn.addEventListener('click', () => {
        const dot = bellBtn.querySelector('.ann-bell-dot');
        if (dot) dot.style.display = 'none';
        openListModal(ui, getConfig());
      });
    }

    const targetItem = cfg.items.find(x => x.pinned) || cfg.items[0];
    const alreadySeen = targetItem ? hasSeenItem(targetItem) : false;

    if (bellBtn && targetItem && alreadySeen) {
      const dot = bellBtn.querySelector('.ann-bell-dot');
      if (dot) dot.style.display = 'none';
    }

    if (cfg.enabled && targetItem && (!cfg.showOnce || !alreadySeen)) {
      openAutoPopup(ui, cfg);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

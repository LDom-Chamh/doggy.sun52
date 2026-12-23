(function () {
  'use strict';

  const SEEN_STORAGE_KEY = 'sun52_seen_announcement_ids_v2';
  const LEGACY_SEEN_KEY = 'sun52_seen_announcement_id';

  function getConfig() {
    const raw = (window.GAME_CONFIG && window.GAME_CONFIG.announcements) || {};
    const items = Array.isArray(raw.items) ? raw.items.filter(Boolean) : [];
    const autoSec = Number(raw.autoCloseSeconds);
    return {
      enabled: raw.enabled === true,
      showOnce: raw.showOnce !== false,
      autoCloseSeconds: Number.isFinite(autoSec) && autoSec > 0 ? Math.round(autoSec) : 10,
      items
    };
  }

  function getSupabaseClient() {
    if (window.SkyAceSync && typeof window.SkyAceSync.getClient === 'function') {
      return window.SkyAceSync.getClient();
    }
    return null;
  }

  function getItemKey(item) {
    if (!item) return 'default';
    if (item.source === 'db' || item.id !== undefined && item.id !== null) {
      return 'db:' + String(item.id).trim();
    }
    return 'cfg:' + String(item.title || 'default').trim();
  }

  function getSeenSet() {
    const set = new Set();
    try {
      const raw = localStorage.getItem(SEEN_STORAGE_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) arr.forEach(x => set.add(String(x)));
      }
      const legacy = localStorage.getItem(LEGACY_SEEN_KEY);
      if (legacy) set.add(String(legacy).trim());
    } catch (_) {}
    return set;
  }

  function hasSeenItem(item) {
    const key = getItemKey(item);
    const seen = getSeenSet();
    if (seen.has(key)) return true;
    // Tương thích với ID cũ không có prefix 'db:'
    if (item && item.id != null && seen.has(String(item.id).trim())) return true;
    return false;
  }

  function markItemSeen(item) {
    try {
      const seen = getSeenSet();
      seen.add(getItemKey(item));
      // Giữ tối đa 100 id gần nhất
      const arr = Array.from(seen).slice(-100);
      localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(arr));
    } catch (_) {}
  }

  function normalizeDbRow(row) {
    return {
      source: 'db',
      id: row.id,
      title: row.title || 'Thông báo',
      content: row.content || '',
      preview: row.preview || '',
      date: row.display_date || '',
      pinned: row.pinned === true,
      forcePopup: row.force_popup !== false,
      autoCloseSeconds: Number(row.auto_close_seconds) > 0 ? Math.round(Number(row.auto_close_seconds)) : 10,
      createdAt: row.created_at || ''
    };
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
  let currentItems = [];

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

  function openAutoPopup(ui, item, fallbackSec) {
    if (!item || isLocked) return;
    const autoSec = Number(item.autoCloseSeconds) > 0 ? Math.round(Number(item.autoCloseSeconds)) : fallbackSec;
    let remaining = autoSec;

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

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        ui.progressBar.style.transitionDuration = autoSec * 1000 + 'ms';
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

  function openListModal(ui, items) {
    if (isLocked) return;
    clearCountdown();

    ui.title.textContent = 'Thông báo';
    ui.subtitle.textContent = items.length
      ? 'Bấm vào từng bài để xem đầy đủ nội dung'
      : 'Hiện chưa có thông báo nào';
    ui.closeBtn.disabled = false;
    ui.closeBtn.removeAttribute('aria-disabled');
    ui.progressTrack.style.display = 'none';
    ui.footer.style.display = 'none';

    if (!items.length) {
      ui.body.innerHTML = '<div class="ann-empty">Chưa có bài thông báo nào.</div>';
    } else {
      ui.body.innerHTML = items.map((item, idx) => {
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

    // Đánh dấu đã đọc các bài hiện tại để tắt chấm đỏ
    items.forEach(markItemSeen);
    ui.backdrop.classList.remove('ann-hidden');
  }

  function updateBellDot(bellBtn, items) {
    if (!bellBtn) return;
    const dot = bellBtn.querySelector('.ann-bell-dot');
    if (!dot) return;
    const hasUnread = items.some(item => !hasSeenItem(item));
    dot.style.display = hasUnread ? '' : 'none';
  }

  function sortItems(items) {
    return items.slice().sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      const ta = Date.parse(a.createdAt || '') || 0;
      const tb = Date.parse(b.createdAt || '') || 0;
      if (tb !== ta) return tb - ta;
      return Number(b.id || 0) - Number(a.id || 0);
    });
  }

  async function fetchDbAnnouncements() {
    const sb = getSupabaseClient();
    if (!sb) return null;
    try {
      const { data, error } = await sb
        .from('announcements')
        .select('*')
        .eq('is_active', true)
        .order('pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(30);
      if (error || !Array.isArray(data)) return null;
      return data.map(normalizeDbRow);
    } catch (_) {
      return null;
    }
  }

  function subscribeRealtime(ui, bellBtn, fallbackSec) {
    const sb = getSupabaseClient();
    if (!sb) return;
    sb.channel('skyace-announcements-live')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'announcements' },
        payload => {
          const row = payload && payload.new;
          if (!row || row.is_active === false) return;
          const item = normalizeDbRow(row);
          if (currentItems.some(x => getItemKey(x) === getItemKey(item))) return;
          currentItems = sortItems([item, ...currentItems]);
          updateBellDot(bellBtn, currentItems);
          if (item.forcePopup && !hasSeenItem(item)) {
            openAutoPopup(ui, item, fallbackSec);
          }
        }
      )
      .subscribe();
  }

  async function init() {
    const cfg = getConfig();
    const ui = buildModalElements();
    const bellBtn = document.getElementById('btn-lobby-announcements');

    ui.closeBtn.addEventListener('click', () => closeModal(ui, false));
    ui.backdrop.addEventListener('click', e => {
      if (e.target === ui.backdrop) closeModal(ui, false);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !ui.backdrop.classList.contains('ann-hidden')) {
        if (isLocked) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        closeModal(ui, false);
      }
    });

    if (bellBtn) {
      bellBtn.addEventListener('click', async () => {
        const fresh = await fetchDbAnnouncements();
        if (fresh && fresh.length) currentItems = sortItems(fresh);
        openListModal(ui, currentItems);
        updateBellDot(bellBtn, currentItems);
      });
    }

    // Ưu tiên tải thông báo từ Supabase (không mất bài cũ khi đăng bài mới)
    const dbItems = await fetchDbAnnouncements();
    currentItems = dbItems && dbItems.length
      ? sortItems(dbItems)
      : cfg.items.map(x => ({ ...x, source: 'cfg', forcePopup: cfg.enabled }));

    updateBellDot(bellBtn, currentItems);

    // Tự động ép xem bài mới nhất có forcePopup=true mà máy này chưa xem
    const unreadPopup = currentItems.find(item => item.forcePopup !== false && !hasSeenItem(item));
    if (unreadPopup && (dbItems ? true : cfg.enabled)) {
      openAutoPopup(ui, unreadPopup, cfg.autoCloseSeconds);
    }

    // Nhận thông báo mới ngay lập tức nếu người chơi đang mở web
    subscribeRealtime(ui, bellBtn, cfg.autoCloseSeconds);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
// ==UserScript==
// @name         X 博主评价与标签助手 (X User Tagger)
// @namespace    https://github.com/loqz99156/x-user-tagger
// @version      1.0.0
// @description  在 X (Twitter) 上为博主添加自定义评价标签、12 色改色、备注、星标收藏文章与按博主/按标签屏蔽（支持 iPhone / Android / 桌面浏览器，与 Chrome 插件 JSON 数据互通）。
// @author       Loqz99156 (https://x.com/Loqz99156)
// @license      MIT
// @match        https://x.com/*
// @match        https://twitter.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addStyle
// @downloadURL  https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js
// @updateURL    https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const STORAGE_KEYS = {
    USERS: 'xtag_users_v1',
    PRESETS: 'xtag_presets_v1',
    SETTINGS: 'xtag_settings_v1',
    POSTS: 'xtag_posts_v1'
  };

  const DEFAULT_PRESETS = [
    { id: 'preset_quality', label: '优质博主', color: '#10b981' },
    { id: 'preset_insight', label: '干货输出', color: '#3b82f6' },
    { id: 'preset_nonsense', label: '胡说八道', color: '#ef4444' },
    { id: 'preset_spam', label: '营销号', color: '#f59e0b' },
    { id: 'preset_repost', label: '搬运', color: '#14b8a6' },
    { id: 'preset_toxic', label: '情绪输出', color: '#8b5cf6' }
  ];

  const DEFAULT_SETTINGS = {
    blockedTags: []
  };

  const COLOR_PALETTE = [
    '#ef4444',
    '#f97316',
    '#f59e0b',
    '#84cc16',
    '#10b981',
    '#14b8a6',
    '#06b6d4',
    '#3b82f6',
    '#6366f1',
    '#8b5cf6',
    '#ec4899',
    '#64748b'
  ];

  const RESERVED_PATHS = new Set([
    'home', 'explore', 'notifications', 'messages', 'i', 'search',
    'settings', 'compose', 'hashtag', 'tos', 'privacy', 'login', 'logout'
  ]);

  // ---------- 工具函数 ----------
  function normalizeHandle(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw.trim().replace(/^@+/, '').toLowerCase();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#64748b').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function formatShortDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ---------- 跨平台存储适配（GM_* 优先，降级 localStorage） ----------
  function storageGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') {
        const val = GM_getValue(key, undefined);
        if (val !== undefined) return val;
      }
    } catch (_) {}
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw);
    } catch (_) {}
    return fallback;
  }

  function storageSet(key, value) {
    let ok = false;
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(key, value);
        ok = true;
      }
    } catch (_) {}
    try {
      localStorage.setItem(key, JSON.stringify(value));
      ok = true;
    } catch (_) {}
    return ok;
  }

  function loadState() {
    const rawUsers = storageGet(STORAGE_KEYS.USERS, {});
    const users = rawUsers && typeof rawUsers === 'object' ? rawUsers : {};

    const rawPresets = storageGet(STORAGE_KEYS.PRESETS, null);
    let presets = Array.isArray(rawPresets) && rawPresets.length > 0
      ? rawPresets.slice()
      : DEFAULT_PRESETS.slice();

    const existingLabels = new Set(presets.map((p) => p && p.label));
    Object.values(users).forEach((u) => {
      if (!u || !Array.isArray(u.tags)) return;
      u.tags.forEach((t) => {
        if (t && t.label && !existingLabels.has(t.label)) {
          existingLabels.add(t.label);
          presets.push({
            id: 'preset_sync_' + Math.random().toString(36).slice(2, 8),
            label: t.label,
            color: t.color || COLOR_PALETTE[0]
          });
        }
      });
    });

    const rawSettings = storageGet(STORAGE_KEYS.SETTINGS, {});
    const settings = {
      blockedTags: Array.isArray(rawSettings && rawSettings.blockedTags) ? rawSettings.blockedTags : []
    };

    const rawPosts = storageGet(STORAGE_KEYS.POSTS, {});
    const posts = rawPosts && typeof rawPosts === 'object' ? rawPosts : {};

    return { users, presets, settings, posts };
  }

  function saveUsers(users) {
    return storageSet(STORAGE_KEYS.USERS, users);
  }

  function savePresets(presets) {
    return storageSet(STORAGE_KEYS.PRESETS, presets);
  }

  function saveSettings(settings) {
    return storageSet(STORAGE_KEYS.SETTINGS, settings);
  }

  function savePosts(posts) {
    return storageSet(STORAGE_KEYS.POSTS, posts);
  }

  // ---------- 注入样式 ----------
  function injectStyles(cssText) {
    try {
      if (typeof GM_addStyle === 'function') {
        GM_addStyle(cssText);
        return;
      }
    } catch (_) {}
    const style = document.createElement('style');
    style.textContent = cssText;
    (document.head || document.documentElement).appendChild(style);
  }

  injectStyles(`
    .xtag-inline-wrap {
      position: relative;
      z-index: 2;
      display: inline-flex;
      align-items: center;
      flex-wrap: nowrap;
      gap: 4px;
      margin-left: 6px;
      vertical-align: middle;
      line-height: 1;
      flex-shrink: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    }

    .xtag-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 2px 7px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 600;
      line-height: 1.35;
      cursor: pointer;
      border: 1px solid transparent;
      user-select: none;
      white-space: nowrap;
      max-width: 160px;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .xtag-badge-note-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: currentColor;
      opacity: 0.85;
      flex-shrink: 0;
    }

    .xtag-add-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 19px;
      padding: 0 6px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 500;
      line-height: 1;
      cursor: pointer;
      border: 1px dashed rgba(113, 118, 123, 0.45);
      background: transparent;
      color: rgb(113, 118, 123);
      opacity: 0.55;
      user-select: none;
      white-space: nowrap;
    }

    article[data-testid="tweet"]:hover .xtag-add-btn,
    [data-testid="UserName"] .xtag-add-btn,
    .xtag-add-btn:hover {
      opacity: 1;
    }

    .xtag-star-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 19px;
      min-width: 22px;
      padding: 0 5px;
      border-radius: 9999px;
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
      border: 1px solid rgba(245, 158, 11, 0.55);
      background: rgba(245, 158, 11, 0.08);
      color: #f59e0b;
      opacity: 0.92;
      flex-shrink: 0;
      user-select: none;
    }

    .xtag-star-btn.is-starred {
      opacity: 1;
      border-color: #f59e0b;
      background: #f59e0b;
      color: #0f1419;
      font-weight: 700;
    }

    article[data-testid="tweet"][data-xtag-hidden="1"],
    article[data-testid="tweet"].xtag-tweet-hidden,
    [data-testid="UserCell"][data-xtag-hidden="1"],
    [data-testid="UserCell"].xtag-cell-hidden {
      display: none !important;
    }

    /* 悬浮评价弹窗 */
    .xtag-popover-backdrop,
    .xtag-drawer-backdrop {
      position: fixed;
      inset: 0;
      z-index: 99998;
      background: rgba(0, 0, 0, 0.32);
    }

    .xtag-popover-backdrop {
      background: transparent;
    }

    .xtag-popover {
      position: fixed;
      z-index: 99999;
      width: 332px;
      max-width: calc(100vw - 24px);
      max-height: calc(100vh - 24px);
      overflow-y: auto;
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.34), 0 0 0 1px rgba(128, 128, 128, 0.24);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: 13px;
      line-height: 1.45;
      box-sizing: border-box;
    }

    .xtag-popover.xtag-theme-dark { background: #16181c; color: #e7e9ea; }
    .xtag-popover.xtag-theme-light { background: #ffffff; color: #0f1419; }
    .xtag-popover * { box-sizing: border-box; }

    .xtag-pop-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 12px;
    }

    .xtag-pop-name { font-weight: 700; font-size: 14px; }
    .xtag-pop-handle { font-size: 12px; opacity: 0.65; }
    .xtag-pop-close {
      border: none;
      background: transparent;
      color: inherit;
      opacity: 0.7;
      cursor: pointer;
      font-size: 20px;
      line-height: 1;
      padding: 2px 6px;
    }

    .xtag-pop-section { margin-bottom: 12px; }
    .xtag-pop-label { display: block; font-size: 12px; font-weight: 600; opacity: 0.78; margin-bottom: 6px; }
    .xtag-preset-grid { display: flex; flex-wrap: wrap; gap: 6px; }

    .xtag-preset-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 9999px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid rgba(128, 128, 128, 0.35);
      background: transparent;
      color: inherit;
    }

    .xtag-color-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
    .xtag-custom-row { display: flex; gap: 6px; align-items: center; }

    .xtag-input, .xtag-textarea {
      width: 100%;
      border-radius: 8px;
      border: 1px solid rgba(128, 128, 128, 0.35);
      background: transparent;
      color: inherit;
      padding: 6px 9px;
      font-size: 13px;
      font-family: inherit;
      outline: none;
    }

    .xtag-textarea { resize: vertical; min-height: 54px; }

    .xtag-palette {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      margin-top: 8px;
      align-items: center;
      width: 100%;
    }

    .xtag-swatch {
      width: 19px;
      height: 19px;
      border-radius: 50%;
      border: 2px solid transparent;
      cursor: pointer;
      padding: 0;
      flex-shrink: 0;
    }

    .xtag-swatch.is-active {
      border-color: #ffffff;
      box-shadow: 0 0 0 2px #1d9bf0;
    }

    .xtag-options-stack { display: flex; flex-direction: column; gap: 8px; }
    .xtag-checkbox-row { display: flex; align-items: center; gap: 7px; font-size: 12.5px; cursor: pointer; }
    .xtag-checkbox-danger { color: #ef4444; font-weight: 600; }

    .xtag-btn-star-post,
    .xtag-btn-local-block,
    .xtag-btn-official-block {
      width: 100%;
      border-radius: 9px;
      padding: 7px 12px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }

    .xtag-btn-star-post {
      border: 1px solid rgba(245, 158, 11, 0.55);
      background: rgba(245, 158, 11, 0.12);
      color: #f59e0b;
    }

    .xtag-btn-local-block {
      border: 1px solid rgba(249, 115, 22, 0.5);
      background: rgba(249, 115, 22, 0.1);
      color: #f97316;
    }

    .xtag-btn-local-block.is-active {
      background: rgba(249, 115, 22, 0.24);
      border-color: #f97316;
    }

    .xtag-btn-official-block {
      border: 1px solid rgba(239, 68, 68, 0.45);
      background: rgba(239, 68, 68, 0.1);
      color: #ef4444;
    }

    .xtag-pop-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1px solid rgba(128, 128, 128, 0.2);
    }

    .xtag-pop-actions { display: flex; gap: 8px; }
    .xtag-btn {
      border-radius: 9999px;
      padding: 6px 13px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid transparent;
    }
    .xtag-btn-primary { background: #1d9bf0; color: #ffffff; }
    .xtag-btn-secondary { background: rgba(128, 128, 128, 0.18); color: inherit; }
    .xtag-btn-danger { background: transparent; color: #ef4444; padding: 5px 8px; }
    .xtag-btn-sm { padding: 6px 10px; border-radius: 8px; white-space: nowrap; }

    /* Toast */
    .xtag-toast {
      position: fixed;
      left: 50%;
      bottom: 28px;
      transform: translateX(-50%);
      z-index: 100005;
      background: #0f1419;
      color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
      padding: 9px 16px;
      border-radius: 9999px;
      font-size: 13px;
      font-weight: 600;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.18s ease;
    }
    .xtag-toast.is-visible { opacity: 1; }

    /* 右下角悬浮管理按钮（适配手机与桌面） */
    .xtag-fab {
      position: fixed;
      right: 16px;
      bottom: 76px;
      z-index: 99990;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: #0f172a;
      color: #f8fafc;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      cursor: pointer;
      user-select: none;
      transition: transform 0.14s ease;
    }

    .xtag-fab:hover { transform: scale(1.06); }
    .xtag-fab-dot {
      position: absolute;
      top: 7px;
      right: 7px;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #10b981;
    }

    /* 管理面板弹窗（替代桌面插件右上角 Popup） */
    .xtag-drawer {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 99999;
      width: 380px;
      height: 540px;
      max-width: calc(100vw - 20px);
      max-height: calc(100vh - 28px);
      display: flex;
      flex-direction: column;
      background: #0f1419;
      color: #e7e9ea;
      border: 1px solid #2f3336;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: 13px;
    }

    @media (max-width: 520px) {
      .xtag-drawer {
        left: 10px;
        right: 10px;
        bottom: 10px;
        width: auto;
        height: 82vh;
      }
      .xtag-popover {
        left: 12px !important;
        right: 12px !important;
        width: auto !important;
      }
    }

    .xtag-drawer * { box-sizing: border-box; }
    .xtag-d-header { padding: 12px 14px 0; background: #16181c; border-bottom: 1px solid #2f3336; flex-shrink: 0; }
    .xtag-d-title-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
    .xtag-d-title { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
    .xtag-d-count { font-size: 11px; padding: 2px 8px; border-radius: 9999px; background: rgba(29, 155, 240, 0.16); color: #1d9bf0; font-weight: 600; }
    .xtag-d-tabs { display: flex; gap: 2px; }
    .xtag-d-tab {
      flex: 1;
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: #71767b;
      padding: 8px 2px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .xtag-d-tab.is-active { color: #e7e9ea; border-bottom-color: #1d9bf0; }

    .xtag-d-main { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 12px 14px 14px; overflow: hidden; }
    .xtag-d-panel { display: none; flex: 1; min-height: 0; flex-direction: column; overflow: hidden; }
    .xtag-d-panel.is-active { display: flex; }
    .xtag-d-panel.is-scroll { overflow-y: auto; display: none; }
    .xtag-d-panel.is-scroll.is-active { display: block; }

    .xtag-d-top { flex-shrink: 0; padding-bottom: 10px; border-bottom: 1px solid #22262a; margin-bottom: 10px; }
    .xtag-d-scroll { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    .xtag-d-search {
      width: 100%;
      background: #16181c;
      border: 1px solid #2f3336;
      border-radius: 10px;
      padding: 7px 10px;
      color: #e7e9ea;
      font-size: 12.5px;
      outline: none;
      margin-bottom: 8px;
    }
    .xtag-d-filters { display: flex; flex-wrap: wrap; gap: 6px; }
    .xtag-d-pill {
      padding: 3px 9px;
      border-radius: 9999px;
      border: 1px solid #2f3336;
      background: #16181c;
      color: #9ca3af;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .xtag-d-pill.is-active { background: #1d9bf0; border-color: #1d9bf0; color: #ffffff; }

    .xtag-d-card { flex-shrink: 0; background: #16181c; border: 1px solid #2f3336; border-radius: 12px; padding: 10px 12px; }
    .xtag-d-card-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
    .xtag-d-link { color: #e7e9ea; text-decoration: none; min-width: 0; }
    .xtag-d-name { font-weight: 700; font-size: 13px; display: block; }
    .xtag-d-handle { color: #71767b; font-size: 11.5px; }
    .xtag-d-actions { display: flex; gap: 4px; flex-shrink: 0; }
    .xtag-d-ibtn {
      border: 1px solid #2f3336;
      background: transparent;
      color: #9ca3af;
      border-radius: 7px;
      padding: 3px 7px;
      font-size: 11px;
      cursor: pointer;
      text-decoration: none;
    }
    .xtag-d-ibtn.is-danger { color: #f87171; border-color: rgba(239, 68, 68, 0.35); }
    .xtag-d-ibtn.is-blocked { background: rgba(239, 68, 68, 0.18); border-color: rgba(239, 68, 68, 0.55); color: #f87171; font-weight: 600; }
    .xtag-d-tags { display: flex; flex-wrap: wrap; gap: 5px; }
    .xtag-d-tag { display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 9999px; font-size: 11px; font-weight: 600; border: 1px solid transparent; }
    .xtag-d-tag-x { border: none; background: transparent; color: inherit; cursor: pointer; font-size: 12px; padding: 0 2px; }
    .xtag-d-note { margin-top: 6px; font-size: 12px; color: #a1a8b0; background: rgba(255, 255, 255, 0.03); border-radius: 6px; padding: 5px 8px; word-break: break-word; }
    .xtag-d-empty { text-align: center; color: #71767b; padding: 32px 12px; line-height: 1.6; }
    .xtag-d-tip { font-size: 11.5px; line-height: 1.5; color: #9ca3af; background: rgba(29, 155, 240, 0.08); border: 1px solid rgba(29, 155, 240, 0.22); border-radius: 9px; padding: 7px 10px; margin-bottom: 10px; }
    .xtag-d-group { flex-shrink: 0; background: #16181c; border: 1px solid #2f3336; border-radius: 12px; overflow: hidden; }
    .xtag-d-ghead { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; background: transparent; border: none; color: #e7e9ea; text-align: left; cursor: pointer; }
    .xtag-d-gbody { display: none; border-top: 1px solid #2f3336; padding: 8px 10px 10px; flex-direction: column; gap: 8px; }
    .xtag-d-group.is-open .xtag-d-gbody { display: flex; }
    .xtag-d-subpost { background: rgba(255, 255, 255, 0.025); border: 1px solid rgba(255, 255, 255, 0.06); border-radius: 9px; padding: 7px 9px; }
    .xtag-d-snippet { display: block; font-size: 12.5px; line-height: 1.5; color: #d1d5db; text-decoration: none; word-break: break-word; }
    .xtag-d-meta { margin-top: 6px; font-size: 11px; color: #71767b; display: flex; justify-content: space-between; align-items: center; }
    .xtag-d-bcount { padding: 1px 6px; border-radius: 9999px; font-size: 10.5px; font-weight: 600; background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4); cursor: pointer; margin-left: 5px; }
    .xtag-d-badge-off { display: inline-flex; padding: 1px 6px; border-radius: 9999px; font-size: 10.5px; font-weight: 600; background: rgba(239, 68, 68, 0.25); color: #fecaca; border: 1px solid #ef4444; margin-left: 5px; }
  `);

  // ---------- 核心状态 ----------
  let state = loadState();
  let scanScheduled = false;
  let activePopoverCleanup = null;
  let activeDrawerCleanup = null;

  function isDarkTheme() {
    const bg = getComputedStyle(document.body).backgroundColor || '';
    const match = bg.match(/\d+/g);
    if (!match || match.length < 3) return true;
    const [r, g, b] = match.map(Number);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
  }

  function showToast(message) {
    const existing = document.querySelector('.xtag-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.className = 'xtag-toast';
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    setTimeout(() => {
      toast.classList.remove('is-visible');
      setTimeout(() => toast.remove(), 200);
    }, 2600);
  }

  function waitForElement(finder, timeoutMs = 1500) {
    return new Promise((resolve) => {
      const immediate = finder();
      if (immediate) return resolve(immediate);
      const start = Date.now();
      const timer = setInterval(() => {
        const found = finder();
        if (found) {
          clearInterval(timer);
          resolve(found);
        } else if (Date.now() - start >= timeoutMs) {
          clearInterval(timer);
          resolve(null);
        }
      }, 40);
    });
  }

  function extractHandleFromContainer(container) {
    const spans = container.querySelectorAll('span');
    for (const span of spans) {
      if (span.closest('.xtag-inline-wrap')) continue;
      const text = (span.textContent || '').trim();
      if (/^@[A-Za-z0-9_]{1,15}$/.test(text)) {
        return { handle: normalizeHandle(text), anchorEl: span };
      }
    }
    const links = container.querySelectorAll('a[href^="/"]');
    for (const link of links) {
      if (link.closest('.xtag-inline-wrap')) continue;
      const href = link.getAttribute('href') || '';
      const m = href.match(/^\/([A-Za-z0-9_]{1,15})(?:\/)?$/);
      if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
        return { handle: normalizeHandle(m[1]), anchorEl: link };
      }
    }
    return null;
  }

  function extractDisplayName(container, handle) {
    const links = container.querySelectorAll('a[href^="/"]');
    for (const link of links) {
      if (link.closest('.xtag-inline-wrap')) continue;
      const text = (link.textContent || '').trim();
      if (text && !text.startsWith('@') && text.toLowerCase() !== handle) return text;
    }
    const spans = container.querySelectorAll('span');
    for (const span of spans) {
      if (span.closest('.xtag-inline-wrap')) continue;
      const text = (span.textContent || '').trim();
      if (text && !text.startsWith('@') && text.length > 0 && text.length < 60) return text;
    }
    return '@' + handle;
  }

  function extractTweetInfo(article, handle, displayName) {
    if (!article) return null;
    let tweetId = null;
    let url = '';
    const postLinks = article.querySelectorAll('a[href*="/status/"], a[href*="/article/"]');
    for (const a of postLinks) {
      if (a.closest('article[data-testid="tweet"]') !== article) continue;
      const href = a.getAttribute('href') || '';
      const m = href.match(/\/([A-Za-z0-9_]{1,15})\/(status|article)\/(\d+)/);
      if (m) {
        tweetId = m[3];
        url = `https://x.com/${m[1]}/${m[2]}/${m[3]}`;
        if (a.querySelector('time')) break;
      }
    }
    if (!tweetId) {
      const m = location.pathname.match(/\/([A-Za-z0-9_]{1,15})\/(status|article)\/(\d+)/);
      if (m) {
        tweetId = m[3];
        url = `https://x.com/${m[1]}/${m[2]}/${m[3]}`;
      }
    }
    if (!tweetId) return null;

    let explicitTitle = '';
    let fullText = '';
    const titleEl = article.querySelector('[data-testid="twitter-article-title"]');
    const bodyEl = article.querySelector('[data-testid="twitterArticleReadView"], [data-testid="longformRichTextComponent"]');
    if (titleEl || bodyEl) {
      const parts = [];
      if (titleEl && titleEl.textContent.trim()) {
        explicitTitle = titleEl.textContent.trim();
        parts.push(`# ${explicitTitle}`);
      }
      if (bodyEl && (bodyEl.innerText || bodyEl.textContent || '').trim()) parts.push((bodyEl.innerText || bodyEl.textContent).trim());
      fullText = parts.join('\n\n').trim();
    }
    if (!fullText) {
      const textEls = article.querySelectorAll('[data-testid="tweetText"]');
      const chunks = [];
      for (const el of textEls) {
        if (el.closest('article[data-testid="tweet"]') === article) {
          const t = (el.innerText || el.textContent || '').trim();
          if (t) chunks.push(t);
        }
      }
      fullText = chunks.join('\n\n').trim();
    }
    if (!fullText) fullText = '（图片 / 视频 / 卡片推文）';
    const firstLine = fullText.split(/\r?\n/).map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '';
    const title = explicitTitle || (firstLine.length > 42 ? firstLine.slice(0, 42) + '…' : firstLine);
    const text = fullText.length > 160 ? fullText.slice(0, 160) + '…' : fullText;

    return { id: tweetId, url, handle, displayName: displayName || '@' + handle, title, text, fullText };
  }

  function toggleStarPost(tweetInfo) {
    if (!tweetInfo || !tweetInfo.id) return false;
    const nextPosts = { ...(state.posts || {}) };
    if (nextPosts[tweetInfo.id]) {
      delete nextPosts[tweetInfo.id];
      state.posts = nextPosts;
      savePosts(state.posts);
      showToast('已取消标记这篇文章');
      return false;
    } else {
      nextPosts[tweetInfo.id] = { ...tweetInfo, savedAt: Date.now() };
      state.posts = nextPosts;
      savePosts(state.posts);
      showToast('已标记文章，点右下角标签按钮可随时回看');
      return true;
    }
  }

  function findInlineRightInsertion(container, fallbackEl) {
    const timeEl = container.querySelector('time');
    const target =
      (timeEl && (timeEl.closest('a') || timeEl)) ||
      (fallbackEl && (fallbackEl.closest('a') || fallbackEl));
    if (!target) return { parent: container, afterNode: null };
    let child = target;
    let parent = target.parentElement;
    while (parent && container.contains(parent)) {
      const style = getComputedStyle(parent);
      if (style.display.includes('flex') && style.flexDirection === 'row') {
        return { parent, afterNode: child };
      }
      if (parent === container) break;
      child = parent;
      parent = parent.parentElement;
    }
    return { parent: container, afterNode: null };
  }

  function getMatchedBlockedTags(record) {
    if (!record || !Array.isArray(record.tags) || record.tags.length === 0) return [];
    const blockedSet = new Set((state.settings && state.settings.blockedTags) || []);
    if (blockedSet.size === 0) return [];
    return record.tags.filter((t) => blockedSet.has(t.label)).map((t) => t.label);
  }

  function buildWrapContent(wrap, handle, displayName, tweetInfo) {
    const record = state.users[handle];
    const dark = isDarkTheme();
    const isStarred = Boolean(tweetInfo && state.posts && state.posts[tweetInfo.id]);
    const sig = JSON.stringify({
      h: handle,
      n: displayName || '',
      d: dark,
      tid: tweetInfo ? tweetInfo.id : '',
      st: isStarred,
      r: record ? { tags: record.tags || [], note: record.note || '', blocked: Boolean(record.blocked) } : null
    });

    if (wrap.dataset.xtagSig === sig && wrap.childNodes.length > 0) return;
    wrap.dataset.xtagSig = sig;
    wrap.innerHTML = '';

    const stopBubble = (e) => e.stopPropagation();
    const hasTags = Boolean(record && Array.isArray(record.tags) && record.tags.length > 0);
    const isManualBlocked = Boolean(record && record.blocked);

    if (hasTags || isManualBlocked) {
      const badges = hasTags ? record.tags : [{ label: '已屏蔽', color: '#ef4444' }];
      badges.forEach((tag) => {
        const badge = document.createElement('span');
        badge.className = 'xtag-badge';
        const color = tag.color || '#3b82f6';
        badge.style.backgroundColor = hexToRgba(color, dark ? 0.22 : 0.14);
        badge.style.borderColor = hexToRgba(color, dark ? 0.55 : 0.45);
        badge.style.color = dark ? '#f8fafc' : color;
        if (!dark) badge.style.filter = 'saturate(1.15) brightness(0.85)';

        const labelSpan = document.createElement('span');
        labelSpan.textContent = tag.label;
        badge.appendChild(labelSpan);

        if (record && record.note) {
          const dot = document.createElement('span');
          dot.className = 'xtag-badge-note-dot';
          badge.appendChild(dot);
        }

        const tips = [`标签：${tag.label}`];
        if (record && record.note) tips.push(`备注：${record.note}`);
        tips.push('（点击编辑标签）');
        badge.title = tips.join('\n');

        badge.addEventListener('pointerdown', stopBubble);
        badge.addEventListener('mousedown', stopBubble);
        badge.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openTagPopover(handle, displayName, badge, tweetInfo);
        });
        wrap.appendChild(badge);
      });

      if (hasTags && tweetInfo) {
        const starBtn = document.createElement('button');
        starBtn.type = 'button';
        starBtn.className = `xtag-star-btn ${isStarred ? 'is-starred' : ''}`;
        starBtn.textContent = isStarred ? '★' : '☆';
        starBtn.title = isStarred ? '已标记这篇文章（点击取消）' : '标记这篇文章，方便以后回看';
        starBtn.addEventListener('pointerdown', stopBubble);
        starBtn.addEventListener('mousedown', stopBubble);
        starBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleStarPost(tweetInfo);
          scheduleScan();
        });
        wrap.appendChild(starBtn);
      }
    } else {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'xtag-add-btn';
      addBtn.textContent = '+ 标签';
      addBtn.title = `为 @${handle} 添加评价标签`;
      addBtn.addEventListener('pointerdown', stopBubble);
      addBtn.addEventListener('mousedown', stopBubble);
      addBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTagPopover(handle, displayName, addBtn, tweetInfo);
      });
      wrap.appendChild(addBtn);
    }
  }

  function processContainer(container, mode) {
    const extracted = extractHandleFromContainer(container);
    if (!extracted || !extracted.handle) return;

    const { handle } = extracted;
    const displayName = extractDisplayName(container, handle);
    const article = mode === 'tweet' ? container.closest('article[data-testid="tweet"]') : null;
    const isMainTweetHeader = Boolean(article && article.querySelector('[data-testid="User-Name"]') === container);

    let wrap = container.querySelector('.xtag-inline-wrap[data-xtag-owner="1"]');
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.className = 'xtag-inline-wrap';
      wrap.dataset.xtagOwner = '1';
      if (mode === 'profile') {
        container.appendChild(wrap);
      } else {
        const insertion = findInlineRightInsertion(container, extracted.anchorEl);
        if (insertion.afterNode && insertion.afterNode.parentElement === insertion.parent) {
          insertion.parent.insertBefore(wrap, insertion.afterNode.nextSibling);
        } else {
          insertion.parent.appendChild(wrap);
        }
      }
    }

    const tweetInfo = isMainTweetHeader && article ? extractTweetInfo(article, handle, displayName) : null;
    buildWrapContent(wrap, handle, displayName, tweetInfo);

    const record = state.users[handle];
    let reposterBlocked = false;
    if (isMainTweetHeader && article) {
      const socialCtx = article.querySelector('[data-testid="socialContext"]');
      const link = socialCtx && (socialCtx.closest('a[href^="/"]') || socialCtx.querySelector('a[href^="/"]'));
      const m = link ? (link.getAttribute('href') || '').match(/^\/([A-Za-z0-9_]{1,15})(?:\/)?$/) : null;
      if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
        const repRec = state.users[normalizeHandle(m[1])];
        reposterBlocked = Boolean(repRec && repRec.blocked) || getMatchedBlockedTags(repRec).length > 0;
      }
    }
    const isBlocked = Boolean(record && record.blocked) || getMatchedBlockedTags(record).length > 0 || reposterBlocked;
    if (isMainTweetHeader && article) {
      if (isBlocked) article.setAttribute('data-xtag-hidden', '1');
      else article.removeAttribute('data-xtag-hidden');
    } else if (mode === 'cell') {
      if (isBlocked) container.setAttribute('data-xtag-hidden', '1');
      else container.removeAttribute('data-xtag-hidden');
    }
  }

  function scanPage() {
    scanScheduled = false;
    document.querySelectorAll('[data-testid="User-Name"]').forEach((el) => processContainer(el, 'tweet'));
    document.querySelectorAll('[data-testid="UserName"]').forEach((el) => processContainer(el, 'profile'));
    document.querySelectorAll('[data-testid="UserCell"]').forEach((el) => processContainer(el, 'cell'));
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scanPage, 80);
  }

  async function triggerOfficialXBlock(handle, sourceArticle) {
    let moreBtn = null;
    if (sourceArticle && document.contains(sourceArticle)) {
      const carets = sourceArticle.querySelectorAll('[data-testid="caret"]');
      for (const c of carets) {
        if (c.closest('article[data-testid="tweet"]') === sourceArticle) {
          moreBtn = c;
          break;
        }
      }
    } else {
      moreBtn = document.querySelector('[data-testid="userActions"]');
    }

    if (!moreBtn) {
      showToast('未找到 X 原生菜单按钮，请手动点击 "..." 拉黑');
      return false;
    }

    moreBtn.click();
    const blockMenuItem = await waitForElement(() => {
      const byTestId = document.querySelector('[role="menu"] [data-testid="block"]');
      if (byTestId) return byTestId;
      const items = document.querySelectorAll('[role="menu"] [role="menuitem"]');
      for (const item of items) {
        const text = (item.textContent || '').trim();
        if (/(屏蔽|拉黑|Block)\s*@/i.test(text) && !/(取消屏蔽|Unblock)/i.test(text)) return item;
      }
      return null;
    }, 1500);

    if (!blockMenuItem) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      showToast(`未找到「屏蔽 @${handle}」选项（可能已拉黑或为本人账号）`);
      return false;
    }

    blockMenuItem.click();
    const confirmBtn = await waitForElement(
      () => document.querySelector('[data-testid="confirmationSheetConfirm"]'),
      1500
    );
    if (confirmBtn) {
      confirmBtn.click();
      showToast(`已通过 X 官方拉黑 @${handle}`);
    } else {
      showToast(`已打开拉黑弹窗，请点击确认拉黑 @${handle}`);
    }
    return true;
  }

  function closePopover() {
    if (activePopoverCleanup) {
      activePopoverCleanup();
      activePopoverCleanup = null;
    }
    document.querySelectorAll('.xtag-popover, .xtag-popover-backdrop').forEach((el) => el.remove());
  }

  function openTagPopover(handle, displayName, anchorEl, tweetInfo = null) {
    closePopover();
    const sourceArticle = anchorEl && anchorEl.closest ? anchorEl.closest('article[data-testid="tweet"]') : null;
    const resolvedTweetInfo = tweetInfo || (sourceArticle ? extractTweetInfo(sourceArticle, handle, displayName) : null);

    const existing = state.users[handle] || {
      handle,
      displayName: displayName || '@' + handle,
      tags: [],
      note: '',
      blocked: false,
      officialBlocked: false
    };

    let selectedTags = Array.isArray(existing.tags)
      ? existing.tags.map((t) => ({ label: t.label, color: t.color || '#3b82f6' }))
      : [];
    let isLocalBlocked = Boolean(existing.blocked);
    let activeTagLabel = selectedTags.length > 0 ? selectedTags[selectedTags.length - 1].label : null;
    let selectedColor = selectedTags.length > 0 ? selectedTags[selectedTags.length - 1].color : COLOR_PALETTE[0];

    const backdrop = document.createElement('div');
    backdrop.className = 'xtag-popover-backdrop';

    const popover = document.createElement('div');
    popover.className = `xtag-popover ${isDarkTheme() ? 'xtag-theme-dark' : 'xtag-theme-light'}`;

    const renderPopover = () => {
      const selectedLabels = new Set(selectedTags.map((t) => t.label));
      const presetLabels = new Set(state.presets.map((p) => p.label));
      const extraTags = selectedTags.filter((t) => !presetLabels.has(t.label));
      const allChips = [...state.presets.map((p) => ({ label: p.label, color: p.color })), ...extraTags];
      const blockedTagSet = new Set((state.settings && state.settings.blockedTags) || []);
      const hasBlockedTagSelected = selectedTags.some((t) => blockedTagSet.has(t.label));
      const currentNote = popover.querySelector('#xtag-note-input')?.value ?? existing.note ?? '';
      const isStarred = Boolean(resolvedTweetInfo && state.posts && state.posts[resolvedTweetInfo.id]);

      popover.innerHTML = `
        <div class="xtag-pop-header">
          <div>
            <div class="xtag-pop-name">${escapeHtml(displayName || existing.displayName || '@' + handle)}</div>
            <div class="xtag-pop-handle">@${escapeHtml(handle)}</div>
          </div>
          <button type="button" class="xtag-pop-close" aria-label="关闭">×</button>
        </div>

        <div class="xtag-pop-section">
          <span class="xtag-pop-label">选择标签（可多选）</span>
          <div class="xtag-preset-grid">
            ${allChips.map((chip) => {
              const isSel = selectedLabels.has(chip.label);
              const isTagBlocked = blockedTagSet.has(chip.label);
              const style = isSel ? `background:${chip.color};border-color:${chip.color};color:#fff;` : '';
              return `
                <button type="button" class="xtag-preset-chip ${isSel ? 'is-selected' : ''}" data-label="${escapeHtml(chip.label)}" data-color="${escapeHtml(chip.color)}" style="${style}">
                  <span class="xtag-color-dot" style="background:${isSel ? '#ffffff' : escapeHtml(chip.color)}"></span>
                  <span>${escapeHtml(chip.label)}${isTagBlocked ? ' · 屏蔽' : ''}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="xtag-pop-section">
          <span class="xtag-pop-label">自定义新标签</span>
          <div class="xtag-custom-row">
            <input type="text" class="xtag-input" id="xtag-custom-input" placeholder="如：AI 领域大佬 / 标题党" maxlength="20" />
            <button type="button" class="xtag-btn xtag-btn-secondary xtag-btn-sm" id="xtag-custom-add">添加</button>
          </div>
          <div class="xtag-palette">
            ${COLOR_PALETTE.map((c) => `
              <button type="button" class="xtag-swatch ${c === selectedColor ? 'is-active' : ''}" data-color="${c}" style="background:${c}"></button>
            `).join('')}
          </div>
        </div>

        <div class="xtag-pop-section">
          <span class="xtag-pop-label">备注 / 评价理由（可选）</span>
          <textarea class="xtag-textarea" id="xtag-note-input" placeholder="记录为什么这样评价该博主...">${escapeHtml(currentNote)}</textarea>
        </div>

        <div class="xtag-pop-section xtag-options-stack">
          ${resolvedTweetInfo ? `
            <button type="button" class="xtag-btn-star-post" id="xtag-star-post-btn">
              ${isStarred ? '★ 已标记这篇文章（点击取消）' : '☆ 标记这篇文章（方便以后回看）'}
            </button>
          ` : ''}
          <button type="button" class="xtag-btn-local-block ${isLocalBlocked ? 'is-active' : ''}" id="xtag-local-block-btn">
            ${isLocalBlocked ? '✓ 已本地屏蔽该博主（点击取消）' : `本地屏蔽该博主（隐藏 TA 全部推文）${hasBlockedTagSelected ? ' · 标签已屏蔽' : ''}`}
          </button>
          <button type="button" class="xtag-btn-official-block" id="xtag-official-block-btn">
            X 官方拉黑 @${escapeHtml(handle)}
          </button>
        </div>

        <div class="xtag-pop-footer">
          <div>
            ${state.users[handle] ? '<button type="button" class="xtag-btn xtag-btn-danger" id="xtag-clear-btn">清除标记</button>' : ''}
          </div>
          <div class="xtag-pop-actions">
            <button type="button" class="xtag-btn xtag-btn-secondary" id="xtag-cancel-btn">取消</button>
            <button type="button" class="xtag-btn xtag-btn-primary" id="xtag-save-btn">保存</button>
          </div>
        </div>
      `;

      popover.querySelector('.xtag-pop-close').addEventListener('click', closePopover);
      popover.querySelector('#xtag-cancel-btn').addEventListener('click', closePopover);

      popover.querySelectorAll('.xtag-preset-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const label = btn.dataset.label;
          const color = btn.dataset.color;
          const idx = selectedTags.findIndex((t) => t.label === label);
          if (idx >= 0) {
            selectedTags.splice(idx, 1);
            if (activeTagLabel === label) {
              activeTagLabel = selectedTags.length > 0 ? selectedTags[selectedTags.length - 1].label : null;
              if (activeTagLabel) selectedColor = selectedTags[selectedTags.length - 1].color;
            }
          } else {
            selectedTags.push({ label, color });
            activeTagLabel = label;
            selectedColor = color;
          }
          renderPopover();
        });
      });

      popover.querySelectorAll('.xtag-swatch').forEach((swatch) => {
        swatch.addEventListener('click', () => {
          selectedColor = swatch.dataset.color;
          const customInputVal = (popover.querySelector('#xtag-custom-input')?.value || '').trim();
          if (!customInputVal && activeTagLabel) {
            const targetTag = selectedTags.find((t) => t.label === activeTagLabel);
            if (targetTag) {
              targetTag.color = selectedColor;
              if (state.presets.some((p) => p.label === activeTagLabel && p.color !== selectedColor)) {
                state.presets = state.presets.map((p) =>
                  p.label === activeTagLabel ? { ...p, color: selectedColor } : p
                );
                savePresets(state.presets);
              }
              renderPopover();
              return;
            }
          }
          popover.querySelectorAll('.xtag-swatch').forEach((s) => s.classList.remove('is-active'));
          swatch.classList.add('is-active');
        });
      });

      const addCustomTag = () => {
        const input = popover.querySelector('#xtag-custom-input');
        const label = (input.value || '').trim();
        if (!label) return;
        if (!selectedTags.some((t) => t.label === label)) {
          selectedTags.push({ label, color: selectedColor });
        }
        activeTagLabel = label;
        if (!state.presets.some((p) => p.label === label)) {
          state.presets = [...state.presets, { id: 'preset_' + Date.now(), label, color: selectedColor }];
          savePresets(state.presets);
        }
        renderPopover();
      };

      popover.querySelector('#xtag-custom-add').addEventListener('click', addCustomTag);
      popover.querySelector('#xtag-custom-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addCustomTag();
        }
      });

      const clearBtn = popover.querySelector('#xtag-clear-btn');
      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          closePopover();
          const next = { ...state.users };
          delete next[handle];
          state.users = next;
          saveUsers(state.users);
          scheduleScan();
        });
      }

      const readDraft = () => ({
        note: (popover.querySelector('#xtag-note-input')?.value || '').trim(),
        blocked: isLocalBlocked,
        pendingCustom: (popover.querySelector('#xtag-custom-input')?.value || '').trim()
      });

      const persistDraft = (draft, markOfficialBlocked = false) => {
        const { note, blocked, pendingCustom } = draft;
        const officialBlocked = markOfficialBlocked || Boolean(existing.officialBlocked);

        if (pendingCustom && !selectedTags.some((t) => t.label === pendingCustom)) {
          selectedTags.push({ label: pendingCustom, color: selectedColor });
          if (!state.presets.some((p) => p.label === pendingCustom)) {
            state.presets = [...state.presets, { id: 'preset_' + Date.now(), label: pendingCustom, color: selectedColor }];
            savePresets(state.presets);
          }
        }

        const next = { ...state.users };
        if (selectedTags.length === 0 && !note && !blocked && !officialBlocked) {
          delete next[handle];
        } else {
          next[handle] = {
            handle,
            displayName: displayName || existing.displayName || '@' + handle,
            tags: selectedTags,
            note,
            blocked,
            officialBlocked,
            updatedAt: Date.now()
          };
        }
        state.users = next;
        saveUsers(state.users);
      };

      const starPostBtn = popover.querySelector('#xtag-star-post-btn');
      if (starPostBtn && resolvedTweetInfo) {
        starPostBtn.addEventListener('click', () => {
          toggleStarPost(resolvedTweetInfo);
          renderPopover();
          scheduleScan();
        });
      }

      popover.querySelector('#xtag-local-block-btn').addEventListener('click', () => {
        isLocalBlocked = !isLocalBlocked;
        const draft = readDraft();
        if (isLocalBlocked) {
          closePopover();
          persistDraft(draft, false);
          showToast(`已本地屏蔽 @${handle}`);
        } else {
          persistDraft(draft, false);
          renderPopover();
          showToast(`已取消本地屏蔽 @${handle}`);
        }
        scheduleScan();
      });

      popover.querySelector('#xtag-official-block-btn').addEventListener('click', async () => {
        const draft = readDraft();
        closePopover();
        const ok = await triggerOfficialXBlock(handle, sourceArticle);
        persistDraft(draft, ok);
        scheduleScan();
      });

      popover.querySelector('#xtag-save-btn').addEventListener('click', () => {
        const draft = readDraft();
        closePopover();
        persistDraft(draft, false);
        scheduleScan();
      });
    };

    renderPopover();
    document.body.appendChild(backdrop);
    document.body.appendChild(popover);

    const rect = anchorEl.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    let left = rect.left;
    let top = rect.bottom + 8;
    if (left + popRect.width > window.innerWidth - 12) left = Math.max(12, window.innerWidth - popRect.width - 12);
    if (top + popRect.height > window.innerHeight - 12) top = Math.max(12, rect.top - popRect.height - 8);
    popover.style.left = `${Math.max(12, left)}px`;
    popover.style.top = `${Math.max(12, top)}px`;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closePopover();
    };

    const targetEl =
      sourceArticle ||
      (anchorEl && anchorEl.closest ? anchorEl.closest('[data-testid="UserCell"], [data-testid="UserName"]') : null) ||
      anchorEl;

    const onScroll = (e) => {
      if (e && e.target instanceof Node && popover.contains(e.target)) return;
      if (!targetEl || !document.contains(targetEl)) {
        closePopover();
        return;
      }
      const r = targetEl.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= window.innerHeight || (r.width === 0 && r.height === 0)) {
        closePopover();
      }
    };

    let io = null;
    if (targetEl && typeof IntersectionObserver !== 'undefined') {
      let seenVisible = false;
      io = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) seenVisible = true;
          else if (seenVisible) closePopover();
        }
      }, { root: null, threshold: 0 });
      io.observe(targetEl);
    }

    backdrop.addEventListener('click', closePopover);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });

    activePopoverCleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      if (io) {
        io.disconnect();
        io = null;
      }
      backdrop.remove();
      popover.remove();
    };
  }

  // ---------- 悬浮管理面板（手机 / 桌面通用） ----------
  function closeDrawer() {
    if (activeDrawerCleanup) {
      activeDrawerCleanup();
      activeDrawerCleanup = null;
    }
    document.querySelectorAll('.xtag-drawer, .xtag-drawer-backdrop').forEach((el) => el.remove());
  }

  function openDrawer() {
    closePopover();
    closeDrawer();

    let activeTab = 'users';
    let userFilter = '__ALL__';
    let userSearch = '';
    let postFilter = '__ALL__';
    let postSearch = '';
    let expandedAuthors = new Set();
    let newPresetColor = COLOR_PALETTE[0];
    let backupMsg = '';

    const backdrop = document.createElement('div');
    backdrop.className = 'xtag-drawer-backdrop';

    const drawer = document.createElement('div');
    drawer.className = 'xtag-drawer';

    const renderDrawer = () => {
      const totalUsers = Object.keys(state.users).length;
      const blockedSet = new Set((state.settings && state.settings.blockedTags) || []);

      // 1. 已标记博主
      const taggedUsers = Object.values(state.users)
        .filter((u) => (u.tags && u.tags.length > 0) || Boolean(u.note) || Boolean(u.blocked))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const isLocalBlocked = (u) => Boolean(u.blocked) || (u.tags || []).some((t) => blockedSet.has(t.label));
      const localBlockedCount = taggedUsers.filter(isLocalBlocked).length;

      const userTagCounts = new Map();
      taggedUsers.forEach((u) => (u.tags || []).forEach((t) => userTagCounts.set(t.label, (userTagCounts.get(t.label) || 0) + 1)));
      const sortedUserTags = Array.from(userTagCounts.entries()).sort((a, b) => b[1] - a[1]);

      const postCountByHandle = new Map();
      Object.values(state.posts || {}).forEach((p) => {
        if (p && p.handle) postCountByHandle.set(p.handle, (postCountByHandle.get(p.handle) || 0) + 1);
      });

      const uq = userSearch.trim().toLowerCase();
      const filteredUsers = taggedUsers.filter((u) => {
        if (userFilter === '__BLOCKED__' && !isLocalBlocked(u)) return false;
        if (userFilter !== '__ALL__' && userFilter !== '__BLOCKED__' && !(u.tags || []).some((t) => t.label === userFilter)) return false;
        if (!uq) return true;
        return (u.handle || '').toLowerCase().includes(uq) ||
          (u.displayName || '').toLowerCase().includes(uq) ||
          (u.note || '').toLowerCase().includes(uq) ||
          (u.tags || []).some((t) => t.label.toLowerCase().includes(uq));
      });

      // 2. 收藏文章
      const allPosts = Object.values(state.posts || {}).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
      const postTagCounts = new Map();
      allPosts.forEach((p) => {
        const u = state.users[p.handle];
        ((u && u.tags) || []).forEach((t) => postTagCounts.set(t.label, (postTagCounts.get(t.label) || 0) + 1));
      });
      const sortedPostTags = Array.from(postTagCounts.entries()).sort((a, b) => b[1] - a[1]);

      const pq = postSearch.trim().toLowerCase().replace(/^@/, '');
      const filteredPosts = allPosts.filter((p) => {
        const u = state.users[p.handle];
        const tags = (u && u.tags) || [];
        if (postFilter !== '__ALL__' && !tags.some((t) => t.label === postFilter)) return false;
        if (!pq) return true;
        return (p.handle || '').toLowerCase().includes(pq) ||
          (p.displayName || (u && u.displayName) || '').toLowerCase().includes(pq) ||
          (p.text || '').toLowerCase().includes(pq) ||
          tags.some((t) => t.label.toLowerCase().includes(pq));
      });

      const groupMap = new Map();
      filteredPosts.forEach((p) => {
        if (!groupMap.has(p.handle)) groupMap.set(p.handle, []);
        groupMap.get(p.handle).push(p);
      });
      const postGroups = Array.from(groupMap.entries()).map(([h, list]) => ({
        handle: h,
        posts: list,
        latestAt: list[0]?.savedAt || 0
      })).sort((a, b) => b.latestAt - a.latestAt);

      // 3. 官方拉黑
      const officialUsers = Object.values(state.users)
        .filter((u) => Boolean(u.officialBlocked))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

      drawer.innerHTML = `
        <div class="xtag-d-header">
          <div class="xtag-d-title-row">
            <div class="xtag-d-title">
              <span>X 博主标签助手</span>
              <span class="xtag-d-count">${totalUsers} 位博主</span>
            </div>
            <button type="button" class="xtag-pop-close js-d-close">×</button>
          </div>
          <div class="xtag-d-tabs">
            <button type="button" class="xtag-d-tab ${activeTab === 'users' ? 'is-active' : ''}" data-tab="users">已标记</button>
            <button type="button" class="xtag-d-tab ${activeTab === 'posts' ? 'is-active' : ''}" data-tab="posts">文章</button>
            <button type="button" class="xtag-d-tab ${activeTab === 'official' ? 'is-active' : ''}" data-tab="official">官方拉黑</button>
            <button type="button" class="xtag-d-tab ${activeTab === 'presets' ? 'is-active' : ''}" data-tab="presets">标签管理</button>
            <button type="button" class="xtag-d-tab ${activeTab === 'backup' ? 'is-active' : ''}" data-tab="backup">备份</button>
          </div>
        </div>

        <div class="xtag-d-main">
          <!-- Tab: 已标记 -->
          <div class="xtag-d-panel ${activeTab === 'users' ? 'is-active' : ''}">
            <div class="xtag-d-top">
              <input type="text" class="xtag-d-search" id="xtag-d-user-search" value="${escapeHtml(userSearch)}" placeholder="搜索 @用户名、昵称、标签或备注..." />
              <div class="xtag-d-filters">
                <button type="button" class="xtag-d-pill js-ufilter ${userFilter === '__ALL__' ? 'is-active' : ''}" data-f="__ALL__">全部 (${taggedUsers.length})</button>
                ${localBlockedCount > 0 ? `<button type="button" class="xtag-d-pill js-ufilter ${userFilter === '__BLOCKED__' ? 'is-active' : ''}" data-f="__BLOCKED__">本地屏蔽 (${localBlockedCount})</button>` : ''}
                ${sortedUserTags.map(([l, c]) => `<button type="button" class="xtag-d-pill js-ufilter ${userFilter === l ? 'is-active' : ''}" data-f="${escapeHtml(l)}">${escapeHtml(l)} (${c})</button>`).join('')}
              </div>
            </div>
            <div class="xtag-d-scroll">
              ${filteredUsers.length === 0 ? '<div class="xtag-d-empty">暂无符合条件的已标记博主</div>' : filteredUsers.map((u) => {
                const pCount = postCountByHandle.get(u.handle) || 0;
                const byTag = (u.tags || []).some((t) => blockedSet.has(t.label));
                const manualBlk = Boolean(u.blocked);
                const statusBadge = u.officialBlocked
                  ? '<span class="xtag-d-badge-off">官方已拉黑</span>'
                  : manualBlk
                    ? '<span class="xtag-d-badge-off">已屏蔽</span>'
                    : byTag
                      ? '<span class="xtag-d-badge-off">已屏蔽</span>'
                      : '';
                const blockBtn = manualBlk
                  ? '<button type="button" class="xtag-d-ibtn js-ublock is-blocked">取消屏蔽</button>'
                  : byTag
                    ? ''
                    : '<button type="button" class="xtag-d-ibtn js-ublock">屏蔽</button>';
                return `
                  <div class="xtag-d-card" data-handle="${escapeHtml(u.handle)}">
                    <div class="xtag-d-card-top">
                      <a class="xtag-d-link" href="https://x.com/${encodeURIComponent(u.handle)}" target="_blank" rel="noopener noreferrer">
                        <span class="xtag-d-name">${escapeHtml(u.displayName || '@' + u.handle)}${statusBadge}</span>
                        <span class="xtag-d-handle">@${escapeHtml(u.handle)}${pCount > 0 ? `<button type="button" class="xtag-d-bcount js-jump-posts" data-handle="${escapeHtml(u.handle)}">★ ${pCount}篇</button>` : ''}</span>
                      </a>
                      <div class="xtag-d-actions">
                        ${blockBtn}
                        <button type="button" class="xtag-d-ibtn is-danger js-udel">清除</button>
                      </div>
                    </div>
                    ${(u.tags && u.tags.length) ? `<div class="xtag-d-tags">${u.tags.map((t) => `<span class="xtag-d-tag" style="background:${hexToRgba(t.color || '#3b82f6', 0.2)};border-color:${hexToRgba(t.color || '#3b82f6', 0.5)};color:#f8fafc;"><span>${escapeHtml(t.label)}</span><button type="button" class="xtag-d-tag-x js-rm-utag" data-label="${escapeHtml(t.label)}">×</button></span>`).join('')}</div>` : ''}
                    ${u.note ? `<div class="xtag-d-note">${escapeHtml(u.note)}</div>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Tab: 文章 -->
          <div class="xtag-d-panel ${activeTab === 'posts' ? 'is-active' : ''}">
            <div class="xtag-d-top">
              <input type="text" class="xtag-d-search" id="xtag-d-post-search" value="${escapeHtml(postSearch)}" placeholder="搜索博主、标签或文章内容..." />
              <div class="xtag-d-filters">
                <button type="button" class="xtag-d-pill js-pfilter ${postFilter === '__ALL__' ? 'is-active' : ''}" data-f="__ALL__">全部 (${allPosts.length})</button>
                ${sortedPostTags.map(([l, c]) => `<button type="button" class="xtag-d-pill js-pfilter ${postFilter === l ? 'is-active' : ''}" data-f="${escapeHtml(l)}">${escapeHtml(l)} (${c})</button>`).join('')}
              </div>
            </div>
            <div class="xtag-d-scroll">
              ${postGroups.length === 0 ? '<div class="xtag-d-empty">暂无标记文章<br/>点已打标博主推文旁的「☆」即可收藏</div>' : postGroups.map(({ handle: h, posts }) => {
                const u = state.users[h];
                const tags = (u && u.tags) || [];
                const dName = (u && u.displayName) || posts[0]?.displayName || '@' + h;
                const isOpen = Boolean(pq) || expandedAuthors.has(h);
                const latestP = posts[0];
                const latestFirst = latestP ? (String(latestP.fullText || latestP.text || '').split(/\r?\n/).map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '') : '';
                const latestTitle = (latestP && latestP.title && latestP.title.trim()) || (latestFirst.length > 42 ? latestFirst.slice(0, 42) + '…' : latestFirst);
                return `
                  <div class="xtag-d-group ${isOpen ? 'is-open' : ''}" data-handle="${escapeHtml(h)}">
                    <button type="button" class="xtag-d-ghead js-toggle-group">
                      <div style="min-width:0;flex:1;">
                        <div style="font-weight:700;font-size:13px;">${escapeHtml(dName)} <span style="color:#71767b;font-weight:400;font-size:11.5px;">@${escapeHtml(h)}</span></div>
                        ${tags.length ? `<div class="xtag-d-tags" style="margin-top:4px;">${tags.map((t) => `<span class="xtag-d-tag" style="background:${hexToRgba(t.color || '#3b82f6', 0.2)};border-color:${hexToRgba(t.color || '#3b82f6', 0.5)};color:#f8fafc;">${escapeHtml(t.label)}</span>`).join('')}</div>` : ''}
                        ${(!isOpen && latestTitle) ? `<div style="margin-top:5px;font-size:12px;color:#cbd5e1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(latestTitle)}</div>` : ''}
                      </div>
                      <span class="xtag-d-bcount">★ ${posts.length}</span>
                    </button>
                    <div class="xtag-d-gbody">
                      ${posts.map((p) => {
                        const firstLine = String(p.fullText || p.text || '').split(/\r?\n/).map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '';
                        const pTitle = (p.title && p.title.trim()) || (firstLine.length > 42 ? firstLine.slice(0, 42) + '…' : firstLine) || '查看原文';
                        return `
                        <div class="xtag-d-subpost" data-pid="${escapeHtml(p.id)}">
                          <a class="xtag-d-snippet" style="font-weight:700;color:#f8fafc;margin-bottom:3px;" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(pTitle)}</a>
                          <a class="xtag-d-snippet" style="font-size:12px;color:#9ca3af;" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.text || '')}</a>
                          <div class="xtag-d-meta">
                            <span>${escapeHtml(formatShortDate(p.savedAt))}</span>
                            <div class="xtag-d-actions">
                              <a class="xtag-d-ibtn" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">原文 ↗</a>
                              <button type="button" class="xtag-d-ibtn is-danger js-pdel">移除</button>
                            </div>
                          </div>
                        </div>
                      `;
                      }).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Tab: 官方拉黑 -->
          <div class="xtag-d-panel ${activeTab === 'official' ? 'is-active' : ''}">
            <div class="xtag-d-top" style="display:flex;align-items:center;justify-content:space-between;">
              <span style="font-size:12px;color:#9ca3af;">已记录 ${officialUsers.length} 位官方拉黑博主</span>
              <a class="xtag-d-ibtn" href="https://x.com/settings/blocked/all" target="_blank" rel="noopener noreferrer">X 官方黑名单 ↗</a>
            </div>
            <div class="xtag-d-scroll">
              ${officialUsers.length === 0 ? '<div class="xtag-d-empty">暂无通过插件官方拉黑的博主</div>' : officialUsers.map((u) => `
                <div class="xtag-d-card" data-handle="${escapeHtml(u.handle)}">
                  <div class="xtag-d-card-top">
                    <a class="xtag-d-link" href="https://x.com/${encodeURIComponent(u.handle)}" target="_blank" rel="noopener noreferrer">
                      <span class="xtag-d-name">${escapeHtml(u.displayName || '@' + u.handle)}<span class="xtag-d-badge-off">官方已拉黑</span></span>
                      <span class="xtag-d-handle">@${escapeHtml(u.handle)}</span>
                    </a>
                    <div class="xtag-d-actions">
                      <a class="xtag-d-ibtn" href="https://x.com/${encodeURIComponent(u.handle)}" target="_blank" rel="noopener noreferrer">主页 ↗</a>
                      <button type="button" class="xtag-d-ibtn is-danger js-off-rm">移出</button>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Tab: 标签管理 -->
          <div class="xtag-d-panel is-scroll ${activeTab === 'presets' ? 'is-active' : ''}">
            <div class="xtag-d-card" style="margin-bottom:10px;">
              <div style="font-weight:700;margin-bottom:8px;">新增标签</div>
              <div style="display:flex;gap:6px;margin-bottom:8px;">
                <input type="text" class="xtag-d-search" id="xtag-d-new-preset" style="margin-bottom:0;" placeholder="如：深度科普 / 搬运号" maxlength="20" />
                <button type="button" class="xtag-btn xtag-btn-primary xtag-btn-sm" id="xtag-d-add-preset">添加</button>
              </div>
              <div class="xtag-palette">
                ${COLOR_PALETTE.map((c) => `<button type="button" class="xtag-swatch js-d-swatch ${c === newPresetColor ? 'is-active' : ''}" data-color="${c}" style="background:${c}"></button>`).join('')}
              </div>
            </div>
            <div class="xtag-d-tip">点标签右侧的「屏蔽」后，所有带该标签的博主推文、回复和推荐都会在本地自动彻底隐藏，再点一次即可恢复（不影响 X 官方黑名单）。</div>
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${state.presets.map((p) => {
                const isBlk = blockedSet.has(p.label);
                return `
                  <div class="xtag-d-card" style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;" data-id="${escapeHtml(p.id)}" data-label="${escapeHtml(p.label)}">
                    <div style="display:flex;align-items:center;gap:8px;font-weight:600;">
                      <span style="width:10px;height:10px;border-radius:50%;background:${escapeHtml(p.color)};display:inline-block;"></span>
                      <span>${escapeHtml(p.label)}</span>
                    </div>
                    <div class="xtag-d-actions">
                      <button type="button" class="xtag-d-ibtn js-pblock ${isBlk ? 'is-blocked' : ''}">${isBlk ? '已屏蔽' : '屏蔽'}</button>
                      <button type="button" class="xtag-d-ibtn is-danger js-pdel-preset">删除</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Tab: 备份 -->
          <div class="xtag-d-panel is-scroll ${activeTab === 'backup' ? 'is-active' : ''}">
            <div class="xtag-d-card" style="margin-bottom:10px;">
              <div style="font-weight:700;margin-bottom:6px;">数据导出（与 Chrome 插件版互通）</div>
              <p style="font-size:12px;color:#9ca3af;margin-bottom:10px;">将博主标签、收藏文章与屏蔽规则导出为 JSON 文件，可在手机与电脑间互相导入。</p>
              <button type="button" class="xtag-btn xtag-btn-primary" style="width:100%;" id="xtag-d-export">导出 JSON 备份文件</button>
            </div>
            <div class="xtag-d-card">
              <div style="font-weight:700;margin-bottom:6px;">数据导入</div>
              <p style="font-size:12px;color:#9ca3af;margin-bottom:10px;">选择 Chrome 插件或油猴导出的 JSON 文件，自动合并数据。</p>
              <input type="file" id="xtag-d-import-file" accept=".json,application/json" hidden />
              <button type="button" class="xtag-btn xtag-btn-secondary" style="width:100%;" id="xtag-d-import">选择 JSON 文件导入</button>
              ${backupMsg ? `<div style="margin-top:8px;font-size:12px;color:#10b981;">${escapeHtml(backupMsg)}</div>` : ''}
            </div>
          </div>
        </div>
      `;

      // 事件绑定
      drawer.querySelector('.js-d-close').addEventListener('click', closeDrawer);
      drawer.querySelectorAll('.xtag-d-tab').forEach((t) => {
        t.addEventListener('click', () => {
          activeTab = t.dataset.tab;
          renderDrawer();
        });
      });

      const uSearchEl = drawer.querySelector('#xtag-d-user-search');
      if (uSearchEl) {
        uSearchEl.addEventListener('input', (e) => {
          userSearch = e.target.value || '';
          renderDrawer();
          const el = drawer.querySelector('#xtag-d-user-search');
          if (el) { el.focus(); el.setSelectionRange(userSearch.length, userSearch.length); }
        });
      }

      const pSearchEl = drawer.querySelector('#xtag-d-post-search');
      if (pSearchEl) {
        pSearchEl.addEventListener('input', (e) => {
          postSearch = e.target.value || '';
          renderDrawer();
          const el = drawer.querySelector('#xtag-d-post-search');
          if (el) { el.focus(); el.setSelectionRange(postSearch.length, postSearch.length); }
        });
      }

      drawer.querySelectorAll('.js-ufilter').forEach((b) => b.addEventListener('click', () => { userFilter = b.dataset.f; renderDrawer(); }));
      drawer.querySelectorAll('.js-pfilter').forEach((b) => b.addEventListener('click', () => { postFilter = b.dataset.f; renderDrawer(); }));

      drawer.querySelectorAll('.js-jump-posts').forEach((b) => b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const h = b.dataset.handle;
        postFilter = '__ALL__';
        postSearch = '@' + h;
        expandedAuthors.add(h);
        activeTab = 'posts';
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-rm-utag').forEach((b) => b.addEventListener('click', () => {
        const h = b.closest('.xtag-d-card').dataset.handle;
        const label = b.dataset.label;
        const u = state.users[h];
        if (!u) return;
        const nextTags = (u.tags || []).filter((t) => t.label !== label);
        const next = { ...state.users };
        if (nextTags.length === 0 && !u.note && !u.blocked && !u.officialBlocked) delete next[h];
        else next[h] = { ...u, tags: nextTags, updatedAt: Date.now() };
        state.users = next;
        saveUsers(state.users);
        scheduleScan();
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-ublock').forEach((b) => b.addEventListener('click', () => {
        const h = b.closest('.xtag-d-card').dataset.handle;
        const u = state.users[h];
        if (!u) return;
        state.users = { ...state.users, [h]: { ...u, blocked: !u.blocked, updatedAt: Date.now() } };
        saveUsers(state.users);
        scheduleScan();
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-udel').forEach((b) => b.addEventListener('click', () => {
        const h = b.closest('.xtag-d-card').dataset.handle;
        const next = { ...state.users };
        delete next[h];
        state.users = next;
        saveUsers(state.users);
        scheduleScan();
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-toggle-group').forEach((b) => b.addEventListener('click', () => {
        const g = b.closest('.xtag-d-group');
        const h = g.dataset.handle;
        if (expandedAuthors.has(h)) expandedAuthors.delete(h);
        else expandedAuthors.add(h);
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-pdel').forEach((b) => b.addEventListener('click', () => {
        const pid = b.closest('.xtag-d-subpost').dataset.pid;
        const next = { ...(state.posts || {}) };
        delete next[pid];
        state.posts = next;
        savePosts(state.posts);
        scheduleScan();
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-off-rm').forEach((b) => b.addEventListener('click', () => {
        const h = b.closest('.xtag-d-card').dataset.handle;
        const u = state.users[h];
        if (!u) return;
        const next = { ...state.users };
        if ((!u.tags || !u.tags.length) && !u.note && !u.blocked) delete next[h];
        else next[h] = { ...u, officialBlocked: false, updatedAt: Date.now() };
        state.users = next;
        saveUsers(state.users);
        scheduleScan();
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-d-swatch').forEach((s) => s.addEventListener('click', () => {
        newPresetColor = s.dataset.color;
        renderDrawer();
      }));

      const addPresetBtn = drawer.querySelector('#xtag-d-add-preset');
      if (addPresetBtn) {
        addPresetBtn.addEventListener('click', () => {
          const inp = drawer.querySelector('#xtag-d-new-preset');
          const label = (inp && inp.value || '').trim();
          if (!label) return;
          if (!state.presets.some((p) => p.label === label)) {
            state.presets = [...state.presets, { id: 'preset_' + Date.now(), label, color: newPresetColor }];
            savePresets(state.presets);
          }
          renderDrawer();
        });
      }

      drawer.querySelectorAll('.js-pblock').forEach((b) => b.addEventListener('click', () => {
        const label = b.closest('.xtag-d-card').dataset.label;
        const nextSet = new Set((state.settings && state.settings.blockedTags) || []);
        if (nextSet.has(label)) nextSet.delete(label);
        else nextSet.add(label);
        state.settings = { blockedTags: Array.from(nextSet) };
        saveSettings(state.settings);
        scheduleScan();
        renderDrawer();
      }));

      drawer.querySelectorAll('.js-pdel-preset').forEach((b) => b.addEventListener('click', () => {
        const card = b.closest('.xtag-d-card');
        const id = card.dataset.id;
        const label = card.dataset.label;
        state.presets = state.presets.filter((p) => p.id !== id);
        savePresets(state.presets);
        if (state.settings && state.settings.blockedTags.includes(label)) {
          state.settings = { blockedTags: state.settings.blockedTags.filter((l) => l !== label) };
          saveSettings(state.settings);
        }
        scheduleScan();
        renderDrawer();
      }));

      const expBtn = drawer.querySelector('#xtag-d-export');
      if (expBtn) {
        expBtn.addEventListener('click', () => {
          const payload = {
            version: 1,
            exportedAt: new Date().toISOString(),
            presets: state.presets,
            settings: state.settings,
            users: state.users,
            posts: state.posts || {}
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `x-user-tags-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          URL.revokeObjectURL(url);
          backupMsg = '已触发 JSON 备份下载。';
          renderDrawer();
        });
      }

      const impBtn = drawer.querySelector('#xtag-d-import');
      const impFile = drawer.querySelector('#xtag-d-import-file');
      if (impBtn && impFile) {
        impBtn.addEventListener('click', () => impFile.click());
        impFile.addEventListener('change', async (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          try {
            const data = JSON.parse(await file.text());
            if (!data || typeof data.users !== 'object') throw new Error('JSON 格式不正确');
            const mergedUsers = { ...state.users };
            let count = 0;
            for (const [rawKey, val] of Object.entries(data.users)) {
              const h = normalizeHandle((val && val.handle) || rawKey);
              if (!h || !val) continue;
              mergedUsers[h] = {
                handle: h,
                displayName: val.displayName || '@' + h,
                tags: Array.isArray(val.tags) ? val.tags : [],
                note: typeof val.note === 'string' ? val.note : '',
                blocked: Boolean(val.blocked),
                officialBlocked: Boolean(val.officialBlocked),
                updatedAt: val.updatedAt || Date.now()
              };
              count++;
            }
            if (Array.isArray(data.presets) && data.presets.length > 0) {
              const existingLabels = new Set(state.presets.map((p) => p.label));
              const extra = data.presets.filter((p) => p && p.label && !existingLabels.has(p.label));
              if (extra.length) {
                state.presets = [...state.presets, ...extra];
                savePresets(state.presets);
              }
            }
            if (data.settings && Array.isArray(data.settings.blockedTags)) {
              const mergedBlocked = new Set([...((state.settings && state.settings.blockedTags) || []), ...data.settings.blockedTags]);
              state.settings = { blockedTags: Array.from(mergedBlocked) };
              saveSettings(state.settings);
            }
            if (data.posts && typeof data.posts === 'object') {
              const mergedPosts = { ...(state.posts || {}) };
              for (const [rawId, p] of Object.entries(data.posts)) {
                const id = String((p && p.id) || rawId || '').trim();
                const h = normalizeHandle(p && p.handle);
                if (!id || !h) continue;
                mergedPosts[id] = {
                  id,
                  url: (p && p.url) || `https://x.com/${h}/status/${id}`,
                  handle: h,
                  displayName: (p && p.displayName) || '@' + h,
                  text: (p && p.text) || '',
                  fullText: (p && p.fullText) || (p && p.text) || '',
                  savedAt: (p && p.savedAt) || Date.now()
                };
              }
              state.posts = mergedPosts;
              savePosts(state.posts);
            }
            state.users = mergedUsers;
            saveUsers(state.users);
            backupMsg = `导入成功，共合并 ${count} 位博主数据。`;
            scheduleScan();
            renderDrawer();
          } catch (err) {
            backupMsg = `导入失败：${err.message}`;
            renderDrawer();
          }
        });
      }
    };

    renderDrawer();
    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);

    backdrop.addEventListener('click', closeDrawer);
    activeDrawerCleanup = () => {
      backdrop.remove();
      drawer.remove();
    };
  }

  function mountFab() {
    if (document.querySelector('.xtag-fab')) return;
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'xtag-fab';
    fab.title = '打开 X 博主标签管理面板';
    fab.innerHTML = '<span>🏷️</span><span class="xtag-fab-dot"></span>';
    fab.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openDrawer();
    });
    document.body.appendChild(fab);
  }

  // ---------- 初始化 ----------
  function init() {
    mountFab();
    scheduleScan();

    const isOwnNode = (node) => {
      if (!node || node.nodeType !== 1) return false;
      const cls = node.className;
      if (typeof cls === 'string' && cls.includes('xtag-')) return true;
      return Boolean(node.closest && node.closest('.xtag-inline-wrap, .xtag-popover, .xtag-popover-backdrop, .xtag-drawer, .xtag-drawer-backdrop, .xtag-fab'));
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (isOwnNode(m.target)) continue;
        for (const n of m.addedNodes) {
          if (!isOwnNode(n)) {
            scheduleScan();
            return;
          }
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // 被动监听用户在 X 页面上取消官方拉黑
    let pendingUnblockHandle = null;
    const clearOfficial = (handle) => {
      const u = state.users[handle];
      if (!u || !u.officialBlocked) return;
      const next = { ...state.users };
      if ((!u.tags || !u.tags.length) && !u.note && !u.blocked) delete next[handle];
      else next[handle] = { ...u, officialBlocked: false, updatedAt: Date.now() };
      state.users = next;
      saveUsers(state.users);
      scheduleScan();
    };

    document.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('button, [role="menuitem"]') : null;
      if (!target) return;
      const testId = target.getAttribute('data-testid') || '';
      const text = (target.textContent || '').trim();

      if (testId.endsWith('-unblock') || testId === 'unblock' || /^(已屏蔽|取消屏蔽|Blocked|Unblock)/i.test(text)) {
        let handle = '';
        const cell = target.closest('[data-testid="UserCell"]');
        if (cell) {
          const ext = extractHandleFromContainer(cell);
          if (ext) handle = ext.handle;
        }
        if (!handle) {
          const ph = document.querySelector('[data-testid="UserName"]');
          if (ph) {
            const ext = extractHandleFromContainer(ph);
            if (ext) handle = ext.handle;
          }
        }
        if (handle) {
          pendingUnblockHandle = handle;
          setTimeout(() => {
            if (pendingUnblockHandle === handle && !document.querySelector('[data-testid="confirmationSheetConfirm"]')) {
              clearOfficial(handle);
              pendingUnblockHandle = null;
            }
          }, 350);
        }
        return;
      }

      if (testId === 'confirmationSheetConfirm' && pendingUnblockHandle) {
        const h = pendingUnblockHandle;
        pendingUnblockHandle = null;
        clearOfficial(h);
      }
    }, true);
  }

  if (document.body) {
    init();
  } else {
    window.addEventListener('DOMContentLoaded', init, { once: true });
  }
})();

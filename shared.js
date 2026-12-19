// 共享数据模型、默认预设与存储工具（供 content.js 与 popup.js 共用）
(function (global) {
  const STORAGE_KEYS = {
    USERS: 'xtag_users_v1',
    PRESETS: 'xtag_presets_v1',
    SETTINGS: 'xtag_settings_v1',
    POSTS: 'xtag_posts_v1',
    FOLLOW_SCAN: 'xtag_follow_scan_v1',
    LAST_ACTION_AT: 'xtag_last_action_at_v1'
  };

  const ACTION_COOLDOWN_MS = 2000;

  const DEFAULT_FOLLOW_SCAN = {
    myHandle: '',
    updatedAt: 0,
    totalScanned: 0,
    mutualCount: 0,
    nonMutuals: [],
    ignoredHandles: [],
    pendingAutoScanAt: 0,
    pendingUnfollow: null
  };

  const DEFAULT_AUTO_BACKUP = {
    enabled: false,
    frequency: 'daily', // 'daily' | 'every3days' | 'weekly'
    time: '09:00',
    overwrite: true,
    lastRunAt: 0
  };

  const DEFAULT_SETTINGS = {
    blockedTags: [],
    showViews: true,
    autoBackup: { ...DEFAULT_AUTO_BACKUP }
  };

  const DEFAULT_PRESETS = [
    { id: 'preset_quality', label: '优质博主', color: '#10b981' },
    { id: 'preset_insight', label: '干货输出', color: '#3b82f6' },
    { id: 'preset_nonsense', label: '胡说八道', color: '#ef4444' },
    { id: 'preset_spam', label: '营销号', color: '#f59e0b' },
    { id: 'preset_repost', label: '搬运', color: '#14b8a6' },
    { id: 'preset_toxic', label: '情绪输出', color: '#8b5cf6' }
  ];

  const COLOR_PALETTE = [
    '#ef4444', // 警示红
    '#f97316', // 橘橙
    '#f59e0b', // 琥珀黄
    '#84cc16', // 青柠绿
    '#10b981', // 翠绿
    '#14b8a6', // 青色
    '#06b6d4', // 天青
    '#3b82f6', // 钴蓝
    '#6366f1', // 靛蓝
    '#8b5cf6', // 紫罗兰
    '#ec4899', // 玫红
    '#64748b'  // 灰蓝
  ];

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
      ? clean.split('').map(c => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function hasValidRuntime() {
    try {
      return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id && chrome.storage && chrome.storage.local);
    } catch (_) {
      return false;
    }
  }

  async function loadState() {
    if (!hasValidRuntime()) {
      return {
        users: {},
        presets: DEFAULT_PRESETS.slice(),
        settings: { ...DEFAULT_SETTINGS },
        posts: {},
        followScan: { ...DEFAULT_FOLLOW_SCAN }
      };
    }

    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(
          [STORAGE_KEYS.USERS, STORAGE_KEYS.PRESETS, STORAGE_KEYS.SETTINGS, STORAGE_KEYS.POSTS, STORAGE_KEYS.FOLLOW_SCAN],
          (res) => {
            if (chrome.runtime && chrome.runtime.lastError) {
              resolve({
                users: {},
                presets: DEFAULT_PRESETS.slice(),
                settings: { ...DEFAULT_SETTINGS },
                posts: {},
                followScan: { ...DEFAULT_FOLLOW_SCAN }
              });
              return;
            }
            const safeRes = res || {};
            const users = safeRes[STORAGE_KEYS.USERS] && typeof safeRes[STORAGE_KEYS.USERS] === 'object'
              ? safeRes[STORAGE_KEYS.USERS]
              : {};
            let presets = Array.isArray(safeRes[STORAGE_KEYS.PRESETS]) && safeRes[STORAGE_KEYS.PRESETS].length > 0
              ? safeRes[STORAGE_KEYS.PRESETS].flatMap((p) => {
                  if (p && p.id === 'preset_watch') {
                    return [];
                  }
                  if (p && p.id === 'preset_nonsense' && p.label === '胡说八道博主') {
                    return [{ ...p, label: '胡说八道' }];
                  }
                  if (p && p.id === 'preset_spam' && p.label === '营销号/搬运') {
                    return [
                      { ...p, label: '营销号' },
                      { id: 'preset_repost', label: '搬运', color: '#14b8a6' }
                    ];
                  }
                  return [p];
                })
              : DEFAULT_PRESETS.slice();
            const existingPresetLabels = new Set(presets.map((p) => p && p.label));
            Object.values(users).forEach((u) => {
              if (!u || !Array.isArray(u.tags)) return;
              u.tags.forEach((t) => {
                if (t && t.label && !existingPresetLabels.has(t.label)) {
                  existingPresetLabels.add(t.label);
                  presets.push({
                    id: 'preset_sync_' + encodeURIComponent(t.label),
                    label: t.label,
                    color: t.color || COLOR_PALETTE[0]
                  });
                }
              });
            });
            const rawSettings = safeRes[STORAGE_KEYS.SETTINGS] && typeof safeRes[STORAGE_KEYS.SETTINGS] === 'object'
              ? safeRes[STORAGE_KEYS.SETTINGS]
              : {};
            const rawAuto = rawSettings.autoBackup && typeof rawSettings.autoBackup === 'object'
              ? rawSettings.autoBackup
              : {};
            const settings = {
              blockedTags: Array.isArray(rawSettings.blockedTags) ? rawSettings.blockedTags : [],
              showViews: rawSettings.showViews !== false,
              autoBackup: {
                enabled: Boolean(rawAuto.enabled),
                frequency: ['daily', 'every3days', 'weekly'].includes(rawAuto.frequency) ? rawAuto.frequency : 'daily',
                time: /^\d{2}:\d{2}$/.test(rawAuto.time || '') ? rawAuto.time : '09:00',
                overwrite: rawAuto.overwrite !== false,
                lastRunAt: Number(rawAuto.lastRunAt) || 0
              }
            };
            const posts = safeRes[STORAGE_KEYS.POSTS] && typeof safeRes[STORAGE_KEYS.POSTS] === 'object'
              ? safeRes[STORAGE_KEYS.POSTS]
              : {};
            const rawScan = safeRes[STORAGE_KEYS.FOLLOW_SCAN] && typeof safeRes[STORAGE_KEYS.FOLLOW_SCAN] === 'object'
              ? safeRes[STORAGE_KEYS.FOLLOW_SCAN]
              : {};
            const followScan = {
              myHandle: typeof rawScan.myHandle === 'string' ? rawScan.myHandle : '',
              updatedAt: Number(rawScan.updatedAt) || 0,
              totalScanned: Number(rawScan.totalScanned) || 0,
              mutualCount: Number(rawScan.mutualCount) || 0,
              nonMutuals: Array.isArray(rawScan.nonMutuals) ? rawScan.nonMutuals : [],
              ignoredHandles: Array.isArray(rawScan.ignoredHandles)
                ? Array.from(new Set(rawScan.ignoredHandles.map(normalizeHandle).filter(Boolean)))
                : [],
              pendingAutoScanAt: Number(rawScan.pendingAutoScanAt) || 0,
              pendingUnfollow: rawScan.pendingUnfollow && typeof rawScan.pendingUnfollow === 'object'
                ? rawScan.pendingUnfollow
                : null
            };
            resolve({ users, presets, settings, posts, followScan });
          }
        );
      } catch (_) {
        resolve({
          users: {},
          presets: DEFAULT_PRESETS.slice(),
          settings: { ...DEFAULT_SETTINGS },
          posts: {},
          followScan: { ...DEFAULT_FOLLOW_SCAN }
        });
      }
    });
  }

  async function saveUsers(users) {
    if (!hasValidRuntime()) return false;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEYS.USERS]: users }, () => {
          resolve(!(chrome.runtime && chrome.runtime.lastError));
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function savePresets(presets) {
    if (!hasValidRuntime()) return false;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEYS.PRESETS]: presets }, () => {
          resolve(!(chrome.runtime && chrome.runtime.lastError));
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function saveSettings(settings) {
    if (!hasValidRuntime()) return false;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings }, () => {
          resolve(!(chrome.runtime && chrome.runtime.lastError));
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function savePosts(posts) {
    if (!hasValidRuntime()) return false;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEYS.POSTS]: posts }, () => {
          resolve(!(chrome.runtime && chrome.runtime.lastError));
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function saveFollowScan(followScan) {
    if (!hasValidRuntime()) return false;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEYS.FOLLOW_SCAN]: followScan }, () => {
          resolve(!(chrome.runtime && chrome.runtime.lastError));
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  async function getLastActionAt() {
    if (!hasValidRuntime()) return 0;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get([STORAGE_KEYS.LAST_ACTION_AT], (res) => {
          if (chrome.runtime && chrome.runtime.lastError) return resolve(0);
          resolve(Number(res && res[STORAGE_KEYS.LAST_ACTION_AT]) || 0);
        });
      } catch (_) {
        resolve(0);
      }
    });
  }

  async function markActionNow() {
    const now = Date.now();
    if (!hasValidRuntime()) return now;
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set({ [STORAGE_KEYS.LAST_ACTION_AT]: now }, () => resolve(now));
      } catch (_) {
        resolve(now);
      }
    });
  }

  global.XTagShared = {
    STORAGE_KEYS,
    ACTION_COOLDOWN_MS,
    DEFAULT_PRESETS,
    DEFAULT_SETTINGS,
    DEFAULT_AUTO_BACKUP,
    DEFAULT_FOLLOW_SCAN,
    COLOR_PALETTE,
    normalizeHandle,
    escapeHtml,
    hexToRgba,
    loadState,
    saveUsers,
    savePresets,
    saveSettings,
    savePosts,
    saveFollowScan,
    getLastActionAt,
    markActionNow
  };
})(typeof window !== 'undefined' ? window : globalThis);

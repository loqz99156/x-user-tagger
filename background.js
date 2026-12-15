// 后台 Service Worker：负责关闭临时取关标签页 + 定时自动下载 JSON 备份
const STORAGE_KEYS = {
  USERS: 'xtag_users_v1',
  PRESETS: 'xtag_presets_v1',
  SETTINGS: 'xtag_settings_v1',
  POSTS: 'xtag_posts_v1',
  FOLLOW_SCAN: 'xtag_follow_scan_v1'
};

const ALARM_NAME = 'xtag_auto_backup';

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function getStepDays(frequency) {
  if (frequency === 'weekly') return 7;
  if (frequency === 'every3days') return 3;
  return 1;
}

function computeNextTriggerTime(autoBackup, afterExecution = false) {
  const timeStr = /^\d{2}:\d{2}$/.test(autoBackup.time || '') ? autoBackup.time : '09:00';
  const [hh, mm] = timeStr.split(':').map(Number);
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);

  if (afterExecution) {
    next.setDate(next.getDate() + getStepDays(autoBackup.frequency));
    while (next.getTime() <= Date.now() + 10000) {
      next.setDate(next.getDate() + getStepDays(autoBackup.frequency));
    }
    return next.getTime();
  }

  if (next.getTime() <= Date.now() + 5000) {
    next.setDate(next.getDate() + 1);
  }
  return next.getTime();
}

async function getAutoBackupSettings() {
  const res = await chrome.storage.local.get([STORAGE_KEYS.SETTINGS]);
  const settings = (res && res[STORAGE_KEYS.SETTINGS]) || {};
  const raw = (settings && settings.autoBackup) || {};
  return {
    settings,
    autoBackup: {
      enabled: Boolean(raw.enabled),
      frequency: ['daily', 'every3days', 'weekly'].includes(raw.frequency) ? raw.frequency : 'daily',
      time: /^\d{2}:\d{2}$/.test(raw.time || '') ? raw.time : '09:00',
      overwrite: raw.overwrite !== false,
      lastRunAt: Number(raw.lastRunAt) || 0
    }
  };
}

async function syncBackupAlarm(afterExecution = false) {
  try {
    await chrome.alarms.clear(ALARM_NAME);
    const { autoBackup } = await getAutoBackupSettings();
    if (!autoBackup.enabled) return 0;
    const when = computeNextTriggerTime(autoBackup, afterExecution);
    await chrome.alarms.create(ALARM_NAME, { when });
    return when;
  } catch (_) {
    return 0;
  }
}

async function performAutoBackup(rescheduleAfter = true) {
  const res = await chrome.storage.local.get([
    STORAGE_KEYS.USERS,
    STORAGE_KEYS.PRESETS,
    STORAGE_KEYS.SETTINGS,
    STORAGE_KEYS.POSTS,
    STORAGE_KEYS.FOLLOW_SCAN
  ]);

  const settings = (res && res[STORAGE_KEYS.SETTINGS]) || {};
  const autoBackup = (settings && settings.autoBackup) || {};
  const followScan = (res && res[STORAGE_KEYS.FOLLOW_SCAN]) || {};

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: Array.isArray(res && res[STORAGE_KEYS.PRESETS]) ? res[STORAGE_KEYS.PRESETS] : [],
    settings,
    users: (res && res[STORAGE_KEYS.USERS]) || {},
    posts: (res && res[STORAGE_KEYS.POSTS]) || {},
    ignoredNonMutuals: Array.isArray(followScan.ignoredHandles) ? followScan.ignoredHandles : []
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const dataUrl = `data:application/json;charset=utf-8;base64,${utf8ToBase64(jsonStr)}`;
  const overwrite = autoBackup.overwrite !== false;
  const filename = overwrite
    ? 'x-user-tags-latest.json'
    : `x-user-tags-${new Date().toISOString().slice(0, 10)}.json`;

  await chrome.downloads.download({
    url: dataUrl,
    filename,
    conflictAction: overwrite ? 'overwrite' : 'uniquify',
    saveAs: false
  });

  const updatedSettings = {
    ...settings,
    blockedTags: Array.isArray(settings.blockedTags) ? settings.blockedTags : [],
    autoBackup: {
      enabled: Boolean(autoBackup.enabled),
      frequency: ['daily', 'every3days', 'weekly'].includes(autoBackup.frequency) ? autoBackup.frequency : 'daily',
      time: /^\d{2}:\d{2}$/.test(autoBackup.time || '') ? autoBackup.time : '09:00',
      overwrite,
      lastRunAt: Date.now()
    }
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: updatedSettings });

  if (rescheduleAfter) {
    await syncBackupAlarm(true);
  }
  return filename;
}

chrome.runtime.onInstalled.addListener(() => {
  syncBackupAlarm(false);
});

chrome.runtime.onStartup.addListener(() => {
  syncBackupAlarm(false);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[STORAGE_KEYS.SETTINGS]) return;
  const oldAuto = changes[STORAGE_KEYS.SETTINGS].oldValue?.autoBackup || {};
  const newAuto = changes[STORAGE_KEYS.SETTINGS].newValue?.autoBackup || {};
  // 只有开关、频率或时间变化时重排闹钟，避免 lastRunAt 更新触发重复重排
  if (
    Boolean(oldAuto.enabled) !== Boolean(newAuto.enabled) ||
    oldAuto.frequency !== newAuto.frequency ||
    oldAuto.time !== newAuto.time
  ) {
    syncBackupAlarm(false);
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === ALARM_NAME) {
    performAutoBackup(true).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'XTAG_CLOSE_SELF_TAB' && sender && sender.tab && typeof sender.tab.id === 'number') {
    chrome.tabs.remove(sender.tab.id).catch(() => {});
    return;
  }

  if (msg.type === 'XTAG_RUN_AUTO_BACKUP_NOW') {
    performAutoBackup(false)
      .then((filename) => sendResponse({ ok: true, filename }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message ? err.message : String(err) }));
    return true;
  }

  if (msg.type === 'XTAG_GET_NEXT_BACKUP_TIME') {
    chrome.alarms.get(ALARM_NAME)
      .then((alarm) => sendResponse({ scheduledTime: alarm ? alarm.scheduledTime : 0 }))
      .catch(() => sendResponse({ scheduledTime: 0 }));
    return true;
  }
});

// X 博主评价与标签助手 - 弹出管理面板逻辑
(function () {
  const {
    DEFAULT_PRESETS,
    COLOR_PALETTE,
    normalizeHandle,
    escapeHtml,
    hexToRgba,
    loadState,
    saveUsers,
    savePresets,
    saveSettings
  } = window.XTagShared;

  let state = {
    users: {},
    presets: [],
    settings: {
      blockedTags: [],
      hideMode: 'collapse'
    }
  };

  let activeFilter = '__ALL__';
  let searchQuery = '';
  let selectedPresetColor = COLOR_PALETTE[0];

  const totalCountEl = document.getElementById('total-count');
  const searchInput = document.getElementById('search-input');
  const filterBar = document.getElementById('filter-bar');
  const userList = document.getElementById('user-list');
  const officialSummary = document.getElementById('official-summary');
  const officialList = document.getElementById('official-list');
  const presetPalette = document.getElementById('preset-palette');
  const presetList = document.getElementById('preset-list');
  const hideModeSwitch = document.getElementById('hide-mode-switch');
  const newPresetInput = document.getElementById('new-preset-label');
  const addPresetBtn = document.getElementById('add-preset-btn');
  const resetPresetsBtn = document.getElementById('reset-presets-btn');
  const exportBtn = document.getElementById('export-btn');
  const importBtn = document.getElementById('import-btn');
  const importFileInput = document.getElementById('import-file');
  const backupStatus = document.getElementById('backup-status');

  // 切换顶部 Tab
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((panel) => {
        panel.classList.toggle('is-active', panel.id === `tab-${target}`);
      });
    });
  });

  function getAllUsedTagLabels() {
    const counts = new Map();
    Object.values(state.users).forEach((u) => {
      (u.tags || []).forEach((t) => {
        counts.set(t.label, (counts.get(t.label) || 0) + 1);
      });
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }

  function renderUsersTab() {
    const allTaggedUsers = Object.values(state.users)
      .filter((u) => (u.tags && u.tags.length > 0) || Boolean(u.note) || Boolean(u.blocked))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const blockedSet = new Set((state.settings && state.settings.blockedTags) || []);
    const isUserBlocked = (u) =>
      Boolean(u.blocked) ||
      (u.tags || []).some((t) => blockedSet.has(t.label));
    const blockedUsersCount = allTaggedUsers.filter(isUserBlocked).length;

    const totalAllCount = Object.keys(state.users).length;
    totalCountEl.textContent = `${totalAllCount} 位博主`;

    // 渲染筛选胶囊
    const tagCounts = getAllUsedTagLabels();
    if (
      activeFilter !== '__ALL__' &&
      !(activeFilter === '__BLOCKED__' && blockedUsersCount > 0) &&
      !tagCounts.some(([label]) => label === activeFilter)
    ) {
      activeFilter = '__ALL__';
    }

    filterBar.innerHTML = `
      <button type="button" class="filter-pill ${activeFilter === '__ALL__' ? 'is-active' : ''}" data-filter="__ALL__">
        全部 (${allTaggedUsers.length})
      </button>
      ${blockedUsersCount > 0 ? `
        <button type="button" class="filter-pill ${activeFilter === '__BLOCKED__' ? 'is-active' : ''}" data-filter="__BLOCKED__">
          本地屏蔽 (${blockedUsersCount})
        </button>
      ` : ''}
      ${tagCounts.map(([label, count]) => `
        <button type="button" class="filter-pill ${activeFilter === label ? 'is-active' : ''}" data-filter="${escapeHtml(label)}">
          ${escapeHtml(label)} (${count})
        </button>
      `).join('')}
    `;

    filterBar.querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        activeFilter = pill.dataset.filter;
        renderUsersTab();
      });
    });

    // 过滤用户
    const q = searchQuery.trim().toLowerCase();
    const filtered = allTaggedUsers.filter((u) => {
      if (activeFilter === '__BLOCKED__') {
        if (!isUserBlocked(u)) return false;
      } else if (activeFilter !== '__ALL__') {
        const hasTag = (u.tags || []).some((t) => t.label === activeFilter);
        if (!hasTag) return false;
      }
      if (!q) return true;
      const inHandle = (u.handle || '').toLowerCase().includes(q);
      const inName = (u.displayName || '').toLowerCase().includes(q);
      const inNote = (u.note || '').toLowerCase().includes(q);
      const inTags = (u.tags || []).some((t) => t.label.toLowerCase().includes(q));
      return inHandle || inName || inNote || inTags;
    });

    if (filtered.length === 0) {
      userList.innerHTML = `
        <div class="empty-state">
          ${allTaggedUsers.length === 0
            ? '还没有标记过任何博主。<br/>打开 x.com 刷推时，点击推文时间右侧的「+ 标签」即可开始评价。'
            : '没有找到符合条件的已标记博主。'}
        </div>
      `;
      return;
    }

    userList.innerHTML = filtered.map((u) => {
      const isLocalBlocked = Boolean(u.blocked) || (u.tags || []).some((t) => blockedSet.has(t.label));
      const isOfficialBlocked = Boolean(u.officialBlocked);
      const statusBadge = isOfficialBlocked
        ? '<span class="blocked-pill is-official">官方已拉黑</span>'
        : (isLocalBlocked ? '<span class="blocked-pill">已屏蔽</span>' : '');
      const tagsHtml = (u.tags || []).map((t) => {
        const color = t.color || '#3b82f6';
        return `
          <span class="tag-pill" style="background:${hexToRgba(color, 0.2)};border-color:${hexToRgba(color, 0.5)};color:#f8fafc;">
            <span>${escapeHtml(t.label)}</span>
            <button type="button" class="tag-remove-btn js-remove-tag" data-label="${escapeHtml(t.label)}" title="撤销「${escapeHtml(t.label)}」标签">×</button>
          </span>
        `;
      }).join('');

      return `
        <div class="user-item" data-handle="${escapeHtml(u.handle)}">
          <div class="user-item-top">
            <a class="user-link" href="https://x.com/${encodeURIComponent(u.handle)}" target="_blank" rel="noopener noreferrer">
              <span class="user-name">${escapeHtml(u.displayName || '@' + u.handle)}${statusBadge}</span>
              <span class="user-handle">@${escapeHtml(u.handle)}</span>
            </a>
            <div class="user-actions">
              <button type="button" class="icon-btn js-toggle-block-user ${u.blocked ? 'is-blocked' : ''}" title="切换是否屏蔽该博主">
                ${u.blocked ? '取消屏蔽' : '屏蔽'}
              </button>
              <button type="button" class="icon-btn is-danger js-delete-user" title="清除该博主的全部标签与设置">清除</button>
            </div>
          </div>
          ${tagsHtml ? `<div class="user-tags">${tagsHtml}</div>` : ''}
          ${u.note ? `<div class="user-note">${escapeHtml(u.note)}</div>` : ''}
        </div>
      `;
    }).join('');

    userList.querySelectorAll('.js-remove-tag').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const handle = btn.closest('.user-item').dataset.handle;
        const label = btn.dataset.label;
        const user = state.users[handle];
        if (!user) return;

        const nextTags = (user.tags || []).filter((t) => t.label !== label);
        const nextUsers = { ...state.users };
        if (nextTags.length === 0 && !user.note && !user.blocked && !user.officialBlocked) {
          delete nextUsers[handle];
        } else {
          nextUsers[handle] = {
            ...user,
            tags: nextTags,
            updatedAt: Date.now()
          };
        }
        state.users = nextUsers;
        await saveUsers(state.users);
        renderUsersTab();
      });
    });

    userList.querySelectorAll('.js-toggle-block-user').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const handle = btn.closest('.user-item').dataset.handle;
        const user = state.users[handle];
        if (!user) return;
        const nextBlocked = !user.blocked;
        const nextUsers = { ...state.users };
        if (!nextBlocked && (!user.tags || user.tags.length === 0) && !user.note && !user.officialBlocked) {
          delete nextUsers[handle];
        } else {
          nextUsers[handle] = {
            ...user,
            blocked: nextBlocked,
            updatedAt: Date.now()
          };
        }
        state.users = nextUsers;
        await saveUsers(state.users);
        renderUsersTab();
      });
    });

    userList.querySelectorAll('.js-delete-user').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const handle = btn.closest('.user-item').dataset.handle;
        const next = { ...state.users };
        delete next[handle];
        state.users = next;
        await saveUsers(state.users);
        renderUsersTab();
      });
    });
  }

  function renderOfficialTab() {
    const officialUsers = Object.values(state.users)
      .filter((u) => Boolean(u.officialBlocked))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    officialSummary.textContent = `已记录 ${officialUsers.length} 位官方拉黑博主`;

    if (officialUsers.length === 0) {
      officialList.innerHTML = `
        <div class="empty-state">
          暂无通过插件官方拉黑的博主。<br/>在推文标签弹窗中点击「X 官方拉黑」后会自动记录在这里。
        </div>
      `;
      return;
    }

    officialList.innerHTML = officialUsers.map((u) => {
      const tagsHtml = (u.tags || []).map((t) => {
        const color = t.color || '#3b82f6';
        return `<span class="tag-pill" style="background:${hexToRgba(color, 0.2)};border-color:${hexToRgba(color, 0.5)};color:#f8fafc;">${escapeHtml(t.label)}</span>`;
      }).join('');

      return `
        <div class="user-item" data-handle="${escapeHtml(u.handle)}">
          <div class="user-item-top">
            <a class="user-link" href="https://x.com/${encodeURIComponent(u.handle)}" target="_blank" rel="noopener noreferrer">
              <span class="user-name">${escapeHtml(u.displayName || '@' + u.handle)}<span class="blocked-pill is-official">官方已拉黑</span></span>
              <span class="user-handle">@${escapeHtml(u.handle)}</span>
            </a>
            <div class="user-actions">
              <a class="icon-btn icon-btn-link" href="https://x.com/${encodeURIComponent(u.handle)}" target="_blank" rel="noopener noreferrer" title="打开对方 X 主页可取消官方拉黑">主页 ↗</a>
              <button type="button" class="icon-btn is-danger js-clear-official" title="仅从本地记录移除官方拉黑标记">移出</button>
            </div>
          </div>
          ${tagsHtml ? `<div class="user-tags">${tagsHtml}</div>` : ''}
          ${u.note ? `<div class="user-note">${escapeHtml(u.note)}</div>` : ''}
        </div>
      `;
    }).join('');

    officialList.querySelectorAll('.js-clear-official').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const handle = btn.closest('.user-item').dataset.handle;
        const user = state.users[handle];
        if (!user) return;

        const nextUsers = { ...state.users };
        if ((!user.tags || user.tags.length === 0) && !user.note && !user.blocked) {
          delete nextUsers[handle];
        } else {
          nextUsers[handle] = {
            ...user,
            officialBlocked: false,
            updatedAt: Date.now()
          };
        }
        state.users = nextUsers;
        await saveUsers(state.users);
        renderOfficialTab();
        renderUsersTab();
      });
    });
  }

  function renderPresetsTab() {
    const blockedSet = new Set((state.settings && state.settings.blockedTags) || []);
    const hideMode = (state.settings && state.settings.hideMode) || 'collapse';

    hideModeSwitch.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.mode === hideMode);
    });

    presetPalette.innerHTML = COLOR_PALETTE.map((c) => `
      <button type="button" class="swatch ${c === selectedPresetColor ? 'is-active' : ''}" data-color="${c}" style="background:${c}"></button>
    `).join('');

    presetPalette.querySelectorAll('.swatch').forEach((swatch) => {
      swatch.addEventListener('click', () => {
        selectedPresetColor = swatch.dataset.color;
        renderPresetsTab();
      });
    });

    presetList.innerHTML = state.presets.map((p) => {
      const isBlocked = blockedSet.has(p.label);
      return `
        <div class="preset-row" data-id="${escapeHtml(p.id)}" data-label="${escapeHtml(p.label)}">
          <div class="preset-info">
            <span class="preset-dot" style="background:${escapeHtml(p.color)}"></span>
            <span>${escapeHtml(p.label)}</span>
          </div>
          <div class="preset-actions">
            <button type="button" class="icon-btn js-toggle-block ${isBlocked ? 'is-blocked' : ''}" title="${isBlocked ? '点击取消屏蔽该标签' : '点击屏蔽所有带该标签的博主'}">
              ${isBlocked ? '已屏蔽' : '屏蔽'}
            </button>
            <button type="button" class="icon-btn is-danger js-del-preset">删除</button>
          </div>
        </div>
      `;
    }).join('');

    presetList.querySelectorAll('.js-toggle-block').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const label = btn.closest('.preset-row').dataset.label;
        const nextBlocked = new Set((state.settings && state.settings.blockedTags) || []);
        if (nextBlocked.has(label)) {
          nextBlocked.delete(label);
        } else {
          nextBlocked.add(label);
        }
        state.settings = {
          ...state.settings,
          blockedTags: Array.from(nextBlocked)
        };
        await saveSettings(state.settings);
        renderPresetsTab();
        renderUsersTab();
      });
    });

    presetList.querySelectorAll('.js-del-preset').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('.preset-row');
        const id = row.dataset.id;
        const label = row.dataset.label;
        state.presets = state.presets.filter((p) => p.id !== id);
        await savePresets(state.presets);
        if (state.settings && state.settings.blockedTags.includes(label)) {
          state.settings = {
            ...state.settings,
            blockedTags: state.settings.blockedTags.filter((l) => l !== label)
          };
          await saveSettings(state.settings);
        }
        renderPresetsTab();
        renderUsersTab();
      });
    });
  }

  hideModeSwitch.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.mode === 'hide' ? 'hide' : 'collapse';
      state.settings = {
        ...state.settings,
        hideMode: mode
      };
      await saveSettings(state.settings);
      renderPresetsTab();
    });
  });

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value || '';
    renderUsersTab();
  });

  const handleAddPreset = async () => {
    const label = (newPresetInput.value || '').trim();
    if (!label) return;
    if (!state.presets.some((p) => p.label === label)) {
      state.presets = [
        ...state.presets,
        { id: 'preset_' + Date.now(), label, color: selectedPresetColor }
      ];
      await savePresets(state.presets);
    }
    newPresetInput.value = '';
    renderPresetsTab();
  };

  addPresetBtn.addEventListener('click', handleAddPreset);
  newPresetInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAddPreset();
  });

  resetPresetsBtn.addEventListener('click', async () => {
    state.presets = DEFAULT_PRESETS.slice();
    await savePresets(state.presets);
    renderPresetsTab();
  });

  // 导出 JSON
  exportBtn.addEventListener('click', () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      presets: state.presets,
      settings: state.settings,
      users: state.users
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `x-user-tags-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    backupStatus.classList.remove('is-error');
    backupStatus.textContent = '已触发 JSON 备份文件下载。';
  });

  // 导入 JSON
  importBtn.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || typeof data !== 'object' || typeof data.users !== 'object') {
        throw new Error('文件格式不正确，缺少 users 字段');
      }

      const mergedUsers = { ...state.users };
      let importedCount = 0;
      for (const [rawKey, val] of Object.entries(data.users)) {
        const handle = normalizeHandle(val?.handle || rawKey);
        if (!handle || !val || typeof val !== 'object') continue;
        mergedUsers[handle] = {
          handle,
          displayName: val.displayName || '@' + handle,
          tags: Array.isArray(val.tags) ? val.tags : [],
          note: typeof val.note === 'string' ? val.note : '',
          blocked: Boolean(val.blocked),
          officialBlocked: Boolean(val.officialBlocked),
          updatedAt: val.updatedAt || Date.now()
        };
        importedCount++;
      }

      if (Array.isArray(data.presets) && data.presets.length > 0) {
        const existingLabels = new Set(state.presets.map((p) => p.label));
        const extra = data.presets.filter((p) => p && p.label && !existingLabels.has(p.label));
        if (extra.length > 0) {
          state.presets = [...state.presets, ...extra];
          await savePresets(state.presets);
        }
      }

      if (data.settings && typeof data.settings === 'object') {
        const mergedBlocked = new Set([
          ...((state.settings && state.settings.blockedTags) || []),
          ...(Array.isArray(data.settings.blockedTags) ? data.settings.blockedTags : [])
        ]);
        state.settings = {
          blockedTags: Array.from(mergedBlocked),
          hideMode: data.settings.hideMode === 'hide' ? 'hide' : (state.settings.hideMode || 'collapse')
        };
        await saveSettings(state.settings);
      }

      state.users = mergedUsers;
      await saveUsers(state.users);
      renderUsersTab();
      renderOfficialTab();
      renderPresetsTab();

      backupStatus.classList.remove('is-error');
      backupStatus.textContent = `导入成功，共合并 ${importedCount} 位博主数据。`;
    } catch (err) {
      backupStatus.classList.add('is-error');
      backupStatus.textContent = `导入失败：${err.message}`;
    } finally {
      importFileInput.value = '';
    }
  });

  async function init() {
    state = await loadState();
    renderUsersTab();
    renderOfficialTab();
    renderPresetsTab();

    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local') return;
      state = await loadState();
      renderUsersTab();
      renderOfficialTab();
      renderPresetsTab();
    });
  }

  init();
})();

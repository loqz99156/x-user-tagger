// X 博主评价与标签助手 - 弹出管理面板逻辑
(function () {
  const {
    ACTION_COOLDOWN_MS,
    DEFAULT_PRESETS,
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
  } = window.XTagShared;

  let state = {
    users: {},
    presets: [],
    settings: {
      blockedTags: [],
      showViews: true,
      autoBackup: { ...DEFAULT_AUTO_BACKUP }
    },
    posts: {},
    followScan: { ...DEFAULT_FOLLOW_SCAN }
  };

  let activeFilter = '__ALL__';
  let searchQuery = '';
  let activePostFilter = '__ALL__';
  let postSearchQuery = '';
  let expandedPostAuthors = new Set();
  let activeFollowFilter = 'all'; // 'all' | 'verified' | 'unverified'
  let followSearchQuery = '';
  let lastActionAt = 0;
  let cooldownTimer = null;
  let selectedPresetColor = COLOR_PALETTE[0];

  const totalCountEl = document.getElementById('total-count');
  const searchInput = document.getElementById('search-input');
  const filterBar = document.getElementById('filter-bar');
  const userList = document.getElementById('user-list');
  const postSearchInput = document.getElementById('post-search-input');
  const postFilterBar = document.getElementById('post-filter-bar');
  const postList = document.getElementById('post-list');
  const followSummary = document.getElementById('follow-summary');
  const startFollowScanBtn = document.getElementById('start-follow-scan-btn');
  const clearFollowBtn = document.getElementById('clear-follow-btn');
  const followSearchInput = document.getElementById('follow-search-input');
  const followFilterBar = document.getElementById('follow-filter-bar');
  const followList = document.getElementById('follow-list');
  const officialSummary = document.getElementById('official-summary');
  const officialList = document.getElementById('official-list');
  const presetPalette = document.getElementById('preset-palette');
  const presetList = document.getElementById('preset-list');
  const newPresetInput = document.getElementById('new-preset-label');
  const addPresetBtn = document.getElementById('add-preset-btn');
  const resetPresetsBtn = document.getElementById('reset-presets-btn');
  const exportBtn = document.getElementById('export-btn');
  const importBtn = document.getElementById('import-btn');
  const importFileInput = document.getElementById('import-file');
  const backupStatus = document.getElementById('backup-status');
  const autoBackupEnabledEl = document.getElementById('auto-backup-enabled');
  const autoBackupFreqEl = document.getElementById('auto-backup-freq');
  const autoBackupTimeEl = document.getElementById('auto-backup-time');
  const autoBackupOverwriteEl = document.getElementById('auto-backup-overwrite');
  const autoBackupNowBtn = document.getElementById('auto-backup-now-btn');
  const autoBackupMetaEl = document.getElementById('auto-backup-meta');
  const showViewsCheckbox = document.getElementById('show-views-checkbox');

  function switchTab(target) {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === target));
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.id === `tab-${target}`);
    });
  }

  // 切换顶部 Tab
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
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

    const postCountByHandle = new Map();
    Object.values(state.posts || {}).forEach((p) => {
      if (p && p.handle) {
        postCountByHandle.set(p.handle, (postCountByHandle.get(p.handle) || 0) + 1);
      }
    });

    userList.innerHTML = filtered.map((u) => {
      const isBlockedByTag = (u.tags || []).some((t) => blockedSet.has(t.label));
      const isManualBlocked = Boolean(u.blocked);
      const isOfficialBlocked = Boolean(u.officialBlocked);
      const savedPostCount = postCountByHandle.get(u.handle) || 0;
      const statusBadge = isOfficialBlocked
        ? '<span class="blocked-pill is-official">官方已拉黑</span>'
        : isManualBlocked
          ? '<span class="blocked-pill">已屏蔽</span>'
          : isBlockedByTag
            ? '<span class="blocked-pill" title="已通过标签全局屏蔽，撤销对应标签或在标签管理中取消屏蔽即可解除">已屏蔽</span>'
            : '';
      const blockBtnHtml = isManualBlocked
        ? '<button type="button" class="icon-btn js-toggle-block-user is-blocked" title="取消单独屏蔽该博主">取消屏蔽</button>'
        : isBlockedByTag
          ? ''
          : '<button type="button" class="icon-btn js-toggle-block-user" title="单独屏蔽该博主">屏蔽</button>';
      const postCountHtml = savedPostCount > 0
        ? `<button type="button" class="post-count-btn js-view-user-posts" data-handle="${escapeHtml(u.handle)}" title="查看该博主被标记的 ${savedPostCount} 篇文章">★ ${savedPostCount}篇</button>`
        : '';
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
              <span class="user-handle">@${escapeHtml(u.handle)}${postCountHtml}</span>
            </a>
            <div class="user-actions">
              ${blockBtnHtml}
              <button type="button" class="icon-btn is-danger js-delete-user" title="清除该博主的全部标签与设置">清除</button>
            </div>
          </div>
          ${tagsHtml ? `<div class="user-tags">${tagsHtml}</div>` : ''}
          ${u.note ? `<div class="user-note">${escapeHtml(u.note)}</div>` : ''}
        </div>
      `;
    }).join('');

    userList.querySelectorAll('.js-view-user-posts').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const handle = btn.dataset.handle;
        activePostFilter = '__ALL__';
        postSearchQuery = '@' + handle;
        postSearchInput.value = '@' + handle;
        expandedPostAuthors.add(handle);
        renderPostsTab();
        switchTab('posts');
      });
    });

    userList.querySelectorAll('.js-remove-tag').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const handle = btn.closest('.user-item').dataset.handle;
        const label = btn.dataset.label;
        const latest = await loadState();
        const nextUsers = { ...(latest.users || {}) };
        const user = nextUsers[handle];
        if (!user) return;

        const nextTags = (user.tags || []).filter((t) => t.label !== label);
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
        const latest = await loadState();
        const nextUsers = { ...(latest.users || {}) };
        const user = nextUsers[handle];
        if (!user) return;
        const nextBlocked = !user.blocked;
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
        const latest = await loadState();
        const next = { ...(latest.users || {}) };
        delete next[handle];
        state.users = next;
        await saveUsers(state.users);
        renderUsersTab();
      });
    });
  }

  function formatShortDate(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getPostTitle(p) {
    if (p && p.title && p.title.trim()) return p.title.trim();
    const firstLine = String((p && (p.fullText || p.text)) || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/^#+\s*/, '').trim())
      .find(Boolean) || '';
    if (!firstLine) return '（查看原文）';
    return firstLine.length > 42 ? firstLine.slice(0, 42) + '…' : firstLine;
  }

  function getPostPreview(p, title) {
    const raw = String((p && (p.text || p.fullText)) || '').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    const cleanTitle = title.replace(/…$/, '');
    if (raw === title || raw === cleanTitle) return '';
    return raw;
  }

  function renderPostsTab() {
    const allPosts = Object.values(state.posts || {}).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));

    // 按作者当前标签统计可筛选分类
    const tagCounts = new Map();
    allPosts.forEach((p) => {
      const user = state.users[p.handle];
      const tags = (user && user.tags) || [];
      tags.forEach((t) => {
        tagCounts.set(t.label, (tagCounts.get(t.label) || 0) + 1);
      });
    });
    const sortedTagCounts = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]);

    if (activePostFilter !== '__ALL__' && !sortedTagCounts.some(([label]) => label === activePostFilter)) {
      activePostFilter = '__ALL__';
    }

    postFilterBar.innerHTML = `
      <button type="button" class="filter-pill ${activePostFilter === '__ALL__' ? 'is-active' : ''}" data-filter="__ALL__">
        全部 (${allPosts.length})
      </button>
      ${sortedTagCounts.map(([label, count]) => `
        <button type="button" class="filter-pill ${activePostFilter === label ? 'is-active' : ''}" data-filter="${escapeHtml(label)}">
          ${escapeHtml(label)} (${count})
        </button>
      `).join('')}
    `;

    postFilterBar.querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        activePostFilter = pill.dataset.filter;
        renderPostsTab();
      });
    });

    const q = postSearchQuery.trim().toLowerCase().replace(/^@/, '');
    const filtered = allPosts.filter((p) => {
      const user = state.users[p.handle];
      const tags = (user && user.tags) || [];
      if (activePostFilter !== '__ALL__') {
        if (!tags.some((t) => t.label === activePostFilter)) return false;
      }
      if (!q) return true;
      const inHandle = (p.handle || '').toLowerCase().includes(q);
      const inName = (p.displayName || (user && user.displayName) || '').toLowerCase().includes(q);
      const inTitle = getPostTitle(p).toLowerCase().includes(q);
      const inText = ((p.fullText || p.text || '')).toLowerCase().includes(q);
      const inTags = tags.some((t) => t.label.toLowerCase().includes(q));
      return inHandle || inName || inTitle || inText || inTags;
    });

    if (filtered.length === 0) {
      postList.innerHTML = `
        <div class="empty-state">
          ${allPosts.length === 0
            ? '还没有标记任何文章。<br/>在 X 上刷到已打标签博主的推文时，点击标签旁的「☆」即可收藏到这里方便日后回看。'
            : '没有找到符合条件的标记文章。'}
        </div>
      `;
      return;
    }

    // 按博主分组（每组按最新收藏时间排序）
    const groupMap = new Map();
    filtered.forEach((p) => {
      if (!groupMap.has(p.handle)) {
        groupMap.set(p.handle, []);
      }
      groupMap.get(p.handle).push(p);
    });

    const groups = Array.from(groupMap.entries()).map(([handle, posts]) => ({
      handle,
      posts,
      latestAt: posts[0]?.savedAt || 0
    })).sort((a, b) => b.latestAt - a.latestAt);

    const autoExpandAll = Boolean(q);

    postList.innerHTML = groups.map(({ handle, posts }) => {
      const user = state.users[handle];
      const tags = (user && user.tags) || [];
      const displayName = (user && user.displayName) || posts[0]?.displayName || '@' + handle;
      const isOpen = autoExpandAll || expandedPostAuthors.has(handle);

      const tagsHtml = tags.map((t) => {
        const color = t.color || '#3b82f6';
        return `<span class="tag-pill" style="background:${hexToRgba(color, 0.2)};border-color:${hexToRgba(color, 0.5)};color:#f8fafc;">${escapeHtml(t.label)}</span>`;
      }).join('');

      const postsHtml = posts.map((p) => {
        const title = getPostTitle(p);
        const preview = getPostPreview(p, title);
        return `
          <div class="post-sub-item" data-post-id="${escapeHtml(p.id)}">
            <a class="post-title" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(title)}</a>
            ${preview ? `<a class="post-snippet" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(preview)}</a>` : ''}
            <div class="post-meta">
              <span>${escapeHtml(formatShortDate(p.savedAt))}</span>
              <div class="post-sub-actions">
                <a class="icon-btn icon-btn-link" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer">原文 ↗</a>
                <button type="button" class="icon-btn is-danger js-delete-post" title="取消标记这篇文章">移除</button>
              </div>
            </div>
          </div>
        `;
      }).join('');

      const latestTitle = posts[0] ? getPostTitle(posts[0]) : '';

      return `
        <div class="post-group ${isOpen ? 'is-open' : ''}" data-handle="${escapeHtml(handle)}">
          <button type="button" class="post-group-header js-toggle-post-group">
            <div class="post-group-left">
              <div class="post-group-title-row">
                <span class="post-group-name">${escapeHtml(displayName)}</span>
                <span class="post-group-handle">@${escapeHtml(handle)}</span>
              </div>
              ${tagsHtml ? `<div class="post-group-tags">${tagsHtml}</div>` : ''}
              ${latestTitle ? `<div class="post-group-latest-title" title="${escapeHtml(latestTitle)}">${escapeHtml(latestTitle)}</div>` : ''}
            </div>
            <div class="post-group-right">
              <span class="post-group-count">★ ${posts.length}</span>
              <span class="post-group-chevron">▸</span>
            </div>
          </button>
          <div class="post-group-body">
            ${postsHtml}
          </div>
        </div>
      `;
    }).join('');

    postList.querySelectorAll('.js-toggle-post-group').forEach((btn) => {
      btn.addEventListener('click', () => {
        const groupEl = btn.closest('.post-group');
        const handle = groupEl.dataset.handle;
        if (groupEl.classList.contains('is-open')) {
          groupEl.classList.remove('is-open');
          expandedPostAuthors.delete(handle);
        } else {
          groupEl.classList.add('is-open');
          expandedPostAuthors.add(handle);
        }
      });
    });

    postList.querySelectorAll('.js-delete-post').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = String(btn.closest('.post-sub-item').dataset.postId || '');
        const latest = await loadState();
        const nextPosts = {};
        for (const [k, v] of Object.entries(latest.posts || {})) {
          if (String(k) === id || (v && String(v.id) === id)) continue;
          nextPosts[k] = v;
        }
        state.posts = nextPosts;
        await savePosts(state.posts);
        renderPostsTab();
        renderUsersTab();
      });
    });
  }

  postSearchInput.addEventListener('input', (e) => {
    postSearchQuery = e.target.value || '';
    renderPostsTab();
  });

  function getCooldownRemainSec() {
    const remain = ACTION_COOLDOWN_MS - (Date.now() - lastActionAt);
    return remain > 0 ? Math.ceil(remain / 1000) : 0;
  }

  function refreshUnfollowCooldownUI() {
    const sec = getCooldownRemainSec();
    followList.querySelectorAll('.js-unfollow-one').forEach((btn) => {
      if (btn.dataset.busy === '1') return;
      if (sec > 0) {
        btn.disabled = true;
        btn.textContent = `${sec}s`;
        btn.title = `安全冷却中，${sec} 秒后可继续取关`;
      } else {
        btn.disabled = false;
        btn.textContent = '取关';
        btn.title = '取关该博主';
      }
    });

    if (sec > 0 && !cooldownTimer) {
      cooldownTimer = setInterval(() => {
        if (getCooldownRemainSec() <= 0) {
          clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
        refreshUnfollowCooldownUI();
      }, 300);
    }
  }

  function renderFollowTab() {
    const scan = state.followScan || DEFAULT_FOLLOW_SCAN;
    const ignoredSet = new Set(
      (Array.isArray(scan.ignoredHandles) ? scan.ignoredHandles : []).map(normalizeHandle).filter(Boolean)
    );
    const allNonMutuals = (Array.isArray(scan.nonMutuals) ? scan.nonMutuals : []).filter(
      (r) => r && !ignoredSet.has(normalizeHandle(r.handle))
    );
    const verifiedList = allNonMutuals.filter((r) => r.verified);
    const unverifiedList = allNonMutuals.filter((r) => !r.verified);

    if (scan.totalScanned > 0) {
      followSummary.textContent = `已扫 ${scan.totalScanned} · 互关 ${scan.mutualCount} · 未互关 ${allNonMutuals.length}`;
    } else {
      followSummary.textContent = '尚未扫描关注列表';
    }

    followFilterBar.innerHTML = `
      <button type="button" class="filter-pill ${activeFollowFilter === 'all' ? 'is-active' : ''}" data-ff="all">
        全部未互关 (${allNonMutuals.length})
      </button>
      <button type="button" class="filter-pill ${activeFollowFilter === 'verified' ? 'is-active' : ''}" data-ff="verified">
        仅蓝V (${verifiedList.length})
      </button>
      <button type="button" class="filter-pill ${activeFollowFilter === 'unverified' ? 'is-active' : ''}" data-ff="unverified">
        仅非蓝V (${unverifiedList.length})
      </button>
    `;

    followFilterBar.querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        activeFollowFilter = pill.dataset.ff;
        renderFollowTab();
      });
    });

    const q = followSearchQuery.trim().toLowerCase().replace(/^@/, '');
    const filtered = allNonMutuals.filter((rec) => {
      if (activeFollowFilter === 'verified' && !rec.verified) return false;
      if (activeFollowFilter === 'unverified' && rec.verified) return false;
      if (!q) return true;
      const user = state.users[rec.handle];
      const tags = (user && user.tags) || [];
      return (rec.handle || '').toLowerCase().includes(q) ||
        (rec.displayName || '').toLowerCase().includes(q) ||
        tags.some((t) => t.label.toLowerCase().includes(q));
    });

    if (filtered.length === 0) {
      followList.innerHTML = `
        <div class="empty-state">
          ${scan.totalScanned === 0
            ? '点击右上角「一键扫描」即可自动打开你的 X 关注页并开始缓慢扫描，<br/>未互关博主会自动汇总到这里。'
            : '当前筛选条件下没有未互关博主。'}
        </div>
      `;
      return;
    }

    followList.innerHTML = filtered.map((rec) => {
      const user = state.users[rec.handle];
      const tags = (user && user.tags) || [];
      const tagsHtml = tags.map((t) => {
        const color = t.color || '#3b82f6';
        return `<span class="tag-pill" style="background:${hexToRgba(color, 0.2)};border-color:${hexToRgba(color, 0.5)};color:#f8fafc;">${escapeHtml(t.label)}</span>`;
      }).join('');

      return `
        <div class="user-item">
          <div class="user-item-top">
            <a class="user-link" href="https://x.com/${encodeURIComponent(rec.handle)}" target="_blank" rel="noopener noreferrer">
              <span class="user-name">${escapeHtml(rec.displayName || '@' + rec.handle)}${rec.verified ? '<span class="verified-pill">✓ 蓝V</span>' : ''}</span>
              <span class="user-handle">@${escapeHtml(rec.handle)}</span>
            </a>
            <div class="user-actions">
              <button type="button" class="icon-btn is-danger js-unfollow-one" data-handle="${escapeHtml(rec.handle)}" title="取关该博主">取关</button>
              <button type="button" class="icon-btn js-ignore-one" data-handle="${escapeHtml(rec.handle)}" title="忽略该博主，不再显示在未互关列表中">忽略</button>
            </div>
          </div>
          ${tagsHtml ? `<div class="user-tags">${tagsHtml}</div>` : ''}
        </div>
      `;
    }).join('');

    followList.querySelectorAll('.js-unfollow-one').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sec = getCooldownRemainSec();
        if (sec > 0) return;
        const handle = btn.dataset.handle;
        if (!handle) return;
        btn.dataset.busy = '1';
        btn.disabled = true;
        btn.textContent = '取关中...';
        lastActionAt = await markActionNow();
        refreshUnfollowCooldownUI();
        state.followScan = {
          ...(state.followScan || DEFAULT_FOLLOW_SCAN),
          pendingUnfollow: { handle, at: Date.now() }
        };
        await saveFollowScan(state.followScan);
        const targetUrl = `https://x.com/${encodeURIComponent(handle)}#xtag-unfollow=1`;
        if (typeof chrome !== 'undefined' && chrome.tabs && typeof chrome.tabs.create === 'function') {
          chrome.tabs.create({ url: targetUrl, active: false });
        } else {
          window.open(targetUrl, '_blank');
        }
      });
    });

    refreshUnfollowCooldownUI();

    followList.querySelectorAll('.js-ignore-one').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const handle = normalizeHandle(btn.dataset.handle);
        if (!handle) return;
        const latest = await loadState();
        const cur = latest.followScan || DEFAULT_FOLLOW_SCAN;
        const nextIgnored = new Set((Array.isArray(cur.ignoredHandles) ? cur.ignoredHandles : []).map(normalizeHandle).filter(Boolean));
        nextIgnored.add(handle);
        state.followScan = {
          ...cur,
          ignoredHandles: Array.from(nextIgnored)
        };
        await saveFollowScan(state.followScan);
        renderFollowTab();
      });
    });
  }

  followSearchInput.addEventListener('input', (e) => {
    followSearchQuery = e.target.value || '';
    renderFollowTab();
  });

  startFollowScanBtn.addEventListener('click', async () => {
    const myHandle = (state.followScan && state.followScan.myHandle) || '';
    state.followScan = {
      ...(state.followScan || DEFAULT_FOLLOW_SCAN),
      pendingAutoScanAt: Date.now()
    };
    await saveFollowScan(state.followScan);
    const targetUrl = myHandle
      ? `https://x.com/${encodeURIComponent(myHandle)}/following#xtag-autoscan=1`
      : 'https://x.com/following#xtag-autoscan=1';
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  });

  clearFollowBtn.addEventListener('click', async () => {
    const cur = state.followScan || DEFAULT_FOLLOW_SCAN;
    state.followScan = {
      ...DEFAULT_FOLLOW_SCAN,
      myHandle: cur.myHandle || '',
      ignoredHandles: Array.isArray(cur.ignoredHandles) ? cur.ignoredHandles : []
    };
    await saveFollowScan(state.followScan);
    renderFollowTab();
  });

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
        const latest = await loadState();
        const nextUsers = { ...(latest.users || {}) };
        const user = nextUsers[handle];
        if (!user) return;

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

  function renderAutoBackupSection() {
    const ab = (state.settings && state.settings.autoBackup) || DEFAULT_AUTO_BACKUP;
    autoBackupEnabledEl.checked = Boolean(ab.enabled);
    autoBackupFreqEl.value = ab.frequency || 'daily';
    autoBackupTimeEl.value = ab.time || '09:00';
    autoBackupOverwriteEl.checked = ab.overwrite !== false;
    if (showViewsCheckbox) {
      showViewsCheckbox.checked = !state.settings || state.settings.showViews !== false;
    }

    const updateMeta = (scheduledTime) => {
      const lines = [];
      if (ab.enabled && scheduledTime) {
        lines.push(`下次自动下载：${formatShortDate(scheduledTime)}`);
      } else if (ab.enabled) {
        lines.push(`已开启（${ab.time} 自动执行）`);
      } else {
        lines.push('定时自动下载当前未开启');
      }
      if (ab.lastRunAt) {
        lines.push(`上次自动下载：${formatShortDate(ab.lastRunAt)}`);
      }
      autoBackupMetaEl.innerHTML = lines.map((l) => escapeHtml(l)).join('<br/>');
    };

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: 'XTAG_GET_NEXT_BACKUP_TIME' }, (res) => {
        if (chrome.runtime.lastError) {
          updateMeta(0);
          return;
        }
        updateMeta(res && res.scheduledTime ? res.scheduledTime : 0);
      });
    } else {
      updateMeta(0);
    }
  }

  async function saveAutoBackupFromUI() {
    const prev = (state.settings && state.settings.autoBackup) || DEFAULT_AUTO_BACKUP;
    state.settings = {
      ...(state.settings || { blockedTags: [] }),
      autoBackup: {
        ...prev,
        enabled: Boolean(autoBackupEnabledEl.checked),
        frequency: autoBackupFreqEl.value || 'daily',
        time: /^\d{2}:\d{2}$/.test(autoBackupTimeEl.value || '') ? autoBackupTimeEl.value : '09:00',
        overwrite: Boolean(autoBackupOverwriteEl.checked)
      }
    };
    await saveSettings(state.settings);
    setTimeout(renderAutoBackupSection, 150);
  }

  autoBackupEnabledEl.addEventListener('change', saveAutoBackupFromUI);
  autoBackupFreqEl.addEventListener('change', saveAutoBackupFromUI);
  autoBackupTimeEl.addEventListener('change', saveAutoBackupFromUI);
  autoBackupOverwriteEl.addEventListener('change', saveAutoBackupFromUI);
  if (showViewsCheckbox) {
    showViewsCheckbox.addEventListener('change', async () => {
      state.settings = {
        ...(state.settings || { blockedTags: [] }),
        showViews: Boolean(showViewsCheckbox.checked)
      };
      await saveSettings(state.settings);
    });
  }

  autoBackupNowBtn.addEventListener('click', () => {
    autoBackupNowBtn.disabled = true;
    autoBackupNowBtn.textContent = '下载中...';
    chrome.runtime.sendMessage({ type: 'XTAG_RUN_AUTO_BACKUP_NOW' }, (res) => {
      autoBackupNowBtn.disabled = false;
      autoBackupNowBtn.textContent = '立即测试';
      if (chrome.runtime.lastError || !res || !res.ok) {
        backupStatus.classList.add('is-error');
        backupStatus.textContent = `自动下载失败：${(res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '未知错误'}`;
      } else {
        backupStatus.classList.remove('is-error');
        backupStatus.textContent = `已自动下载备份文件：${res.filename}`;
        renderAutoBackupSection();
      }
    });
  });

  // 导出 JSON
  exportBtn.addEventListener('click', () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      presets: state.presets,
      settings: state.settings,
      users: state.users,
      posts: state.posts || {},
      ignoredNonMutuals: (state.followScan && state.followScan.ignoredHandles) || []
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
          ...(state.settings || {}),
          blockedTags: Array.from(mergedBlocked)
        };
        await saveSettings(state.settings);
      }

      if (data.posts && typeof data.posts === 'object') {
        const mergedPosts = { ...(state.posts || {}) };
        for (const [rawId, p] of Object.entries(data.posts)) {
          const id = String((p && p.id) || rawId || '').trim();
          const handle = normalizeHandle(p && p.handle);
          if (!id || !handle) continue;
          mergedPosts[id] = {
            id,
            url: (p && p.url) || `https://x.com/${handle}/status/${id}`,
            handle,
            displayName: (p && p.displayName) || '@' + handle,
            title: (p && p.title) || '',
            text: (p && p.text) || '',
            fullText: (p && p.fullText) || (p && p.text) || '',
            savedAt: (p && p.savedAt) || Date.now()
          };
        }
        state.posts = mergedPosts;
        await savePosts(state.posts);
      }

      if (Array.isArray(data.ignoredNonMutuals) && data.ignoredNonMutuals.length > 0) {
        const cur = state.followScan || DEFAULT_FOLLOW_SCAN;
        const mergedIgnored = new Set([
          ...(Array.isArray(cur.ignoredHandles) ? cur.ignoredHandles : []),
          ...data.ignoredNonMutuals.map((h) => normalizeHandle(h)).filter(Boolean)
        ]);
        state.followScan = {
          ...cur,
          ignoredHandles: Array.from(mergedIgnored)
        };
        await saveFollowScan(state.followScan);
      }

      state.users = mergedUsers;
      await saveUsers(state.users);
      renderUsersTab();
      renderPostsTab();
      renderFollowTab();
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
    lastActionAt = await getLastActionAt();
    renderUsersTab();
    renderPostsTab();
    renderFollowTab();
    renderOfficialTab();
    renderPresetsTab();
    renderAutoBackupSection();

    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local') return;
      state = await loadState();
      lastActionAt = await getLastActionAt();
      renderUsersTab();
      renderPostsTab();
      renderFollowTab();
      renderOfficialTab();
      renderPresetsTab();
      renderAutoBackupSection();
    });
  }

  init();
})();

// X 博主评价与标签助手 - 内容脚本
(function () {
  const {
    STORAGE_KEYS,
    COLOR_PALETTE,
    normalizeHandle,
    escapeHtml,
    hexToRgba,
    loadState,
    saveUsers,
    savePresets,
    savePosts
  } = window.XTagShared;

  const RESERVED_PATHS = new Set([
    'home', 'explore', 'notifications', 'messages', 'i', 'search',
    'settings', 'compose', 'hashtag', 'tos', 'privacy', 'login', 'logout'
  ]);

  let state = {
    users: {},
    presets: [],
    settings: {
      blockedTags: []
    },
    posts: {}
  };

  let scanScheduled = false;
  let activePopoverCleanup = null;

  function isDarkTheme() {
    const bg = getComputedStyle(document.body).backgroundColor || '';
    const match = bg.match(/\d+/g);
    if (!match || match.length < 3) return true;
    const [r, g, b] = match.map(Number);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b);
    return luminance < 140;
  }

  function extractHandleFromContainer(container) {
    // 1. 优先匹配形如 @username 的 span
    const spans = container.querySelectorAll('span');
    for (const span of spans) {
      if (span.closest('.xtag-inline-wrap')) continue;
      const text = (span.textContent || '').trim();
      if (/^@[A-Za-z0-9_]{1,15}$/.test(text)) {
        return {
          handle: normalizeHandle(text),
          anchorEl: span
        };
      }
    }

    // 2. 兜底：从指向 /username 的链接提取
    const links = container.querySelectorAll('a[href^="/"]');
    for (const link of links) {
      if (link.closest('.xtag-inline-wrap')) continue;
      const href = link.getAttribute('href') || '';
      const m = href.match(/^\/([A-Za-z0-9_]{1,15})(?:\/)?$/);
      if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
        return {
          handle: normalizeHandle(m[1]),
          anchorEl: link
        };
      }
    }

    return null;
  }

  function extractDisplayName(container, handle) {
    const links = container.querySelectorAll('a[href^="/"]');
    for (const link of links) {
      if (link.closest('.xtag-inline-wrap')) continue;
      const text = (link.textContent || '').trim();
      if (text && !text.startsWith('@') && text.toLowerCase() !== handle) {
        return text;
      }
    }
    const spans = container.querySelectorAll('span');
    for (const span of spans) {
      if (span.closest('.xtag-inline-wrap')) continue;
      const text = (span.textContent || '').trim();
      if (text && !text.startsWith('@') && text.length > 0 && text.length < 60) {
        return text;
      }
    }
    return '@' + handle;
  }

  function extractTweetInfo(article, handle, displayName) {
    if (!article) return null;

    let tweetId = null;
    let url = '';

    // 1. 优先从本推文的 <time> 或 status/article 链接提取 ID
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

    // 2. 推文详情页 / 长文页主贴兜底从当前 URL 提取
    if (!tweetId) {
      const m = location.pathname.match(/\/([A-Za-z0-9_]{1,15})\/(status|article)\/(\d+)/);
      if (m) {
        tweetId = m[3];
        url = `https://x.com/${m[1]}/${m[2]}/${m[3]}`;
      }
    }

    if (!tweetId) return null;

    // 提取推文正文摘要（避开嵌套引用推文）
    let text = '';
    const textEls = article.querySelectorAll('[data-testid="tweetText"]');
    for (const el of textEls) {
      if (el.closest('article[data-testid="tweet"]') === article) {
        text = (el.textContent || '').trim();
        if (text) break;
      }
    }
    if (!text) {
      const articleTitle = article.querySelector('[data-testid="twitter-article-title"]');
      if (articleTitle) text = (articleTitle.textContent || '').trim();
    }
    if (!text) {
      text = '（图片 / 视频 / 卡片推文）';
    }
    if (text.length > 160) {
      text = text.slice(0, 160) + '…';
    }

    return {
      id: tweetId,
      url,
      handle,
      displayName: displayName || '@' + handle,
      text
    };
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

    // 若内容未变化，直接跳过重绘，避免高频重建 DOM 吞掉点击事件
    if (wrap.dataset.xtagSig === sig && wrap.childNodes.length > 0) {
      return;
    }

    wrap.dataset.xtagSig = sig;
    wrap.innerHTML = '';
    wrap.dataset.xtagHandle = handle;
    wrap.dataset.xtagName = displayName || '';

    const stopBubble = (e) => {
      e.stopPropagation();
    };

    const hasTags = Boolean(record && Array.isArray(record.tags) && record.tags.length > 0);
    const isManualBlocked = Boolean(record && record.blocked);

    if (hasTags || isManualBlocked) {
      const badgesToRender = hasTags
        ? record.tags
        : [{ label: '已屏蔽', color: '#ef4444' }];

      badgesToRender.forEach((tag) => {
        const badge = document.createElement('span');
        badge.className = 'xtag-badge';
        const color = tag.color || '#3b82f6';
        badge.style.backgroundColor = hexToRgba(color, dark ? 0.22 : 0.14);
        badge.style.borderColor = hexToRgba(color, dark ? 0.55 : 0.45);
        badge.style.color = dark ? '#f8fafc' : color;
        if (!dark) {
          badge.style.filter = 'saturate(1.15) brightness(0.85)';
        }

        const labelSpan = document.createElement('span');
        labelSpan.textContent = tag.label;
        badge.appendChild(labelSpan);

        if (record.note) {
          const dot = document.createElement('span');
          dot.className = 'xtag-badge-note-dot';
          badge.appendChild(dot);
        }

        const tooltipParts = [`标签：${tag.label}`];
        if (record.note) tooltipParts.push(`备注：${record.note}`);
        tooltipParts.push('（点击编辑标签）');
        badge.title = tooltipParts.join('\n');

        badge.addEventListener('pointerdown', stopBubble);
        badge.addEventListener('mousedown', stopBubble);
        badge.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openTagPopover(handle, displayName, badge, tweetInfo);
        });

        wrap.appendChild(badge);
      });

      // 已有标签的博主：把星标按钮放在标签右侧
      if (hasTags && tweetInfo) {
        const starBtn = document.createElement('button');
        starBtn.type = 'button';
        starBtn.className = `xtag-star-btn ${isStarred ? 'is-starred' : ''}`;
        starBtn.textContent = isStarred ? '★' : '☆';
        starBtn.title = isStarred ? '已标记这篇文章（点击取消）' : '标记这篇文章，方便以后回看';
        starBtn.addEventListener('pointerdown', stopBubble);
        starBtn.addEventListener('mousedown', stopBubble);
        starBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          await toggleStarPost(tweetInfo);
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

  async function toggleStarPost(tweetInfo) {
    if (!tweetInfo || !tweetInfo.id) return false;
    const nextPosts = { ...(state.posts || {}) };
    if (nextPosts[tweetInfo.id]) {
      delete nextPosts[tweetInfo.id];
      state.posts = nextPosts;
      await savePosts(state.posts);
      showToast('已取消标记这篇文章');
      return false;
    } else {
      nextPosts[tweetInfo.id] = {
        ...tweetInfo,
        savedAt: Date.now()
      };
      state.posts = nextPosts;
      await savePosts(state.posts);
      showToast('已标记文章，可在右上角「文章」页随时回看');
      return true;
    }
  }

  function findInlineRightInsertion(container, fallbackEl) {
    const timeEl = container.querySelector('time');
    const target =
      (timeEl && (timeEl.closest('a') || timeEl)) ||
      (fallbackEl && (fallbackEl.closest('a') || fallbackEl));

    if (!target) return { parent: container, afterNode: null };

    // 从时间节点（或 @handle）向上查找最近的横向 flex 容器，确保始终在同一行右侧显示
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

  function applyUserCellVisibility(cell, handle, record) {
    const matchedBlocked = getMatchedBlockedTags(record);
    const isBlocked = Boolean(record && record.blocked) || matchedBlocked.length > 0;
    cell.classList.toggle('xtag-cell-hidden', isBlocked);
  }

  function applyTweetVisibility(article, handle, displayName, record) {
    const matchedBlocked = getMatchedBlockedTags(record);
    const isBlocked = Boolean(record && record.blocked) || matchedBlocked.length > 0;
    article.classList.toggle('xtag-tweet-hidden', isBlocked);
  }

  function processContainer(container, mode) {
    const extracted = extractHandleFromContainer(container);
    if (!extracted || !extracted.handle) return;

    const { handle } = extracted;
    const displayName = extractDisplayName(container, handle);

    const article = mode === 'tweet' ? container.closest('article[data-testid="tweet"]') : null;
    const isMainTweetHeader = Boolean(
      article && article.querySelector('[data-testid="User-Name"]') === container
    );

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

    // 处理屏蔽逻辑（按博主生效：推文、回复及用户推荐列表均同步生效）
    const record = state.users[handle];
    if (isMainTweetHeader && article) {
      applyTweetVisibility(article, handle, displayName, record);
    } else if (mode === 'cell') {
      applyUserCellVisibility(container, handle, record);
    }
  }

  function scanPage() {
    scanScheduled = false;

    // 1. 推文与回复中的用户名区域
    document.querySelectorAll('[data-testid="User-Name"]').forEach((el) => {
      processContainer(el, 'tweet');
    });

    // 2. 个人主页头部的用户名区域
    document.querySelectorAll('[data-testid="UserName"]').forEach((el) => {
      processContainer(el, 'profile');
    });

    // 3. 粉丝/关注/推荐/搜索用户列表
    document.querySelectorAll('[data-testid="UserCell"]').forEach((el) => {
      processContainer(el, 'cell');
    });
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scanPage, 80);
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

  async function triggerOfficialXBlock(handle, sourceArticle) {
    // 查找当前推文的 "..." 按钮，或在个人主页查找顶部操作栏 "..." 按钮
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
      showToast('未找到 X 原生菜单按钮，请手动点击右上角 "..." 拉黑');
      return false;
    }

    moreBtn.click();

    // 等待 X 原生下拉菜单中的「屏蔽 / Block」选项出现
    const blockMenuItem = await waitForElement(() => {
      const byTestId = document.querySelector('[role="menu"] [data-testid="block"]');
      if (byTestId) return byTestId;
      const items = document.querySelectorAll('[role="menu"] [role="menuitem"]');
      for (const item of items) {
        const text = (item.textContent || '').trim();
        if (/(屏蔽|拉黑|Block)\s*@/i.test(text) && !/(取消屏蔽|Unblock)/i.test(text)) {
          return item;
        }
      }
      return null;
    }, 1500);

    if (!blockMenuItem) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      showToast(`未找到「屏蔽 @${handle}」选项（可能已拉黑或为本人账号）`);
      return false;
    }

    blockMenuItem.click();

    // 等待 X 原生二次确认弹窗中的确认按钮并点击
    const confirmBtn = await waitForElement(
      () => document.querySelector('[data-testid="confirmationSheetConfirm"]'),
      1500
    );

    if (confirmBtn) {
      confirmBtn.click();
      showToast(`已通过 X 官方拉黑 @${handle}`);
      return true;
    } else {
      showToast(`已打开拉黑弹窗，请点击确认拉黑 @${handle}`);
      return true;
    }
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

    // 拷贝一份当前选中的标签用于编辑
    let selectedTags = Array.isArray(existing.tags)
      ? existing.tags.map((t) => ({ label: t.label, color: t.color || '#3b82f6' }))
      : [];
    let isLocalBlocked = Boolean(existing.blocked);
    let activeTagLabel = selectedTags.length > 0 ? selectedTags[selectedTags.length - 1].label : null;
    let selectedColor = selectedTags.length > 0
      ? selectedTags[selectedTags.length - 1].color
      : COLOR_PALETTE[0];

    const backdrop = document.createElement('div');
    backdrop.className = 'xtag-popover-backdrop';

    const popover = document.createElement('div');
    popover.className = `xtag-popover ${isDarkTheme() ? 'xtag-theme-dark' : 'xtag-theme-light'}`;

    const renderPopover = () => {
      const selectedLabels = new Set(selectedTags.map((t) => t.label));
      // 把已选但不在 presets 里的自定义标签也显示出来，方便取消
      const presetLabels = new Set(state.presets.map((p) => p.label));
      const extraTags = selectedTags.filter((t) => !presetLabels.has(t.label));
      const allChips = [
        ...state.presets.map((p) => ({ label: p.label, color: p.color })),
        ...extraTags
      ];

      const blockedTagSet = new Set((state.settings && state.settings.blockedTags) || []);
      const hasBlockedTagSelected = selectedTags.some((t) => blockedTagSet.has(t.label));

      popover.innerHTML = `
        <div class="xtag-pop-header">
          <div class="xtag-pop-user">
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
              const style = isSel
                ? `background:${chip.color};border-color:${chip.color};color:#fff;`
                : '';
              return `
                <button type="button" class="xtag-preset-chip ${isSel ? 'is-selected' : ''}" data-label="${escapeHtml(chip.label)}" data-color="${escapeHtml(chip.color)}" style="${style}" title="${isTagBlocked ? '该标签已开启自动屏蔽' : ''}">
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
          <div class="xtag-palette" id="xtag-palette">
            ${COLOR_PALETTE.map((c) => `
              <button type="button" class="xtag-swatch ${c === selectedColor ? 'is-active' : ''}" data-color="${c}" style="background:${c}" title="${c}"></button>
            `).join('')}
          </div>
        </div>

        <div class="xtag-pop-section">
          <span class="xtag-pop-label">备注 / 评价理由（可选）</span>
          <textarea class="xtag-textarea" id="xtag-note-input" placeholder="记录为什么这样评价该博主，鼠标悬停标签时可查看...">${escapeHtml(popover.querySelector('#xtag-note-input')?.value ?? existing.note ?? '')}</textarea>
        </div>

        <div class="xtag-pop-section xtag-options-stack">
          ${resolvedTweetInfo ? `
            <button type="button" class="xtag-btn-star-post ${Boolean(state.posts && state.posts[resolvedTweetInfo.id]) ? 'is-starred' : ''}" id="xtag-star-post-btn">
              ${Boolean(state.posts && state.posts[resolvedTweetInfo.id]) ? '★ 已标记这篇文章（点击取消）' : '☆ 标记这篇文章（方便以后回看）'}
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

      // 绑定事件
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
              if (activeTagLabel) {
                selectedColor = selectedTags[selectedTags.length - 1].color;
              }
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
        swatch.addEventListener('click', async () => {
          selectedColor = swatch.dataset.color;
          const customInputVal = (popover.querySelector('#xtag-custom-input')?.value || '').trim();

          // 如果自定义输入框为空且当前有选中的标签，直接修改该标签的颜色并同步到预设
          if (!customInputVal && activeTagLabel) {
            const targetTag = selectedTags.find((t) => t.label === activeTagLabel);
            if (targetTag) {
              targetTag.color = selectedColor;
              const preset = state.presets.find((p) => p.label === activeTagLabel);
              if (preset && preset.color !== selectedColor) {
                state.presets = state.presets.map((p) =>
                  p.label === activeTagLabel ? { ...p, color: selectedColor } : p
                );
                await savePresets(state.presets);
              }
              renderPopover();
              return;
            }
          }

          popover.querySelectorAll('.xtag-swatch').forEach((s) => s.classList.remove('is-active'));
          swatch.classList.add('is-active');
        });
      });

      const addCustomTag = async () => {
        const input = popover.querySelector('#xtag-custom-input');
        const label = (input.value || '').trim();
        if (!label) return;
        if (!selectedTags.some((t) => t.label === label)) {
          selectedTags.push({ label, color: selectedColor });
        }
        activeTagLabel = label;
        // 自动沉淀到常用预设，方便下次一键选用
        if (!state.presets.some((p) => p.label === label)) {
          state.presets = [
            ...state.presets,
            { id: 'preset_' + Date.now(), label, color: selectedColor }
          ];
          const ok = await savePresets(state.presets);
          if (!ok) {
            showToast('插件刚更新过，请先刷新当前 X 页面后再操作');
          }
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
        clearBtn.addEventListener('click', async () => {
          closePopover();
          const nextUsers = { ...state.users };
          delete nextUsers[handle];
          state.users = nextUsers;
          try {
            await saveUsers(state.users);
          } finally {
            scheduleScan();
          }
        });
      }

      const readDraft = () => ({
        note: (popover.querySelector('#xtag-note-input')?.value || '').trim(),
        blocked: isLocalBlocked,
        pendingCustom: (popover.querySelector('#xtag-custom-input')?.value || '').trim()
      });

      const persistDraft = async (draft, markOfficialBlocked = false) => {
        const { note, blocked, pendingCustom } = draft;
        const officialBlocked = markOfficialBlocked || Boolean(existing.officialBlocked);

        if (pendingCustom && !selectedTags.some((t) => t.label === pendingCustom)) {
          selectedTags.push({ label: pendingCustom, color: selectedColor });
          if (!state.presets.some((p) => p.label === pendingCustom)) {
            state.presets = [
              ...state.presets,
              { id: 'preset_' + Date.now(), label: pendingCustom, color: selectedColor }
            ];
            await savePresets(state.presets);
          }
        }

        const nextUsers = { ...state.users };
        if (selectedTags.length === 0 && !note && !blocked && !officialBlocked) {
          delete nextUsers[handle];
        } else {
          nextUsers[handle] = {
            handle,
            displayName: displayName || existing.displayName || '@' + handle,
            tags: selectedTags,
            note,
            blocked,
            officialBlocked,
            updatedAt: Date.now()
          };
        }

        state.users = nextUsers;
        const ok = await saveUsers(state.users);
        if (!ok) {
          showToast('插件刚更新过，请先刷新当前 X 页面后再保存');
        }
      };

      const starPostBtn = popover.querySelector('#xtag-star-post-btn');
      if (starPostBtn && resolvedTweetInfo) {
        starPostBtn.addEventListener('click', async () => {
          await toggleStarPost(resolvedTweetInfo);
          renderPopover();
          scheduleScan();
        });
      }

      popover.querySelector('#xtag-local-block-btn').addEventListener('click', async () => {
        isLocalBlocked = !isLocalBlocked;
        const draft = readDraft();
        if (isLocalBlocked) {
          closePopover();
          await persistDraft(draft, false);
          showToast(`已本地屏蔽 @${handle}`);
        } else {
          await persistDraft(draft, false);
          renderPopover();
          showToast(`已取消本地屏蔽 @${handle}`);
        }
        scheduleScan();
      });

      popover.querySelector('#xtag-official-block-btn').addEventListener('click', async () => {
        const draft = readDraft();
        closePopover();
        const ok = await triggerOfficialXBlock(handle, sourceArticle);
        await persistDraft(draft, ok);
        scheduleScan();
      });

      popover.querySelector('#xtag-save-btn').addEventListener('click', async () => {
        const draft = readDraft();
        closePopover();
        try {
          await persistDraft(draft, false);
        } finally {
          scheduleScan();
        }
      });
    };

    renderPopover();

    document.body.appendChild(backdrop);
    document.body.appendChild(popover);

    // 计算弹窗位置，避免超出可视区域
    const rect = anchorEl.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    let left = rect.left;
    let top = rect.bottom + 8;

    if (left + popRect.width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popRect.width - 12);
    }
    if (top + popRect.height > window.innerHeight - 12) {
      top = Math.max(12, rect.top - popRect.height - 8);
    }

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

    let intersectionObserver = null;
    if (targetEl && typeof IntersectionObserver !== 'undefined') {
      let seenVisible = false;
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              seenVisible = true;
            } else if (seenVisible) {
              closePopover();
            }
          }
        },
        { root: null, threshold: 0 }
      );
      intersectionObserver.observe(targetEl);
    }

    backdrop.addEventListener('click', closePopover);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });

    activePopoverCleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      if (intersectionObserver) {
        intersectionObserver.disconnect();
        intersectionObserver = null;
      }
      backdrop.remove();
      popover.remove();
    };
  }

  async function init() {
    state = await loadState();
    scheduleScan();

    // 监听 X 动态加载 DOM（忽略插件自身注入节点的变更）
    const isOwnNode = (node) => {
      if (!node || node.nodeType !== 1) return false;
      const cls = node.className;
      if (typeof cls === 'string' && cls.includes('xtag-')) return true;
      return Boolean(node.closest && node.closest('.xtag-inline-wrap, .xtag-popover, .xtag-popover-backdrop'));
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (isOwnNode(m.target)) continue;
        let hasExternalChange = false;
        for (const n of m.addedNodes) {
          if (!isOwnNode(n)) {
            hasExternalChange = true;
            break;
          }
        }
        if (hasExternalChange) {
          scheduleScan();
          break;
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    // 被动监听用户在 X 页面上点击「已屏蔽 / 取消屏蔽」按钮，自动同步清除本地 officialBlocked 状态
    const clearOfficialBlockedForHandle = async (handle) => {
      if (!handle) return;
      const user = state.users[handle];
      if (!user || !user.officialBlocked) return;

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
      scheduleScan();
    };

    let pendingUnblockHandle = null;
    document.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('button, [role="menuitem"]') : null;
      if (!target) return;

      const testId = target.getAttribute('data-testid') || '';
      const text = (target.textContent || '').trim();

      // 1. 点击了列表或主页上的「已屏蔽 / Blocked」按钮（data-testid 通常是 "<id>-unblock"）
      const isUnblockBtn =
        testId.endsWith('-unblock') ||
        testId === 'unblock' ||
        /^(已屏蔽|取消屏蔽|Blocked|Unblock)/i.test(text);

      if (isUnblockBtn) {
        let handle = '';
        const cell = target.closest('[data-testid="UserCell"]');
        if (cell) {
          const ext = extractHandleFromContainer(cell);
          if (ext) handle = ext.handle;
        }
        if (!handle) {
          const profileHeader = document.querySelector('[data-testid="UserName"]');
          if (profileHeader) {
            const ext = extractHandleFromContainer(profileHeader);
            if (ext) handle = ext.handle;
          }
        }
        if (!handle) {
          const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})(?:\/)?$/);
          if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
            handle = normalizeHandle(m[1]);
          }
        }

        if (handle) {
          pendingUnblockHandle = handle;
          // 在 settings/blocked/all 页面点击「已屏蔽」按钮有时直接生效无需二次确认，延迟校验一次
          setTimeout(() => {
            if (pendingUnblockHandle === handle && !document.querySelector('[data-testid="confirmationSheetConfirm"]')) {
              clearOfficialBlockedForHandle(handle);
              pendingUnblockHandle = null;
            }
          }, 350);
        }
        return;
      }

      // 2. 点击了 X 原生二次确认弹窗里的「取消屏蔽」确认按钮
      if (testId === 'confirmationSheetConfirm' && pendingUnblockHandle) {
        const handleToClear = pendingUnblockHandle;
        pendingUnblockHandle = null;
        clearOfficialBlockedForHandle(handleToClear);
      }
    }, true);

    // 监听跨标签页或 popup 修改存储后的实时同步
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[STORAGE_KEYS.USERS]) {
        state.users = changes[STORAGE_KEYS.USERS].newValue || {};
        scheduleScan();
      }
      if (changes[STORAGE_KEYS.PRESETS]) {
        state.presets = changes[STORAGE_KEYS.PRESETS].newValue || state.presets;
      }
      if (changes[STORAGE_KEYS.SETTINGS]) {
        const raw = changes[STORAGE_KEYS.SETTINGS].newValue || {};
        state.settings = {
          blockedTags: Array.isArray(raw.blockedTags) ? raw.blockedTags : []
        };
        scheduleScan();
      }
      if (changes[STORAGE_KEYS.POSTS]) {
        state.posts = changes[STORAGE_KEYS.POSTS].newValue || {};
        scheduleScan();
      }
    });
  }

  init();
})();

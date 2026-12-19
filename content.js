// X 博主评价与标签助手 - 内容脚本
(function () {
  const {
    STORAGE_KEYS,
    ACTION_COOLDOWN_MS,
    COLOR_PALETTE,
    normalizeHandle,
    escapeHtml,
    hexToRgba,
    loadState,
    saveUsers,
    savePresets,
    savePosts,
    saveFollowScan,
    getLastActionAt,
    markActionNow
  } = window.XTagShared;

  const RESERVED_PATHS = new Set([
    'home', 'explore', 'notifications', 'messages', 'i', 'search',
    'settings', 'compose', 'hashtag', 'tos', 'privacy', 'login', 'logout'
  ]);

  let state = {
    users: {},
    presets: [],
    settings: {
      blockedTags: [],
      showViews: true
    },
    posts: {}
  };

  // 来自页面自身 GraphQL 响应的推文浏览量缓存：tweetId -> count
  const viewsMap = new Map();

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

  function derivePostTitle(rawTitle, fullText) {
    const explicit = (rawTitle || '').trim();
    if (explicit) return explicit;
    const firstLine = String(fullText || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/^#+\s*/, '').trim())
      .find(Boolean) || '';
    if (!firstLine) return '（图片 / 视频 / 卡片推文）';
    return firstLine.length > 42 ? firstLine.slice(0, 42) + '…' : firstLine;
  }

  function extractTweetInfo(article, handle, displayName) {
    if (!article) return null;

    let tweetId = null;
    let url = '';
    const normHandle = normalizeHandle(handle);

    // 1. 优先匹配当前推文自身的 <time> 链接（最稳定，时间线与回复区一致）
    const timeLinks = article.querySelectorAll('a[href*="/status/"], a[href*="/article/"], a[href*="/articles/"]');
    for (const a of timeLinks) {
      if (a.closest('article[data-testid="tweet"]') !== article) continue;
      if (!a.querySelector('time')) continue;
      const href = a.getAttribute('href') || '';
      const m = href.match(/\/([A-Za-z0-9_]{1,15})\/(status|article|articles)\/(\d+)/);
      if (m && (normalizeHandle(m[1]) === normHandle || normalizeHandle(m[1]) === 'i')) {
        tweetId = m[3];
        url = `https://x.com/${m[1]}/${m[2]}/${m[3]}`;
        break;
      }
    }

    // 2. 推文/长文详情页主贴（兼容 /<handle>/status|article|articles/<id> 及 /i/article/<id>）
    const pathMatch = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/(status|article|articles)\/(\d+)/);
    const isDetailPageForAuthor = Boolean(
      pathMatch && (normalizeHandle(pathMatch[1]) === normHandle || normalizeHandle(pathMatch[1]) === 'i')
    );
    if (!tweetId && isDetailPageForAuthor) {
      const hasOtherTimeLink = Array.from(timeLinks).some((a) => {
        if (a.closest('article[data-testid="tweet"]') !== article) return false;
        if (!a.querySelector('time')) return false;
        const href = a.getAttribute('href') || '';
        return !href.includes(`/${pathMatch[3]}`);
      });
      if (!hasOtherTimeLink) {
        tweetId = pathMatch[3];
        url = `https://x.com/${pathMatch[1]}/${pathMatch[2]}/${pathMatch[3]}`;
      }
    }

    // 3. 兜底：从本推文中匹配同作者或 /i/article 的链接（绝不误抓正文里引用的别人推文）
    if (!tweetId) {
      for (const a of timeLinks) {
        if (a.closest('article[data-testid="tweet"]') !== article) continue;
        const href = a.getAttribute('href') || '';
        const m = href.match(/\/([A-Za-z0-9_]{1,15})\/(status|article|articles)\/(\d+)/);
        if (m && (normalizeHandle(m[1]) === normHandle || normalizeHandle(m[1]) === 'i')) {
          tweetId = m[3];
          url = `https://x.com/${m[1]}/${m[2]}/${m[3]}`;
          break;
        }
      }
    }

    if (!tweetId) return null;

    // 提取推文/长文完整正文（避开嵌套引用推文；详情页兼容 primaryColumn 下的长文容器）
    let explicitTitle = '';
    let fullText = '';
    const primaryCol = isDetailPageForAuthor ? document.querySelector('main [data-testid="primaryColumn"]') : null;
    const articleTitleEl =
      article.querySelector('[data-testid="twitter-article-title"]') ||
      (primaryCol && primaryCol.querySelector('[data-testid="twitter-article-title"]'));
    const articleBodyEl =
      article.querySelector('[data-testid="twitterArticleReadView"], [data-testid="longformRichTextComponent"]') ||
      (primaryCol && primaryCol.querySelector('[data-testid="twitterArticleReadView"], [data-testid="longformRichTextComponent"]'));
    if (articleTitleEl || articleBodyEl) {
      const parts = [];
      if (articleTitleEl) {
        explicitTitle = (articleTitleEl.textContent || '').trim();
        if (explicitTitle) parts.push(`# ${explicitTitle}`);
      }
      if (articleBodyEl) {
        const body = (articleBodyEl.innerText || articleBodyEl.textContent || '').trim();
        if (body) parts.push(body);
      }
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

    if (!fullText) {
      fullText = '（图片 / 视频 / 卡片推文）';
    }

    const title = derivePostTitle(explicitTitle, fullText);
    const text = fullText.length > 160 ? fullText.slice(0, 160) + '…' : fullText;

    return {
      id: tweetId,
      url,
      handle,
      displayName: displayName || '@' + handle,
      title,
      text,
      fullText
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

      // 即使该博主还没打标签，只要这篇文章已被标星，也在 + 标签 旁显示金色 ★ 保持一致
      if (isStarred && tweetInfo) {
        const starBtn = document.createElement('button');
        starBtn.type = 'button';
        starBtn.className = 'xtag-star-btn is-starred';
        starBtn.textContent = '★';
        starBtn.title = '已标记这篇文章（点击取消）';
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
    }
  }

  async function toggleStarPost(tweetInfo) {
    if (!tweetInfo || !tweetInfo.id) return false;
    const latest = await loadState();
    const nextPosts = { ...(latest.posts || {}) };
    const removing = Boolean(nextPosts[tweetInfo.id]);

    if (removing) {
      delete nextPosts[tweetInfo.id];
    } else {
      nextPosts[tweetInfo.id] = {
        ...tweetInfo,
        savedAt: Date.now()
      };
    }

    const ok = await savePosts(nextPosts);
    if (!ok) {
      showToast('插件刚更新过，请先刷新当前 X 页面后再标记文章');
      return !removing;
    }

    state.posts = nextPosts;
    const total = Object.keys(nextPosts).length;
    showToast(removing ? `已取消标记这篇文章（当前共 ${total} 篇）` : `已标记《${tweetInfo.title}》（当前共 ${total} 篇）`);
    return !removing;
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
    if (isBlocked) {
      cell.setAttribute('data-xtag-hidden', '1');
    } else {
      cell.removeAttribute('data-xtag-hidden');
    }
  }

  function formatViewCount(num) {
    if (!Number.isFinite(num) || num < 0) return '';
    const isZh = (document.documentElement.lang || '').toLowerCase().startsWith('zh') ||
      (navigator.language || '').toLowerCase().startsWith('zh');
    if (isZh) {
      if (num >= 1e8) return `${(num / 1e8).toFixed(1).replace(/\.0$/, '')}亿`;
      if (num >= 1e4) return `${(num / 1e4).toFixed(1).replace(/\.0$/, '')}万`;
      return num.toLocaleString('en-US');
    }
    if (num >= 1e6) return `${(num / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    if (num >= 1e3) return `${(num / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
    return String(num);
  }

  function renderTweetViews(article, tweetInfo) {
    if (!article || !tweetInfo || !tweetInfo.id) return;

    const groups = article.querySelectorAll('[role="group"]');
    let actionBar = null;
    for (const g of groups) {
      if (g.closest('article[data-testid="tweet"]') !== article) continue;
      if (g.querySelector('[data-testid="reply"], [data-testid="like"], [data-testid="unlike"]')) {
        actionBar = g;
        break;
      }
    }
    if (!actionBar) return;

    const existingSlot = actionBar.querySelector(':scope > .xtag-views-slot');
    const showViews = !state.settings || state.settings.showViews !== false;
    if (!showViews) {
      if (existingSlot) existingSlot.remove();
      return;
    }

    // 如果 X 原生已经显示了带数字的浏览量入口，不重复注入（排除插件自身节点）
    const nativeAnalytics = actionBar.querySelector('a[href*="/analytics"]:not(.xtag-views-inner)');
    if (nativeAnalytics && !nativeAnalytics.closest('.xtag-views-slot') && nativeAnalytics.offsetParent !== null && /\d/.test(nativeAnalytics.textContent || '')) {
      if (existingSlot) existingSlot.remove();
      return;
    }

    const count = viewsMap.get(tweetInfo.id);
    if (count === undefined) {
      // React 虚拟列表可能复用了上一条推文的 DOM 节点：清理残留的旧推文浏览量
      if (existingSlot && !String(existingSlot.dataset.xtagViewsSig || '').startsWith(`${tweetInfo.id}|`)) {
        existingSlot.remove();
      }
      return;
    }

    const formatted = formatViewCount(count);
    const sig = `${tweetInfo.id}|${count}`;
    if (existingSlot && existingSlot.dataset.xtagViewsSig === sig) return;

    let slot = existingSlot;
    if (!slot) {
      slot = document.createElement('div');
      slot.className = 'xtag-views-slot';
      const likeBtn = actionBar.querySelector('[data-testid="like"], [data-testid="unlike"]');
      let likeChild = likeBtn;
      while (likeChild && likeChild.parentElement !== actionBar) {
        likeChild = likeChild.parentElement;
      }
      if (likeChild && likeChild.parentElement === actionBar) {
        actionBar.insertBefore(slot, likeChild.nextSibling);
      } else {
        actionBar.appendChild(slot);
      }
    }

    slot.dataset.xtagViewsSig = sig;
    slot.innerHTML = `
      <span class="xtag-views-inner" role="text" aria-label="浏览量 ${count}" title="浏览量：${count.toLocaleString('en-US')}">
        <svg viewBox="0 0 24 24" aria-hidden="true" class="xtag-views-icon">
          <path d="M8.75 21V3h2v18h-2zM18 21V8.5h2V21h-2zM4 21l.004-10h2L6 21H4zm9.248 0v-7h2v7h-2z"></path>
        </svg>
        <span class="xtag-views-count">${escapeHtml(formatted)}</span>
      </span>
    `;

    const inner = slot.querySelector('.xtag-views-inner');
    if (inner) {
      inner.addEventListener('pointerdown', (e) => e.stopPropagation());
      inner.addEventListener('mousedown', (e) => e.stopPropagation());
      inner.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
    }
  }

  function isHandleBlocked(handle) {
    if (!handle) return false;
    const rec = state.users[handle];
    if (!rec) return false;
    return Boolean(rec.blocked) || getMatchedBlockedTags(rec).length > 0;
  }

  function extractReposterHandle(article) {
    if (!article) return '';
    const socialCtx = article.querySelector('[data-testid="socialContext"]');
    if (!socialCtx) return '';
    const link = socialCtx.closest('a[href^="/"]') || socialCtx.querySelector('a[href^="/"]');
    if (!link) return '';
    const href = link.getAttribute('href') || '';
    const m = href.match(/^\/([A-Za-z0-9_]{1,15})(?:\/)?$/);
    if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) {
      return normalizeHandle(m[1]);
    }
    return '';
  }

  function applyTweetVisibility(article, handle, displayName, record) {
    const matchedBlocked = getMatchedBlockedTags(record);
    const reposterHandle = extractReposterHandle(article);
    const isBlocked =
      Boolean(record && record.blocked) ||
      matchedBlocked.length > 0 ||
      isHandleBlocked(reposterHandle);
    if (isBlocked) {
      article.setAttribute('data-xtag-hidden', '1');
    } else {
      article.removeAttribute('data-xtag-hidden');
    }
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

    // 恢复时间线推文浏览量显示（来自页面自身 GraphQL 响应）
    if (isMainTweetHeader && article && tweetInfo) {
      renderTweetViews(article, tweetInfo);
    }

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

    // 4. 在「正在关注 (/following)」页面同步互关检测；其他页面顺手记录当前登录用户名
    if (isFollowingPage()) {
      syncFollowingChecker();
    } else {
      if (followChecker.barEl || followChecker.records.size > 0) {
        teardownFollowChecker();
      }
      const detected = detectMyHandle();
      if (detected && (!state.followScan || state.followScan.myHandle !== detected)) {
        loadState().then((latest) => {
          const mergedScan = {
            ...(latest.followScan || { updatedAt: 0, totalScanned: 0, mutualCount: 0, nonMutuals: [], ignoredHandles: [] }),
            myHandle: detected
          };
          state.followScan = mergedScan;
          saveFollowScan(mergedScan);
        });
      }
      // 检查是否是从「互关」列表点击单个「取关」跳转过来的个人主页
      checkPendingProfileUnfollow();
    }
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    setTimeout(scanPage, 80);
  }

  // ---------- 正在关注页：互关 & 蓝V 检测（纯 DOM 读取，零私有接口） ----------
  const followChecker = {
    path: '',
    records: new Map(), // handle -> { handle, displayName, followsBack, verified, isFollowing }
    verifiedFilter: 'all', // 'all' | 'verified' | 'unverified'
    onlyShowNonMutualOnPage: false,
    autoScrollTimer: null,
    noGrowthCount: 0,
    lastScrollHeight: 0,
    barEl: null,
    modalCleanup: null,
    lastSavedSig: ''
  };

  function detectMyHandle() {
    const profileLink = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
    if (profileLink) {
      const href = profileLink.getAttribute('href') || '';
      const m = href.match(/^\/([A-Za-z0-9_]{1,15})(?:\/)?$/);
      if (m) return normalizeHandle(m[1]);
    }
    return (state.followScan && state.followScan.myHandle) || '';
  }

  async function persistFollowScanSnapshot() {
    const myHandle = detectMyHandle();
    const allFollowing = Array.from(followChecker.records.values()).filter((r) => r.isFollowing);
    const mutualCount = allFollowing.filter((r) => r.followsBack).length;
    const nonMutuals = allFollowing
      .filter((r) => !r.followsBack)
      .map((r) => ({
        handle: r.handle,
        displayName: r.displayName,
        verified: Boolean(r.verified)
      }));

    const sig = `${myHandle}|${allFollowing.length}|${mutualCount}|${nonMutuals.map((n) => `${n.handle}:${n.verified ? 1 : 0}`).join(',')}`;
    if (sig === followChecker.lastSavedSig) return;
    followChecker.lastSavedSig = sig;

    const latest = await loadState();
    const latestScan = latest.followScan || {};
    const payload = {
      ...latestScan,
      myHandle,
      updatedAt: Date.now(),
      totalScanned: allFollowing.length,
      mutualCount,
      nonMutuals,
      ignoredHandles: Array.isArray(latestScan.ignoredHandles)
        ? latestScan.ignoredHandles
        : []
    };
    state.followScan = payload;
    await saveFollowScan(payload);
  }

  function isFollowingPage() {
    return /^\/[A-Za-z0-9_]{1,15}\/following\/?$/i.test(location.pathname);
  }

  function startFollowAutoScroll() {
    if (followChecker.autoScrollTimer || !isFollowingPage()) return;
    followChecker.noGrowthCount = 0;
    followChecker.lastScrollHeight = document.documentElement.scrollHeight;
    followChecker.autoScrollTimer = setInterval(() => {
      if (!isFollowingPage()) {
        stopFollowAutoScroll();
        return;
      }
      window.scrollBy({ top: 520, behavior: 'smooth' });
      scanFollowingCells();
      persistFollowScanSnapshot();
      renderFollowBar();
      const curHeight = document.documentElement.scrollHeight;
      if (window.innerHeight + window.scrollY >= curHeight - 40 && curHeight === followChecker.lastScrollHeight) {
        followChecker.noGrowthCount++;
        if (followChecker.noGrowthCount >= 3) {
          stopFollowAutoScroll();
          showToast(`扫描完成，共发现 ${getFilteredNonMutuals().length} 位未互关博主，可在右上角「互关」页查看`);
        }
      } else {
        followChecker.noGrowthCount = 0;
        followChecker.lastScrollHeight = curHeight;
      }
    }, 900);
    renderFollowBar();
  }

  function stopFollowAutoScroll() {
    if (followChecker.autoScrollTimer) {
      clearInterval(followChecker.autoScrollTimer);
      followChecker.autoScrollTimer = null;
      followChecker.noGrowthCount = 0;
      renderFollowBar();
    }
  }

  function closeFollowModal() {
    if (followChecker.modalCleanup) {
      followChecker.modalCleanup();
      followChecker.modalCleanup = null;
    }
    document.querySelectorAll('.xtag-follow-modal, .xtag-follow-modal-backdrop').forEach((el) => el.remove());
  }

  function teardownFollowChecker() {
    stopFollowAutoScroll();
    closeFollowModal();
    if (followChecker.barEl) {
      followChecker.barEl.remove();
      followChecker.barEl = null;
    }
    document.querySelectorAll('[data-testid="UserCell"].xtag-follow-filtered').forEach((el) => {
      el.classList.remove('xtag-follow-filtered');
    });
    followChecker.path = '';
    followChecker.records.clear();
    followChecker.onlyShowNonMutualOnPage = false;
  }

  function getIgnoredHandleSet() {
    const arr = (state.followScan && state.followScan.ignoredHandles) || [];
    return new Set(arr.map((h) => normalizeHandle(h)));
  }

  function getFilteredNonMutuals() {
    const ignoredSet = getIgnoredHandleSet();
    const list = [];
    followChecker.records.forEach((rec) => {
      if (!rec.isFollowing || rec.followsBack) return;
      if (ignoredSet.has(normalizeHandle(rec.handle))) return;
      if (followChecker.verifiedFilter === 'verified' && !rec.verified) return;
      if (followChecker.verifiedFilter === 'unverified' && rec.verified) return;
      list.push(rec);
    });
    return list;
  }

  function scanFollowingCells() {
    const primary = document.querySelector('main [data-testid="primaryColumn"]');
    if (!primary) return;

    const cells = primary.querySelectorAll('[data-testid="UserCell"]');
    cells.forEach((cell) => {
      const ext = extractHandleFromContainer(cell);
      if (!ext || !ext.handle) return;
      const handle = ext.handle;
      const displayName = extractDisplayName(cell, handle);
      const followsBack = Boolean(cell.querySelector('[data-testid="userFollowIndicator"]'));
      const verified = Boolean(
        cell.querySelector('[data-testid="icon-verified"], svg[aria-label*="Verified"], svg[aria-label*="认证"]')
      );
      const isFollowing = Boolean(cell.querySelector('[data-testid$="-unfollow"]'));

      followChecker.records.set(handle, {
        handle,
        displayName,
        followsBack,
        verified,
        isFollowing
      });

      // 按当前开关过滤当前页面列表（已被忽略的博主同样视为无需处理）
      const isIgnored = getIgnoredHandleSet().has(handle);
      let shouldHide = false;
      if (followChecker.onlyShowNonMutualOnPage) {
        if (!isFollowing || followsBack || isIgnored) {
          shouldHide = true;
        } else if (followChecker.verifiedFilter === 'verified' && !verified) {
          shouldHide = true;
        } else if (followChecker.verifiedFilter === 'unverified' && verified) {
          shouldHide = true;
        }
      }
      cell.classList.toggle('xtag-follow-filtered', shouldHide);
    });
  }

  function openFollowModal() {
    closeFollowModal();

    const backdrop = document.createElement('div');
    backdrop.className = 'xtag-follow-modal-backdrop';
    const modal = document.createElement('div');
    modal.className = `xtag-follow-modal ${isDarkTheme() ? 'xtag-theme-dark' : 'xtag-theme-light'}`;

    const renderModal = () => {
      const allFollowing = Array.from(followChecker.records.values()).filter((r) => r.isFollowing);
      const allNonMutual = allFollowing.filter((r) => !r.followsBack);
      const vNonMutual = allNonMutual.filter((r) => r.verified);
      const nonVNonMutual = allNonMutual.filter((r) => !r.verified);
      const shown = getFilteredNonMutuals();

      modal.innerHTML = `
        <div class="xtag-fm-head">
          <div class="xtag-fm-title-row">
            <span class="xtag-fm-title">未互关名单（共 ${shown.length} 人）</span>
            <button type="button" class="xtag-pop-close js-fm-close">×</button>
          </div>
          <div class="xtag-fm-sub">已扫描 ${allFollowing.length} 位关注中博主 · 点「主页 ↗」可自行决定是否取关</div>
          <div class="xtag-fm-filters">
            <button type="button" class="xtag-follow-pill js-fm-filter ${followChecker.verifiedFilter === 'all' ? 'is-active' : ''}" data-vf="all">全部未互关 (${allNonMutual.length})</button>
            <button type="button" class="xtag-follow-pill js-fm-filter ${followChecker.verifiedFilter === 'verified' ? 'is-active' : ''}" data-vf="verified">仅蓝V (${vNonMutual.length})</button>
            <button type="button" class="xtag-follow-pill js-fm-filter ${followChecker.verifiedFilter === 'unverified' ? 'is-active' : ''}" data-vf="unverified">仅非蓝V (${nonVNonMutual.length})</button>
          </div>
        </div>
        <div class="xtag-fm-list">
          ${shown.length === 0 ? '<div style="text-align:center;opacity:0.6;padding:36px 12px;">当前筛选下暂无未互关博主（可继续向下滚动扫描更多）</div>' : shown.map((rec) => {
            const tagged = state.users[rec.handle];
            const tagsHtml = tagged && Array.isArray(tagged.tags) && tagged.tags.length > 0
              ? `<div class="xtag-fm-tags">${tagged.tags.map((t) => `<span class="xtag-badge" style="background:${hexToRgba(t.color || '#3b82f6', 0.2)};border-color:${hexToRgba(t.color || '#3b82f6', 0.5)};color:${isDarkTheme() ? '#f8fafc' : (t.color || '#3b82f6')};cursor:default;">${escapeHtml(t.label)}</span>`).join('')}</div>`
              : '';
            return `
              <div class="xtag-fm-item">
                <div class="xtag-fm-user">
                  <div class="xtag-fm-name-row">
                    <span>${escapeHtml(rec.displayName)}</span>
                    ${rec.verified ? '<span class="xtag-fm-v">✓ 蓝V</span>' : ''}
                  </div>
                  <div class="xtag-fm-handle">@${escapeHtml(rec.handle)}</div>
                  ${tagsHtml}
                </div>
                <a class="xtag-fm-open" href="https://x.com/${encodeURIComponent(rec.handle)}" target="_blank" rel="noopener noreferrer">主页 ↗</a>
              </div>
            `;
          }).join('')}
        </div>
      `;

      modal.querySelector('.js-fm-close').addEventListener('click', closeFollowModal);
      modal.querySelectorAll('.js-fm-filter').forEach((btn) => {
        btn.addEventListener('click', () => {
          followChecker.verifiedFilter = btn.dataset.vf;
          scanFollowingCells();
          renderFollowBar();
          renderModal();
        });
      });
    };

    renderModal();
    document.body.appendChild(backdrop);
    document.body.appendChild(modal);

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeFollowModal();
    };
    backdrop.addEventListener('click', closeFollowModal);
    document.addEventListener('keydown', onKeyDown);

    followChecker.modalCleanup = () => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.remove();
      modal.remove();
    };
  }

  function renderFollowBar() {
    if (!followChecker.barEl) return;

    const allFollowing = Array.from(followChecker.records.values()).filter((r) => r.isFollowing);
    const mutualCount = allFollowing.filter((r) => r.followsBack).length;
    const nonMutualShown = getFilteredNonMutuals();
    const isRunning = Boolean(followChecker.autoScrollTimer);

    const sig = `${allFollowing.length}|${mutualCount}|${nonMutualShown.length}|${followChecker.verifiedFilter}|${followChecker.onlyShowNonMutualOnPage ? 1 : 0}|${isRunning ? 1 : 0}|${isDarkTheme() ? 1 : 0}`;
    if (followChecker.barEl.dataset.xtagBarSig === sig) return;
    followChecker.barEl.dataset.xtagBarSig = sig;
    followChecker.barEl.className = `xtag-follow-bar ${isDarkTheme() ? 'xtag-theme-dark' : 'xtag-theme-light'}`;

    followChecker.barEl.innerHTML = `
      <div class="xtag-follow-stats">
        <span>互关检测</span>
        <span class="xtag-follow-sep">|</span>
        <span>已扫 ${allFollowing.length}</span>
        <span>互关 ${mutualCount}</span>
        <span>未互关 <b>${nonMutualShown.length}</b></span>
      </div>
      <div class="xtag-follow-controls">
        <button type="button" class="xtag-follow-pill js-vf-btn ${followChecker.verifiedFilter === 'all' ? 'is-active' : ''}" data-vf="all">全部</button>
        <button type="button" class="xtag-follow-pill js-vf-btn ${followChecker.verifiedFilter === 'verified' ? 'is-active' : ''}" data-vf="verified">仅蓝V</button>
        <button type="button" class="xtag-follow-pill js-vf-btn ${followChecker.verifiedFilter === 'unverified' ? 'is-active' : ''}" data-vf="unverified">仅非蓝V</button>
        <button type="button" class="xtag-follow-pill js-only-nonmutual ${followChecker.onlyShowNonMutualOnPage ? 'is-active' : ''}" title="直接在当前列表隐藏已互关的人，方便逐个手动取关">${followChecker.onlyShowNonMutualOnPage ? '✓ 仅看未互关' : '仅看未互关'}</button>
        <button type="button" class="xtag-follow-pill js-auto-scroll ${isRunning ? 'is-running' : ''}" title="温和缓慢向下滚动以加载更多关注">${isRunning ? '停止滚动' : '缓慢扫描'}</button>
        <button type="button" class="xtag-follow-pill js-open-modal">查看名单 (${nonMutualShown.length})</button>
      </div>
    `;

    followChecker.barEl.querySelectorAll('.js-vf-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        followChecker.verifiedFilter = btn.dataset.vf;
        scanFollowingCells();
        renderFollowBar();
      });
    });

    followChecker.barEl.querySelector('.js-only-nonmutual').addEventListener('click', () => {
      followChecker.onlyShowNonMutualOnPage = !followChecker.onlyShowNonMutualOnPage;
      scanFollowingCells();
      renderFollowBar();
    });

    followChecker.barEl.querySelector('.js-auto-scroll').addEventListener('click', () => {
      if (followChecker.autoScrollTimer) {
        stopFollowAutoScroll();
        return;
      }
      startFollowAutoScroll();
    });

    followChecker.barEl.querySelector('.js-open-modal').addEventListener('click', openFollowModal);
  }

  function syncFollowingChecker() {
    if (!isFollowingPage()) {
      if (followChecker.barEl || followChecker.records.size > 0) {
        teardownFollowChecker();
      }
      return;
    }

    if (followChecker.path !== location.pathname) {
      teardownFollowChecker();
      followChecker.path = location.pathname;
    }

    if (!followChecker.barEl) {
      followChecker.barEl = document.createElement('div');
      followChecker.barEl.className = 'xtag-follow-bar';
      document.body.appendChild(followChecker.barEl);
    }

    scanFollowingCells();
    persistFollowScanSnapshot();
    renderFollowBar();

    // 检查是否由右上角弹窗「一键扫描」触发，自动开启温和缓慢滚动
    const pendingAt = (state.followScan && state.followScan.pendingAutoScanAt) || 0;
    const triggeredByHash = location.hash.includes('xtag-autoscan=1');
    const triggeredByFlag = pendingAt > 0 && (Date.now() - pendingAt) < 15000;
    if ((triggeredByHash || triggeredByFlag) && !followChecker.autoScrollTimer) {
      if (triggeredByHash) {
        try {
          history.replaceState(null, '', location.pathname + location.search);
        } catch (_) {}
      }
      if (state.followScan && state.followScan.pendingAutoScanAt) {
        state.followScan = { ...state.followScan, pendingAutoScanAt: 0 };
        saveFollowScan(state.followScan);
      }
      showToast('已自动开始缓慢扫描，可随时点底部「停止滚动」');
      setTimeout(() => {
        if (isFollowingPage() && !followChecker.autoScrollTimer) {
          startFollowAutoScroll();
        }
      }, 900);
    }
  }

  let unfollowInProgressHandle = '';

  async function removeHandleFromFollowScan(handle) {
    if (!handle) return;
    const latest = await loadState();
    const latestScan = latest.followScan;
    if (!latestScan) return;
    const prevList = Array.isArray(latestScan.nonMutuals) ? latestScan.nonMutuals : [];
    const nextList = prevList.filter((r) => normalizeHandle(r.handle) !== handle);
    const removed = prevList.length !== nextList.length;
    state.followScan = {
      ...latestScan,
      nonMutuals: nextList,
      totalScanned: removed ? Math.max(0, (latestScan.totalScanned || 0) - 1) : (latestScan.totalScanned || 0),
      pendingUnfollow: null
    };
    await saveFollowScan(state.followScan);
  }

  async function checkPendingProfileUnfollow() {
    const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})(?:\/)?$/);
    if (!m || RESERVED_PATHS.has(m[1].toLowerCase())) return;
    const pageHandle = normalizeHandle(m[1]);

    const pending = state.followScan && state.followScan.pendingUnfollow;
    const matchedByFlag = Boolean(
      pending &&
      normalizeHandle(pending.handle) === pageHandle &&
      pending.at &&
      (Date.now() - pending.at) < 20000
    );
    const matchedByHash = location.hash.includes('xtag-unfollow=1');
    if (!matchedByFlag && !matchedByHash) return;
    if (unfollowInProgressHandle === pageHandle) return;
    unfollowInProgressHandle = pageHandle;

    if (matchedByHash) {
      try {
        history.replaceState(null, '', location.pathname + location.search);
      } catch (_) {}
    }
    if (state.followScan && state.followScan.pendingUnfollow) {
      state.followScan = { ...state.followScan, pendingUnfollow: null };
      await saveFollowScan(state.followScan);
    }

    const unfollowBtn = await waitForElement(() => {
      const primary = document.querySelector('main [data-testid="primaryColumn"]') || document;
      const candidates = primary.querySelectorAll('button[data-testid$="-unfollow"], [role="button"][data-testid$="-unfollow"]');
      for (const btn of candidates) {
        if (btn.closest('article, [data-testid="UserCell"]')) continue;
        const tid = btn.getAttribute('data-testid') || '';
        if (!/^\d+-unfollow$/.test(tid)) continue;
        const label = `${btn.getAttribute('aria-label') || ''} ${btn.textContent || ''}`.trim();
        if (/(订阅|Subscribe|Premium|超级关注)/i.test(label)) continue;
        if (/(正在关注|Following)/i.test(label)) {
          return btn;
        }
      }
      return null;
    }, 12000);

    const closeCurrentTab = () => {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id) {
          chrome.runtime.sendMessage({ type: 'XTAG_CLOSE_SELF_TAB' });
        }
      } catch (_) {}
    };

    if (!unfollowBtn) {
      showToast(`未找到 @${pageHandle} 的「正在关注」按钮（可能已取关）`);
      await removeHandleFromFollowScan(pageHandle);
      unfollowInProgressHandle = '';
      setTimeout(closeCurrentTab, 500);
      return;
    }

    unfollowBtn.click();
    const confirmBtn = await waitForElement(() => {
      const btn = document.querySelector('[data-testid="confirmationSheetConfirm"]');
      if (!btn) return null;
      const txt = (btn.textContent || '').trim();
      if (/(订阅|Subscribe|升级|Upgrade|Premium)/i.test(txt)) return null;
      if (/(取消关注|Unfollow)/i.test(txt)) return btn;
      return null;
    }, 5000);
    if (confirmBtn) {
      confirmBtn.click();
      await removeHandleFromFollowScan(pageHandle);
      showToast(`已取关 @${pageHandle}`);
      setTimeout(closeCurrentTab, 800);
    } else {
      showToast(`请点击弹窗确认取关 @${pageHandle}`);
    }
    unfollowInProgressHandle = '';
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
              const latest = await loadState();
              const latestPresets = Array.isArray(latest.presets) ? latest.presets : state.presets;
              const preset = latestPresets.find((p) => p.label === activeTagLabel);
              if (preset && preset.color !== selectedColor) {
                const updatedPresets = latestPresets.map((p) =>
                  p.label === activeTagLabel ? { ...p, color: selectedColor } : p
                );
                const ok = await savePresets(updatedPresets);
                if (ok) {
                  state.presets = updatedPresets;
                }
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
        // 自动沉淀到常用预设，方便下次一键选用（先合并最新存储避免覆盖其他标签页）
        const latest = await loadState();
        const latestPresets = Array.isArray(latest.presets) ? latest.presets : state.presets;
        if (!latestPresets.some((p) => p.label === label)) {
          const updatedPresets = [
            ...latestPresets,
            { id: 'preset_' + Date.now(), label, color: selectedColor }
          ];
          const ok = await savePresets(updatedPresets);
          if (ok) {
            state.presets = updatedPresets;
          } else {
            showToast('插件刚更新过，请先刷新当前 X 页面后再操作');
          }
        } else {
          state.presets = latestPresets;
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
          try {
            const latest = await loadState();
            const nextUsers = { ...(latest.users || {}) };
            delete nextUsers[handle];
            const ok = await saveUsers(nextUsers);
            if (!ok) {
              showToast('插件刚更新过，请先刷新当前 X 页面后再操作');
              return;
            }
            state.users = nextUsers;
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
        const latest = await loadState();
        const latestExisting = (latest.users && latest.users[handle]) || existing;
        const officialBlocked = markOfficialBlocked || Boolean(latestExisting && latestExisting.officialBlocked);

        if (pendingCustom && !selectedTags.some((t) => t.label === pendingCustom)) {
          selectedTags.push({ label: pendingCustom, color: selectedColor });
          const latestPresets = Array.isArray(latest.presets) ? latest.presets : state.presets;
          if (!latestPresets.some((p) => p.label === pendingCustom)) {
            const updatedPresets = [
              ...latestPresets,
              { id: 'preset_' + Date.now(), label: pendingCustom, color: selectedColor }
            ];
            if (await savePresets(updatedPresets)) {
              state.presets = updatedPresets;
            }
          }
        }

        const nextUsers = { ...(latest.users || {}) };
        if (selectedTags.length === 0 && !note && !blocked && !officialBlocked) {
          delete nextUsers[handle];
        } else {
          nextUsers[handle] = {
            handle,
            displayName: displayName || latestExisting.displayName || '@' + handle,
            tags: selectedTags,
            note,
            blocked,
            officialBlocked,
            updatedAt: Date.now()
          };
        }

        const ok = await saveUsers(nextUsers);
        if (!ok) {
          showToast('插件刚更新过，请先刷新当前 X 页面后再保存');
          return false;
        }
        state.users = nextUsers;
        return true;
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
        const prevBlocked = isLocalBlocked;
        isLocalBlocked = !isLocalBlocked;
        const draft = readDraft();
        if (isLocalBlocked) {
          closePopover();
          const ok = await persistDraft(draft, false);
          if (ok) {
            showToast(`已本地屏蔽 @${handle}`);
          } else {
            isLocalBlocked = prevBlocked;
          }
        } else {
          const ok = await persistDraft(draft, false);
          if (ok) {
            renderPopover();
            showToast(`已取消本地屏蔽 @${handle}`);
          } else {
            isLocalBlocked = prevBlocked;
          }
        }
        scheduleScan();
      });

      popover.querySelector('#xtag-official-block-btn').addEventListener('click', async () => {
        const lastAt = await getLastActionAt();
        const remainMs = ACTION_COOLDOWN_MS - (Date.now() - lastAt);
        if (remainMs > 0) {
          showToast(`为保护账号安全，请等待 ${Math.ceil(remainMs / 1000)} 秒后再操作`);
          return;
        }
        await markActionNow();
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
    // 监听来自 views-hook.js（MAIN world）旁路解析的 GraphQL 浏览量数据
    window.addEventListener('xtag-views-data', (e) => {
      const data = e && e.detail;
      if (!data || typeof data !== 'object') return;
      let changed = false;
      for (const [id, num] of Object.entries(data)) {
        if (typeof num === 'number' && viewsMap.get(id) !== num) {
          viewsMap.set(id, num);
          changed = true;
        }
      }
      if (changed) scheduleScan();
    });
    window.dispatchEvent(new CustomEvent('xtag-views-request-sync'));

    state = await loadState();
    scheduleScan();

    // 监听 X 动态加载 DOM（忽略插件自身注入节点的变更）
    const isOwnNode = (node) => {
      if (!node || node.nodeType !== 1) return false;
      const cls = node.className;
      if (typeof cls === 'string' && cls.includes('xtag-')) return true;
      return Boolean(node.closest && node.closest('.xtag-inline-wrap, .xtag-popover, .xtag-popover-backdrop, .xtag-follow-bar, .xtag-follow-modal, .xtag-follow-modal-backdrop'));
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
      const latest = await loadState();
      const nextUsers = { ...(latest.users || {}) };
      const user = nextUsers[handle];
      if (!user || !user.officialBlocked) return;

      if ((!user.tags || user.tags.length === 0) && !user.note && !user.blocked) {
        delete nextUsers[handle];
      } else {
        nextUsers[handle] = {
          ...user,
          officialBlocked: false,
          updatedAt: Date.now()
        };
      }
      const ok = await saveUsers(nextUsers);
      if (ok) {
        state.users = nextUsers;
      }
      scheduleScan();
    };

    let pendingUnblockHandle = null;
    document.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('button, [role="menuitem"]') : null;
      if (!target) return;
      if (target.closest('.xtag-popover, .xtag-follow-bar, .xtag-follow-modal')) return;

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
          ...raw,
          blockedTags: Array.isArray(raw.blockedTags) ? raw.blockedTags : [],
          showViews: raw.showViews !== false
        };
        scheduleScan();
      }
      if (changes[STORAGE_KEYS.POSTS]) {
        state.posts = changes[STORAGE_KEYS.POSTS].newValue || {};
        scanPage();
      }
      if (changes[STORAGE_KEYS.FOLLOW_SCAN]) {
        state.followScan = changes[STORAGE_KEYS.FOLLOW_SCAN].newValue || state.followScan;
        if (isFollowingPage()) {
          scanFollowingCells();
          renderFollowBar();
        }
      }
    });

    // 关闭右上角插件弹窗切回 X 页面时，主动拉取一次最新状态并重绘，确保星标与标签 100% 实时同步
    const refreshFromStorage = async () => {
      if (document.visibilityState === 'hidden') return;
      state = await loadState();
      scanPage();
    };
    window.addEventListener('focus', refreshFromStorage);
    document.addEventListener('visibilitychange', refreshFromStorage);
  }

  init();
})();

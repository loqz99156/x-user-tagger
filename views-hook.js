// 运行在页面 MAIN world（document_start）：仅被动旁路读取 X 自身发起的 GraphQL 响应中的 views.count
// 不修改任何请求、不发任何额外网络请求
(function () {
  if (window.__xtagViewsHookInstalled) return;
  window.__xtagViewsHookInstalled = true;

  function isGraphqlUrl(url) {
    return typeof url === 'string' && url.includes('/graphql/');
  }

  // 跳过与推文 ID / views 无关的庞大子树，避免遍历截断并大幅提速
  const SKIP_KEYS = new Set([
    'user_results',
    'entities',
    'extended_entities',
    'card',
    'clientEventInfo',
    'feedbackInfo',
    'socialContext',
    'quick_promote_eligibility',
    'edit_control',
    'unmention_data',
    'birdwatch_pivot',
    'grok_analysis_button',
    'note_tweet',
    'article'
  ]);

  function extractViewsFromJson(root) {
    const found = Object.create(null);
    let count = 0;
    const stack = [root];
    let steps = 0;
    const MAX_STEPS = 500000;

    while (stack.length > 0 && steps < MAX_STEPS) {
      steps++;
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
          const item = node[i];
          if (item && typeof item === 'object') stack.push(item);
        }
        continue;
      }

      // 匹配推文对象：{ rest_id: "12345...", views: { count: "6789" } } 或 legacy.id_str
      const tweetId =
        (typeof node.rest_id === 'string' && /^\d{5,}$/.test(node.rest_id))
          ? node.rest_id
          : (node.legacy && typeof node.legacy.id_str === 'string' && /^\d{5,}$/.test(node.legacy.id_str))
            ? node.legacy.id_str
            : '';

      if (
        tweetId &&
        node.views &&
        typeof node.views === 'object' &&
        node.views.count !== undefined &&
        node.views.count !== null
      ) {
        const num = Number(node.views.count);
        if (Number.isFinite(num) && num >= 0) {
          found[tweetId] = num;
          count++;
        }
      }

      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (SKIP_KEYS.has(k)) continue;
        const val = node[k];
        if (val && typeof val === 'object') {
          stack.push(val);
        }
      }
    }

    return count > 0 ? found : null;
  }

  const viewsCache = new Map();
  const MAX_CACHE_SIZE = 5000;

  function cacheViews(views) {
    for (const [id, num] of Object.entries(views)) {
      viewsCache.delete(id);
      viewsCache.set(id, num);
    }
    while (viewsCache.size > MAX_CACHE_SIZE) {
      const oldestKey = viewsCache.keys().next().value;
      if (oldestKey === undefined) break;
      viewsCache.delete(oldestKey);
    }
  }

  function emitViewsFromData(data) {
    const views = extractViewsFromJson(data);
    if (views) {
      cacheViews(views);
      window.dispatchEvent(new CustomEvent('xtag-views-data', { detail: views }));
    }
  }

  function emitViews(text) {
    if (!text || !text.includes('"views"')) return;
    try {
      emitViewsFromData(JSON.parse(text));
    } catch (_) {}
  }

  // 暴露纯解析函数供测试与调试使用
  window.__xtagExtractViewsFromJson = extractViewsFromJson;

  // content.js 就绪后主动请求一次历史缓存，确保首屏推文不漏数据
  window.addEventListener('xtag-views-request-sync', () => {
    if (viewsCache.size > 0) {
      window.dispatchEvent(new CustomEvent('xtag-views-data', { detail: Object.fromEntries(viewsCache) }));
    }
  });

  // 1. 旁路监听 window.fetch
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      const req = args[0];
      const url = typeof req === 'string'
        ? req
        : (req && typeof req.url === 'string' ? req.url : String(req || ''));
      const promise = origFetch.apply(this, args);
      if (isGraphqlUrl(url) && promise && typeof promise.then === 'function') {
        promise.then((res) => {
          try {
            if (res && res.ok && typeof res.clone === 'function') {
              res.clone().text().then(emitViews).catch(() => {});
            }
          } catch (_) {}
        }).catch(() => {});
      }
      return promise;
    };
  }

  // 2. 旁路监听 XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__xtagUrl = typeof url === 'string' ? url : String(url || '');
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (isGraphqlUrl(this.__xtagUrl)) {
      this.addEventListener('load', function () {
        try {
          if (this.status >= 200 && this.status < 300) {
            if (this.responseType === '' || this.responseType === 'text') {
              emitViews(this.responseText);
            } else if (this.responseType === 'json' && this.response && typeof this.response === 'object') {
              emitViewsFromData(this.response);
            }
          }
        } catch (_) {}
      });
    }
    return origSend.apply(this, args);
  };
})();

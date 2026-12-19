import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function createMockChromeStorage(initial = {}) {
  const store = { ...initial };
  const listeners = [];
  const chrome = {
    runtime: {
      id: 'test-ext-id',
      lastError: null,
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: () => {} }
    },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          const list = Array.isArray(keys) ? keys : Object.keys(store);
          for (const k of list) {
            if (k in store) out[k] = structuredClone(store[k]);
          }
          if (typeof cb === 'function') {
            cb(out);
            return;
          }
          return Promise.resolve(out);
        },
        set(obj, cb) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: store[k], newValue: structuredClone(v) };
            store[k] = structuredClone(v);
          }
          if (typeof cb === 'function') cb();
          for (const fn of listeners) fn(changes, 'local');
          return Promise.resolve();
        }
      },
      onChanged: {
        addListener(fn) {
          listeners.push(fn);
        }
      }
    }
  };
  return { chrome, store, listeners };
}

function loadShared(chrome) {
  const code = readRepoFile('shared.js');
  const sandbox = { window: {}, globalThis: {}, chrome };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'shared.js' });
  return sandbox.XTagShared;
}

test('manifest.json is valid MV3 and all referenced files exist', () => {
  const manifest = JSON.parse(readRepoFile('manifest.json'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal('author' in manifest, false, 'MV3 manifest must not contain string author key');
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(ROOT, manifest.action.default_popup)));

  const viewsScript = manifest.content_scripts.find((c) => c.js && c.js.includes('views-hook.js'));
  assert.ok(viewsScript, 'views-hook.js must be registered');
  assert.equal(viewsScript.world, 'MAIN');
  assert.equal(viewsScript.run_at, 'document_start');

  for (const cs of manifest.content_scripts) {
    for (const f of [...(cs.js || []), ...(cs.css || [])]) {
      assert.ok(fs.existsSync(path.join(ROOT, f)), `missing file: ${f}`);
    }
  }
});

test('shared.js: normalizeHandle, escapeHtml, hexToRgba', () => {
  const { chrome } = createMockChromeStorage();
  const shared = loadShared(chrome);

  assert.equal(shared.normalizeHandle('  @@Loqz99156 '), 'loqz99156');
  assert.equal(shared.normalizeHandle(''), '');
  assert.equal(shared.normalizeHandle(null), '');
  assert.equal(shared.escapeHtml('<script>"a&b\'</script>'), '&lt;script&gt;&quot;a&amp;b&#39;&lt;/script&gt;');
  assert.equal(shared.hexToRgba('#ef4444', 0.5), 'rgba(239, 68, 68, 0.5)');
  assert.equal(shared.hexToRgba('#fff', 1), 'rgba(255, 255, 255, 1)');
});

test('shared.js: loadState migrates legacy presets, deduplicates ignoredHandles, and syncs custom tags deterministically', async () => {
  const { chrome } = createMockChromeStorage({
    xtag_presets_v1: [
      { id: 'preset_watch', label: '待观察', color: '#64748b' },
      { id: 'preset_nonsense', label: '胡说八道博主', color: '#ef4444' },
      { id: 'preset_spam', label: '营销号/搬运', color: '#f59e0b' }
    ],
    xtag_users_v1: {
      alice: {
        handle: 'alice',
        tags: [{ label: 'AI大牛', color: '#3b82f6' }],
        blocked: false
      }
    },
    xtag_follow_scan_v1: {
      myHandle: 'me',
      ignoredHandles: ['@Bob', 'bob', '  CHARLIE ', '']
    }
  });
  const shared = loadShared(chrome);

  const state1 = await shared.loadState();
  const state2 = await shared.loadState();

  const labels = state1.presets.map((p) => p.label);
  assert.equal(labels.includes('待观察'), false);
  assert.equal(labels.includes('胡说八道'), true);
  assert.equal(labels.includes('营销号'), true);
  assert.equal(labels.includes('搬运'), true);
  assert.equal(labels.includes('AI大牛'), true);

  // Deterministic synced preset ID across repeated loadState() calls
  const synced1 = state1.presets.find((p) => p.label === 'AI大牛');
  const synced2 = state2.presets.find((p) => p.label === 'AI大牛');
  assert.equal(synced1.id, synced2.id);

  assert.deepEqual(Array.from(state1.followScan.ignoredHandles), ['bob', 'charlie']);
  assert.equal(state1.settings.showViews, true);
});

test('shared.js: save* returns false safely when extension context is invalidated', async () => {
  const { chrome } = createMockChromeStorage();
  const shared = loadShared(chrome);

  assert.equal(await shared.saveUsers({ a: { handle: 'a' } }), true);
  chrome.runtime.id = undefined; // simulate unpacked extension reload invalidation
  assert.equal(await shared.saveUsers({ a: { handle: 'a' } }), false);
  assert.equal(await shared.savePosts({ '1': { id: '1' } }), false);
  assert.equal(await shared.savePresets([]), false);
  assert.equal(await shared.saveSettings({ blockedTags: [] }), false);
  assert.equal(await shared.saveFollowScan({}), false);
});

test('views-hook.js: extracts views from GraphQL fetch/XHR payloads and syncs cache', async () => {
  const code = readRepoFile('views-hook.js');
  const dispatched = [];
  const listeners = new Map();

  class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const fakePayload = {
    data: {
      home: {
        home_timeline_urt: {
          instructions: [
            {
              entries: [
                {
                  content: {
                    itemContent: {
                      tweet_results: {
                        result: {
                          __typename: 'Tweet',
                          rest_id: '1900000000000000001',
                          views: { count: '12345', state: 'EnabledWithCount' },
                          user_results: { result: { rest_id: '999999', views: { count: '999' } } },
                          quoted_status_result: {
                            result: {
                              tweet: {
                                rest_id: '1900000000000000002',
                                views: { count: '888' }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              ]
            }
          ]
        }
      }
    }
  };

  class FakeXHR {
    constructor() {
      this._listeners = {};
      this.status = 200;
      this.responseType = '';
      this.responseText = '';
      this.response = null;
    }
    open(method, url) {
      this._url = url;
    }
    addEventListener(type, fn) {
      this._listeners[type] = this._listeners[type] || [];
      this._listeners[type].push(fn);
    }
    send() {
      for (const fn of this._listeners.load || []) fn.call(this);
    }
  }

  const sandbox = {
    window: null,
    CustomEvent: FakeCustomEvent,
    XMLHttpRequest: FakeXHR,
    fetch: async () => ({
      ok: true,
      clone() {
        return { text: async () => JSON.stringify(fakePayload) };
      }
    }),
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    dispatchEvent(ev) {
      dispatched.push(ev);
      const fn = listeners.get(ev.type);
      if (fn) fn(ev);
    }
  };
  sandbox.window = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'views-hook.js' });

  // 1. Direct parser check (including skipping user_results)
  const parsed = sandbox.__xtagExtractViewsFromJson(fakePayload);
  assert.equal(parsed['1900000000000000001'], 12345);
  assert.equal(parsed['1900000000000000002'], 888);
  assert.equal(parsed['999999'], undefined, 'must skip user_results subtree');

  // 2. Fetch hook on api.x.com/graphql/
  await sandbox.fetch('https://api.x.com/graphql/abc123/HomeTimeline');
  await new Promise((r) => setTimeout(r, 10));
  const dataEvents = dispatched.filter((e) => e.type === 'xtag-views-data');
  assert.ok(dataEvents.length >= 1);
  assert.equal(dataEvents[0].detail['1900000000000000001'], 12345);

  // 3. XHR hook with responseType === 'json'
  const xhr = new sandbox.XMLHttpRequest();
  xhr.responseType = 'json';
  xhr.response = {
    tweet: { rest_id: '1900000000000000003', views: { count: '4567' } }
  };
  xhr.open('GET', 'https://x.com/i/api/graphql/xyz/TweetDetail');
  xhr.send();
  const afterXhr = dispatched.filter((e) => e.type === 'xtag-views-data');
  assert.equal(afterXhr[afterXhr.length - 1].detail['1900000000000000003'], 4567);

  // 4. Request sync replays full cache
  dispatched.length = 0;
  sandbox.dispatchEvent(new FakeCustomEvent('xtag-views-request-sync'));
  const syncEvent = dispatched.find((e) => e.type === 'xtag-views-data');
  assert.ok(syncEvent);
  assert.equal(syncEvent.detail['1900000000000000001'], 12345);
  assert.equal(syncEvent.detail['1900000000000000003'], 4567);
});

test('background.js: closes unfollow tab and performs auto backup preserving showViews', async () => {
  const { chrome, store } = createMockChromeStorage({
    xtag_users_v1: { alice: { handle: 'alice', tags: [{ label: '优质博主', color: '#10b981' }] } },
    xtag_posts_v1: { '12345': { id: '12345', handle: 'alice', title: 'Test', fullText: 'Hello' } },
    xtag_presets_v1: [{ id: 'preset_quality', label: '优质博主', color: '#10b981' }],
    xtag_settings_v1: {
      blockedTags: ['胡说八道'],
      showViews: false,
      autoBackup: { enabled: true, frequency: 'daily', time: '09:00', overwrite: true, lastRunAt: 0 }
    },
    xtag_follow_scan_v1: { ignoredHandles: ['ignored_user'] }
  });

  const removedTabs = [];
  const downloads = [];
  const alarms = new Map();
  let onMessageHandler = null;

  chrome.tabs = {
    remove: async (id) => { removedTabs.push(id); }
  };
  chrome.downloads = {
    download: async (opts) => { downloads.push(opts); return 1; }
  };
  chrome.alarms = {
    clear: async (name) => { alarms.delete(name); },
    create: async (name, info) => { alarms.set(name, { name, scheduledTime: info.when }); },
    get: async (name) => alarms.get(name) || null,
    onAlarm: { addListener: () => {} }
  };
  chrome.runtime.onMessage = {
    addListener: (fn) => { onMessageHandler = fn; }
  };

  const sandbox = {
    chrome,
    TextEncoder,
    btoa: (bin) => Buffer.from(bin, 'binary').toString('base64')
  };
  vm.runInNewContext(readRepoFile('background.js'), sandbox, { filename: 'background.js' });

  // 1. Tab close message
  onMessageHandler({ type: 'XTAG_CLOSE_SELF_TAB' }, { tab: { id: 42 } }, () => {});
  assert.deepEqual(removedTabs, [42]);

  // 2. Manual auto-backup now
  const backupRes = await new Promise((resolve) => {
    const keepOpen = onMessageHandler({ type: 'XTAG_RUN_AUTO_BACKUP_NOW' }, {}, resolve);
    assert.equal(keepOpen, true);
  });
  assert.equal(backupRes.ok, true);
  assert.equal(backupRes.filename, 'x-user-tags-latest.json');
  assert.equal(downloads.length, 1);

  const b64 = downloads[0].url.split(',')[1];
  const exported = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  assert.equal(exported.users.alice.handle, 'alice');
  assert.equal(exported.posts['12345'].title, 'Test');
  assert.deepEqual(exported.ignoredNonMutuals, ['ignored_user']);
  assert.equal(store.xtag_settings_v1.showViews, false, 'showViews must be preserved after auto backup');
  assert.ok(store.xtag_settings_v1.autoBackup.lastRunAt > 0);
});

test('codebase invariants: durable data-xtag-hidden, stale views cleanup, reposter blocking, popup import refresh', () => {
  const contentJs = readRepoFile('content.js');
  const contentCss = readRepoFile('content.css');
  const popupJs = readRepoFile('popup.js');
  const userscript = readRepoFile('userscript/x-user-tagger.user.js');

  assert.match(contentCss, /article\[data-testid="tweet"\]\[data-xtag-hidden="1"\]/);
  assert.match(contentJs, /setAttribute\('data-xtag-hidden', '1'\)/);
  assert.match(userscript, /setAttribute\('data-xtag-hidden', '1'\)/);
  assert.match(contentJs, /extractReposterHandle/);
  assert.match(contentJs, /existingSlot\.remove\(\)/);
  assert.match(contentJs, /target\.closest\('\.xtag-popover, \.xtag-follow-bar, \.xtag-follow-modal'\)/);
  assert.match(popupJs, /renderFollowTab\(\);[\s\S]*?renderOfficialTab\(\);/);
});

test('cli/xtag.mjs: stats and posts --list work on backup fixture', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xtag-test-'));
  const fixturePath = path.join(tmpDir, 'x-user-tags-test.json');
  fs.writeFileSync(fixturePath, JSON.stringify({
    version: 1,
    users: {
      dotey: { handle: 'dotey', displayName: '宝玉', tags: [{ label: '优质博主', color: '#10b981' }] }
    },
    posts: {
      '1999999999999999999': {
        id: '1999999999999999999',
        handle: 'dotey',
        displayName: '宝玉',
        url: 'https://x.com/dotey/status/1999999999999999999',
        title: 'AI 工程实践笔记',
        text: 'AI 工程实践笔记正文',
        fullText: 'AI 工程实践笔记正文完整内容',
        savedAt: Date.now()
      }
    }
  }));

  try {
    const statsOut = execFileSync(process.execPath, [path.join(ROOT, 'cli/xtag.mjs'), 'stats', '--file', fixturePath, '--json'], { encoding: 'utf8' });
    const stats = JSON.parse(statsOut);
    assert.equal(stats.totalUsers, 1);
    assert.equal(stats.totalStarredPosts, 1);

    const postsOut = execFileSync(process.execPath, [path.join(ROOT, 'cli/xtag.mjs'), 'posts', '--list', '--file', fixturePath, '--json'], { encoding: 'utf8' });
    const parsedPosts = JSON.parse(postsOut);
    assert.equal(parsedPosts.posts.length, 1);
    assert.equal(parsedPosts.posts[0].title, 'AI 工程实践笔记');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

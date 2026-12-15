#!/usr/bin/env node
/**
 * xtag - AI-friendly zero-dependency CLI for X User Tagger JSON exports.
 *
 * Usage:
 *   xtag posts [--since 7d] [--tag 干货输出] [--author handle] [--limit 50] [--group-by-author] [--json]
 *   xtag users [--tag 优质博主] [--blocked] [--official-blocked] [--with-notes] [--limit 50] [--json]
 *   xtag search <query> [--json]
 *   xtag stats [--json]
 *
 * Global options:
 *   -f, --file <path>   Path to exported JSON file (or set XTAG_DATA_FILE).
 *                       Defaults to the newest x-user-tags-*.json in ./, ~/.x-user-tagger/, ~/Downloads/, ~/Desktop/.
 *   --json              Output structured JSON (recommended for AI agents).
 *   -h, --help          Show help.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function normalizeHandle(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '--json') {
      flags.json = true;
    } else if (arg === '--blocked') {
      flags.blocked = true;
    } else if (arg === '--official-blocked') {
      flags.officialBlocked = true;
    } else if (arg === '--with-notes') {
      flags.withNotes = true;
    } else if (arg === '--group-by-author') {
      flags.groupByAuthor = true;
    } else if (arg === '-f' || arg === '--file') {
      flags.file = argv[++i];
    } else if (arg.startsWith('--file=')) {
      flags.file = arg.slice('--file='.length);
    } else if (arg === '--since') {
      flags.since = argv[++i];
    } else if (arg.startsWith('--since=')) {
      flags.since = arg.slice('--since='.length);
    } else if (arg === '--tag') {
      flags.tag = argv[++i];
    } else if (arg.startsWith('--tag=')) {
      flags.tag = arg.slice('--tag='.length);
    } else if (arg === '--author') {
      flags.author = argv[++i];
    } else if (arg.startsWith('--author=')) {
      flags.author = arg.slice('--author='.length);
    } else if (arg === '--limit') {
      flags.limit = Number(argv[++i]);
    } else if (arg.startsWith('--limit=')) {
      flags.limit = Number(arg.slice('--limit='.length));
    } else if (!arg.startsWith('-')) {
      positionals.push(arg);
    }
  }
  return { command: positionals[0] || 'help', rest: positionals.slice(1), flags };
}

function parseSinceMs(raw) {
  if (!raw) return 0;
  const s = String(raw).trim().toLowerCase();
  const rel = s.match(/^(\d+)([hdwm])$/);
  if (rel) {
    const n = Number(rel[1]);
    const unit = rel[2];
    const mult = unit === 'h' ? 3600e3
      : unit === 'd' ? 86400e3
      : unit === 'w' ? 7 * 86400e3
      : 30 * 86400e3;
    return Date.now() - n * mult;
  }
  const ts = Date.parse(raw);
  if (!Number.isNaN(ts)) return ts;
  throw new Error(`Invalid --since value: "${raw}". Use e.g. 7d, 24h, 2w, or YYYY-MM-DD.`);
}

function discoverBackupFile(explicitPath) {
  const candidate = explicitPath || process.env.XTAG_DATA_FILE;
  if (candidate) {
    const resolved = path.resolve(candidate.replace(/^~(?=\/|$)/, os.homedir()));
    if (!fs.existsSync(resolved)) {
      throw new Error(`Backup file not found: ${resolved}`);
    }
    return resolved;
  }

  const home = os.homedir();
  const searchDirs = [
    process.cwd(),
    path.join(home, '.x-user-tagger'),
    path.join(home, 'Downloads'),
    path.join(home, 'Desktop')
  ];

  const found = [];
  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch (_) {
      continue;
    }
    for (const name of entries) {
      if (!/^x-user-tags.*\.json$/i.test(name) && name !== 'data.json') continue;
      if (name === 'data.json' && dir !== path.join(home, '.x-user-tagger')) continue;
      const full = path.join(dir, name);
      try {
        const stat = fs.statSync(full);
        if (stat.isFile()) {
          found.push({ path: full, mtimeMs: stat.mtimeMs });
        }
      } catch (_) {}
    }
  }

  if (found.length === 0) {
    throw new Error(
      'No X User Tagger backup JSON found. Export a backup from the extension ("备份 -> 导出 JSON 备份文件") ' +
      'or pass --file <path> / set XTAG_DATA_FILE.'
    );
  }

  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return found[0].path;
}

function loadBackup(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object') {
    throw new Error(`Invalid JSON structure in ${filePath}`);
  }
  const users = data.users && typeof data.users === 'object' ? data.users : {};
  const posts = data.posts && typeof data.posts === 'object' ? data.posts : {};
  const presets = Array.isArray(data.presets) ? data.presets : [];
  const blockedTags = Array.isArray(data.settings?.blockedTags) ? data.settings.blockedTags : [];
  const ignoredNonMutuals = Array.isArray(data.ignoredNonMutuals) ? data.ignoredNonMutuals : [];
  return {
    filePath,
    exportedAt: data.exportedAt || null,
    users,
    posts,
    presets,
    blockedTags,
    ignoredNonMutuals
  };
}

function formatDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function enrichPosts(backup) {
  return Object.values(backup.posts)
    .filter((p) => p && p.id && p.handle)
    .map((p) => {
      const handle = normalizeHandle(p.handle);
      const user = backup.users[handle];
      const authorTags = Array.isArray(user?.tags) ? user.tags.map((t) => t.label) : [];
      return {
        id: String(p.id),
        url: p.url || `https://x.com/${handle}/status/${p.id}`,
        handle,
        displayName: user?.displayName || p.displayName || '@' + handle,
        authorTags,
        authorNote: user?.note || '',
        text: p.text || '',
        savedAt: Number(p.savedAt) || 0,
        savedAtIso: p.savedAt ? new Date(p.savedAt).toISOString() : null
      };
    })
    .sort((a, b) => b.savedAt - a.savedAt);
}

function enrichUsers(backup) {
  const blockedSet = new Set(backup.blockedTags);
  const postCounts = new Map();
  Object.values(backup.posts).forEach((p) => {
    const h = normalizeHandle(p?.handle);
    if (h) postCounts.set(h, (postCounts.get(h) || 0) + 1);
  });

  return Object.entries(backup.users)
    .map(([key, u]) => {
      const handle = normalizeHandle(u?.handle || key);
      const tags = Array.isArray(u?.tags) ? u.tags.map((t) => t.label) : [];
      const blockedByTag = tags.some((l) => blockedSet.has(l));
      return {
        handle,
        url: `https://x.com/${handle}`,
        displayName: u?.displayName || '@' + handle,
        tags,
        note: u?.note || '',
        blocked: Boolean(u?.blocked),
        blockedByTag,
        officialBlocked: Boolean(u?.officialBlocked),
        starredPostsCount: postCounts.get(handle) || 0,
        updatedAt: Number(u?.updatedAt) || 0,
        updatedAtIso: u?.updatedAt ? new Date(u.updatedAt).toISOString() : null
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function cmdPosts(backup, flags) {
  let posts = enrichPosts(backup);
  const sinceMs = parseSinceMs(flags.since);
  if (sinceMs > 0) {
    posts = posts.filter((p) => p.savedAt >= sinceMs);
  }
  if (flags.tag) {
    const tq = flags.tag.trim().toLowerCase();
    posts = posts.filter((p) => p.authorTags.some((l) => l.toLowerCase().includes(tq)));
  }
  if (flags.author) {
    const aq = normalizeHandle(flags.author);
    posts = posts.filter((p) => p.handle.includes(aq));
  }
  if (Number.isFinite(flags.limit) && flags.limit > 0) {
    posts = posts.slice(0, flags.limit);
  }

  if (flags.json) {
    console.log(JSON.stringify({
      sourceFile: backup.filePath,
      exportedAt: backup.exportedAt,
      count: posts.length,
      posts
    }, null, 2));
    return;
  }

  if (posts.length === 0) {
    console.log('No starred posts matched the current filters.');
    return;
  }

  console.log(`# Starred X Posts (${posts.length})\n`);
  if (flags.groupByAuthor) {
    const groups = new Map();
    for (const p of posts) {
      if (!groups.has(p.handle)) groups.set(p.handle, []);
      groups.get(p.handle).push(p);
    }
    for (const [handle, list] of groups.entries()) {
      const first = list[0];
      const tagStr = first.authorTags.length ? ` [${first.authorTags.join(', ')}]` : '';
      console.log(`## ${first.displayName} (@${handle})${tagStr} — ${list.length} post(s)\n`);
      for (const p of list) {
        console.log(`- **${formatDate(p.savedAt)}**: ${p.text.replace(/\s+/g, ' ')}`);
        console.log(`  ${p.url}`);
      }
      console.log('');
    }
  } else {
    for (const p of posts) {
      const tagStr = p.authorTags.length ? ` [${p.authorTags.join(', ')}]` : '';
      console.log(`- **${p.displayName}** (@${p.handle})${tagStr} · ${formatDate(p.savedAt)}`);
      console.log(`  ${p.text.replace(/\s+/g, ' ')}`);
      console.log(`  ${p.url}\n`);
    }
  }
}

function cmdUsers(backup, flags) {
  let users = enrichUsers(backup);
  if (flags.tag) {
    const tq = flags.tag.trim().toLowerCase();
    users = users.filter((u) => u.tags.some((l) => l.toLowerCase().includes(tq)));
  }
  if (flags.blocked) {
    users = users.filter((u) => u.blocked || u.blockedByTag);
  }
  if (flags.officialBlocked) {
    users = users.filter((u) => u.officialBlocked);
  }
  if (flags.withNotes) {
    users = users.filter((u) => Boolean(u.note));
  }
  if (Number.isFinite(flags.limit) && flags.limit > 0) {
    users = users.slice(0, flags.limit);
  }

  if (flags.json) {
    console.log(JSON.stringify({
      sourceFile: backup.filePath,
      exportedAt: backup.exportedAt,
      count: users.length,
      users
    }, null, 2));
    return;
  }

  if (users.length === 0) {
    console.log('No users matched the current filters.');
    return;
  }

  console.log(`# Tagged X Users (${users.length})\n`);
  for (const u of users) {
    const tagStr = u.tags.length ? ` [${u.tags.join(', ')}]` : '';
    const statusParts = [];
    if (u.officialBlocked) statusParts.push('官方已拉黑');
    else if (u.blocked || u.blockedByTag) statusParts.push('已屏蔽');
    if (u.starredPostsCount > 0) statusParts.push(`★ ${u.starredPostsCount}篇`);
    const meta = statusParts.length ? ` (${statusParts.join(' · ')})` : '';
    console.log(`- **${u.displayName}** (@${u.handle})${tagStr}${meta} — ${u.url}`);
    if (u.note) console.log(`  备注: ${u.note}`);
  }
}

function cmdSearch(backup, query, flags) {
  const q = String(query || '').trim().toLowerCase().replace(/^@/, '');
  if (!q) {
    throw new Error('Please provide a search keyword: xtag search <keyword>');
  }

  const users = enrichUsers(backup).filter((u) =>
    u.handle.includes(q) ||
    u.displayName.toLowerCase().includes(q) ||
    u.note.toLowerCase().includes(q) ||
    u.tags.some((l) => l.toLowerCase().includes(q))
  );

  const posts = enrichPosts(backup).filter((p) =>
    p.handle.includes(q) ||
    p.displayName.toLowerCase().includes(q) ||
    p.text.toLowerCase().includes(q) ||
    p.authorTags.some((l) => l.toLowerCase().includes(q))
  );

  if (flags.json) {
    console.log(JSON.stringify({
      sourceFile: backup.filePath,
      exportedAt: backup.exportedAt,
      query,
      usersCount: users.length,
      postsCount: posts.length,
      users,
      posts
    }, null, 2));
    return;
  }

  console.log(`# Search Results for "${query}"\n`);
  console.log(`## Matching Users (${users.length})`);
  if (users.length === 0) {
    console.log('- (none)');
  } else {
    for (const u of users) {
      const tagStr = u.tags.length ? ` [${u.tags.join(', ')}]` : '';
      console.log(`- **${u.displayName}** (@${u.handle})${tagStr} — ${u.url}`);
      if (u.note) console.log(`  备注: ${u.note}`);
    }
  }

  console.log(`\n## Matching Starred Posts (${posts.length})`);
  if (posts.length === 0) {
    console.log('- (none)');
  } else {
    for (const p of posts) {
      const tagStr = p.authorTags.length ? ` [${p.authorTags.join(', ')}]` : '';
      console.log(`- **${p.displayName}** (@${p.handle})${tagStr} · ${formatDate(p.savedAt)}`);
      console.log(`  ${p.text.replace(/\s+/g, ' ')}`);
      console.log(`  ${p.url}`);
    }
  }
}

function cmdStats(backup, flags) {
  const users = enrichUsers(backup);
  const posts = enrichPosts(backup);
  const tagCounts = {};
  for (const u of users) {
    for (const l of u.tags) {
      tagCounts[l] = (tagCounts[l] || 0) + 1;
    }
  }

  const summary = {
    sourceFile: backup.filePath,
    exportedAt: backup.exportedAt,
    totalUsers: users.length,
    totalStarredPosts: posts.length,
    localBlockedUsers: users.filter((u) => u.blocked || u.blockedByTag).length,
    officialBlockedUsers: users.filter((u) => u.officialBlocked).length,
    blockedTags: backup.blockedTags,
    ignoredNonMutuals: backup.ignoredNonMutuals.length,
    tagCounts
  };

  if (flags.json) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  console.log('# X User Tagger Stats\n');
  console.log(`- Source file: \`${summary.sourceFile}\``);
  if (summary.exportedAt) console.log(`- Exported at: ${summary.exportedAt}`);
  console.log(`- Tagged / tracked users: ${summary.totalUsers}`);
  console.log(`- Starred posts: ${summary.totalStarredPosts}`);
  console.log(`- Locally blocked users: ${summary.localBlockedUsers}`);
  console.log(`- Officially blocked users: ${summary.officialBlockedUsers}`);
  if (summary.blockedTags.length) console.log(`- Blocked tags: ${summary.blockedTags.join(', ')}`);
  console.log('\n## Tag Breakdown');
  const entries = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    console.log('- (no tags yet)');
  } else {
    for (const [label, count] of entries) {
      console.log(`- ${label}: ${count}`);
    }
  }
}

function printHelp() {
  console.log(`xtag - AI-friendly CLI for X User Tagger

Commands:
  xtag posts   [--since 7d|24h|2w|YYYY-MM-DD] [--tag <label>] [--author <handle>] [--limit N] [--group-by-author] [--json]
  xtag users   [--tag <label>] [--blocked] [--official-blocked] [--with-notes] [--limit N] [--json]
  xtag search  <keyword> [--json]
  xtag stats   [--json]

Global options:
  -f, --file <path>   Path to exported JSON backup (or set XTAG_DATA_FILE).
                      Auto-discovers the newest x-user-tags-*.json in ./, ~/.x-user-tagger/, ~/Downloads/, ~/Desktop/.
  --json              Structured JSON output for AI agents & scripts.
  -h, --help          Show this help.
`);
}

function main() {
  const { command, rest, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || command === 'help') {
    printHelp();
    return;
  }

  try {
    const filePath = discoverBackupFile(flags.file);
    const backup = loadBackup(filePath);

    if (command === 'posts') {
      cmdPosts(backup, flags);
    } else if (command === 'users') {
      cmdUsers(backup, flags);
    } else if (command === 'search') {
      cmdSearch(backup, rest.join(' '), flags);
    } else if (command === 'stats') {
      cmdStats(backup, flags);
    } else {
      throw new Error(`Unknown command: "${command}". Run "xtag --help" for usage.`);
    }
  } catch (err) {
    if (flags.json) {
      console.error(JSON.stringify({ error: err.message }));
    } else {
      console.error(`Error: ${err.message}`);
    }
    process.exit(1);
  }
}

main();

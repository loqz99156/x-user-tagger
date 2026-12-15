# X User Tagger

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![X](https://img.shields.io/badge/X-@Loqz99156-000000.svg?logo=x)](https://x.com/Loqz99156)

**English** | [简体中文](./README.zh-CN.md)

A lightweight, local-first browser extension (Manifest V3) for **X (Twitter)** with zero dependencies and no build step required. Tag and evaluate accounts as you browse, add personal notes, and filter out low-quality accounts by user or by tag so you can spot great creators at a glance.

## Features

- **Instant Recognition on X**: Displays color-coded tags right next to each tweet's timestamp (keyed by `@handle`, so tags persist even if a user changes their display name).
- **12-Color Palette & Notes**: Supports multiple tags per account, custom tags, live recoloring of any selected tag with a 12-color palette, and hoverable personal notes.
- **Per-User & Per-Tag Local Blocking**:
  - Block a specific user directly from the in-page tag popover, or enable global blocking for any tag in the extension popup (**Tag Management**).
  - Completely hides blocked accounts' tweets, replies, and user recommendation cells locally.
- **One-Click Official X Block**: Manually trigger X's native Block action right from the popover (uses X's native UI menu only—no bulk automation, no private API calls). Officially blocked accounts are tracked in a dedicated **Official Blocked** tab and automatically sync when you unblock them on X.
- **Star & Revisit Posts from Tagged Authors**: Tweets and X Articles by tagged authors show a star button (`☆` / `★`) before their tags (and inside the tag popover). Starred posts are grouped under collapsible author cards in the **Posts** (`文章`) tab and can be filtered by author tag or searched anytime.
- **Mutual Follow Checker (with Blue-V Filter)**: On your X `/following` page, passively detects accounts that don't follow you back (zero private API calls, never auto-unfollows). Filter by **All / Blue-V only / Non-Blue-V only**, optionally hide mutuals directly on the page, and review non-mutuals alongside your existing tags in the popup's **Mutuals (`互关`)** tab.
- **Unified Popup & JSON Backup**: Search and filter tagged accounts, revoke individual tags with one click (`×`), and export/import your data (including starred posts) as JSON anytime.

## Installation (Chrome / Edge / Arc / Brave)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/loqz99156/x-user-tagger.git
   ```
2. Open your browser's extensions page:
   - Chrome / Arc / Brave: `chrome://extensions/`
   - Edge: `edge://extensions/`
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select this repository folder.
5. Refresh `https://x.com` and click `+ 标签` next to any tweet timestamp to start tagging.

## Mobile & Universal Userscript (iPhone / Android / Desktop)

Want to use **X User Tagger** on your phone (or Safari / Firefox)? Install the single-file universal userscript [`userscript/x-user-tagger.user.js`](./userscript/x-user-tagger.user.js) — it shares the exact same features and JSON backup format with the Chrome extension!

- **Direct Install Link**: [`x-user-tagger.user.js`](https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js)

### iPhone / iPad (Safari)
1. Install the free Safari extension **Userscripts** (or **Stay**) from the App Store.
2. Open iPhone **Settings → Safari → Extensions** and enable **Userscripts** (allow access to `x.com` / `twitter.com`).
3. Download [`x-user-tagger.user.js`](https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js) into the folder configured in **Userscripts** (or import via URL in **Stay**).
4. Open `https://x.com` in Safari — tap `+ 标签` on any post, or tap the floating **🏷️** button at the bottom-right to open the management panel.

### Android (Firefox / Edge / Kiwi)
1. Install **Tampermonkey** or **Violentmonkey** in Firefox / Edge / Kiwi Browser.
2. Open the [direct install link](https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js) and confirm installation.
3. Visit `https://x.com` in the browser — tap `+ 标签` on any post, or tap the floating **🏷️** button at the bottom-right to manage tags, starred posts, and backups.

### Sync Between Desktop & Phone
- Open **Backup (`备份`)** on Desktop → **Export JSON**, send the file to your phone (AirDrop / iCloud / chat), then tap **🏷️ → Backup (`备份`) → Import JSON** on your phone (and vice versa).

## Usage

1. **Tag a User**: While browsing X, click the `+ 标签` button right next to any tweet's timestamp (or on a user's profile) to open the tagging popover.
2. **Customize Tags & Colors**: Pick one or more preset tags, or type a new custom tag. To change a tag's color, select the tag first and then click any swatch in the 12-color palette.
3. **Add Notes**: Write an optional note explaining why you tagged the user—hovering over their tag badge on X will display the note.
4. **Block Users Locally or Officially**:
   - **Local block (per user)**: Check **Block this user** in the popover to hide all of their tweets and replies.
   - **Local block (by tag)**: Click the extension icon in the browser toolbar → **Tag Management** (`标签管理`), and toggle **Block** on any tag.
   - **Official X Block**: Click **X Official Block** in the popover to trigger X's native block flow in one click. View and manage these accounts in the **Official Blocked** (`官方拉黑`) tab; unblocking them on X automatically updates the list.
5. **Bookmark Notable Posts**: On any tweet by a tagged author, click the `☆` button next to their tag badge to save that post. Open the **Posts** (`文章`) tab in the popup to filter saved posts by author tag or search keywords, and click any snippet to jump straight back to the original post.
6. **Check Non-Mutual Follows**: Open the popup → **Mutuals (`互关`)** tab → click **Go to Following (`去关注页扫描 ↗`)**. Scroll down (or click **Slow Scan**) to collect non-mutual accounts; filter by **Blue-V / Non-Blue-V**, view their existing tags so you don't accidentally unfollow favorite creators, and manually open their profiles to decide whether to unfollow.
7. **Manage, Revoke & Backup**: Open the extension popup to search or filter tagged users, click `×` on any tag pill to revoke a single tag, or go to **Backup** (`备份`) to export/import a JSON backup file.

## Privacy & Safety

- All tags, notes, and blocking rules are stored locally in `chrome.storage.local`. Nothing is sent to third-party servers.
- Never alters X's native feed ranking and never performs background or bulk automated actions.

## AI-Friendly CLI & Agent Skill

Want an AI agent (Antigravity, Claude Code, Codex, or a scheduled digest script) to periodically read your starred posts, summarize takeaways, or search your notes? Use the built-in zero-dependency CLI [`cli/xtag.mjs`](./cli/xtag.mjs) and companion skill [`skills/x-user-tagger/SKILL.md`](./skills/x-user-tagger/SKILL.md):

```bash
# Optional: link globally as `xtag` (or run directly with `node cli/xtag.mjs ...`)
npm link

# List all starred posts with index numbers & titles, then download only the ones you pick
xtag posts --list
xtag fetch --pick 1,3 --out-dir ./starred-posts

# Read starred posts with full body text (Markdown, --json for AI, or export standalone .md files)
xtag posts --since 7d --group-by-author
xtag posts --since 7d --tag 干货输出 --json
xtag posts --since 7d --out-dir ./starred-posts

# Fetch full untruncated text online (including X Articles & "Show more" posts)
xtag fetch --since 7d --out-dir ./starred-posts
xtag fetch --since 7d --json

# List tagged users / search across notes and starred posts / overview stats
xtag users --tag 优质博主 --json
xtag search "AI" --json
xtag stats
```

- **Auto-discovery & Scheduled Auto-Backup**: Enable **Scheduled Auto-Download** in the extension's **Backup (`备份`)** tab (daily / every 3 days / weekly at your chosen time, overwriting `x-user-tags-latest.json` in Downloads by default). `xtag` automatically reads the newest `x-user-tags-*.json` in `./`, `~/.x-user-tagger/`, `~/Downloads/`, or `~/Desktop/` (override with `--file <path>` or `XTAG_DATA_FILE`).
- **Agent Skill**: Copy `skills/x-user-tagger` into `~/.agents/skills/x-user-tagger` so AI agents can automatically discover and invoke `xtag` when you ask for a weekly X reading digest.

## Author

- X (Twitter): [@Loqz99156](https://x.com/Loqz99156)

## License

Released under the [MIT License](./LICENSE).

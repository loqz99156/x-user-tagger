# X User Tagger

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![X](https://img.shields.io/badge/X-@Loqz99156-000000.svg?logo=x)](https://x.com/Loqz99156)

**English** | [简体中文](./README.zh-CN.md)

A lightweight, local-first browser extension (Manifest V3) for **X (Twitter)** with zero dependencies and no build step required. Tag and evaluate accounts as you browse, add personal notes, and filter out low-quality accounts by user or by tag so you can spot great creators at a glance.

## Features

- **Instant Recognition on X**: Displays color-coded tags right next to each tweet's timestamp (keyed by `@handle`, so tags persist even if a user changes their display name). Popover auto-closes on Save or when the tweet scrolls out of view.
- **12-Color Palette & Notes**: Supports multiple tags per account, custom tags, live recoloring of any selected tag with a 12-color palette, and hoverable personal notes.
- **Per-User & Per-Tag Local Blocking**:
  - Click the **Local Block** button directly in the in-page tag popover, or toggle **Block** for any tag in **Tag Management (`标签管理`)**.
  - Completely hides blocked accounts' tweets, replies, and user recommendation cells locally—without notifying the user or breaking mutual follows.
- **One-Click Official X Block**: Manually trigger X's native Block action right from the popover (uses X's native UI menu with a 2-second safety cooldown—no bulk automation, no private API calls). Officially blocked accounts are tracked in a dedicated **Official Blocked (`官方拉黑`)** tab and automatically sync when you unblock them on X.
- **Star & Revisit Full Posts / X Articles**: Tweets and X Articles by tagged authors show a star button (`☆` / `★`) after their tags (and inside the tag popover), saving the **full body text (`fullText`)** and an **auto-extracted title**. In the **Posts (`文章`)** tab, starred posts are grouped under collapsible author cards that display each author's latest starred article title right on the card header.
- **Mutual Follow Scanner (with Blue-V Filter)**: Open **Mutual Scan (`互关扫描`)** and click **One-Click Scan (`一键扫描`)** to gently scan your `/following` page (zero private API calls). Filter non-mutuals by **All / Blue-V only / Non-Blue-V only**, view your existing tags, **Ignore (`忽略`)** creators you want to keep (persisted across rescans), or manually **Unfollow (`取关`)** one-by-one in a silent background tab that auto-closes (with a 2-second safety cooldown and Blue-V Subscribe guard).
- **Restore Timeline View Counts**: Passively reads `views.count` from X's own GraphQL responses (`world: "MAIN"`, zero extra requests) and restores native-styled view counts in the tweet action bar whenever X hides them on timeline/list pages (toggleable in **Backup (`备份`) → Page Display**).
- **Fixed-Size Popup, Pinned Filters & Scheduled Auto-Backup**: Fixed `420×540` popup with pinned search/filter bars while scrolling, one-click single-tag revoke (`×`), manual JSON export/import, and **Scheduled Auto-Download Backup** (daily / every 3 days / weekly, overwriting `x-user-tags-latest.json` by default).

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
   - **Local block (per user)**: Click **Local Block (`本地屏蔽该博主`)** in the popover to hide all of their tweets and replies locally.
   - **Local block (by tag)**: Click the extension icon in the browser toolbar → **Tag Management (`标签管理`)**, and toggle **Block** on any tag.
   - **Official X Block**: Click **X Official Block (`X 官方拉黑`)** in the popover to trigger X's native block flow (with a 2-second safety cooldown). View and manage these accounts in the **Official Blocked (`官方拉黑`)** tab; unblocking them on X automatically updates the list.
5. **Bookmark Notable Posts & X Articles**: On any tweet or X Article by a tagged author, click the `☆` button after their tag badge (or inside the popover) to save its title and full body text. Open the **Posts (`文章`)** tab to scan titles directly on collapsed author cards, expand to read previews, filter by author tag, or click any title to open the original post.
6. **Scan Non-Mutual Follows**: Open the popup → **Mutual Scan (`互关扫描`)** tab → click **One-Click Scan (`一键扫描`)**. Filter by **All / Blue-V / Non-Blue-V**, click **Ignore (`忽略`)** to permanently hide creators you want to keep following, or click **Unfollow (`取关`)** to silently unfollow in a background tab that closes automatically (2-second safety cooldown).
7. **Manage, Revoke & Auto-Backup**: Open the extension popup to search or filter tagged users (with pinned top filters), click `×` on any tag pill to revoke a single tag, or go to **Backup (`备份`)** to enable **Scheduled Auto-Download** or manually export/import JSON.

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
- **Agent Skill**: Copy `skills/x-user-tagger` into `~/.agents/skills/x-user-tagger`. Then simply ask your AI in natural language:
  - *"List all my starred X articles"* → AI runs `xtag posts --list --json` and shows a numbered index.
  - *"Download #1 and #3 to `~/Desktop/x-notes`"* → AI runs `xtag fetch --pick 1,3 --out-dir ~/Desktop/x-notes` and saves full Markdown files.

## Author

- X (Twitter): [@Loqz99156](https://x.com/Loqz99156)

## License

Released under the [MIT License](./LICENSE).

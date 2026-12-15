---
name: x-user-tagger
description: List, filter, selectively download as Markdown, and summarize starred X (Twitter) posts/articles, tagged authors, and notes from the X User Tagger browser extension. Use whenever the user asks how many starred X posts they have, wants to pick specific starred articles to download to a folder, wants a weekly X reading digest, or wants to search tagged X creators and notes.
---

# X User Tagger Skill

Use the zero-dependency `xtag` CLI (`cli/xtag.mjs`, or `xtag` after `npm link`) to query and download starred posts from the user's local X User Tagger JSON backup (`x-user-tags-*.json`).

## Locating the Data File

- By default, `xtag` automatically discovers the newest `x-user-tags-*.json` in `./`, `~/.x-user-tagger/`, `~/Downloads/`, or `~/Desktop/`.
- Override with `--file <path>` or `XTAG_DATA_FILE`.
- If no backup file exists (or `exportedAt` is stale), remind the user to click **「备份 → 手动导出 JSON」** (or enable **定时自动下载**) in the extension popup.

## Interactive Workflow: Browse & Selectively Download Starred Articles

When the user asks to see their starred articles and download selected ones to a chosen directory:

1. **Step 1 — List numbered index first**:
   ```bash
   xtag posts --list --json
   ```
   (Add `--since 7d`, `--tag <label>`, or `--author <handle>` if the user specifies filters.)
   Present a clean numbered table/list showing `index`, `title`, `displayName (@handle)`, `authorTags`, and `savedAt`, along with the total count.
2. **Step 2 — Ask which articles & where to save** (unless the user already specified both).
3. **Step 3 — Fetch full text & download selected posts to the target directory**:
   ```bash
   xtag fetch --pick 1,3 --out-dir <target_dir> --json
   ```
   (Use the exact same `--since` / `--tag` / `--author` filters if `--pick` indices came from a filtered list, or pass `--ids <id1,id2>` directly for unambiguous selection!)
   Report the exact saved `.md` file paths with clickable links.

## Other Useful Commands

- **Weekly digest / full text reading**:
  ```bash
  xtag fetch --since 7d --json
  ```
- **List tagged or blocked accounts**:
  ```bash
  xtag users --tag 优质博主 --json
  ```
- **Search across users, notes, and starred posts**:
  ```bash
  xtag search "AI" --json
  ```
- **Stats overview**:
  ```bash
  xtag stats --json
  ```

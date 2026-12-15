---
name: x-user-tagger
description: Read, filter, search, and summarize starred X (Twitter) posts, tagged authors, and personal notes exported by the X User Tagger browser extension. Use whenever the user asks to review their starred X articles/posts, generate a weekly X reading digest, list tagged X creators (e.g., 优质博主 / 干货输出), or search their X notes.
---

# X User Tagger Skill

Use the zero-dependency `xtag` CLI (`cli/xtag.mjs`) to query the user's local X User Tagger JSON backup (`x-user-tags-*.json`).

## Locating the CLI & Data File

- If `xtag` is installed globally (via `npm link`), run `xtag ...`.
- Otherwise, run `node <repo_path>/cli/xtag.mjs ...`.
- By default, `xtag` automatically picks the most recently modified `x-user-tags-*.json` in `./`, `~/.x-user-tagger/`, `~/Downloads/`, or `~/Desktop/`.
- Override with `--file <path>` or environment variable `XTAG_DATA_FILE`.

## Core Commands (Always prefer `--json` when summarizing or analyzing)

1. **Read starred posts with full body text (great for periodic digests / weekly reviews)**:
   ```bash
   xtag posts --since 7d --json
   xtag posts --tag 干货输出 --since 30d --json
   xtag posts --since 7d --out-dir ./starred-notes
   ```
2. **Fetch full untruncated text online (for posts collapsed behind "Show more" or X Articles)**:
   ```bash
   xtag fetch --since 7d --json
   xtag fetch --since 7d --out-dir ./starred-notes
   ```
3. **List tagged or blocked X accounts**:
   ```bash
   xtag users --tag 优质博主 --json
   xtag users --with-notes --json
   xtag users --blocked --json
   ```
4. **Full-text search across authors, notes, and starred posts**:
   ```bash
   xtag search "AI" --json
   ```
5. **Overview statistics**:
   ```bash
   xtag stats --json
   ```

## Recommended Workflow for Periodic Reading Digests

1. Run `xtag posts --since 7d --json` (or the timeframe the user requested).
2. If the CLI reports that no backup file is found (or if `exportedAt` is older than expected), remind the user to click **「备份 → 导出 JSON 备份文件」** in the X User Tagger extension popup (default downloads to `~/Downloads/`).
3. Group the returned posts by author tag or topic, summarize key takeaways, and include clickable links (`url`) back to each original X post so the user can revisit them easily.

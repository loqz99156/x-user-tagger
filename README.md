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
  - Choose between **Collapse into a compact bar** (with a one-click "Peek" button) or **Hide completely**, covering timeline tweets, replies, and user recommendation cells.
- **One-Click Official X Block**: Manually trigger X's native Block action right from the popover (uses X's native UI menu only—no bulk automation, no private API calls). Officially blocked accounts are tracked in a dedicated **Official Blocked** tab and automatically sync when you unblock them on X.
- **Unified Popup & JSON Backup**: Search and filter tagged accounts, revoke individual tags with one click (`×`), and export/import your data as JSON anytime.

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

## Privacy & Safety

- All tags, notes, and blocking rules are stored locally in `chrome.storage.local`. Nothing is sent to third-party servers.
- Never alters X's native feed ranking and never performs background or bulk automated actions.

## Author

- X (Twitter): [@Loqz99156](https://x.com/Loqz99156)

## License

Released under the [MIT License](./LICENSE).

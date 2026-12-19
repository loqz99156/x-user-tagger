# X 博主评价与标签助手 (X User Tagger)

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![X](https://img.shields.io/badge/X-@Loqz99156-000000.svg?logo=x)](https://x.com/Loqz99156)

[English](./README.md) | **简体中文**

一款专为 **X (Twitter)** 打造的轻量本地浏览器插件（Manifest V3），无需后端、零构建依赖，开箱即用。帮你给刷到的博主贴上评价标签、写备注，并支持按博主或按标签一键屏蔽，刷推一眼识别优质博主与低质账号。

## 主要功能

- **刷推即时识别**：基于 `@用户名`（即使对方改昵称也不丢标签）在推文时间右侧统一展示彩色评价标签，内置「优质博主」「干货输出」「胡说八道」「营销号」「搬运」「情绪输出」等预设；保存后或将推文滚出可视区时弹窗自动关闭。
- **12 色自由定制 & 备注**：支持多标签、自定义新标签，选中标签后可直接点 12 色色板实时改色；支持填写评价备注，鼠标悬停标签即可查看。
- **按博主 / 按标签本地屏蔽**：
  - 可在评价弹窗中直接点 **「本地屏蔽该博主」** 按钮，或在右上角面板的 **「标签管理」** 中对某个标签开启全局屏蔽。
  - 开启后直接彻底隐藏该博主在时间线、回复与推荐用户列表中的内容（纯本地生效，对方无感，也不会破坏互关）。
- **X 官方拉黑快捷联动**：弹窗内提供手动单次触发的 **「X 官方拉黑」** 按钮（走原生菜单并内置 2 秒安全冷却，不批量自动执行、不调用私有接口），并在 **「官方拉黑」** 独立页签集中记录；在 X 页面取消官方拉黑时自动同步更新。
- **星标收藏完整正文 & 标题预览**：已打标签博主的推文与 X 长文标签右侧（及弹窗内）提供星标按钮（`☆` / `★`），自动提取标题并保存**完整正文（`fullText`）**。在 **「文章」** 页签中按博主折叠分组，折叠卡片外层直接显示最新一篇星标文章标题，无需逐个点开即可快速定位。
- **互关扫描（蓝V 筛选 + 静默取关 + 忽略名单）**：在 **「互关扫描」** 页签点击 **「一键扫描」**，自动打开你的 `/following` 关注页温和缓慢扫描（零私有接口）。支持 **全部未互关 / 仅蓝V / 仅非蓝V** 筛选并联动展示已有标签；每行提供 **「取关」**（后台静默完成原生取关后自动关闭临时标签页，内置 2 秒安全冷却与蓝V防误点订阅保护）和 **「忽略」**（永久隐藏不想取关的大佬，重扫不再出现）。
- **时间线恢复显示帖子浏览量**：通过 `world: "MAIN"` 脚本被动读取页面自身 GraphQL 响应里的 `views.count`（零额外网络请求），在时间线与列表页按 X 原生样式恢复显示浏览量，悬停可看精确数字（可在「备份」页签随时开关）。
- **固定尺寸面板 & 定时自动下载备份**：固定 `420×540` 弹窗并锁定顶部搜索与标签筛选栏，支持单个标签一键 `×` 撤销、手动导出/导入 JSON，以及 **定时自动下载备份**（每天 / 每 3 天 / 每周按设定时间自动覆盖 `x-user-tags-latest.json`）。

## 安装方式（Chrome / Edge / Arc / Brave）

1. 下载或克隆本仓库到本地：
   ```bash
   git clone https://github.com/loqz99156/x-user-tagger.git
   ```
2. 打开浏览器扩展程序页面：
   - Chrome / Arc / Brave：`chrome://extensions/`
   - Edge：`edge://extensions/`
3. 开启右上角 **开发者模式**（Developer mode）。
4. 点击 **加载已解压的扩展程序**（Load unpacked），选择本项目目录。
5. 刷新 `https://x.com` 即可使用。

## 手机端 & 跨平台油猴脚本版（iPhone / Android / 电脑通用）

想在手机（或 Safari / Firefox）上刷网页版 `x.com` 时同样使用标签、收藏文章与屏蔽功能？直接安装本仓库内置的单文件通用油猴脚本 [`userscript/x-user-tagger.user.js`](./userscript/x-user-tagger.user.js) 即可，功能与 Chrome 插件版完全一致，且 **JSON 备份数据 100% 互通**！

- **脚本直链地址**：[`x-user-tagger.user.js`](https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js)

### iPhone / iPad（Safari）安装与操作
1. 在 App Store 搜索并安装免费开源的 Safari 扩展 **Userscripts**（或 **Stay**）。
2. 打开 iPhone **设置 → Safari 浏览器 → 扩展**，开启 **Userscripts** 并允许其访问 `x.com` / `twitter.com`（或允许所有网站）。
3. 下载 [`x-user-tagger.user.js`](https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js) 并放进 Userscripts 指定的文件夹（如果用 **Stay**，直接点 `+` → 粘贴上面的脚本直链即可一键导入）。
4. 用 Safari 打开 `https://x.com`：
   - 点推文时间右侧的 `+ 标签` / 彩色标签 / `☆` 即可打标或收藏文章。
   - 点屏幕右下角悬浮的 **🏷️ 圆形按钮** 即可打开完整管理面板（已标记 / 文章 / 官方拉黑 / 标签管理 / 备份）。

### Android（Firefox / Edge / Kiwi）安装与操作
1. 在 Android 端使用 **Firefox**、**Edge** 或 **Kiwi 浏览器**，在扩展商店安装 **Tampermonkey（油猴）** 或 **Violentmonkey（暴力猴）**。
2. 在浏览器中直接打开[脚本直链地址](https://raw.githubusercontent.com/loqz99156/x-user-tagger/main/userscript/x-user-tagger.user.js)，按提示点击 **安装**。
3. 打开 `https://x.com` 即可使用，点右下角 **🏷️** 悬浮按钮打开管理面板。

### 电脑与手机数据互通
- 在电脑 Chrome 插件的 **「备份」** 页点击导出 JSON 文件，通过隔空投送 / 微信文件传输 / 网盘发到手机；在手机点 **🏷️ → 「备份」 → 导入 JSON** 即可秒同步所有标签、文章和屏蔽规则（反向同步也一样）。

## 使用方法

1. **给博主贴标签**：在 X 刷推时，点击任意推文时间右侧的 `+ 标签` 按钮（或已显示的彩色标签），即可打开评价弹窗。
2. **自定义标签与改色**：可多选预设标签，或在输入框里新建自定义标签；选中任意标签后，直接点击下方 12 色色块即可实时修改该标签颜色。
3. **写评价备注**：在备注框记录原因，保存后鼠标悬停在推文旁的标签上就能直接查看备注内容。
4. **屏蔽博主（本地屏蔽 / X 官方拉黑）**：
   - **本地按人屏蔽**：在弹窗中点击 **「本地屏蔽该博主」** 按钮，立刻保存所选标签并彻底隐藏 TA 的全部推文与回复。
   - **本地按标签屏蔽**：点击浏览器右上角插件图标 → **「标签管理」**，开启对应标签右侧的 **「屏蔽」** 开关即可。
   - **X 官方拉黑**：在弹窗中点击 **「X 官方拉黑 @xxx」**，会自动触发 X 原生拉黑流程（内置 2 秒安全冷却），并记录在插件面板的 **「官方拉黑」** 独立页签中；后续在 X 上取消拉黑时会自动同步更新。
5. **星标收藏想回看的文章**：刷到已打标签博主的精彩推文/长文时，点击标签右侧的 `☆`（或弹窗内的「☆ 标记这篇文章」）即可保存标题与完整正文；在右上角面板切换到 **「文章」** 页签，折叠卡片外层即可直接扫标题，支持按博主标签筛选或搜索，点标题直达原贴。
6. **扫描未互关博主**：打开右上角插件面板 → 切换到 **「互关扫描」** 页签 → 点击 **「一键扫描」**，自动打开关注页缓慢扫描；在列表中按 **全部未互关 / 仅蓝V / 仅非蓝V** 筛选，结合已有标签点 **「忽略」**（永久不再出现）或 **「取关」**（后台静默取关并自动关闭临时页，2 秒安全冷却）。
7. **统一查看、撤销与定时备份**：点击浏览器右上角插件图标，搜索栏与筛选栏固定在顶部不动，点标签上的 `×` 可单独撤销某个标签；在 **「备份」** 页签可开启 **定时自动下载**，或随时手动导出 / 导入 JSON 备份文件。

## 隐私与安全说明

- 所有标签、备注与屏蔽规则均保存在本地浏览器的 `chrome.storage.local`，不上传任何第三方服务器。
- 不干预 X 原生信息流排序，不进行后台批量自动化操作。

## AI 友好 CLI 与 Agent Skill

想定期让 AI（Antigravity、Claude Code、Codex 或定时任务）读取你打星标的文章、整理本周干货周报或检索博主备注？仓库内置了零依赖 Node.js 命令行工具 [`cli/xtag.mjs`](./cli/xtag.mjs) 与配套技能说明 [`skills/x-user-tagger/SKILL.md`](./skills/x-user-tagger/SKILL.md)：

```bash
# 可选：全局注册为 xtag 命令（也可直接用 node cli/xtag.mjs ... 运行）
npm link

# 先编号列出所有星标文章和标题，再按序号精准下载指定几篇到目标目录
xtag posts --list
xtag fetch --pick 1,3 --out-dir ./starred-posts

# 读取最近 7 天打星标文章的完整正文（Markdown / --json / 导出独立 .md 文件）
xtag posts --since 7d --group-by-author
xtag posts --since 7d --tag 干货输出 --json
xtag posts --since 7d --out-dir ./starred-posts

# 在线拉取完整未截断正文（补全时间线上被折叠的「显示更多」帖子与 X 长文全文）
xtag fetch --since 7d --out-dir ./starred-posts
xtag fetch --since 7d --json

# 查某类标签博主 / 全文搜索博主与星标文章 / 统计总览
xtag users --tag 优质博主 --json
xtag search "AI" --json
xtag stats
```

- **定时自动下载 + 自动发现**：在插件的 **「备份」** 页签可开启 **「定时自动下载备份」**（支持每天 / 每 3 天 / 每周按指定时间自动静默更新 `~/Downloads/x-user-tags-latest.json`，默认覆盖不堆积旧文件）。`xtag` 会自动读取 `./`、`~/.x-user-tagger/`、`~/Downloads/`、`~/Desktop/` 中最新一份 `x-user-tags-*.json`（也支持 `--file <路径>` 或环境变量 `XTAG_DATA_FILE` 指定）。
- **接入 AI Agent Skill**：把 `skills/x-user-tagger` 复制到 `~/.agents/skills/x-user-tagger`，之后直接用自然语言对 AI 说：
  - 「列出我 X 上有哪些星标文章」→ AI 自动调用 `xtag posts --list --json` 给你编号清单。
  - 「把第 1、3 篇下载到 `~/Desktop/x-notes`」→ AI 自动调用 `xtag fetch --pick 1,3 --out-dir ~/Desktop/x-notes` 抓取完整正文并保存为独立 `.md` 文件。

## 作者

- X (Twitter): [@Loqz99156](https://x.com/Loqz99156)

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。

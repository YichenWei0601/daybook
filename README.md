# Daybook · 日常

一个给自己写 daily 日志的完整系统，现在是**英文界面、极简编排（paper / ink / cobalt）**风格：

- **网站**：纯静态的日志站点（Writing / Archive / Tags / About / 搜索 / RSS / sitemap / 404），由 `content/` 里的 Markdown 生成，推送后由 GitHub Actions 自动发布到 GitHub Pages。
- **桌面 App**：macOS 写作工具「Daybook」。左边写 Markdown，右边实时预览；自动保存；粘贴或拖入图片自动入库；一键 **Publish** 完成 `git add / commit / push`，并打开本地预览服务器。
- **本地预览**：`npm run dev:site` 启动动态预览（草稿可见、改文件自动刷新）；App 顶栏的 **Local preview** 也能随时在浏览器里打开当前日志。

> 界面文案、站点默认配置和示例日志都是英文；你写中文日志也完全没问题，渲染、搜索、字数和阅读时长都兼容中文。
>
> 仓库里带了 5 篇英文示例日志（2026-11-30 ~ 2026-12-21）和一篇 About 页，用来展示排版与功能。今天（2026-12-22）故意留空，打开 App 点 **Write today's entry** 就是你的第一篇。

---

## 1. 快速开始

环境要求：macOS、Node.js ≥ 20、Git。首次使用需要联网下载依赖。

```bash
npm install
```

如果 npm 11 跳过了 Electron 的安装脚本，运行一次下面的命令补齐运行时（`dev:app` / `dist:app` 也会自动检查）：

```bash
npm run setup:electron
```

### 打开本地网站预览

```bash
npm run dev:site
```

浏览器访问 <http://127.0.0.1:4321>。服务器会按请求实时渲染 `content/`，保存任意 `.md` 文件后页面自动刷新；本地模式下草稿也会显示，右下角有 “Local preview · drafts visible” 提示。端口被占用时会自动尝试 4322、4323…

### 打开桌面 App（开发模式）

```bash
npm run dev:app
```

支持界面热更新。需要先设置好 Git 身份和 GitHub 仓库才能发布，见下一节。

### 直接使用已打包的 App

已构建好的应用位于：

```
desktop/release/mac-arm64/Daybook.app
```

把它拖进「应用程序」文件夹即可使用。这个包使用 ad-hoc 签名，只适合在本机运行；第一次打开如果系统提示「无法验证开发者」，在访达里右键 → 打开。重新打包见第 6 节。

App 默认打开 `~/Documents/daily`（也就是本项目所在的默认位置）。如果找不到，会显示欢迎页让你选择日志文件夹。

---

## 2. 发布到 GitHub Pages

### 2.1 新建仓库

在 GitHub 上新建一个**空**仓库（免费版 GitHub Pages 要求公开仓库）：

- **不要**勾选 Add README、.gitignore 或 License，否则首次推送会因为远程已有提交而被拒绝。
- 站点地址会按仓库名推导：仓库名是 `你的用户名.github.io` 时是 `https://你的用户名.github.io/`，其他仓库名是 `https://你的用户名.github.io/仓库名/`。
- 设置里有 “Create an empty repository” 快捷链接，会自动带上仓库名。

### 2.2 在 App 里填写 Git 设置

打开 App → 左下角齿轮（或 `⌘,`）→ **Settings → Publishing to GitHub**：

| 字段 | 说明 |
| --- | --- |
| Commit name | 写进本仓库 `.git/config` 的 `user.name`，显示在提交记录里 |
| Commit email | 写进 `.git/config` 的 `user.email`（建议用 GitHub 账号邮箱） |
| GitHub repository URL | 例如 `https://github.com/你的用户名/daybook.git` 或 `git@github.com:你的用户名/daybook.git` |

点 **Save publishing settings**。这些信息只写入本仓库的 `.git/config`，不会写入任何会提交的文件。

### 2.3 点 Publish

点顶栏的 **Publish**（`⌘⇧U`）：

1. 先保存当前日志。
2. **首次发布**：仓库还没有任何提交，App 会 `git add -A` 整个项目、创建 `main` 分支、提交（`Journal: initialize Daybook site and entries`）并推送。
3. **之后每次发布**：只把 `content/` 下的改动加入提交（日志、图片、`site.json`、`about.md`），提交信息类似 `Journal: update 2026-12-22`。
4. 推送成功后，GitHub Actions 自动运行 `.github/workflows/deploy.yml`：安装依赖、`npm run build:site`、发布到 GitHub Pages。App 会提示 “Published to GitHub — Pages is updating”，并出现 Open live site 按钮。
5. 第一次部署通常需要 1–3 分钟，之后每次推送都会重新构建。可以在仓库的 **Actions** 页查看进度，在 **Settings → Pages** 确认 Source 是 **GitHub Actions**（工作流里的 `configure-pages` 会尝试自动开启；如果所在账号或组织不允许，请手动把 Source 切到 GitHub Actions 再重新运行工作流）。

### 2.4 关于 Git 登录凭据

App 直接调用本机的 `git` 命令完成推送（禁用交互式提示）。它不保存你的密码或 Token，而是沿用系统里已经配置好的 Git 凭据：

- 推荐配置 SSH key：`ssh-keygen -t ed25519 -C "你的邮箱"`，把 `~/.ssh/id_ed25519.pub` 加到 GitHub → Settings → SSH and GPG keys；仓库地址用 `git@github.com:用户名/仓库名.git`。
- 或者用 HTTPS 地址并提前配置好凭据助手（macOS 可用 `git credential-osxkeychain`，配合 GitHub Personal Access Token）。

如果推送失败，App 会弹出 “Publishing didn’t finish” 和 Git 原始输出（例如认证失败或网络错误），修正后可以重试。

### 2.5 遇到远程有更新的提交

如果同一个仓库在别处（比如 GitHub 网页、另一台电脑）先有了新提交，直接推送会被拒绝。App 会提示远程有新提交，点弹窗里的 **Pull and publish again**：App 会执行 `git pull --rebase --autostash origin main`，把本地提交变基到远程之后重新推送。

---

## 3. 用 App 写日志

### 工作区

- **左侧栏**：品牌标题、写/打开今天按钮、搜索框（Search entries）、按月份分组的日志列表（草稿带 Draft 小标）、底部 Git 状态与 Settings 入口。
- **Write today's entry / Open today's entry**：`⌘N` 创建或打开 `content/posts/YYYY-MM-DD.md`。
- **顶栏**：日期与保存状态（点击即保存，`⌘S`）、视图切换（Split / Write / Preview）、Local preview（`⌘⇧P`）、Publish（`⌘⇧U`）、线上站点图标（配置好仓库后出现）。
- **日志信息区**：标题（Title…）、Weather、Mood、Place、标签（回车或逗号确认），以及 Public / Draft 开关。草稿只保存在本地和仓库里，不会出现在公开网站上；本地预览里仍可看到。
- **编辑器**：CodeMirror 6，Markdown 语法高亮、格式工具栏、粘贴或拖入图片自动保存到 `content/images/YYYY/MM/` 并插入图片引用。
- **预览**：与网站使用同一套 Markdown 渲染和排版样式（包含目录、代码复制、高亮、提示框等）。

### 自动保存

输入后约 450ms 自动保存；切换文章、窗口失焦/隐藏、关闭窗口前都会先落盘。`⌘S` 可手动立即保存。关闭窗口时 App 会等待保存完成再退出。

### 快捷键

| 快捷键 | 作用 |
| --- | --- |
| `⌘N` | 写/打开今天的日志 |
| `⌘S` | 立即保存 |
| `⌘⇧U` | Publish（提交并推送到 GitHub） |
| `⌘⇧P` | 在浏览器打开本地预览 |
| `⌘,` | 打开 Settings |
| `⌘B` / `⌘I` | 加粗 / 斜体 |
| `⌘K` | 插入链接 |
| `⌘⇧X` | 删除线 |

其他格式（Heading、Highlight、Quote、Inline code、Code block、Bullet/Numbered/Task list、Divider、Insert image）在编辑器上方的工具栏里；菜单栏的 View 菜单可以切换三种视图和缩放。

### 日志文件格式

每篇日志是 `content/posts/<文件名>.md`，文件名就是网址里的路径（例如 `2026-12-22.md` → `/posts/2026-12-22/`）。开头是 YAML frontmatter：

```markdown
---
title: A Pot of Soup Before the Solstice
date: 2026-12-21
tags: [Life, Kitchen]
mood: Relaxed
weather: Clear
location: Home
draft: false
---

正文从这里开始……
```

- `title`、`date` 必填，其余可选；`draft: true` 表示草稿；还可以写任意自定义字段（`cover` 等）或直接手写/修改文件。
- 点击 **Write today's entry** 生成的模板正文是三个二级标题：`What happened today`、`A thought or two`、`For tomorrow`，可按自己的习惯修改 `core/src/content.js` 里的 `DAILY_TEMPLATE_BODY`。
- 也可以直接用任意编辑器或文件管理器在 `content/posts/` 里新建 `YYYY-MM-DD.md`（例如补写前几天的日志），重新打开 App 后会出现在列表里。

### 删除日志

日志信息区右侧的垃圾桶按钮会把文件移到废纸篓（不会 `rm` 永久删除），然后自动打开相邻的一篇。

### 站点设置

Settings 弹窗里的 **Site details** 会保存到 `content/site.json`：Site title、Author、Subtitle、Short description、Footer text。其他设置项（`lang`、`repoUrl`）可直接编辑这个文件。页脚和首页的 GitHub 链接来自 `repoUrl`，部署到 GitHub Pages 时由工作流自动注入仓库地址。**Journal folder** 区域可以查看当前文件夹、在访达中显示或更换文件夹。

---

## 4. 支持的 Markdown

基于 `markdown-it`，支持 CommonMark + GFM 常用扩展：

- 标题（自动锚点与文章目录 On this page）、段落、强调、加粗、删除线、链接、图片、分隔线、引用
- **高亮**：`==重点==`
- **任务清单**：`- [ ] 待办` / `- [x] 已完成`
- **表格**（窄屏可横向滚动）
- **脚注**：正文 `[^1]`，文末 `[^1]: 说明`
- **提示框**：`> [!NOTE]`、`> [!TIP]`、`> [!IMPORTANT]`、`> [!WARNING]`、`> [!CAUTION]`，标题显示为 Note / Tip / Important / Warning / Caution
- **代码块**（highlight.js 高亮 + Copy 按钮）与行内代码
- 图片：`![说明](/images/2026/12/photo.jpg)`，`/images/...` 对应 `content/images/...`；在 App 里粘贴或拖入图片会自动命名并保存到这里
- 站内根路径链接（如 `[Archive](/archive/)`、`[RSS](/rss.xml)`）在部署到项目子路径时会自动加上前缀；不要手写 `/仓库名/...` 前缀

---

## 5. 内容目录与清理示例

```
content/
├── site.json          # 站点配置（默认标题 Daybook、副标题 Notes on ordinary days.）
├── about.md           # About 页
├── posts/             # 日志，每天一个 YYYY-MM-DD.md
│   ├── 2026-11-30.md  # November: Wrapping Up in the Cold
│   ├── 2026-12-12.md  # Resetting the Desk
│   ├── 2026-12-18.md  # A Year of Journaling in Markdown（展示提示框、表格、代码块、任务、脚注）
│   ├── 2026-12-20.md  # Giving the Weekend Back to Myself
│   └── 2026-12-21.md  # A Pot of Soup Before the Solstice
└── images/            # 日志图片（粘贴/拖入时自动保存到这里）
```

示例日志可以保留作参考，也可以在 App 里逐篇删除（Move to Trash），或者直接用编辑器删掉 `content/posts/` 里的文件（保留该目录）。公开站点的排序按 `date` 倒序；草稿不进列表、RSS、搜索索引和 sitemap。

---

## 6. 构建与打包

```bash
# 生成可部署的静态网站到 site/dist（跳过草稿）
npm run build:site

# 预览 site/dist
npm run preview:site            # http://127.0.0.1:4173
```

构建时可用环境变量：

| 变量 | 作用 |
| --- | --- |
| `BASE_PATH` | 站点子路径，默认 `/`；GitHub Pages 项目站点类似 `/daily/` |
| `SITE_ORIGIN` | 站点源，例如 `https://用户名.github.io`，用于 canonical、RSS、sitemap |
| `SITE_REPO_URL` | 仓库链接，显示在网站页脚和首页 |
| `DAILY_CONTENT_DIR` | 使用其他内容目录 |
| `PORT` | `dev:site` / `preview:site` 的端口 |

```bash
# 构建并打包 macOS 应用（输出到 desktop/release/mac-arm64/Daybook.app）
npm run dist:app

# 同时生成 DMG 安装镜像
npm run dist:app:dmg
```

打包配置在 `desktop/electron-builder.yml`：当前只配置了 macOS arm64 的 `dir` 目标，使用 ad-hoc 签名（`identity: "-"`）。如果要分发给别人，需要换成自己的 Apple Developer ID 并做公证。图标源文件在 `desktop/build/`（纸白底、Charter 衬线 D 和钴蓝句点），可用 `scripts/generate-icon.py` 重新生成，再执行：

```bash
iconutil -c icns desktop/build/icon.iconset -o desktop/build/icon.icns
```

---

## 7. 设计说明

- **配色**：纸白 `#fbfbf9`、墨黑 `#111110`、细分隔线 `#e5e5df`，唯一强调色是钴蓝 `#1f3fd6`（链接、选中态、阅读进度、按钮悬停）；深色模式为 `#0e0e0d` 底配暖白字。
- **字体**：标题与界面使用 Helvetica Neue 系无衬线（紧字距大标题），正文使用 Charter 衬线，日期、标签与辅助信息使用等宽字体。
- **首页**：左侧对齐的大标题 + 一条 hairline 分隔 + 描述与入口，下方是按日期排列的日志列表（衬线大号日期数字）和右侧 Tags / Subscribe / Colophon 栏。
- **文章页**：单栏 720px 正文，左侧宽屏时显示 sticky 目录，窄屏显示可折叠目录；无卡片阴影、无高亮色块，仅用细线和大留白区分层级。
- **桌面 App**：与网站共用 tokens 和 `.prose` 排版；侧栏为浅灰纸面，按钮和 Publish 为墨黑（悬停钴蓝），设置与错误弹窗为白底细线大圆角。

---

## 8. 项目结构

```
.
├── content/                 # 你的日志与站点配置（上传时只提交这部分）
├── core/                    # @daily/core：共享核心
│   └── src/
│       ├── content.js       # frontmatter 解析 / 日志读写 / 标签
│       ├── dates.js         # 纯 ESM 英文日期工具（网站与渲染进程共用）
│       ├── markdown.js      # Markdown 渲染（callout、锚点、表格、代码高亮等）
│       ├── site.js          # 网站模板与全部页面渲染
│       ├── server.js        # 本地动态预览服务器（SSE 自动刷新）
│       ├── site.css / markdown.css / tokens.css / site-client.js
│       └── generated-assets.js  # 构建脚本生成的内联资源（勿手改）
├── site/                    # 静态站点构建、开发预览、静态预览脚本
├── desktop/                 # Electron + React + CodeMirror 6 桌面应用
│   ├── electron/            # 主进程、preload、Git 集成（git.ts）
│   ├── src/                 # 界面（App.tsx、编辑器、侧栏、设置弹窗等）
│   ├── shared/types.ts      # 主进程与界面共享的类型
│   ├── scripts/             # 主进程打包与开发启动脚本
│   ├── build/               # 应用图标
│   └── electron-builder.yml
├── scripts/                 # 图标生成、Electron 运行时检查
├── tests/                   # 单元测试与端到端测试
└── .github/workflows/deploy.yml  # GitHub Pages 自动部署
```

修改了 `core/src/*.css` 或 `site-client.js` 后要运行 `npm run assets`（`npm test`、`build:site`、`dev:app`、`dist:app` 都会自动执行），把资源内嵌进 `generated-assets.js`。

---

## 9. 测试

```bash
# 单元测试：日期、frontmatter、Markdown、路由、RSS、预览服务器、子路径构建
npm test

# 桌面 App 端到端测试：临时目录 + 本地 bare 仓库，不联网
npm run build:app && node tests/e2e-app.mjs

# 网站浏览器测试：用 Electron 当 Chromium，覆盖桌面/移动端布局与交互
node tests/site-browser.mjs
```

端到端测试覆盖：自动保存与元信息、实时预览、格式工具栏、粘贴图片、搜索、视图切换、切换文章前落盘、本地预览、设置校验、首次全量推送、后续只提交 `content/`、非快进时 `pull --rebase` 恢复、站点信息、线上站点按钮、删除到废纸篓。

---

## 10. 已知限制与说明

- **界面为英文**：站点导航、App 菜单与按钮、默认模板均为英文；示例日志已翻成英文。日志正文写中文不受影响。
- **没有连接真实 GitHub 做线上验证**：开发环境没有配置 GitHub 账号和远程仓库，一键发布、首次/后续提交、冲突恢复都是用本地 bare 仓库离线验证的；`.github/workflows/deploy.yml` 也没有在真实的 GitHub Actions 中运行过。第一次真实推送后请看一眼 Actions 日志和 Pages 设置。
- **仅 macOS arm64 打包**：App 的 `electron-builder.yml` 只配置了 `mac arm64 dir`。其他平台需要自行调整配置；网站部分不依赖平台。
- **App 依赖本机 `git` 命令**，并且必须有网络和可用的 Git 凭据才能发布。
- **GitHub Pages 免费版要求公开仓库**（私有仓库需要付费方案）。
- 首次发布会把整个项目（示例日志、源码、工作流）都提交进仓库；如果你只想公开 `content/`，可以另行调整 `.gitignore` 或仓库结构，但 GitHub Actions 需要仓库里有工作流、`core/`、`site/` 等源码才能构建站点。
- Pages 部署完成后线上地址才生效；刚发布完立刻打开可能看到 404，等 1–3 分钟再刷新。

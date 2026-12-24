# Daybook · 日常

一个给自己写 daily 日志的完整系统，极简编排（paper / ink / cobalt）风格；界面支持 **English / 简体中文**，外观支持 **Light / Dark / System**：

- **网站**：纯静态的日志站点（Writing / Thoughts / Archive / Tags / About / 搜索 / RSS / sitemap / 404），由 `content/` 里的 Markdown 生成（支持 LaTeX 数学公式），推送后由 GitHub Actions 自动发布到 GitHub Pages。右上角 **Aa** 菜单可切换主题（Light / Dark / System）和界面语言（English / 简体中文）。内容分两类：**Blog / 日志**（`content/posts/`，整篇成文，每天一篇或同一天多篇）和 **Thoughts / 随想**（`content/thoughts/`，像 moment / 快闪一样的短想法，按时间倒序的流，一天可以有很多条）。
- **桌面 App**：macOS 写作工具「Daybook」。左边写 Markdown，右边实时预览（含公式渲染）；自动保存；粘贴或拖入图片自动入库；一键 **Publish / 发布** 完成 `git add / commit / push`，并打开本地预览服务器。侧栏的 **Entries / 日志** 与 **Thoughts / 随想** 两个标签页分别管理两类内容，**New thought / 记一条随想**（`⌘⇧N`）随时记下短想法，**+** 可以为今天再写一篇日志。Settings → **Appearance & language** 可切换主题和界面语言。
- **本地预览**：`npm run dev:site` 启动动态预览（草稿可见、改文件自动刷新）；App 顶栏的 **Local preview** 也能随时在浏览器里打开当前日志或随想。

> 界面文案（网站导航、App 菜单与按钮、提示框标题、代码块按钮等）支持 English / 简体中文 切换；你写的内容（标题、正文、标签、站点标题）不会被翻译，写什么语言都可以。
>
> `content/posts/` 和 `content/thoughts/` 初始为空，今天就是你的第一天：打开 App 点 **Write today's entry / 写今天的文章** 创建第一篇日志，点 **New thought / 记一条随想** 记下第一条随想。示例内容只放在 `tests/fixtures/content/` 里供自动化测试使用，不会被打包进站点。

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
3. **之后每次发布**：只把 `content/` 下的改动加入提交（日志、随想、图片、`site.json`、`about.md`），提交信息类似 `Journal: update 2026-12-22`。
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

## 3. 用 App 写日志与随想

### 日志（Blog）与随想（Thoughts）怎么区分

两类内容靠 **所在文件夹** 区分：`content/posts/` 里的是日志，`content/thoughts/` 里的是随想。文件名、frontmatter、在网站和 App 里的位置都跟着不同：

| | Blog / 日志 | Thoughts / 随想 |
| --- | --- | --- |
| 存放位置 | `content/posts/<slug>.md` | `content/thoughts/<slug>.md` |
| 文件名（也是网址） | `YYYY-MM-DD`（当天第一篇）或 `YYYY-MM-DD-2`、`-3`…（同一天再写几篇）；网址 `/posts/<slug>/` | `YYYY-MM-DD-HHmm`（写到分钟；同一分钟多条自动加 `-2`…）；网址 `/thoughts/<slug>/` |
| frontmatter | `title`、`date` 必填；`tags`、`mood`、`weather`、`location`、`draft`、`cover` 可选 | `date`、`time`（`HH:mm`）；可选 `tags`、`draft`，以及可选的 `title`（不写就是一段没有标题的随想，列表里用正文开头当摘要） |
| 适合写什么 | 相对完整的文章：每天一篇，或同一天拆成几篇；有标题、心情、天气、地点 | 像 moment / 快闪一样的短想法：一段话、一条公式、一句灵感；一天可以有很多条，不需要起标题 |
| 网站上的位置 | 首页 **Writing** 列表、`/posts/`、Archive、标签页、搜索、RSS | 首页右栏 **Recent thoughts**（最新 3 条）、`/thoughts/` 按月分组的随想流、每条有永久链接 `/thoughts/<slug>/`；同样进入标签页、搜索、RSS 和 sitemap |
| App 里的入口 | 侧栏 **Entries / 日志** 标签页；**Write today's entry**（`⌘N`）写当天第一篇，**+** 号（再写一篇）新建当天的 `-2`、`-3`… 篇 | 侧栏 **Thoughts / 随想** 标签页；**New thought / 记一条随想**（`⌘⇧N`，或菜单 File → New Thought）；编辑器没有标题 / 天气 / 心情 / 地点，只有时间、标签、公开 / 草稿和删除 |

其他共同点：两类内容在 App 里都可以搜索（各自标签页内的搜索框按当类过滤）、自动保存、草稿标记（`draft: true` 只出现在本地预览和 App 里，不会进入公开站点、RSS、搜索索引和 sitemap）、删除到废纸篓、点 Local preview 打开对应网址（随想是 `/thoughts/<slug>/`），也可以直接用任意编辑器手写 `.md` 文件放进对应文件夹。

### 工作区

- **左侧栏**：品牌标题与日志篇数、**Write today's entry + `+`**（当天再写一篇）、**New thought / 记一条随想**、搜索框（随标签页显示 Search entries 或 Search thoughts）、**Entries / 日志** 与 **Thoughts / 随想** 两个标签页（各带数量，当前标签页保存在 `localStorage` 的 `daily-sidebar-tab`）、按月份分组的内容列表（日志显示标题，随想显示时间与正文开头；草稿带 Draft 小标）、底部 Git 状态与 Settings 入口。
- **隐藏 / 显示侧栏**：点侧栏右上角（文章数旁边）的 **收起侧栏** 按钮，或按 `⌘\`（菜单 View → Toggle Sidebar / 显示 / 隐藏侧栏），可以把整个左侧导航栏收到左边隐藏起来，写作区 + 预览区随即占满整个窗口（Split 视图下两栏各自变宽）；隐藏后顶栏最左侧会出现 **显示侧栏** 按钮（预览/写作视图同样可用），点一下或在空工作区点击左上角的同名浮动按钮即可恢复。隐藏状态保存在 `localStorage` 的 `daily-sidebar-collapsed`，重启后保留。
- **Write today's entry / Open today's entry**：`⌘N` 创建或打开 `content/posts/YYYY-MM-DD.md`。旁边的 **+** 按钮（Another entry today / 再写一篇，标题栏提示）在同一天再写一篇：自动生成 `content/posts/YYYY-MM-DD-2.md`（再点依次是 `-3`、`-4`…），并聚焦到标题输入框。
- **New thought / 记一条随想**：`⌘⇧N`（菜单 File → New Thought）创建 `content/thoughts/YYYY-MM-DD-HHmm.md` 并聚焦编辑器，直接开始写；同一分钟内再记一条会得到 `YYYY-MM-DD-HHmm-2.md`。
- **顶栏**：日期与保存状态（点击即保存，`⌘S`；随想会在日期后附带时间，例如 `· 21:30`）、视图切换（Split / Write / Preview）、Local preview（`⌘⇧P`）、Publish（`⌘⇧U`）、线上站点图标（配置好仓库后出现）。
- **日志信息区**：标题（Title…）、Weather、Mood、Place、标签（回车或逗号确认），以及 Public / Draft 开关。草稿只保存在本地和仓库里，不会出现在公开网站上；本地预览里仍可看到。最右侧是 **Delete / 删除** 按钮，见下文「删除日志」。**随想** 的信息区更简洁：只有时间（`Thought · HH:mm`）、标签、Public / Draft 和 Delete，没有标题、天气、心情、地点。
- **编辑器**：CodeMirror 6，Markdown 语法高亮、格式工具栏、粘贴或拖入图片自动保存到 `content/images/YYYY/MM/` 并插入图片引用。新建随想时占位提示为 “What's on your mind? Jot it down…”（中文界面为「此刻在想什么？随手记下…」）。
- **预览**：与网站使用同一套 Markdown 渲染和排版样式（包含目录、代码复制、高亮、提示框、数学公式等）。随想的预览不显示标题，顶部显示 Thought / 随想、日期与时间、标签。
- **分屏与收起**（Split 视图）：
  - 中间的分隔线可以**按住左右拖动**调整左右宽度（范围 25%–75%，比例保存在 `localStorage` 的 `daily-split-ratio`，重启后保留）；分隔线获得焦点后也可用 `←` / `→` 微调（按住 `Shift` 步长更大），`Enter` 或双击分隔线恢复对半。
  - 编辑栏顶栏右侧的 **收起编辑栏** 按钮（面板图标）会把左侧收起，预览占满整个工作区（等同于切到 Preview 视图）；预览顶栏会出现 **显示编辑栏** 按钮，点一下即可恢复并排显示。
- **预览双击跳转源码**：在右侧预览里**双击任意段落、标题、列表项、表格、代码块或公式**，左侧编辑器会自动滚动到对应的 Markdown 源码行、把光标放到该段开头，并短暂高亮这几行源码；如果当前是 Preview 视图（编辑栏已收起），会先恢复分屏再跳转。双击复制按钮、链接等可交互元素不会触发跳转。

### 界面语言与外观

- **App 语言**：Settings → **Appearance & language** → Language 选择 English 或 简体中文，立即生效并记住。菜单栏、系统对话框、按钮、提示、编辑器占位文字、格式工具栏、提示框标题、代码块 Copy 按钮都会跟着切换；中文界面下 **Write today's entry** 生成的中文模板正文是「今天发生了什么 / 一点想法 / 明天想做的事」。
- **App 主题**：同一处的 Theme 可选 **Light / Dark / System**。System 跟随 macOS 外观，系统切换深/浅色时 App 实时更新，菜单栏和系统对话框也跟随。选择保存在 `~/Library/Application Support/Daybook/settings.json`。
- **网站界面**：网站右上角的 **Aa** 菜单同样可以选 Light / Dark / System 和 English / 简体中文，选择保存在浏览器的 `localStorage`（`daily-theme`、`daily-lang`），刷新后保留。没有选过主题时默认跟随系统（System）。
- **站点默认语言**：Settings → **Site details** → **Site language / 站点语言** 决定网站首次打开时的界面语言（服务端渲染的文案、`<html lang>`、RSS 的 `<language>` 和日期格式），保存为 `content/site.json` 的 `lang`（`en` 或 `zh`）。访客仍可在网站上临时切换，日志内容不受影响。

### 自动保存

输入后约 450ms 自动保存；切换文章、窗口失焦/隐藏、关闭窗口前都会先落盘。`⌘S` 可手动立即保存。关闭窗口时 App 会等待保存完成再退出。

### 快捷键

| 快捷键 | 作用 |
| --- | --- |
| `⌘N` | 写/打开今天的日志 |
| `⌘⇧N` | 记一条随想（新建 Thought） |
| `⌘S` | 立即保存 |
| `⌘⇧U` | Publish（提交并推送到 GitHub） |
| `⌘⇧P` | 在浏览器打开本地预览 |
| `⌘\` | 隐藏 / 显示侧栏 |
| `⌘,` | 打开 Settings |
| `⌘B` / `⌘I` | 加粗 / 斜体 |
| `⌘K` | 插入链接 |
| `⌘⇧X` | 删除线 |

其他格式（Heading、Highlight、Quote、Inline code、Code block、Bullet/Numbered/Task list、Divider、Insert image）在编辑器上方的工具栏里；菜单栏的 View 菜单可以切换三种视图、隐藏/显示侧栏和缩放。

### 日志文件格式

每篇日志是 `content/posts/<文件名>.md`，文件名就是网址里的路径（例如 `2026-12-22.md` → `/posts/2026-12-22/`）。开头是 YAML frontmatter：

```markdown
---
title: A quiet first day
date: 2026-12-22
tags: [Life]
mood: Calm
weather: Clear
location: Home
draft: false
---

正文从这里开始……
```

- `title`、`date` 必填，其余可选；`draft: true` 表示草稿；还可以写任意自定义字段（`cover` 等）或直接手写/修改文件。
- 点击 **Write today's entry** 生成的模板正文是三个二级标题：`What happened today`、`A thought or two`、`For tomorrow`（中文界面下是「今天发生了什么 / 一点想法 / 明天想做的事」），可按自己的习惯修改 `core/src/content.js` 里的 `DAILY_TEMPLATE_BODIES`。
- 也可以直接用任意编辑器或文件管理器在 `content/posts/` 里新建 `YYYY-MM-DD.md` 或 `YYYY-MM-DD-2.md`（例如补写前几天的日志），重新打开 App 后会出现在列表里。

### 随想文件格式

每条随想是 `content/thoughts/<文件名>.md`，文件名是日期加写到分钟的时间（例如 `2026-12-19-2130.md` → `/thoughts/2026-12-19-2130/`；同一分钟再记一条会变成 `2026-12-19-2130-2.md`）。开头是 YAML frontmatter：

```markdown
---
date: 2026-12-19
time: 21:30
tags: [Life]
draft: false
---

水壶还是温的，大家都去睡了。有些想法只在屋子安静下来时才出现。
```

- `date` 和 `time`（`HH:mm`）是时间；`tags`、`draft` 可选；想给某条随想加标题时写 `title: …`，不写就是没有标题的随想（列表、RSS、搜索和相邻导航里用正文开头作标题）。
- 正文和日志一样支持全部 Markdown 语法与 LaTeX 公式（`\(...\)`、`$...$`、`\[...\]`、`$$...$$`），也可以直接手写文件放进 `content/thoughts/`。
- 网页上的位置：`/thoughts/` 是按月份分组的随想流（每条左侧是大号日期数字和 `HH:mm` 时间，右侧是正文、标签和永久链接）；每条随想有自己的永久链接页 `/thoughts/<slug>/`（带上一篇 / 下一篇随想导航和 Back to thoughts 返回链接）；首页右栏显示最新的 3 条随想；带相同标签的日志与随想会一起出现在标签页；站内搜索会把随想标注为 Thought / 随想，RSS 和 sitemap 也会包含随想。

### 删除日志

日志（以及随想）信息区右侧的 **Delete / 删除** 按钮（垃圾桶图标）会先弹出确认框；确认后把 Markdown 文件移到系统废纸篓（不会 `rm` 永久删除），然后自动打开同一类内容里相邻的一篇（删日志打开相邻日志，删随想打开相邻随想）；如果删的是最后一篇，会回到空白工作区，可以随时点 **Write today's entry** 或 **New thought** 重新开始。删除后点一次 **Publish**，公开站点才会同步移除。

### 站点设置

Settings 弹窗里的 **Site details** 会保存到 `content/site.json`：Site title、Author、Subtitle、Short description、Footer text，以及 **Site language / 站点语言**（English / 简体中文，存为 `lang`）。`repoUrl` 可直接编辑这个文件。页脚和首页的 GitHub 链接来自 `repoUrl`，部署到 GitHub Pages 时由工作流自动注入仓库地址。**Journal folder** 区域可以查看当前文件夹、在访达中显示或更换文件夹。

---

## 4. 支持的 Markdown

基于 `markdown-it`，支持 CommonMark + GFM 常用扩展：

- 标题（自动锚点与文章目录 On this page）、段落、强调、加粗、删除线、链接、图片、分隔线、引用
- **高亮**：`==重点==`
- **任务清单**：`- [ ] 待办` / `- [x] 已完成`
- **表格**（窄屏可横向滚动）
- **脚注**：正文 `[^1]`，文末 `[^1]: 说明`
- **提示框**：`> [!NOTE]`、`> [!TIP]`、`> [!IMPORTANT]`、`> [!WARNING]`、`> [!CAUTION]`，标题显示为 Note / Tip / Important / Warning / Caution（中文界面为 说明 / 提示 / 重要 / 注意 / 小心），随界面语言实时切换
- **代码块**（highlight.js 高亮 + Copy 按钮，中文界面为「复制 / 已复制」）与行内代码
- **数学公式（LaTeX / KaTeX）**，网站和 App 预览都支持，下面四种写法都可以：
  - 行内公式：`\( ... \)` 或 `$ ... $`，例如 `\(E = mc^2\)`、`$a^2 + b^2 = c^2$`
  - 展示公式（单独居中一行）：`\[ ... \]` 或 `$$ ... $$`。`$$` 可以单独成行也可以跨多行，支持 `\begin{aligned}…\end{aligned}`、`\begin{cases}…\end{cases}` 等环境；写在句子中间的 `$$...$$` / `\[...\]` 同样按展示模式渲染
  - 公式在构建 / 预览时由 KaTeX 渲染成 HTML + MathML（带屏幕阅读器支持、宽公式可横向滚动、浅色/深色主题自动适配），页面不需要加载数学脚本；站点静态资源自带 KaTeX 的 woff2 字体（`/assets/fonts/`）
  - `$5`、`$10` 这类价格不会被误判成公式，真要写美元符号时用 `\$`；行内代码和代码块里的 `$`、`\(`、`\[` 保持原样；没写闭合的定界符按普通文字显示
  - 语法写错时只会在原位置显示一段红色报错，不影响整页；摘要、搜索索引和字数统计会去掉定界符保留公式文字
- 图片：`![说明](/images/2026/12/photo.jpg)`，`/images/...` 对应 `content/images/...`；在 App 里粘贴或拖入图片会自动命名并保存到这里
- 站内根路径链接（如 `[Archive](/archive/)`、`[RSS](/rss.xml)`）在部署到项目子路径时会自动加上前缀；不要手写 `/仓库名/...` 前缀

---

## 5. 内容目录

```
content/
├── site.json          # 站点配置（默认标题 Daybook、副标题 Notes on ordinary days.、lang: "en"）
├── about.md           # About 页（可自行改写或删除）
├── posts/             # Blog 日志，每天一个 YYYY-MM-DD.md（同一天多篇是 YYYY-MM-DD-2.md…）——初始为空，你的第一篇会创建在这里
├── thoughts/          # Thoughts 随想，每条 YYYY-MM-DD-HHmm.md——初始为空，第一条随想会创建在这里
└── images/            # 日志与随想里的图片（粘贴/拖入时自动保存到这里）
```

`content/posts/` 和 `content/thoughts/` 初始都是空的（各放了一个 `.gitkeep` 占位），所以发布后站点上只有你自己写的日志和随想。两类内容在公开站点都按 `date` 倒序（同一天按时间倒序）；草稿不进列表、RSS、搜索索引和 sitemap；还没有内容时，首页、`/thoughts/`、归档和标签页会显示对应的空状态提示。`tests/fixtures/content/` 里保留了 5 篇示例日志和 4 条示例随想（覆盖提示框、表格、代码块、脚注、草稿随想等），只供自动化测试使用，不会发布到站点。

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

站点静态资源里包含 KaTeX 的样式和 20 个 woff2 字体（`assets/fonts/`，约 300 KB），由 `core/scripts/generate-assets.mjs` 从 `node_modules/katex` 读取并内嵌进 `generated-assets.js`；App 预览则通过 Vite 直接打包 `katex/dist/katex.min.css` 和同一套字体。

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

- **配色**：纸白 `#fbfbf9`、墨黑 `#111110`、细分隔线 `#e5e5df`，唯一强调色是钴蓝 `#1f3fd6`（链接、选中态、阅读进度、按钮悬停）；深色模式为 `#0e0e0d` 底配暖白字。Light / Dark / System 三种主题在网站与 App 中共用同一套 tokens。
- **字体**：标题与界面使用 Helvetica Neue 系无衬线（紧字距大标题），正文使用 Charter 衬线，日期、标签与辅助信息使用等宽字体；中文回退为宋体（Songti SC）/ 苹方（PingFang SC）等系统字体。
- **首页**：左侧对齐的大标题 + 一条 hairline 分隔 + 描述与入口，下方是按日期排列的日志列表（衬线大号日期数字）和右侧 Tags / Subscribe / Recent thoughts（最新 3 条随想）/ Colophon 栏。
- **文章页与随想页**：日志页为单栏 720px 正文，左侧宽屏时显示 sticky 目录，窄屏显示可折叠目录；随想页没有目录和阅读进度，顶部是 `Thought · 日期 · 时间` 的 kicker 与标签，正文下方是上一篇 / 下一篇随想导航。`/thoughts/` 是居中的 760px 随想流，按月份分组，每条左侧是日期与 `HH:mm`。无卡片阴影、无高亮色块，仅用细线和大留白区分层级。
- **桌面 App**：与网站共用 tokens 和 `.prose` 排版；侧栏为浅灰纸面，按钮和 Publish 为墨黑（悬停钴蓝），设置与错误弹窗为白底细线大圆角。

---

## 8. 项目结构

```
.
├── content/                 # 你的日志、随想与站点配置（后续上传只提交这部分；posts/、thoughts/ 初始为空）
├── core/                    # @daily/core：共享核心
│   └── src/
│       ├── content.js       # frontmatter 解析 / 日志与随想读写（posts/ 与 thoughts/）/ 标签 / 每日模板
│       ├── dates.js         # 日期工具（英文 / 中文，网站与渲染进程共用）
│       ├── i18n.js          # 界面文案字典、语言与主题工具（网站和 App 共用）
│       ├── markdown.js      # Markdown 渲染（callout、锚点、表格、代码高亮等）
│       ├── math.js          # LaTeX 数学公式（KaTeX；\( \)、\[ \]、$、$$ 四种定界符）
│       ├── site.js          # 网站模板与全部页面渲染
│       ├── server.js        # 本地动态预览服务器（SSE 自动刷新）
│       ├── site.css / markdown.css / tokens.css / site-client.js
│       └── generated-assets.js  # 构建脚本生成的内联资源（含 KaTeX 样式与 woff2 字体，勿手改）
├── site/                    # 静态站点构建、开发预览、静态预览脚本
├── desktop/                 # Electron + React + CodeMirror 6 桌面应用
│   ├── electron/            # 主进程、preload、Git 集成（git.ts）
│   ├── src/                 # 界面（App.tsx、编辑器、侧栏、设置弹窗；lib/prefs.tsx 语言与主题上下文）
│   ├── shared/types.ts      # 主进程与界面共享的类型
│   ├── scripts/             # 主进程打包与开发启动脚本
│   ├── build/               # 应用图标
│   └── electron-builder.yml
├── scripts/                 # 图标生成、Electron 运行时检查
├── tests/                   # 单元测试与端到端测试
│   └── fixtures/content/    # 测试用示例日志、随想与配置（仅供测试，不进入站点）
└── .github/workflows/deploy.yml  # GitHub Pages 自动部署
```

修改了 `core/src/*.css` 或 `site-client.js` 后要运行 `npm run assets`（`npm test`、`build:site`、`dev:app`、`dist:app` 都会自动执行），把资源内嵌进 `generated-assets.js`。

---

## 9. 测试

```bash
# 单元测试：日期、语言/主题工具、frontmatter、Markdown、数学公式、路由、空日志状态、RSS、预览服务器、子路径构建
npm test

# 桌面 App 端到端测试：临时目录 + 本地 bare 仓库，不联网
npm run build:app && node tests/e2e-app.mjs

# 网站浏览器测试：用 Electron 当 Chromium，覆盖桌面/移动端布局、主题与中英文切换
node tests/site-browser.mjs
```

端到端测试覆盖：自动保存与元信息、实时预览、格式工具栏、粘贴图片、搜索、视图切换、分屏分隔线拖动/双击复位/键盘微调、编辑栏收起与恢复、侧栏隐藏/显示（按钮、`⌘\` 快捷键、写作区变宽及重启后恢复）、Entries / Thoughts 标签页与搜索、**New thought（按钮与 `⌘⇧N`）** 的无标题编辑器 / 时间与自动保存 / 标签 / 数学公式 / 预览 / 本地预览 `/thoughts/<slug>/`、**+** 新建当天第二篇日志 `YYYY-MM-DD-2.md`、删除随想与日志（移到废纸篓、打开同类下一篇、404）、预览双击跳转源码（段落/标题/代码块，以及 Preview 视图下先恢复再跳转）、切换文章前落盘、本地预览、设置校验、首次全量推送、后续只提交 `content/`、非快进时 `pull --rebase` 恢复、站点信息、线上站点按钮、删除到废纸篓、界面语言（English / 简体中文）与主题（Light / Dark / System）切换及重启后恢复（含随想界面文案）、站点语言写入 `site.json`、KaTeX 公式在网站与 App 预览中的渲染和字体加载（`\(...\)`、`$...$`、`\[...\]`、`$$...$$`）。网站浏览器测试另外覆盖 `/thoughts/` 随想流、随想永久链接与相邻导航、草稿标记、标签页混合列表、搜索中的随想标注、首页 Recent thoughts 和暗色 / 移动端布局。

网站与端到端测试使用 `tests/fixtures/content/` 里的示例日志与随想（临时复制到测试目录），不会改动你的 `content/`。

---

## 10. 已知限制与说明

- **界面语言**：网站与 App 都支持 English / 简体中文 与 Light / Dark / System；站点首次打开时的默认语言由 `content/site.json` 的 `lang` 决定（默认 `en`）。日志正文写任何语言都可以，内容本身不会被翻译。
- **真实 GitHub 推送与 Pages 部署需首次推送后确认**：一键发布、首次/后续提交、冲突恢复均已用本地 bare 仓库离线验证；`.github/workflows/deploy.yml` 会在第一次真实推送后于 GitHub Actions 中运行，请留意 Actions 日志和 Settings → Pages。
- **仅 macOS arm64 打包**：App 的 `electron-builder.yml` 只配置了 `mac arm64 dir`。其他平台需要自行调整配置；网站部分不依赖平台。
- **App 依赖本机 `git` 命令**，并且必须有网络和可用的 Git 凭据才能发布。
- **GitHub Pages 免费版要求公开仓库**（私有仓库需要付费方案）。
- 首次发布会把整个项目（源码、工作流和 `content/`）都提交进仓库；测试用示例内容位于 `tests/fixtures/content/`，不属于站点内容，不会被 `build:site` 发布。
- Pages 部署完成后线上地址才生效；刚发布完立刻打开可能看到 404，等 1–3 分钟再刷新。

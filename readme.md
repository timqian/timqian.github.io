# BB - Bodhi Blog

## Why?

最近想要开一个新的博客记录一下的想法，老博客用的 GitHub 托管的静态网站，写文章必须打开电脑比较麻烦。感觉用 [Bodhi](https://bodhi.wtf) 写东西体验挺不错：支持 markdown, 同步到 ARweave 内容不会丢失，任意设备打开网站就写。
于是，能不能就在 Bodhi 上写，然后内容就神奇得变成一个博客呢？

## What

在 GitHub 上 fork 这个项目之后，在仓库的 Actions Variables（或自己创建/编辑 `.env`）中填入 `TOKEN` 和 `AUTHORS`。
GitHub Action 会自动定时同步你在 Bodhi 上发表的内容并发布到 GitHub Pages；同步内容不会提交回仓库，fork 的 `main` 保持干净，可以直接用 GitHub 的 **Sync fork** 同步上游更新。

---

## 它会做什么

- 定时（默认每 6 小时）读取 `TOKEN` 对应代币下的 Bodhi actions，按 `AUTHORS` 过滤出你的文章
- 把正文、配图、引用等信息同步成带 front matter 的 Markdown，保存到 `content/posts/` 用于构建（内容源仍在 Bodhi / Arweave；同步结果不提交回仓库，工作流用 Actions cache 保留增量缓存）
- 可选：设置 `MIRROR_IMAGES=true` 后，把文章里用到的配图下载到 `content/images/` 随构建一起发布，不依赖 Bodhi CDN 也能正常显示（下载失败时暂用远端地址并自动重试，图片会保留在 Actions cache 中）；默认不下载，图片仍走 CDN + Arweave 兜底
- 生成静态博客并部署到 GitHub Pages：
  - 首页文章列表（日期 + 标题，支持标题/日期搜索，按 `/` 聚焦搜索框）
  - 可选 About 页入口：通过 `ABOUT_POST` 把某一篇文章固定在右上角 RSS 左边
  - 文章页（Markdown + GFM 表格/任务列表/删除线、代码高亮与复制按钮、仓库内配图 + CDN/Arweave 兜底、点击查看大图、引用卡片）
  - 自动/手动浅色与深色主题（暖纸色与少量琥珀色点缀；左上角 logo 可通过 `SITE_LOGO` 配置）
  - `feed.xml`（Atom）、`sitemap.xml`、`robots.txt`、`404.html`、自适应手机
  - 站内链接均为相对路径，直接兼容 `https://<用户名>.github.io/<仓库名>/` 这类项目子路径

## 快速开始

1. 在 GitHub 上 **Fork** 这个仓库。
2. 配置你的博客信息（二选一）：
   - **推荐**：进入 fork 仓库的 **Settings → Secrets and variables → Actions → Variables**，添加 `TOKEN`、`AUTHORS` 及需要的可选项（同名变量见 `.env.example`）。
   - 或者：在 fork 仓库里新建 `.env` 文件（可以直接在网页上编辑，格式参考 `.env.example`），至少填好：

     ```dotenv
     # Bodhi token 合约地址
     TOKEN=0x32bE644989F136C33319d9558460924642778C35
     # 要同步的作者钱包地址，多个用英文逗号分隔；填 all 同步该 token 下全部作者
     AUTHORS=0xe49D20982332D013be53035543dB2437F0173879
     ```

3. 打开 fork 仓库的 **Actions** 标签页，点击启用 workflows（fork 默认不会自动运行 Actions）。
4. 进入 **Settings → Pages → Build and deployment**，把 **Source** 选为 **GitHub Actions**。
5. 在 **Actions → Sync Bodhi & Deploy Pages → Run workflow** 手动运行一次。完成后站点地址是 `https://<你的用户名>.github.io/<仓库名>/`。

之后每 6 小时会自动同步一次（cron 为 UTC 时间 `23 */6 * * *`，GitHub 的定时任务可能会有几分钟延迟）；你修改 `.env` / Variables 并 push 也会立即触发一次同步与部署。

> 上游不再跟踪 `.env` 和 `content/`，其中 `content/` 在 `.gitignore` 里，而 `.env` 故意没有加入 `.gitignore`：你可以把配置放在 Actions Variables，也可以把只包含公开地址（不是密钥）的 `.env` 直接创建并提交在 fork 仓库里。上游永远不会修改 `.env` 这个路径，所以两种方式都不会被上游更新覆盖或产生同步冲突。

## 配置项（`.env` / Actions Variables）

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `TOKEN` | 是 | Bodhi token 地址（`0x` 开头的 40 位十六进制地址） |
| `AUTHORS` | 是 | 要同步的作者钱包地址，多个用英文逗号分隔；填 `all` 同步该 token 下所有作者 |
| `SITE_TITLE` | 否 | 站点标题，默认使用 token 的名称（例如 `Bodhi`），取不到时用 `Bodhi Blog` |
| `SITE_DESCRIPTION` | 否 | 站点副标题 / 简介，同时用于 SEO 与 RSS；配置后显示在首页标题下方 |
| `SITE_LOGO` | 否 | 左上角 logo，支持 `https://...` 图片地址或 `assets/` 下的文件路径（如 `assets/logo.svg`）；留空则不显示 |
| `SITE_LINK_COLOR` | 否 | 链接颜色（也兼容 `LINK_COLOR`），十六进制颜色值，在 `.env` 中写成 `SITE_LINK_COLOR="#61b04b"`；留空使用默认配色 |
| `SITE_SELECTION_COLOR` | 否 | 选中文字的背景色（也兼容 `SELECTION_COLOR`），十六进制颜色值，在 `.env` 中写成 `SITE_SELECTION_COLOR="#d9d9d9"`；留空使用默认配色 |
| `ABOUT_POST` | 否 | 把某一篇文章作为 About 页固定在右上角（RSS 左边），填 actionKey（如 `v2-1`）、slug（如 `2026-12-18`）或 `ar://` URI；留空则不显示 |
| `IGNORE_POSTS` | 否 | 忽略某些文章，填 actionKey（如 `v2-2`）、slug（如 `2026-12-18-2`）或 `ar://` URI，多个用逗号分隔；同步时会跳过并移除已同步的对应文章（也兼容 `IGNORED_POSTS`） |
| `SHOW_QUOTES` | 否 | 是否显示引用他人内容的 action，默认 `false`（不显示/不同步）；设为 `true` 会显示引用卡片（也兼容 `INCLUDE_QUOTES`） |
| `MIRROR_IMAGES` | 否 | 是否把文章配图下载到本地 `content/images/` 并随构建一起发布，默认 `false`；设为 `true` 后博客不依赖 Bodhi CDN 也能显示图片（也兼容 `LOCAL_IMAGES`） |
| `SITE_AUTHOR` | 否 | 站点作者名，默认使用 `AUTHORS` 对应的显示名 |
| `SITE_LANG` | 否 | 页面 `lang` 属性，默认 `zh-CN` |
| `SITE_URL` | 否 | 站点完整地址（影响 canonical、`feed.xml`、`sitemap.xml`）。在 GitHub Actions 中未填写时会自动推导为 `https://<owner>.github.io/<repo>`；设置了 `CNAME` 时默认 `https://<CNAME>` |
| `CNAME` | 否 | 自定义域名；填写后会生成 `dist/CNAME`，并默认作为 `SITE_URL` |
| `SITE_REPO` | 否 | 页脚 GitHub 链接；GitHub Actions 中默认当前仓库 |
| `BODHI_API_BASE` / `BODHI_CDN_BASE` / `BODHI_WEB_BASE` | 否 | 默认 `https://api.bodhi.wtf/v1`、`https://cdn.bodhi.wtf`、`https://bodhi.wtf` |

## 本地运行

需要 Node.js 20+。

```bash
npm install
cp .env.example .env   # 填入你的 TOKEN 和 AUTHORS
npm run dev            # 同步 + 构建 + 本地预览 http://localhost:4321
```

也可以分步执行：

```bash
npm run sync     # 只同步 Bodhi 内容到 content/
npm run build    # 只从 content/ 构建静态站点到 dist/
npm run preview  # 预览 dist/（可加端口：node scripts/preview.js 8080）
npm test         # 运行单元与集成测试
```

本地想让 canonical / feed / sitemap 链接正确，可以临时设置 `SITE_URL=http://localhost:4321 npm run build`。

## 同步与排版规则

- **数据来源**：分页读取 `GET /tokens/{token}/actions?sort=new&start=&limit=100`，按 `creator` 过滤 `AUTHORS`，再逐个读取 `GET /tokens/{token}/actions/{actionKey}` 补全正文、`images`、`quote`、`refs`。
- **增量与兜底**：action 内容不可变，本地（工作流中是 Actions cache）已有且 `uri` 一致的文章（包括只有图片的 action）不会重复请求详情；详情里正文为空时会按官方逻辑回退读取 `https://arweave.net/{id}`；单篇暂时取不到正文会跳过（已有旧内容的保留旧内容），下次同步自动重试；开启 `MIRROR_IMAGES` 后，已在本地的配图不会重复下载，缺失的配图每次同步都会重试补齐。
- **清理**：当 `TOKEN` / `AUTHORS` 变化后，不再属于当前范围的已同步文章会从 `content/posts/` 移除；没有 `actionKey` 的手写 Markdown 不会被删除。
- **标题提取**：
  - 正文以 Markdown 标题（`# 标题` 或 Setext 标题）开头：取标题并从正文中移除；
  - 首行是普通短句（≤ 48 字）：作为标题并从正文中移除，行尾冒号会去掉；
  - 首行较长：优先取第一句，否则截断成约 48 字的标题作为摘要，正文保持完整；
  - 只有图片、没有文字的文章：标题为 `未命名 · YYYY-MM-DD`。
- **slug**：`YYYY-MM-DD`（UTC 日期），同一天发布多篇时依次为 `YYYY-MM-DD-2`、`YYYY-MM-DD-3`；文章地址为 `posts/<slug>/`。
- **图片**：默认不下载配图，页面使用 `https://cdn.bodhi.wtf/<id>?optimizer=image&width=…`，加载失败时自动回退到 `https://arweave.net/<id>`。设置 `MIRROR_IMAGES=true` 后，同步时会把正文中的 `ar://<id>` 与 action 的 `images` 下载到 `content/images/<id>.<ext>`（优先 `https://cdn.bodhi.wtf/<id>?optimizer=image&width=2048`，失败时回退到 `https://arweave.net/<id>`）；构建时复制到 `dist/images/` 并以相对路径展示，Bodhi 网站或 CDN 不可用也不影响阅读。工作流会用 Actions cache 保留同步结果和配图，不会提交回仓库。尚未下载成功的图片会回退到 CDN + Arweave 地址；不再被任何文章引用的本地图片会在同步时清理。正文里没出现过的配图会以图集展示。
- **引用**：默认不同步/显示引用他人内容的 action；设置 `SHOW_QUOTES=true` 后会在文末显示引用卡片，并链接回 Bodhi 原 action。

## 项目结构

```
.env.example                 配置示例
.env                         自己的配置（可选；上游不跟踪，fork 可自行创建并提交）
.github/workflows/sync.yml   定时同步 + 构建 + 部署 GitHub Pages
assets/
  style.css                  站点样式（浅色/深色主题变量）
  app.js                     主题切换、搜索、灯箱、代码复制、图片兜底
  favicon.svg                Bodhi 分形树 favicon（左上角 logo 通过 SITE_LOGO 配置）
content/                     同步生成的内容目录（gitignored；工作流用 Actions cache 保留）
  posts/*.md                 同步生成的文章（front matter + 正文）
  images/                    开启 MIRROR_IMAGES 时下载的文章配图
  site.json                  token 名称与作者显示名缓存
src/
  api.js                     fetch 重试与超时
  build.js                   构建入口：生成 dist/
  config.js                  .env 解析与校验
  content.js                 文章 front matter 读写
  env.js                     .env 与进程环境变量合并
  images.js                  配图下载、格式识别、本地索引与清理
  markdown.js                markdown-it + GFM + 代码高亮 + 图片/链接规则
  normalize.js               标题提取、引用/图片整理
  sync.js                    同步逻辑
  templates.js               HTML / Atom / sitemap 模板
  utils.js                   日期、文本、并发等工具
scripts/
  sync.js / build.js / preview.js   CLI 入口
test/                         node:test 测试（npm test）
test-support/helpers.js       测试用 Mock Bodhi API 与临时目录
```

## 同步上游更新

现在可以直接用 GitHub 自带的 **Sync fork**：

- 上游仓库不再跟踪 `.env` 和 `content/`：配置用 Actions Variables 或 fork 自己的 `.env`，同步内容也不提交回仓库。因此你在 fork 里的改动（配置、文章、配图）不会和上游更新改到同一个文件；上游有新提交时，在 fork 首页点 **Sync fork → Update branch** 即可无冲突同步。
- 只有当你自己修改了模板代码（例如 `assets/style.css`、`src/` 等）且上游也改了同一处时，才需要手动解决冲突。
- 上游新增的配置项会出现在 `.env.example` 里，需要时在 Actions Variables 或自己的 `.env` 中补上。

**之前已经同步过 `content/` 或改过 `.env` 的旧 fork** 需要做一次迁移：先把 `.env` 的内容配置到 Actions Variables，然后执行：

```bash
git remote add upstream https://github.com/t9tio/bb.git   # 只需执行一次
git fetch upstream
git merge --no-commit upstream/main || true
git rm -rf --ignore-unmatch .env content
git add -A
git commit -m "chore: migrate to upstream layout"
git push origin main
```

完成后 fork 的 `main` 就只包含模板代码，以后都可以直接用 **Sync fork** 同步。

## 常见问题

- **Actions 没有自动运行**：fork 仓库默认关闭 Actions，需要到 Actions 页启用；另外 GitHub 会在 fork 仓库 60 天无活动后暂停定时任务，到 Actions 页重新启用或手动 Run workflow 即可。
- **Deploy 失败或 Pages 404**：确认 **Settings → Pages → Source** 已选为 **GitHub Actions**；如果是首次部署，先手动 Run workflow。
- **部署时权限不足**：到 **Settings → Actions → General → Workflow permissions** 选择 **Read and write permissions** 后重试。
- **仓库里为什么没有 `.env` / `content/`**：上游不再跟踪它们；`content/` 在 `.gitignore` 里，`.env` 没有 ignore，方便 fork 自行创建并提交。配置可以放在 Actions Variables 或 fork 自己的 `.env`；`content/` 在每次 Actions 运行时从 Bodhi 同步生成（并用 Actions cache 保留增量缓存）。
- **想用自定义域名**：在 Actions Variables 或 `.env` 里填 `CNAME=blog.example.com`（可同时填 `SITE_URL=https://blog.example.com`），并在仓库 Pages 设置和 DNS 里完成域名绑定。
- **想立刻更新**：到 Actions 页手动 Run workflow；或本地 `npm run sync && npm run build` 预览（生成的 `content/` 不会提交到仓库）。

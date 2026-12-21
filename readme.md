# BB - Bodhi Blog

## Why?

最近想要开一个新的博客记录一下的想法，老博客用的 GitHub 托管的静态网站，写文章必须打开电脑比较麻烦。感觉用 [Bodhi](https://bodhi.wtf) 写东西体验挺不错：支持 markdown, 同步到 ARweave 内容不会丢失，任意设备打开网站就写。
于是，能不能就在 Bodhi 上写，然后内容就神奇得变成一个博客呢？

## What

在 GitHub 上 fork 这个项目之后，在 `./.env` 文件中填入 `TOKEN` 和 `AUTHORS` 地址。
GitHub Action 会自动定时同步你在 Bodhi 上发表的内容到这个 repo 并发布到 GitHub Pages。

---

## 它会做什么

- 定时（默认每 6 小时）读取 `TOKEN` 对应代币下的 Bodhi actions，按 `AUTHORS` 过滤出你的文章
- 把正文、配图、引用等信息同步成带 front matter 的 Markdown，保存到 `content/posts/` 并提交回仓库（内容是公开的，也方便离线重建）
- 可选：设置 `MIRROR_IMAGES=true` 后，把文章里用到的配图下载到 `content/images/` 一起提交回仓库，构建时随站点一起发布，不依赖 Bodhi CDN 也能正常显示（下载失败时暂用远端地址并自动重试）；默认不下载，图片仍走 CDN + Arweave 兜底
- 生成静态博客并部署到 GitHub Pages：
  - 首页文章列表（日期 + 标题，支持标题/日期搜索，按 `/` 聚焦搜索框）
  - 可选 About 页入口：通过 `ABOUT_POST` 把某一篇文章固定在右上角 RSS 左边
  - 文章页（Markdown + GFM 表格/任务列表/删除线、代码高亮与复制按钮、仓库内配图 + CDN/Arweave 兜底、点击查看大图、引用卡片）
  - 自动/手动浅色与深色主题（暖纸色与少量琥珀色点缀；左上角 logo 可通过 `SITE_LOGO` 配置）
  - `feed.xml`（Atom）、`sitemap.xml`、`robots.txt`、`404.html`、自适应手机
  - 站内链接均为相对路径，直接兼容 `https://<用户名>.github.io/<仓库名>/` 这类项目子路径

## 快速开始

1. 在 GitHub 上 **Fork** 这个仓库。
2. 在 fork 的仓库里编辑 `./.env`（可以直接在网页上点开编辑并提交），至少填好：

   ```dotenv
   # Bodhi token 合约地址
   TOKEN=0x32bE644989F136C33319d9558460924642778C35
   # 要同步的作者钱包地址，多个用英文逗号分隔；填 all 同步该 token 下全部作者
   AUTHORS=0xe49D20982332D013be53035543dB2437F0173879
   ```

   其余可选项见 `.env.example`。
3. 打开 fork 仓库的 **Actions** 标签页，点击启用 workflows（fork 默认不会自动运行 Actions）。
4. 进入 **Settings → Pages → Build and deployment**，把 **Source** 选为 **GitHub Actions**。
5. 进入 **Settings → Actions → General → Workflow permissions**，选择 **Read and write permissions** 并保存（用于把同步后的 `content/` 提交回仓库、以及部署 Pages）。
6. 在 **Actions → Sync Bodhi & Deploy Pages → Run workflow** 手动运行一次。完成后站点地址是 `https://<你的用户名>.github.io/<仓库名>/`。

之后每 6 小时会自动同步一次（cron 为 UTC 时间 `23 */6 * * *`，GitHub 的定时任务可能会有几分钟延迟）；你修改 `.env` 并 push 也会立即触发一次同步与部署。

> 为什么可以提交 `.env`？这里只配置了公开的 token 与钱包地址（链上公开数据），不是密钥，GitHub Actions 需要能读到它。如果不想让它出现在仓库里，把 `.env` 留空，然后在仓库的 **Settings → Secrets and variables → Actions → Variables** 里添加同名变量（`TOKEN`、`AUTHORS` 等），Actions 会优先使用非空的 Variables。

## 配置项（`.env`）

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
| `MIRROR_IMAGES` | 否 | 是否把文章配图下载到 `content/images/` 并随仓库提交，默认 `false`；设为 `true` 后博客不依赖 Bodhi CDN 也能显示图片（也兼容 `LOCAL_IMAGES`） |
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
- **增量与兜底**：action 内容不可变，仓库里已有且 `uri` 一致的文章（包括只有图片的 action）不会重复请求详情；详情里正文为空时会按官方逻辑回退读取 `https://arweave.net/{id}`；单篇暂时取不到正文会跳过（已有旧内容的保留旧内容），下次同步自动重试；开启 `MIRROR_IMAGES` 后，已在本地的配图不会重复下载，缺失的配图每次同步都会重试补齐。
- **清理**：当 `TOKEN` / `AUTHORS` 变化后，不再属于当前范围的已同步文章会从 `content/posts/` 移除；没有 `actionKey` 的手写 Markdown 不会被删除。
- **标题提取**：
  - 正文以 Markdown 标题（`# 标题` 或 Setext 标题）开头：取标题并从正文中移除；
  - 首行是普通短句（≤ 48 字）：作为标题并从正文中移除，行尾冒号会去掉；
  - 首行较长：优先取第一句，否则截断成约 48 字的标题作为摘要，正文保持完整；
  - 只有图片、没有文字的文章：标题为 `未命名 · YYYY-MM-DD`。
- **slug**：`YYYY-MM-DD`（UTC 日期），同一天发布多篇时依次为 `YYYY-MM-DD-2`、`YYYY-MM-DD-3`；文章地址为 `posts/<slug>/`。
- **图片**：默认不下载配图，页面使用 `https://cdn.bodhi.wtf/<id>?optimizer=image&width=…`，加载失败时自动回退到 `https://arweave.net/<id>`。设置 `MIRROR_IMAGES=true` 后，同步时会把正文中的 `ar://<id>` 与 action 的 `images` 下载到 `content/images/<id>.<ext>`（优先 `https://cdn.bodhi.wtf/<id>?optimizer=image&width=2048`，失败时回退到 `https://arweave.net/<id>`），随仓库一起提交；构建时复制到 `dist/images/` 并以相对路径展示，Bodhi 网站或 CDN 不可用也不影响阅读。尚未下载成功的图片会回退到 CDN + Arweave 地址；不再被任何文章引用的本地图片会在同步时清理。正文里没出现过的配图会以图集展示。
- **引用**：默认不同步/显示引用他人内容的 action；设置 `SHOW_QUOTES=true` 后会在文末显示引用卡片，并链接回 Bodhi 原 action。

## 项目结构

```
.env.example                 配置示例
.github/workflows/sync.yml   定时同步 + 构建 + 部署 GitHub Pages
.github/workflows/upstream-sync.yml  一键/每周同步上游模板代码
assets/
  style.css                  站点样式（浅色/深色主题变量）
  app.js                     主题切换、搜索、灯箱、代码复制、图片兜底
  favicon.svg                Bodhi 分形树 favicon（左上角 logo 通过 SITE_LOGO 配置）
content/
  posts/*.md                 同步生成的文章（front matter + 正文）
  images/                    开启 MIRROR_IMAGES 时下载到仓库的文章配图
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

Fork 之后想同步本项目的新功能，不需要手动解决 `.env` 和文章冲突：

- 新 fork 的仓库自带 **Actions → Update from Upstream → Run workflow**。它会拉取上游 `t9tio/bb` 的最新代码并合并，同时始终保留你 fork 自己的 `.env` 和 `content/`（文章、配图、`site.json`），其余冲突优先保留你当前的版本。合并成功后会运行测试，并自动触发一次同步与部署。
- 默认每周一自动检查一次上游更新；如果不想自动更新，删掉 `.github/workflows/upstream-sync.yml` 里的 `schedule` 即可。
- 上游新增的配置项会出现在 `.env.example` 里，需要时按说明复制到自己的 `.env`。
- 如果仓库不是 fork（例如用 template 创建），可以在 **Settings → Secrets and variables → Actions → Variables** 里添加 `UPSTREAM_REPO=t9tio/bb` 来指定上游仓库。

**已有的旧 fork** 需要先手动同步一次，才能拿到这个 workflow（也会把之前的分叉历史合并进来）：

```bash
git remote add upstream https://github.com/t9tio/bb.git   # 只需执行一次
git fetch upstream
git merge -X ours upstream/main
git push origin main
```

## 常见问题

- **Actions 没有自动运行**：fork 仓库默认关闭 Actions，需要到 Actions 页启用；另外 GitHub 会在 fork 仓库 60 天无活动后暂停定时任务，到 Actions 页重新启用或手动 Run workflow 即可。
- **Deploy 失败或 Pages 404**：确认 **Settings → Pages → Source** 已选为 **GitHub Actions**；如果是首次部署，先手动 Run workflow。
- **提交 `content/` 或部署时权限不足**：到 **Settings → Actions → General → Workflow permissions** 选择 **Read and write permissions**；如果分支开启了保护规则，需要允许 GitHub Actions 推送（或不要保护同步用的分支）。
- **想用自定义域名**：在 `.env` 里填 `CNAME=blog.example.com`（可同时填 `SITE_URL=https://blog.example.com`），并在仓库 Pages 设置和 DNS 里完成域名绑定。
- **想立刻更新**：到 Actions 页手动 Run workflow；或本地 `npm run sync && npm run build` 后提交 `content/`。

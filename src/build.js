import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig, DEFAULT_DESCRIPTION, isIgnoredPost, isQuoteOfOtherPerson } from './config.js';
import { resolveEnv } from './env.js';
import { readPosts, readSiteMeta, writeFileAtomic } from './content.js';
import { createMarkdown } from './markdown.js';
import { imagesDir, readLocalImageIndex } from './images.js';
import { lookupName } from './normalize.js';
import { shortAddress } from './utils.js';
import {
  renderHome,
  renderPost,
  renderNotFound,
  renderFeed,
  renderSitemap,
  renderRobots,
} from './templates.js';

export const FALLBACK_SITE_TITLE = 'Bodhi Blog';

export function contentHash(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 10);
}

function normalizeBasePath(siteUrl) {
  if (!siteUrl) return '';
  try {
    const pathname = new URL(siteUrl).pathname.replace(/\/+$/, '');
    return pathname === '/' ? '' : pathname;
  } catch {
    return '';
  }
}

function buildNames(meta, posts) {
  const names = {};
  if (meta?.names && typeof meta.names === 'object') {
    for (const [address, name] of Object.entries(meta.names)) {
      if (typeof name === 'string' && name.trim()) names[address.toLowerCase()] = name.trim();
    }
  }
  const remember = (address, name) => {
    if (!address || !name) return;
    const key = String(address).toLowerCase();
    if (!names[key]) names[key] = String(name).trim();
  };
  for (const post of posts) {
    remember(post.author, post.authorName);
    if (post.quote) remember(post.quote.creator, post.quote.authorName);
  }
  return names;
}

function resolveSiteAuthor(config, posts, names, meta) {
  if (config.siteAuthor) return config.siteAuthor;
  if (config.authors.length > 0) {
    return config.authors.map((address) => lookupName(names, address) || shortAddress(address)).join('、');
  }
  const authors = [];
  const seen = new Set();
  for (const post of posts) {
    const label = post.authorName || shortAddress(post.author);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    authors.push(label);
  }
  return authors.join('、') || meta?.tokenName || '';
}

/**
 * Render the static site into dist/ from content/posts and content/site.json.
 * Build never fails because of missing sync configuration, so the site can be
 * rebuilt offline from what is already stored in the repository.
 */
export async function buildSite({ root = process.cwd(), assetRoot = root, env, log = () => {} } = {}) {
  const resolvedEnv = env || resolveEnv({ root });
  const config = loadConfig(resolvedEnv, root);
  const [loadedPosts, meta] = await Promise.all([readPosts(root), readSiteMeta(root)]);
  const ignoreSet = new Set(config.ignoredPosts.map((value) => value.toLowerCase()));
  const posts = loadedPosts.filter(
    (post) =>
      !isIgnoredPost(ignoreSet, post) &&
      (config.showQuotes || !isQuoteOfOtherPerson(post.quote, post.author)),
  );
  const localImages = await readLocalImageIndex(root);
  const md = createMarkdown({
    cdnBase: config.cdnBase,
    localImages: localImages.byId,
    imagePrefix: '../../',
  });

  const seenSlugs = new Set();
  for (const post of posts) {
    if (seenSlugs.has(post.slug)) {
      throw new Error(`存在重复的文章 slug：${post.slug}（请检查 content/posts 中的 front matter）`);
    }
    seenSlugs.add(post.slug);
  }

  const aboutKey = config.aboutPost.trim().toLowerCase();
  const aboutPost = aboutKey
    ? posts.find((post) =>
        [post.actionKey, post.slug, post.uri].some(
          (value) => value && String(value).trim().toLowerCase() === aboutKey,
        ),
      ) || null
    : null;

  const siteUrl = config.siteUrl;
  const basePath = normalizeBasePath(siteUrl);
  const names = buildNames(meta, posts);
  const siteTitle = config.siteTitle || meta?.tokenName || FALLBACK_SITE_TITLE;
  const siteDescription = config.siteDescription || DEFAULT_DESCRIPTION;
  const siteAuthor = resolveSiteAuthor(config, posts, names, meta);

  let siteLogo = null;
  let logoFile = null;
  if (config.siteLogo) {
    if (/^https?:\/\//i.test(config.siteLogo)) {
      siteLogo = { url: config.siteLogo, external: true };
    } else {
      const rel = config.siteLogo.replace(/^\.\//, '').replace(/^\/+/, '');
      const sourcePath = path.resolve(root, rel);
      const rootDir = path.resolve(root);
      if (!sourcePath.startsWith(`${rootDir}${path.sep}`)) {
        throw new Error(`SITE_LOGO 路径无效：${config.siteLogo}`);
      }
      try {
        logoFile = await fs.readFile(sourcePath);
      } catch (error) {
        throw new Error(`无法读取 SITE_LOGO 文件 ${rel}：${error.message}`);
      }
      siteLogo = { url: rel, external: false };
    }
  }

  const assetsDir = path.join(assetRoot, 'assets');
  const [cssSource, jsSource, faviconSource] = await Promise.all([
    fs.readFile(path.join(assetsDir, 'style.css'), 'utf8'),
    fs.readFile(path.join(assetsDir, 'app.js'), 'utf8'),
    fs.readFile(path.join(assetsDir, 'favicon.svg'), 'utf8'),
  ]);
  const assets = {
    css: `assets/style.css?v=${contentHash(cssSource)}`,
    js: `assets/app.js?v=${contentHash(jsSource)}`,
  };

  const rendered = new Map();
  for (const post of posts) rendered.set(post.slug, md.render(post.body));

  const ctx = {
    config,
    assets,
    localImages: localImages.byId,
    posts,
    site: {
      title: siteTitle,
      description: siteDescription,
      author: siteAuthor,
      logo: siteLogo,
      about: aboutPost ? { title: aboutPost.title, pathname: `/posts/${aboutPost.slug}/` } : null,
      url: siteUrl,
      basePath,
      lang: config.siteLang,
    },
    rendered,
    year: new Date().getFullYear(),
  };

  const dist = path.join(root, 'dist');
  await fs.rm(dist, { recursive: true, force: true });
  await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(dist, 'assets', 'style.css'), cssSource),
    fs.writeFile(path.join(dist, 'assets', 'app.js'), jsSource),
    fs.writeFile(path.join(dist, 'favicon.svg'), faviconSource),
  ]);
  if (logoFile && siteLogo && !siteLogo.external) {
    const logoTarget = path.join(dist, siteLogo.url);
    await fs.mkdir(path.dirname(logoTarget), { recursive: true });
    await fs.writeFile(logoTarget, logoFile);
  }
  if (localImages.files.length > 0) {
    const sourceDir = imagesDir(root);
    const targetDir = path.join(dist, 'images');
    await fs.mkdir(targetDir, { recursive: true });
    await Promise.all(
      localImages.files.map((file) => fs.copyFile(path.join(sourceDir, file), path.join(targetDir, file))),
    );
  }

  const writes = [];
  const write = (relativePath, content) => {
    writes.push(writeFileAtomic(path.join(dist, relativePath), content));
  };

  write('index.html', renderHome(ctx));
  for (const post of posts) {
    write(path.join('posts', post.slug, 'index.html'), renderPost(ctx, post));
  }
  write('feed.xml', renderFeed(ctx));
  write('robots.txt', renderRobots(ctx));
  write('404.html', renderNotFound(ctx));
  write('.nojekyll', '');
  if (siteUrl) write('sitemap.xml', renderSitemap(ctx));
  if (config.cname) write('CNAME', `${config.cname}\n`);
  await Promise.all(writes);

  log(
    `✓ 构建完成：${posts.length} 篇文章、首页、feed.xml${siteUrl ? '、sitemap.xml' : ''} → ${path.relative(root, dist) || 'dist'}/`,
  );
  log(`  站点标题：${siteTitle}${siteUrl ? ` · ${siteUrl}` : ''}`);
  if (!siteUrl) {
    log('  提示：未设置 SITE_URL，已跳过 sitemap.xml（在 GitHub Actions 中会根据仓库自动推导站点地址）。');
  }

  return { dist, posts: posts.length, siteUrl, basePath, title: siteTitle, author: siteAuthor };
}

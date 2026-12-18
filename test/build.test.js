import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildSite, contentHash } from '../src/build.js';
import { serializePost } from '../src/content.js';
import { IMG_1, IMG_2, IMG_3, AUTHOR_A, AUTHOR_B, TOKEN, PROJECT_ROOT, withTempDir } from '../test-support/helpers.js';

const SLUG_A = '2026-12-16-v2-50';
const SLUG_B = '2026-06-28-v1-53';

const postA = {
  title: '把代币 & 付给 <让它更值钱> 的人',
  titleSource: 'excerpt',
  date: '2026-12-16T06:05:47.000Z',
  slug: SLUG_A,
  actionKey: 'v2-50',
  actionId: '50',
  author: AUTHOR_A,
  authorName: 'Luyao',
  uri: 'ar://' + 'X'.repeat(43),
  source: `https://bodhi.wtf/token/${TOKEN}/v2-50`,
  excerpt: '把代币，付给让它更值钱的人。 & <摘要>',
  images: [IMG_1, IMG_3],
  quote: {
    actionKey: 'v2-47',
    creator: AUTHOR_B,
    authorName: 'Tim',
    excerpt: '被引用 <b>内容</b> & 更多',
    url: `https://bodhi.wtf/token/${TOKEN}/v2-47`,
  },
  body: [
    '> 把代币，付给让它更值钱的人。',
    '',
    '## 小标题',
    '',
    '正文含 **加粗**、`inline`，还有 [Bodhi](https://bodhi.wtf) 与 <script>alert(1)</script>。',
    '',
    `![图一](ar://${IMG_1})`,
    '',
    '```js',
    'const answer = 42;',
    '```',
  ].join('\n'),
};

const postB = {
  title: '一座没有市长的城市',
  titleSource: 'line',
  date: '2026-06-28T18:00:00.000Z',
  slug: SLUG_B,
  actionKey: 'v1-53',
  actionId: '53',
  author: AUTHOR_B,
  authorName: null,
  uri: 'ar://' + 'Y'.repeat(43),
  source: `https://bodhi.wtf/token/${TOKEN}/v1-53`,
  excerpt: '虽然目前 Bodhi 代币下还只能靠我自己做点什么。',
  images: [],
  quote: null,
  body: [
    '| 功能 | 状态 |',
    '| --- | --- |',
    '| 同步 | 完成 |',
    '',
    '- [x] 已完成',
    '- [ ] 未完成',
  ].join('\n'),
};

async function seedProject(root, posts = [postA, postB]) {
  const dir = path.join(root, 'content', 'posts');
  await mkdir(dir, { recursive: true });
  for (const post of posts) {
    await writeFile(path.join(dir, `${post.slug}.md`), serializePost(post));
  }
  await writeFile(
    path.join(root, 'content', 'site.json'),
    `${JSON.stringify({ token: TOKEN, tokenName: 'Bodhi', tokenSymbol: 'BODHI', postCount: posts.length, names: {} }, null, 2)}\n`,
  );
}

const fullEnv = {
  TOKEN,
  AUTHORS: AUTHOR_A,
  SITE_TITLE: '我的博客',
  SITE_DESCRIPTION: '描述 <test> & more',
  SITE_LOGO: 'https://example.com/logo.png',
  SITE_LINK_COLOR: '#61b04b',
  SHOW_QUOTES: 'true',
  SITE_URL: 'https://example.com/blog',
  CNAME: 'blog.example.com',
  SITE_REPO: 'https://github.com/example/blog',
};

test('buildSite renders pages, feed, sitemap, robots, CNAME and assets from content/', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    const logs = [];
    const result = await buildSite({ root, assetRoot: PROJECT_ROOT, env: fullEnv, log: (line) => logs.push(line) });
    assert.equal(result.posts, 2);
    assert.equal(result.title, '我的博客');
    assert.equal(result.siteUrl, 'https://example.com/blog');
    assert.equal(result.basePath, '/blog');

    const dist = path.join(root, 'dist');
    const file = (rel) => readFile(path.join(dist, rel), 'utf8');
    const index = await file('index.html');
    const pageA = await file(path.join('posts', SLUG_A, 'index.html'));
    const pageB = await file(path.join('posts', SLUG_B, 'index.html'));
    const notFound = await file('404.html');
    const feed = await file('feed.xml');
    const sitemap = await file('sitemap.xml');
    const robots = await file('robots.txt');

    // Assets + marker files
    for (const rel of ['assets/style.css', 'assets/app.js', 'favicon.svg', '.nojekyll', 'CNAME', 'robots.txt']) {
      assert.ok(existsSync(path.join(dist, rel)), `missing dist/${rel}`);
    }
    assert.equal(await file('CNAME'), 'blog.example.com\n');
    assert.ok(logs.some((line) => line.includes('构建完成')));

    // Home page
    assert.match(index, /<html lang="zh-CN">/);
    assert.ok(index.includes('<title>我的博客</title>'));
    assert.ok(index.includes('<link rel="canonical" href="https://example.com/blog/">'));
    assert.ok(index.includes('href="./feed.xml"'));
    assert.ok(index.includes('href="./assets/style.css?v='));
    assert.ok(index.includes(`src="./assets/app.js?v=${contentHash(await readFile(path.join(PROJECT_ROOT, 'assets/app.js'), 'utf8'))}"`));
    assert.ok(index.includes('<img class="brand-mark" src="https://example.com/logo.png" alt="" decoding="async">'));
    assert.ok(index.includes('<style>:root{--link-color:#61b04b;--link-hover:#61b04b;}</style>'));
    assert.ok(index.includes('data-theme-toggle'));
    assert.ok(index.includes('描述 &lt;test&gt; &amp; more'));
    assert.ok(index.includes('<p class="site-tagline">描述 &lt;test&gt; &amp; more</p>'));
    assert.ok(index.includes(`href="posts/${SLUG_A}/"`));
    assert.ok(index.includes(`href="posts/${SLUG_B}/"`));
    assert.ok(index.includes('2026-12-16'));
    assert.ok(index.includes('2026-06-28'), 'date should be formatted in UTC');
    assert.ok(index.includes('把代币 &amp; 付给 &lt;让它更值钱&gt; 的人'));
    assert.match(
      index,
      new RegExp(
        `<li class="post-item"><a class="post-link" href="posts/${SLUG_A}/">[^<]+</a><time class="post-date" datetime="2026-12-16T06:05:47\\.000Z">2026-12-16</time></li>`,
      ),
      'date should render below the post title',
    );
    assert.ok(
      index.includes(
        `<p class="footer-powered">Powered by <a href="https://github.com/example/blog" target="_blank" rel="noopener">BB</a> &amp; <a href="https://bodhi.wtf/token/${TOKEN}" target="_blank" rel="noopener">Bodhi</a></p>`,
      ),
    );
    assert.ok(!index.includes('data-search'), 'search box appears once there are at least 8 posts');
    assert.ok(!index.includes('href="/'), 'home links must stay relative');

    // Post A
    assert.ok(pageA.includes('<title>把代币 &amp; 付给 &lt;让它更值钱&gt; 的人 · 我的博客</title>'));
    assert.ok(pageA.includes(`<link rel="canonical" href="https://example.com/blog/posts/${SLUG_A}/">`));
    assert.ok(pageA.includes('<meta property="og:type" content="article">'));
    assert.ok(pageA.includes('<meta property="og:image" content="https://cdn.bodhi.wtf/' + IMG_1 + '?optimizer=image&amp;width=1240">'));
    assert.ok(pageA.includes('href="../../assets/style.css?v='));
    assert.ok(pageA.includes(`src="../../assets/app.js?v=`));
    assert.ok(pageA.includes('href="../../feed.xml"'));
    assert.ok(!pageA.includes('post-author'));
    assert.ok(!pageA.includes('约 1 分钟'));
    assert.match(
      pageA,
      /<header class="post-header">\s*<h1 class="post-title">[^<]*<\/h1>\s*<time class="post-date" datetime="2026-12-16T06:05:47\.000Z">2026-12-16<\/time>\s*<\/header>/,
      'post date should render below the title',
    );
    assert.ok(pageA.includes('class="heading-anchor"'), 'heading anchors should be rendered');
    assert.ok(pageA.includes('<div class="table-wrap">') === false);
    assert.ok(pageA.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!pageA.includes('<script>alert(1)</script>'));
    assert.ok(pageA.includes(`src="https://cdn.bodhi.wtf/${IMG_1}?optimizer=image&amp;width=1240"`));
    assert.ok(pageA.includes(`data-full="https://cdn.bodhi.wtf/${IMG_1}?optimizer=image&amp;width=2048"`));
    assert.ok(pageA.includes(`data-fallback="https://arweave.net/${IMG_1}"`));
    assert.equal(pageA.split(IMG_1).length - 1, 4, 'og:image + src/data-full/data-fallback of the single body image');
    assert.ok(pageA.includes('class="gallery is-single"'));
    assert.ok(pageA.includes(`src="https://cdn.bodhi.wtf/${IMG_3}?optimizer=image&amp;width=1240"`));
    assert.ok(pageA.includes('class="quote-card"'));
    assert.ok(pageA.includes('被引用 &lt;b&gt;内容&lt;/b&gt; &amp; 更多'));
    assert.ok(pageA.includes(`href="https://bodhi.wtf/token/${TOKEN}/v2-47"`));
    assert.ok(!pageA.includes('在 Bodhi 查看原文'));
    assert.ok(!pageA.includes('← 全部文章'));
    assert.ok(!pageA.includes('post-footer'));
    assert.ok(pageA.includes('<pre class="code-block" tabindex="0" data-lang="js">'));
    assert.ok(pageA.includes('hljs-'));
    assert.ok(pageA.includes('<dialog class="lightbox" id="lightbox"'));

    // Post B: title + date, table + task list, no quote/gallery
    assert.ok(pageB.includes('<time class="post-date" datetime="2026-06-28T18:00:00.000Z">2026-06-28</time>'));
    assert.ok(pageB.includes('<div class="table-wrap"><table>'));
    assert.ok(pageB.includes('type="checkbox"'));
    assert.ok(pageB.includes('class="task-list-item enabled"'));
    assert.ok(pageB.includes('class="task-list-item-checkbox"'));
    assert.ok(!pageB.includes('quote-card'));
    assert.ok(!pageB.includes('class="gallery'));

    // 404 uses the absolute site base path
    assert.ok(notFound.includes('href="/blog/"'));
    assert.ok(notFound.includes('href="/blog/assets/style.css?v='));
    assert.ok(notFound.includes('404'));

    // Feed
    assert.ok(feed.startsWith('<?xml version="1.0" encoding="utf-8"?>'));
    assert.ok(feed.includes('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-CN">'));
    assert.equal(feed.match(/<entry>/g)?.length, 2);
    assert.ok(feed.includes('href="https://example.com/blog/posts/' + SLUG_A + '/"'));
    assert.ok(feed.includes('<title>把代币 &amp; 付给 &lt;让它更值钱&gt; 的人</title>'));
    assert.ok(feed.includes('href="https://example.com/blog/feed.xml"'));
    assert.ok(!feed.includes('<content'));
    assert.ok(feed.includes('<updated>2026-12-16T06:05:47.000Z</updated>'));

    // Sitemap / robots
    assert.ok(sitemap.includes('<loc>https://example.com/blog/</loc>'));
    assert.ok(sitemap.includes(`<loc>https://example.com/blog/posts/${SLUG_A}/</loc><lastmod>2026-12-16</lastmod>`));
    assert.ok(sitemap.includes(`<loc>https://example.com/blog/posts/${SLUG_B}/</loc><lastmod>2026-06-28</lastmod>`));
    assert.ok(robots.includes('Sitemap: https://example.com/blog/sitemap.xml'));
  });
});

test('buildSite works without any sync configuration and with empty content', async () => {
  await withTempDir(async (root) => {
    const logs = [];
    const result = await buildSite({ root, assetRoot: PROJECT_ROOT, env: {}, log: (line) => logs.push(line) });
    const dist = path.join(root, 'dist');
    const file = (rel) => readFile(path.join(dist, rel), 'utf8');

    assert.equal(result.posts, 0);
    assert.equal(result.title, 'Bodhi Blog');
    assert.equal(result.siteUrl, '');
    assert.equal(result.basePath, '');
    assert.ok(!existsSync(path.join(dist, 'sitemap.xml')));
    assert.ok(!existsSync(path.join(dist, 'CNAME')));
    assert.ok(logs.some((line) => line.includes('SITE_URL')));

    const index = await file('index.html');
    assert.ok(index.includes('还没有文章。'));
    assert.ok(!index.includes('class="brand-mark"'));
    assert.ok(!index.includes('--link-color:'));
    assert.ok(!index.includes('class="site-tagline"'));
    assert.ok(!index.includes('data-search'));
    assert.ok(!index.includes('<link rel="canonical"'));
    assert.ok(index.includes('<p class="footer-powered">Powered by <a href="https://github.com/timqian/bb"'));
    assert.ok(index.includes('>Bodhi</a></p>'));

    const notFound = await file('404.html');
    assert.ok(notFound.includes('href="/"'));

    const feed = await file('feed.xml');
    assert.ok(feed.includes('<id>http://localhost:4321/</id>'));
    assert.equal(feed.match(/<entry>/g), null);

    const robots = await file('robots.txt');
    assert.ok(!robots.includes('Sitemap:'));
  });
});

test('buildSite renders the search box when there are at least 8 posts', async () => {
  await withTempDir(async (root) => {
    const many = Array.from({ length: 8 }, (_, i) => {
      const day = String(i + 1).padStart(2, '0');
      return {
        title: `文章 ${i + 1}`,
        titleSource: 'line',
        date: `2026-01-${day}T12:00:00.000Z`,
        slug: `2026-01-${day}-v2-${i + 1}`,
        actionKey: `v2-${i + 1}`,
        actionId: String(i + 1),
        author: AUTHOR_A,
        authorName: 'Luyao',
        uri: `ar://${'Z'.repeat(43)}`,
        source: `https://bodhi.wtf/token/${TOKEN}/v2-${i + 1}`,
        excerpt: '摘要',
        images: [],
        quote: null,
        body: '正文',
      };
    });
    await seedProject(root, many);
    await buildSite({ root, assetRoot: PROJECT_ROOT, env: {} });
    const index = await readFile(path.join(root, 'dist', 'index.html'), 'utf8');
    assert.ok(index.includes('data-search'));
    assert.ok(index.includes('data-post-list'));
    assert.ok(index.includes('data-post-empty'));
    assert.ok(index.includes('placeholder="搜索标题…"'));
  });
});

test('buildSite uses token name from site.json and authors from AUTHORS as defaults', async () => {
  await withTempDir(async (root) => {
    const dir = path.join(root, 'content', 'posts');
    await mkdir(dir, { recursive: true });
    await writeFile(
      path.join(root, 'content', 'site.json'),
      JSON.stringify({ token: TOKEN, tokenName: 'Bodhi', postCount: 0, names: { [AUTHOR_A]: 'Luyao' } }),
    );
    const result = await buildSite({
      root,
      assetRoot: PROJECT_ROOT,
      env: { AUTHORS: `${AUTHOR_B}, ${AUTHOR_A}` },
    });
    assert.equal(result.title, 'Bodhi');
    assert.equal(result.author, `0x6661…3F6E、Luyao`);
    const index = await readFile(path.join(root, 'dist', 'index.html'), 'utf8');
    assert.ok(index.includes('<title>Bodhi</title>'));
    assert.ok(index.includes('href="/"') === false);
  });
});

test('buildSite rejects duplicate slugs with a clear error', async () => {
  await withTempDir(async (root) => {
    const dir = path.join(root, 'content', 'posts');
    await mkdir(dir, { recursive: true });
    const dup = { ...postB, slug: 'dup-slug' };
    await writeFile(path.join(dir, 'a.md'), serializePost({ ...dup, title: '甲的标题' }));
    await writeFile(path.join(dir, 'b.md'), serializePost({ ...dup, title: '乙的标题' }));
    await assert.rejects(() => buildSite({ root, env: {} }), /重复的文章 slug：dup-slug/);
  });
});

test('buildSite copies a local SITE_LOGO from assets/ and resolves it relative to each page', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    await mkdir(path.join(root, 'assets'), { recursive: true });
    const logoSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
    await writeFile(path.join(root, 'assets', 'custom-logo.svg'), logoSvg);
    await buildSite({ root, assetRoot: PROJECT_ROOT, env: { ...fullEnv, SITE_LOGO: 'assets/custom-logo.svg' } });
    const dist = path.join(root, 'dist');
    const index = await readFile(path.join(dist, 'index.html'), 'utf8');
    const post = await readFile(path.join(dist, 'posts', SLUG_A, 'index.html'), 'utf8');
    assert.ok(index.includes('<img class="brand-mark" src="./assets/custom-logo.svg" alt="" decoding="async">'));
    assert.ok(post.includes('<img class="brand-mark" src="../../assets/custom-logo.svg" alt="" decoding="async">'));
    assert.equal(await readFile(path.join(dist, 'assets', 'custom-logo.svg'), 'utf8'), logoSvg);
  });
});

test('buildSite skips posts matching IGNORE_POSTS', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    const result = await buildSite({
      root,
      assetRoot: PROJECT_ROOT,
      env: { ...fullEnv, IGNORE_POSTS: postA.actionKey },
    });
    assert.equal(result.posts, 1);
    const dist = path.join(root, 'dist');
    const index = await readFile(path.join(dist, 'index.html'), 'utf8');
    const feed = await readFile(path.join(dist, 'feed.xml'), 'utf8');
    assert.ok(!index.includes(`href="posts/${SLUG_A}/"`));
    assert.ok(index.includes(`href="posts/${SLUG_B}/"`));
    assert.ok(!existsSync(path.join(dist, 'posts', SLUG_A, 'index.html')));
    assert.ok(existsSync(path.join(dist, 'posts', SLUG_B, 'index.html')));
    assert.equal(feed.match(/<entry>/g)?.length, 1);
  });
});

test('buildSite hides quote-of-others posts by default unless SHOW_QUOTES is enabled', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    const { SHOW_QUOTES, ...envWithoutQuotes } = fullEnv;
    const hidden = await buildSite({ root, assetRoot: PROJECT_ROOT, env: envWithoutQuotes });
    assert.equal(hidden.posts, 1);
    const dist = path.join(root, 'dist');
    const index = await readFile(path.join(dist, 'index.html'), 'utf8');
    assert.ok(!index.includes(`href="posts/${SLUG_A}/"`));
    assert.ok(index.includes(`href="posts/${SLUG_B}/"`));
    assert.ok(!existsSync(path.join(dist, 'posts', SLUG_A, 'index.html')));

    const shown = await buildSite({ root, assetRoot: PROJECT_ROOT, env: fullEnv });
    assert.equal(shown.posts, 2);
    const shownIndex = await readFile(path.join(path.join(root, 'dist'), 'index.html'), 'utf8');
    assert.ok(shownIndex.includes(`href="posts/${SLUG_A}/"`));
  });
});

test('buildSite pins a post as the About link left of RSS when ABOUT_POST is configured', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    for (const value of [SLUG_B, postB.actionKey, postB.uri]) {
      await buildSite({ root, assetRoot: PROJECT_ROOT, env: { ...fullEnv, ABOUT_POST: value } });
      const dist = path.join(root, 'dist');
      const index = await readFile(path.join(dist, 'index.html'), 'utf8');
      const pageA = await readFile(path.join(dist, 'posts', SLUG_A, 'index.html'), 'utf8');
      assert.ok(
        index.includes(
          `<a class="header-link" href="./posts/${SLUG_B}/">About</a><a class="icon-btn" href="./feed.xml"`,
        ),
        `expected relative About link before RSS for ABOUT_POST=${value}`,
      );
      assert.ok(
        pageA.includes(
          `<a class="header-link" href="../../posts/${SLUG_B}/">About</a><a class="icon-btn" href="../../feed.xml"`,
        ),
      );
    }
  });
});

test('buildSite omits the About link when ABOUT_POST does not match any visible post', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    for (const value of ['', 'v2-404', postB.slug]) {
      const env = { ...fullEnv, ABOUT_POST: value };
      if (value === postB.slug) env.IGNORE_POSTS = postB.slug;
      await buildSite({ root, assetRoot: PROJECT_ROOT, env });
      const index = await readFile(path.join(root, 'dist', 'index.html'), 'utf8');
      assert.ok(!index.includes('class="header-link"'), `unexpected About link for ABOUT_POST=${value}`);
    }
  });
});

test('buildSite applies custom SITE_SELECTION_COLOR together with link color', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    await buildSite({
      root,
      assetRoot: PROJECT_ROOT,
      env: { ...fullEnv, SITE_SELECTION_COLOR: '#d9d9d9' },
    });
    const index = await readFile(path.join(root, 'dist', 'index.html'), 'utf8');
    assert.ok(
      index.includes(
        '<style>:root{--link-color:#61b04b;--link-hover:#61b04b;--selection:#d9d9d9;}</style>',
      ),
    );
  });
});

test('buildSite serves mirrored images from the repo and uses them for post images and og:image', async () => {
  await withTempDir(async (root) => {
    await seedProject(root);
    const imageSourceDir = path.join(root, 'content', 'images');
    await mkdir(imageSourceDir, { recursive: true });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    await writeFile(path.join(imageSourceDir, `${IMG_1}.png`), png);
    await writeFile(path.join(imageSourceDir, `${IMG_3}.jpg`), jpg);

    await buildSite({ root, assetRoot: PROJECT_ROOT, env: fullEnv });
    const dist = path.join(root, 'dist');
    assert.deepEqual(await readFile(path.join(dist, 'images', `${IMG_1}.png`)), png);
    assert.deepEqual(await readFile(path.join(dist, 'images', `${IMG_3}.jpg`)), jpg);

    const pageA = await readFile(path.join(dist, 'posts', SLUG_A, 'index.html'), 'utf8');
    assert.ok(pageA.includes(`<meta property="og:image" content="https://example.com/blog/images/${IMG_1}.png">`));
    assert.ok(pageA.includes(`src="../../images/${IMG_1}.png"`));
    assert.ok(pageA.includes(`data-full="../../images/${IMG_1}.png"`));
    assert.ok(pageA.includes(`data-fallback="https://arweave.net/${IMG_1}"`));
    assert.ok(pageA.includes(`src="../../images/${IMG_3}.jpg"`));
    assert.ok(pageA.includes(`data-full="../../images/${IMG_3}.jpg"`));
    assert.ok(!pageA.includes(`https://cdn.bodhi.wtf/${IMG_1}`));
    assert.ok(!pageA.includes(`https://cdn.bodhi.wtf/${IMG_3}`));
  });
});

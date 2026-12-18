import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdown } from '../src/markdown.js';
import {
  buildPost,
  buildSlug,
  emptyNameMap,
  extractTitle,
  lookupName,
  mergeNames,
  normalizeImageIds,
  TITLE_LINE_MAX,
} from '../src/normalize.js';
import {
  loadConfig,
  parseAuthors,
  parseIgnoreList,
  isIgnoredPost,
  isQuoteOfOtherPerson,
  ConfigError,
  assertSyncConfig,
} from '../src/config.js';
import { resolveEnv } from '../src/env.js';
import { AUTHOR_A, AUTHOR_B, IMG_1, IMG_2, IMG_3, TOKEN, makeAction, withTempDir } from '../test-support/helpers.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const md = createMarkdown();

test('extractTitle: ATX heading is removed from the body', () => {
  const result = extractTitle(md, '\n# 我的标题 #\n\n正文第一段。\n');
  assert.equal(result.title, '我的标题');
  assert.equal(result.titleSource, 'heading');
  assert.equal(result.body, '正文第一段。');
});

test('extractTitle: setext heading is removed from the body', () => {
  const result = extractTitle(md, '主标题\n===\n\n正文\n');
  assert.equal(result.title, '主标题');
  assert.equal(result.titleSource, 'heading');
  assert.equal(result.body, '正文');
});

test('extractTitle: short first line becomes title and is stripped; trailing colon is dropped', () => {
  const result = extractTitle(md, '今晚聊三件事：\n\n第一件事\n\n第二件事\n');
  assert.equal(result.title, '今晚聊三件事');
  assert.equal(result.titleSource, 'line');
  assert.equal(result.body, '第一件事\n\n第二件事');
});

test('extractTitle: short line ending with a continuation comma stays in the body', () => {
  const text = '前天在酒店里蹬完了上个周期剩余的一堆 ai 用量，\n\n除了做审计研究之外。';
  const result = extractTitle(md, text);
  assert.equal(result.body, text);
  assert.equal(result.titleSource, 'excerpt');
  assert.ok(result.title.startsWith('前天在酒店里'));
});

test('extractTitle: long first line uses first sentence as title and keeps the body', () => {
  const body = '今天最大的收获，是终于找到一句可以概括 Bodhi 的话。老实说，我已经寻找了很久，但之前怎么讲大家都很难一下听明白。';
  const result = extractTitle(md, body);
  assert.equal(result.title, '今天最大的收获，是终于找到一句可以概括 Bodhi 的话。');
  assert.equal(result.titleSource, 'excerpt');
  assert.equal(result.body, body);
});

test('extractTitle: long first line without an early sentence is truncated and keeps the body', () => {
  const body = '这是一个没有任何标点符号的特别长的开头句子'
    + '并且它一直持续下去直到超过标题最大长度限制我们还要继续写更多的内容来确保它确实被截断而不是完整保留下来';
  const result = extractTitle(md, body);
  assert.equal(result.titleSource, 'excerpt');
  assert.ok(Array.from(result.title).length <= TITLE_LINE_MAX + 1, `title too long: ${result.title}`);
  assert.ok(result.title.endsWith('…'));
  assert.equal(result.body, body);
});

test('extractTitle: a blockquote first line is kept in the body and excerpt is used', () => {
  const body = '> 把代币，付给让它更值钱的人。\n\n老实说，我已经寻找了很久。';
  const result = extractTitle(md, body);
  assert.equal(result.body, body);
  assert.equal(result.titleSource, 'excerpt');
  assert.ok(result.title.startsWith('把代币，付给让它更值钱的人。'));
});

test('extractTitle: empty markdown falls back to fallbackTitle', () => {
  const result = extractTitle(md, '   \n\n', { fallbackTitle: '未命名 · 2026-01-01' });
  assert.equal(result.title, '未命名 · 2026-01-01');
  assert.equal(result.body, '');
});

test('buildSlug uses the UTC date', () => {
  assert.equal(buildSlug('2026-12-16T06:05:47.000Z'), '2026-12-16');
  assert.equal(buildSlug('2026-06-28T23:59:59.000Z'), '2026-06-28');
  assert.equal(buildSlug('2026-01-02T00:00:00.000Z'), '2026-01-02');
});

test('parseAuthors handles lists, duplicates, all and invalid addresses', () => {
  const ok = parseAuthors(`${AUTHOR_A}, ${AUTHOR_B.toLowerCase()} ${AUTHOR_A}`);
  assert.deepEqual(ok.authors, [AUTHOR_A, AUTHOR_B.toLowerCase()]);
  assert.equal(ok.authorsAll, false);
  assert.deepEqual(ok.problems, []);

  const all = parseAuthors('all');
  assert.equal(all.authorsAll, true);
  assert.deepEqual(all.problems, []);
  assert.equal(parseAuthors('*').authorsAll, true);

  const empty = parseAuthors('');
  assert.equal(empty.problems.length, 1);
  assert.match(empty.problems[0], /缺少 AUTHORS/);

  const bad = parseAuthors('0x123, nope');
  assert.equal(bad.authors.length, 0);
  assert.equal(bad.problems.length, 2);
});

test('loadConfig derives site URL and repo URL from GitHub environment', () => {
  const config = loadConfig({
    TOKEN,
    AUTHORS: AUTHOR_A,
    GITHUB_REPOSITORY: 'Alice/my-blog',
  });
  assert.deepEqual(config.problems, []);
  assert.equal(config.siteUrl, 'https://alice.github.io/my-blog');
  assert.equal(config.repoUrl, 'https://github.com/Alice/my-blog');
  assert.equal(config.siteLang, 'zh-CN');
  assert.equal(config.apiBase, 'https://api.bodhi.wtf/v1');
  assert.equal(config.siteLogo, '');
});

test('loadConfig accepts URL or assets/ path for SITE_LOGO and rejects unsafe paths', () => {
  const remote = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SITE_LOGO: 'https://example.com/logo.png' });
  assert.equal(remote.siteLogo, 'https://example.com/logo.png');
  assert.deepEqual(remote.problems, []);

  const local = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SITE_LOGO: './assets/logo.svg' });
  assert.equal(local.siteLogo, './assets/logo.svg');
  assert.deepEqual(local.problems, []);

  const bad = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SITE_LOGO: '../secret.txt' });
  assert.ok(bad.problems.some((problem) => problem.includes('SITE_LOGO')));
});

test('parseIgnoreList / isIgnoredPost match actionKey, slug and URI', () => {
  assert.deepEqual(parseIgnoreList(' v2-2, 2026-12-18-2  ar://ABC v2-2 '), ['v2-2', '2026-12-18-2', 'ar://ABC']);
  const config = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, IGNORE_POSTS: 'v2-2, 2026-12-18-2' });
  assert.deepEqual(config.ignoredPosts, ['v2-2', '2026-12-18-2']);
  const set = new Set(config.ignoredPosts.map((value) => value.toLowerCase()));
  assert.equal(isIgnoredPost(set, { actionKey: 'V2-2' }), true);
  assert.equal(isIgnoredPost(set, { slug: '2026-12-18-2' }), true);
  assert.equal(isIgnoredPost(set, { uri: 'ar://abc' }), false);
  assert.equal(isIgnoredPost(set, { actionKey: 'v2-3', slug: '2026-12-18-3' }), false);
});

test('loadConfig reads ABOUT_POST', () => {
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A }).aboutPost, '');
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A, ABOUT_POST: ' 2026-12-18 ' }).aboutPost, '2026-12-18');
});

test('loadConfig reads MIRROR_IMAGES (default false, LOCAL_IMAGES alias)', () => {
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A }).mirrorImages, false);
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A, MIRROR_IMAGES: 'false' }).mirrorImages, false);
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A, MIRROR_IMAGES: 'true' }).mirrorImages, true);
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A, LOCAL_IMAGES: '1' }).mirrorImages, true);
});

test('isQuoteOfOtherPerson distinguishes quotes of others from self quotes', () => {
  assert.equal(isQuoteOfOtherPerson({ creator: AUTHOR_B, excerpt: 'x' }, AUTHOR_A), true);
  assert.equal(isQuoteOfOtherPerson({ creator: AUTHOR_A, excerpt: 'x' }, AUTHOR_A), false);
  assert.equal(isQuoteOfOtherPerson({ excerpt: 'x' }, AUTHOR_A), true);
  assert.equal(isQuoteOfOtherPerson(null, AUTHOR_A), false);
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A }).showQuotes, false);
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SHOW_QUOTES: 'true' }).showQuotes, true);
  assert.equal(loadConfig({ TOKEN, AUTHORS: AUTHOR_A, INCLUDE_QUOTES: '1' }).showQuotes, true);
});

test('loadConfig accepts SITE_LINK_COLOR (or LINK_COLOR) as a hex color', () => {
  const site = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SITE_LINK_COLOR: '#61b04b' });
  assert.equal(site.siteLinkColor, '#61b04b');
  assert.deepEqual(site.problems, []);

  const alias = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, LINK_COLOR: '#abc' });
  assert.equal(alias.siteLinkColor, '#abc');

  const bad = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SITE_LINK_COLOR: 'red' });
  assert.ok(bad.problems.some((problem) => problem.includes('SITE_LINK_COLOR')));
});

test('loadConfig accepts SITE_SELECTION_COLOR (or SELECTION_COLOR) as a hex color', () => {
  const site = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SITE_SELECTION_COLOR: '#d9d9d9' });
  assert.equal(site.siteSelectionColor, '#d9d9d9');
  assert.deepEqual(site.problems, []);

  const alias = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SELECTION_COLOR: '#abc' });
  assert.equal(alias.siteSelectionColor, '#abc');

  const bad = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, SITE_SELECTION_COLOR: 'yellow' });
  assert.ok(bad.problems.some((problem) => problem.includes('SITE_SELECTION_COLOR')));
});

test('loadConfig: SITE_URL wins over CNAME and repository, CNAME trailing slash normalized', () => {
  const withCname = loadConfig({
    TOKEN,
    AUTHORS: AUTHOR_A,
    CNAME: 'blog.example.com/',
    GITHUB_REPOSITORY: 'alice/blog',
  });
  assert.equal(withCname.cname, 'blog.example.com');
  assert.equal(withCname.siteUrl, 'https://blog.example.com');

  const explicit = loadConfig({
    TOKEN,
    AUTHORS: AUTHOR_A,
    CNAME: 'blog.example.com',
    SITE_URL: 'https://custom.example.com/',
  });
  assert.equal(explicit.siteUrl, 'https://custom.example.com');

  const userSite = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, GITHUB_REPOSITORY: 'alice/alice.github.io' });
  assert.equal(userSite.siteUrl, 'https://alice.github.io');
});

test('loadConfig surfaces sync problems; offline builds simply ignore them', () => {
  const missingToken = loadConfig({ AUTHORS: 'all' });
  assert.equal(missingToken.problems.length, 1);
  assert.match(missingToken.problems[0], /缺少 TOKEN/);
  assert.equal(missingToken.siteUrl, '');

  const bad = loadConfig({ TOKEN: 'nope', AUTHORS: 'bad', SITE_URL: 'ftp://x' });
  assert.equal(bad.problems.length, 3);
  assert.throws(() => assertSyncConfig(bad), ConfigError);
});

test('resolveEnv merges .env with non-empty process env taking precedence', async () => {
  await withTempDir(async (root) => {
    await mkdir(root, { recursive: true });
    await writeFile(path.join(root, '.env'), 'TOKEN=from-file\nAUTHORS=file-author\nSITE_TITLE=File Title\n');
    const env = resolveEnv({ root, env: { TOKEN: '', AUTHORS: 'from-env' } });
    assert.equal(env.TOKEN, 'from-file');
    assert.equal(env.AUTHORS, 'from-env');
    assert.equal(env.SITE_TITLE, 'File Title');

    const empty = resolveEnv({ root: path.join(root, 'missing'), env: {} });
    assert.deepEqual(empty, {});
  });
});

test('name map helpers are case-insensitive and ignore blanks', () => {
  const names = emptyNameMap();
  mergeNames(names, { [AUTHOR_A]: ' Luyao ', [AUTHOR_B]: '', bad: 123 });
  assert.equal(lookupName(names, AUTHOR_A.toLowerCase()), 'Luyao');
  assert.equal(lookupName(names, AUTHOR_B), '');
  assert.equal(lookupName({ [AUTHOR_A]: 'Luyao' }, AUTHOR_A.toLowerCase()), 'Luyao');
  assert.equal(lookupName(names, ''), '');
});

test('normalizeImageIds filters invalid ids, dedupes and caps at four', () => {
  const ids = normalizeImageIds([IMG_1, 'bad', IMG_1], [IMG_2, IMG_3, 'A'.repeat(43), 'B'.repeat(43), 'C'.repeat(43)]);
  assert.equal(ids.length, 4);
  assert.deepEqual(ids.slice(0, 3), [IMG_1, IMG_2, IMG_3]);
});

test('buildPost extracts title, quote, excerpt, images and source links', () => {
  const config = loadConfig({ TOKEN, AUTHORS: AUTHOR_A, BODHI_WEB_BASE: 'https://bodhi.wtf/' });
  const names = new Map([[AUTHOR_A.toLowerCase(), 'Luyao'], [AUTHOR_B.toLowerCase(), 'Tim']]);
  const action = makeAction({
    actionKey: 'v2-49',
    creator: AUTHOR_A,
    createdAt: 1797098366,
    uri: 'ar://' + 'X'.repeat(43),
  });
  const detail = {
    actionKey: 'v2-49',
    actionId: '49',
    creator: AUTHOR_A,
    createdAt: 1797098366,
    body: '试试看点 👆 上面这个被引用的内容\n\n正文段落。',
    images: [IMG_2],
    quote: { actionKey: 'v2-47', creator: AUTHOR_B, excerpt: '**加粗** 的引用内容' },
    uri: action.uri,
  };
  const post = buildPost({
    action,
    detail,
    body: detail.body,
    fallbackImages: [IMG_1],
    nameMap: names,
    config,
    md,
  });
  assert.equal(post.title, '试试看点 👆 上面这个被引用的内容');
  assert.equal(post.titleSource, 'line');
  assert.equal(post.slug, '2026-12-12');
  assert.equal(post.date, new Date(1797098366 * 1000).toISOString());
  assert.equal(post.authorName, 'Luyao');
  assert.equal(post.source, `https://bodhi.wtf/token/${TOKEN}/v2-49`);
  assert.deepEqual(post.images, [IMG_2, IMG_1]);
  assert.equal(post.quote.authorName, 'Tim');
  assert.equal(post.quote.excerpt, '加粗 的引用内容');
  assert.equal(post.quote.url, `https://bodhi.wtf/token/${TOKEN}/v2-47`);
  assert.ok(post.excerpt.startsWith('正文段落。'));
});

test('buildPost uses quote excerpt as fallback title for image-only actions', () => {
  const config = loadConfig({ TOKEN, AUTHORS: 'all' });
  const action = makeAction({ actionKey: 'v2-32', creator: AUTHOR_A, createdAt: 1794386840 });
  const detail = {
    actionKey: 'v2-32',
    creator: AUTHOR_A,
    createdAt: 1794386840,
    body: '',
    images: [IMG_3],
    quote: null,
  };
  const post = buildPost({ action, detail, body: '', nameMap: new Map(), config, md });
  assert.equal(post.title, '未命名 · 2026-11-11');
  assert.equal(post.authorName, null);
  assert.deepEqual(post.images, [IMG_3]);
  assert.equal(post.quote, null);
  assert.equal(post.excerpt, '未命名 · 2026-11-11');
});

test('buildPost validates author address and date', () => {
  const config = loadConfig({ TOKEN, AUTHORS: 'all' });
  assert.throws(
    () => buildPost({ action: makeAction({ actionKey: 'v2-1', creator: 'nope', createdAt: 1794386840 }), body: 'x', nameMap: new Map(), config, md }),
    /作者地址无效/,
  );
  assert.throws(
    () => buildPost({ action: makeAction({ actionKey: 'v2-1', creator: AUTHOR_A, createdAt: 0 }), body: 'x', nameMap: new Map(), config, md }),
    /创建时间无效/,
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sync } from '../src/sync.js';
import { readSiteMeta, readPosts, serializePost } from '../src/content.js';
import { createMockBodhi, makeAction, AUTHOR_A, AUTHOR_B, AUTHOR_C, IMG_1, IMG_2, IMG_3, TOKEN, withTempDir } from '../test-support/helpers.js';

const AR_ID = 'A'.repeat(43);

function envFor(authors = AUTHOR_A) {
  return { TOKEN, AUTHORS: authors, SHOW_QUOTES: 'true' };
}

const actions = [
  makeAction({
    actionKey: 'v2-50',
    creator: AUTHOR_A,
    createdAt: 1797401147,
    body: '# 今天最大的收获\n\n正文 A。\n',
    excerpt: '正文 A。',
  }),
  makeAction({
    actionKey: 'v2-49',
    creator: AUTHOR_A,
    createdAt: 1797098366,
    body: '试试看点 👆 上面这个被引用的内容\n\n正文 B。\n',
    excerpt: '正文 B。',
    images: [IMG_2],
    quote: { actionKey: 'v2-47', creator: AUTHOR_B, excerpt: '被引用 **内容**' },
  }),
  makeAction({
    actionKey: 'v2-45',
    creator: AUTHOR_B,
    createdAt: 1796800000,
    body: 'B 作者的文章\n\n不应该被同步。\n',
  }),
  makeAction({
    actionKey: 'v1-278',
    creator: AUTHOR_A,
    createdAt: 1790000000,
    body: '普通首行\n\n正文 C。\n',
    images: [IMG_1],
  }),
];

test('sync: paginates the list, filters by AUTHORS, writes markdown + site.json', async () => {
  await withTempDir(async (root) => {
    const mock = createMockBodhi({
      actions,
      pageSize: 2,
      tokenName: 'Bodhi',
      names: { [AUTHOR_A]: 'Luyao', [AUTHOR_B]: 'Tim' },
    });
    const result = await sync({ root, env: envFor(), fetchImpl: mock.fetchImpl });

    assert.equal(result.totalActions, 4);
    assert.equal(result.selected, 3);
    assert.deepEqual(mock.listRequests.map((r) => r.start), [0, 2, 4]);
    assert.deepEqual(mock.detailRequests.sort(), ['v1-278', 'v2-49', 'v2-50']);
    assert.equal(result.stats.added, 3);
    assert.equal(result.stats.unchanged, 0);
    assert.deepEqual(result.stats.skipped, []);

    const posts = await readPosts(root);
    assert.deepEqual(posts.map((p) => p.slug), ['2026-12-16', '2026-12-12', '2026-09-21']);
    assert.equal(posts[0].title, '今天最大的收获');
    assert.equal(posts[0].titleSource, 'heading');
    assert.equal(posts[0].body, '正文 A。');
    assert.equal(posts[0].authorName, 'Luyao');
    assert.equal(posts[1].title, '试试看点 👆 上面这个被引用的内容');
    assert.equal(posts[1].quote.authorName, 'Tim');
    assert.equal(posts[1].quote.url, `https://bodhi.wtf/token/${TOKEN}/v2-47`);
    assert.equal(posts[1].quote.excerpt, '被引用 内容');
    assert.deepEqual(posts[1].images, [IMG_2]);

    const rawFirst = await readFile(path.join(root, 'content/posts/2026-12-16.md'), 'utf8');
    assert.match(rawFirst, /^---\ntitle: 今天最大的收获\n/);
    assert.match(rawFirst, /\n---\n\n正文 A。\n$/);

    const meta = await readSiteMeta(root);
    assert.equal(meta.token, TOKEN);
    assert.equal(meta.tokenName, 'Bodhi');
    assert.equal(meta.postCount, 3);
    assert.equal(meta.names[AUTHOR_A.toLowerCase()], 'Luyao');

    // A second sync reuses every stored post: zero detail requests, zero changes.
    const before = mock.detailRequests.length;
    const second = await sync({ root, env: envFor(), fetchImpl: mock.fetchImpl });
    assert.equal(mock.detailRequests.length, before);
    assert.equal(second.stats.reused, 3);
    assert.equal(second.stats.added, 0);
    assert.equal(second.stats.unchanged, 3);
  });
});

test('sync: AUTHORS=all keeps every author and a new action only fetches its own detail', async () => {
  await withTempDir(async (root) => {
    const mock = createMockBodhi({ actions: actions.slice(0, 2), names: { [AUTHOR_A]: 'Luyao' } });
    await sync({ root, env: envFor('all'), fetchImpl: mock.fetchImpl });
    assert.equal(mock.detailRequests.length, 2);

    const added = makeAction({
      actionKey: 'v2-51',
      creator: AUTHOR_B,
      createdAt: 1797500000,
      body: '新文章\n\n内容。\n',
    });
    const mock2 = createMockBodhi({ actions: [...actions.slice(0, 2), actions[2], added], pageSize: 2 });
    const second = await sync({ root, env: envFor('all'), fetchImpl: mock2.fetchImpl });
    assert.deepEqual(mock2.detailRequests.slice().sort(), ['v2-45', 'v2-51']);
    assert.equal(second.stats.added, 2);
    assert.equal(second.stats.reused, 2);
    assert.equal((await readPosts(root)).length, 4);
  });
});

test('sync: prune posts outside the new AUTHORS selection but keep hand-written posts', async () => {
  await withTempDir(async (root) => {
    const mock = createMockBodhi({ actions });
    await sync({ root, env: envFor('all'), fetchImpl: mock.fetchImpl });
    assert.equal((await readPosts(root)).length, 4);

    // A hand-written Markdown file without an actionKey must survive pruning.
    const handmade = '---\ntitle: 手写文章\ndate: 2026-01-01T00:00:00.000Z\n---\n\n手动写的内容。\n';
    await writeFile(path.join(root, 'content/posts/2026-01-01-handmade.md'), handmade);

    const mock2 = createMockBodhi({ actions });
    const result = await sync({ root, env: envFor(AUTHOR_B), fetchImpl: mock2.fetchImpl });
    assert.equal(result.selected, 1);
    assert.equal(result.stats.removed, 3);
    assert.equal(mock2.detailRequests.length, 0);

    const posts = await readPosts(root);
    assert.deepEqual(posts.map((p) => p.title).sort(), ['B 作者的文章', '手写文章'].sort());
    const meta = await readSiteMeta(root);
    assert.equal(meta.postCount, 1);
  });
});

test('sync: falls back to Arweave body when action detail has null body', async () => {
  await withTempDir(async (root) => {
    const action = makeAction({
      actionKey: 'v2-60',
      creator: AUTHOR_A,
      createdAt: 1797600000,
      uri: `ar://${AR_ID}`,
      excerpt: 'ar 摘要',
      noBody: true,
      images: [IMG_1],
    });
    const mock = createMockBodhi({
      actions: [action],
      arweave: {
        [AR_ID]: { version: 1, body: '# Arweave 标题\n\n来自 Arweave 的正文。', images: [IMG_2, 'invalid'] },
      },
    });
    const result = await sync({ root, env: envFor(), fetchImpl: mock.fetchImpl });
    assert.deepEqual(mock.arweaveRequests, [AR_ID]);
    assert.equal(result.stats.added, 1);
    const [post] = await readPosts(root);
    assert.equal(post.title, 'Arweave 标题');
    assert.equal(post.titleSource, 'heading');
    assert.equal(post.body, '来自 Arweave 的正文。');
    assert.equal(post.uri, `ar://${AR_ID}`);
    assert.deepEqual(post.images, [IMG_2, IMG_1]);
  });
});

test('sync: image-only posts are stored and reused on later syncs', async () => {
  await withTempDir(async (root) => {
    const action = makeAction({
      actionKey: 'v2-32',
      creator: AUTHOR_A,
      createdAt: 1794386840,
      body: '',
      images: [IMG_3],
    });
    const mock = createMockBodhi({ actions: [action] });
    await sync({ root, env: envFor('all'), fetchImpl: mock.fetchImpl });
    let [post] = await readPosts(root);
    assert.equal(post.title, '未命名 · 2026-11-11');
    assert.equal(post.body, '');
    assert.deepEqual(post.images, [IMG_3]);
    assert.equal(mock.detailRequests.length, 1);

    const second = await sync({ root, env: envFor('all'), fetchImpl: mock.fetchImpl });
    assert.equal(mock.detailRequests.length, 1, 'stored image-only post should not be fetched again');
    assert.equal(second.stats.reused, 1);
  });
});

test('sync: skips unavailable new actions, keeps the old copy when a known action breaks, reuses unchanged ones', async () => {
  await withTempDir(async (root) => {
    const first = makeAction({ actionKey: 'v2-70', creator: AUTHOR_A, createdAt: 1797700000, body: '# 旧标题\n\n旧正文。' });
    const second = makeAction({ actionKey: 'v2-71', creator: AUTHOR_A, createdAt: 1797600000, body: '第二篇\n\n正文。' });
    const third = makeAction({ actionKey: 'v2-72', creator: AUTHOR_A, createdAt: 1797500000, body: '第三篇\n\n正文。' });
    const mock = createMockBodhi({ actions: [first, second, third] });
    await sync({ root, env: envFor('all'), fetchImpl: mock.fetchImpl });
    assert.equal((await readPosts(root)).length, 3);

    const changedUri = { ...second, uri: `ar://${'B'.repeat(43)}`, noBody: true };
    const unavailableNew = makeAction({
      actionKey: 'v2-73',
      creator: AUTHOR_A,
      createdAt: 1797400000,
      failDetailStatus: 404,
      noBody: true,
    });
    const arweaveMissing = makeAction({
      actionKey: 'v2-74',
      creator: AUTHOR_A,
      createdAt: 1797300000,
      noBody: true,
      uri: `ar://${'C'.repeat(43)}`,
    });
    const mock2 = createMockBodhi({ actions: [first, changedUri, third, unavailableNew, arweaveMissing] });
    const result = await sync({ root, env: envFor('all'), fetchImpl: mock2.fetchImpl });
    assert.equal(result.stats.skipped.length, 2, JSON.stringify(result.stats.skipped));
    assert.equal(result.stats.reused, 3);
    assert.equal(result.stats.removed, 0);
    assert.deepEqual(mock2.detailRequests.slice().sort(), ['v2-71', 'v2-73', 'v2-74']);
    const posts = await readPosts(root);
    assert.equal(posts.length, 3);
    const kept = posts.find((p) => p.actionKey === 'v2-71');
    assert.equal(kept.title, '第二篇');
    assert.equal(kept.body, '正文。');
  });
});

test('sync: stops on a repeated list page and tolerates missing token info', async () => {
  await withTempDir(async (root) => {
    const mock = createMockBodhi({
      actions: actions.slice(0, 3),
      pageSize: 2,
      repeatPage: true,
      tokenInfoStatus: 500,
    });
    const result = await sync({ root, env: envFor('all'), fetchImpl: mock.fetchImpl });
    assert.equal(result.totalActions, 2, 'repeated page items must not duplicate actions');
    assert.equal(result.selected, 2);
    assert.ok(mock.listRequests.length <= 3);
    const meta = await readSiteMeta(root);
    assert.equal(meta.tokenName, '');
    assert.equal(meta.postCount, 2);
  });
});

test('sync: rejects missing or invalid TOKEN / AUTHORS before making requests', async () => {
  await withTempDir(async (root) => {
    let called = false;
    const fetchImpl = async () => {
      called = true;
      throw new Error('should not be called');
    };
    await assert.rejects(() => sync({ root, env: {}, fetchImpl }), /缺少 TOKEN/);
    await assert.rejects(() => sync({ root, env: { TOKEN, AUTHORS: '0xbad' }, fetchImpl }), /地址无效/);
    assert.equal(called, false);
  });
});

test('sync: date-only slugs add numeric suffixes for same-day posts and migrate old actionKey slugs', async () => {
  await withTempDir(async (root) => {
    const morning = makeAction({
      actionKey: 'v2-1',
      actionId: '1',
      creator: AUTHOR_A,
      createdAt: Date.parse('2026-12-18T08:00:00.000Z') / 1000,
      body: '# 早上的文章\n\n内容。',
    });
    const evening = makeAction({
      actionKey: 'v2-2',
      actionId: '2',
      creator: AUTHOR_A,
      createdAt: Date.parse('2026-12-18T10:00:00.000Z') / 1000,
      body: '# 晚上的文章\n\n内容。',
    });
    const postsDir = path.join(root, 'content', 'posts');
    await mkdir(postsDir, { recursive: true });
    const legacy = (action, date, slug) => ({
      title: action.actionKey,
      titleSource: 'line',
      date,
      slug,
      actionKey: action.actionKey,
      actionId: action.actionId,
      author: AUTHOR_A,
      uri: action.uri,
      source: `https://bodhi.wtf/token/${TOKEN}/${action.actionKey}`,
      excerpt: '',
      images: [],
      body: '内容。',
    });
    await writeFile(
      path.join(postsDir, '2026-12-18-v2-1.md'),
      serializePost(legacy(morning, '2026-12-18T08:00:00.000Z', '2026-12-18-v2-1')),
    );
    await writeFile(
      path.join(postsDir, '2026-12-18-v2-2.md'),
      serializePost(legacy(evening, '2026-12-18T10:00:00.000Z', '2026-12-18-v2-2')),
    );

    const mock = createMockBodhi({ actions: [evening, morning] });
    await sync({ root, env: envFor(), fetchImpl: mock.fetchImpl });
    const posts = await readPosts(root);
    assert.deepEqual(
      posts.map((post) => [post.actionKey, post.slug]),
      [
        ['v2-2', '2026-12-18-2'],
        ['v2-1', '2026-12-18'],
      ],
    );
    assert.ok(existsSync(path.join(postsDir, '2026-12-18.md')));
    assert.ok(existsSync(path.join(postsDir, '2026-12-18-2.md')));
    assert.ok(!existsSync(path.join(postsDir, '2026-12-18-v2-1.md')));
    assert.ok(!existsSync(path.join(postsDir, '2026-12-18-v2-2.md')));
  });
});

test('sync: ignores posts listed in IGNORE_POSTS and removes previously synced ignored posts', async () => {
  await withTempDir(async (root) => {
    const mock = createMockBodhi({ actions });
    await sync({ root, env: envFor(), fetchImpl: mock.fetchImpl });
    assert.equal((await readPosts(root)).length, 3);

    const mock2 = createMockBodhi({ actions });
    const result = await sync({
      root,
      env: { ...envFor(), IGNORE_POSTS: 'v2-49, 2026-09-21' },
      fetchImpl: mock2.fetchImpl,
    });
    assert.equal(result.stats.ignored, 2);
    assert.equal(result.stats.removed, 2);
    const posts = await readPosts(root);
    assert.deepEqual(posts.map((post) => post.actionKey), ['v2-50']);
    assert.deepEqual(mock2.detailRequests, []);
  });
});

test('sync: quote-of-others actions are hidden by default and can be enabled with SHOW_QUOTES', async () => {
  await withTempDir(async (root) => {
    const mock = createMockBodhi({ actions });
    const result = await sync({ root, env: { TOKEN, AUTHORS: AUTHOR_A }, fetchImpl: mock.fetchImpl });
    assert.equal(result.stats.ignored, 1);
    const posts = await readPosts(root);
    assert.deepEqual(posts.map((post) => post.actionKey), ['v2-50', 'v1-278']);
    assert.ok(!mock.detailRequests.includes('v2-49'), 'quote action should be filtered before fetching detail');

    const mock2 = createMockBodhi({ actions });
    const enabled = await sync({
      root,
      env: { TOKEN, AUTHORS: AUTHOR_A, SHOW_QUOTES: 'true' },
      fetchImpl: mock2.fetchImpl,
    });
    assert.equal(enabled.stats.ignored, 0);
    const all = await readPosts(root);
    assert.deepEqual(all.map((post) => post.actionKey), ['v2-50', 'v2-49', 'v1-278']);
  });
});

test('sync: AUTHORS accepts whitespace-separated upper-case addresses', async () => {
  await withTempDir(async (root) => {
    const author = AUTHOR_C;
    const action = makeAction({ actionKey: 'v2-80', creator: author, createdAt: 1797800000, body: '标题\n\n内容' });
    const mock = createMockBodhi({ actions: [action], names: { [author]: 'Carol' } });
    const result = await sync({ root, env: { TOKEN, AUTHORS: `${author.toUpperCase()}  ${AUTHOR_B}` }, fetchImpl: mock.fetchImpl });
    assert.equal(result.selected, 1);
    const [post] = await readPosts(root);
    assert.equal(post.authorName, 'Carol');
  });
});

test('sync: does not mirror images by default and can be enabled with MIRROR_IMAGES', async () => {
  await withTempDir(async (root) => {
    const action = makeAction({
      actionKey: 'v2-89',
      creator: AUTHOR_A,
      createdAt: 1797899999,
      body: `# 默认不拉图\n\n![图](ar://${IMG_1})`,
      images: [IMG_2],
    });
    const mock = createMockBodhi({ actions: [action] });
    const result = await sync({ root, env: envFor(), fetchImpl: mock.fetchImpl });
    assert.equal(result.stats.added, 1);
    assert.equal(result.stats.imagesDownloaded, 0);
    assert.equal(mock.imageRequests.length, 0);
    assert.ok(!existsSync(path.join(root, 'content', 'images')));

    const mock2 = createMockBodhi({ actions: [action] });
    const enabled = await sync({
      root,
      env: { ...envFor(), MIRROR_IMAGES: 'true' },
      fetchImpl: mock2.fetchImpl,
    });
    assert.equal(enabled.stats.reused, 1);
    assert.equal(enabled.stats.imagesDownloaded, 2);
    assert.ok(existsSync(path.join(root, 'content', 'images', `${IMG_1}.png`)));
    assert.ok(existsSync(path.join(root, 'content', 'images', `${IMG_2}.png`)));
  });
});

test('sync: mirrors referenced images into content/images and does not refetch them', async () => {
  await withTempDir(async (root) => {
    const action = makeAction({
      actionKey: 'v2-90',
      creator: AUTHOR_A,
      createdAt: 1797900000,
      body: `# 带图文章\n\n![图](ar://${IMG_3})`,
      images: [IMG_1],
    });
    const env = { ...envFor(), MIRROR_IMAGES: 'true' };
    const mock = createMockBodhi({ actions: [action] });
    const result = await sync({ root, env, fetchImpl: mock.fetchImpl });
    assert.equal(result.stats.added, 1);
    assert.equal(result.stats.imagesDownloaded, 2);
    assert.deepEqual(result.stats.imagesFailed, []);

    const img1 = path.join(root, 'content', 'images', `${IMG_1}.png`);
    const img3 = path.join(root, 'content', 'images', `${IMG_3}.png`);
    assert.ok(existsSync(img1));
    assert.ok(existsSync(img3));
    const bytes = await readFile(img1);
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.deepEqual(
      mock.imageRequests.map((r) => r.id).sort(),
      [IMG_1, IMG_3].sort(),
    );
    assert.ok(mock.imageRequests.every((r) => r.host === 'cdn'));

    const before = mock.imageRequests.length;
    const second = await sync({ root, env, fetchImpl: mock.fetchImpl });
    assert.equal(mock.imageRequests.length, before, 'existing local images should not be downloaded again');
    assert.equal(second.stats.imagesDownloaded, 0);
    assert.equal(second.stats.imagesFailed.length, 0);
  });
});

test('sync: falls back to Arweave for images, retries failures later, and prunes removed images', async () => {
  await withTempDir(async (root) => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x10, 0x00, 0x00, 0x00]),
      Buffer.from('WEBPVP8 '),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
    ]);
    const action = makeAction({
      actionKey: 'v2-91',
      creator: AUTHOR_A,
      createdAt: 1797900001,
      body: `# 图\n\n![a](ar://${IMG_3})`,
      images: [IMG_1, IMG_2],
    });
    const env = { ...envFor(), MIRROR_IMAGES: 'true' };
    const mock = createMockBodhi({
      actions: [action],
      cdnImageStatus: 404,
      images: {
        [IMG_1]: { bytes: jpeg, contentType: 'image/jpeg' },
        [IMG_3]: { bytes: webp, contentType: 'image/webp' },
      },
    });
    const result = await sync({ root, env, fetchImpl: mock.fetchImpl });
    assert.equal(result.stats.added, 1);
    assert.equal(result.stats.imagesDownloaded, 2);
    assert.equal(result.stats.imagesFailed.length, 1);
    assert.equal(result.stats.imagesFailed[0].id, IMG_2);
    assert.ok(existsSync(path.join(root, 'content', 'images', `${IMG_1}.jpg`)));
    assert.ok(existsSync(path.join(root, 'content', 'images', `${IMG_3}.webp`)));
    assert.ok(!existsSync(path.join(root, 'content', 'images', `${IMG_2}.png`)));
    assert.ok(mock.imageRequests.some((r) => r.host === 'arweave' && r.id === IMG_1));
    const [post] = await readPosts(root);
    assert.deepEqual(post.images, [IMG_1, IMG_2]);

    // A reused post still retries its missing image on the next sync.
    const mock2 = createMockBodhi({ actions: [action] });
    const second = await sync({ root, env, fetchImpl: mock2.fetchImpl });
    assert.equal(second.stats.reused, 1);
    assert.equal(second.stats.imagesDownloaded, 1);
    assert.ok(existsSync(path.join(root, 'content', 'images', `${IMG_2}.png`)));

    const mock3 = createMockBodhi({ actions: [action] });
    const third = await sync({
      root,
      env: { ...env, IGNORE_POSTS: 'v2-91' },
      fetchImpl: mock3.fetchImpl,
    });
    assert.equal(third.stats.removed, 1);
    assert.equal(third.stats.imagesRemoved, 3);
    for (const id of [IMG_1, IMG_2, IMG_3]) {
      assert.ok(!existsSync(path.join(root, 'content', 'images', `${id}.png`)));
      assert.ok(!existsSync(path.join(root, 'content', 'images', `${id}.jpg`)));
      assert.ok(!existsSync(path.join(root, 'content', 'images', `${id}.webp`)));
    }
  });
});

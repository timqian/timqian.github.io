import { promises as fs } from 'node:fs';
import path from 'node:path';
import { loadConfig, assertSyncConfig, isIgnoredPost, isQuoteOfOtherPerson } from './config.js';
import { fetchJson } from './api.js';
import { createMarkdown, isValidImageId } from './markdown.js';
import { actionKeyToSlugPart, buildPost, emptyNameMap, lookupName, mergeNames } from './normalize.js';
import { collectPostImageIds, ensureLocalImages, pruneUnusedImages } from './images.js';
import {
  readPosts,
  postsDir,
  writeFileIfChanged,
  serializePost,
  readSiteMeta,
  writeSiteMeta,
} from './content.js';
import { formatUtcDate, mapLimit, normalizeNewlines, truncateText } from './utils.js';

export const LIST_PAGE_SIZE = 100;
export const MAX_LIST_PAGES = 500;
export const DETAIL_CONCURRENCY = 4;
export const ARWEAVE_GATEWAY = 'https://arweave.net';

/** Fetch token name/symbol for default site title. Non-fatal. */
export async function fetchTokenInfo(config, { fetchImpl } = {}) {
  try {
    const data = await fetchJson(`${config.apiBase}/tokens/${config.token}`, {
      fetchImpl,
      retries: 1,
      timeout: 15000,
    });
    if (!data || typeof data !== 'object') return null;
    return {
      name: typeof data.name === 'string' ? data.name.trim() : '',
      symbol: typeof data.symbol === 'string' ? data.symbol.trim() : '',
    };
  } catch {
    return null;
  }
}

/** Page through every action of the token, merging display names along the way. */
export async function fetchTokenActions(config, { fetchImpl } = {}) {
  const byKey = new Map();
  const nameMap = emptyNameMap();
  let start = 0;

  for (let page = 0; page < MAX_LIST_PAGES; page += 1) {
    const url = `${config.apiBase}/tokens/${config.token}/actions?sort=new&start=${start}&limit=${LIST_PAGE_SIZE}`;
    const data = await fetchJson(url, { fetchImpl });
    if (!data || !Array.isArray(data.items)) {
      throw new Error(`actions 列表响应格式异常：${url}`);
    }
    mergeNames(nameMap, data.names);
    if (data.items.length === 0) {
      return { items: [...byKey.values()], nameMap };
    }
    let fresh = 0;
    for (const item of data.items) {
      const key = typeof item?.actionKey === 'string' ? item.actionKey.trim() : '';
      if (!key || byKey.has(key)) continue;
      byKey.set(key, item);
      fresh += 1;
    }
    // Stop when the API repeats the same page (ignores start) or we've reached the end.
    if (fresh === 0) return { items: [...byKey.values()], nameMap };
    start += data.items.length;
  }
  throw new Error(`actions 列表超过 ${MAX_LIST_PAGES} 页，已停止同步`);
}

export async function fetchActionDetail(config, actionKey, { fetchImpl } = {}) {
  const url = `${config.apiBase}/tokens/${config.token}/actions/${encodeURIComponent(actionKey)}`;
  return fetchJson(url, { fetchImpl });
}

/**
 * When an action's metadata is not cached yet, read the JSON body straight
 * from Arweave (same fallback the official Bodhi frontend uses).
 */
export async function fetchArweaveBody(uri, { fetchImpl } = {}) {
  const text = String(uri ?? '').trim();
  if (!/^ar:\/\//i.test(text)) return null;
  const id = text.slice(5).replace(/^\/+/, '');
  if (!isValidImageId(id)) return null;
  try {
    const data = await fetchJson(`${ARWEAVE_GATEWAY}/${id}`, {
      fetchImpl,
      timeout: 15000,
      retries: 1,
    });
    if (!data || typeof data !== 'object') return null;
    if (data.version !== undefined && data.version !== 1) return null;
    const body =
      typeof data.body === 'string' ? data.body : typeof data.description === 'string' ? data.description : null;
    if (body == null) return null;
    const images = Array.isArray(data.images) ? data.images.filter(isValidImageId).slice(0, 4) : [];
    return { body: normalizeNewlines(body), images };
  } catch {
    return null;
  }
}

/** Refresh derived fields (names, links) of a stored post without touching its content. */
export function refreshPost(post, nameMap, config) {
  const authorName = lookupName(nameMap, post.author) || post.authorName || null;
  let quote = null;
  if (post.quote) {
    const quoteUrl =
      post.quote.url || (post.quote.actionKey ? `${config.webBase}/token/${config.token}/${post.quote.actionKey}` : '');
    quote = {
      ...post.quote,
      authorName: lookupName(nameMap, post.quote.creator) || post.quote.authorName || null,
      url: quoteUrl,
    };
  }
  return {
    ...post,
    authorName,
    quote,
    source: post.source || `${config.webBase}/token/${config.token}/${post.actionKey}`,
  };
}

/**
 * Sync the configured token/actions into content/posts/*.md + content/site.json.
 * Throws on configuration or listing failures; individual action problems are
 * reported in stats.skipped so the next scheduled run can retry them.
 */
export async function sync({ root = process.cwd(), env = process.env, fetchImpl, log = () => {} } = {}) {
  const config = assertSyncConfig(loadConfig(env, root));
  const md = createMarkdown({ cdnBase: config.cdnBase });
  const dir = postsDir(root);

  const existingPosts = await readPosts(root);
  const existingByKey = new Map();
  for (const post of existingPosts) {
    if (post.actionKey) existingByKey.set(post.actionKey, post);
  }

  log(`→ 读取 Bodhi token ${config.token} 的 actions…`);
  const { items, nameMap } = await fetchTokenActions(config, { fetchImpl });
  const tokenInfo = await fetchTokenInfo(config, { fetchImpl });

  const allowed = config.authorsAll ? null : new Set(config.authors.map((author) => author.toLowerCase()));
  const ignoreSet = new Set(config.ignoredPosts.map((value) => value.toLowerCase()));
  const byAuthor = allowed ? items.filter((item) => allowed.has(String(item.creator || '').toLowerCase())) : items;
  const selected = byAuthor.filter((item) => {
    const key = String(item.actionKey || '').trim();
    const existing = existingByKey.get(key);
    if (
      isIgnoredPost(ignoreSet, {
        actionKey: key,
        uri: item.uri,
        slug: existing?.slug,
      })
    ) {
      return false;
    }
    if (!config.showQuotes) {
      const author = item.creator ?? existing?.author;
      if (
        isQuoteOfOtherPerson(item.quote, author) ||
        isQuoteOfOtherPerson(existing?.quote, existing?.author ?? author)
      ) {
        return false;
      }
    }
    return true;
  });
  const ignoredCount = byAuthor.length - selected.length;
  log(
    `  共 ${items.length} 条 actions，按 AUTHORS 筛选出 ${byAuthor.length} 条${
      config.authorsAll ? '（全部作者）' : ''
    }${ignoredCount > 0 ? `，忽略 ${ignoredCount} 条` : ''}`,
  );

  const stats = {
    added: 0,
    updated: 0,
    unchanged: 0,
    removed: 0,
    reused: 0,
    ignored: ignoredCount,
    skipped: [],
    imagesDownloaded: 0,
    imagesRemoved: 0,
    imagesFailed: [],
  };
  const desiredKeys = new Set();

  async function resolveAction(action, existing) {
    const key = String(action.actionKey || '').trim();
    const uri = String(action.uri || '').trim();

    // Actions are immutable and only complete posts are ever stored: if the
    // uri matches, the stored copy is already up to date and no detail
    // request is needed on routine syncs (even for image-only posts).
    if (existing && (!uri || existing.uri === uri)) {
      return { key, post: refreshPost(existing, nameMap, config), reused: true, existing };
    }

    let detail = null;
    let detailError = null;
    try {
      detail = await fetchActionDetail(config, key, { fetchImpl });
    } catch (error) {
      detailError = error;
    }

    let body =
      typeof detail?.body === 'string' ? detail.body : typeof action?.body === 'string' ? action.body : null;
    const detailImages = Array.isArray(detail?.images) ? detail.images : [];
    const actionImages = Array.isArray(action?.images) ? action.images : [];
    const apiImages = detailImages.length > 0 ? detailImages : actionImages;
    let chainImages = [];
    if (body == null) {
      const chain = await fetchArweaveBody(uri, { fetchImpl });
      if (chain) {
        body = chain.body;
        chainImages = chain.images;
      }
    }

    if (body == null) {
      const reason = detailError ? `（${detailError.message}）` : '';
      if (existing) {
        return {
          key,
          post: refreshPost(existing, nameMap, config),
          reused: true,
          existing,
          warning: `action ${key} 正文尚未就绪，暂用上次同步的内容${reason}`,
        };
      }
      return { key, post: null, error: `action ${key} 正文尚未就绪，本次跳过${reason}` };
    }

    try {
      // Images shipped with the Arweave JSON body come first; API images supplement them.
      const primaryImages = chainImages.length > 0 ? chainImages : apiImages;
      const mergedDetail = detail
        ? { ...detail, images: primaryImages }
        : { ...action, images: primaryImages };
      const post = buildPost({
        action,
        detail: mergedDetail,
        body,
        fallbackImages: apiImages,
        nameMap,
        config,
        md,
      });
      if (!config.showQuotes && isQuoteOfOtherPerson(post.quote, post.author)) {
        return { key, post: null, ignored: true, existing };
      }
      return { key, post, reused: false, existing };
    } catch (error) {
      if (existing) {
        return {
          key,
          post: refreshPost(existing, nameMap, config),
          reused: true,
          existing,
          warning: `action ${key} 解析失败，保留上次同步的内容：${error.message}`,
        };
      }
      return { key, post: null, error: `action ${key} 解析失败：${error.message}` };
    }
  }

  const results = await mapLimit(selected, DETAIL_CONCURRENCY, (action) =>
    resolveAction(action, existingByKey.get(String(action.actionKey || '').trim())),
  );

  // Assign clean date-based slugs: YYYY-MM-DD, with -2, -3… for additional
  // posts published on the same UTC date. Older ActionKey-based slugs are
  // migrated to the same scheme while preserving existing clean slugs.
  const isLegacySlug = (post) =>
    Boolean(post.actionKey) &&
    post.slug === `${formatUtcDate(post.date)}-${actionKeyToSlugPart(post.actionKey)}`;
  const keptKeys = new Set(results.filter((result) => result.post).map((result) => result.post.actionKey));
  const usedSlugs = new Set();
  for (const existing of existingPosts) {
    if (existing.actionKey && !keptKeys.has(existing.actionKey)) continue;
    if (isLegacySlug(existing)) continue;
    usedSlugs.add(existing.slug);
  }
  const orderedPosts = results
    .filter((result) => result.post)
    .slice()
    .sort((a, b) => {
      const diff = Date.parse(a.post.date) - Date.parse(b.post.date);
      if (diff !== 0) return diff;
      const numA = Number(a.post.actionId);
      const numB = Number(b.post.actionId);
      if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) return numA - numB;
      return String(a.post.actionKey).localeCompare(String(b.post.actionKey));
    });
  for (const result of orderedPosts) {
    const { post, existing } = result;
    if (existing && !isLegacySlug(existing)) {
      post.slug = existing.slug;
      usedSlugs.add(post.slug);
      continue;
    }
    const base = formatUtcDate(post.date);
    let candidate = base;
    let suffix = 2;
    while (usedSlugs.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    post.slug = candidate;
    usedSlugs.add(candidate);
  }

  // Optionally mirror referenced images into the repo, including images from
  // posts that were reused without fetching their detail again.
  if (config.mirrorImages) {
    const referencedImages = new Set();
    for (const result of results) {
      if (!result.post) continue;
      for (const id of collectPostImageIds(result.post)) referencedImages.add(id);
    }
    const imageStats = await ensureLocalImages({
      root,
      config,
      ids: [...referencedImages],
      fetchImpl,
      log,
      concurrency: DETAIL_CONCURRENCY,
    });
    stats.imagesDownloaded = imageStats.downloaded;
    stats.imagesFailed = imageStats.failed;
  }

  for (const result of results) {
    if (result.ignored) {
      stats.ignored += 1;
      continue;
    }
    if (result.warning) log(`  ! ${result.warning}`);
    if (result.error) {
      stats.skipped.push(result.error);
      log(`  ! ${result.error}`);
      continue;
    }
    const { post, existing } = result;
    if (!post) continue;

    desiredKeys.add(post.actionKey);
    const fileName = `${post.slug}.md`;
    const filePath = path.join(dir, fileName);
    const changed = await writeFileIfChanged(filePath, serializePost(post));

    if (result.reused) stats.reused += 1;
    if (changed) {
      if (existing) {
        stats.updated += 1;
        log(`  ~ ${post.slug}  ${truncateText(post.title, 40)}`);
      } else {
        stats.added += 1;
        log(`  + ${post.slug}  ${truncateText(post.title, 40)}`);
      }
    } else {
      stats.unchanged += 1;
    }

    // An existing post for this action may live under an older file name.
    if (existing?.file && existing.file !== fileName) {
      await fs.rm(path.join(dir, existing.file), { force: true });
    }
  }

  // Prune synced posts that are no longer part of the selection (author removed,
  // action deleted). Hand-written posts without actionKey are left alone.
  for (const existing of existingPosts) {
    if (!existing.actionKey || desiredKeys.has(existing.actionKey)) continue;
    if (existing.file) await fs.rm(path.join(dir, existing.file), { force: true });
    stats.removed += 1;
    log(`  - 移除 ${existing.file || existing.slug}（${existing.actionKey}）`);
  }

  // Drop mirrored images that are no longer referenced by any post on disk
  // (including hand-written Markdown posts that may reference local images).
  if (config.mirrorImages) {
    const remainingPosts = await readPosts(root);
    const keptImages = new Set();
    for (const post of remainingPosts) {
      for (const id of collectPostImageIds(post)) keptImages.add(id);
    }
    const removedImages = await pruneUnusedImages(root, keptImages);
    stats.imagesRemoved = removedImages.length;
    for (const file of removedImages) {
      log(`  - 移除图片 ${file}`);
    }
  }

  const previousMeta = await readSiteMeta(root);
  const meta = {
    token: config.token,
    tokenName: tokenInfo?.name || previousMeta?.tokenName || '',
    tokenSymbol: tokenInfo?.symbol || previousMeta?.tokenSymbol || '',
    postCount: desiredKeys.size,
    names: Object.fromEntries(nameMap),
  };
  await writeSiteMeta(root, meta);

  return {
    config,
    stats,
    totalActions: items.length,
    selected: selected.length,
  };
}

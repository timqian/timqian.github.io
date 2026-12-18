import path from 'node:path';
import { isAddress } from './utils.js';

export class ConfigError extends Error {
  constructor(problems) {
    super(`配置有误：\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

export const DEFAULT_API_BASE = 'https://api.bodhi.wtf/v1';
export const DEFAULT_CDN_BASE = 'https://cdn.bodhi.wtf';
export const DEFAULT_WEB_BASE = 'https://bodhi.wtf';
export const DEFAULT_DESCRIPTION = '在 Bodhi 上写下的内容，同步到这里，成为一个博客。';

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function normalizeCname(raw) {
  return clean(raw).replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
}

/**
 * Parse AUTHORS. Accepts comma / whitespace separated addresses, or the
 * special value "all" / "*" to sync every author of the token.
 */
export function parseIgnoreList(raw) {
  const text = clean(raw);
  if (!text) return [];
  const seen = new Set();
  const list = [];
  for (const part of text.split(/[\s,;，；]+/)) {
    const value = part.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(value);
  }
  return list;
}

export function isIgnoredPost(ignoreSet, post) {
  if (!ignoreSet || ignoreSet.size === 0) return false;
  return [post?.actionKey, post?.slug, post?.uri].some((value) => {
    if (!value) return false;
    return ignoreSet.has(String(value).trim().toLowerCase());
  });
}

export function isQuoteOfOtherPerson(quote, author) {
  if (!quote || typeof quote !== 'object') return false;
  const hasQuote = Boolean(String(quote.actionKey ?? '').trim() || String(quote.excerpt ?? '').trim());
  if (!hasQuote) return false;
  const quoteCreator = String(quote.creator ?? '').trim().toLowerCase();
  const authorKey = String(author ?? '').trim().toLowerCase();
  return quoteCreator !== authorKey;
}

export function parseAuthors(raw) {
  const text = clean(raw);
  const problems = [];
  if (!text) {
    problems.push('缺少 AUTHORS：请填写要同步的作者钱包地址，多个地址用英文逗号分隔（填写 all 可同步全部作者）');
    return { authors: [], authorsAll: false, problems };
  }
  if (/^(all|\*)$/i.test(text)) {
    return { authors: [], authorsAll: true, problems };
  }
  const parts = text.split(/[\s,;，；]+/).map((part) => part.trim()).filter(Boolean);
  const authors = [];
  const seen = new Set();
  for (const part of parts) {
    if (!isAddress(part)) {
      problems.push(`AUTHORS 中的地址无效：${part}（应为 0x 开头的 40 位十六进制地址）`);
      continue;
    }
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    authors.push(part);
  }
  if (authors.length === 0 && problems.length === 0) {
    problems.push('缺少 AUTHORS：请填写要同步的作者钱包地址');
  }
  return { authors, authorsAll: false, problems };
}

function deriveSiteUrl(env, cname) {
  const explicit = clean(env.SITE_URL);
  if (explicit) return trimTrailingSlash(explicit);
  if (cname) return `https://${cname}`;
  const repo = clean(env.GITHUB_REPOSITORY);
  if (!repo || !repo.includes('/')) return '';
  const [owner, name] = repo.split('/');
  if (!owner || !name) return '';
  const host = owner.toLowerCase();
  if (name.toLowerCase() === `${host}.github.io`) {
    return `https://${host}.github.io`;
  }
  return `https://${host}.github.io/${name}`;
}

function deriveRepoUrl(env) {
  const explicit = clean(env.SITE_REPO);
  if (explicit) return explicit;
  const repo = clean(env.GITHUB_REPOSITORY);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return '';
  const server = trimTrailingSlash(clean(env.GITHUB_SERVER_URL) || 'https://github.com');
  return `${server}/${repo}`;
}

/**
 * Build the runtime configuration from environment variables.
 * @param {Record<string, string | undefined>} env
 * @param {string} root project root
 */
export function loadConfig(env = process.env, root = process.cwd()) {
  const token = clean(env.TOKEN);
  const parsedAuthors = parseAuthors(env.AUTHORS);
  const problems = [...parsedAuthors.problems];

  if (!token) {
    problems.push('缺少 TOKEN：请填写 Bodhi token 地址（0x 开头的 40 位十六进制地址）');
  } else if (!isAddress(token)) {
    problems.push(`TOKEN 地址无效：${token}（应为 0x 开头的 40 位十六进制地址）`);
  }

  for (const key of ['BODHI_API_BASE', 'BODHI_CDN_BASE', 'BODHI_WEB_BASE']) {
    const value = clean(env[key]);
    if (value && !/^https?:\/\//i.test(value)) {
      problems.push(`${key} 必须是 http(s) 地址：${value}`);
    }
  }

  const cname = normalizeCname(env.CNAME);
  const explicitSiteUrl = trimTrailingSlash(clean(env.SITE_URL));
  if (explicitSiteUrl && !/^https?:\/\//i.test(explicitSiteUrl)) {
    problems.push(`SITE_URL 必须是 http(s) 地址：${explicitSiteUrl}`);
  }

  const siteLogo = clean(env.SITE_LOGO);
  if (siteLogo && !/^https?:\/\//i.test(siteLogo)) {
    const rel = siteLogo.replace(/^\.\//, '').replace(/^\/+/, '');
    if (!/^assets\/.+/.test(rel) || rel.includes('\\') || rel.split('/').includes('..')) {
      problems.push(`SITE_LOGO 必须是 http(s) 地址或 assets/ 下的文件路径：${siteLogo}`);
    }
  }

  const siteLinkColor = clean(env.SITE_LINK_COLOR || env.LINK_COLOR);
  if (siteLinkColor && !/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(siteLinkColor)) {
    problems.push(`SITE_LINK_COLOR 必须是十六进制颜色（如 #61b04b）：${siteLinkColor}`);
  }

  const siteSelectionColor = clean(env.SITE_SELECTION_COLOR || env.SELECTION_COLOR);
  if (siteSelectionColor && !/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(siteSelectionColor)) {
    problems.push(`SITE_SELECTION_COLOR 必须是十六进制颜色（如 #d9d9d9）：${siteSelectionColor}`);
  }

  return {
    root: path.resolve(root),
    token,
    authors: parsedAuthors.authors,
    authorsAll: parsedAuthors.authorsAll,
    apiBase: trimTrailingSlash(clean(env.BODHI_API_BASE) || DEFAULT_API_BASE),
    cdnBase: trimTrailingSlash(clean(env.BODHI_CDN_BASE) || DEFAULT_CDN_BASE),
    webBase: trimTrailingSlash(clean(env.BODHI_WEB_BASE) || DEFAULT_WEB_BASE),
    siteTitle: clean(env.SITE_TITLE),
    siteDescription: clean(env.SITE_DESCRIPTION),
    siteAuthor: clean(env.SITE_AUTHOR),
    siteLogo,
    siteLinkColor,
    siteSelectionColor,
    aboutPost: clean(env.ABOUT_POST),
    ignoredPosts: parseIgnoreList(env.IGNORE_POSTS || env.IGNORED_POSTS),
    showQuotes: /^(1|true|yes|on)$/i.test(clean(env.SHOW_QUOTES || env.INCLUDE_QUOTES)),
    mirrorImages: /^(1|true|yes|on)$/i.test(clean(env.MIRROR_IMAGES || env.LOCAL_IMAGES)),
    siteLang: clean(env.SITE_LANG) || 'zh-CN',
    siteUrl: explicitSiteUrl && !/^https?:\/\//i.test(explicitSiteUrl) ? '' : deriveSiteUrl(env, cname),
    repoUrl: deriveRepoUrl(env),
    cname,
    problems,
  };
}

/** Throw if the configuration cannot be used for syncing. */
export function assertSyncConfig(config) {
  if (config.problems.length > 0) {
    throw new ConfigError(config.problems);
  }
  return config;
}

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { normalizeNewlines, truncateText, toDate } from './utils.js';
import { isValidImageId } from './markdown.js';

const FRONT_MATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export function postsDir(root) {
  return path.join(root, 'content', 'posts');
}

export function siteMetaPath(root) {
  return path.join(root, 'content', 'site.json');
}

export async function writeFileAtomic(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const binary = Buffer.isBuffer(content) || content instanceof Uint8Array;
  await fs.writeFile(tmpPath, content, binary ? undefined : 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function writeFileIfChanged(filePath, content) {
  try {
    const existing = await fs.readFile(filePath, 'utf8');
    if (existing === content) return false;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeFileAtomic(filePath, content);
  return true;
}

export function postFrontMatter(post) {
  const data = {
    title: post.title,
    titleSource: post.titleSource,
    date: post.date,
    slug: post.slug,
    actionKey: post.actionKey,
    actionId: post.actionId,
    author: post.author,
  };
  if (post.authorName) data.authorName = post.authorName;
  data.uri = post.uri || '';
  data.source = post.source;
  data.excerpt = post.excerpt;
  data.images = Array.isArray(post.images) ? post.images : [];
  if (post.quote) {
    const quote = {};
    if (post.quote.actionKey) quote.actionKey = post.quote.actionKey;
    if (post.quote.creator) quote.creator = post.quote.creator;
    if (post.quote.authorName) quote.authorName = post.quote.authorName;
    if (post.quote.excerpt) quote.excerpt = post.quote.excerpt;
    if (post.quote.url) quote.url = post.quote.url;
    if (Object.keys(quote).length > 0) data.quote = quote;
  }
  return data;
}

export function serializePost(post) {
  const frontMatter = stringifyYaml(postFrontMatter(post), { lineWidth: 0 }).trimEnd();
  const body = normalizeNewlines(post.body ?? '').trim();
  return `---\n${frontMatter}\n---\n${body ? `\n${body}\n` : ''}`;
}

function asString(value, fallback = '') {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

export function normalizeStoredPost(data, body, filename = 'post.md') {
  if (!data || typeof data !== 'object') {
    throw new Error('front matter 不是对象');
  }
  const title = asString(data.title).trim();
  if (!title) throw new Error('front matter 缺少 title');
  const rawDate = data.date instanceof Date ? data.date.toISOString() : asString(data.date).trim();
  let date;
  try {
    date = toDate(rawDate).toISOString();
  } catch {
    throw new Error(`front matter 的 date 无效：${rawDate || '(空)'}`);
  }
  const fallbackSlug = path.basename(filename, path.extname(filename));
  const slug = asString(data.slug, fallbackSlug).trim() || fallbackSlug;
  const actionKey = asString(data.actionKey).trim();
  const actionId = asString(data.actionId, actionKey).trim();
  const author = asString(data.author).trim();
  const authorName = asString(data.authorName).trim() || null;
  const uri = asString(data.uri).trim();
  const source = asString(data.source).trim();
  const excerpt = asString(data.excerpt).trim();
  const titleSource = ['heading', 'line', 'excerpt'].includes(data.titleSource) ? data.titleSource : 'excerpt';
  const images = Array.isArray(data.images)
    ? [...new Set(data.images.filter((id) => isValidImageId(id)))]
    : [];

  let quote = null;
  if (data.quote && typeof data.quote === 'object') {
    const raw = data.quote;
    const excerptText = normalizeNewlines(asString(raw.excerpt)).trim();
    const quoteKey = asString(raw.actionKey).trim();
    if (excerptText || quoteKey) {
      quote = {
        actionKey: quoteKey,
        creator: asString(raw.creator).trim(),
        authorName: asString(raw.authorName).trim() || null,
        excerpt: truncateText(excerptText, 280),
        url: asString(raw.url).trim(),
      };
    }
  }

  return {
    title,
    titleSource,
    date,
    slug,
    actionKey,
    actionId,
    author,
    authorName,
    uri,
    source,
    excerpt,
    images,
    quote,
    body: normalizeNewlines(body).trim(),
  };
}

export function parsePostFile(raw, filename = 'post.md') {
  const text = normalizeNewlines(raw);
  const match = FRONT_MATTER_RE.exec(text);
  if (!match) throw new Error('缺少 YAML front matter');
  let data;
  try {
    data = parseYaml(match[1]) ?? {};
  } catch (error) {
    throw new Error(`front matter 解析失败：${error.message}`);
  }
  const body = text.slice(match[0].length).trim();
  return normalizeStoredPost(data, body, filename);
}

export function comparePosts(a, b) {
  const diff = Date.parse(b.date) - Date.parse(a.date);
  if (diff !== 0) return diff;
  const numA = Number(a.actionId);
  const numB = Number(b.actionId);
  if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) return numB - numA;
  return String(b.actionKey).localeCompare(String(a.actionKey));
}

export async function readPosts(root) {
  const dir = postsDir(root);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
  const posts = [];
  for (const file of files) {
    const raw = await fs.readFile(path.join(dir, file), 'utf8');
    try {
      const post = parsePostFile(raw, file);
      post.file = file;
      posts.push(post);
    } catch (error) {
      throw new Error(`无法解析 content/posts/${file}：${error.message}`);
    }
  }
  return posts.sort(comparePosts);
}

export async function readSiteMeta(root) {
  try {
    const raw = await fs.readFile(siteMetaPath(root), 'utf8');
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`无法读取 content/site.json：${error.message}`);
  }
}

export function serializeSiteMeta(meta) {
  return `${JSON.stringify(meta, null, 2)}\n`;
}

export async function writeSiteMeta(root, meta) {
  return writeFileIfChanged(siteMetaPath(root), serializeSiteMeta(meta));
}

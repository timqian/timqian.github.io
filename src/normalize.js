import { normalizeNewlines, truncateText, formatUtcDate, isAddress } from './utils.js';
import { isValidImageId } from './markdown.js';

export const TITLE_LINE_MAX = 48;
const EXCERPT_MAX = 160;

const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const SETEXT_UNDERLINE_RE = /^ {0,3}(=+|-+)[ \t]*$/;
const SPECIAL_BLOCK_RE =
  /^ {0,3}(?:>|[-*+][ \t]+|\d{1,9}[.)][ \t]+|```|~~~|\||!\[|<!--|(?:[-*_][ \t]*){3,}$)/;
const CONTINUATION_END_RE = /[，,、；;]$/u;
const TRAILING_COLON_RE = /[：:]$/u;
const CLOSING_PUNCTUATION = new Set(Array.from('”’」』）)】》"\''));
const SENTENCE_END = new Set(Array.from('。！？!?…'));

export function actionKeyToSlugPart(actionKey) {
  return String(actionKey ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildSlug(date, actionKey) {
  const part = actionKeyToSlugPart(actionKey);
  return `${formatUtcDate(date)}-${part}`;
}

/** Return the first complete sentence when it ends within `max` code points. */
function firstSentenceWithin(text, max) {
  const chars = Array.from(text);
  if (chars.length <= max) return null;
  const limit = Math.min(chars.length - 1, max);
  for (let i = 0; i < limit; i += 1) {
    const char = chars[i];
    const next = chars[i + 1];
    const isEnd = SENTENCE_END.has(char) || (char === '.' && (next === undefined || /\s/.test(next)));
    if (!isEnd) continue;
    let end = i + 1;
    while (end < chars.length && CLOSING_PUNCTUATION.has(chars[end])) end += 1;
    const sentence = chars.slice(0, end).join('').trim();
    if (Array.from(sentence).length >= 2) return sentence;
  }
  return null;
}

function excerptTitle(md, source, plainBody, fallbackTitle) {
  const sourceText = normalizeNewlines(source);
  const firstLine = sourceText.split('\n').find((line) => line.trim() !== '') ?? '';
  if (firstLine && !SPECIAL_BLOCK_RE.test(firstLine) && !/^(?: {4}|\t)/.test(firstLine)) {
    const plainFirst = md.plainTextFromInline(firstLine);
    const sentence = firstSentenceWithin(plainFirst, TITLE_LINE_MAX + 8);
    if (sentence) {
      return { title: truncateText(sentence, TITLE_LINE_MAX + 8), titleSource: 'excerpt' };
    }
  }
  return {
    title: truncateText(plainBody, TITLE_LINE_MAX) || fallbackTitle,
    titleSource: 'excerpt',
  };
}

/**
 * Pull a post title out of raw Bodhi markdown.
 * - Leading markdown heading: used as title and removed from the body.
 * - Short plain first line: used as title and removed from the body.
 *   A trailing colon ("今晚聊三件事：") is dropped from the title.
 * - Long first line: first sentence or a truncated excerpt is used as title;
 *   the body is kept intact (titleSource = "excerpt").
 */
export function extractTitle(md, markdown, { fallbackTitle = '未命名' } = {}) {
  const source = normalizeNewlines(markdown);
  const lines = source.split('\n');
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i += 1;

  if (i >= lines.length) {
    return { title: fallbackTitle, titleSource: 'excerpt', body: '' };
  }

  const first = lines[i];
  const heading = ATX_HEADING_RE.exec(first);
  if (heading) {
    const rawTitle = (heading[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim();
    const title = md.plainTextFromInline(rawTitle);
    if (title) {
      const rest = [...lines.slice(0, i), ...lines.slice(i + 1)].join('\n').replace(/^\n+/, '').trim();
      return { title, titleSource: 'heading', body: rest };
    }
  }

  const isSpecial = SPECIAL_BLOCK_RE.test(first) || /^(?: {4}|\t)/.test(first);

  // Setext-style heading: "Title" followed by === or ---.
  if (!isSpecial && i + 1 < lines.length && SETEXT_UNDERLINE_RE.test(lines[i + 1])) {
    const title = md.plainTextFromInline(first);
    if (title) {
      const rest = [...lines.slice(0, i), ...lines.slice(i + 2)].join('\n').replace(/^\n+/, '').trim();
      return { title, titleSource: 'heading', body: rest };
    }
  }

  const plainBody = md.plainText(source);
  if (isSpecial) {
    return {
      title: truncateText(plainBody, TITLE_LINE_MAX) || fallbackTitle,
      titleSource: 'excerpt',
      body: source.trim(),
    };
  }

  const plainFirst = md.plainTextFromInline(first);
  if (!plainFirst) {
    return {
      title: truncateText(plainBody, TITLE_LINE_MAX) || fallbackTitle,
      titleSource: 'excerpt',
      body: source.trim(),
    };
  }

  const length = Array.from(plainFirst).length;
  if (length <= TITLE_LINE_MAX && !CONTINUATION_END_RE.test(plainFirst)) {
    const title = plainFirst.replace(TRAILING_COLON_RE, '').trim() || plainFirst;
    const rest = lines.slice(i + 1).join('\n').replace(/^\n+/, '').trim();
    return { title, titleSource: 'line', body: rest };
  }

  const fallback = excerptTitle(md, source, plainBody, fallbackTitle);
  return { ...fallback, body: source.trim() };
}

export function emptyNameMap() {
  return new Map();
}

export function mergeNames(nameMap, names) {
  if (!names || typeof names !== 'object') return nameMap;
  for (const [address, name] of Object.entries(names)) {
    if (typeof name !== 'string') continue;
    const cleaned = name.trim();
    if (!cleaned) continue;
    nameMap.set(address.toLowerCase(), cleaned);
  }
  return nameMap;
}

export function lookupName(nameMap, address) {
  if (!address) return '';
  if (nameMap instanceof Map) return nameMap.get(String(address).toLowerCase()) || '';
  if (typeof nameMap === 'object') {
    const target = String(address).toLowerCase();
    for (const [key, value] of Object.entries(nameMap)) {
      if (key.toLowerCase() === target && typeof value === 'string' && value.trim()) return value.trim();
    }
  }
  return '';
}

export function normalizeImageIds(...candidateLists) {
  const ids = [];
  const seen = new Set();
  for (const list of candidateLists) {
    if (!Array.isArray(list)) continue;
    for (const id of list) {
      if (!isValidImageId(id) || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids.slice(0, 4);
}

/**
 * Turn a Bodhi action (+ detail) into the post model stored in front matter.
 */
export function buildPost({ action, detail, body, fallbackImages, nameMap, config, md }) {
  const actionKey = String(detail?.actionKey ?? action?.actionKey ?? '').trim();
  if (!actionKey) throw new Error('action 缺少 actionKey');
  const actionId = String(detail?.actionId ?? action?.actionId ?? actionKey);
  const author = String(detail?.creator ?? action?.creator ?? '').trim();
  if (!isAddress(author)) throw new Error(`action ${actionKey} 的作者地址无效：${author || '(空)'}`);

  const createdAtSeconds = Number(detail?.createdAt ?? action?.createdAt);
  if (!Number.isFinite(createdAtSeconds) || createdAtSeconds <= 0) {
    throw new Error(`action ${actionKey} 的创建时间无效`);
  }
  const date = new Date(createdAtSeconds * 1000);
  const utcDate = formatUtcDate(date);
  const markdown = normalizeNewlines(body ?? '').trim();

  const rawQuote = detail?.quote ?? action?.quote ?? null;
  const quoteSource =
    rawQuote && typeof rawQuote === 'object' && (rawQuote.actionKey || rawQuote.excerpt) ? rawQuote : null;

  let fallbackTitle = `未命名 · ${utcDate}`;
  if (!markdown && quoteSource?.excerpt) {
    const quoteText = md.plainTextFromInline(quoteSource.excerpt) || md.plainText(quoteSource.excerpt);
    if (quoteText) fallbackTitle = truncateText(quoteText, TITLE_LINE_MAX);
  }

  const extracted = extractTitle(md, markdown, { fallbackTitle });
  const postBody = extracted.body;

  let quote = null;
  if (quoteSource) {
    const excerpt = normalizeNewlines(quoteSource.excerpt ?? '').trim();
    const excerptPlain = md.plainText(excerpt) || excerpt;
    const quoteKey = String(quoteSource.actionKey ?? '').trim();
    if (excerpt || quoteKey) {
      const quoteAuthor = String(quoteSource.creator ?? '').trim();
      quote = {
        actionKey: quoteKey,
        creator: quoteAuthor,
        authorName: lookupName(nameMap, quoteAuthor) || null,
        excerpt: truncateText(excerptPlain, 280),
        url: quoteKey ? `${config.webBase}/token/${config.token}/${quoteKey}` : '',
      };
    }
  }

  const summarySource = postBody || quote?.excerpt || extracted.title;
  const summaryPlain = md.plainText(summarySource) || extracted.title;
  const excerpt = truncateText(summaryPlain, EXCERPT_MAX) || extracted.title;

  const detailImages = Array.isArray(detail?.images) ? detail.images : [];
  const fallbackImageList = Array.isArray(fallbackImages)
    ? fallbackImages
    : Array.isArray(action?.images)
      ? action.images
      : [];
  const images = normalizeImageIds(
    detailImages.length > 0 ? detailImages : fallbackImageList,
    detailImages.length === 0 ? [] : fallbackImageList,
  );

  const uri = String(detail?.uri ?? action?.uri ?? '').trim();
  const authorName = lookupName(nameMap, author) || null;

  return {
    title: extracted.title,
    titleSource: extracted.titleSource,
    date: date.toISOString(),
    slug: buildSlug(date, actionKey),
    actionKey,
    actionId,
    author,
    authorName,
    uri,
    source: `${config.webBase}/token/${config.token}/${actionKey}`,
    excerpt,
    images,
    quote,
    body: postBody,
  };
}

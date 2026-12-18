const ADDRESS_RE = /^0[xX][0-9a-fA-F]{40}$/;

export function isAddress(value) {
  return typeof value === 'string' && ADDRESS_RE.test(value);
}

export function shortAddress(address) {
  if (typeof address !== 'string' || address.length < 12) return address || '';
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function escapeXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** Truncate by Unicode code point, appending an ellipsis when shortened. */
export function truncateText(value, max = 160) {
  const chars = Array.from(String(value ?? '').trim());
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, max).join('').trimEnd()}…`;
}

/** Return the first non-empty line of a markdown document. */
export function normalizeNewlines(value) {
  return String(value ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

const dateFormatters = new Map();

export function getDateFormatter(timeZone) {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatters.set(timeZone, formatter);
  }
  return formatter;
}

export function assertTimeZone(timeZone) {
  try {
    getDateFormatter(timeZone);
  } catch {
    throw new Error(`无效的时区：${timeZone}（请使用 IANA 时区名，如 Asia/Shanghai）`);
  }
}

export function toDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`无效的日期：${value}`);
  }
  return date;
}

/** Format as YYYY-MM-DD in the given IANA time zone. */
export function formatDate(value, timeZone) {
  const date = toDate(value);
  const parts = getDateFormatter(timeZone).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value ?? '0000';
  const month = parts.find((part) => part.type === 'month')?.value ?? '00';
  const day = parts.find((part) => part.type === 'day')?.value ?? '00';
  return `${year}-${month}-${day}`;
}

/** Format as YYYY-MM-DD in UTC (stable for slugs and sitemaps). */
export function formatUtcDate(value) {
  return toDate(value).toISOString().slice(0, 10);
}

/** Count CJK characters and Latin words to estimate reading time (minutes). */
export function readingMinutes(text) {
  const cjk = text.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/g) ?? [];
  const rest = text.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/g, ' ');
  const words = rest.match(/[A-Za-z0-9_]+(?:['’-][A-Za-z0-9_]+)*/g) ?? [];
  const minutes = cjk.length / 350 + words.length / 200;
  return Math.max(1, Math.ceil(minutes));
}

export function uniqueBy(items, keyFn) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

/** Run an async mapper with bounded concurrency, preserving input order. */
export async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

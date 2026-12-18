import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fetchBinary } from './api.js';
import { writeFileAtomic } from './content.js';
import { IMAGE_LARGE_WIDTH, arweaveUrl, cdnImageUrl, isValidImageId } from './markdown.js';
import { mapLimit } from './utils.js';

export const IMAGE_DOWNLOAD_CONCURRENCY = 4;
const LOCAL_IMAGE_FILE_RE = /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9]{2,5})$/;
const AR_IMAGE_RE = /ar:\/\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi;
const REMOTE_IMAGE_RE = /https?:\/\/(?:cdn\.bodhi\.wtf|arweave\.net)\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi;

export function imagesDir(root) {
  return path.join(root, 'content', 'images');
}

function ascii(buf, start, end) {
  if (buf.length < end) return '';
  return buf.subarray(start, end).toString('latin1');
}

/**
 * Pick a file extension from the image bytes first (reliable), then from the
 * response Content-Type. Falls back to .bin for unknown formats.
 */
export function detectImageExtension(bytes, contentType = '') {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  if (buf.length >= 8 && buf[0] === 0x89 && ascii(buf, 1, 4) === 'PNG') return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  const gif = ascii(buf, 0, 6);
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'gif';
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') return 'webp';
  if (ascii(buf, 4, 8) === 'ftyp') {
    const brand = ascii(buf, 8, 12).toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  if (ascii(buf, 0, 2) === 'BM') return 'bmp';
  if (buf.length >= 4 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'ico';

  const type = String(contentType || '').toLowerCase().split(';')[0].trim();
  const head = buf.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
  if (type === 'image/svg+xml' || head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return 'svg';
  }
  const byType = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/heic': 'heic',
    'image/bmp': 'bmp',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
    'image/tiff': 'tiff',
  };
  return byType[type] || 'bin';
}

/** Collect every valid image id referenced by a stored post. */
export function collectPostImageIds(post) {
  const ids = [];
  const seen = new Set();
  const add = (value) => {
    if (!isValidImageId(value) || seen.has(value)) return;
    seen.add(value);
    ids.push(value);
  };
  if (Array.isArray(post?.images)) {
    for (const id of post.images) add(id);
  }
  const body = typeof post?.body === 'string' ? post.body : '';
  for (const re of [AR_IMAGE_RE, REMOTE_IMAGE_RE]) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(body)) !== null) add(match[1]);
  }
  return ids;
}

/** Read the local image mirror directory into a sorted id -> filename index. */
export async function readLocalImageIndex(root) {
  const dir = imagesDir(root);
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { files: [], byId: new Map() };
    throw error;
  }
  const files = entries
    .filter((entry) => entry.isFile() && LOCAL_IMAGE_FILE_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const byId = new Map();
  for (const file of files) {
    const id = file.split('.')[0];
    if (!byId.has(id)) byId.set(id, file);
  }
  return { files, byId };
}

async function fetchRemoteImage(config, id, { fetchImpl } = {}) {
  const urls = [cdnImageUrl(config.cdnBase, id, IMAGE_LARGE_WIDTH), arweaveUrl(id)];
  let lastError;
  for (const url of urls) {
    try {
      return await fetchBinary(url, {
        fetchImpl,
        timeout: 30000,
        retries: 1,
        retryDelay: 400,
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error(`图片 ${id} 下载失败`);
}

/**
 * Mirror referenced images into content/images/<id>.<ext> so the built site
 * stays independent of external CDNs. Failures are reported but non-fatal:
 * the build falls back to remote URLs and the next sync retries.
 */
export async function ensureLocalImages({
  root,
  config,
  ids = [],
  fetchImpl,
  log = () => {},
  concurrency = IMAGE_DOWNLOAD_CONCURRENCY,
} = {}) {
  const wanted = [];
  const seen = new Set();
  for (const id of ids) {
    if (!isValidImageId(id) || seen.has(id)) continue;
    seen.add(id);
    wanted.push(id);
  }
  const { byId } = await readLocalImageIndex(root);
  const missing = wanted.filter((id) => !byId.has(id));
  const failed = [];
  let downloaded = 0;

  if (missing.length > 0) {
    const dir = imagesDir(root);
    const results = await mapLimit(missing, concurrency, async (id) => {
      try {
        const { bytes, contentType } = await fetchRemoteImage(config, id, { fetchImpl });
        const extension = detectImageExtension(bytes, contentType);
        const fileName = `${id}.${extension}`;
        await writeFileAtomic(path.join(dir, fileName), bytes);
        return { id, fileName };
      } catch (error) {
        return { id, error: error?.message || String(error) };
      }
    });
    for (const result of results) {
      if (result.error) {
        failed.push({ id: result.id, message: result.error });
        log(`  ! 图片 ${result.id} 下载失败，暂用远端地址（下次同步重试）：${result.error}`);
      } else {
        downloaded += 1;
        log(`  ↓ 图片 ${result.fileName}`);
      }
    }
  }

  return {
    downloaded,
    present: wanted.length - missing.length,
    total: wanted.length,
    failed,
  };
}

/** Remove mirrored image files no longer referenced by any stored post. */
export async function pruneUnusedImages(root, keepIds) {
  const keep = keepIds instanceof Set ? keepIds : new Set(keepIds || []);
  const { files } = await readLocalImageIndex(root);
  const dir = imagesDir(root);
  const removed = [];
  for (const file of files) {
    const id = file.split('.')[0];
    if (keep.has(id)) continue;
    await fs.rm(path.join(dir, file), { force: true });
    removed.push(file);
  }
  return removed;
}

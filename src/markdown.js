import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import hljs from 'highlight.js/lib/common';
import { escapeHtml } from './utils.js';

export const IMAGE_WIDTH = 1240;
export const IMAGE_LARGE_WIDTH = 2048;
export const IMAGE_ID_RE = /^[A-Za-z0-9_-]{43}$/;
export const ARWEAVE_GATEWAY = 'https://arweave.net';

export function isValidImageId(value) {
  return typeof value === 'string' && IMAGE_ID_RE.test(value);
}

export function cdnImageUrl(cdnBase, id, width = IMAGE_WIDTH) {
  return `${cdnBase}/${id}?optimizer=image&width=${width}`;
}

export function arweaveUrl(id) {
  return `${ARWEAVE_GATEWAY}/${id}`;
}

/**
 * Extract a Bodhi/Arweave image id from an ar:// URI or a CDN/gateway URL.
 */
export function imageIdFromSrc(rawSrc, cdnBase = 'https://cdn.bodhi.wtf') {
  const value = String(rawSrc ?? '').trim();
  const arMatch = /^ar:\/\/([A-Za-z0-9_-]{43})$/i.exec(value);
  if (arMatch) return arMatch[1];
  const prefixes = [
    `${String(cdnBase).replace(/\/+$/, '')}/`,
    'https://cdn.bodhi.wtf/',
    `${ARWEAVE_GATEWAY}/`,
  ];
  for (const prefix of prefixes) {
    if (!value.startsWith(prefix)) continue;
    const id = value.slice(prefix.length).split(/[/?#]/)[0];
    if (isValidImageId(id)) return id;
  }
  return '';
}

export function safeHref(value) {
  const href = String(value ?? '').trim();
  if (!href) return '';
  if (/^(https?:|mailto:)/i.test(href)) return href;
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  if (href.startsWith('#') || href.startsWith('./') || href.startsWith('../')) return href;
  return '';
}

function inlineChildrenText(children = []) {
  let out = '';
  for (const child of children) {
    switch (child.type) {
      case 'text':
      case 'code_inline':
        out += child.content;
        break;
      case 'image':
        out += child.children?.length ? inlineChildrenText(child.children) : child.content;
        break;
      case 'softbreak':
      case 'hardbreak':
        out += ' ';
        break;
      case 'html_inline':
        break;
      default:
        if (Array.isArray(child.children)) out += inlineChildrenText(child.children);
    }
  }
  return out;
}

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function highlightCode(code, lang) {
  const info = String(lang || '').trim().split(/\s+/)[0];
  const langName = info.replace(/[^A-Za-z0-9_+#.-]/g, '').toLowerCase();
  let body;
  let known = false;

  if (langName && hljs.getLanguage(langName)) {
    try {
      body = hljs.highlight(code, { language: langName, ignoreIllegals: true }).value;
      known = true;
    } catch {
      known = false;
    }
  }
  if (!known) body = escapeHtml(code);

  const className = known ? `hljs language-${escapeHtml(langName)}` : 'hljs';
  const langAttr = langName ? ` data-lang="${escapeHtml(langName)}"` : '';
  return `<pre class="code-block" tabindex="0"${langAttr}><code class="${className}">${body}</code></pre>`;
}

function imgTag({ src, alt, full, fallback, zoomable }) {
  const attrs = [
    `src="${escapeHtml(src)}"`,
    `alt="${escapeHtml(alt)}"`,
    'loading="lazy"',
    'decoding="async"',
  ];
  if (zoomable) {
    attrs.push('class="zoomable"', `data-full="${escapeHtml(full || src)}"`);
    if (fallback) attrs.push(`data-fallback="${escapeHtml(fallback)}"`);
  }
  return `<img ${attrs.join(' ')}>`;
}

/**
 * Create a markdown renderer + plain-text helpers sharing the same parser.
 */
export function createMarkdown({ cdnBase = 'https://cdn.bodhi.wtf', localImages = null, imagePrefix = '' } = {}) {
  const localImageFile = (id) => {
    if (!id || !localImages) return '';
    if (typeof localImages.get === 'function') return localImages.get(id) || '';
    return localImages[id] || '';
  };
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    breaks: false,
    typographer: false,
    highlight: highlightCode,
  });

  md.use(taskLists, { enabled: true, label: true, labelAfter: true });

  const defaultValidateLink = md.validateLink.bind(md);
  md.validateLink = (url) => /^ar:\/\//i.test(url) || defaultValidateLink(url);

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    let href = token.attrGet('href') || '';
    if (/^ar:\/\//i.test(href)) {
      const rest = href.slice(5).replace(/^\/+/, '');
      token.attrSet('href', `https://arweave.net/${rest}`);
    }
    href = token.attrGet('href') || '';
    if (/^https?:\/\//i.test(href)) {
      token.attrSet('target', '_blank');
      token.attrSet('rel', 'noopener noreferrer');
    }
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const rawSrc = token.attrGet('src') || '';
    const alt = self.renderInlineAsText(token.children || [], options, env) || '';
    const imageId = imageIdFromSrc(rawSrc, cdnBase);
    const localFile = localImageFile(imageId);
    if (localFile) {
      const localSrc = `${imagePrefix}images/${localFile}`;
      return imgTag({
        src: localSrc,
        full: localSrc,
        fallback: arweaveUrl(imageId),
        alt,
        zoomable: true,
      });
    }
    if (imageId && /^ar:\/\//i.test(rawSrc)) {
      return imgTag({
        src: cdnImageUrl(cdnBase, imageId, IMAGE_WIDTH),
        full: cdnImageUrl(cdnBase, imageId, IMAGE_LARGE_WIDTH),
        fallback: arweaveUrl(imageId),
        alt,
        zoomable: true,
      });
    }
    if (/^ar:\/\//i.test(rawSrc)) {
      return imgTag({ src: `${ARWEAVE_GATEWAY}/${rawSrc.slice(5).replace(/^\/+/, '')}`, alt, zoomable: true });
    }
    return imgTag({ src: rawSrc, alt, zoomable: true });
  };

  md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const inline = tokens[idx + 1];
    const text = inline && inline.type === 'inline' ? cleanText(inlineChildrenText(inline.children)) : '';
    const headings = env.headings || (env.headings = []);
    const id = `sec-${headings.length + 1}`;
    token.attrSet('id', id);
    headings.push({ level: Number(token.tag.slice(1)), text, id });
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.heading_close = (tokens, idx, options, env) => {
    let openIdx = idx - 1;
    while (openIdx >= 0 && tokens[openIdx].type !== 'heading_open') openIdx -= 1;
    const id = openIdx >= 0 ? tokens[openIdx].attrGet('id') : '';
    const anchor = id
      ? `<a class="heading-anchor" href="#${escapeHtml(id)}" aria-hidden="true" tabindex="-1">#</a>`
      : '';
    return `${anchor}</${tokens[idx].tag}>\n`;
  };

  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';

  function plainTextFromInline(source) {
    const text = String(source ?? '');
    if (!text.trim()) return '';
    const tokens = md.parseInline(text, {});
    return cleanText(inlineChildrenText(tokens[0]?.children ?? []));
  }

  function plainText(source) {
    const text = String(source ?? '');
    if (!text.trim()) return '';
    const tokens = md.parse(text, {});
    const parts = [];
    for (const token of tokens) {
      if (token.type === 'inline') parts.push(inlineChildrenText(token.children ?? []));
      else if (token.type === 'fence' || token.type === 'code_block') parts.push(token.content);
    }
    return cleanText(parts.join(' '));
  }

  function render(source) {
    const env = { headings: [] };
    const html = md.render(String(source ?? ''), env);
    return { html, headings: env.headings };
  }

  return { md, render, plainText, plainTextFromInline };
}

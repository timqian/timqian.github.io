import {
  escapeHtml,
  escapeXml,
  formatUtcDate,
  shortAddress,
} from './utils.js';
import { IMAGE_LARGE_WIDTH, IMAGE_WIDTH, arweaveUrl, cdnImageUrl } from './markdown.js';

const THEME_INIT =
  "(function(){try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;}catch(e){}})();";

const SVG_BASE =
  'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

const ICONS = {
  moon: `<svg class="icon-moon" ${SVG_BASE}><path d="M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8 8.4 8.4 0 1 0 20.2 14.6Z"/></svg>`,
  sun: `<svg class="icon-sun" ${SVG_BASE}><circle cx="12" cy="12" r="4.1"/><path d="M12 2.6v2.2M12 19.2v2.2M4.4 4.4 6 6M18 18l1.6 1.6M2.6 12h2.2M19.2 12h2.2M4.4 19.6 6 18M18 6l1.6-1.6"/></svg>`,
  rss: `<svg ${SVG_BASE}><path d="M4.5 11.5a8 8 0 0 1 8 8"/><path d="M4.5 4.5a15 15 0 0 1 15 15"/><circle cx="5.2" cy="18.8" r="1.1" fill="currentColor" stroke="none"/></svg>`,
  search: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.2 4.2"/></svg>`,
};

const LIGHTBOX_HTML = `<dialog class="lightbox" id="lightbox" aria-label="图片预览">
  <button class="lightbox-close" type="button" aria-label="关闭预览">✕</button>
  <img class="lightbox-img" alt="">
</dialog>`;

export function postPathname(post) {
  return `/posts/${post.slug}/`;
}

export function galleryImageIds(post) {
  const body = post.body || '';
  return (post.images || []).filter((id) => !body.includes(id));
}

function absoluteUrl(ctx, pathname) {
  if (!ctx.site.url) return '';
  return `${ctx.site.url}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function feedBaseUrl(ctx) {
  return ctx.site.url || 'http://localhost:4321';
}

function stripForFeed(html) {
  return String(html || '')
    .replace(/<a class="heading-anchor"[^>]*>.*?<\/a>/g, '')
    .trim();
}

function renderHead(
  ctx,
  {
    pageTitle,
    description,
    canonical = '',
    rootPrefix,
    ogType = 'website',
    ogTitle,
    ogImage = '',
    publishedTime = '',
  },
) {
  const { site, assets } = ctx;
  const lines = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(pageTitle)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    '<meta name="generator" content="bb-bodhi-blog">',
    '<meta name="color-scheme" content="light dark">',
    '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fdfcfb">',
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#1b1a18">',
    `<script>${THEME_INIT}</script>`,
  ];
  if (canonical) lines.push(`<link rel="canonical" href="${escapeHtml(canonical)}">`);
  lines.push(
    `<link rel="icon" href="${rootPrefix}favicon.svg" type="image/svg+xml">`,
    `<link rel="alternate" type="application/atom+xml" title="${escapeHtml(site.title)}" href="${rootPrefix}feed.xml">`,
    `<link rel="stylesheet" href="${rootPrefix}${escapeHtml(assets.css)}">`,
  );
  const customVars = [];
  if (ctx.config.siteLinkColor) {
    customVars.push(`--link-color:${ctx.config.siteLinkColor}`, `--link-hover:${ctx.config.siteLinkColor}`);
  }
  if (ctx.config.siteSelectionColor) {
    customVars.push(`--selection:${ctx.config.siteSelectionColor}`);
  }
  if (customVars.length > 0) {
    lines.push(`<style>:root{${customVars.join(';')};}</style>`);
  }

  // Open Graph / Twitter
  const title = ogTitle || pageTitle;
  lines.push(
    `<meta property="og:site_name" content="${escapeHtml(site.title)}">`,
    `<meta property="og:type" content="${ogType}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:locale" content="${escapeHtml(site.lang.replace('-', '_'))}">`,
  );
  if (canonical) lines.push(`<meta property="og:url" content="${escapeHtml(canonical)}">`);
  if (ogImage) {
    lines.push(
      `<meta property="og:image" content="${escapeHtml(ogImage)}">`,
      '<meta name="twitter:card" content="summary_large_image">',
    );
  } else {
    lines.push('<meta name="twitter:card" content="summary">');
  }
  if (publishedTime) lines.push(`<meta property="article:published_time" content="${escapeHtml(publishedTime)}">`);
  return lines.join('\n');
}

function renderHeader(ctx, rootPrefix) {
  const { site } = ctx;
  const logoSrc = site.logo
    ? site.logo.external
      ? site.logo.url
      : `${rootPrefix}${site.logo.url}`
    : '';
  const logoHtml = logoSrc
    ? `<img class="brand-mark" src="${escapeHtml(logoSrc)}" alt="" decoding="async">`
    : '';
  const aboutHref = site.about ? `${rootPrefix}${site.about.pathname.slice(1)}` : '';
  const aboutHtml = aboutHref
    ? `<a class="header-link" href="${escapeHtml(aboutHref)}">About</a>`
    : '';
  return `<header class="site-header">
  <a class="brand" href="${rootPrefix}">${logoHtml}<span class="brand-name">${escapeHtml(site.title)}</span></a>
  <div class="header-actions">
    ${aboutHtml}<a class="icon-btn" href="${rootPrefix}feed.xml" aria-label="RSS 订阅" title="RSS 订阅">${ICONS.rss}</a>
    <button class="icon-btn theme-toggle" type="button" data-theme-toggle aria-label="切换深浅色主题" title="切换深浅色主题">${ICONS.moon}${ICONS.sun}</button>
  </div>
</header>`;
}

function renderFooter(ctx) {
  const { site, config } = ctx;
  const bbUrl = config.repoUrl || 'https://github.com/timqian/bb';
  const bodhiUrl = config.token ? `${config.webBase}/token/${config.token}` : config.webBase;
  return `<footer class="site-footer">
  <p>© ${ctx.year} ${escapeHtml(site.title)}</p>
  <p class="footer-powered">Powered by <a href="${escapeHtml(bbUrl)}" target="_blank" rel="noopener">BB</a> &amp; <a href="${escapeHtml(bodhiUrl)}" target="_blank" rel="noopener">Bodhi</a></p>
</footer>`;
}

function wrapDocument(ctx, { head, bodyClass, rootPrefix, main, lightbox = false, withScript = true, skipLink = true }) {
  const { site, assets } = ctx;
  return `<!doctype html>
<html lang="${escapeHtml(site.lang)}">
<head>
${head}
</head>
<body class="${bodyClass}">
${skipLink ? '<a class="skip-link" href="#main">跳到正文</a>\n' : ''}<div class="page">
${renderHeader(ctx, rootPrefix)}
<main id="main">
${main}
</main>
${renderFooter(ctx)}
</div>
${lightbox ? `${LIGHTBOX_HTML}\n` : ''}${withScript ? `<script src="${rootPrefix}${escapeHtml(assets.js)}" defer></script>\n` : ''}</body>
</html>
`;
}

export function renderHome(ctx) {
  const { posts, config, site } = ctx;
  const rootPrefix = './';
  const head = renderHead(ctx, {
    pageTitle: site.title,
    description: site.description,
    canonical: absoluteUrl(ctx, '/'),
    rootPrefix,
    ogType: 'website',
    ogTitle: site.title,
  });

  const showSearch = posts.length >= 8;
  const tools =
    posts.length > 0 && showSearch
      ? `<div class="list-tools"><label class="search-box">${ICONS.search}<input class="search-input" type="search" placeholder="搜索标题…" autocomplete="off" spellcheck="false" aria-label="按标题或日期搜索文章" data-search></label></div>`
      : '';

  let listHtml;
  if (posts.length > 0) {
    const items = posts
      .map((post) => {
        const dateLabel = formatUtcDate(post.date);
        return `<li class="post-item"><a class="post-link" href="posts/${escapeHtml(post.slug)}/">${escapeHtml(post.title)}</a><time class="post-date" datetime="${escapeHtml(post.date)}">${escapeHtml(dateLabel)}</time></li>`;
      })
      .join('\n');
    listHtml = `<ul class="post-list" data-post-list>
${items}
</ul>
<p class="post-empty" data-post-empty>没有找到匹配的文章。</p>`;
  } else {
    listHtml = `<div class="empty-state">
  <p>还没有文章。</p>
  <p class="empty-hint">在 Bodhi 上发布内容后，同步任务会把文章带到这里。</p>
</div>`;
  }

  const main = `<h1 class="visually-hidden">${escapeHtml(site.title)}</h1>
${config.siteDescription ? `<p class="site-tagline">${escapeHtml(config.siteDescription)}</p>\n` : ''}${tools}
${listHtml}`;

  return wrapDocument(ctx, { head, bodyClass: 'home-page', rootPrefix, main });
}

function renderGallery(ctx, post) {
  const leftover = galleryImageIds(post);
  if (leftover.length === 0) return { html: '', count: 0 };
  const { config } = ctx;
  const images = leftover
    .map((id, index) => {
      const src = cdnImageUrl(config.cdnBase, id, IMAGE_WIDTH);
      const full = cdnImageUrl(config.cdnBase, id, IMAGE_LARGE_WIDTH);
      const fallback = arweaveUrl(id);
      return `<img class="zoomable" src="${escapeHtml(src)}" data-full="${escapeHtml(full)}" data-fallback="${escapeHtml(fallback)}" alt="文章配图 ${index + 1}" loading="lazy" decoding="async">`;
    })
    .join('\n');
  return {
    html: `<div class="gallery${leftover.length === 1 ? ' is-single' : ''}" aria-label="文章配图">\n${images}\n</div>`,
    count: leftover.length,
  };
}

function renderQuote(post) {
  if (!post.quote) return '';
  const author = post.quote.authorName || shortAddress(post.quote.creator) || 'Bodhi';
  const url = post.quote.url || '';
  const text = post.quote.excerpt || '';
  const link = url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">在 Bodhi 查看 <span aria-hidden="true">↗</span></a>`
    : '';
  return `<aside class="quote-card" aria-label="引用的内容">
  <div class="quote-head"><span class="quote-label">引用</span><span class="quote-author">${escapeHtml(author)}</span>${link}</div>${text ? `\n  <p class="quote-text">${escapeHtml(text)}</p>` : ''}
</aside>`;
}

export function renderPost(ctx, post) {
  const { config, site } = ctx;
  const rootPrefix = '../../';
  const rendered = ctx.rendered.get(post.slug) || { html: '' };
  const canonical = absoluteUrl(ctx, postPathname(post));
  const dateLabel = formatUtcDate(post.date);

  const bodyImageMatch = /<img[^>]+src="([^"]+)"/.exec(rendered.html);
  let ogImage = '';
  // The src comes from already-rendered HTML, so undo attribute escaping before
  // passing it back through the head renderer (which escapes attributes again).
  const decodedSrc = (bodyImageMatch?.[1] || '')
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>');
  if (bodyImageMatch && /^https?:\/\//i.test(decodedSrc)) {
    ogImage = decodedSrc;
  } else if (post.images.length > 0) {
    ogImage = cdnImageUrl(config.cdnBase, post.images[0], IMAGE_WIDTH);
  }

  const head = renderHead(ctx, {
    pageTitle: `${post.title} · ${site.title}`,
    description: post.excerpt || site.description,
    canonical,
    rootPrefix,
    ogType: 'article',
    ogTitle: post.title,
    ogImage,
    publishedTime: post.date,
  });

  const proseHtml = rendered.html.trim() ? `<div class="prose">\n${rendered.html.trim()}\n</div>` : '';
  const gallery = renderGallery(ctx, post);
  const quoteHtml = renderQuote(post);

  const main = `<article class="post">
  <header class="post-header">
    <h1 class="post-title">${escapeHtml(post.title)}</h1>
    <time class="post-date" datetime="${escapeHtml(post.date)}">${escapeHtml(dateLabel)}</time>
  </header>
${[proseHtml, gallery.html, quoteHtml].filter(Boolean).join('\n')}
</article>`;

  const hasZoomable = /class="[^"]*zoomable/.test(rendered.html) || gallery.count > 0;
  return wrapDocument(ctx, {
    head,
    bodyClass: 'post-page',
    rootPrefix,
    main,
    lightbox: hasZoomable,
  });
}

export function renderNotFound(ctx) {
  const { site } = ctx;
  const rootPrefix = `${site.basePath || ''}/`;
  const head = renderHead(ctx, {
    pageTitle: `页面没有找到 · ${site.title}`,
    description: `404 · ${site.title}`,
    rootPrefix,
    ogType: 'website',
    ogTitle: '页面没有找到',
  });
  const main = `<div class="not-found">
  <p class="not-found-code">404</p>
  <h1>这一页走丢了</h1>
  <p>链接可能已失效，或者这篇文章已经被移除。</p>
  <a class="not-found-link" href="${rootPrefix}">← 返回全部文章</a>
</div>`;
  return wrapDocument(ctx, {
    head,
    bodyClass: 'not-found-page',
    rootPrefix,
    main,
    withScript: false,
    skipLink: false,
  });
}

export function renderFeed(ctx) {
  const { posts, config, site } = ctx;
  const base = feedBaseUrl(ctx);
  const homeUrl = `${base}/`;
  const feedUrl = `${base}/feed.xml`;
  const updated = posts[0]?.date || new Date().toISOString();
  const siteAuthor = site.author || site.title;

  const entries = posts
    .map((post) => {
      const url = `${base}${postPathname(post)}`;
      const rendered = ctx.rendered.get(post.slug)?.html || '';
      let content = stripForFeed(rendered);
      const leftover = galleryImageIds(post);
      if (leftover.length > 0) {
        content += leftover
          .map((id) => `<p><img src="${cdnImageUrl(config.cdnBase, id, IMAGE_WIDTH)}" alt="文章配图"></p>`)
          .join('');
      }
      if (post.quote && post.quote.excerpt) {
        const quoteAuthor = post.quote.authorName || shortAddress(post.quote.creator) || 'Bodhi';
        content += `<blockquote><p>引用 ${escapeHtml(quoteAuthor)}：${escapeHtml(post.quote.excerpt)}</p></blockquote>`;
      }
      if (!content.trim()) content = `<p>${escapeHtml(post.excerpt || post.title)}</p>`;
      const postAuthor = post.authorName || shortAddress(post.author) || siteAuthor;
      return `  <entry>
    <title>${escapeXml(post.title)}</title>
    <link href="${escapeXml(url)}" rel="alternate" type="text/html"/>
    <id>${escapeXml(url)}</id>
    <published>${escapeXml(post.date)}</published>
    <updated>${escapeXml(post.date)}</updated>
    <author><name>${escapeXml(postAuthor)}</name></author>
    <summary type="text">${escapeXml(post.excerpt || '')}</summary>
    <content type="html">${escapeXml(content)}</content>
  </entry>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${escapeXml(site.lang)}">
  <title>${escapeXml(site.title)}</title>
  <subtitle>${escapeXml(site.description)}</subtitle>
  <link href="${escapeXml(feedUrl)}" rel="self" type="application/atom+xml"/>
  <link href="${escapeXml(homeUrl)}" rel="alternate" type="text/html"/>
  <updated>${escapeXml(updated)}</updated>
  <id>${escapeXml(homeUrl)}</id>
  <author><name>${escapeXml(siteAuthor)}</name></author>
  <generator version="1.0">bb-bodhi-blog</generator>
${entries}${entries ? '\n' : ''}</feed>
`;
}

export function renderSitemap(ctx) {
  const base = ctx.site.url;
  const urls = [`  <url><loc>${escapeXml(`${base}/`)}</loc></url>`];
  for (const post of ctx.posts) {
    const lastmod = formatUtcDate(post.date);
    urls.push(
      `  <url><loc>${escapeXml(`${base}${postPathname(post)}`)}</loc><lastmod>${escapeXml(lastmod)}</lastmod></url>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

export function renderRobots(ctx) {
  const lines = ['User-agent: *', 'Allow: /'];
  if (ctx.site.url) lines.push('', `Sitemap: ${ctx.site.url}/sitemap.xml`);
  return `${lines.join('\n')}\n`;
}

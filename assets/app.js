(function () {
  'use strict';

  var root = document.documentElement;
  var THEME_KEY = 'theme';
  var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function storedTheme() {
    try {
      var value = localStorage.getItem(THEME_KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (error) {
      return null;
    }
  }

  function effectiveTheme() {
    return root.dataset.theme || (media && media.matches ? 'dark' : 'light');
  }

  function updateThemeButtons() {
    var label = effectiveTheme() === 'dark' ? '切换到浅色主题' : '切换到深色主题';
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].setAttribute('aria-label', label);
      buttons[i].setAttribute('title', label);
    }
  }

  var initialTheme = storedTheme();
  if (initialTheme) {
    root.dataset.theme = initialTheme;
  } else {
    delete root.dataset.theme;
  }
  updateThemeButtons();

  var toggleButtons = document.querySelectorAll('[data-theme-toggle]');
  for (var b = 0; b < toggleButtons.length; b += 1) {
    toggleButtons[b].addEventListener('click', function () {
      var next = effectiveTheme() === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch (error) {
        /* storage unavailable: theme still applies for this page view */
      }
      updateThemeButtons();
    });
  }

  if (media) {
    var onSchemeChange = function () {
      updateThemeButtons();
    };
    if (media.addEventListener) media.addEventListener('change', onSchemeChange);
    else if (media.addListener) media.addListener(onSchemeChange);
  }

  /* ---------- Home: title/date search ---------- */

  var list = document.querySelector('[data-post-list]');
  var search = document.querySelector('[data-search]');
  if (list && search) {
    var items = Array.prototype.slice.call(list.querySelectorAll('.post-item'));
    var empty = document.querySelector('[data-post-empty]');
    var count = document.querySelector('[data-post-count]');
    var total = items.length;

    var applyFilter = function () {
      var query = search.value.trim().toLowerCase();
      var visible = 0;
      for (var i = 0; i < items.length; i += 1) {
        var item = items[i];
        var link = item.querySelector('.post-link');
        var date = item.querySelector('.post-date');
        var haystack = ((link ? link.textContent : '') + ' ' + (date ? date.textContent : '')).toLowerCase();
        var match = !query || haystack.indexOf(query) !== -1;
        item.hidden = !match;
        if (match) visible += 1;
      }
      if (empty) empty.classList.toggle('is-visible', visible === 0);
      if (count) count.textContent = query ? visible + ' / ' + total + ' 篇' : '共 ' + total + ' 篇';
    };

    search.addEventListener('input', applyFilter);
    search.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && search.value) {
        search.value = '';
        applyFilter();
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      var active = document.activeElement;
      var tag = active && active.tagName ? active.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || (active && active.isContentEditable)) return;
      event.preventDefault();
      search.focus();
    });
  }

  /* ---------- Images: Arweave fallback + lightbox ---------- */

  document.addEventListener(
    'error',
    function (event) {
      var img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      var fallback = img.getAttribute('data-fallback');
      if (!fallback) return;
      img.removeAttribute('data-fallback');
      if (img.src !== fallback) img.src = fallback;
    },
    true,
  );

  var lightbox = document.getElementById('lightbox');
  if (lightbox) {
    var lightboxImg = lightbox.querySelector('.lightbox-img');
    var closeButton = lightbox.querySelector('.lightbox-close');

    var openLightbox = function (src, alt) {
      if (!src || !lightboxImg) return;
      lightboxImg.src = src;
      lightboxImg.alt = alt || '';
      if (typeof lightbox.showModal === 'function') lightbox.showModal();
      else lightbox.setAttribute('open', '');
      document.body.classList.add('lightbox-open');
    };

    var closeLightbox = function () {
      if (typeof lightbox.close === 'function' && lightbox.open) lightbox.close();
      else lightbox.removeAttribute('open');
      document.body.classList.remove('lightbox-open');
    };

    if (closeButton) closeButton.addEventListener('click', closeLightbox);
    lightbox.addEventListener('click', function (event) {
      if (event.target === lightbox) closeLightbox();
    });
    lightbox.addEventListener('close', function () {
      document.body.classList.remove('lightbox-open');
      if (lightboxImg) lightboxImg.removeAttribute('src');
    });
    lightboxImg.addEventListener('error', function () {
      var fallback = lightboxImg.getAttribute('data-fallback');
      if (fallback && lightboxImg.src !== fallback) {
        lightboxImg.removeAttribute('data-fallback');
        lightboxImg.src = fallback;
      }
    });

    var zoomables = document.querySelectorAll('img.zoomable');
    for (var z = 0; z < zoomables.length; z += 1) {
      (function (img) {
        var alt = img.alt || '';
        img.tabIndex = 0;
        img.setAttribute('role', 'button');
        img.setAttribute('aria-label', alt ? '查看大图：' + alt : '查看大图');
        var activate = function () {
          var full = img.getAttribute('data-full') || img.currentSrc || img.src;
          openLightbox(full, alt);
          if (lightboxImg && img.getAttribute('data-fallback')) {
            lightboxImg.setAttribute('data-fallback', img.getAttribute('data-fallback'));
          } else if (lightboxImg) {
            lightboxImg.removeAttribute('data-fallback');
          }
        };
        img.addEventListener('click', activate);
        img.addEventListener('keydown', function (event) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate();
          }
        });
      })(zoomables[z]);
    }
  }

  /* ---------- Code blocks: copy button ---------- */

  var blocks = document.querySelectorAll('.prose pre.code-block');
  for (var p = 0; p < blocks.length; p += 1) {
    (function (pre) {
      var frame = document.createElement('div');
      frame.className = 'code-frame';
      if (pre.parentNode) pre.parentNode.insertBefore(frame, pre);
      frame.appendChild(pre);

      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-copy';
      button.textContent = '复制';
      button.setAttribute('aria-label', '复制代码');

      var timer = null;
      button.addEventListener('click', function () {
        var code = pre.querySelector('code');
        var text = code ? code.innerText : pre.innerText;
        var copyText = navigator.clipboard && navigator.clipboard.writeText
          ? navigator.clipboard.writeText(text)
          : Promise.reject(new Error('clipboard unavailable'));
        copyText
          .then(function () {
            button.textContent = '已复制';
          })
          .catch(function () {
            try {
              var area = document.createElement('textarea');
              area.value = text;
              area.setAttribute('readonly', '');
              area.style.position = 'fixed';
              area.style.opacity = '0';
              document.body.appendChild(area);
              area.select();
              var ok = document.execCommand('copy');
              button.textContent = ok ? '已复制' : '复制失败';
              area.remove();
            } catch (error) {
              button.textContent = '复制失败';
            }
          })
          .then(function () {
            window.clearTimeout(timer);
            timer = window.setTimeout(function () {
              button.textContent = '复制';
            }, 1800);
          });
      });

      frame.appendChild(button);
    })(blocks[p]);
  }
})();

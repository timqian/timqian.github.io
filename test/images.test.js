import test from 'node:test';
import assert from 'node:assert/strict';
import { collectPostImageIds, detectImageExtension } from '../src/images.js';
import { createMarkdown } from '../src/markdown.js';
import { IMG_1, IMG_2, IMG_3 } from '../test-support/helpers.js';

test('detectImageExtension uses magic bytes first and Content-Type as fallback', () => {
  assert.equal(detectImageExtension(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  assert.equal(detectImageExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(detectImageExtension(Buffer.from('GIF89a....')), 'gif');
  assert.equal(
    detectImageExtension(Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')])),
    'webp',
  );
  assert.equal(detectImageExtension(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), 'svg');
  assert.equal(detectImageExtension(Buffer.from([1, 2, 3]), 'image/png'), 'png');
  assert.equal(detectImageExtension(Buffer.from([1, 2, 3]), 'application/octet-stream'), 'bin');
});

test('collectPostImageIds gathers front matter images and body ar:// / CDN references', () => {
  const body = [
    `![a](ar://${IMG_1})`,
    `![dup](ar://${IMG_1})`,
    `![cdn](https://cdn.bodhi.wtf/${IMG_2}?optimizer=image&width=1240)`,
    'not an image: ar://bad',
  ].join('\n');
  const ids = collectPostImageIds({ images: [IMG_3, 'invalid'], body });
  assert.deepEqual(ids, [IMG_3, IMG_1, IMG_2]);
});

test('createMarkdown prefers mirrored local images and falls back to CDN + Arweave', () => {
  const local = createMarkdown({
    localImages: new Map([[IMG_1, `${IMG_1}.png`]]),
    imagePrefix: '../../',
  });
  const html = local.render(`![图](ar://${IMG_1})`).html;
  assert.ok(html.includes(`src="../../images/${IMG_1}.png"`));
  assert.ok(html.includes(`data-full="../../images/${IMG_1}.png"`));
  assert.ok(html.includes(`data-fallback="https://arweave.net/${IMG_1}"`));

  const fromCdnUrl = local.render(`![图](https://cdn.bodhi.wtf/${IMG_1}?optimizer=image&width=1240)`).html;
  assert.ok(fromCdnUrl.includes(`src="../../images/${IMG_1}.png"`));

  const remote = local.render(`![图](ar://${IMG_2})`).html;
  assert.ok(remote.includes(`src="https://cdn.bodhi.wtf/${IMG_2}?optimizer=image&amp;width=1240"`));
  assert.ok(remote.includes(`data-full="https://cdn.bodhi.wtf/${IMG_2}?optimizer=image&amp;width=2048"`));
  assert.ok(remote.includes(`data-fallback="https://arweave.net/${IMG_2}"`));
});

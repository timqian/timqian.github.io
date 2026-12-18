import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  escapeXml,
  formatUtcDate,
  isAddress,
  mapLimit,
  normalizeNewlines,
  shortAddress,
  truncateText,
  uniqueBy,
} from '../src/utils.js';

test('escapeHtml / escapeXml escape markup characters', () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(escapeXml(`<&>"'`), '&lt;&amp;&gt;&quot;&apos;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeXml(undefined), '');
});

test('truncateText counts code points and keeps short text intact', () => {
  assert.equal(truncateText('你好世界', 4), '你好世界');
  assert.equal(truncateText('你好世界啊', 4), '你好世界…');
  assert.equal(truncateText('  abcdef  ', 3), 'abc…');
  assert.equal(truncateText('😀😀😀', 2), '😀😀…');
  assert.equal(truncateText('', 5), '');
});

test('normalizeNewlines strips BOM and normalizes CRLF/CR', () => {
  assert.equal(normalizeNewlines('\uFEFFa\r\nb\rc'), 'a\nb\nc');
});

test('formatUtcDate formats as YYYY-MM-DD in UTC', () => {
  assert.equal(formatUtcDate('2026-06-28T17:30:00.000Z'), '2026-06-28');
  assert.equal(formatUtcDate('2026-06-28T23:59:59.000Z'), '2026-06-28');
  assert.throws(() => formatUtcDate('not a date'), /无效的日期/);
});

test('isAddress / shortAddress', () => {
  assert.equal(isAddress('0xe49D20982332D013be53035543dB2437F0173879'), true);
  assert.equal(isAddress('0x1234'), false);
  assert.equal(isAddress('e49D20982332D013be53035543dB2437F0173879'), false);
  assert.equal(isAddress(null), false);
  assert.equal(shortAddress('0xe49D20982332D013be53035543dB2437F0173879'), '0xe49D…3879');
  assert.equal(shortAddress(''), '');
  assert.equal(shortAddress('short'), 'short');
});

test('mapLimit preserves order and bounds concurrency', async () => {
  let active = 0;
  let peak = 0;
  const input = Array.from({ length: 11 }, (_, i) => i);
  const result = await mapLimit(input, 3, async (item) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, (10 - item) * 2));
    active -= 1;
    return item * 2;
  });
  assert.deepEqual(result, input.map((i) => i * 2));
  assert.ok(peak <= 3, `peak concurrency was ${peak}`);
  assert.deepEqual(await mapLimit([], 4, async () => 1), []);
});

test('uniqueBy keeps first occurrence', () => {
  assert.deepEqual(uniqueBy([1, 2, 3, 2, 1], (n) => n), [1, 2, 3]);
});

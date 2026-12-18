import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJson, HttpError } from '../src/api.js';

function jsonResponse(status, data) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

test('fetchJson retries retryable statuses and returns parsed JSON', async () => {
  let calls = 0;
  const data = await fetchJson('https://example.test/a', {
    retryDelay: 1,
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return jsonResponse(503, { error: 'busy' });
      if (calls === 2) return jsonResponse(429, { error: 'slow down' });
      return jsonResponse(200, { ok: true });
    },
  });
  assert.deepEqual(data, { ok: true });
  assert.equal(calls, 3);
});

test('fetchJson does not retry non-retryable HTTP errors', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      fetchJson('https://example.test/missing', {
        retryDelay: 1,
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse(404, { error: 'nope' });
        },
      }),
    (error) => error instanceof HttpError && error.status === 404 && /HTTP 404/.test(error.message),
  );
  assert.equal(calls, 1);
});

test('fetchJson throws HttpError for invalid JSON', async () => {
  const calls = [];
  await assert.rejects(
    () =>
      fetchJson('https://example.test/bad-json', {
        retryDelay: 1,
        fetchImpl: async (url) => {
          calls.push(url);
          return { ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } };
        },
      }),
    (error) => error instanceof HttpError && /不是有效的 JSON/.test(error.message),
  );
  assert.equal(calls.length, 1);
});

test('fetchJson wraps timeouts and network failures with the URL', async () => {
  let timeoutCalls = 0;
  await assert.rejects(
    () =>
      fetchJson('https://example.test/slow', {
        retries: 1,
        retryDelay: 1,
        fetchImpl: async () => {
          timeoutCalls += 1;
          const error = new Error('timed out');
          error.name = 'TimeoutError';
          throw error;
        },
      }),
    /请求超时：https:\/\/example\.test\/slow/,
  );
  assert.equal(timeoutCalls, 2);

  await assert.rejects(
    () =>
      fetchJson('https://example.test/down', {
        retries: 0,
        fetchImpl: async () => {
          throw new Error('ECONNREFUSED');
        },
      }),
    /请求失败：https:\/\/example\.test\/down（ECONNREFUSED）/,
  );
});

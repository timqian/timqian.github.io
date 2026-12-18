import { setTimeout as delay } from 'node:timers/promises';

export const USER_AGENT = 'bb-bodhi-blog/1.0 (+https://github.com/)';

export class HttpError extends Error {
  constructor(message, status, url) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

function retryableStatus(status) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function describeError(error, url) {
  if (error instanceof HttpError) return error;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new Error(`请求超时：${url}`);
  }
  return new Error(`请求失败：${url}（${error?.message || error}）`);
}

/**
 * Fetch JSON with a timeout and a couple of retries for transient failures.
 */
export async function fetchJson(
  url,
  { timeout = 20000, retries = 2, headers = {}, fetchImpl = globalThis.fetch, retryDelay = 600 } = {},
) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: {
          accept: 'application/json',
          'user-agent': USER_AGENT,
          ...headers,
        },
        signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) {
        const error = new HttpError(`HTTP ${response.status}：${url}`, response.status, url);
        if (!retryableStatus(response.status) || attempt === retries) throw error;
        lastError = error;
      } else {
        try {
          return await response.json();
        } catch {
          throw new HttpError(`响应不是有效的 JSON：${url}`, response.status, url);
        }
      }
    } catch (error) {
      if (error instanceof HttpError && !retryableStatus(error.status)) throw error;
      if (error instanceof HttpError && error.status && attempt === retries) throw error;
      lastError = error instanceof HttpError ? error : describeError(error, url);
    }
    await delay(retryDelay * 2 ** attempt);
  }
  throw lastError;
}

/**
 * Fetch a binary resource (used to mirror post images into the repository).
 * Returns the bytes together with the response Content-Type for format detection.
 */
export async function fetchBinary(
  url,
  {
    timeout = 30000,
    retries = 1,
    headers = {},
    fetchImpl = globalThis.fetch,
    retryDelay = 500,
    accept = 'image/*,*/*;q=0.8',
  } = {},
) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: {
          accept,
          'user-agent': USER_AGENT,
          ...headers,
        },
        signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) {
        const error = new HttpError(`HTTP ${response.status}：${url}`, response.status, url);
        if (!retryableStatus(response.status) || attempt === retries) throw error;
        lastError = error;
      } else {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length === 0) {
          throw new HttpError(`响应内容为空：${url}`, response.status, url);
        }
        const contentType = response.headers?.get?.('content-type') || '';
        return { bytes, contentType };
      }
    } catch (error) {
      if (error instanceof HttpError && !retryableStatus(error.status)) throw error;
      if (error instanceof HttpError && error.status && attempt === retries) throw error;
      lastError = error instanceof HttpError ? error : describeError(error, url);
    }
    await delay(retryDelay * 2 ** attempt);
  }
  throw lastError;
}

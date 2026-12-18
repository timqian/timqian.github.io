import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const TOKEN = '0x32bE644989F136C33319d9558460924642778C35';
export const AUTHOR_A = '0xe49D20982332D013be53035543dB2437F0173879';
export const AUTHOR_B = '0x66616685715C802642cc33F77A4dCC8177b13F6E';
export const AUTHOR_C = '0x851bdedC8a41e46c5A078f7F9AeE4A0DaaD5D1B5';

export const IMG_1 = 'PvG8BHFT5xnQ1LL_bI3CyIwgo6uX6bxkvcu3QvNxI6o';
export const IMG_2 = 'Mt_Ug1WQtp7rUU6ElM4bDDZ3gfi9c0bu56PYQbREWTc';
export const IMG_3 = 'fYCsU_wRwHArzYpBJISR8s4Og9_exQI5zAgy_8-AkHw';
export const AR_URI_ID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'bb-bodhi-blog-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Build a mock of the public Bodhi API + Arweave gateway + CDN.
 * Action fields: actionKey, actionId, creator, createdAt, body, images, quote,
 * uri, excerpt, noBody (detail.body = null), failDetailStatus (HTTP error),
 * listImages (images shown in the list payload).
 */
export function createMockBodhi({
  token = TOKEN,
  actions = [],
  tokenName = '测试代币',
  tokenSymbol = 'TEST',
  pageSize = 100,
  names = {},
  arweave = {},
  tokenInfoStatus = 200,
  repeatPage = false,
} = {}) {
  const arweaveRequests = [];
  const listRequests = [];
  const detailRequests = [];
  const tokenRequests = [];

  async function fetchImpl(input, init) {
    const url = new URL(String(input));
    const respond = (status, data) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => data,
    });

    if (url.hostname === 'api.bodhi.wtf') {
      const pathname = url.pathname;
      if (pathname === `/v1/tokens/${token}`) {
        tokenRequests.push(url.pathname);
        if (tokenInfoStatus !== 200) return respond(tokenInfoStatus, { error: 'token unavailable' });
        return respond(200, { address: token, name: tokenName, symbol: tokenSymbol });
      }
      if (pathname === `/v1/tokens/${token}/actions`) {
        const start = Number(url.searchParams.get('start') ?? 0);
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 20), pageSize);
        listRequests.push({ start, limit });
        const effectiveStart = repeatPage && listRequests.length > 1 ? 0 : start;
        const items = actions.slice(effectiveStart, effectiveStart + limit).map((action) => {
          const item = {
            token,
            fundingVersion: 2,
            actionId: action.actionId,
            actionKey: action.actionKey,
            uri: action.uri,
            excerpt: action.excerpt ?? '',
            body: null,
            images: action.listImages ?? [],
            creator: action.creator,
            createdAt: action.createdAt,
            refs: action.refs ?? [],
          };
          if (action.quote) item.quote = action.quote;
          return item;
        });
        return respond(200, { items, names, start, limit });
      }
      const detailMatch = new RegExp(`^/v1/tokens/${token}/actions/([^/]+)$`).exec(pathname);
      if (detailMatch) {
        const key = decodeURIComponent(detailMatch[1]);
        detailRequests.push(key);
        const action = actions.find((item) => item.actionKey === key);
        if (!action) return respond(404, { error: 'action not found' });
        if (action.failDetailStatus) return respond(action.failDetailStatus, { error: 'detail unavailable' });
        return respond(200, {
          token,
          actionId: action.actionId,
          actionKey: action.actionKey,
          uri: action.uri,
          excerpt: action.excerpt ?? '',
          body: action.noBody ? null : (action.body ?? ''),
          images: action.images ?? [],
          creator: action.creator,
          createdAt: action.createdAt,
          quote: action.quote,
          refs: action.refs ?? [],
          names,
        });
      }
      return respond(404, { error: 'not found' });
    }

    if (url.hostname === 'arweave.net') {
      const id = url.pathname.replace(/^\//, '');
      arweaveRequests.push(id);
      if (!Object.hasOwn(arweave, id)) return respond(404, { error: 'not found' });
      return respond(200, arweave[id]);
    }

    throw new Error(`Unexpected request in test mock: ${url}`);
  }

  return { fetchImpl, listRequests, detailRequests, arweaveRequests, tokenRequests };
}

export function makeAction({
  actionKey,
  actionId,
  creator,
  createdAt,
  body = '',
  excerpt = '',
  images = [],
  quote = null,
  uri = null,
  ...rest
}) {
  return {
    actionKey,
    actionId: actionId ?? String(actionKey).replace(/^v\d+-/, ''),
    creator,
    createdAt,
    body,
    excerpt,
    images,
    quote,
    uri: uri ?? `ar://${AR_URI_ID}`,
    ...rest,
  };
}

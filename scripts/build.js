#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveEnv } from '../src/env.js';
import { buildSite } from '../src/build.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  const env = resolveEnv({ root });
  await buildSite({ root, env, log: (line) => console.log(line) });
} catch (error) {
  console.error(`✗ 构建失败：${error?.message || error}`);
  process.exitCode = 1;
}

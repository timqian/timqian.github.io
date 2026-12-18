#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveEnv } from '../src/env.js';
import { ConfigError } from '../src/config.js';
import { sync } from '../src/sync.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  const env = resolveEnv({ root });
  const { stats, totalActions, selected } = await sync({
    root,
    env,
    log: (line) => console.log(line),
  });
  const parts = [`新增 ${stats.added} 篇`, `更新 ${stats.updated} 篇`, `未变 ${stats.unchanged} 篇`];
  if (stats.removed > 0) parts.push(`移除 ${stats.removed} 篇`);
  if (stats.skipped.length > 0) parts.push(`跳过 ${stats.skipped.length} 篇`);
  if (stats.imagesDownloaded > 0) parts.push(`下载图片 ${stats.imagesDownloaded} 张`);
  if (stats.imagesFailed.length > 0) parts.push(`图片失败 ${stats.imagesFailed.length} 张`);
  console.log(`✓ 同步完成：${totalActions} 条 actions 中选中 ${selected} 条（${parts.join(' · ')}）`);
  if (stats.skipped.length > 0) {
    console.log('  有 action 本次未能同步，下次运行时会自动重试。');
  }
  if (stats.imagesFailed.length > 0) {
    console.log('  有图片本次未能下载（已暂用远端地址），下次运行时会自动重试。');
  }
} catch (error) {
  if (error instanceof ConfigError) {
    console.error(error.message);
    console.error('\n请在项目根目录的 .env 文件中填写 TOKEN 和 AUTHORS（格式可参考 .env.example）。');
  } else {
    console.error(`✗ 同步失败：${error?.message || error}`);
  }
  process.exitCode = 1;
}

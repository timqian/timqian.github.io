import { readFileSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

/** Read the project's .env file into a plain object (empty when missing). */
export function readDotEnv(root) {
  let raw;
  try {
    raw = readFileSync(path.join(root, '.env'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  return dotenv.parse(raw);
}

/**
 * Merge .env with process environment.
 * Non-empty process env wins (useful in CI / one-off commands); empty env
 * values fall back to the .env file, so unset GitHub Variables do not clobber it.
 */
export function resolveEnv({ root = process.cwd(), env = process.env } = {}) {
  const merged = { ...readDotEnv(root) };
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string' && value !== '') merged[key] = value;
  }
  return merged;
}

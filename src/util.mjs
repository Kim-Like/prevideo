// Shared helpers: paths, process running (argument arrays only, never a shell string), hashing, media probes.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HF = path.join(ROOT, 'bin', 'hf');
export const EPISODES = process.env.PREVIDEO_EPISODES || path.join(ROOT, 'episodes');
export const CACHE = path.join(ROOT, '.cache');

export function episodeDir(slug) {
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(slug)) throw new Error(`Bad episode slug "${slug}": use lowercase letters, digits and dashes.`);
  return path.join(EPISODES, slug);
}

/** Resolve a path that must stay inside `base` (refuses ../ escapes and absolute paths elsewhere). */
export function inside(base, rel) {
  const p = path.resolve(base, rel);
  const b = path.resolve(base) + path.sep;
  if (p !== path.resolve(base) && !p.startsWith(b)) throw new Error(`Path "${rel}" leaves ${base}`);
  return p;
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

export function sha256(input) {
  return createHash('sha256').update(input).digest('hex');
}

export function sha256File(file) {
  return sha256(fs.readFileSync(file));
}

/** Stable JSON (sorted keys) so hashes do not depend on key order. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Run a program with an argument array. Resolves { code, stdout, stderr }; rejects on non-zero exit
 * unless `allowFail`. Kills the process after `timeoutMs`.
 */
export function run(cmd, args, { cwd, env, timeoutMs = 600_000, allowFail = false, input, onStderr } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => {
      stderr += d;
      onStderr?.(String(d));
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const res = { code, signal, stdout, stderr };
      if ((code !== 0 || signal) && !allowFail) {
        const tail = (stderr || stdout).trim().split('\n').slice(-12).join('\n');
        reject(Object.assign(new Error(`${path.basename(cmd)} ${args.slice(0, 3).join(' ')} failed (${signal || code}):\n${tail}`), res));
      } else resolve(res);
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

/** Run HyperFrames through the local-only wrapper. */
export function hf(args, opts = {}) {
  return run(HF, args, opts);
}

export async function probe(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels', '-of', 'json', file]);
  const j = JSON.parse(stdout);
  return { duration: Number(j.format?.duration || 0), streams: j.streams || [] };
}

export async function duration(file) {
  return (await probe(file)).duration;
}

/** Hardlink when possible (same filesystem, no extra disk), else copy. */
export function linkOrCopy(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    if (fs.existsSync(dest)) fs.rmSync(dest);
    fs.linkSync(src, dest);
  } catch {
    fs.copyFileSync(src, dest);
  }
}

export function round(n, digits = 3) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function log(...a) {
  process.stderr.write(`[prevideo] ${a.join(' ')}\n`);
}

export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

// Capture real footage without a physical screen: an Xvfb virtual display recorded with ffmpeg x11grab,
// Playwright driving Chrome on that display, and real terminal sessions recorded as asciicast (replayed
// as text by the terminal scene). Every capture writes the media, a meta file and an events log whose
// times are relative to the first recorded frame.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { ROOT, probe, writeJson, log, round } from './util.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- virtual display ----------

export async function startDisplay({ width = 1920, height = 1080 } = {}) {
  let n = 90;
  while (n < 120 && (fs.existsSync(`/tmp/.X11-unix/X${n}`) || fs.existsSync(`/tmp/.X${n}-lock`))) n++;
  if (n >= 120) throw new Error('No free X display between :90 and :119');
  const child = spawn('Xvfb', [`:${n}`, '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp', '-nocursor'], { stdio: 'ignore' });
  for (let i = 0; i < 50 && !fs.existsSync(`/tmp/.X11-unix/X${n}`); i++) await sleep(100);
  if (!fs.existsSync(`/tmp/.X11-unix/X${n}`)) {
    child.kill('SIGTERM');
    throw new Error('Xvfb did not start');
  }
  const display = `:${n}`;
  return {
    display,
    pid: child.pid,
    stop: async () => {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        for (let i = 0; i < 30 && child.exitCode === null; i++) await sleep(100);
        if (child.exitCode === null) child.kill('SIGKILL');
      }
    },
  };
}

// ---------- recorder ----------

export async function startRecorder({ display, width = 1920, height = 1080, fps = 30, out, cursor = false }) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const args = ['-hide_banner', '-y', '-f', 'x11grab', '-draw_mouse', cursor ? '1' : '0', '-framerate', String(fps), '-video_size', `${width}x${height}`, '-i', `${display}.0`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out];
  const child = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  let started = false;
  child.stderr.on('data', (d) => {
    err += d;
    if (!started && /Output #0|frame=/.test(err)) started = true;
  });
  for (let i = 0; i < 100 && !started && child.exitCode === null; i++) await sleep(50);
  if (!started) {
    child.kill('SIGKILL');
    throw new Error(`ffmpeg x11grab did not start:\n${err.slice(-800)}`);
  }
  const t0 = performance.now();
  return {
    t0,
    pid: child.pid,
    elapsed: () => round((performance.now() - t0) / 1000, 3),
    stop: async () => {
      if (child.exitCode !== null) return;
      child.stdin.write('q');
      child.stdin.end();
      for (let i = 0; i < 100 && child.exitCode === null; i++) await sleep(100);
      if (child.exitCode === null) child.kill('SIGINT');
      for (let i = 0; i < 30 && child.exitCode === null; i++) await sleep(100);
    },
  };
}

function eventsWriter(file, rec) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  return (event, data = {}) => fs.appendFileSync(file, JSON.stringify({ t: rec ? rec.elapsed() : 0, event, ...data }) + '\n');
}

async function finishMeta(out, meta) {
  const p = await probe(out);
  const v = p.streams.find((s) => s.codec_type === 'video');
  const full = { ...meta, file: path.basename(out), duration: round(p.duration, 3), width: v?.width, height: v?.height, fps: v?.r_frame_rate, capturedAt: new Date().toISOString() };
  writeJson(out.replace(/\.mp4$/, '.meta.json'), full);
  return full;
}

// ---------- browser (Playwright on the virtual display) ----------

const CHROME = process.env.PREVIDEO_CHROME || '/usr/bin/google-chrome';

/**
 * Drive a page and record it. `script` = { url, width?, height?, steps: [...] }. Steps:
 *   { wait: seconds } · { goto: url } · { scroll: { to | by, duration } } · { click: selector }
 *   { hover: selector } · { type: { selector, text, delay } } · { press: key } · { waitFor: selector }
 *   { mark: label }   (a named moment for the storyboard)
 */
export async function captureBrowser({ script, out, cursor = false, fps = 30 }) {
  const { chromium } = await import('playwright-core');
  const width = script.width || 1920;
  const height = script.height || 1080;
  const disp = await startDisplay({ width, height });
  let browser;
  let chrome;
  let rec;
  const evFile = out.replace(/\.mp4$/, '.events.jsonl');
  // Chrome is started by us (true kiosk: no tabs, no address bar) in a throwaway profile with translation
  // off, then driven over CDP. Playwright's own launch ignores --kiosk for the windows it creates.
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'prevideo-chrome-'));
  fs.mkdirSync(path.join(profile, 'Default'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'Default', 'Preferences'), JSON.stringify({ translate: { enabled: false }, translate_blocked_languages: ['da', 'en', 'de', 'sv', 'no'], browser: { has_seen_welcome_page: true } }));
  try {
    const gpu = script.gpu ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'] : [];
    chrome = spawn(CHROME, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--kiosk', `--window-position=0,0`, `--window-size=${width},${height}`, '--no-first-run', '--no-default-browser-check',
      '--disable-infobars', '--disable-translate', '--disable-features=Translate,TranslateUI,MediaRouter,OptimizationHints', '--disable-session-crashed-bubble', '--hide-crash-restore-bubble', '--hide-scrollbars',
      '--force-device-scale-factor=1', '--password-store=basic', `--lang=${script.locale || 'en-US'}`, ...gpu, 'about:blank'], { env: { ...process.env, DISPLAY: disp.display }, stdio: 'ignore' });
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
    if (!fs.existsSync(portFile)) throw new Error('Chrome did not open its DevTools port');
    const port = fs.readFileSync(portFile, 'utf8').split('\n')[0].trim();
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const ctx = browser.contexts()[0];
    const page = ctx.pages()[0] || (await ctx.newPage());
    await page.goto(script.url, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => page.waitForLoadState('load'));
    await sleep((script.settle ?? 1.5) * 1000);
    rec = await startRecorder({ display: disp.display, width, height, fps, out, cursor });
    const ev = eventsWriter(evFile, rec);
    ev('start', { url: script.url });
    for (const step of script.steps || []) {
      const [k, v] = Object.entries(step)[0];
      ev(k, typeof v === 'object' ? v : { value: v });
      if (k === 'wait') await sleep(v * 1000);
      else if (k === 'mark') {
        /* logged above */
      } else if (k === 'goto') await page.goto(v, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
      else if (k === 'waitFor') await page.waitForSelector(v, { timeout: 30_000 });
      else if (k === 'click') await page.click(v);
      else if (k === 'hover') await page.hover(v);
      else if (k === 'press') await page.keyboard.press(v);
      else if (k === 'type') await page.type(v.selector, v.text, { delay: v.delay ?? 70 });
      else if (k === 'scroll') {
        await page.evaluate(
          ({ to, by, duration }) =>
            new Promise((res) => {
              const y0 = window.scrollY;
              const y1 = to ?? y0 + by;
              const t0 = performance.now();
              const ease = (t) => 1 - Math.pow(1 - t, 3);
              const f = (now) => {
                const k = Math.min(1, (now - t0) / (duration * 1000));
                window.scrollTo(0, y0 + (y1 - y0) * ease(k));
                if (k < 1) requestAnimationFrame(f);
                else res();
              };
              requestAnimationFrame(f);
            }),
          { to: v.to, by: v.by, duration: v.duration ?? 2 },
        );
      } else throw new Error(`Unknown browser step "${k}"`);
      ev(`${k}:done`);
    }
    await sleep((script.tail ?? 1) * 1000);
    ev('stop');
  } finally {
    await rec?.stop();
    await browser?.close().catch(() => {});
    if (chrome && chrome.exitCode === null) {
      chrome.kill('SIGTERM');
      for (let i = 0; i < 30 && chrome.exitCode === null; i++) await sleep(100);
      if (chrome.exitCode === null) chrome.kill('SIGKILL');
    }
    await disp.stop();
    fs.rmSync(profile, { recursive: true, force: true });
  }
  return finishMeta(out, { kind: 'browser', url: script.url, steps: script.steps?.length || 0, events: path.basename(evFile) });
}

// ---------- any X program (native apps, games, Blender…) ----------

export async function captureScreen({ command, args = [], seconds, settle = 2, out, cursor = false, fps = 30, width = 1920, height = 1080 }) {
  const disp = await startDisplay({ width, height });
  let app;
  let rec;
  try {
    app = spawn(command, args, { env: { ...process.env, DISPLAY: disp.display }, stdio: 'ignore', detached: true });
    await sleep(settle * 1000);
    rec = await startRecorder({ display: disp.display, width, height, fps, out, cursor });
    const ev = eventsWriter(out.replace(/\.mp4$/, '.events.jsonl'), rec);
    ev('start', { command });
    const exited = new Promise((r) => app.on('exit', r));
    await Promise.race([sleep(seconds * 1000), exited]);
    ev('stop');
  } finally {
    await rec?.stop();
    if (app && app.exitCode === null) {
      try {
        process.kill(-app.pid, 'SIGTERM');
      } catch {}
    }
    await disp.stop();
  }
  return finishMeta(out, { kind: 'screen', command: [command, ...args].join(' ') });
}

// ---------- terminal (asciicast v2, real output with real timings) ----------

const SECRET_PATTERNS = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b[A-Fa-f0-9]{40,}\b/g,
];

export function redact(text, extra = [], { root = ROOT } = {}) {
  // Paths inside the tool show relative to it; the rest of the home folder shows as ~.
  let s = text.split(root + path.sep).join('').split(root).join('.');
  s = s.split(os.homedir()).join('~');
  for (const re of [...SECRET_PATTERNS, ...extra]) s = s.replace(re, '•••');
  return s;
}

/**
 * Run a shell command inside a pseudo-terminal (util-linux `script`) and record its output with timings.
 * `display` is what the replay shows as the typed command (a faithful shortening of the real one).
 */
export async function captureTerminal({ command, display, title, out, cols = 84, rows = 40, cwd, redactPatterns = [], timeoutS = 1800 }) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const t0 = performance.now();
  const events = [];
  const child = spawn('script', ['-q', '-e', '-f', '-c', `stty cols ${cols} rows ${rows} 2>/dev/null; ${command}`, '/dev/null'], {
    cwd,
    env: { ...process.env, TERM: 'xterm-256color', COLUMNS: String(cols), LINES: String(rows), FORCE_COLOR: '0' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stdin.end();
  const onData = (d) => events.push([round((performance.now() - t0) / 1000, 4), 'o', redact(String(d), redactPatterns)]);
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const timer = setTimeout(() => child.kill('SIGTERM'), timeoutS * 1000);
  const code = await new Promise((r) => child.on('close', r));
  clearTimeout(timer);
  const header = { version: 2, width: cols, height: rows, timestamp: Math.floor(Date.now() / 1000), command: redact(command, redactPatterns), command_display: display || redact(command, redactPatterns), title: title || '', exit_code: code };
  fs.writeFileSync(out, [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join('\n') + '\n');
  log(`terminal: ${events.length} chunks over ${round((performance.now() - t0) / 1000, 1)} s, exit ${code}`);
  return { file: out, exitCode: code, seconds: round((performance.now() - t0) / 1000, 2), chunks: events.length };
}

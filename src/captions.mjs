// Captions from real alignment: whisper.cpp (local) transcribes each scene's narration, then the
// transcript is aligned to the script we know was spoken. The screen shows the script's own spelling
// (3Dkortet, not "three D kortet") at the times whisper heard each word. Never evenly spread words.
import fs from 'node:fs';
import path from 'node:path';
import { CACHE, hf, sha256File, readJson, writeJson, round, log, pool } from './util.mjs';
import { voicedScenes } from './episode.mjs';
import { words as splitWords } from './narrator/lint.mjs';

const norm = (w) => String(w).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

function similar(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const n = Math.max(a.length, b.length);
  if (n < 4) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length] / n <= 0.34;
}

/** Needleman–Wunsch over tokens: returns for each script token the index of the heard token (or -1). */
export function align(script, heard) {
  const A = script.map(norm);
  const B = heard.map(norm);
  const n = A.length;
  const m = B.length;
  const GAP = 1;
  const cost = (i, j) => (A[i] === B[j] ? 0 : similar(A[i], B[j]) ? 0.4 : 1.6);
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const P = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  for (let i = 1; i <= n; i++) (D[i][0] = i * GAP), (P[i][0] = 1);
  for (let j = 1; j <= m; j++) (D[0][j] = j * GAP), (P[0][j] = 2);
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const diag = D[i - 1][j - 1] + cost(i - 1, j - 1);
      const up = D[i - 1][j] + GAP;
      const left = D[i][j - 1] + GAP;
      if (diag <= up && diag <= left) (D[i][j] = diag), (P[i][j] = 0);
      else if (up <= left) (D[i][j] = up), (P[i][j] = 1);
      else (D[i][j] = left), (P[i][j] = 2);
    }
  const map = new Array(n).fill(-1);
  let matched = 0;
  for (let i = n, j = m; i > 0 || j > 0; ) {
    if (i > 0 && j > 0 && P[i][j] === 0) {
      if (cost(i - 1, j - 1) < 1) (map[i - 1] = j - 1), matched++;
      i--, j--;
    } else if (i > 0 && (j === 0 || P[i][j] === 1)) i--;
    else j--;
  }
  return { map, matched };
}

/**
 * Display words with times. `display` is the script as written; `lexicon` maps written forms to spoken
 * forms, so one display word can cover several spoken tokens ("3Dkortet" → "three D kortet").
 */
export function timeWords(displayText, lexicon, heard, audioDuration) {
  const keys = Object.keys(lexicon || {}).sort((a, b) => b.length - a.length);
  // Tokenise the display text, letting multi-word lexicon keys ("AI Softwarehus") stay one unit.
  const units = [];
  let rest = String(displayText);
  const lexRe = keys.length ? new RegExp(`(?<![\\w-])(${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`, 'g') : null;
  let last = 0;
  if (lexRe) {
    let m;
    while ((m = lexRe.exec(rest))) {
      for (const w of rest.slice(last, m.index).split(/\s+/).filter(Boolean)) units.push({ display: w, spoken: splitWords(w) });
      // keep punctuation glued after the key (e.g. "3Dkortet,")
      const after = rest.slice(m.index + m[0].length).match(/^[^\s]*/)[0];
      units.push({ display: m[0] + after, spoken: splitWords(lexicon[m[1]]) });
      last = m.index + m[0].length + after.length;
      lexRe.lastIndex = last;
    }
  }
  for (const w of rest.slice(last).split(/\s+/).filter(Boolean)) units.push({ display: w, spoken: splitWords(w) });

  const spokenTokens = [];
  units.forEach((u, ui) => {
    if (!u.spoken.length) u.spoken = [u.display];
    for (const t of u.spoken) spokenTokens.push({ t, ui });
  });
  const { map, matched } = align(spokenTokens.map((s) => s.t), heard.map((h) => h.text));
  // Times per spoken token; interpolate the unmatched ones between matched neighbours.
  const times = spokenTokens.map((_, k) => (map[k] >= 0 ? { start: heard[map[k]].start, end: heard[map[k]].end } : null));
  for (let k = 0; k < times.length; k++) {
    if (times[k]) continue;
    let a = k - 1;
    while (a >= 0 && !times[a]) a--;
    let b = k + 1;
    while (b < times.length && !times[b]) b++;
    const t0 = a >= 0 ? times[a].end : 0;
    const t1 = b < times.length ? times[b].start : audioDuration;
    const span = b - a - 1;
    const step = (t1 - t0) / Math.max(1, span);
    for (let q = a + 1; q < b; q++) times[q] = { start: t0 + step * (q - a - 1), end: t0 + step * (q - a), interpolated: true };
    k = b - 1;
  }
  const out = units.map((u) => ({ text: u.display, start: Infinity, end: 0, interpolated: false }));
  spokenTokens.forEach((s, k) => {
    const o = out[s.ui];
    o.start = Math.min(o.start, times[k].start);
    o.end = Math.max(o.end, times[k].end);
    o.interpolated = o.interpolated || !!times[k].interpolated;
  });
  for (const o of out) {
    o.start = round(Math.max(0, Math.min(o.start, audioDuration)), 3);
    o.end = round(Math.max(o.start + 0.05, Math.min(o.end, audioDuration)), 3);
  }
  return { words: out, coverage: spokenTokens.length ? matched / spokenTokens.length : 1 };
}

/** Caption groups: 3-5 words, break at sentence ends and pauses of 150 ms or more. */
export function groupWords(words, [minW, maxW] = [3, 5]) {
  const groups = [];
  let cur = [];
  const flush = () => {
    if (cur.length) groups.push({ text: cur.map((w) => w.text).join(' '), start: cur[0].start, end: cur.at(-1).end, words: cur });
    cur = [];
  };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const sentenceEnd = /[.!?:;]$/.test(w.text);
    const pause = next ? next.start - w.end >= 0.15 : true;
    const comma = /,$/.test(w.text);
    if (cur.length >= maxW || sentenceEnd || (cur.length >= minW && (pause || comma))) flush();
  });
  flush();
  // Never leave a one-word orphan when it can join its neighbour in the same sentence.
  for (let i = groups.length - 1; i > 0; i--) {
    if (groups[i].words.length === 1 && !/[.!?:;]$/.test(groups[i - 1].text) && groups[i - 1].words.length < maxW + 1) {
      const g = groups[i - 1];
      g.words.push(...groups[i].words);
      g.text = g.words.map((w) => w.text).join(' ');
      g.end = groups[i].end;
      groups.splice(i, 1);
    }
  }
  return groups;
}

async function transcribe(file, { model, language }) {
  const key = `${sha256File(file)}-${model}`;
  const dir = path.join(CACHE, 'asr', key);
  const out = path.join(dir, 'transcript.json');
  if (!fs.existsSync(out)) {
    fs.mkdirSync(dir, { recursive: true });
    // Engine always named: never "auto" (could pick a hosted engine) and never "heygen".
    await hf(['transcribe', file, '--engine', 'whisper', '--model', model, '--language', language, '--dir', dir, '--json'], { timeoutMs: 900_000 });
    const produced = [out, path.join(dir, 'assets', 'transcript.json')].find((p) => fs.existsSync(p));
    if (!produced) throw new Error(`whisper wrote no transcript for ${file}`);
    if (produced !== out) fs.renameSync(produced, out);
  }
  return readJson(out).filter((w) => w.text && !/^[♪�\[(]/.test(w.text));
}

export async function captionEpisode(ep, { concurrency = 2 } = {}) {
  const brand = ep.brandPack;
  const c = { ...brand.captions, ...(ep.captions || {}) };
  const voice = readJson(path.join(ep.dir, 'audio', 'voice.json'));
  const lexicon = { ...(brand.lexicon || {}), ...(ep.lexicon || {}) };
  const scenes = voicedScenes(ep).filter((s) => voice.scenes[s.id]);
  const res = await pool(scenes, concurrency, async (s) => {
    const v = voice.scenes[s.id];
    const heard = await transcribe(path.join(ep.dir, v.file), { model: c.model, language: c.language });
    const { words, coverage } = timeWords(s.say, lexicon, heard, v.duration);
    const groups = groupWords(words, c.wordsPerGroup);
    log(`captions ${s.id}: ${words.length} words, ${Math.round(coverage * 100)} % matched by whisper`);
    return [s.id, { coverage: round(coverage, 3), heard: heard.map((h) => h.text).join(' '), words, groups }];
  });
  const out = { engine: 'whisper.cpp', model: c.model, scenes: Object.fromEntries(res) };
  writeJson(path.join(ep.dir, 'captions', 'captions.json'), out);
  return out;
}

const srtTime = (t) => {
  const ms = Math.round(t * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};

/** SRT from absolute caption groups [{text,start,end}]. */
export function toSrt(groups) {
  return groups.map((g, i) => `${i + 1}\n${srtTime(g.start)} --> ${srtTime(g.end)}\n${g.text}\n`).join('\n');
}

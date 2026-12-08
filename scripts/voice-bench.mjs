#!/usr/bin/env node
// Voice benchmark: the same script through each local Kokoro voice, timed per call through the HyperFrames
// CLI (what the pipeline really pays, model load included), then checked by whisper.cpp for how many words
// a recogniser gets right. Writes the raw measurements as JSON evidence. No cache: every run synthesizes.
//   node scripts/voice-bench.mjs --voices af_heart,am_michael,bf_emma,bm_george --runs 3 --out <file.json>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hf, duration, readJson, writeJson, round, CACHE } from '../src/util.mjs';
import { align } from '../src/captions.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null)).filter(Boolean));
const voices = (args.voices || 'af_heart,am_michael,bf_emma,bm_george').split(',');
const runs = Number(args.runs || 3);
const out = path.resolve(args.out || 'voice-bench.json');
const TEXT =
  args.text ||
  'Our agents write the code, run the tests and record the screen. Kokoro reads the narration on the processor, whisper checks every word, and the finished video never leaves our own server in Denmark.';

const work = path.join(CACHE, 'bench', String(Date.now()));
fs.mkdirSync(work, { recursive: true });
const textFile = path.join(work, 'text.txt');
fs.writeFileSync(textFile, TEXT);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const tokens = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

const cpu = os.cpus();
const loadBefore = os.loadavg();
console.log(`voice bench · ${voices.length} voices × ${runs} runs · ${cpu[0].model.trim()} (${cpu.length} threads) · CPU only`);
console.log(`script: ${tokens(TEXT).length} words\n`);
const results = [];
for (const voice of voices) {
  const times = [];
  let file;
  for (let r = 1; r <= runs; r++) {
    file = path.join(work, `${voice}-${r}.wav`);
    const t0 = performance.now();
    await hf(['tts', '--text-file', textFile, '--voice', voice, '--output', file], { timeoutMs: 600_000 });
    const s = (performance.now() - t0) / 1000;
    times.push(round(s, 3));
    console.log(`  ${voice.padEnd(11)} run ${r}/${runs}  ${s.toFixed(2)} s`);
  }
  const audio = await duration(file);
  const asrDir = path.join(work, `asr-${voice}`);
  fs.mkdirSync(asrDir, { recursive: true });
  await hf(['transcribe', file, '--engine', 'whisper', '--model', 'small.en', '--language', 'en', '--dir', asrDir, '--json'], { timeoutMs: 900_000 });
  const tr = [path.join(asrDir, 'transcript.json'), path.join(asrDir, 'assets', 'transcript.json')].find((p) => fs.existsSync(p));
  const heard = readJson(tr).map((w) => w.text).join(' ');
  const ref = tokens(TEXT);
  const hyp = tokens(heard);
  const { map } = align(ref, hyp);
  const exact = map.filter((j, i) => j >= 0 && hyp[j] === ref[i]).length;
  const accuracy = (exact / ref.length) * 100;
  const med = median(times);
  const row = { voice, runsSeconds: times, medianSeconds: round(med, 3), audioSeconds: round(audio, 3), secondsPerMinuteOfSpeech: round((med / audio) * 60, 1), heard, wordsRight: exact, words: ref.length, wordAccuracyPct: round(accuracy, 1) };
  results.push(row);
  console.log(`  ${voice.padEnd(11)} → ${audio.toFixed(1)} s of speech · ${row.secondsPerMinuteOfSpeech} s per minute of speech · whisper heard ${exact}/${ref.length} words right\n`);
}
const report = {
  measuredAt: new Date().toISOString(),
  host: { cpu: cpu[0].model.trim(), threads: cpu.length, gpuUsed: false, os: `${os.type()} ${os.release()}`, loadAverage1m: { before: round(loadBefore[0], 2), after: round(os.loadavg()[0], 2) } },
  tools: { hyperframes: readJson(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'node_modules', 'hyperframes', 'package.json')).version, tts: 'kokoro-v1.0 (kokoro-onnx, CPU)', asr: 'whisper.cpp small.en' },
  method: `Each voice synthesizes the same ${tokens(TEXT).length}-word script ${runs} times through \`hyperframes tts\` (one CLI call each, model load included, no cache). Time = median wall clock. Accuracy = words whisper.cpp small.en heard exactly right, aligned to the script.`,
  text: TEXT,
  results,
};
writeJson(out, report);
console.log(`saved ${out}`);
fs.rmSync(work, { recursive: true, force: true });

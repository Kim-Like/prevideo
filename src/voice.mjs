// Narration: Kokoro-82M through HyperFrames' local `tts`, one WAV per scene, cached by text + voice + speed,
// loudness-normalised (two-pass EBU R128) so every scene sits at the same level.
import fs from 'node:fs';
import path from 'node:path';
import { CACHE, hf, run, sha256, canonical, duration, linkOrCopy, writeJson, pool, log, round, inside } from './util.mjs';
import { spokenText, voicedScenes } from './episode.mjs';

// Narration is mono; the mix plays it on both channels, which reads about 3 LU louder. -19 LUFS mono lands
// the episode near -16 LUFS integrated with peaks well under -1 dBTP.
export const VOICE_TARGET = { I: -19, TP: -3, LRA: 11 };
const MODEL = 'kokoro-v1.0';

async function loudnorm(src, dest) {
  const t = VOICE_TARGET;
  const first = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', src, '-af', `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}:print_format=json`, '-f', 'null', '-']);
  const m = first.stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
  if (!m) throw new Error(`loudnorm measurement failed for ${src}`);
  const j = JSON.parse(m[0]);
  const af = `loudnorm=I=${t.I}:TP=${t.TP}:LRA=${t.LRA}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`;
  await run('ffmpeg', ['-hide_banner', '-y', '-i', src, '-af', af, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', dest]);
}

/** Synthesize one line (cached). Returns the cached, normalised WAV path. */
export async function synth(text, { voice, speed = 1, lang }) {
  // Two caches: the raw Kokoro output (expensive) and the normalised file (cheap to redo).
  const rawKey = sha256(canonical({ text, voice, speed, lang: lang || null, model: MODEL }));
  const key = sha256(canonical({ rawKey, norm: VOICE_TARGET }));
  const dir = path.join(CACHE, 'voice');
  const out = path.join(dir, `${key}.wav`);
  if (fs.existsSync(out)) return { file: out, key, cached: true };
  fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  const raw = path.join(dir, 'raw', `${rawKey}.wav`);
  let cached = true;
  if (!fs.existsSync(raw)) {
    cached = false;
    const txt = path.join(dir, 'raw', `${rawKey}.txt`);
    fs.writeFileSync(txt, text);
    const args = ['tts', '--text-file', txt, '--voice', voice, '--speed', String(speed), '--output', raw];
    if (lang) args.push('--lang', lang);
    await hf(args, { timeoutMs: 600_000 });
  }
  await loudnorm(raw, out);
  return { file: out, key, cached };
}

export async function voiceEpisode(ep, { concurrency = 3 } = {}) {
  const brand = ep.brandPack;
  const v = { ...brand.voice, ...(ep.voice || {}) };
  const scenes = voicedScenes(ep);
  const audioDir = path.join(ep.dir, 'audio');
  fs.mkdirSync(audioDir, { recursive: true });
  const t0 = Date.now();
  const results = await pool(scenes, concurrency, async (s) => {
    const spoken = spokenText(s.say, { ...(brand.lexicon || {}), ...(ep.lexicon || {}) });
    const r = await synth(spoken, { voice: v.id, speed: v.speed, lang: v.lang });
    const dest = path.join(audioDir, `${s.id}.wav`);
    linkOrCopy(r.file, dest);
    const d = await duration(dest);
    log(`voice ${s.id}: ${round(d, 2)} s${r.cached ? ' (cached)' : ''}`);
    return [s.id, { file: `audio/${s.id}.wav`, duration: round(d, 3), spoken, key: r.key }];
  });
  // Listen scenes: real samples (a voice saying a line, or a recorded file), each with its waveform.
  const samples = {};
  const c = brand.colors;
  for (const s of ep.scenes.filter((x) => x.type === 'listen')) {
    samples[s.id] = [];
    for (const [i, x] of (s.samples || []).entries()) {
      const base = path.join(audioDir, `${s.id}-s${i}`);
      if (x.audio) await loudnorm(inside(ep.dir, x.audio), `${base}.wav`);
      else linkOrCopy((await synth(spokenText(x.text, { ...(brand.lexicon || {}), ...(ep.lexicon || {}) }), { voice: x.voice, speed: x.speed || 1, lang: x.lang })).file, `${base}.wav`);
      for (const [name, color] of [['dim', c.sage], ['on', c.jade]]) {
        await run('ffmpeg', ['-hide_banner', '-y', '-i', `${base}.wav`, '-filter_complex', `aformat=channel_layouts=mono,showwavespic=s=1200x120:colors=0x${color.slice(1)}:scale=sqrt:draw=full`, '-frames:v', '1', `${base}-${name}.png`]);
      }
      const d = await duration(`${base}.wav`);
      samples[s.id].push({ file: path.relative(ep.dir, `${base}.wav`), dim: path.relative(ep.dir, `${base}-dim.png`), on: path.relative(ep.dir, `${base}-on.png`), duration: round(d, 3), voice: x.voice || null, text: x.text || null });
      log(`sample ${s.id}/${i} ${x.voice || x.audio}: ${round(d, 2)} s`);
    }
  }
  const manifest = { voice: v.id, speed: v.speed, lang: v.lang || null, model: MODEL, loudness: VOICE_TARGET, seconds: round((Date.now() - t0) / 1000, 1), scenes: Object.fromEntries(results), samples };
  writeJson(path.join(audioDir, 'voice.json'), manifest);
  return manifest;
}

/** An audition reel: each voice says its own name and the same lines, so Kim can pick by ear. */
export async function audition({ voices, text, out }) {
  const parts = [];
  const silence = path.join(CACHE, 'silence-0.8.wav');
  if (!fs.existsSync(silence)) {
    fs.mkdirSync(CACHE, { recursive: true });
    await run('ffmpeg', ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '0.8', '-c:a', 'pcm_s16le', silence]);
  }
  const rows = [];
  for (const voice of voices) {
    const name = voice.split('_')[1];
    const label = await synth(`This is ${name[0].toUpperCase() + name.slice(1)}.`, { voice });
    const t = Date.now();
    const line = await synth(text, { voice });
    rows.push({ voice, file: line.file, seconds: round((Date.now() - t) / 1000, 2), cached: line.cached, duration: round(await duration(line.file), 2) });
    parts.push(label.file, line.file, silence);
  }
  const list = path.join(CACHE, `audition-${Date.now()}.txt`);
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await run('ffmpeg', ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c:a', 'libmp3lame', '-q:a', '3', out]);
  fs.rmSync(list);
  return rows;
}

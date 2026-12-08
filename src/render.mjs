// Render (local HyperFrames, never cloud) + QA + the evidence manifest.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, hf, run, probe, readJson, writeJson, sha256File, round, log } from './util.mjs';
import { lintEpisode } from './narrator/lint.mjs';
import { verdictStatus } from './narrator/review.mjs';
import { editorialHash } from './episode.mjs';

export const QA_TARGETS = { lufs: [-18, -13], truePeakMax: -1.0, durationTolerance: 0.25 };

export async function renderEpisode(ep, { draft = false, fps, skipRender = false } = {}) {
  const lint = lintEpisode(ep);
  if (!lint.ok) throw new Error(`Narrator lint failed (${lint.errors.length} errors): run \`prevideo lint ${ep.slug}\``);
  const verdict = verdictStatus(ep);
  if (!draft && !verdict.ok) throw new Error(`Final render refused: ${verdict.why}. Render a --draft, or pass the narrator review first.`);
  const build = path.join(ep.dir, 'build');
  const timeline = readJson(path.join(build, 'timeline.json'));
  const renders = path.join(ep.dir, 'renders');
  fs.mkdirSync(renders, { recursive: true });
  const name = draft ? `${ep.slug}-draft` : ep.slug;
  const out = path.join(renders, `${name}.mp4`);
  const v = ep.brandPack.video || {};
  const args = ['render', '--output', out, '--quality', draft ? 'draft' : 'high', '--fps', String(fps || v.fps || 30), '--video-frame-format', 'png', '--quiet'];
  const t0 = Date.now();
  log(`rendering ${draft ? 'draft' : 'final'} (${timeline.total} s of video)…`);
  if (!skipRender) await hf(args, { cwd: build, timeoutMs: 3_600_000 });
  const seconds = round((Date.now() - t0) / 1000, 1);
  const qa = await qaVideo(out, timeline, ep, { name });
  const manifest = await writeManifest(ep, { out, draft, seconds, timeline, qa, verdict });
  return { out, seconds, qa, manifest };
}

export async function qaVideo(file, timeline, ep, { name }) {
  const qaDir = path.join(ep.dir, 'qa', name);
  fs.rmSync(qaDir, { recursive: true, force: true });
  fs.mkdirSync(qaDir, { recursive: true });
  const checks = [];
  const add = (id, ok, detail) => checks.push({ id, ok, detail });
  const p = await probe(file);
  const vs = p.streams.find((s) => s.codec_type === 'video');
  const as = p.streams.find((s) => s.codec_type === 'audio');
  const v = ep.brandPack.video || { width: 1920, height: 1080 };
  add('resolution', vs?.width === v.width && vs?.height === v.height, `${vs?.width}x${vs?.height} (${vs?.codec_name}, ${vs?.r_frame_rate} fps)`);
  add('duration', Math.abs(p.duration - timeline.total) <= QA_TARGETS.durationTolerance, `${round(p.duration, 2)} s, timeline ${timeline.total} s`);
  const voiced = timeline.scenes.some((s) => s.voiceDuration);
  add('audio-stream', !voiced || !!as, as ? `${as.codec_name} ${as.sample_rate} Hz, ${as.channels} ch` : 'none');

  if (as) {
    const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { timeoutMs: 600_000 });
    const sum = r.stderr.slice(r.stderr.lastIndexOf('Summary:'));
    const I = Number(sum.match(/I:\s+(-?[\d.]+) LUFS/)?.[1]);
    const TP = Number(sum.match(/True peak:\s+Peak:\s+(-?[\d.]+|-inf) dBFS/)?.[1]);
    add('loudness', I >= QA_TARGETS.lufs[0] && I <= QA_TARGETS.lufs[1], `${I} LUFS integrated (target ${QA_TARGETS.lufs.join(' to ')})`);
    add('true-peak', !(TP > QA_TARGETS.truePeakMax), `${TP} dBTP (max ${QA_TARGETS.truePeakMax})`);
  }
  const bd = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vf', 'blackdetect=d=0.3:pix_th=0.10', '-an', '-f', 'null', '-'], { timeoutMs: 600_000 });
  const blacks = [...bd.stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  add('no-black-frames', blacks.length === 0, blacks.length ? `black at ${blacks.map(([a, b]) => `${a}-${b} s`).join(', ')}` : 'none');

  // Frames: each scene a moment after it starts and at its middle → one contact sheet to look at.
  const times = [];
  for (const s of timeline.scenes) {
    times.push([`${s.id} start`, Math.min(s.start + 0.9, s.start + s.duration - 0.05)]);
    times.push([`${s.id} mid`, s.start + s.duration * 0.6]);
  }
  let k = 0;
  for (const [, t] of times) {
    await run('ffmpeg', ['-hide_banner', '-y', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1', '-vf', 'scale=640:-1', path.join(qaDir, `f-${String(k++).padStart(2, '0')}.jpg`)]);
  }
  const rows = Math.ceil(times.length / 4);
  await run('ffmpeg', ['-hide_banner', '-y', '-framerate', '1', '-i', path.join(qaDir, 'f-%02d.jpg'), '-vf', `tile=4x${rows}:padding=8:color=0xF5F1E9`, '-frames:v', '1', path.join(qaDir, 'contact-sheet.jpg')]);
  const frameIndex = times.map(([label, t], i) => ({ file: `f-${String(i).padStart(2, '0')}.jpg`, label, t: round(t, 2) }));

  const ok = checks.every((c) => c.ok);
  const report = { file: path.relative(ep.dir, file), ok, checks, frames: frameIndex, contactSheet: path.relative(ep.dir, path.join(qaDir, 'contact-sheet.jpg')) };
  writeJson(path.join(qaDir, 'qa.json'), report);
  const md = `# QA: ${path.basename(file)}

${checks.map((c) => `- ${c.ok ? 'PASS' : 'FAIL'} **${c.id}**: ${c.detail}`).join('\n')}

Contact sheet: \`${report.contactSheet}\` (frames: ${frameIndex.map((f) => `${f.label} @ ${f.t} s`).join(' · ')})

Still to do by a person: watch it once with sound; check pronunciation of names; check that every caption reads right.
`;
  fs.writeFileSync(path.join(qaDir, 'QA.md'), md);
  return report;
}

async function versions() {
  const hfv = readJson(path.join(ROOT, 'node_modules', 'hyperframes', 'package.json')).version;
  const ff = (await run('ffmpeg', ['-version'])).stdout.split('\n')[0];
  let commit = null;
  try {
    commit = (await run('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { allowFail: true })).stdout.trim() || null;
  } catch {}
  return { prevideo: commit, hyperframes: hfv, node: process.version, ffmpeg: ff, gsap: readJson(path.join(ROOT, 'node_modules', 'gsap', 'package.json')).version };
}

async function writeManifest(ep, { out, draft, seconds, timeline, qa, verdict }) {
  const voice = fs.existsSync(path.join(ep.dir, 'audio', 'voice.json')) ? readJson(path.join(ep.dir, 'audio', 'voice.json')) : null;
  const caps = fs.existsSync(path.join(ep.dir, 'captions', 'captions.json')) ? readJson(path.join(ep.dir, 'captions', 'captions.json')) : null;
  const allMedia = ep.scenes.flatMap((s) => [s.media, s.left?.media, s.right?.media]).filter(Boolean);
  const footage = Object.keys(timeline.media || {}).map((src) => {
    const abs = path.join(ep.dir, src);
    const metaFile = abs.replace(/\.mp4$/, '.meta.json');
    const hasMeta = metaFile !== abs && fs.existsSync(metaFile);
    const generatedBy = allMedia.find((m) => m.src === src && m.generatedBy)?.generatedBy || null;
    return { src, kind: /\.mp4$/.test(src) ? (generatedBy ? 'generated' : 'footage') : 'derived', generatedBy, sha256: sha256File(abs), meta: hasMeta ? readJson(metaFile) : null };
  });
  const generated = [...new Set(footage.map((f) => f.generatedBy).filter(Boolean))];
  const fonts = [ep.brandPack.fonts?.display?.family, ep.brandPack.fonts?.body?.family, ep.brandPack.fonts?.mono?.family].filter(Boolean);
  const casts = ep.scenes.filter((s) => s.cast).map((s) => ({ scene: s.id, src: s.cast, sha256: sha256File(path.join(ep.dir, s.cast)), replay: timeline.sceneMeta?.[s.id] || null }));
  const manifest = {
    episode: ep.slug,
    title: ep.title,
    format: ep.format,
    brand: ep.brandPack.id,
    render: { file: path.relative(ep.dir, out), draft, sha256: sha256File(out), seconds, quality: draft ? 'draft' : 'high', local: true },
    versions: await versions(),
    narrator: { editorialHash: editorialHash(ep), verdict: verdict.ok ? 'pass' : 'none', why: verdict.why, reviewer: verdict.verdict?.reviewer || null, scores: verdict.verdict?.scores || null },
    voice: voice && { engine: 'kokoro', model: voice.model, voice: voice.voice, speed: voice.speed, loudness: voice.loudness },
    captions: caps && { engine: caps.engine, model: caps.model, coverage: Object.fromEntries(Object.entries(caps.scenes).map(([k, v]) => [k, v.coverage])) },
    evidence: (ep.evidence || []).map((e) => ({ ...e, sourceSha256: fs.existsSync(path.join(ep.dir, e.source)) ? sha256File(path.join(ep.dir, e.source)) : null })),
    claimsByScene: Object.fromEntries(ep.scenes.filter((s) => s.claims?.length).map((s) => [s.id, s.claims])),
    footage,
    casts,
    timeline: timeline.scenes,
    rights: {
      narration: 'Synthetic voice, Kokoro-82M (Apache-2.0), generated locally',
      fonts: ep.brandPack.rights?.fonts || `${fonts.join(', ')} (see the brand pack's font licences)`,
      logo: ep.brandPack.rights?.logo || `${ep.brandPack.name} (the brand owner's)`,
      footage: generated.length ? `Own captures, plus clips generated by ${generated.join(', ')} (labelled on screen)` : 'Own captures (see footage[].meta)',
      music: 'none',
      motion: 'GSAP (standard no-charge licence), HyperFrames (Apache-2.0)',
      disclosure: 'The narration is an AI voice. Check YouTube\'s altered or synthetic content setting at upload.',
    },
    qa: { ok: qa.ok, checks: qa.checks },
  };
  const file = out.replace(/\.mp4$/, '.manifest.json');
  writeJson(file, manifest);
  return file;
}

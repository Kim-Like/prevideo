// Episode → an editable HyperFrames project (episodes/<slug>/build). Scene lengths come from the measured
// narration, never from guessed reading speeds. Re-running build rewrites compositions from episode.json:
// edit the episode (or the templates), not the generated files.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJson, writeJson, linkOrCopy, sha256, inside, round, esc } from './util.mjs';
import { RENDERERS, captionsScene, splitLogo, W, H } from './scenes.mjs';
import { evidenceById, VOICED } from './episode.mjs';
import { toSrt } from './captions.mjs';

const LEAD = { hook: 0.2, metric: 0.7, outro: 0.6 };
const TAIL = { takeaway: 1.0, outro: 1.6 };
const MIN = { hook: 4, sting: 2.6, title: 2.5, footage: 3, terminal: 4, split: 4, metric: 6, listen: 4, takeaway: 4, outro: 8 };
const SAMPLE_GAP = 0.55;

export function planTimeline(ep, voice) {
  let t = 0;
  const out = [];
  for (const s of ep.scenes) {
    const v = voice?.scenes?.[s.id];
    const lead = s.lead ?? LEAD[s.type] ?? 0.35;
    const tail = s.tail ?? TAIL[s.type] ?? 0.45;
    let min = MIN[s.type] ?? 3;
    if (s.type === 'outro') min = ep.brandPack.outro?.endScreenSeconds ?? min;
    let body = v ? lead + v.duration : lead;
    const samples = [];
    for (const x of voice?.samples?.[s.id] || []) {
      body += SAMPLE_GAP;
      samples.push({ start: round(body, 3), duration: x.duration });
      body += x.duration;
    }
    const dur = s.duration ?? Math.max(min, body + tail);
    out.push({ id: s.id, type: s.type, start: round(t, 3), duration: round(dur, 3), voiceStart: v ? round(lead, 3) : null, voiceDuration: v ? v.duration : null, samples });
    t += dur;
  }
  return { scenes: out, total: round(t, 3) };
}

function formatValue(e) {
  if (e.display) return String(e.display);
  if (typeof e.decimals === 'number') return e.value.toFixed(e.decimals);
  return String(e.value);
}

/** Find when each takeaway line starts being said (first two words in the aligned narration). */
function lineTimes(lines, words, offset) {
  const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  let from = 0;
  return lines.map((line) => {
    const lw = line.split(/\s+/).map(norm).filter(Boolean).slice(0, 2);
    for (let i = from; i < words.length; i++) {
      if (norm(words[i].text) === lw[0] && (lw.length < 2 || norm(words[i + 1]?.text || '') === lw[1])) {
        from = i + 1;
        return round(offset + words[i].start - 0.15, 3);
      }
    }
    return null;
  });
}

export function readCast(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  return { header: JSON.parse(lines[0]), events: lines.slice(1).map((l) => JSON.parse(l)) };
}

export async function buildEpisode(ep, { burnIn } = {}) {
  const brand = ep.brandPack;
  const voicePath = path.join(ep.dir, 'audio', 'voice.json');
  const voice = fs.existsSync(voicePath) ? readJson(voicePath) : null;
  const needsVoice = ep.scenes.some((s) => VOICED.has(s.type) && s.say);
  if (needsVoice && !voice) throw new Error('No narration yet: run `prevideo voice <slug>` first');
  for (const s of ep.scenes) {
    if (s.say && voice && !voice.scenes[s.id]) throw new Error(`Scene ${s.id} has narration but no voice file: run voice again`);
  }
  const capPath = path.join(ep.dir, 'captions', 'captions.json');
  const caps = fs.existsSync(capPath) ? readJson(capPath) : null;
  const doBurn = burnIn ?? brand.captions?.burnIn ?? true;

  const plan = planTimeline(ep, voice);
  const build = path.join(ep.dir, 'build');
  fs.rmSync(path.join(build, 'compositions'), { recursive: true, force: true });
  fs.mkdirSync(path.join(build, 'compositions'), { recursive: true });
  fs.mkdirSync(path.join(build, 'assets', 'fonts'), { recursive: true });

  // Fonts, GSAP (local copy, no CDN), voice, media.
  for (const f of [...brand.fonts.display.files, ...brand.fonts.body.files, ...brand.fonts.mono.files, brand.fonts.mono.bold].filter(Boolean)) {
    linkOrCopy(path.join(brand.dir, f), path.join(build, 'assets', 'fonts', path.basename(f)));
  }
  linkOrCopy(path.join(ROOT, 'node_modules', 'gsap', 'dist', 'gsap.min.js'), path.join(build, 'assets', 'vendor', 'gsap.min.js'));
  const media = new Map();
  const assetFor = (src) => {
    if (!media.has(src)) {
      const abs = inside(ep.dir, src);
      if (!fs.existsSync(abs)) throw new Error(`Media ${src} does not exist (capture it first)`);
      const name = `${sha256(src).slice(0, 8)}-${path.basename(src).replace(/[^\w.-]/g, '_')}`;
      linkOrCopy(abs, path.join(build, 'assets', 'media', name));
      media.set(src, `assets/media/${name}`);
    }
    return media.get(src);
  };
  const logo = splitLogo(fs.readFileSync(path.join(brand.dir, brand.logo.horizontal), 'utf8'), brand.logo);
  const evidence = evidenceById(ep);
  const casts = new Map();
  const cast = (src) => {
    if (!casts.has(src)) casts.set(src, readCast(inside(ep.dir, src)));
    return casts.get(src);
  };

  const hosts = [];
  const audios = [];
  const captionGroups = [];
  const meta = {};
  for (const s of ep.scenes) {
    const p = plan.scenes.find((x) => x.id === s.id);
    const v = voice?.scenes?.[s.id];
    const capScene = caps?.scenes?.[s.id];
    const ctx = {
      brand: { ...brand, colors: { ...brand.colors } },
      episode: ep,
      formatLabel: brand.formats?.[ep.format] || ep.formatDef.label,
      dur: p.duration,
      logo,
      evidence,
      fmt: formatValue,
      assetFor,
      cast: (src) => cast(src),
      castHeader: (src) => cast(src).header,
      samples: (voice?.samples?.[s.id] || []).map((x, i) => ({ ...x, ...(s.samples?.[i] || {}), start: p.samples[i].start, duration: x.duration, dimSrc: assetFor(x.dim), onSrc: assetFor(x.on) })),
      lineTimes: s.type === 'takeaway' && capScene ? lineTimes(s.lines || ep.takeaway || [], capScene.words, p.voiceStart) : null,
    };
    if (ctx.lineTimes) {
      // lines without a match keep an even spacing after the last matched one
      let lastT = 0.4;
      ctx.lineTimes = ctx.lineTimes.map((t) => (t == null ? (lastT += 1.2) : (lastT = Math.max(0.3, t))));
    }
    const res = RENDERERS[s.type](s, ctx);
    const html = typeof res === 'string' ? res : res.html;
    if (res.meta) meta[s.id] = res.meta;
    fs.writeFileSync(path.join(build, 'compositions', `${s.id}.html`), html);
    hosts.push(`    <div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${p.start}" data-duration="${p.duration}" data-track-index="1" data-track-kind="graphics" data-width="${W}" data-height="${H}"></div>`);
    if (v) {
      const dest = path.join(build, 'assets', 'voice', `${s.id}.wav`);
      linkOrCopy(path.join(ep.dir, v.file), dest);
      audios.push(`    <audio id="vo-${s.id}" class="clip" src="assets/voice/${s.id}.wav" data-start="${round(p.start + p.voiceStart, 3)}" data-duration="${v.duration}" data-track-index="3" data-volume="1"></audio>`);
    }
    for (const [i, x] of (voice?.samples?.[s.id] || []).entries()) {
      const name = path.basename(x.file);
      linkOrCopy(path.join(ep.dir, x.file), path.join(build, 'assets', 'voice', name));
      audios.push(`    <audio id="smp-${s.id}-${i}" class="clip" src="assets/voice/${name}" data-start="${round(p.start + p.samples[i].start, 3)}" data-duration="${x.duration}" data-track-index="4" data-volume="1"></audio>`);
    }
    if (capScene) {
      for (const g of capScene.groups) {
        captionGroups.push({ text: g.text, start: round(p.start + p.voiceStart + g.start, 3), end: round(p.start + p.voiceStart + g.end, 3) });
      }
    }
  }
  // Groups never overlap: each ends no later than the next one starts.
  for (let i = 0; i < captionGroups.length - 1; i++) captionGroups[i].end = Math.min(captionGroups[i].end + 0.25, captionGroups[i + 1].start);
  if (captionGroups.length) captionGroups.at(-1).end = Math.min(captionGroups.at(-1).end + 0.25, plan.total);
  let capHost = '';
  if (doBurn && captionGroups.length) {
    fs.writeFileSync(path.join(build, 'compositions', 'captions.html'), captionsScene(captionGroups, { brand }));
    capHost = `    <div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${plan.total}" data-track-index="2" data-track-kind="captions" data-width="${W}" data-height="${H}"></div>`;
  }

  const c = brand.colors;
  const index = `<!doctype html>
<html lang="en" data-resolution="landscape">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>${esc(ep.title)}</title>
    <script src="assets/vendor/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: ${c.ground}; }
    </style>
  </head>
  <body>
    <!-- Generated by prevideo build from episode.json. Edit the episode, then build again. -->
    <div id="root" data-composition-id="main" data-start="0" data-duration="${plan.total}" data-width="${W}" data-height="${H}">
    <div id="ground" style="position:absolute;inset:0;background:${c.ground}"></div>
${hosts.join('\n')}
${capHost}
${audios.join('\n')}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`;
  fs.writeFileSync(path.join(build, 'index.html'), index);
  writeJson(path.join(build, 'hyperframes.json'), { paths: { blocks: 'compositions', components: 'compositions/components', assets: 'assets' }, media: { autoProxy: true } });
  writeJson(path.join(build, 'meta.json'), { id: ep.slug, name: ep.title });
  writeJson(path.join(ep.dir, 'build', 'timeline.json'), { ...plan, captions: captionGroups, sceneMeta: meta, media: Object.fromEntries(media) });
  fs.mkdirSync(path.join(ep.dir, 'renders'), { recursive: true });
  if (captionGroups.length) fs.writeFileSync(path.join(ep.dir, 'renders', `${ep.slug}.srt`), toSrt(captionGroups));
  return { build, plan, captions: captionGroups.length, media: media.size };
}

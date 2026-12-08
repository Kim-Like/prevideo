#!/usr/bin/env node
// prevideo: agent-first video production. `prevideo help` lists the commands.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, EPISODES, episodeDir, readJson, writeJson, run, hf, inside, log, sha256File } from './util.mjs';
import { loadEpisode, loadFormat, loadBrand, editorialHash, spokenText } from './episode.mjs';
import { lintEpisode, formatLint } from './narrator/lint.mjs';
import { review, verdictStatus, verdictPath } from './narrator/review.mjs';
import { voiceEpisode, audition } from './voice.mjs';
import { captionEpisode } from './captions.mjs';
import { buildEpisode } from './build.mjs';
import { renderEpisode } from './render.mjs';
import { captureBrowser, captureScreen, captureTerminal } from './capture.mjs';

function parse(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) opt[k] = v;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

const HELP = `prevideo: brand videos from real footage, narrated locally (HyperFrames + Kokoro + whisper.cpp)

Episode pipeline (episodes/<slug>/):
  new <slug> --format <behind-the-scenes|demo|learnings> [--brand aisoftwarehus]   scaffold episode.json
  lint <slug>                    narrator rules: brief, beats, evidence for every number, tone, spelling
  review <slug> [--reviewer agent|claude|none]   rubric review; agent mode writes review/request.md
  verdict <slug>                 show whether a passing verdict matches the current script
  voice <slug>                   Kokoro narration per scene (cached, loudness-normalised)
  captions <slug>                whisper.cpp alignment to the script, caption groups, SRT
  build <slug>                   write the editable HyperFrames project (episodes/<slug>/build)
  check <slug>                   HyperFrames check (lint, layout, contrast) on the build
  snapshot <slug> [--at 1,4,9]   PNG frames to look at before rendering
  preview <slug> [--stop]        HyperFrames Studio on localhost (background; --stop ends it)
  render <slug> [--draft] [--qa-only]   local render + QA + manifest (final needs a passing verdict)
  approve <slug> --by "<name>"   a person's sign-off on the exact final MP4 (sha256), before it goes anywhere
  make <slug> [--draft]          lint → voice → captions → build → render
  status <slug>                  where the episode stands

Capture (writes into episodes/<slug>/footage/):
  capture browser <slug> --script <steps.json> --name <clip> [--cursor]
  capture screen <slug> --name <clip> --seconds <s> -- <command> [args…]
  capture terminal <slug> --name <clip> [--display "<shown command>"] [--title <t>] -- <shell command>

Other:
  audition --voices af_heart,bm_george --text "…" [--out voices/audition.mp3]
  doctor                          check the local toolchain (no network, no accounts)
`;

async function cmdNew(slug, opt) {
  const dir = episodeDir(slug);
  if (fs.existsSync(path.join(dir, 'episode.json'))) throw new Error(`${slug} already exists`);
  const format = loadFormat(opt.format || 'learnings');
  const brand = loadBrand(opt.brand || process.env.PREVIDEO_BRAND || 'aisoftwarehus');
  const scenes = [];
  for (const b of format.beats) {
    const type = b.types[0];
    const s = { id: b.beat, type, beat: b.beat };
    if (type !== 'sting') s.say = `TODO: ${b.guide || b.beat}`;
    if (type === 'hook') s.text = { headline: 'TODO headline', highlight: '' };
    if (type === 'footage') s.media = { src: 'footage/TODO.mp4', start: 0 };
    if (type === 'terminal') s.cast = 'footage/TODO.cast';
    if (type === 'metric') s.claims = [];
    if (b.required || ['hook', 'sting', 'takeaway', 'outro'].includes(b.beat)) scenes.push(s);
  }
  const ep = {
    slug,
    brand: brand.id,
    format: format.id,
    title: 'TODO',
    viewer: { persona: format.defaultViewer, who: brand.personas?.[format.defaultViewer]?.who || 'TODO', situation: 'TODO', question: 'TODO' },
    promise: 'TODO: what the viewer gets from watching, in one sentence',
    takeaway: ['TODO: the silver lining the viewer can use'],
    cta: { line: 'TODO: the one next step', url: brand.url },
    evidence: [],
    scenes,
  };
  for (const d of ['footage', 'evidence', 'review']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  writeJson(path.join(dir, 'episode.json'), ep);
  console.log(`Created ${path.relative(process.cwd(), path.join(dir, 'episode.json'))} (${format.label}). Fill the TODOs, capture footage, then: prevideo lint ${slug}`);
}

async function cmdStatus(slug) {
  const ep = loadEpisode(slug);
  const lint = lintEpisode(ep);
  const v = verdictStatus(ep);
  const voice = fs.existsSync(path.join(ep.dir, 'audio', 'voice.json')) ? readJson(path.join(ep.dir, 'audio', 'voice.json')) : null;
  const stale = voice ? ep.scenes.filter((s) => s.say && !voice.scenes[s.id]).map((s) => s.id) : [];
  const renders = fs.existsSync(path.join(ep.dir, 'renders')) ? fs.readdirSync(path.join(ep.dir, 'renders')).filter((f) => f.endsWith('.mp4')) : [];
  console.log(`${ep.title}  [${ep.formatDef.label}, brand ${ep.brandPack.id}]
  lint      ${lint.ok ? 'pass' : `${lint.errors.length} errors`}, ${lint.warnings.length} warnings
  narrator  ${v.ok ? 'pass' : v.why}
  voice     ${voice ? `${voice.voice}, ${Object.keys(voice.scenes).length} scenes${stale.length ? `, missing: ${stale.join(', ')}` : ''}` : 'not yet'}
  captions  ${fs.existsSync(path.join(ep.dir, 'captions', 'captions.json')) ? 'yes' : 'not yet'}
  build     ${fs.existsSync(path.join(ep.dir, 'build', 'index.html')) ? 'yes' : 'not yet'}
  renders   ${renders.join(', ') || 'none'}
  approval  ${approvalLine(ep)}
  hash      ${editorialHash(ep).slice(0, 12)}`);
}

/** A person's sign-off on one exact final render: binds the MP4's sha256. Publishing anything else needs a new one. */
async function cmdApprove(slug, opt) {
  const ep = loadEpisode(slug);
  if (!opt.by || opt.by === true) throw new Error('Who approves? approve <slug> --by "<name>"');
  const file = path.join(ep.dir, 'renders', `${ep.slug}.mp4`);
  if (!fs.existsSync(file)) throw new Error('No final render to approve yet: render it first');
  const v = verdictStatus(ep);
  if (!v.ok) throw new Error(`The narrator gate has not passed for this script: ${v.why}`);
  const voice = fs.existsSync(path.join(ep.dir, 'audio', 'voice.json')) ? readJson(path.join(ep.dir, 'audio', 'voice.json')) : null;
  const approval = {
    approvedBy: String(opt.by),
    approvedAt: new Date().toISOString(),
    file: path.relative(ep.dir, file),
    sha256: sha256File(file),
    bytes: fs.statSync(file).size,
    narratorVerdictHash: v.verdict.hash,
    narratorVoice: voice?.voice || null,
    notes: opt.note && opt.note !== true ? [String(opt.note)] : [],
  };
  writeJson(path.join(ep.dir, 'approval.json'), approval);
  console.log(`approved ${approval.file} (${approval.sha256.slice(0, 12)}) by ${approval.approvedBy}`);
}

function approvalLine(ep) {
  const f = path.join(ep.dir, 'approval.json');
  if (!fs.existsSync(f)) return 'none (approve <slug> --by "<name>" after watching the final render)';
  const a = readJson(f);
  const abs = path.join(ep.dir, a.file);
  const intact = fs.existsSync(abs) && sha256File(abs) === a.sha256;
  const current = path.join(ep.dir, 'renders', `${ep.slug}.mp4`);
  const currentApproved = fs.existsSync(current) && sha256File(current) === a.sha256;
  return `${a.approvedBy}, ${a.approvedAt.slice(0, 10)}: ${a.file}${intact ? '' : ' (FILE CHANGED OR MISSING)'}; current render ${currentApproved ? 'is the approved one' : 'is NOT approved'}`;
}

async function cmdDoctor() {
  const rows = [];
  const check = async (name, fn) => {
    try {
      rows.push([name, 'ok', await fn()]);
    } catch (e) {
      rows.push([name, 'FAIL', e.message.split('\n')[0]]);
    }
  };
  await check('node (HyperFrames needs ≥ 22.19)', async () => (await run(path.join(ROOT, 'bin', 'hf'), ['--version'], { allowFail: true })).stdout.trim() || 'hf ok');
  await check('ffmpeg + x11grab', async () => {
    const r = await run('ffmpeg', ['-hide_banner', '-devices'], { allowFail: true });
    if (!/x11grab/.test(r.stdout + r.stderr)) throw new Error('no x11grab');
    return 'yes';
  });
  await check('Xvfb', async () => (await run('which', ['Xvfb'])).stdout.trim());
  await check('Chrome for capture', async () => (await run(process.env.PREVIDEO_CHROME || '/usr/bin/google-chrome', ['--version'])).stdout.trim());
  await check('Kokoro venv', async () => (await run(path.join(ROOT, '.venv', 'bin', 'python'), ['-c', 'import kokoro_onnx, soundfile; print("kokoro-onnx ok")'])).stdout.trim());
  await check('telemetry off', async () => {
    const r = await run(path.join(ROOT, 'bin', 'hf'), ['telemetry', 'status'], { allowFail: true });
    if (!/disabled|HYPERFRAMES_NO_TELEMETRY/i.test(r.stdout + r.stderr)) throw new Error('telemetry is on');
    return 'disabled';
  });
  await check('HyperFrames doctor', async () => {
    const r = await run(path.join(ROOT, 'bin', 'hf'), ['doctor'], { allowFail: true });
    return /Required checks passed/.test(r.stdout + r.stderr) ? 'required checks passed' : (r.stdout + r.stderr).split('\n').slice(-3).join(' ');
  });
  await check('disk', async () => (await run('df', ['-h', '--output=avail,pcent', ROOT])).stdout.split('\n')[1].trim());
  for (const [n, s, d] of rows) console.log(`${s === 'ok' ? '✓' : '✗'} ${n.padEnd(34)} ${d}`);
  if (rows.some((r) => r[1] !== 'ok')) process.exitCode = 1;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const dash = rest.indexOf('--');
  const tail = dash >= 0 ? rest.slice(dash + 1) : [];
  const { pos, opt } = parse(dash >= 0 ? rest.slice(0, dash) : rest);
  const slug = pos[0];
  switch (cmd) {
    case undefined:
    case 'help':
    case '--help':
      console.log(HELP);
      return;
    case 'doctor':
      return cmdDoctor();
    case 'new':
      return cmdNew(slug, opt);
    case 'status':
      return cmdStatus(slug);
    case 'approve':
      return cmdApprove(slug, opt);
    case 'lint': {
      const ep = loadEpisode(slug);
      const res = lintEpisode(ep);
      writeJson(path.join(ep.dir, 'review', 'lint.json'), res);
      console.log(formatLint(res));
      if (!res.ok) process.exitCode = 2;
      return;
    }
    case 'review': {
      const ep = loadEpisode(slug);
      const lint = lintEpisode(ep);
      if (!lint.ok) {
        console.log(formatLint(lint));
        throw new Error('Fix the lint errors before the narrator review');
      }
      const r = await review(ep, lint, { reviewer: opt.reviewer || 'agent', model: opt.model });
      if (r.mode === 'agent') {
        console.log(`Narrator review request: ${path.relative(process.cwd(), r.request)}
Read it, judge the episode, and write the JSON verdict to ${path.relative(process.cwd(), verdictPath(ep))}
(hash ${editorialHash(ep)}). Then: prevideo verdict ${slug}`);
      } else console.log(`${r.mode}: ${r.status.ok ? 'PASS' : 'NOT PASSED'}: ${r.status.why}`);
      if (r.status.verdict?.notes?.length) console.log(r.status.verdict.notes.map((n) => `  - ${n}`).join('\n'));
      return;
    }
    case 'verdict': {
      const s = verdictStatus(loadEpisode(slug));
      console.log(`${s.ok ? 'PASS' : 'NOT PASSED'}: ${s.why}`);
      if (s.verdict?.notes?.length) console.log(s.verdict.notes.map((n) => `  - ${n}`).join('\n'));
      if (!s.ok) process.exitCode = 2;
      return;
    }
    case 'voice': {
      const m = await voiceEpisode(loadEpisode(slug));
      console.log(`voice ${m.voice}: ${Object.entries(m.scenes).map(([k, v]) => `${k} ${v.duration}s`).join(', ')} (${m.seconds} s)`);
      return;
    }
    case 'captions': {
      const c = await captionEpisode(loadEpisode(slug));
      console.log(Object.entries(c.scenes).map(([k, v]) => `${k}: ${v.groups.length} groups, ${Math.round(v.coverage * 100)} % heard`).join('\n'));
      return;
    }
    case 'build': {
      const r = await buildEpisode(loadEpisode(slug), { burnIn: opt['no-captions'] ? false : undefined });
      console.log(`build: ${r.plan.scenes.length} scenes, ${r.plan.total} s, ${r.captions} caption groups → ${path.relative(process.cwd(), r.build)}`);
      return;
    }
    case 'check': {
      const ep = loadEpisode(slug);
      const r = await hf(['check', '--json', '--no-cache'], { cwd: path.join(ep.dir, 'build'), allowFail: true, timeoutMs: 900_000 });
      fs.writeFileSync(path.join(ep.dir, 'build', 'check.json'), r.stdout);
      console.log(r.stdout.slice(0, 6000) || r.stderr.slice(-3000));
      if (r.code) process.exitCode = r.code;
      return;
    }
    case 'snapshot': {
      const ep = loadEpisode(slug);
      const args = ['snapshot', '--output', path.join(ep.dir, 'qa', 'snapshots')];
      if (opt.at) args.push('--at', opt.at);
      else args.push('--review');
      const r = await hf(args, { cwd: path.join(ep.dir, 'build'), timeoutMs: 900_000 });
      console.log(r.stdout.split('\n').slice(-12).join('\n'));
      return;
    }
    case 'preview': {
      const ep = loadEpisode(slug);
      const args = opt.stop ? ['preview', '--stop'] : opt.status ? ['preview', '--status'] : ['preview', '--background', '--no-open', '--port', String(opt.port || 3002)];
      const r = await hf(args, { cwd: path.join(ep.dir, 'build'), allowFail: true, timeoutMs: 120_000 });
      console.log((r.stdout + r.stderr).trim().split('\n').slice(-8).join('\n'));
      return;
    }
    case 'render': {
      const r = await renderEpisode(loadEpisode(slug), { draft: !!opt.draft, fps: opt.fps, skipRender: !!opt['qa-only'] });
      console.log(`rendered ${path.relative(process.cwd(), r.out)} in ${r.seconds} s · QA ${r.qa.ok ? 'pass' : 'FAIL'}\n${r.qa.checks.map((c) => `  ${c.ok ? '✓' : '✗'} ${c.id}: ${c.detail}`).join('\n')}\n  manifest ${path.relative(process.cwd(), r.manifest)}`);
      if (!r.qa.ok) process.exitCode = 3;
      return;
    }
    case 'make': {
      let ep = loadEpisode(slug);
      const lint = lintEpisode(ep);
      console.log(formatLint(lint));
      if (!lint.ok) throw new Error('lint failed');
      await voiceEpisode(ep);
      await captionEpisode(ep);
      await buildEpisode(ep);
      ep = loadEpisode(slug);
      const r = await renderEpisode(ep, { draft: !!opt.draft });
      console.log(`rendered ${path.relative(process.cwd(), r.out)} in ${r.seconds} s · QA ${r.qa.ok ? 'pass' : 'FAIL'}\n${r.qa.checks.map((c) => `  ${c.ok ? '✓' : '✗'} ${c.id}: ${c.detail}`).join('\n')}`);
      return;
    }
    case 'capture': {
      const kind = pos[0];
      const ep = loadEpisode(pos[1]);
      const name = opt.name;
      if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('--name <clip> (lowercase, dashes)');
      if (kind === 'browser') {
        const script = readJson(inside(ep.dir, opt.script));
        const m = await captureBrowser({ script, out: path.join(ep.dir, 'footage', `${name}.mp4`), cursor: !!opt.cursor });
        console.log(`footage/${name}.mp4: ${m.duration} s ${m.width}x${m.height}`);
      } else if (kind === 'screen') {
        if (!tail.length) throw new Error('capture screen … -- <command> [args]');
        const m = await captureScreen({ command: tail[0], args: tail.slice(1), seconds: Number(opt.seconds || 10), out: path.join(ep.dir, 'footage', `${name}.mp4`), cursor: !!opt.cursor });
        console.log(`footage/${name}.mp4: ${m.duration} s ${m.width}x${m.height}`);
      } else if (kind === 'terminal') {
        if (!tail.length) throw new Error('capture terminal … -- <shell command>');
        const r = await captureTerminal({ command: tail.join(' '), display: opt.display, title: opt.title, out: path.join(ep.dir, 'footage', `${name}.cast`), cwd: opt.cwd });
        console.log(`footage/${name}.cast: ${r.chunks} chunks, ${r.seconds} s, exit ${r.exitCode}`);
      } else throw new Error('capture browser|screen|terminal');
      return;
    }
    case 'audition': {
      const brand = loadBrand(opt.brand || process.env.PREVIDEO_BRAND || 'aisoftwarehus');
      const voices = (opt.voices || brand.voice.audition.join(',')).split(',');
      // Through the brand lexicon, so the reel also tests how each voice says the brand names.
      const text = spokenText(opt.text || 'This is AI Softwarehus. We build software with AI and host it in Denmark. Today we test four local voices and measure what they cost.', brand.lexicon || {});
      const out = path.resolve(opt.out || path.join(ROOT, 'voices', 'audition.mp3'));
      const rows = await audition({ voices, text, out });
      console.log(rows.map((r) => `${r.voice}: ${r.duration} s of speech${r.cached ? ' (cached)' : ` in ${r.seconds} s`}`).join('\n') + `\n→ ${out}`);
      return;
    }
    default:
      throw new Error(`Unknown command "${cmd}". prevideo help`);
  }
}

main().catch((e) => {
  console.error(`prevideo: ${e.message}`);
  process.exit(1);
});

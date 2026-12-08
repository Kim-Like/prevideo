// The narrator's deterministic checks. They run before any voice or render work, and a failed check
// blocks the episode. The rubric review (review.mjs) judges what rules cannot: viewer fit, value, tone.
import fs from 'node:fs';
import path from 'node:path';
import { SCENE_TYPES, VOICED, evidenceById } from '../episode.mjs';
import { inside } from '../util.mjs';

const WORD = /[\p{L}\p{N}'’-]+/gu;

export function words(text) {
  return String(text || '').match(WORD) || [];
}

export function sentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Standalone numbers in a text (not digits inside names like 3Dkortet, Kokoro-82M or small.en). */
export function numbersIn(text) {
  const out = [];
  const re = /(?<![\p{L}\d.,-])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?![\p{L}\d]|[.,]\d)/gu;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(Number(m[1].replace(/,/g, '')));
  return out;
}

/** A number in the script matches an evidence value if it is the value (or a rounding of it). */
export function numberBacked(n, values) {
  return values.some((v) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (n === v) return true;
    for (const d of [0, 1, 2, 3]) {
      const f = 10 ** d;
      if (Math.round(v * f) / f === n) return true;
    }
    return false;
  });
}

function onScreenText(scene, ep) {
  const t = scene.text || {};
  const parts = [scene.title, scene.label, scene.note, t.headline, t.kicker, t.highlight, t.body, t.sub, ...(t.lines || [])];
  if (scene.type === 'takeaway') parts.push(...(scene.lines || ep?.takeaway || []));
  if (scene.type === 'listen') for (const x of scene.samples || []) parts.push(x.label, x.sub, x.text);
  if (scene.left) parts.push(scene.left.label, scene.left.result);
  if (scene.right) parts.push(scene.right.label, scene.right.result);
  if (scene.callout) parts.push(scene.callout.label);
  return parts.filter(Boolean).join(' \n ');
}

export function lintEpisode(ep) {
  const errors = [];
  const warnings = [];
  const E = (where, msg) => errors.push({ where, msg });
  const W = (where, msg) => warnings.push({ where, msg });
  const brand = ep.brandPack;
  const L = brand.lint || {};
  const fmt = ep.formatDef;
  const evid = evidenceById(ep);
  const scenes = ep.scenes || [];

  // The brief: who watches, what they get, what they keep.
  if (!ep.title) E('brief', 'title is missing');
  if (!ep.viewer?.who) E('brief', 'viewer.who is missing: name the one person this episode is for');
  if (ep.viewer?.persona && !brand.personas?.[ep.viewer.persona]) W('brief', `viewer.persona "${ep.viewer.persona}" is not a brand persona (${Object.keys(brand.personas || {}).join(', ')})`);
  if (!ep.promise) E('brief', 'promise is missing: what the viewer gets from watching, in one sentence');
  if (!Array.isArray(ep.takeaway) || !ep.takeaway.length) E('brief', 'takeaway is missing: the silver lining, 1-3 lines the viewer can use');
  else if (ep.takeaway.length > 3) W('brief', 'more than 3 takeaway lines: keep the one to three that matter');
  if (!ep.cta?.line) W('brief', 'cta.line is missing: the one next step the outro offers');

  // Evidence: every number on screen or in the voice comes from here.
  for (const e of ep.evidence || []) {
    const where = `evidence:${e.id}`;
    if (!e.id) E('evidence', 'an evidence entry has no id');
    if (typeof e.value !== 'number' || !Number.isFinite(e.value)) E(where, 'value must be a measured number');
    if (!e.unit) E(where, 'unit is missing');
    if (!e.method) E(where, 'method is missing: how was this measured');
    if (!e.source) E(where, 'source is missing: the file that holds the raw measurement');
    else {
      try {
        if (!fs.existsSync(inside(ep.dir, e.source))) E(where, `source file ${e.source} does not exist`);
      } catch (err) {
        E(where, err.message);
      }
    }
  }

  // Scenes: known types, unique ids, the format's beats, the brand's order.
  const ids = new Set();
  for (const s of scenes) {
    if (!s.id || !/^[a-z][a-z0-9-]{0,40}$/.test(s.id)) E(`scene:${s.id}`, 'id must be lowercase letters, digits and dashes, starting with a letter');
    if (ids.has(s.id)) E(`scene:${s.id}`, 'duplicate scene id');
    ids.add(s.id);
    if (!SCENE_TYPES.includes(s.type)) E(`scene:${s.id}`, `unknown type "${s.type}" (${SCENE_TYPES.join(', ')})`);
    if (['hook', 'takeaway'].includes(s.type) && !s.say) E(`scene:${s.id}`, `a ${s.type} scene needs narration (say)`);
    if (VOICED.has(s.type) && s.type !== 'outro' && !s.say) W(`scene:${s.id}`, 'no narration: the scene will play silent');
  }
  if (scenes.length) {
    if (scenes[0].type !== 'hook') E('order', 'the first scene must be the hook: attention comes before the logo');
    if (scenes.at(-1).type !== 'outro') E('order', 'the last scene must be the outro');
    if (!scenes.some((s) => s.type === 'sting')) E('order', 'the brand sting is missing');
    else if (scenes[1]?.type !== 'sting') W('order', 'the sting usually follows the hook directly');
    const ti = scenes.findIndex((s) => s.type === 'takeaway');
    if (ti >= 0 && ti < scenes.length - 2) W('order', 'the takeaway usually comes right before the outro');
  } else E('scenes', 'no scenes');

  for (const b of fmt.beats || []) {
    const hits = scenes.filter((s) => s.beat === b.beat || (['hook', 'sting', 'takeaway', 'outro'].includes(b.beat) && s.type === b.beat));
    if (b.required && hits.length < (b.min || 1)) E('format', `${fmt.label}: the "${b.beat}" beat is missing (${b.guide || b.types.join('/')}). Tag a scene with "beat": "${b.beat}".`);
    for (const h of hits) if (!b.types.includes(h.type)) W(`scene:${h.id}`, `beat "${b.beat}" is usually a ${b.types.join('/')} scene, not ${h.type}`);
  }

  // Per scene: numbers, claims, media integrity.
  for (const s of scenes) {
    const where = `scene:${s.id}`;
    const claims = s.claims || [];
    const facts = s.facts || [];
    for (const c of claims) if (!evid[c]) E(where, `claim "${c}" is not in the evidence list`);
    for (const c of facts) if (!evid[c]) E(where, `fact "${c}" is not in the evidence list`);
    const values = [...claims, ...facts].map((c) => evid[c]?.value).concat(s.allowNumbers || [], L.allowNumbers || []);
    for (const [label, text] of [['narration', s.say], ['on-screen text', onScreenText(s, ep)]]) {
      for (const n of numbersIn(text)) {
        if (!numberBacked(n, values)) E(where, `the number ${n} in the ${label} is not backed by this scene's claims (add the evidence id to "claims", or allowNumbers for a non-measured count)`);
      }
    }
    if (['metric'].includes(s.type)) {
      if (!claims.length) E(where, 'a metric scene plots evidence: list the evidence ids in "claims"');
      const units = new Set(claims.map((c) => evid[c]?.unit).filter(Boolean));
      if (units.size > 1) E(where, `one chart, one unit: this metric mixes ${[...units].join(' / ')}`);
      if (s.highlight && !claims.includes(s.highlight)) E(where, 'highlight must be one of the claims');
    }
    if (s.type === 'split') {
      for (const side of ['left', 'right']) {
        if (!s[side]?.label) E(where, `${side}.label is missing`);
        if (!s[side]?.media?.src) E(where, `${side}.media.src is missing`);
        if (s[side]?.claim && !evid[s[side].claim]) E(where, `${side}.claim "${s[side].claim}" is not in the evidence list`);
      }
    }
    for (const m of [s.media, s.left?.media, s.right?.media].filter(Boolean)) {
      if (m.rate && m.rate !== 1 && !m.speedLabel) E(where, `media plays at ${m.rate}x: add "speedLabel" so the viewer knows it is sped up or slowed down`);
      if (m.src) {
        try {
          if (!fs.existsSync(inside(ep.dir, m.src))) W(where, `media ${m.src} is not captured yet`);
        } catch (err) {
          E(where, err.message);
        }
      }
    }
    if (s.type === 'listen') {
      if (!(s.samples || []).length) E(where, 'a listen scene needs samples: [{ label, voice, text } or { label, audio }]');
      for (const x of s.samples || []) {
        if (!x.label) E(where, 'every sample needs a label');
        if (!x.audio && !(x.voice && x.text)) E(where, `sample ${x.label || '?'} needs audio, or voice + text`);
      }
    }
    if (s.type === 'terminal') {
      if (!s.cast) E(where, 'a terminal scene needs "cast": a recording made with `prevideo capture terminal`');
      else if (!fs.existsSync(inside(ep.dir, s.cast))) W(where, `cast ${s.cast} is not captured yet`);
    }
    if (['footage', 'hook'].includes(s.type) && !s.media?.src && s.type === 'footage') E(where, 'a footage scene needs media.src');
  }

  // Tone and brand, on everything the viewer hears or reads.
  const texts = [];
  texts.push(['brief', [ep.title, ep.promise, ...(ep.takeaway || []), ep.cta?.line].filter(Boolean).join(' \n ')]);
  for (const s of scenes) texts.push([`scene:${s.id}`, [s.say, onScreenText(s, ep)].filter(Boolean).join(' \n ')]);
  for (const [where, text] of texts) {
    const low = text.toLowerCase();
    for (const p of L.bannedPhrases || []) if (low.includes(p.toLowerCase())) E(where, `off-brand phrase "${p}" (tone.md: no hype, no filler)`);
    for (const [wrong, right] of Object.entries(L.spelling || {})) if (text.includes(wrong)) E(where, `spelling: "${wrong}" should be "${right}"`);
    for (const n of L.avoidNames || []) if (low.includes(n.toLowerCase())) E(where, `"${n}" is on the avoid list`);
    if (/—/.test(text)) W(where, 'em dash: use a comma, a colon or a new sentence in narration');
  }
  for (const s of scenes) {
    if (!s.say) continue;
    const where = `scene:${s.id}`;
    for (const sen of sentences(s.say)) {
      const n = words(sen).length;
      if (n > (L.maxSentenceWords || 22)) W(where, `a ${n}-word sentence is hard to follow by ear (max ${L.maxSentenceWords || 22}): "${sen.slice(0, 60)}…"`);
    }
    if (/[×~→&]|\s\/\s/.test(s.say)) W(where, 'symbols (× ~ → & /) read badly aloud: write them as words');
    const low = s.say.toLowerCase();
    for (const sup of L.unbackedSuperlatives || []) {
      if (new RegExp(`\\b${sup}\\b`).test(low) && !(s.claims || []).length && !(s.facts || []).length) W(where, `"${sup}" needs a measured claim in this scene, or a softer word`);
    }
  }
  const hook = scenes.find((s) => s.type === 'hook');
  if (hook?.say) {
    const n = words(hook.say).length;
    if (n > (L.hookMaxWords || 32)) W('scene:' + hook.id, `the hook is ${n} words: get to the promise faster (max ${L.hookMaxWords || 32})`);
    const promiseWords = new Set(words(ep.promise || '').map((w) => w.toLowerCase()).filter((w) => w.length > 4));
    if (promiseWords.size && !words(hook.say).some((w) => promiseWords.has(w.toLowerCase()))) W('scene:' + hook.id, 'the hook does not echo the promise: say what the viewer gets');
  }
  const take = scenes.find((s) => s.type === 'takeaway');
  if (take?.say && ep.takeaway?.length) {
    const tw = new Set(ep.takeaway.flatMap((l) => words(l).map((w) => w.toLowerCase())).filter((w) => w.length > 3));
    const sw = words(take.say).map((w) => w.toLowerCase()).filter((w) => w.length > 3);
    const overlap = sw.filter((w) => tw.has(w)).length / Math.max(1, sw.length);
    if (overlap < 0.3) W('scene:' + take.id, 'the takeaway narration drifts from the takeaway lines on screen');
  }

  // Rough length (before voice exists): words at the brand's mid pace.
  const wpm = L.wordsPerMinute ? (L.wordsPerMinute[0] + L.wordsPerMinute[1]) / 2 : 155;
  const est = scenes.reduce((t, s) => t + (s.say ? (words(s.say).length / wpm) * 60 + 0.9 : s.type === 'sting' ? 2.6 : 2), 0);
  if (fmt.length && (est < fmt.length[0] * 0.8 || est > fmt.length[1] * 1.1)) W('length', `estimated ${Math.round(est)} s, the ${fmt.label} format runs ${fmt.length[0]}-${fmt.length[1]} s`);

  return { ok: errors.length === 0, errors, warnings, estimatedSeconds: Math.round(est) };
}

export function formatLint(res) {
  const lines = [];
  for (const e of res.errors) lines.push(`  ✗ ${e.where}: ${e.msg}`);
  for (const w of res.warnings) lines.push(`  ! ${w.where}: ${w.msg}`);
  lines.push(`  ${res.ok ? '✓ narrator lint passed' : `✗ ${res.errors.length} error(s)`}, ${res.warnings.length} warning(s), about ${res.estimatedSeconds} s`);
  return lines.join('\n');
}

export function lintPath(ep) {
  return path.join(ep.dir, 'review', 'lint.json');
}

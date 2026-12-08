// Loading and shaping an episode: episode.json + its brand pack + its format.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, episodeDir, readJson, canonical, sha256 } from './util.mjs';

export const SCENE_TYPES = ['hook', 'sting', 'title', 'footage', 'terminal', 'split', 'metric', 'listen', 'takeaway', 'outro'];
export const VOICED = new Set(['hook', 'title', 'footage', 'terminal', 'split', 'metric', 'listen', 'takeaway', 'outro']);

export function loadBrand(id) {
  const dir = path.join(ROOT, 'brands', id);
  if (!fs.existsSync(path.join(dir, 'brand.json'))) throw new Error(`Unknown brand "${id}" (no brands/${id}/brand.json)`);
  const brand = readJson(path.join(dir, 'brand.json'));
  brand.dir = dir;
  brand.toneText = brand.tone ? fs.readFileSync(path.join(dir, brand.tone), 'utf8') : '';
  return brand;
}

export function loadFormat(id) {
  const file = path.join(ROOT, 'formats', `${id}.json`);
  if (!fs.existsSync(file)) throw new Error(`Unknown format "${id}". Formats: ${fs.readdirSync(path.join(ROOT, 'formats')).map((f) => f.replace('.json', '')).join(', ')}`);
  return readJson(file);
}

export function loadEpisode(slug) {
  const dir = episodeDir(slug);
  const file = path.join(dir, 'episode.json');
  if (!fs.existsSync(file)) throw new Error(`No episode at ${file}. Create one with: prevideo new ${slug} --format <format>`);
  const ep = readJson(file);
  ep.dir = dir;
  ep.slug = ep.slug || slug;
  ep.brandPack = loadBrand(ep.brand || 'aisoftwarehus');
  ep.formatDef = loadFormat(ep.format);
  return ep;
}

/** The editorial content the narrator reviews. Any change to it invalidates an earlier verdict. */
export function editorialHash(ep) {
  const content = {
    format: ep.format,
    title: ep.title,
    viewer: ep.viewer,
    promise: ep.promise,
    takeaway: ep.takeaway,
    cta: ep.cta,
    evidence: (ep.evidence || []).map(({ id, label, value, unit, method }) => ({ id, label, value, unit, method })),
    // Everything the viewer hears or sees as a claim: narration, on-screen text, which footage (and which
    // part of it) backs the claim. Layout-only fields (zoom, size, lead/tail) stay out, so they can change
    // without a new review.
    scenes: (ep.scenes || []).map((s) => ({
      id: s.id, type: s.type, beat: s.beat, say: s.say, text: s.text, title: s.title, note: s.note,
      claims: s.claims, facts: s.facts, allowNumbers: s.allowNumbers, label: s.label, lines: s.lines,
      samples: s.samples, left: s.left, right: s.right, callout: s.callout?.label,
      cast: s.cast, media: s.media && { src: s.media.src, start: s.media.start, rate: s.media.rate, speedLabel: s.media.speedLabel, generatedBy: s.media.generatedBy },
      lowerIsBetter: s.lowerIsBetter, higherIsBetter: s.higherIsBetter, highlightId: s.highlight,
    })),
  };
  return sha256(canonical(content));
}

/** Words the narrator speaks, after the brand lexicon (spoken forms). */
export function spokenText(text, lexicon = {}) {
  let out = String(text || '');
  const keys = Object.keys(lexicon).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    const re = new RegExp(`(?<![\\w-])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g');
    out = out.replace(re, lexicon[k]);
  }
  return out;
}

export function evidenceById(ep) {
  return Object.fromEntries((ep.evidence || []).map((e) => [e.id, e]));
}

export function voicedScenes(ep) {
  return (ep.scenes || []).filter((s) => VOICED.has(s.type) && s.say && s.say.trim());
}

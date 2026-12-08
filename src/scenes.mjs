// Scene templates. Each returns a HyperFrames sub-composition (everything inside <template>), written for
// 1920x1080 and the brand pack's tokens. Layout and motion rules: docs/STYLE.md.
//   One hero move per shot · the Honey Gold connector is the signature (one per scene) · the accent
//   (Apricot) appears once per view · paper cards with a contact + ambient shadow · no fades-in-from-nothing
//   on the first frame of the hook · type ≥ 28 px.
import { esc } from './util.mjs';

export const W = 1920;
export const H = 1080;
// Footage boxes: the 14 px card frame around a 16:9 inside, so a 1920x1080 capture fills it exactly (no
// letterbox) and callout coordinates (0-1 of the capture) land where they point. Other aspect ratios
// letterbox on Sage rather than being cropped.
const box16 = (x, y, w) => ({ x, y, w, h: Math.round(((w - 28) * 9) / 16) + 28 });
const CARD = box16(96, 72, 1312);
const WIDE = box16(224, 56, 1472);
const NOTES = { x: 1464, y: 112, w: 360 };
const HOOK_CARD = box16(736, 150, 1088);

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

export function fontCss(brand) {
  const f = brand.fonts;
  const face = (fam, file, weight, range) =>
    `@font-face{font-family:'${fam}';src:url('assets/fonts/${file.split('/').pop()}') format('woff2');font-weight:${weight};font-display:block;${range ? `unicode-range:${range};` : ''}}`;
  return [
    face('SR Display', f.display.files[0], f.display.weight, LATIN),
    face('SR Display', f.display.files[1], f.display.weight, LATIN_EXT),
    face('SR Body', f.body.files[0], f.body.weight, LATIN),
    face('SR Body', f.body.files[1], f.body.weight, LATIN_EXT),
    face('SR Mono', f.mono.files[0], '400'),
    f.mono.bold ? face('SR Mono', f.mono.bold, '700') : '',
  ].join('\n');
}

function baseCss(c) {
  return `
#root{position:absolute;inset:0;overflow:hidden;color:${c.body};font-family:'SR Body',sans-serif}
.abs{position:absolute}
.disp{font-family:'SR Display',sans-serif;color:${c.ink};letter-spacing:-0.02em;text-wrap:balance}
.kicker{font-family:'SR Body',sans-serif;font-weight:600;font-size:30px;letter-spacing:0.01em;color:${c.muted}}
.card{position:absolute;background:${c.card};border-radius:24px;box-shadow:0 1px 2px rgba(15,81,68,.16),0 2px 6px rgba(15,81,68,.08),0 22px 48px -18px rgba(15,81,68,.30)}
.sheet{position:absolute;background:#EEE9DE;border-radius:24px;box-shadow:0 1px 2px rgba(15,81,68,.10),0 16px 36px -20px rgba(15,81,68,.22)}
.media{position:absolute;inset:14px;border-radius:14px;overflow:hidden;background:${c.sage}}
.zoom{position:absolute;inset:0}
.media video{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:contain;background:${c.sage}}
.w{display:inline-block;overflow:hidden;vertical-align:top;padding-bottom:.1em;margin-bottom:-.1em;position:relative}
.wi{display:inline-block}
.hlbar{position:absolute;left:-.06em;right:-.06em;bottom:.12em;height:.36em;background:${c.accent};border-radius:.08em}
.w.hl .wi{position:relative}
.svg{position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:visible}
.tag{display:inline-block;font-weight:600;font-size:28px;color:${c.ink};background:${c.card};border-radius:12px;padding:8px 16px;box-shadow:0 1px 2px rgba(15,81,68,.16),0 8px 20px -10px rgba(15,81,68,.3)}
.num{font-variant-numeric:tabular-nums lining-nums}
`;
}

function doc(id, ctx, css, body, script) {
  return `<template>
<style>
${fontCss(ctx.brand)}
${baseCss(ctx.brand.colors)}
${css}
</style>
<div id="root" data-composition-id="${id}" data-width="${W}" data-height="${H}">
${body}
</div>
<script>
(function () {
  var tl = gsap.timeline({ paused: true });
${script}
  window.__timelines = window.__timelines || {};
  window.__timelines["${id}"] = tl;
})();
</script>
</template>
`;
}

// ---------- shared pieces ----------

/** Rough line count for display type (Urbanist measures ~0.42 em per character; 0.44 keeps a margin). */
export function estimateLines(text, size, width, highlight = '') {
  const perLine = Math.max(8, Math.floor(width / (size * 0.44)));
  let t = String(text);
  if (highlight) t = t.replace(highlight, highlight.replace(/\s+/g, '_'));
  let lines = 1;
  let cur = 0;
  for (const w of t.split(/\s+/)) {
    const n = w.length + (cur ? 1 : 0);
    if (cur + n > perLine && cur) (lines++, (cur = w.length));
    else cur += n;
  }
  return lines;
}

/** A polyline connector in Honey Gold with round nodes. Returns markup + its length (for the draw). */
export function connector(id, pts, c, { nodes = [0, pts.length - 1], width = 4, accentNode = null } = {}) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  len = Math.ceil(len) + 2;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ');
  const nodeEls = nodes
    .map((k, i) => {
      const [x, y] = pts[k];
      const fill = accentNode === k ? c.accent : c.line;
      return `<circle id="${id}-n${i}" cx="${x}" cy="${y}" r="9" fill="${fill}" stroke="${c.ground}" stroke-width="4"/>`;
    })
    .join('');
  return {
    len,
    svg: `<path id="${id}-line" d="${d}" fill="none" stroke="${c.line}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${len}" stroke-dashoffset="${len}"/>${nodeEls}`,
    nodeIds: nodes.map((_, i) => `#${id}-n${i}`),
  };
}

const draw = (id, len, at, dur = 0.6) => `  tl.fromTo("#${id}-line", { strokeDashoffset: ${len} }, { strokeDashoffset: 0, duration: ${dur}, ease: "power2.inOut" }, ${at});\n`;
const pop = (sel, at) => `  tl.fromTo("${sel}", { scale: 0, transformOrigin: "50% 50%" }, { scale: 1, duration: 0.4, ease: "expo.out" }, ${at});\n`;
const drop = (sel, at, dur = 0.6) => `  tl.fromTo("${sel}", { opacity: 0, scale: 1.035 }, { opacity: 1, scale: 1, duration: ${dur}, ease: "expo.out" }, ${at});\n`;
const part = (sel, at) => `  tl.fromTo("${sel}", { x: 0, y: 0 }, { x: 10, y: 10, duration: 0.7, ease: "expo.out" }, ${at});\n`;
const fade = (sel, at, dur = 0.45) => `  tl.fromTo("${sel}", { opacity: 0 }, { opacity: 1, duration: ${dur}, ease: "power2.out" }, ${at});\n`;
const rise = (sel, at, stagger = 0.045) => `  tl.fromTo("${sel}", { yPercent: 115 }, { yPercent: 0, duration: 0.6, ease: "expo.out", stagger: ${stagger} }, ${at});\n`;

/** Words wrapped for the mask-rise; words in `highlight` get the accent marker behind them. */
function maskedWords(id, text, highlight) {
  const ws = String(text).split(/\s+/).filter(Boolean);
  const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const hl = String(highlight || '').split(/\s+/).filter(Boolean).map(norm);
  let hlIdx = new Set();
  if (hl.length) {
    for (let i = 0; i + hl.length <= ws.length; i++) {
      if (hl.every((h, k) => norm(ws[i + k]) === h)) {
        hl.forEach((_, k) => hlIdx.add(i + k));
        break;
      }
    }
  }
  // A highlighted phrase is one unit, so the marker runs through it without gaps.
  const parts = [];
  for (let i = 0; i < ws.length; i++) {
    if (hlIdx.has(i)) {
      let j = i;
      while (hlIdx.has(j + 1)) j++;
      parts.push(`<span class="w hl"><span class="hlbar ${id}-bar"></span><span class="wi ${id}-wi">${ws.slice(i, j + 1).map(esc).join(' ')}</span></span>`);
      i = j;
    } else parts.push(`<span class="w"><span class="wi ${id}-wi">${esc(ws[i])}</span></span>`);
  }
  const html = parts.join(' ');
  return { html, hasHighlight: hlIdx.size > 0 };
}

/** A footage card: paper sheet behind, the card, the timed <video> inside an untimed zoom wrapper. */
function footageCard(id, box, media, ctx, { sheet = true, videoStart = 0 } = {}) {
  const src = ctx.assetFor(media.src);
  const dur = Math.max(0.1, ctx.dur - videoStart);
  const rate = media.rate && media.rate !== 1 ? ` data-playback-rate="${media.rate}"` : '';
  const audio = media.audio ? ` data-has-audio="true" data-volume="${media.volume ?? 0.35}"` : ' muted';
  return `${sheet ? `<div id="${id}-sheet" class="sheet" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px"></div>` : ''}
<div id="${id}-card" class="card" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px">
  <div class="media"><div id="${id}-zoom" class="zoom">
    <video id="${id}-video" class="clip" src="${src}" data-start="${videoStart}" data-duration="${dur.toFixed(3)}" data-media-start="${media.start || 0}"${rate}${audio} playsinline></video>
  </div></div>
</div>${media.generatedBy ? `\n<div class="abs" style="left:${box.x + 24}px;top:${box.y + 24}px"><span class="tag">Generated by ${esc(media.generatedBy)}</span></div>` : ''}`;
}

function zoomScript(id, box, zoom, dur) {
  if (!zoom) return '';
  const zs = Array.isArray(zoom) ? zoom : [zoom];
  const innerW = box.w - 28;
  const innerH = box.h - 28;
  let s = '';
  for (const z of zs) {
    const scale = Math.min(4, 1 / Math.max(z.w || 0.5, z.h || 0.5));
    const x = -Math.min(Math.max(z.x, 0), 1 - 1 / scale) * innerW * scale;
    const y = -Math.min(Math.max(z.y, 0), 1 - 1 / scale) * innerH * scale;
    const at = z.at ?? 1;
    const until = Math.min(z.until ?? dur - 0.6, dur - 0.4);
    s += `  tl.fromTo("#${id}-zoom", { scale: 1, x: 0, y: 0, transformOrigin: "0 0" }, { scale: ${scale.toFixed(3)}, x: ${x.toFixed(1)}, y: ${y.toFixed(1)}, duration: 0.9, ease: "power3.inOut", immediateRender: false }, ${at});\n`;
    if (z.until !== undefined) s += `  tl.to("#${id}-zoom", { scale: 1, x: 0, y: 0, duration: 0.8, ease: "power3.inOut" }, ${until});\n`;
  }
  return s;
}

function notesBlock(id, scene, c) {
  if (!scene.title && !scene.note) return '';
  return `<div id="${id}-notes" class="abs" style="left:${NOTES.x}px;top:${NOTES.y}px;width:${NOTES.w}px">
  ${scene.title ? `<div class="disp" style="font-weight:650;font-size:46px;line-height:1.08">${maskedWords(id + '-t', scene.title).html}</div>` : ''}
  ${scene.note ? `<div id="${id}-note" style="margin-top:56px;font-size:30px;line-height:1.38;color:${c.body}">${esc(scene.note)}</div>` : ''}
</div>`;
}

// ---------- scenes ----------

/** Hook headline beside the footage: as large as possible, never more than three lines in the 600 px column. */
function hookSize(text, highlight) {
  for (const size of [80, 74, 68, 62, 56]) if (estimateLines(text, size, 600, highlight) <= 3) return size;
  return 52;
}

export function hookScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const t = s.text || {};
  const head = maskedWords(id + '-h', t.headline || ctx.episode.title, t.highlight);
  const hasMedia = !!s.media?.src;
  const kicker = t.kicker || ctx.formatLabel;
  let body;
  let script = '';
  if (hasMedia) {
    const con = connector(`${id}-c`, [[96, 232], [HOOK_CARD.x, 232]], c, { nodes: [1] });
    body = `${footageCard(id, HOOK_CARD, s.media, ctx, { sheet: true })}
<div class="abs kicker" style="left:96px;top:150px;width:576px">${esc(kicker)}</div>
<div id="${id}-head" class="abs disp" style="left:96px;top:268px;width:600px;font-weight:700;font-size:${t.size || hookSize(t.headline || ctx.episode.title, t.highlight)}px;line-height:1.06">${head.html}</div>
${t.sub ? `<div id="${id}-sub" class="abs" style="left:96px;top:${t.subTop || 640}px;width:560px;font-size:32px;line-height:1.35;color:${c.muted}">${esc(t.sub)}</div>` : ''}
<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
    // Frame 0 already shows the real footage: attention first. The headline lands on top of it.
    script += `  tl.fromTo("#${id}-zoom", { scale: 1.06, transformOrigin: "50% 50%" }, { scale: 1, duration: ${ctx.dur.toFixed(2)}, ease: "power1.out" }, 0);\n`;
    script += part(`#${id}-sheet`, 0.05);
    script += rise(`.${id}-h-wi`, 0.12);
    script += draw(`${id}-c`, con.len, 0.55, 0.55);
    script += pop(con.nodeIds[0], 1.0);
    if (head.hasHighlight) script += `  tl.fromTo(".${id}-h-bar", { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.5, ease: "expo.out" }, 0.95);\n`;
    if (t.sub) script += fade(`#${id}-sub`, 1.2);
  } else {
    // No footage: type carries the hook. Kicker, node and rule are on screen from frame 0; the headline
    // fills the frame (two lines at ~150 px) and lands within half a second.
    const size = t.size || 150;
    const con = connector(`${id}-c`, [[192, 262], [1728, 262]], c, { nodes: [0, 1] });
    body = `<div class="abs kicker" style="left:192px;top:196px;font-size:34px">${esc(kicker)}</div>
<div id="${id}-head" class="abs disp" style="left:186px;top:318px;width:1560px;font-weight:700;font-size:${size}px;line-height:1.0;letter-spacing:-0.035em">${head.html}</div>
${t.sub ? `<div id="${id}-sub" class="abs" style="left:192px;top:${t.subTop || 700}px;width:1300px;font-size:40px;line-height:1.3;color:${c.muted}">${esc(t.sub)}</div>` : ''}
<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
    script += draw(`${id}-c`, con.len, 0, 0.9);
    script += pop(con.nodeIds[1], 0.8);
    script += rise(`.${id}-h-wi`, 0.0, 0.06);
    if (head.hasHighlight) script += `  tl.fromTo(".${id}-h-bar", { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.5, ease: "expo.out" }, 0.75);\n`;
    if (t.sub) script += fade(`#${id}-sub`, 1.0);
  }
  return doc(id, ctx, '', body, script);
}

/** Split the brand logo SVG into the four mark pieces and the wordmark, so the pieces can be animated. */
/**
 * Split a brand logo SVG into its mark pieces (paths inside the first transformed <g>) and the wordmark (paths
 * after it), so the pieces can be animated. `pieceOrder` (from brand.json logo) sets the order they land in;
 * `wordmarkX` is where the wordmark starts in viewBox units (the reveal sweeps from there).
 */
export function splitLogo(svgText, { pieceOrder, wordmarkX = 0 } = {}) {
  const vbm = svgText.match(/viewBox="([^"]+)"/);
  if (!vbm) throw new Error('The brand logo SVG needs a viewBox');
  const vb = vbm[1].split(/[\s,]+/).map(Number);
  const g = svgText.match(/<g transform="([^"]+)">([\s\S]*?)<\/g>/);
  const markPaths = g ? [...g[2].matchAll(/<path [^>]*\/>/g)].map((m) => m[0]) : [];
  const after = g ? svgText.slice(svgText.indexOf(g[0]) + g[0].length) : svgText;
  const wordPaths = [...after.matchAll(/<path [^>]*\/>/g)].map((m) => m[0]);
  const order = (pieceOrder || markPaths.map((_, i) => i)).filter((i) => markPaths[i]);
  return { viewBox: vb, groupTransform: g?.[1] || '', markPaths, wordPaths, pieceOrder: order, wordmarkX };
}

function logoMarkup(id, logo, width, { withWord = true } = {}) {
  const [, , vw, vh] = logo.viewBox;
  const h = (width * vh) / vw;
  const pieces = logo.markPaths.map((p, i) => p.replace('<path ', `<path id="${id}-p${i}" `)).join('');
  return {
    h,
    svg: `<svg id="${id}-logo" viewBox="${logo.viewBox.join(' ')}" width="${width}" height="${h.toFixed(1)}" style="overflow:visible">
  <g transform="${logo.groupTransform}">${pieces}</g>
  ${withWord ? `<clipPath id="${id}-clip"><rect id="${id}-cliprect" x="${logo.wordmarkX}" y="-20" width="0" height="${vh + 40}"/></clipPath><g clip-path="url(#${id}-clip)">${logo.wordPaths.join('')}</g>` : ''}
</svg>`,
  };
}

function logoScript(id, logo, at, { fast = false } = {}) {
  const k = fast ? 0.75 : 1;
  // Pieces land one after another: the first drops in, the next slides from the right, then settles, and the
  // last (for AI Softwarehus: the door, the one accent) grows in. Further pieces rise and fade in.
  const from = [
    { y: -30, rotation: -10, opacity: 0 },
    { x: 26, opacity: 0 },
    { y: 20, opacity: 0 },
    { scale: 0.2, opacity: 0 },
  ];
  let s = '';
  logo.pieceOrder.forEach((p, i) => {
    const f = from[i] || { y: 20, opacity: 0 };
    const to = Object.keys(f).map((kk) => `${kk}: ${kk === 'opacity' || kk === 'scale' ? 1 : 0}`).join(', ');
    s += `  tl.fromTo("#${id}-p${p}", { ${Object.entries(f).map(([kk, v]) => `${kk}: ${v}`).join(', ')}, transformOrigin: "50% 50%" }, { ${to}, duration: ${(0.55 * k).toFixed(2)}, ease: "expo.out" }, ${(at + i * 0.1 * k).toFixed(2)});\n`;
  });
  const [, , vw] = logo.viewBox;
  s += `  tl.fromTo("#${id}-cliprect", { attr: { width: 0 } }, { attr: { width: ${vw} }, duration: ${(0.6 * k).toFixed(2)}, ease: "power3.inOut" }, ${(at + 0.45 * k).toFixed(2)});\n`;
  return s;
}

export function stingScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const lw = 980;
  const lg = logoMarkup(id, ctx.logo, lw);
  const x = (W - lw) / 2;
  const y = 400;
  const lineY = Math.round(y + lg.h + 64);
  const con = connector(`${id}-c`, [[x + 8, lineY], [x + lw, lineY]], c, { nodes: [1] });
  const label = s.label || ctx.formatLabel;
  const body = `<div class="abs" style="left:${x}px;top:${y}px">${lg.svg}</div>
<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>
<div id="${id}-label" class="abs" style="left:${x}px;top:${lineY + 30}px;width:${lw}px;text-align:right;overflow:hidden"><span id="${id}-labeltext" class="kicker" style="display:inline-block;font-size:34px">${esc(label)}</span></div>`;
  let script = logoScript(id, ctx.logo, 0.05);
  script += draw(`${id}-c`, con.len, 0.95, 0.55);
  script += pop(con.nodeIds[0], 1.45);
  script += rise(`#${id}-labeltext`, 1.4, 0);
  return doc(id, ctx, '', body, script);
}

export function titleScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const t = s.text || {};
  const headText = t.headline || s.title || '';
  const size = t.size || 96;
  const lines = estimateLines(headText, size, 1480, t.highlight);
  const top = t.body ? 300 : 360;
  const ruleY = Math.round(top + 60 + lines * size * 1.04 + 44);
  const head = maskedWords(id + '-h', headText, t.highlight);
  const con = connector(`${id}-c`, [[192, ruleY], [192 + 760, ruleY]], c, { nodes: [0, 1] });
  const body = `${t.kicker ? `<div class="abs kicker" style="left:192px;top:${top}px">${esc(t.kicker)}</div>` : ''}
<div class="abs disp" style="left:192px;top:${top + 60}px;width:1480px;font-weight:700;font-size:${size}px;line-height:1.04">${head.html}</div>
<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>
${t.body ? `<div id="${id}-body" class="abs" style="left:192px;top:${ruleY + 48}px;width:1180px;font-size:38px;line-height:1.4;color:${c.body}">${esc(t.body)}</div>` : ''}`;
  let script = rise(`.${id}-h-wi`, 0.1);
  if (head.hasHighlight) script += `  tl.fromTo(".${id}-h-bar", { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.5, ease: "expo.out" }, 0.7);\n`;
  script += pop(con.nodeIds[0], 0.45) + draw(`${id}-c`, con.len, 0.5, 0.7) + pop(con.nodeIds[1], 1.15);
  if (t.body) script += fade(`#${id}-body`, 0.9);
  return doc(id, ctx, '', body, script);
}

export function footageScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const hasNotes = !!(s.title || s.note);
  const box = hasNotes ? CARD : WIDE;
  let body = footageCard(id, box, s.media, ctx);
  let script = drop(`#${id}-card`, 0, 0.5) + part(`#${id}-sheet`, 0.1);
  script += zoomScript(id, box, s.zoom, ctx.dur);
  if (hasNotes) {
    body += notesBlock(id, s, c);
    script += rise(`.${id}-t-wi`, 0.3);
    if (s.note) script += `  tl.fromTo("#${id}-note", { opacity: 0 }, { opacity: 1, duration: 0.4, ease: "power2.out" }, 0.7);\n`;
  }
  // The one connector: from the notes to the callout point on the footage, or a rule under the notes.
  if (s.callout) {
    const px = box.x + 14 + s.callout.x * (box.w - 28);
    const py = box.y + 14 + s.callout.y * (box.h - 28);
    const at = s.callout.at ?? 1.2;
    const sx = hasNotes ? NOTES.x - 16 : Math.min(px + 260, W - 120);
    const sy = hasNotes ? NOTES.y + 30 : Math.max(py - 140, 120);
    const con = connector(`${id}-c`, [[sx, sy], [sx - 40, sy], [px, py]], c, { nodes: [2] });
    body += `<svg class="svg" viewBox="0 0 ${W} ${H}"><circle id="${id}-ring" cx="${px}" cy="${py}" r="30" fill="none" stroke="${c.accent}" stroke-width="5"/>${con.svg}</svg>`;
    if (s.callout.label) {
      // A zero-width anchor at the ring keeps the tag centred on it (or flush to it) whatever its width.
      const side = s.callout.side || 'above';
      const pos = {
        above: `left:${px}px;top:${py - 100}px;width:0;display:flex;justify-content:center`,
        below: `left:${px}px;top:${py + 48}px;width:0;display:flex;justify-content:center`,
        right: `left:${px + 48}px;top:${py - 26}px`,
        left: `left:${px - 48}px;top:${py - 26}px;width:0;display:flex;justify-content:flex-end`,
      }[side];
      if (!pos) throw new Error(`callout.side must be above, below, left or right (scene ${id})`);
      body += `<div id="${id}-cl" class="abs" style="${pos}"><span class="tag" style="white-space:nowrap">${esc(s.callout.label)}</span></div>`;
    }
    script += draw(`${id}-c`, con.len, at, 0.55) + pop(con.nodeIds[0], at + 0.5) + pop(`#${id}-ring`, at + 0.55);
    if (s.callout.label) script += drop(`#${id}-cl`, at + 0.6, 0.4);
  } else if (hasNotes) {
    const con = connector(`${id}-c`, [[NOTES.x, NOTES.y - 28], [NOTES.x + NOTES.w, NOTES.y - 28]], c, { nodes: [0] });
    body += `<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
    script += pop(con.nodeIds[0], 0.25) + draw(`${id}-c`, con.len, 0.3, 0.6);
  }
  if (s.media?.speedLabel) {
    body += `<div id="${id}-speed" class="abs" style="left:${box.x + 28}px;top:${box.y + box.h - 64}px"><span class="tag">${esc(s.media.speedLabel)}</span></div>`;
  }
  return doc(id, ctx, '', body, script);
}

// ---- terminal: a real recorded session (asciicast) replayed as text in a brand terminal card ----

/** Minimal terminal emulation: \r, \n, \b and the common CSI sequences (cursor moves, erase). */
export function emulate(chunks, { cols = 84 } = {}) {
  const rows = [''];
  let r = 0;
  let col = 0;
  const snaps = [];
  const write = (ch) => {
    const line = rows[r] || '';
    rows[r] = (line.length < col ? line.padEnd(col) : line.slice(0, col)) + ch + line.slice(col + 1);
    col++;
  };
  for (const { t, data } of chunks) {
    for (let i = 0; i < data.length; i++) {
      const ch = data[i];
      if (ch === '\x1b') {
        const m = data.slice(i).match(/^\x1b\[([0-9;?]*)([A-Za-z])/) || data.slice(i).match(/^\x1b\][^\x07]*\x07/) || data.slice(i).match(/^\x1b./);
        if (!m) continue;
        i += m[0].length - 1;
        const [, params = '', cmd] = m;
        const n = parseInt(params, 10) || 1;
        if (cmd === 'A') r = Math.max(0, r - n);
        else if (cmd === 'B') r += n;
        else if (cmd === 'C') col += n;
        else if (cmd === 'D') col = Math.max(0, col - n);
        else if (cmd === 'G') col = Math.max(0, n - 1);
        else if (cmd === 'K') rows[r] = params === '2' ? '' : (rows[r] || '').slice(0, col);
        else if (cmd === 'J' && params === '2') (rows.length = 0), rows.push(''), (r = 0), (col = 0);
        while (rows.length <= r) rows.push('');
        continue;
      }
      if (ch === '\n') {
        r++;
        col = 0;
        while (rows.length <= r) rows.push('');
      } else if (ch === '\r') col = 0;
      else if (ch === '\b') col = Math.max(0, col - 1);
      else if (ch === '\t') col = (Math.floor(col / 8) + 1) * 8;
      else if (ch >= ' ') write(ch);
    }
    snaps.push({ t, rows: rows.slice() });
  }
  // Hard-wrap at the card width.
  return snaps.map(({ t, rows: rs }) => ({
    t,
    lines: rs.flatMap((l) => {
      const out = [];
      let s = l.replace(/\s+$/, '');
      if (!s.length) return [''];
      while (s.length > cols) {
        let cut = s.lastIndexOf(' ', cols);
        if (cut < cols * 0.6) cut = cols;
        out.push(s.slice(0, cut));
        s = '  ' + s.slice(cut).replace(/^ /, '');
      }
      out.push(s);
      return out;
    }),
  }));
}

/** Map a cast onto the scene clock: type the command, compress idle gaps, fit the window, report speed. */
export function castTimeline(cast, sceneDur, { maxGap = 0.7, rowsVisible = 17, cols = 84 } = {}) {
  const header = cast.header;
  const events = cast.events.filter((e) => e[1] === 'o');
  const realEnd = events.length ? events.at(-1)[0] : 0;
  const cmd = header.command_display || header.command || '';
  const typeDur = Math.min(1.4, Math.max(0.5, cmd.length / 45));
  const start = 0.35;
  const outStart = start + typeDur + 0.25;
  let d = 0;
  let prev = 0;
  const comp = events.map(([t]) => {
    d += Math.min(t - prev, maxGap);
    prev = t;
    return d;
  });
  const window = Math.max(0.5, sceneDur - outStart - 1.0);
  const k = d > window ? window / d : 1;
  const prompt = `$ ${cmd}`;
  const chunks = events.map(([, , data], i) => ({ t: outStart + comp[i] * k, data }));
  const snaps = emulate([{ t: outStart, data: prompt + '\r\n' }, ...chunks], { cols });
  // Thin to ≤ 15 updates a second and keep only the visible rows.
  const out = [];
  for (const sn of snaps) {
    const vis = sn.lines.length > rowsVisible ? sn.lines.slice(-rowsVisible) : sn.lines;
    const text = vis.join('\n');
    if (out.length && sn.t - out.at(-1)[0] < 1 / 15) out[out.length - 1] = [out.at(-1)[0], text];
    else if (!out.length || out.at(-1)[1] !== text) out.push([Math.round(sn.t * 1000) / 1000, text]);
  }
  const shown = (d * k) || 0.001;
  const speed = realEnd / shown;
  return { prompt, typeStart: start, typeDur, snaps: out, realSeconds: realEnd, speed, compressed: k < 1 || d < realEnd - 0.05 };
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function terminalScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const hasNotes = !!(s.title || s.note);
  const box = hasNotes ? CARD : WIDE;
  const cols = Math.floor((box.w - 96) / 16.9);
  const rowsVisible = Math.floor((box.h - 88 - 40) / 40);
  const tlc = castTimeline(ctx.cast(s.cast), ctx.dur, { rowsVisible, cols });
  const speedText = tlc.compressed ? `Real run ${mmss(tlc.realSeconds)} · shown faster` : 'Real time';
  const title = s.label || ctx.castHeader(s.cast).title || 'Terminal';
  let body = `<div id="${id}-sheet" class="sheet" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px"></div>
<div id="${id}-card" class="card" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;background:${c.terminal}">
  <div class="abs" style="left:40px;top:22px;right:40px;display:flex;justify-content:space-between;font-size:26px;font-weight:600;color:${c.terminalInk};opacity:.72"><span>${esc(title)}</span><span>${esc(speedText)}</span></div>
  <div class="abs" style="left:40px;right:40px;top:64px;height:1px;background:rgba(237,235,227,.16)"></div>
  <pre id="${id}-out" class="abs" style="left:48px;top:88px;right:48px;margin:0;font-family:'SR Mono',monospace;font-size:28px;line-height:40px;color:${c.terminalInk};white-space:pre;overflow:hidden"></pre>
</div>`;
  body += notesBlock(id, s, c);
  const data = JSON.stringify(tlc.snaps);
  let script = drop(`#${id}-card`, 0, 0.5) + part(`#${id}-sheet`, 0.1);
  script += `  var snaps = ${data};
  var prompt = ${JSON.stringify(tlc.prompt)};
  var out = document.querySelector("#${id}-out");
  var esc = function (t) { return t.replace(/&/g, "&amp;").replace(/</g, "&lt;"); };
  var paint = function (t) {
    if (t < ${tlc.typeStart}) { out.innerHTML = '<span style="color:${c.jade}">$</span> '; return; }
    if (t < ${(tlc.typeStart + tlc.typeDur).toFixed(3)} + 0.25) {
      var n = Math.min(prompt.length - 2, Math.floor((t - ${tlc.typeStart}) / ${tlc.typeDur.toFixed(3)} * (prompt.length - 2)));
      out.innerHTML = '<span style="color:${c.jade}">$</span> ' + esc(prompt.slice(2, 2 + n)) + '<span style="background:${c.terminalInk};opacity:.8">&nbsp;</span>';
      return;
    }
    var lo = 0, hi = snaps.length - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (snaps[mid][0] <= t) lo = mid; else hi = mid - 1; }
    out.innerHTML = esc(snaps[lo][1]).split("\\n").map(function (l) { return l.indexOf("$ ") === 0 ? '<span style="color:${c.jade}">$</span>' + l.slice(1) : l; }).join("\\n");
  };
  var clock = { t: 0 };
  paint(0);
  tl.fromTo(clock, { t: 0 }, { t: ${ctx.dur.toFixed(3)}, duration: ${ctx.dur.toFixed(3)}, ease: "none", onUpdate: function () { paint(clock.t); } }, 0);
`;
  if (hasNotes) {
    script += rise(`.${id}-t-wi`, 0.3);
    if (s.note) script += `  tl.fromTo("#${id}-note", { opacity: 0 }, { opacity: 1, duration: 0.4, ease: "power2.out" }, 0.7);\n`;
    const con = connector(`${id}-c`, [[NOTES.x, NOTES.y - 28], [NOTES.x + NOTES.w, NOTES.y - 28]], c, { nodes: [0] });
    body += `<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
    script += pop(con.nodeIds[0], 0.25) + draw(`${id}-c`, con.len, 0.3, 0.6);
  }
  return { html: doc(id, ctx, '', body, script), meta: { speed: tlc.speed, realSeconds: tlc.realSeconds, compressed: tlc.compressed } };
}

export function splitScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const boxes = { left: box16(96, 196, 832), right: box16(992, 196, 832) };
  let body = '';
  let script = '';
  const resY = boxes.left.y + boxes.left.h + 36;
  for (const side of ['left', 'right']) {
    const b = boxes[side];
    const d = s[side];
    const ev = d.claim ? ctx.evidence[d.claim] : null;
    body += `<div class="abs disp" style="left:${b.x}px;top:112px;width:${b.w}px;font-weight:650;font-size:44px;line-height:1.1">${maskedWords(`${id}-${side}-l`, d.label).html}</div>`;
    body += footageCard(`${id}-${side}`, b, d.media, ctx, { sheet: false });
    body += `<div id="${id}-${side}-res" class="abs" style="left:${b.x}px;top:${resY}px;width:${b.w}px">
  ${ev ? `<div class="disp num" style="font-weight:700;font-size:56px;line-height:1">${esc(ctx.fmt(ev))}<span style="font-family:'SR Body';font-weight:500;font-size:30px;color:${c.muted};margin-left:10px">${esc(ev.unit)}</span></div>` : ''}
  ${d.result ? `<div style="margin-top:14px;font-size:30px;line-height:1.35;color:${c.body}">${esc(d.result)}</div>` : ''}
</div>`;
    script += drop(`#${id}-${side}-card`, side === 'left' ? 0 : 0.12, 0.5);
    script += rise(`.${id}-${side}-l-wi`, side === 'left' ? 0.2 : 0.3);
    script += `  tl.fromTo("#${id}-${side}-res", { opacity: 0 }, { opacity: 1, duration: 0.4, ease: "power2.out" }, ${s.resultsAt ?? 1.4});\n`;
  }
  const win = s.winner;
  const con = connector(`${id}-c`, [[96, resY - 22], [1824, resY - 22]], c, { nodes: [0, 1], accentNode: win === 'left' ? 0 : win === 'right' ? 1 : null });
  body += `<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
  script += draw(`${id}-c`, con.len, (s.resultsAt ?? 1.4) - 0.3, 0.7) + pop(con.nodeIds[0], (s.resultsAt ?? 1.4) - 0.3) + pop(con.nodeIds[1], (s.resultsAt ?? 1.4) + 0.35);
  // Each side says its own playback speed, on its own footage.
  for (const side of ['left', 'right']) {
    const b = boxes[side];
    const label = s[side].media?.speedLabel;
    if (label) body += `<div class="abs" style="left:${b.x + 24}px;top:${b.y + b.h - 64}px"><span class="tag">${esc(label)}</span></div>`;
  }
  return doc(id, ctx, '', body, script);
}

export function metricScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const rows = (s.claims || []).map((k) => ({ k, e: ctx.evidence[k] }));
  const unit = rows[0]?.e.unit || '';
  const max = Math.max(...rows.map((r) => r.e.value), 1e-9);
  const top = rows.length > 4 ? 300 : 340;
  const pitch = rows.length > 4 ? 92 : 112;
  const barH = rows.length > 4 ? 46 : 54;
  const axisX = 620;
  const maxBar = 980;
  const t = s.text || {};
  const sub = t.sub ?? `${unit}${s.lowerIsBetter ? ' · lower is better' : s.higherIsBetter ? ' · higher is better' : ''}`;
  const bottom = top + rows.length * pitch;
  const con = connector(`${id}-c`, [[axisX, top - 30], [axisX, bottom - pitch + barH + 30]], c, { nodes: [0, 1] });
  let body = `<div class="abs disp" style="left:96px;top:104px;width:1600px;font-weight:700;font-size:64px;line-height:1.06">${maskedWords(id + '-h', s.title || t.headline || '').html}</div>
<div id="${id}-sub" class="abs" style="left:96px;top:190px;font-size:32px;color:${c.muted}">${esc(sub)}</div>
<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
  let script = rise(`.${id}-h-wi`, 0.05) + `  tl.fromTo("#${id}-sub", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 0.35);\n`;
  script += pop(con.nodeIds[0], 0.4) + draw(`${id}-c`, con.len, 0.45, 0.5) + pop(con.nodeIds[1], 0.9);
  rows.forEach((r, i) => {
    const y = top + i * pitch;
    const w = Math.max(6, (r.e.value / max) * maxBar);
    const isHl = s.highlight === r.k;
    const at = 0.8 + i * 0.15;
    const fmt = ctx.fmt(r.e);
    const dec = (fmt.split('.')[1] || '').length;
    body += `<div class="abs" style="left:96px;top:${y}px;width:${axisX - 96 - 36}px;height:${barH}px;display:flex;align-items:center;justify-content:flex-end;text-align:right;font-size:34px;line-height:1.1;color:${c.body};font-weight:${isHl ? 650 : 450}">${esc(r.e.label || r.k)}</div>
<div id="${id}-b${i}" class="abs" style="left:${axisX + 2}px;top:${y}px;width:${w.toFixed(1)}px;height:${barH}px;background:${isHl ? c.accent : c.jade};border-radius:0 8px 8px 0"></div>
<div id="${id}-v${i}" class="abs disp num" style="left:${axisX + 2 + 22}px;top:${y}px;height:${barH}px;display:flex;align-items:center;font-weight:700;font-size:42px">${esc(fmt)}</div>`;
    script += `  tl.fromTo("#${id}-b${i}", { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 1.0, ease: "expo.out" }, ${at.toFixed(2)});\n`;
    script += `  tl.fromTo("#${id}-v${i}", { x: 0 }, { x: ${w.toFixed(1)}, duration: 1.0, ease: "expo.out" }, ${at.toFixed(2)});\n`;
    script += `  (function () { var el = document.querySelector("#${id}-v${i}"); var o = { v: 0 };
    tl.fromTo(o, { v: 0 }, { v: ${r.e.value}, duration: 1.0, ease: "expo.out", onUpdate: function () { el.textContent = o.v.toFixed(${dec}); } }, ${at.toFixed(2)});
    tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2 }, ${at.toFixed(2)}); })();\n`;
  });
  const note = s.note || rows[0]?.e.method;
  if (note) {
    body += `<div id="${id}-note" class="abs" style="left:96px;top:${bottom + 8}px;width:1500px;font-size:28px;line-height:1.35;color:${c.muted}">${esc(note)}</div>`;
    script += `  tl.fromTo("#${id}-note", { opacity: 0 }, { opacity: 1, duration: 0.4 }, ${(0.9 + rows.length * 0.15).toFixed(2)});\n`;
  }
  return doc(id, ctx, '', body, script);
}

/** Listen: real samples played one after another (voices, models, mixes), each row with its waveform. */
export function listenScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const rows = ctx.samples || [];
  const n = rows.length;
  const pitch = Math.min(150, Math.floor(600 / Math.max(1, n)));
  const top = 300;
  const nodeX = 520;
  const waveX = 580;
  const waveW = 1150;
  const waveH = Math.min(110, pitch - 30);
  const quote = s.text?.sub ?? (rows[0]?.text ? `“${rows[0].text}”` : '');
  let body = `<div class="abs disp" style="left:96px;top:104px;width:1600px;font-weight:700;font-size:64px;line-height:1.06">${maskedWords(id + '-h', s.title || s.text?.headline || '').html}</div>
${quote ? `<div id="${id}-q" class="abs" style="left:96px;top:192px;width:1500px;font-size:32px;line-height:1.35;color:${c.muted}">${esc(quote)}</div>` : ''}`;
  const pts = rows.map((_, i) => [nodeX, top + i * pitch + waveH / 2]);
  const con = n > 1 ? connector(`${id}-c`, pts, c, { nodes: pts.map((_, i) => i) }) : null;
  if (con) body += `<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
  let script = rise(`.${id}-h-wi`, 0.05) + (quote ? `  tl.fromTo("#${id}-q", { opacity: 0 }, { opacity: 1, duration: 0.4 }, 0.35);\n` : '');
  rows.forEach((r, i) => {
    const y = top + i * pitch;
    body += `<div class="abs" style="left:96px;top:${y + waveH / 2 - 36}px;width:${nodeX - 96 - 40}px">
  <div class="disp" style="font-weight:650;font-size:44px;line-height:1.05">${esc(r.label)}</div>
  ${r.sub ? `<div style="margin-top:6px;font-size:28px;color:${c.muted}">${esc(r.sub)}</div>` : ''}
</div>
<img class="abs" src="${r.dimSrc}" style="left:${waveX}px;top:${y}px;width:${waveW}px;height:${waveH}px" alt="">
<div id="${id}-on${i}" class="abs" style="left:${waveX}px;top:${y}px;width:${waveW}px;height:${waveH}px;clip-path:inset(0 100% 0 0)"><img src="${r.onSrc}" style="width:${waveW}px;height:${waveH}px;display:block" alt=""></div>`;
    script += `  tl.fromTo("#${id}-on${i}", { clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)", duration: ${r.duration.toFixed(3)}, ease: "none" }, ${r.start.toFixed(3)});\n`;
    if (con) script += pop(con.nodeIds[i], Math.max(0.2, r.start - 0.25));
  });
  if (con) script += draw(`${id}-c`, con.len, Math.max(0.2, (rows[0]?.start || 1) - 0.25), Math.max(0.4, (rows.at(-1)?.start || 1) - (rows[0]?.start || 0)));
  return doc(id, ctx, '', body, script);
}

export function takeawayScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const lines = s.lines || ctx.episode.takeaway || [];
  const box = { x: 160, y: 120, w: 1600, h: 700 };
  const top = box.y + 190;
  const pitch = lines.length > 2 ? 150 : 190;
  const iconX = box.x + 96;
  let body = `<div id="${id}-sheet" class="sheet" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px"></div>
<div id="${id}-card" class="card" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px"></div>
<div class="abs kicker" style="left:${box.x + 80}px;top:${box.y + 72}px">${esc(s.text?.kicker || 'The takeaway')}</div>`;
  const pts = lines.map((_, i) => [iconX, top + i * pitch + 30]);
  const con = pts.length > 1 ? connector(`${id}-c`, pts, c, { nodes: pts.map((_, i) => i) }) : null;
  if (con) body += `<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
  let script = drop(`#${id}-card`, 0, 0.5) + part(`#${id}-sheet`, 0.1);
  lines.forEach((l, i) => {
    const y = top + i * pitch;
    const at = ctx.lineTimes?.[i] ?? 0.4 + i * 1.2;
    body += `<div id="${id}-i${i}" class="abs" style="left:${iconX - 30}px;top:${y}px;width:60px;height:60px;border-radius:30px;background:${c.jade};display:flex;align-items:center;justify-content:center">
  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="${c.card}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.2 4.2L19 7"/></svg></div>
<div class="abs disp" style="left:${iconX + 70}px;top:${y - 2}px;width:${box.w - (iconX - box.x) - 170}px;font-weight:600;font-size:${lines.length > 2 ? 46 : 52}px;line-height:1.14">${maskedWords(`${id}-l${i}`, l).html}</div>`;
    script += pop(`#${id}-i${i}`, at) + rise(`.${id}-l${i}-wi`, at + 0.08, 0.03);
  });
  if (con) {
    // the line grows from the first item to the last as each one is said
    const first = ctx.lineTimes?.[0] ?? 0.4;
    const lastAt = ctx.lineTimes?.[lines.length - 1] ?? 0.4 + (lines.length - 1) * 1.2;
    script += draw(`${id}-c`, con.len, first + 0.2, Math.max(0.4, lastAt - first));
  }
  return doc(id, ctx, '', body, script);
}

export function outroScene(s, ctx) {
  const c = ctx.brand.colors;
  const id = s.id;
  const o = ctx.brand.outro || {};
  const lw = 620;
  const lg = logoMarkup(id, ctx.logo, lw);
  const x = 192;
  const cta = s.text?.cta || ctx.episode.cta?.line || '';
  const url = s.text?.url || ctx.episode.cta?.url || ctx.brand.url;
  const con = connector(`${id}-c`, [[x - 56, 270], [x - 56, 790]], c, { nodes: [0, 1], accentNode: 1 });
  const body = `<div class="abs" style="left:${x}px;top:${270 - lg.h / 2}px">${lg.svg}</div>
<div class="abs disp" style="left:${x}px;top:390px;width:820px;font-weight:700;font-size:72px;line-height:1.06">${maskedWords(id + '-h', s.text?.headline || o.headline || ctx.brand.promise).html}</div>
<div id="${id}-sub" class="abs" style="left:${x}px;top:${o.sub ? 480 : 470}px;font-size:40px;color:${c.muted}">${esc(s.text?.sub ?? o.sub ?? '')}</div>
${cta ? `<div id="${id}-cta" class="abs" style="left:${x}px;top:640px;width:760px;font-size:36px;line-height:1.35;color:${c.body}">${esc(cta)}</div>` : ''}
<div id="${id}-url" class="abs disp" style="left:${x}px;top:${cta ? 760 : 700}px;font-weight:650;font-size:46px">${maskedWords(id + '-u', url, url).html}</div>
<svg class="svg" viewBox="0 0 ${W} ${H}">${con.svg}</svg>`;
  // The right half stays calm: YouTube's end-screen elements go there.
  let script = logoScript(id, ctx.logo, 0.05, { fast: true });
  script += pop(con.nodeIds[0], 0.1) + draw(`${id}-c`, con.len, 0.2, 1.2);
  script += rise(`.${id}-h-wi`, 0.55) + `  tl.fromTo("#${id}-sub", { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0.95);\n`;
  if (cta) script += `  tl.fromTo("#${id}-cta", { opacity: 0 }, { opacity: 1, duration: 0.5 }, 1.2);\n`;
  script += rise(`.${id}-u-wi`, 1.35) + `  tl.fromTo(".${id}-u-bar", { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, duration: 0.5, ease: "expo.out" }, 1.6);\n` + pop(con.nodeIds[1], 1.4);
  return doc(id, ctx, '', body, script);
}

/** Burned-in captions: one composition, one timed group at a time, the script's own spelling. */
export function captionsScene(groups, ctx) {
  const c = ctx.brand.colors;
  const id = 'captions';
  const body = groups
    .map((g, i) => {
      const d = Math.max(0.3, g.end - g.start);
      return `<div id="cap-${i}" class="clip abs" data-start="${g.start.toFixed(3)}" data-duration="${d.toFixed(3)}" style="left:0;right:0;bottom:40px;text-align:center"><span id="cap-${i}-t" class="cap">${esc(g.text)}</span></div>`;
    })
    .join('\n');
  const css = `.cap{display:inline-block;font-family:'SR Body',sans-serif;font-weight:600;font-size:40px;line-height:1.2;color:${c.ink};background:${c.card};border-radius:14px;padding:12px 26px;box-shadow:0 1px 2px rgba(15,81,68,.16),0 10px 24px -12px rgba(15,81,68,.35)}`;
  const script = groups.map((g, i) => `  tl.fromTo("#cap-${i}-t", { opacity: 0 }, { opacity: 1, duration: 0.1, ease: "power1.out" }, ${g.start.toFixed(3)});\n`).join('');
  return doc(id, ctx, css, body, script);
}

export const RENDERERS = {
  hook: hookScene,
  sting: stingScene,
  title: titleScene,
  footage: footageScene,
  terminal: terminalScene,
  split: splitScene,
  metric: metricScene,
  listen: listenScene,
  takeaway: takeawayScene,
  outro: outroScene,
};

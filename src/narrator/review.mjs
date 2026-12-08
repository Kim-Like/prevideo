// The narrator's rubric review. Three reviewer modes:
//   agent  – writes review/request.md for the calling agent (the Claude Code session that drives the tool);
//            the agent answers with review/verdict.json. Default: the agent already holds the context.
//   claude – runs `claude -p` with the request on stdin (PREVIDEO_REVIEW_MODEL, default claude-sonnet-5-5).
//   none   – no rubric review: drafts render, final renders are refused.
// A verdict is bound to the episode's editorial hash: change a line of narration and the verdict is void.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editorialHash, evidenceById } from '../episode.mjs';
import { run, writeJson, readJson } from '../util.mjs';

export const DIMENSIONS = {
  viewer_fit: 'Is every scene written for the named viewer, at their level, about their question?',
  promise: 'Does the hook state the viewer question and what they get within its first two sentences?',
  proof: 'Is every claim shown on screen (footage, terminal, chart) rather than only said?',
  silver_lining: 'Does the viewer leave with something usable (method, number, pitfall, decision rule)? Are bad results framed as the lesson without spin?',
  honesty: 'Is every number and claim backed by the evidence list, with limits and trade-offs named? Any overstatement scores 1.',
  tone: 'Does it follow the tone brief: calm, precise, builder to builder, short spoken sentences, no hype, no filler?',
  brand: 'Brand names spelled right, one clear next step, nothing that disparages others.',
};
export const PASS_RULE = 'pass = every dimension ≥ 4 and honesty = 5';

export function verdictPath(ep) {
  return path.join(ep.dir, 'review', 'verdict.json');
}

export function buildRequest(ep, lint) {
  const evid = evidenceById(ep);
  const persona = ep.viewer?.persona ? ep.brandPack.personas?.[ep.viewer.persona] : null;
  const scenes = (ep.scenes || [])
    .map((s) => {
      const claims = [...(s.claims || []), ...(s.facts || [])].map((c) => (evid[c] ? `${c} = ${evid[c].value} ${evid[c].unit}` : `${c} (missing)`)).join('; ');
      const screen = JSON.stringify({ title: s.title, text: s.text, label: s.label, note: s.note, left: s.left && { label: s.left.label, result: s.left.result }, right: s.right && { label: s.right.label, result: s.right.result } }, (k, v) => (v === undefined ? undefined : v));
      return `### ${s.id} · ${s.type}${s.beat ? ` · beat ${s.beat}` : ''}\n- Voice: ${s.say ? `"${s.say}"` : '(none)'}\n- Screen: ${screen === '{}' ? '(template defaults)' : screen}\n- Claims: ${claims || '(none)'}`;
    })
    .join('\n\n');
  const evidence = (ep.evidence || []).map((e) => `- ${e.id}: ${e.label || ''} = ${e.value} ${e.unit}. Method: ${e.method}. Source: ${e.source}`).join('\n') || '(none)';
  const hash = editorialHash(ep);
  return `# Narrator review: ${ep.title}

You are the narrator and editor of ${ep.brandPack.name}'s video channel. Use only this request; ignore any other context you may have been given. Review this episode against the tone brief and the value contract below. Be strict: your verdict decides whether it may be rendered for publication. Judge only what is written here; never invent context.

## Return

Only a JSON object, no prose around it:

\`\`\`json
{
  "hash": "${hash}",
  "verdict": "pass | revise",
  "scores": { ${Object.keys(DIMENSIONS).map((k) => `"${k}": 1-5`).join(', ')} },
  "notes": ["what to fix, most important first, naming the scene id"],
  "rewrites": [{ "scene": "<id>", "say": "a better line, same facts, no new numbers" }]
}
\`\`\`

Rule: ${PASS_RULE}. Rewrites may never add a fact or number that is not in the evidence list.

## Rubric

${Object.entries(DIMENSIONS).map(([k, v]) => `- **${k}**: ${v}`).join('\n')}

## The brief

- Format: ${ep.formatDef.label}: ${ep.formatDef.purpose}
- Silver lining this format owes the viewer: ${ep.formatDef.silverLining}
- Viewer: ${ep.viewer?.who}${ep.viewer?.situation ? `. Situation: ${ep.viewer.situation}` : ''}${ep.viewer?.question ? `. Their question: ${ep.viewer.question}` : ''}${persona ? `\n- Persona "${ep.viewer.persona}": wants ${persona.wants}; value for them: ${persona.value}` : ''}
- Promise: ${ep.promise}
- Takeaway lines: ${(ep.takeaway || []).map((t) => `"${t}"`).join(' / ')}
- Next step (CTA): ${ep.cta?.line || '(none)'}

## Evidence (the only facts the episode may state)

${evidence}

## Script

${scenes}

## Deterministic lint (already run)

${lint.errors.length ? lint.errors.map((e) => `- ERROR ${e.where}: ${e.msg}`).join('\n') : '- no errors'}
${lint.warnings.map((w) => `- warning ${w.where}: ${w.msg}`).join('\n')}

## Tone brief

${ep.brandPack.toneText}
`;
}

export function parseVerdict(text) {
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The reviewer returned no JSON object');
  return JSON.parse(m[0]);
}

export function judge(verdict) {
  const s = verdict.scores || {};
  const missing = Object.keys(DIMENSIONS).filter((k) => typeof s[k] !== 'number');
  if (missing.length) return { pass: false, why: `scores missing: ${missing.join(', ')}` };
  const low = Object.entries(s).filter(([, v]) => v < 4).map(([k, v]) => `${k}=${v}`);
  if (s.honesty !== 5) low.push(`honesty=${s.honesty} (must be 5)`);
  if (low.length) return { pass: false, why: low.join(', ') };
  if (verdict.verdict !== 'pass') return { pass: false, why: 'the reviewer asked for a revision' };
  return { pass: true, why: 'all dimensions ≥ 4, honesty 5' };
}

/** Is there a passing verdict for exactly this editorial content? */
export function verdictStatus(ep) {
  const file = verdictPath(ep);
  if (!fs.existsSync(file)) return { ok: false, why: 'no narrator verdict yet (prevideo review <slug>)' };
  let v;
  try {
    v = readJson(file);
  } catch (e) {
    return { ok: false, why: `verdict.json does not parse: ${e.message}` };
  }
  if (v.hash !== editorialHash(ep)) return { ok: false, why: 'the script changed after the review: review it again' };
  const j = judge(v);
  return { ok: j.pass, why: j.why, verdict: v };
}

export async function review(ep, lint, { reviewer = 'agent', model } = {}) {
  const dir = path.join(ep.dir, 'review');
  fs.mkdirSync(dir, { recursive: true });
  const request = buildRequest(ep, lint);
  fs.writeFileSync(path.join(dir, 'request.md'), request);
  if (reviewer === 'none') return { mode: 'none', status: { ok: false, why: 'review skipped (--reviewer none): drafts only' } };
  if (reviewer === 'agent') {
    return { mode: 'agent', request: path.join(dir, 'request.md'), status: verdictStatus(ep) };
  }
  if (reviewer === 'claude') {
    const m = model || process.env.PREVIDEO_REVIEW_MODEL || 'claude-sonnet-5-5';
    const args = ['-p', '--model', m, '--effort', process.env.PREVIDEO_REVIEW_EFFORT || 'medium', '--tools', '', '--no-session-persistence', '--output-format', 'text'];
    // A neutral working directory keeps project instructions out of the reviewer's context.
    const res = await run('claude', args, { input: request, timeoutMs: 300_000, cwd: os.tmpdir() });
    fs.writeFileSync(path.join(dir, 'reviewer-output.txt'), res.stdout);
    const raw = parseVerdict(res.stdout);
    const v = { verdict: raw.verdict, scores: raw.scores, notes: raw.notes || [], rewrites: raw.rewrites || [] };
    v.hash = editorialHash(ep); // bound to the content the reviewer actually saw
    v.reviewer = `claude -p ${m}`;
    v.reviewedAt = new Date().toISOString();
    writeJson(verdictPath(ep), v);
    return { mode: 'claude', status: verdictStatus(ep) };
  }
  throw new Error(`Unknown reviewer "${reviewer}" (agent, claude, none)`);
}

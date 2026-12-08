// The narrator gate: numbers need evidence, the verdict is bound to the script, the pass rule holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { numbersIn, numberBacked, lintEpisode, sentences } from '../src/narrator/lint.mjs';
import { judge, parseVerdict } from '../src/narrator/review.mjs';
import { editorialHash, spokenText, loadBrand, loadFormat } from '../src/episode.mjs';

test('numbersIn finds standalone numbers, not digits inside names', () => {
  assert.deepEqual(numbersIn('It took 14.6 seconds, 3 runs, 1,200 frames.'), [14.6, 3, 1200]);
  assert.deepEqual(numbersIn('3Dkortet runs Kokoro-82M with small.en and gpt-6'), []);
  assert.deepEqual(numbersIn('Version 2.1 shipped.'), [2.1]);
  assert.deepEqual(numbersIn('The end: 7.'), [7]);
});

test('numberBacked accepts the value or a rounding of it, nothing else', () => {
  assert.ok(numberBacked(66.9, [66.94]));
  assert.ok(numberBacked(67, [66.94]));
  assert.ok(!numberBacked(70, [66.94]));
  assert.ok(!numberBacked(5, ['5']));
});

test('sentences split at end punctuation', () => {
  assert.deepEqual(sentences('One. Two? Three!'), ['One.', 'Two?', 'Three!']);
});

function episode(overrides = {}) {
  const ep = {
    slug: 'unit',
    brand: 'aisoftwarehus',
    format: 'learnings',
    title: 'Unit test episode',
    viewer: { persona: 'ai-builder', who: 'Developers', situation: 'Testing', question: 'Does it work?' },
    promise: 'Whether the lint works.',
    takeaway: ['It works.'],
    cta: { line: 'Ask in the comments.', url: 'aisoftwarehus.dk' },
    evidence: [{ id: 'runs', label: 'Runs', value: 3, unit: 'runs', method: 'Counted' }],
    scenes: [
      { id: 'hook', type: 'hook', say: 'Does the lint work on a small test?', text: { headline: 'Does the lint work?' } },
      { id: 'sting', type: 'sting' },
      { id: 'q', type: 'title', beat: 'question', say: 'We ran it 3 times.', facts: ['runs'], text: { headline: 'Three runs' } },
      { id: 'm', type: 'title', beat: 'method', say: 'Same input each time.', text: { headline: 'Same input' } },
      { id: 'r', type: 'title', beat: 'results', say: 'It passed each time.', text: { headline: 'It passed' } },
      { id: 'takeaway', type: 'takeaway', say: 'It works.' },
      { id: 'outro', type: 'outro', say: 'Ask in the comments.' },
    ],
    ...overrides,
  };
  ep.dir = '/nonexistent';
  ep.brandPack = loadBrand(ep.brand);
  ep.formatDef = loadFormat(ep.format);
  return ep;
}

test('lint: a number with evidence passes, the same number without it is an error', () => {
  const ok = lintEpisode(episode());
  assert.equal(ok.errors.filter((e) => /number/i.test(e.msg)).length, 0, JSON.stringify(ok.errors));
  const ep = episode();
  ep.scenes[2].say = 'We ran it 4 times.';
  const bad = lintEpisode(ep);
  assert.ok(bad.errors.some((e) => e.where.includes('q') && /4/.test(e.msg)), JSON.stringify(bad.errors));
  assert.equal(bad.ok, false);
});

test('lint: banned phrases are errors', () => {
  const brand = loadBrand('aisoftwarehus');
  const phrase = brand.lint.bannedPhrases[0];
  const ep = episode();
  ep.scenes[4].say = `It passed, ${phrase}.`;
  const res = lintEpisode(ep);
  assert.ok(res.errors.some((e) => e.msg.toLowerCase().includes(phrase.toLowerCase())), JSON.stringify(res.errors));
});

test('editorial hash: script, on-screen claims and footage count; layout does not', () => {
  const base = episode({ scenes: [...episode().scenes, { id: 'f', type: 'footage', say: 'Look.', media: { src: 'footage/a.mp4', start: 0 }, callout: { x: 0.5, y: 0.5, label: 'Here' }, zoom: { x: 0, y: 0, w: 0.5, h: 0.5 } }] });
  const h = editorialHash(base);
  const variant = (fn) => {
    const ep = structuredClone({ ...base, brandPack: undefined, formatDef: undefined });
    fn(ep);
    return editorialHash(ep);
  };
  assert.notEqual(variant((e) => (e.scenes[2].say = 'We ran it 3 times, twice.')), h, 'narration');
  assert.notEqual(variant((e) => (e.scenes.at(-1).callout.label = 'There')), h, 'callout label');
  assert.notEqual(variant((e) => (e.scenes.at(-1).media.src = 'footage/b.mp4')), h, 'footage source');
  assert.notEqual(variant((e) => (e.scenes.at(-1).media.start = 4)), h, 'footage offset');
  assert.notEqual(variant((e) => (e.scenes.at(-1).media.generatedBy = 'Model X')), h, 'generated-by label');
  assert.notEqual(variant((e) => (e.evidence[0].value = 4)), h, 'evidence value');
  assert.equal(variant((e) => (e.scenes.at(-1).zoom.w = 0.4)), h, 'zoom is layout');
  assert.equal(variant((e) => (e.scenes.at(-1).callout.x = 0.6)), h, 'callout position is layout');
});

test('judge: every dimension at least 4 and honesty exactly 5', () => {
  const scores = { viewer_fit: 5, promise: 5, proof: 4, silver_lining: 4, honesty: 5, tone: 5, brand: 4 };
  assert.equal(judge({ verdict: 'pass', scores }).pass, true);
  assert.equal(judge({ verdict: 'pass', scores: { ...scores, honesty: 4 } }).pass, false);
  assert.equal(judge({ verdict: 'pass', scores: { ...scores, tone: 3 } }).pass, false);
  assert.equal(judge({ verdict: 'revise', scores }).pass, false);
  const { tone, ...missing } = scores;
  assert.equal(judge({ verdict: 'pass', scores: missing }).pass, false);
});

test('parseVerdict takes the JSON object out of surrounding text', () => {
  assert.deepEqual(parseVerdict('Here you go:\n{"verdict":"pass","scores":{}}\nDone'), { verdict: 'pass', scores: {} });
  assert.throws(() => parseVerdict('no json here'));
});

test('spokenText applies the lexicon, longest key first, whole words only', () => {
  const lex = { 'AI Softwarehus': 'A I Softwarehoos', AI: 'A I', 'aisoftwarehus.dk': 'A I softwarehoos dot D K' };
  assert.equal(spokenText('AI Softwarehus builds AI. See aisoftwarehus.dk.', lex), 'A I Softwarehoos builds A I. See A I softwarehoos dot D K.');
  assert.equal(spokenText('FAIR play', lex), 'FAIR play');
});

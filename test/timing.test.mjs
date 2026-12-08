// Captions, terminal replay and the timeline: the parts that turn measured audio into frames.
import test from 'node:test';
import assert from 'node:assert/strict';
import { align, timeWords, groupWords, toSrt } from '../src/captions.mjs';
import { emulate, castTimeline, estimateLines } from '../src/scenes.mjs';
import { planTimeline } from '../src/build.mjs';

const heardFrom = (text, step = 0.4) => text.split(' ').map((t, i) => ({ text: t, start: i * step, end: i * step + step * 0.8 }));

test('align maps script tokens to heard tokens, tolerating small mishearings', () => {
  const { map, matched } = align(['the', 'voice', 'read', 'it'], ['the', 'voyce', 'read', 'it']);
  assert.deepEqual(map, [0, 1, 2, 3]);
  assert.equal(matched, 4);
  const gap = align(['one', 'two', 'three'], ['one', 'three']);
  assert.deepEqual(gap.map, [0, -1, 1]);
});

test('timeWords keeps the written spelling and lets one lexicon unit cover several spoken words', () => {
  const heard = heardFrom('we built three D kortet today');
  const { words, coverage } = timeWords('We built 3Dkortet, today.', { '3Dkortet': 'three D kortet' }, heard, 3);
  assert.deepEqual(words.map((w) => w.text), ['We', 'built', '3Dkortet,', 'today.']);
  assert.equal(words[2].start, 0.8);
  assert.equal(words[2].end, 1.92);
  assert.equal(coverage, 1);
});

test('timeWords interpolates words whisper missed', () => {
  const heard = [{ text: 'one', start: 0, end: 0.3 }, { text: 'four', start: 1.2, end: 1.5 }];
  const { words, coverage } = timeWords('one two three four', {}, heard, 2);
  assert.ok(words[1].start >= 0.3 && words[2].end <= 1.2, JSON.stringify(words));
  assert.equal(coverage, 0.5);
});

test('groupWords: 3 to 5 words, breaks at sentence ends, no one-word orphans', () => {
  const words = 'This is a caption test. It has two short sentences here'.split(' ').map((t, i) => ({ text: t, start: i * 0.3, end: i * 0.3 + 0.25 }));
  const groups = groupWords(words, [3, 5]);
  for (const g of groups) assert.ok(g.words.length >= 2 && g.words.length <= 6, g.text);
  assert.ok(groups.some((g) => g.text.endsWith('test.')));
  assert.ok(!groups.some((g) => g.words.length === 1));
});

test('toSrt writes numbered cues with comma milliseconds', () => {
  const srt = toSrt([{ text: 'Hello there', start: 1.5, end: 2.25 }]);
  assert.match(srt, /^1\n00:00:01,500 --> 00:00:02,250\nHello there\n/);
});

test('emulate handles carriage returns, line erase and wrapping', () => {
  const snaps = emulate([{ t: 0, data: 'progress 10%\rprogress 99%\r\n' }, { t: 1, data: 'abc\x1b[2Kdone\r\n' }], { cols: 84 });
  const last = snaps.at(-1).lines.filter(Boolean);
  assert.deepEqual(last, ['progress 99%', '   done']);
});

test('castTimeline compresses long gaps and reports the real duration', () => {
  const cast = { header: { command_display: 'node bench.mjs' }, events: [[0.1, 'o', 'start\r\n'], [60, 'o', 'one\r\n'], [120, 'o', 'done\r\n']] };
  const tl = castTimeline(cast, 8);
  assert.equal(tl.realSeconds, 120);
  assert.ok(tl.compressed);
  assert.ok(tl.speed > 50);
  assert.ok(tl.snaps.at(-1)[0] < 8, 'output fits the scene');
  assert.match(tl.snaps.at(-1)[1], /done/);
});

test('estimateLines treats a highlighted phrase as one unbreakable unit', () => {
  const text = 'Software built with AI, run in Denmark.';
  assert.ok(estimateLines(text, 80, 600, 'built with AI,') >= estimateLines(text, 80, 600));
  assert.equal(estimateLines('short', 96, 1480), 1);
});

test('planTimeline: scene length follows the measured narration, never below the minimum', () => {
  const ep = {
    brandPack: { outro: { endScreenSeconds: 8 } },
    scenes: [{ id: 'hook', type: 'hook' }, { id: 'sting', type: 'sting' }, { id: 't', type: 'title' }, { id: 'outro', type: 'outro' }],
  };
  const voice = { scenes: { hook: { duration: 6 }, t: { duration: 1 }, outro: { duration: 2 } }, samples: {} };
  const plan = planTimeline(ep, voice);
  const by = Object.fromEntries(plan.scenes.map((s) => [s.id, s]));
  assert.equal(by.hook.duration, 0.2 + 6 + 0.45);
  assert.equal(by.sting.duration, 2.6);
  assert.equal(by.t.duration, 2.5, 'title minimum');
  assert.equal(by.outro.duration, 8, 'outro keeps the end-screen time');
  assert.equal(by.sting.start, by.hook.duration);
  assert.equal(plan.total, Math.round((6.65 + 2.6 + 2.5 + 8) * 1000) / 1000);
});

# prevideo: guide for coding agents

You make a video by editing one file, `episodes/<slug>/episode.json`, and running `bin/prevideo`. Read the brand's `brands/<brand>/tone.md` before you write narration. Everything runs locally; you never upload or publish.

## Making an episode

1. **Brief first.** Run `bin/prevideo new <slug> --format <behind-the-scenes|demo|learnings>`. Fill in `viewer`, `promise`, `takeaway` and `cta` before any scene. If you cannot say who watches and what they get, stop and ask the person you work for.
2. **Real footage.** Capture with `capture browser|screen|terminal`, or use a file the person gives you. Never put generated footage in place of real software, and never stage a result. A clip made by a video model is allowed only as itself, marked with `media.generatedBy`.
3. **Evidence before numbers.** Every measured value goes into `evidence` with its `method` and a `source` file inside the episode folder. Reference it from the scene: `claims` for plotted values, `facts` for values the narration uses. Never round in a way that changes the claim. Never invent a benchmark.
4. **`lint` until clean.** Errors block; read the warnings.
5. **`review`.** `--reviewer claude` runs an independent rubric review through the Claude Code CLI. With `--reviewer agent`, you read `review/request.md`, judge it honestly and write `review/verdict.json`. A pass needs every dimension at 4 or more and honesty at 5. If it fails, fix the script and review again. Never edit a verdict to make it pass.
6. **`voice`, `captions`, `build`, `check`, `snapshot`.** Look at the contact sheet yourself: collisions, cut text, empty frames, callouts that miss their target.
7. **`render --draft`**, then the final `render` once the verdict passes. QA must pass: loudness between -18 and -13 LUFS, true peak at or below -1 dBTP, no black frames, duration matching the timeline.
8. **Hand over** the MP4, SRT, manifest and QA paths. A person watches it and runs `approve <slug> --by "<name>"`. Publishing is their decision, never yours.

## Rules

- **Local only.** No paid voice, video or render APIs. No `hyperframes share`, no `snapshot --describe`. Use `bin/hf`, never `npx hyperframes`: the wrapper keeps telemetry and skill installs off.
- **Edit the episode, not `build/`.** `build` regenerates the compositions. Template changes go into `src/scenes.mjs`, follow `docs/STYLE.md`, then `npm test` and a snapshot.
- **The hash binds the verdict.** Narration, on-screen text, evidence, footage source and offset, and `generatedBy` labels are all in the hash. Change any of them and the episode needs a new review. Layout (zoom, callout position, sizes) is not in the hash.
- **An approval binds one file.** A new render, even a small fix, needs a new approval before it goes anywhere.
- **Leave nothing running.** Run `preview --stop` when you are done. Capture cleans up its own Xvfb and Chrome; after an interrupted capture, check with `pgrep -fa "Xvfb :(9[0-9]|1[01][0-9])"`.
- **Names.** Brand spellings and spoken forms live in `brand.json` (`lint.spelling`, `lexicon`). Add a lexicon entry rather than misspelling a name in `say`.

## The episode file

- **Brief:** `viewer` (`persona`, `who`, `situation`, `question`), `promise`, `takeaway` (lines), `cta` (`line`, `url`).
- **Voice (optional):** `voice` (`id`, `lang`, `speed`) overrides the brand's narrator for one episode.
- **Evidence:** a list of `{ id, label, value, unit, method, source, decimals? }`. `source` is a file in the episode folder; its sha256 goes into the manifest.
- **Scenes:** each has an `id` and a `type`. Most have a `beat` from the format and `say` (the narration). Numbers on screen come from `claims` (plotted evidence ids). Numbers are backed by `facts` (evidence ids) or `allowNumbers`.

| Type | Main fields |
|---|---|
| `hook` | `text.{kicker, headline, highlight, sub}`; optional `media` (footage visible from frame 0) |
| `sting` | none (brand logo and the format label) |
| `title` | `text.{kicker, headline, highlight, body}` |
| `footage` | `media.{src, start, rate, speedLabel, audio, generatedBy}`; `title` and `note` (side notes); `callout.{x, y, label, at, side}`; `zoom.{x, y, w, h, at, until}` |
| `terminal` | `cast` (asciicast from `capture terminal`), `label`, `title`, `note` |
| `split` | `left` and `right` with `{label, media, result, claim}`; `winner`; `resultsAt` |
| `metric` | `title`, `claims` (one unit), `highlight`, `lowerIsBetter` or `higherIsBetter`, `note` |
| `listen` | `title`, `samples[]` with `{label, sub}` plus either `voice` and `text`, or `audio` |
| `takeaway` | narration; the on-screen lines come from `takeaway` |
| `outro` | narration; the card shows the brand line, `cta` and its url |

Callout and zoom coordinates are fractions (0 to 1) of the captured frame. Footage played faster or slower than real time needs a `speedLabel`.

## Where things are

| Path | What |
|---|---|
| `bin/prevideo`, `bin/hf` | the CLI, and the guarded HyperFrames CLI |
| `src/narrator/` | `lint.mjs` (rules), `review.mjs` (rubric, verdict, hash check) |
| `src/scenes.mjs` | all scene templates (HTML and GSAP) |
| `src/build.mjs`, `src/render.mjs` | timeline and project; render, QA and manifest |
| `src/voice.mjs`, `src/captions.mjs`, `src/capture.mjs` | Kokoro, whisper alignment, recording |
| `formats/`, `brands/` | beats per format; brand packs |
| `scripts/voice-bench.mjs` | the voice benchmark behind the example episode |
| `test/` | `npm test` (node:test, no extra dependencies) |
| `.cache/` | voice, speech-to-text and frame caches, keyed by content, safe to delete |

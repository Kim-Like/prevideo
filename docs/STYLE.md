# Template style: brand v1.0 in motion

The rules `src/scenes.mjs` follows. After changing a template, run `npm test`, a `snapshot` of an episode that uses the scene, and look at the contact sheet. Values come from `brands/<id>/brand.json`; nothing below hardcodes AI Softwarehus.

## Ground and surfaces

- Paper Ivory ground (`colors.ground`). Content sits on cards (`colors.card`) with the two-layer Pine-tinted shadow, the "3D layered paper" of brand v1.0.
- Sage (`colors.sage`) is for quiet fills only: letterbox, waveform before it plays, the paper sheet under a card.
- Terminal cards are the one dark surface (`colors.terminal`, `colors.terminalInk`).

## The signature: the Honey Gold connector

- Every content scene has exactly one connector in `colors.line`. It draws itself and ends in round nodes. It can join a kicker to its headline, notes to a callout, the two sides of a split, or a value to its bar.
- It never decorates. If a scene has nothing to connect, it gets a short rule under its headline.

## One accent per view

- Apricot (`colors.accent`) marks one thing per scene: the highlighted phrase in a headline, the callout ring, the winning side of a split, the highlighted bar.
- Never two accents at once. Highlights mark a phrase (`text.highlight`), never a single letter, and the marker runs through the whole phrase without gaps.

## Type

- Display: Urbanist (`SR Display`). Body: Albert Sans (`SR Body`). Mono: JetBrains Mono (`SR Mono`), for terminals and code.
- Nothing on screen is smaller than 28 px at 1080p (HyperFrames' readability floor). Terminal text is 28 px mono with a 40 px line height.
- Headlines wrap balanced (`text-wrap: balance`). Line counts are estimated with the highlighted phrase as one unbreakable unit, so rules and body text sit under the real last line.
- Hook without footage: 150 px, two lines, filling the frame. Hook beside footage: as large as fits three lines in the 600 px column (80 px down to 56 px).

## Motion

- Headlines rise word by word out of a mask. Body text, notes and sub-lines fade in place and never slide up.
- Cards drop in with a slight scale (1.035 → 1) and a fade. Connectors draw, and nodes pop at the end of the draw.
- `fromTo` tweens only, on paused timelines. Nothing depends on wall-clock time, randomness or the network (HyperFrames seeks frames out of order).
- Ease out (`expo.out`, `power2/3.out`). No bounce, no elastic.
- The hook is readable from frame 0: footage or the kicker and rule are already on screen, and the headline lands within half a second.

## Footage

- Footage cards have a 14 px frame around an exact 16:9 inside, so a 1920×1080 capture fills them with no letterbox. Other aspect ratios letterbox on Sage and are never cropped.
- Callout coordinates are fractions of the capture (`x`, `y` from 0 to 1). The ring sits on the target and its tag sits beside it (`side`: above by default), never on top of what it points at.
- Zoom is a camera move inside the card (scale up to 4×, `power3.inOut`). Its window never cuts through text; pick `x/y/w/h` from a still frame.
- Footage that plays faster or slower than real time carries a `speedLabel` tag on that footage. Lint enforces this.
- Terminal recordings replay as text. The header says the real duration and "shown faster" whenever gaps were compressed.

## Numbers and charts

- One chart, one unit. The unit and "lower/higher is better" sit in the subtitle.
- Horizontal bars from a zero baseline. The value label starts at the axis and travels with the bar's tip as it grows. Values count up with the bar.
- A single series has no legend; the title names it. The note under the chart states the method and its limits.

## Captions

- Burned-in captions are groups of 3 to 5 words in a card-coloured chip, bottom centre. They use the script's spelling, not what Whisper heard.
- Groups never overlap. A group stays on screen 0.25 s after its last word, unless the next group starts sooner.

## Outro

- Logo, the brand line, the episode's call to action and the URL with its marker.
- The right half stays empty for the YouTube end screen (`outro.endScreenSeconds`, 8 s).

## Banned here

- Generated footage in place of real software.
- Gradient text.
- Neon glows.
- Pure black or white.
- Emoji as icons.
- A second accent colour.
- Body text that slides up.
- Numbers without evidence.

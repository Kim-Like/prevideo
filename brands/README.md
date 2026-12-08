# Brand packs

A brand pack is one folder: `brands/<id>/`. Episodes name their brand in `episode.json` (`"brand": "<id>"`). `prevideo new` uses `--brand`, then `PREVIDEO_BRAND`, then the bundled `aisoftwarehus` pack.

## Make your own

Copy `brands/aisoftwarehus/` to `brands/<your-id>/`, then change:

- **`brand.json` `colors`**: the ground (page), card, ink, body and muted text, the brand colour (`jade` here), a quiet fill (`sage`), one accent, the connector line colour, and the terminal colours. The templates use one accent per scene.
- **`brand.json` `fonts`**: a display, a body and a mono face, as woff2 files inside the pack, with their licence texts next to them.
- **`brand.json` `logo`**: `horizontal` is an SVG with a `viewBox`. Put the mark's pieces as `<path>` elements inside the first `<g transform="...">` and the wordmark paths after it. `pieceOrder` sets the order in which the pieces land in the sting, and `wordmarkX` sets where the wordmark starts, in viewBox units. Use `<path>` elements only (convert shapes and text to paths). A logo without the `<g>` group still works: the sting reveals it left to right as one piece.
- **`brand.json` `voice`**: a Kokoro voice id (`bin/hf tts --list`), `lang` and `speed`. Run `bin/prevideo audition --brand <your-id>` to hear the candidates in `voice.audition`.
- **`brand.json` `outro`**: the brand line, a sub line and `endScreenSeconds`.
- **`brand.json` `personas`**: who your videos are for. Episodes pick one as `viewer.persona`.
- **`brand.json` `lint`**: banned phrases, superlatives that need evidence, required spellings, names to avoid, sentence length and speaking rate.
- **`brand.json` `lexicon`**: how the voice should say names and abbreviations ("3Dkortet" as "three D kortet"). The captions still show the written form.
- **`brand.json` `rights`**: the font and logo lines that go into every render manifest.
- **`tone.md`**: the narrator's brief: who watches, the value contract, the voice, what never to say. The review reads it for every episode, so write it as instructions.

Run `npm test`, then `bin/prevideo new test --format demo --brand <your-id>`, and look at a snapshot before you render.

## The bundled pack

`aisoftwarehus` is AI Softwarehus brand v1.0, the brand prevideo was built for. The name and logo belong to AI Softwarehus and are not covered by the code's MIT licence. Use the pack as a template, not as your brand. The fonts (Urbanist, Albert Sans, JetBrains Mono) are under the SIL Open Font License; their licence texts are in `fonts/`.

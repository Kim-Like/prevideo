# Roadmap: preview, approval and what comes next

prevideo is agent-first. An agent edits `episode.json` and runs the CLI. This page covers what a human interface should add, and why preview before rendering matters less than approval before publishing.

## What HyperFrames gives us

- **The preview is the render.** HyperFrames renders by seeking the same HTML composition frame by frame in a headless browser. HyperFrames Studio (`prevideo preview`) plays that same composition with a scrubbable timeline. What you see in Studio is what the MP4 shows, apart from video encoding.
- **Edits reload live.** Studio watches the build folder, so `prevideo build` after an edit shows up without a restart.
- **Still frames are cheap.** `prevideo snapshot` renders chosen frames and a contact sheet in seconds. That is how an agent checks a layout without rendering video.
- **Rendering takes about real time.** On a busy 16-thread CPU, a 112-second 1080p episode rendered in 103 seconds. Draft quality only changes the encoder settings, so a draft is not much faster.
- **Studio listens on localhost only.** Reach it from another machine with an SSH tunnel: `ssh -L 3002:localhost:3002 <server>`, then open `http://localhost:3002`.

## Preview before rendering, approval before publishing

A render costs a minute or two and can be repeated. What costs more is a person watching the wrong thing, or a wrong claim getting out. So the order is:

1. **The script is approved before anything is voiced.** That is the narrator gate: lint plus the rubric review. It catches claims, tone and promise while they are still text.
2. **A look before the final render.** Snapshots for the agent; Studio or a draft MP4 for a person. This catches layout problems: cut text, callouts that miss, wrong footage offsets.
3. **A person approves the exact final file.** `prevideo approve <slug> --by "<name>"` binds the MP4's sha256. Any future upload step must refuse a file without a matching approval.

## Next

- **A small review page.** One page per episode: status, the script scene by scene with the narrator's scores and notes, the evidence with links to its source files, the contact sheet, a player for the draft or final with its subtitles, and two buttons, approve and request changes. Footage upload into `footage/`, with sha256, duration and a rights field (who recorded it, may we show it). A thin layer over the same files and CLI, meant for a private network.
- **Vertical video** (9:16) for Shorts and Reels, from the same episode file.
- **More languages.** Kokoro voices exist for several languages; captions can use multilingual whisper models. Danish narration needs a TTS model that speaks Danish.
- **Video model comparisons** as a ready-made learnings template: prompt, clips labelled with `generatedBy`, and measured scores.
- **CI** for the unit tests on Node 22 and 24, and testing on macOS.

## Not planned

- **A timeline editor.** Studio already previews, and the episode file stays the source of truth. A second editor would drift from it and bypass the narrator.
- **Automatic publishing.** Upload stays a human step.

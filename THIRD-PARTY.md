# Third-party software, models and assets

prevideo's own code is MIT licensed. It builds on the following, which keep their own licences. None of the engines or model weights are included in this repository; they are installed by npm and pip, or downloaded on first use.

| Part | Version | Licence | How it arrives |
|---|---|---|---|
| [HyperFrames](https://github.com/heygen-com/hyperframes) (HeyGen) | 0.10.25 | Apache-2.0 | npm dependency |
| [GSAP](https://gsap.com) | 3.15.0 | GSAP Standard "no charge" license (gsap.com/standard-license) | npm dependency; each build copies `gsap.min.js` into its own project folder |
| [playwright-core](https://github.com/microsoft/playwright) | 1.57.0 | Apache-2.0 | npm dependency |
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) model weights | v1.0 | Apache-2.0 | downloaded by HyperFrames on first use |
| [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) | 0.6.1 | MIT | pip, in `.venv` |
| [onnxruntime](https://github.com/microsoft/onnxruntime) | 1.32 | MIT | pip, in `.venv` |
| [soundfile](https://github.com/bastibe/python-soundfile) | 0.14 | BSD-3-Clause | pip, in `.venv` |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and the `small.en` model | | MIT | built and downloaded by HyperFrames on first use |
| FFmpeg, Xvfb, Google Chrome | system | their own | installed on the system, not distributed |

## Bundled assets

| Asset | Licence |
|---|---|
| Urbanist, Albert Sans, JetBrains Mono fonts in `brands/aisoftwarehus/fonts/` | SIL Open Font License 1.1 (licence texts beside the font files) |
| AI Softwarehus name and logo in `brands/aisoftwarehus/logo/` | belong to AI Softwarehus; not covered by the MIT licence |

## Synthetic voice

Narration made with prevideo is a synthetic voice. Every render manifest says so in `rights.disclosure`. Platforms such as YouTube ask you to disclose altered or synthetic content at upload.

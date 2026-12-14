# dsh-generative

## This fork: @nerve/dsh-generative

A fork of [Aletech-Solutions/dsh-generative](https://github.com/Aletech-Solutions/dsh-generative)
(MIT) at commit `5f10c62`, published to our private registry as
`@nerve/dsh-generative` for the dsh harness version we run. What differs
from upstream:

- The package name: `@nerve/dsh-generative` in `package.json`, in the bundle
  patch and as the client module id.
- The host half reads the trusted hosts when a request is served, from
  `ctx.get('webStartup')` (the service name since dsh 0.2.3; the older
  `webRuntime` is the fallback). Upstream read `webRuntime` once when the
  plugin applies; behind a reverse proxy that preserves `Host`, every request
  then answered 403.
- `dsh.compatibility.dsh` is `0.2.3-alpha.3`.
- The state directory defaults to the harness home (`$DSH_HOME/generative`),
  not `$HOME/.dsh/generative`: a dsh service user's HOME is not writable.
- Every seed, random or typed, stays within 0 to 4294967295: the SeedVR2 upscaler node
  refuses anything larger, and upstream drew random seeds from a 48-bit range, so the
  upscale tools failed their validation nearly every time. A typed seed outside the range
  is refused by name before anything reaches ComfyUI.
- The local voice tool (Kokoro) runs the way a dsh host needs it to. `uv` is looked up under
  the service account's `~/.local/bin`, then the harness home's, then `PATH`; the voice process
  gets its own writable HOME under the state directory (`kokoro-home`: uv's cache, the Python
  environment and the model files live there); the script runs from its committed lock
  (`scripts/kokoro_tts.py.lock`, `--frozen`), its two dependencies are pinned, and the model
  files are checked against a sha256 before use. A missing `uv` is named in the job's error.
- The video UNETs can be loaded as Q4 GGUF. With `GENERATIVE_VIDEO_UNET=gguf` the host
  half rewrites the H3 video graphs to ComfyUI-GGUF's `UnetLoaderGGUF`: the int8 files
  upstream ships are 20-21 GB, the Q4 GGUF variants of the same pruned models are
  10.6-12.7 GB and fit a 16 GB card. One node pack then serves every video tool.
  Without the setting the graphs go unchanged.
- The prompt enhancer names its model. Its request carries `model`: the choice
  made on the page, else `GENERATIVE_LLM_MODEL` (or `llmModel` in
  `config.json`), else no field. `GET /generative/api/models` lists what the
  model server offers, for the selector next to Enhance.
- `tests/` covers the request fence, the state directory, the enhancer's model
  choice, the video UNET rewrite, the seed ceiling and the voice tool on fakes (`npm test`),
  and `tools/publish-verdaccio.sh` publishes with pack proofs.

Everything else is upstream's code, so upstream fixes merge as usual. In the
dsh-nerve profile the package is pinned in `infra/deploy-app.sh` and mounted
from the registry, not linked from a directory.


A generative studio page for the [dsh](https://www.npmjs.com/package/@deepseek-ai/dsh) web UI. It makes images, video with sound, music, voices and 3D models on **your own GPU**, through a ComfyUI server you run yourself. There are no cloud APIs, no credits and no uploads to anyone else.

![The Generative page with a few finished images](docs/screenshots/studio.png)

Pick a model on the left, write a prompt (or press **Enhance** to have a local LLM write it for you), drop in reference images or audio if the tool takes them, and press **Generate**. Jobs queue on ComfyUI, show live progress and land in a gallery you can filter, favourite, reuse, download or delete. Every finished file is also copied to a folder on your disk, so it survives a ComfyUI output cleanup.

## What it can make

| Tab | Tool | Model | Takes |
|---|---|---|---|
| Image | Krea 2 Turbo | Krea 2 (fp8) | prompt, optional style reference image |
| Image | Qwen-Image 2.1 | Qwen-Image 2.1 (int8) | prompt, or 1–2 images to edit; optional LoRA |
| Image | Upscale image | SeedVR2 3B (GGUF) | one image |
| Image | Remove background | BiRefNet | one image |
| Video | Text to video | MiniMax H3 FastH3 (8 steps) | prompt; video comes **with audio** |
| Video | Image to video | FastH3 or H3 FL2VA (int8) | first frame (+ optional last frame) |
| Video | Reference to video | H3 Ref2VA (GGUF Q4_K + 4-step LoRA) | 1–2 character references |
| Video | Upscale video | SeedVR2 3B (GGUF) | one video |
| Audio | Music | ACE-Step 1.5 turbo | style tags + optional lyrics, BPM, key, language |
| Audio | Kokoro voice | Kokoro-82M (runs on the dsh machine's CPU, no GPU) | text |
| Audio | Voice clone | Qwen3-TTS | text + a voice sample |
| Audio | Drama 3 | Fish Drama 3 (int8) | acted dialogue, optional voice sample |
| 3D | Text to 3D | Z-Image Turbo → TripoSplat | prompt; GLB mesh + splat + turntable |
| 3D | Image to 3D | TripoSplat | one image |

You only need the models for the tools you use. A tool whose models are missing fails with ComfyUI's own error on its card; the others keep working.

<table>
<tr>
<td><img src="docs/screenshots/viewer.png" alt="A finished 3D result open in the viewer with its files and follow-up tools"></td>
<td><img src="docs/screenshots/audio.png" alt="The Audio tab with the music tool and finished songs"></td>
</tr>
<tr>
<td align="center">Open a result to see its files and settings, then send it to the next tool</td>
<td align="center">Music, voices and dialogue in the Audio tab</td>
</tr>
</table>

![Jobs in the queue with live progress from ComfyUI](docs/screenshots/progress.png)
*Jobs show their queue position, then each ComfyUI step live, with time left.*

## Requirements

- **dsh** 0.2.0-rc.2 or newer with the `web` profile, on **Node 22+**.
- **A ComfyUI server** (0.48 or newer) on a machine with an NVIDIA GPU. It can be the same machine as dsh or another one on your network. Everything here was tested on an RTX 5060 Ti 16 GB with 64 GB of RAM:
  - images, music, upscaling and 3D are comfortable on 12–16 GB of VRAM;
  - the H3 video tools need 16 GB of VRAM and about 32 GB of system RAM;
  - Drama 3 needs about 48 GB of system RAM (the plugin frees ComfyUI's memory before it runs).
- Optional: **[uv](https://docs.astral.sh/uv/)** on the dsh machine, for the Kokoro voice tool (it downloads its ~340 MB model on first use).
- Optional: an **OpenAI-compatible LLM server** (llama.cpp's `llama-server` is ideal) for the **Enhance** button. Use a vision model if you want it to look at your reference images.

## 1. Install the plugin

```sh
git clone https://github.com/Aletech-Solutions/dsh-generative.git
dsh plugin --profile web add link:$PWD/dsh-generative
```

Restart `dsh web`. **Generative** shows up in the sidebar, below Automation tasks.

## 2. Point it at your servers

Create `~/.dsh/generative/config.json`:

```json
{
  "comfyUrl": "http://192.168.1.50:8188",
  "llmUrl": "http://127.0.0.1:8080/v1",
  "outDir": "~/Pictures/generative"
}
```

| Setting | Environment variable | Default | What it is |
|---|---|---|---|
| `comfyUrl` | `COMFY_URL` | `http://127.0.0.1:8188` | Your ComfyUI server |
| `llmUrl` | `GENERATIVE_LLM_URL` | `http://127.0.0.1:8080/v1` | LLM used by Enhance (`/chat/completions`) |
| `llmModel` | `GENERATIVE_LLM_MODEL` | *(empty: the server's own model)* | Model Enhance asks for; the selector next to Enhance overrides it per request |
| `videoUnet` | `GENERATIVE_VIDEO_UNET` | *(empty: upstream's loaders)* | `gguf` loads the video UNETs as Q4 GGUF through ComfyUI-GGUF (a 16 GB card) |
| `outDir` | `GENERATIVE_OUT_DIR` | `~/.dsh/generative/outputs` | Where finished files are copied, one folder per day |
| `skillsDir` | `GENERATIVE_SKILLS_DIR` | *(empty: use the bundled workflows)* | Advanced: read `<skill>/workflows/*.api.json` from your own folder instead |
| | `GENERATIVE_STATE_DIR` | `~/.dsh/generative` | Job list, uploads and this config file |

Environment variables win over the file. Restart dsh after a change. The status chip at the top of the page turns green with your GPU's name and VRAM when ComfyUI answers.

## 3. Set up your own ComfyUI server

Skip the parts you already have. The commands are for Linux; on Windows, the [ComfyUI portable build](https://github.com/comfyanonymous/ComfyUI/releases) covers steps 3.1 and 3.2.

### 3.1 Install ComfyUI

```sh
git clone https://github.com/comfyanonymous/ComfyUI.git
cd ComfyUI
python3 -m venv .venv && source .venv/bin/activate
# Pick the PyTorch build for your CUDA from https://pytorch.org/get-started/locally/
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128
pip install -r requirements.txt
```

### 3.2 Start it so dsh can reach it

```sh
python main.py --listen 0.0.0.0 --port 8188 --enable-manager
```

- `--listen 0.0.0.0` lets other machines on your network connect. If ComfyUI runs on the same machine as dsh, leave it out and keep the default `127.0.0.1`.
- `--enable-manager` turns on ComfyUI-Manager, which installs node packs and models from the UI.
- **ComfyUI has no login.** Anyone who can reach port 8188 can run jobs and read your outputs. Only open it to a network you trust: firewall it to your dsh machine's IP, or keep it on a VPN like Tailscale. Never forward it to the internet.

Check it from the dsh machine:

```sh
curl http://<comfy-host>:8188/system_stats
```

To start it at boot, wrap that command in a systemd service (Linux) or a scheduled task (Windows).

### 3.3 Install the custom node packs

Most nodes ship with ComfyUI. Four tools need an extra pack. Install them from **Manager → Custom Nodes Manager**, or clone them into `ComfyUI/custom_nodes/` and run `pip install -r requirements.txt` inside each one:

| Pack | Needed for |
|---|---|
| [kijai/ComfyUI-KJNodes](https://github.com/kijai/ComfyUI-KJNodes) | Reference to video (GGUF loader) |
| [numz/ComfyUI-SeedVR2_VideoUpscaler](https://github.com/numz/ComfyUI-SeedVR2_VideoUpscaler) | Upscale image, Upscale video |
| [1038lab/ComfyUI-QwenTTS](https://github.com/1038lab/ComfyUI-QwenTTS) | Voice clone (downloads its own weights on first run) |
| [PedroMarinhoDev/ComfyUI-Drama3](https://github.com/PedroMarinhoDev/ComfyUI-Drama3) | Drama 3 |

Restart ComfyUI after installing.

### 3.4 Download the models

Put each file in the folder shown, under `ComfyUI/models/`. The quickest way to find a download is to open the matching workflow from this repo's `workflows/` folder in ComfyUI (drag the `.api.json` onto the canvas): ComfyUI lists what's missing, and **Manager → Model Manager** or the official templates can fetch most of them. Sizes are what's on disk.

**Krea 2 Turbo** (`workflows/krea2/`)
| Folder | File | Size |
|---|---|---|
| `diffusion_models` | `krea2_turbo_fp8_scaled.safetensors` | 13 GB |
| `diffusion_models` | `krea2_turbo_int8_convrot.safetensors` (style reference only) | 13 GB |
| `text_encoders` | `qwen3vl_4b_fp8_scaled.safetensors` | 4.9 GB |
| `vae` | `qwen_image_vae.safetensors` | 243 MB |
| `loras` | `krea2_style_reference.safetensors` (style reference only) | 436 MB |

**Qwen-Image 2.1** (`workflows/qwen-image/`)
| Folder | File | Size |
|---|---|---|
| `diffusion_models` | `qwen_image_2.1_int8_convrot.safetensors` | 6.8 GB |
| `text_encoders` | `qwen3vl_8b_int8_convrot.safetensors` | 8.8 GB |
| `vae` | `qwen_image_2.1_vae_bf16.safetensors` | 645 MB |
| `loras` | optional: `qwen-image-2.1-consistency.safetensors` and any other LoRA named in `lib/tools.js` (`QWEN_LORAS`) | |

**FLUX.2 [dev]** (`workflows/flux2/`)
| Folder | File | Size |
|---|---|---|
| `diffusion_models` | `flux2_dev_fp8mixed.safetensors` | 33 GB |
| `text_encoders` | `mistral_3_small_flux2_fp8.safetensors` (the bf16 file is 33 GB; fp4 needs Blackwell) | 17 GB |
| `vae` | `flux2-vae.safetensors` | 321 MB |
| `loras` | `Flux_2-Turbo-LoRA_comfyui.safetensors` (Turbo pass only) | 2.6 GB |

**Ideogram 4** (`workflows/ideogram4/`)
| Folder | File | Size |
|---|---|---|
| `diffusion_models` | `ideogram4_int8_convrot.safetensors` | 8.9 GB |
| `diffusion_models` | `ideogram4_unconditional_int8_convrot.safetensors` (the CFG pass) | 8.9 GB |
| `text_encoders` | `qwen3vl_8b_fp8_scaled.safetensors` | 9.9 GB |
| `vae` | `flux2-vae.safetensors` (shared with FLUX.2) | 321 MB |

**Upscale image / video** (`workflows/seedvr2-upscale/`)
| Folder | File | Size |
|---|---|---|
| `SEEDVR2` | `seedvr2_ema_3b-Q4_K_M.gguf` | 1.9 GB |
| `SEEDVR2` | `ema_vae_fp16.safetensors` | 479 MB |

**Remove background** (`workflows/remove-background/`, also used by 3D)
| Folder | File | Size |
|---|---|---|
| `background_removal` | `birefnet.safetensors` | 424 MB |

**Video: MiniMax H3** (`workflows/minimax-h3-video/`)
| Folder | File | Size | Used by |
|---|---|---|---|
| `text_encoders` | `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | 15 GB | all H3 tools |
| `vae` | `minimax_h3_video_vae_fp16.safetensors` | 4.9 GB | all H3 tools |
| `vae` | `minimax_h3_audio_vae_fp32.safetensors` | 578 MB | all H3 tools |
| `diffusion_models` | `fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors` | 21 GB | Text to video, Image to video (Fast) |
| `diffusion_models` | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | 20 GB | Image to video (Quality) |
| `unet` | `minimax_h3_ref2va_pruned-Q4_K.gguf` | 11 GB | Reference to video |
| `loras` | `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors` | 1.9 GB | Reference to video |

**Music: ACE-Step 1.5** (`workflows/ace-step/`)
| Folder | File | Size |
|---|---|---|
| `checkpoints` | `ace_step_1.5_turbo_aio.safetensors` | 9.4 GB |

**Drama 3** (`workflows/drama3-tts/`)
| Folder | File | Size |
|---|---|---|
| `diffusion_models` | `drama3_int8experts_bf16.safetensors` | 37 GB |
| `vae` | `drama3_codec.safetensors` | 1.5 GB |
| `asr` | `qwen3_asr_0.6b_bf16.safetensors` (only to transcribe a voice sample) | 1.5 GB |

**3D: TripoSplat** (`workflows/triposplat-3d/`)
| Folder | File | Size | Used by |
|---|---|---|---|
| `diffusion_models` | `triposplat_fp16.safetensors` | 707 MB | both |
| `vae` | `triposplat_vae_decoder_fp16.safetensors` | 550 MB | both |
| `vae` | `flux2-vae.safetensors` | 321 MB | both |
| `clip_vision` | `dino_v3_vit_h.safetensors` | 1.6 GB | both |
| `diffusion_models` | `z_image_turbo_bf16.safetensors` | 12 GB | Text to 3D |
| `text_encoders` | `qwen_3_4b.safetensors` | 7.5 GB | Text to 3D |
| `vae` | `ae.safetensors` | 320 MB | Text to 3D |

Using different files (a GGUF instead of fp8, a smaller text encoder)? Load the workflow in ComfyUI, swap the loader's file, export it again with **Workflow → Export (API)** over the same file name, and keep the node ids. The plugin sets inputs by node id.

### 3.5 Test it

Open **Generative** in dsh, pick **Krea 2 Turbo**, type a prompt and press **Generate**. The card shows the queue position, then each ComfyUI node as it runs, then the image. If it fails, the card shows ComfyUI's error, usually a missing model or node pack with its name.

## 4. Optional: Enhance with a local LLM

Enhance turns a rough idea into the prompt format each tool wants: the block format for H3 video, an edit instruction for Qwen with references, tags plus lyrics for ACE-Step, and stage cues for Drama 3. Any OpenAI-compatible server works. With llama.cpp and a vision model:

```sh
llama-server -m Qwen3-VL-8B-Instruct-Q4_K_M.gguf --mmproj mmproj-Qwen3-VL-8B-Instruct-f16.gguf \
  --host 0.0.0.0 --port 8080 -c 16384 -ngl 99
```

Then set `llmUrl` to `http://<host>:8080/v1`. Without a server, Enhance shows "Prompt helper unavailable" and everything else works as normal. If the LLM's answer for H3 comes back in the wrong shape, the plugin rebuilds the block format itself rather than send a broken prompt.

## How it works

```
browser (dsh web)                dsh host process                    your GPU machine
┌──────────────────┐   /generative/api/*   ┌──────────────────┐   HTTP + WebSocket  ┌──────────┐
│ lib/client.js    │ ───────────────────▶ │ lib/index.js     │ ─────────────────▶ │ ComfyUI  │
│ Generative page  │ ◀─────────────────── │ jobs, uploads,   │ ◀───────────────── │ :8188    │
└──────────────────┘   live job updates   │ copies outputs   │   progress, files   └──────────┘
                                          │ lib/tools.js     │ ─ /chat/completions ▶ llama.cpp (Enhance)
                                          │ lib/prompting.js │ ─ uv run ──────────▶ Kokoro (local CPU)
                                          └──────────────────┘
```

| File | Role |
|---|---|
| `lib/index.js` | Host half. Routes under `/generative/api` (catalog, status, jobs, run, upload, cancel, delete, favourite, enhance) and `/generative/file`. Loads a workflow, sets its inputs, uploads reference files to ComfyUI, queues it, follows progress over ComfyUI's WebSocket (with a `/queue` + `/history` check for missed events) and copies the outputs. Jobs are kept in `jobs.json` (last 600). |
| `lib/tools.js` | The 14 tools: form fields for the page, and a `build()` that picks a workflow and lists the node inputs to set. |
| `lib/prompting.js` | Enhance: reads what you gave it (references, quoted dialogue, lyrics, language) and asks the LLM for the right format per tool. |
| `lib/client.js` | The page itself, plain `React.createElement`, no build step. |
| `workflows/` | ComfyUI API workflows, one folder per tool family. |
| `scripts/kokoro_tts.py` | Kokoro-82M ONNX text to speech, run with `uv run --script`. |
| `cordis.patch.yml` | Mounts the host half into dsh. |

The routes only answer requests from loopback hosts and the same origin, like dsh's own media preview, so other machines on your network can't drive your GPU through dsh.

## Troubleshooting

- **"ComfyUI offline" chip**: hover it to see the URL it's trying. Run `curl <comfyUrl>/system_stats` from the dsh machine. If that fails, check `--listen` and your firewall.
- **"Value not in list" or "missing node type" on a card**: a model file or node pack from section 3 is missing. The error names it.
- **Out of memory on video**: close other GPU apps and try a shorter duration or a smaller aspect ratio. H3 needs the full 16 GB.
- **Kokoro fails**: install `uv`, then check it can reach GitHub once to download the model.
- **A tool stopped working after you edited a workflow**: the node ids changed. Put them back or update `build()` in `lib/tools.js`.

## License

MIT. The models keep their own licenses; check each one before using its outputs commercially.

/**
 * Tool catalog for the Generative page.
 *
 * Each tool is pure data for the browser (label, blurb, refs, fields) plus a
 * host-only `build(input)` that picks one of the API workflows bundled in
 * workflows/<skill>/ (or <skillsDir>/<skill>/workflows when configured) and
 * lists the node inputs to set. Node ids are the ones those API files ship
 * with: if you re-export a workflow, keep its node ids or update this file.
 */

const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9']

/** ~1 MP sizes on a 32 px grid for the image models. */
const IMAGE_SIZE = {
  '1:1': [1024, 1024],
  '16:9': [1344, 768],
  '9:16': [768, 1344],
  '4:3': [1152, 896],
  '3:4': [896, 1152],
  '3:2': [1216, 832],
  '2:3': [832, 1216],
  '21:9': [1536, 640],
}

/** ResolutionSelector option strings on the box (H3 graphs). */
const H3_ASPECT = {
  '1:1': '1:1 (Square)',
  '2:3': '2:3 (Portrait Photo)',
  '3:2': '3:2 (Photo)',
  '3:4': '3:4 (Portrait Standard)',
  '4:3': '4:3 (Standard)',
  '9:16': '9:16 (Portrait Widescreen)',
  '16:9': '16:9 (Widescreen)',
  '21:9': '21:9 (Ultrawide)',
}

const STYLES = {
  none: '',
  cinematic: 'cinematic film still, anamorphic lens, dramatic lighting, rich colour grade, shallow depth of field',
  photoreal: 'photorealistic, natural light, 35mm photograph, high detail, realistic skin and materials',
  anime: 'anime style, clean cel shading, crisp line art, vibrant colours, detailed background',
  render3d: 'stylised 3D render, soft global illumination, subsurface scattering, octane look',
  pixel: 'pixel art, limited palette, crisp pixels, retro game sprite style',
  watercolor: 'watercolor painting, soft washes, paper texture, loose brush strokes',
  comic: 'comic book illustration, bold ink lines, halftone shading, dynamic composition',
  noir: 'film noir, black and white, hard shadows, venetian blind light, moody',
}

const STYLE_OPTIONS = [
  ['none', 'None'], ['cinematic', 'Cinematic'], ['photoreal', 'Photoreal'], ['anime', 'Anime'],
  ['render3d', '3D render'], ['pixel', 'Pixel art'], ['watercolor', 'Watercolor'], ['comic', 'Comic'], ['noir', 'Noir'],
]

const KOKORO_VOICES = [
  ['af_heart', 'Heart · US ♀ ★'], ['af_bella', 'Bella · US ♀ ★'], ['af_nicole', 'Nicole · US ♀ (whisper)'],
  ['am_michael', 'Michael · US ♂'], ['am_fenrir', 'Fenrir · US ♂'], ['am_puck', 'Puck · US ♂'],
  ['bf_emma', 'Emma · UK ♀'], ['bm_george', 'George · UK ♂'], ['bm_fable', 'Fable · UK ♂'],
  ['pf_dora', 'Dora · PT-BR ♀'], ['pm_alex', 'Alex · PT-BR ♂'],
  ['ef_dora', 'Dora · ES ♀'], ['ff_siwis', 'Siwis · FR ♀'], ['if_sara', 'Sara · IT ♀'],
  ['jf_alpha', 'Alpha · JA ♀'], ['zf_xiaobei', 'Xiaobei · ZH ♀'], ['hf_alpha', 'Alpha · HI ♀'],
]

const KEYS = ['C major', 'C minor', 'D major', 'D minor', 'E major', 'E minor', 'F major', 'F minor',
  'G major', 'G minor', 'A major', 'A minor', 'B major', 'B minor', 'F# minor', 'Bb major', 'Eb major']

const LANGS = [['en', 'English'], ['pt', 'Portuguese'], ['es', 'Spanish'], ['fr', 'French'], ['it', 'Italian'],
  ['de', 'German'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']]

/** Qwen3-TTS language options on the box (AILab_Qwen3TTSVoiceClone_Advanced). */
const CLONE_LANGS = ['Auto', 'English', 'Portuguese', 'Spanish', 'French', 'Italian', 'German', 'Japanese', 'Korean', 'Chinese', 'Russian']
const LANG_CODES = { English: 'en', Portuguese: 'pt', Spanish: 'es', French: 'fr', Italian: 'it', German: 'de', Japanese: 'ja', Korean: 'ko', Chinese: 'zh', Russian: 'ru' }

/** Drama 3 reads a trailing `[language: xx]` on a line as a hint and does not speak it. */
// Ideogram 4 reads a JSON caption, and the per-field kind decides whether text renders: one brief
// spread over background + element became a full-canvas block of jumbled letters on 2 of 6 seeds
// (measured 2026-12-14, ComfyUI 0.48.0). A one-sentence description with a text element and a
// separate object rendered a readable headline on 5 of 6 seeds. Fields below are the ones
// ComfyUI's "Build JSON Prompt (Ideogram)" node treats as mandatory.
const IDEOGRAM_MEDIUM = [
  [/(^|[^a-z])3d( |$|[-_])/i, '3d_render'], [/photo|realistic|realism|camera/i, 'photograph'],
  [/illustrat|drawing|sketch|cartoon|comic|poster|print/i, 'illustration'], [/paint|watercol|oil/i, 'painting'],
  [/vector|logo|icon|layout|graphic design/i, 'graphic_design'],
]
const IDEOGRAM_AESTHETICS = [
  [/warm|cozy|nostalgic|vintage|retro/i, 'warm, nostalgic'], [/moody|dark|noir|dramatic/i, 'moody, dramatic'],
  [/minimal|clean|simple/i, 'minimal, clean'], [/vibrant|bold|colourful|colorful/i, 'vibrant, bold'],
  [/soft|gentle|pastel|dreamy/i, 'soft, gentle'],
]
const IDEOGRAM_LIGHTING = [
  [/golden hour|sunset|sunrise/i, 'golden hour'], [/studio/i, 'studio lighting'], [/neon|night/i, 'neon night light'],
  [/overcast|diffuse|soft light/i, 'diffuse daylight'], [/dramatic|rim light|hard light/i, 'dramatic directional light'],
]
const pick = (rules, text) => rules.find(([re]) => re.test(text))?.[1]

/**
 * A sentence prompt as the JSON caption Ideogram 4 reads: one scene sentence, the words to
 * typeset as text elements, then the treatment. Quoted words are typeset; unquoted ALL-CAPS
 * words only when the prompt asks for text, so a poster headline is not lost.
 */
export function ideogramCaption(prompt, styleSuffix = '') {
  const text = String(prompt ?? '').trim()
  const quoted = [...text.matchAll(/"([^"]{1,120})"/g)].map((m) => m[1].trim())
  const wantsText = /\b(text|words?|type|headline|title|caption|lettering|logo|slogan|sign|banner|label)\b/i.test(text)
  const caps = wantsText
    ? [...text.matchAll(/(?<![A-Za-z0-9])([A-Z0-9][A-Z0-9 '&.-]{1,40})(?![A-Za-z0-9])/g)].map((m) => m[1].trim())
    : []
  const typeset = [...new Set([...quoted, ...caps])].filter((v) => v.length > 1)
  const scene = text.replace(/"[^"]*"/g, ' ').replace(/\s{2,}/g, ' ').trim()
  const treatment = [text, styleSuffix].filter(Boolean).join(', ')
  const elements = typeset.map((value) => ({
    type: 'text', text: value,
    desc: `The exact words "${value}", set as the picture's headline in a typeface that suits the scene.`,
  }))
  // One scene object, never a copy of the brief: a repeated sentence turns into letters everywhere.
  if (scene) elements.push({ type: 'obj', desc: scene })
  return JSON.stringify({
    high_level_description: text,
    style_description: {
      aesthetics: pick(IDEOGRAM_AESTHETICS, treatment) ?? 'rich, atmospheric',
      lighting: pick(IDEOGRAM_LIGHTING, treatment) ?? 'natural light',
      medium: pick(IDEOGRAM_MEDIUM, treatment) ?? 'illustration',
    },
    compositional_deconstruction: { background: scene || text, elements },
  })
}

function withLanguageHint(text, language) {
  const code = LANG_CODES[language]
  if (code === undefined) return text
  return String(text).split('\n').map((line) => (line.trim() === '' || /\[language:/i.test(line) ? line : `${line} [language: ${code}]`)).join('\n')
}

const QWEN_LORAS = {
  none: null,
  consistency: { file: 'qwen-image-2.1-consistency.safetensors', strength: 1.0, trigger: '' },
  anything2real: {
    file: 'qwen-image-2.1-anything2real-characters.safetensors',
    strength: 0.7,
    trigger: 'photorealistic, transform the image to realistic photograph',
  },
  alpacas: { file: 'qwen-image-2.1-theseAlpacas-nsfw-v2.safetensors', strength: 0.8, trigger: 'nsfw' },
}

const f = {
  aspect: (def = '1:1') => ({ key: 'aspect', type: 'aspect', label: 'Aspect', options: ASPECTS, default: def }),
  count: () => ({ key: 'count', type: 'segment', label: 'Count', options: [[1, '1'], [2, '2'], [3, '3'], [4, '4']], default: 1 }),
  style: () => ({ key: 'style', type: 'select', label: 'Style', options: STYLE_OPTIONS, default: 'none' }),
  duration: (min, max, def) => ({ key: 'duration', type: 'slider', label: 'Duration', unit: 's', min, max, step: 1, default: def }),
  seed: () => ({ key: 'seed', type: 'seed', label: 'Seed', default: null }),
}

function withStyle(prompt, style) {
  const suffix = STYLES[style] ?? ''
  return suffix === '' ? prompt : `${prompt.trim().replace(/[.,]\s*$/, '')}, ${suffix}`
}

// The smallest seed ceiling among the nodes these workflows write to: SeedVR2's upscaler takes
// an INT up to 4294967295, while a KSampler would take 2^64. A 48-bit random seed failed the
// upscaler's validation nearly every time (2026-12-11), so every seed, random or typed, lives here.
export const SEED_MAX = 2 ** 32 - 1

export function rand() {
  return Math.floor(Math.random() * (SEED_MAX + 1))
}

/** The seed a job uses: the typed one, kept in [0, SEED_MAX] and rotated per image of a batch,
 *  or a random one. A typed seed outside the range is refused by name. */
export function seedFor(typed, index = 0) {
  if (typed === null || typed === undefined || typed === '') return rand()
  const value = Number(typed)
  if (!Number.isInteger(value) || value < 0 || value > SEED_MAX) {
    throw new Error(`Seed must be a whole number between 0 and ${SEED_MAX}`)
  }
  return (value + index) % (SEED_MAX + 1)
}

function seedOf(input) {
  const s = Number(input.params?.seed)
  return Number.isFinite(s) && input.params?.seed !== null && input.params?.seed !== '' ? s : rand()
}

/** H3 ref2va wants the block format; wrap a plain prompt into it. */
function h3RefPrompt(prompt, refCount) {
  if (/^\s*REFERENCES\b/m.test(prompt)) return prompt
  const refs = ['Image 1 defines the main character - fully_preserved: same face, hair, outfit and colours.']
  if (refCount > 1) refs.push('Image 2 defines the second character - fully_preserved: same face, hair, outfit and colours.')
  return [
    'REFERENCES', ...refs,
    'SCENE', prompt.trim(),
    'CONSTRAINTS', 'No on-screen text, no extra characters, no subtitles.',
  ].join('\n')
}

export const TOOLS = [
  // ── Image ────────────────────────────────────────────────────────────────
  {
    id: 'krea2', cat: 'image', label: 'Krea 2 Turbo', badge: 'Fast', eta: 25,
    blurb: 'Stylised images in seconds. Add a reference to copy its style.',
    refs: { min: 0, max: 1, label: 'Style reference', accept: 'image' },
    placeholder: 'A lone samurai under a red maple tree, falling leaves, golden hour…',
    fields: [f.aspect(), f.style(), f.count(), f.seed()],
    build(input) {
      const [w, h] = IMAGE_SIZE[input.params.aspect] ?? IMAGE_SIZE['1:1']
      const prompt = withStyle(input.prompt, input.params.style)
      if (input.refs.length > 0) {
        return {
          workflow: 'krea2/workflows/krea2_style_reference.api.json',
          set: [['5', 'prompt', prompt], ['7', 'width', w], ['7', 'height', h], ['13', 'width', w], ['13', 'height', h], ['17', 'noise_seed', seedOf(input)]],
          images: [['11', 'image', input.refs[0]]],
        }
      }
      return {
        workflow: 'krea2/workflows/krea2_t2i.api.json',
        set: [['5', 'text', prompt], ['7', 'width', w], ['7', 'height', h], ['8', 'seed', seedOf(input)]],
        images: [],
      }
    },
  },
  {
    id: 'qwen-image', cat: 'image', label: 'Qwen-Image 2.1', badge: 'Best text', eta: 70,
    blurb: 'Follows the prompt closely and writes legible text. With references it edits them.',
    refs: { min: 0, max: 2, label: 'Images to edit', accept: 'image' },
    placeholder: 'A neon sign reading "OPEN 24H" above a rainy ramen shop… or, with an image: "make it night time"',
    fields: [
      f.aspect(), f.style(),
      { key: 'lora', type: 'select', label: 'LoRA', default: 'none', options: [
        ['none', 'None'], ['consistency', 'Consistency (edits)'], ['anything2real', 'Anything2Real'], ['alpacas', 'TheseAlpacas v2 (NSFW)'],
      ] },
      f.count(), f.seed(),
    ],
    build(input) {
      const lora = QWEN_LORAS[input.params.lora] ?? null
      let prompt = withStyle(input.prompt, input.params.style)
      if (lora?.trigger) prompt = `${lora.trigger}, ${prompt}`
      // Anything2Real runs out of VRAM at 1024 on the 16 GB box; 768 works.
      const res = input.params.lora === 'anything2real' ? 768 : 1024
      const loraSet = lora ? [['20', 'lora_name', lora.file], ['20', 'strength_model', lora.strength]] : []
      const common = [['5', 'prompt', prompt], ['5', 'resolution', res], ['7', 'seed', seedOf(input)]]
      if (input.refs.length >= 2) {
        return { workflow: 'qwen-image/workflows/edit2.api.json', set: common, images: [['10', 'image', input.refs[0]], ['11', 'image', input.refs[1]]] }
      }
      if (input.refs.length === 1) {
        return {
          workflow: lora ? 'qwen-image/workflows/edit_lora.api.json' : 'qwen-image/workflows/edit.api.json',
          set: [...common, ...loraSet],
          images: [['10', 'image', input.refs[0]]],
        }
      }
      const [w, h] = IMAGE_SIZE[input.params.aspect] ?? IMAGE_SIZE['1:1']
      return {
        workflow: lora ? 'qwen-image/workflows/t2i_lora.api.json' : 'qwen-image/workflows/t2i.api.json',
        set: [...common, ...loraSet, ['6', 'width', w], ['6', 'height', h]],
        images: [],
      }
    },
  },
  {
    id: 'flux2', cat: 'image', label: 'FLUX.2 [dev]', badge: 'Dev', eta: 45,
    blurb: 'FLUX.2 dev on the GPU: Turbo LoRA for speed, or the full 20-step pass for detail.',
    refs: { min: 0, max: 0, label: '', accept: 'image' },
    placeholder: 'A lone astronaut resting on a red dune, Earth rising on the horizon, cinematic light…',
    fields: [
      f.aspect(), f.style(),
      { key: 'mode', type: 'select', label: 'Pass', default: 'turbo', options: [
        ['turbo', 'Turbo (8 steps, LoRA)'], ['quality', 'Quality (20 steps)'],
      ] },
      f.count(), f.seed(),
    ],
    build(input) {
      const [w, h] = IMAGE_SIZE[input.params.aspect] ?? IMAGE_SIZE['1:1']
      const prompt = withStyle(input.prompt, input.params.style)
      const common = [['4', 'text', prompt], ['9', 'width', w], ['9', 'height', h], ['11', 'width', w], ['11', 'height', h], ['10', 'noise_seed', seedOf(input)]]
      if (input.params.mode !== 'quality') return { workflow: 'flux2/workflows/t2i_turbo.api.json', set: common, images: [] }
      return {
        workflow: 'flux2/workflows/t2i_quality.api.json',
        set: [['4', 'text', prompt], ['8', 'width', w], ['8', 'height', h], ['10', 'width', w], ['10', 'height', h], ['9', 'noise_seed', seedOf(input)]],
        images: [],
      }
    },
  },
  {
    // Default 9:16: at 1:1 this model answers with a flat grey frame on every seed measured
    // (6/6, 2026-12-14), and 2:3 / 16:9 rendered. Portrait is the phone-shaped option in that set.
    id: 'ideogram4', cat: 'image', label: 'Ideogram 4', badge: 'Text in image', eta: 90,
    blurb: 'The strongest model here at legible text and layout, at up to 2K. Runs the local 8B weights.',
    refs: { min: 0, max: 0, label: '', accept: 'image' },
    placeholder: 'A vintage travel poster for the Dolomites, "ALTO ADIGE" in bold slab type at the top…',
    fields: [f.aspect('9:16'), f.style(), f.seed()],
    build(input) {
      const [w, h] = IMAGE_SIZE[input.params.aspect] ?? IMAGE_SIZE['1:1']
      const prompt = ideogramCaption(input.prompt, STYLES[input.params.style])
      return {
        workflow: 'ideogram4/workflows/t2i.api.json',
        set: [['5', 'text', prompt], ['9', 'width', w], ['9', 'height', h], ['11', 'width', w], ['11', 'height', h], ['10', 'noise_seed', seedOf(input)]],
        images: [],
      }
    },
  },
  {
    id: 'upscale-image', cat: 'image', label: 'SeedVR2 Upscale', badge: 'Upscale', eta: 60, noPrompt: true,
    blurb: 'Sharp, detailed upscale of any image.',
    refs: { min: 1, max: 1, label: 'Image to upscale', accept: 'image' },
    fields: [{ key: 'resolution', type: 'segment', label: 'Short edge', options: [[1080, '1080'], [1536, '1536'], [2160, '2160']], default: 1536 }],
    build(input) {
      return {
        workflow: 'seedvr2-upscale/workflows/upscale_image.api.json',
        set: [['20', 'resolution', Number(input.params.resolution) || 1536], ['20', 'seed', seedOf(input)]],
        images: [['1', 'image', input.refs[0]]],
      }
    },
  },
  {
    id: 'rmbg', cat: 'image', label: 'Remove background', badge: 'Cutout', eta: 10, noPrompt: true,
    blurb: 'Transparent PNG cutout with BiRefNet.',
    refs: { min: 1, max: 1, label: 'Image', accept: 'image' },
    fields: [],
    build(input) {
      return { workflow: 'remove-background/workflows/rmbg.api.json', set: [], images: [['1', 'image', input.refs[0]]] }
    },
  },

  // ── Video ────────────────────────────────────────────────────────────────
  {
    id: 'h3-t2v', cat: 'video', label: 'FastH3 Text→Video', badge: 'Audio', eta: 420,
    blurb: 'Video with native sound from a prompt. 8 steps, up to 7 s at 0.9 MP.',
    refs: { min: 0, max: 0 },
    placeholder: 'A red fox trots through fresh snow in a quiet pine forest, soft wind, crunching snow…',
    fields: [f.aspect('16:9'), f.style(), f.duration(2, 7, 5), f.seed()],
    build(input) {
      return {
        workflow: 'minimax-h3-video/workflows/fasth3_t2v.api.json',
        set: [
          ['7', 'value', withStyle(input.prompt, input.params.style)],
          ['8', 'value', Math.min(7, Number(input.params.duration) || 5)],
          ['10', 'aspect_ratio', H3_ASPECT[input.params.aspect] ?? H3_ASPECT['16:9']],
          ['10', 'megapixels', 0.9],
          ['20', 'noise_seed', seedOf(input)],
        ],
        images: [],
      }
    },
  },
  {
    id: 'h3-i2v', cat: 'video', label: 'H3 Image→Video', badge: 'Audio', eta: 480,
    blurb: 'Animate a still: it becomes the exact first frame.',
    refs: { min: 1, max: 1, label: 'First frame', accept: 'image' },
    placeholder: 'The character slowly turns toward the camera and smiles; wind in the hair…',
    fields: [
      { key: 'quality', type: 'segment', label: 'Model', options: [['fast', 'Fast · 8 steps'], ['quality', 'Quality · 20 steps']], default: 'fast' },
      f.duration(2, 10, 5), f.seed(),
    ],
    build(input) {
      const fast = input.params.quality !== 'quality'
      const dur = Number(input.params.duration) || 5
      return {
        workflow: fast ? 'minimax-h3-video/workflows/fasth3_i2v.api.json' : 'minimax-h3-video/workflows/i2v_fl2va_int8.api.json',
        set: [['7', 'value', input.prompt], ['8', 'value', fast ? Math.min(7, dur) : dur], ['20', 'noise_seed', seedOf(input)]],
        images: [['11', 'image', input.refs[0]]],
      }
    },
  },
  {
    id: 'h3-r2v', cat: 'video', label: 'H3 Reference→Video', badge: 'Characters', eta: 600,
    blurb: 'Your characters in a new scene, with sound. Plain prompts are wrapped into the H3 block format.',
    refs: { min: 1, max: 2, label: 'Characters', accept: 'image' },
    placeholder: 'They walk through a night market, lanterns swaying, she laughs at a street vendor…',
    fields: [f.aspect('16:9'), f.duration(2, 15, 5), f.seed()],
    build(input) {
      const two = input.refs.length >= 2
      return {
        workflow: two ? 'minimax-h3-video/workflows/r2v_gguf_turbo_2ref.api.json' : 'minimax-h3-video/workflows/r2v_gguf_turbo.api.json',
        set: [
          ['7', 'value', h3RefPrompt(input.prompt, input.refs.length)],
          ['8', 'value', Number(input.params.duration) || 5],
          ['10', 'aspect_ratio', H3_ASPECT[input.params.aspect] ?? H3_ASPECT['16:9']],
          ['10', 'megapixels', 0.9],
          ['20', 'noise_seed', seedOf(input)],
        ],
        images: two ? [['11', 'image', input.refs[0]], ['41', 'image', input.refs[1]]] : [['11', 'image', input.refs[0]]],
      }
    },
  },
  {
    id: 'upscale-video', cat: 'video', label: 'SeedVR2 Video Upscale', badge: 'Upscale', eta: 900, noPrompt: true,
    blurb: 'Temporally stable upscale, keeps the audio.',
    refs: { min: 1, max: 1, label: 'Video', accept: 'video' },
    fields: [{ key: 'resolution', type: 'segment', label: 'Short edge', options: [[640, '640'], [720, '720'], [1080, '1080']], default: 720 }],
    build(input) {
      return {
        workflow: 'seedvr2-upscale/workflows/upscale_video.api.json',
        set: [['20', 'resolution', Number(input.params.resolution) || 720], ['20', 'seed', seedOf(input)]],
        images: [['1', 'file', input.refs[0]]],
      }
    },
  },

  // ── Audio ────────────────────────────────────────────────────────────────
  {
    id: 'ace-step', cat: 'audio', label: 'ACE-Step 1.5 Music', badge: 'Vocals', eta: 60,
    blurb: 'Full songs with vocals, or instrumentals. Prompt = genre, mood and instruments.',
    refs: { min: 0, max: 0 },
    promptLabel: 'Sound',
    placeholder: 'dreamy synthwave pop, punchy drums, warm analog bass, female vocals, catchy chorus',
    fields: [
      { key: 'lyrics', type: 'textarea', label: 'Lyrics', default: '', placeholder: '[verse]\n…\n[chorus]\n…   (empty = instrumental)' },
      f.duration(10, 240, 60),
      { key: 'bpm', type: 'slider', label: 'BPM', min: 60, max: 180, step: 1, default: 120 },
      { key: 'key', type: 'select', label: 'Key', options: KEYS.map((k) => [k, k]), default: 'C major' },
      { key: 'language', type: 'select', label: 'Lyrics language', options: LANGS, default: 'en' },
      f.seed(),
    ],
    build(input) {
      const lyrics = String(input.params.lyrics ?? '').trim()
      return {
        workflow: 'ace-step/workflows/ace_step_aio.api.json',
        set: [
          ['5', 'tags', input.prompt],
          ['5', 'lyrics', lyrics === '' ? '[instrumental]' : lyrics],
          ['5', 'bpm', Number(input.params.bpm) || 120],
          ['5', 'keyscale', input.params.key || 'C major'],
          ['5', 'language', input.params.language || 'en'],
          ['4', 'value', Number(input.params.duration) || 60],
          ['3', 'seed', seedOf(input)],
        ],
        images: [],
      }
    },
  },
  {
    id: 'kokoro', cat: 'audio', label: 'Kokoro Voice', badge: 'Local CPU', eta: 15, local: true,
    blurb: 'Narration and voiceover in 9 languages. Runs on the CPU, no GPU needed.',
    refs: { min: 0, max: 0 },
    promptLabel: 'Script',
    placeholder: 'Welcome back to the channel. Today we are building a game in one afternoon…',
    fields: [
      { key: 'voice', type: 'select', label: 'Voice', options: KOKORO_VOICES, default: 'af_heart' },
      { key: 'speed', type: 'slider', label: 'Speed', min: 0.7, max: 1.4, step: 0.05, default: 1.0, unit: '×' },
    ],
  },

  {
    id: 'voice-clone', cat: 'audio', label: 'Qwen3 Voice Clone', badge: 'Clone', eta: 90,
    blurb: 'Any script in the voice from a 5-20 s sample (audio, or a video with speech).',
    refs: { min: 1, max: 1, label: 'Voice sample', accept: 'audio' },
    promptLabel: 'Script',
    placeholder: 'Olá! Essa é a minha voz clonada, rodando tudo localmente.',
    fields: [
      { key: 'language', type: 'select', label: 'Script language', options: CLONE_LANGS.map((l) => [l, l]), default: 'Auto' },
      { key: 'transcript', type: 'textarea', label: 'Sample transcript', default: '', placeholder: 'What the sample says, word for word (empty = Whisper transcribes it)' },
      { key: 'model', type: 'segment', label: 'Model', options: [['1.7B', '1.7B'], ['0.6B', '0.6B fast']], default: '1.7B' },
      { key: 'temperature', type: 'slider', label: 'Expressiveness', min: 0.5, max: 1.3, step: 0.05, default: 0.9 },
      f.seed(),
    ],
    build(input) {
      const transcript = String(input.params.transcript ?? '').trim()
      const set = [
        ['3', 'target_text', input.prompt],
        ['3', 'language', CLONE_LANGS.includes(input.params.language) ? input.params.language : 'Auto'],
        ['3', 'model_size', input.params.model === '0.6B' ? '0.6B' : '1.7B'],
        ['3', 'temperature', Number(input.params.temperature) || 0.9],
        ['3', 'seed', seedOf(input)],
      ]
      if (transcript !== '') set.push(['3', 'reference_text', transcript])
      return {
        // With a transcript the Whisper node is skipped; without one it fills reference_text.
        workflow: transcript === '' ? 'voice-clone/workflows/clone.api.json' : 'voice-clone/workflows/clone_transcript.api.json',
        set,
        images: [['1', 'audio', input.refs[0]]],
      }
    },
  },

  {
    id: 'drama3', cat: 'audio', label: 'Fish Drama 3', badge: 'Acting', eta: 120,
    blurb: 'Acted speech and dialogue with cues like [sighs] or <whisper>. Add a sample to clone a voice.',
    refs: { min: 0, max: 1, label: 'Voice sample (optional)', accept: 'audio' },
    promptLabel: 'Script',
    placeholder: '[sighs] I told you this would happen. <whisper>Don\'t look now.</whisper> [laughs] Fine, you win.',
    fields: [
      { key: 'language', type: 'select', label: 'Language', options: CLONE_LANGS.map((l) => [l, l]), default: 'Auto' },
      { key: 'transcript', type: 'textarea', label: 'Sample transcript', default: '', placeholder: 'What the sample says, word for word (empty = Qwen3-ASR transcribes it)' },
      { key: 'speakers', type: 'select', label: 'Dialogue', options: [['one take per line', 'One take per line'], ['one take per line, hearing the line before', 'Hear the line before'], ['together', 'Whole scene together']], default: 'one take per line' },
      { key: 'temperature', type: 'slider', label: 'Expressiveness', min: 0.7, max: 1.3, step: 0.05, default: 1.0 },
      f.seed(),
    ],
    build(input) {
      const transcript = String(input.params.transcript ?? '').trim()
      const clone = input.refs.length > 0
      const language = CLONE_LANGS.includes(input.params.language) ? input.params.language : 'Auto'
      const set = [
        ['3', 'text', withLanguageHint(input.prompt, language)],
        ['3', 'speakers', input.params.speakers || 'one take per line'],
        ['3', 'temperature', Number(input.params.temperature) || 1.0],
        ['3', 'seed', seedOf(input)],
      ]
      if (clone && transcript !== '') set.push(['9', 'transcript', transcript])
      // The same language for the sample's transcription; Auto lets Qwen3-ASR detect it.
      if (clone && transcript === '') set.push(['8', 'language', language === 'Auto' ? 'auto' : language])
      return {
        // Without a sample the model invents a voice per seed; with one, Qwen3-ASR fills a missing transcript.
        workflow: !clone ? 'drama3-tts/workflows/tts.api.json' : transcript === '' ? 'drama3-tts/workflows/clone.api.json' : 'drama3-tts/workflows/clone_transcript.api.json',
        set,
        images: clone ? [['6', 'audio', input.refs[0]]] : [],
        // The experts take ~48 GB of the box's RAM; drop whatever the last job left loaded.
        freeFirst: true,
      }
    },
  },

  // ── 3D ───────────────────────────────────────────────────────────────────
  {
    id: 'text-3d', cat: '3d', label: 'Text→3D', badge: 'GLB', eta: 240,
    blurb: 'Z-Image concept → TripoSplat → textured mesh, splat and turntable.',
    refs: { min: 0, max: 0 },
    placeholder: 'a wooden treasure chest with iron bands',
    fields: [f.seed()],
    build(input) {
      const s = seedOf(input)
      return {
        workflow: 'triposplat-3d/workflows/text_to_3d.api.json',
        set: [['20', 'string_a', input.prompt], ['27', 'seed', s], ['10', 'seed', (s * 7 + 1) % 2 ** 48]],
        images: [],
      }
    },
  },
  {
    id: 'image-3d', cat: '3d', label: 'Image→3D', badge: 'GLB', eta: 200, noPrompt: true,
    blurb: 'One object photo or render → textured mesh and turntable.',
    refs: { min: 1, max: 1, label: 'Object image', accept: 'image' },
    fields: [f.seed()],
    build(input) {
      return {
        workflow: 'triposplat-3d/workflows/image_to_3d.api.json',
        set: [['10', 'seed', seedOf(input)]],
        images: [['1', 'image', input.refs[0]]],
      }
    },
  },
]

// A 16 GB card cannot hold the int8 video UNETs upstream ships: they are 20-21 GB. The
// same pruned models exist as Q4 GGUF (10.6-12.7 GB), loaded by ComfyUI-GGUF's
// `UnetLoaderGGUF`. With GENERATIVE_VIDEO_UNET=gguf the host half rewrites every video
// graph before it is submitted; without the setting the graphs go as upstream wrote them.
export const VIDEO_UNET_GGUF = {
  'fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors': 'fastvideo_fasth3_8step_v2_pruned-Q4_K_M.gguf',
  'minimax_h3_fl2va_pruned_int8_convrot.safetensors': 'minimax_h3_fl2va_pruned-Q4_K.gguf',
}

/** Rewrite the video UNET loaders of a graph (in place) to ComfyUI-GGUF's loader.
 *  An `UNETLoader` naming one of the int8 files becomes `UnetLoaderGGUF` with its Q4 file;
 *  upstream's `GGUFLoaderKJ` (KJNodes) becomes the same loader, so one node pack serves
 *  every video tool. Loaders that are not in the map are left alone. */
export function adaptVideoUnet(graph) {
  for (const node of Object.values(graph)) {
    if (node?.class_type === 'UNETLoader' && node.inputs?.unet_name in VIDEO_UNET_GGUF) {
      node.class_type = 'UnetLoaderGGUF'
      node.inputs = { unet_name: VIDEO_UNET_GGUF[node.inputs.unet_name] }
    } else if (node?.class_type === 'GGUFLoaderKJ') {
      node.class_type = 'UnetLoaderGGUF'
      node.inputs = { unet_name: node.inputs.model_name }
    }
  }
  return graph
}

export const CATEGORIES = [
  { id: 'image', label: 'Image' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: '3d', label: '3D' },
]

/** Catalog as sent to the browser: everything but `build`. */
export function publicCatalog() {
  return {
    categories: CATEGORIES,
    tools: TOOLS.map(({ build, ...rest }) => rest),
  }
}

export function toolById(id) {
  return TOOLS.find((tool) => tool.id === id)
}

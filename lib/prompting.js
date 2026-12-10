/**
 * "Enhance" prompt formatting.
 *
 * Looks at what the user actually gave (prompt text, attached references,
 * duration, style) and asks the local LLM to rewrite it in the exact format
 * the selected model reads: the H3 block format for the MiniMax video tools,
 * an edit instruction for Qwen with references, tags + lyrics for ACE-Step,
 * and so on. The reply is then cleaned and checked, with a deterministic
 * fallback so a sloppy LLM answer never reaches the workflow in a broken shape.
 */

const H3_BLOCKS = ['REFERENCES', 'SPEAKERS', 'SCENE', 'STORY AND SHOTS', 'STORY', 'DIRECTION', 'AUDIO', 'CONSTRAINTS']
const H3_MAX_CHARS = 7000

/** What the raw prompt already contains. */
export function analyze(prompt) {
  const text = String(prompt ?? '')
  const headers = H3_BLOCKS.filter((b) => new RegExp(`^\\s*(?:#+\\s*|\\*\\*)?${b}\\b`, 'mi').test(text))
  const quotes = [...text.matchAll(/["“«]([^"”»\n]{2,200})["”»]/g)].map((m) => m[1].trim()).filter((q) => q.split(/\s+/).length >= 2)
  return {
    blockFormat: headers.length >= 2,
    headers,
    quotes,
    silent: /\b(no dialogue|no dialog|no speech|no one speaks|without dialogue|silent|sem di[aá]logo|sem fala)\b/i.test(text),
    wantsMusic: /\b(music|score|soundtrack|song|melody|piano|strings|m[uú]sica|trilha)\b/i.test(text) && !/\bno music\b/i.test(text),
    lyrics: /\[(verse|chorus|bridge|intro|outro|pre-chorus|hook)\]/i.test(text) || text.split('\n').filter((l) => l.trim() !== '').length >= 6,
    english: !/[ãõçáéíóúâêô]|\b(uma?|que|não|com|para|ele|ela|olhos|rosto)\b/i.test(text),
  }
}

// ── System prompts ──────────────────────────────────────────────────────────

const H3_RULES = `You write prompts for MiniMax H3, a video model that generates picture AND sound from one text prompt.
H3 reads the prompt as a specification of change over time. Output ONLY the prompt in this block format: each header in capitals on its own line, prose under it, no markdown, no bullets, no bold, no preamble, no closing remarks.

Block order (drop a block only when it has nothing to say):
REFERENCES - one paragraph per attached image (only when images are attached).
SPEAKERS - who makes vocal sound. On-screen speakers are (S1), (S2); off-screen narrator is (N1). Give each a fixed voice description (age, timbre, texture), what the moment means to them, a numbered emotional arc with physical vocal cues tied to specific words, and anti-targets ("NOT a news reader"). If nobody speaks write: "No one speaks in this clip. No dialogue, no words." Then, if the user wants non-verbal vocal sounds (breaths, sniffles, sobs, a laugh), write "The only vocal sounds are: ..." listing exactly those; otherwise add "No vocal sounds."
SCENE - location, time, light, exact entity count ("EXACTLY ONE person on screen"), style and emotional register.
STORY (no cuts) or STORY AND SHOTS (N seconds, K cuts) - timed beats. First shot is "Opening shot (00:00.000):"; later shots "[Shot 2] At 00:04.500, cut to ...". Each shot: framing, ONE camera behaviour, what moves, then any line as: delivery cue, (ID): newline <d>[Language] exact words</d>, with the language as a full English name ([Portuguese], not [pt]). Never cut mid-line. End on a hold ("Hold on ... as the clip ends.").
DIRECTION - one sentence per shot: image, camera, the emotion under it; say what carries the feeling. Reliable camera moves: locked, slow push-in, lateral track, backward track, slow drift. No orbits, no handheld shake. End with "NO slow motion."
AUDIO - separate the layers: dialogue / physical SFX / ambience / music, each bound to a visible event and moment. Say how it sits in the mix ("close and dry"). Close with explicit decisions such as "No music. No other dialogue."
CONSTRAINTS - hard rules that each name a failure: identity matches, headcount and where extra figures must NOT appear (doorways, windows, background), dialogue lock (only these words, this language, verbatim) or silence lock, performance lock ("if it sounds flat or neutral it is WRONG"), "No on-screen text, no subtitles.", cut count, "NO slow motion."

Rules:
- Write in English. Spoken words, lyrics and visible text stay in their original language, verbatim.
- Keep every concrete detail the user gave (actions, sounds, camera, light). Add concrete detail; avoid empty words like "cinematic", "beautiful", "stunning".
- Match the beats to the stated duration. Short clips (under 8 s) are usually one shot, no cuts, unless the user asks for cuts.
- Use one name per subject, in CAPITALS the first time, and reuse it unchanged in every block.
- Stay under ${H3_MAX_CHARS} characters.`

const MODE_NOTES = {
  'h3-t2v': 'MODE: text to video. No images are attached, so there is NO REFERENCES block: the SCENE and STORY must fully describe how every subject looks (age, build, hair, clothing).',
  'h3-i2v': 'MODE: image to video. The attached image is the FIRST FRAME: the clip starts exactly on it. There is NO REFERENCES block. In SCENE, briefly anchor what is in the first frame (who, where, framing) so the motion stays consistent, then spend the prompt on what CHANGES from there: movement, expression, camera, sound. Do not invent a different setting or outfit.',
  'h3-r2v': 'MODE: reference to video. Each attached image is a reference. REFERENCES gets one paragraph per image, numbered in order: "Image N defines <NAME> - fully_preserved: <concrete features you SEE in this image - hair, skin, face, each clothing item with its colour, props; for example a different character would be: long red braid, freckles, olive raincoat, yellow rubber boots>. The camera angle may differ from this image." If an image shows a place, keep the place instead, and say "environment only" if people in it must not appear. Later blocks always say "the <NAME> from Image N". Name each subject from the user text, else from a meaningful file name (willow.png -> WILLOW), else by role. A character sheet (several views of one person) is ONE character. Describe the keep-list from what you SEE in the image; when the user text contradicts the image about the subject, the image wins. The setting, time and weather come from the user prompt, NOT from the background of a character reference - write "The background of Image N is not used."',
}

const ENHANCE = {
  image: 'Rewrite the user idea as one rich text-to-image prompt: subject, setting, composition, lighting, lens, style and mood. One paragraph, under 90 words, no preamble.',
  audio: 'Rewrite the user idea as a music style prompt for a song generator: genre, sub-genre, mood, tempo feel, key instruments, vocal type and production. Comma-separated tags, under 40 words, no preamble.',
  '3d': 'Rewrite the user idea as a short prompt for a single 3D object: the object, its material, colours and shape details. Under 30 words, no background, no preamble.',
}

const QWEN_EDIT = `You write edit instructions for Qwen-Image Edit. The user's images are attached in order (image 1, image 2).
Output ONE short imperative instruction (under 60 words): first exactly what to change, then what must stay identical (face, pose, framing, lighting, background - whatever the user did not ask to change). With two images, say which content comes from which image ("Place the woman from image 1 into the street from image 2"). Text that must appear goes in double quotes, verbatim. No preamble.`

const QWEN_T2I = 'Rewrite the user idea as one detailed text-to-image prompt for Qwen-Image: subject, setting, composition, lighting, lens, style and mood. Any text that must be visible goes in double quotes, verbatim, with where it appears. One paragraph, under 110 words, no preamble.'

const KREA_STYLE_REF = 'An image is attached as a STYLE reference: the generator copies its look automatically. Rewrite the user idea as a text-to-image prompt describing ONLY the content - subject, setting, composition, action. Do not describe the style, palette or medium of the attached image. One paragraph, under 70 words, no preamble.'

const ACE = `You write inputs for the ACE-Step song generator. Output exactly this shape and nothing else:
TAGS: <comma-separated: genre, sub-genre, mood, tempo feel, key instruments, vocal type, production; under 40 words>
LYRICS:
<the lyrics with section tags on their own lines: [verse], [chorus], [bridge], [outro]>
If the user supplied lyrics, keep their words verbatim and only add or fix section tags. If they want an instrumental or gave no words and no theme to sing about, write "[instrumental]" as the lyrics. Keep the lyrics in the user's language.`

const KOKORO = 'Polish this voiceover script for natural spoken delivery: fix grammar, add punctuation for pacing, keep the meaning and language. Return only the script.'

const DRAMA3 = `Direct this script for Fish Audio Drama 3, an acting text-to-speech model. Keep every spoken word and its language; only add direction.
- Point cues where the sound lands: [sighs], [laughs], [pause], [gasps], [clears throat], [sobs], [chuckles].
- Scoped cues around words: <whisper>...</whisper>, <slow>...</slow>, <emphasis>...</emphasis>.
- A line's overall delivery as a style prefix at its start, in English: [with quiet dread], [with bright eager excitement].
- Dialogue: one line per turn, each starting with <|speaker:0|>, <|speaker:1|>... Keep tags the user already wrote.
- Be sparing: one or two cues per sentence at most. Text in round parentheses is spoken aloud, so never use parentheses for direction.
Return only the directed script.`

// ── Request building ────────────────────────────────────────────────────────

const GENERIC_NAMES = /^(image|img|photo|pic|picture|paste|screenshot|screen shot|download|untitled|file|ref|reference|frame|first frame|output|comfyui|krea|qwen)$/i

/** "willow.png" -> "WILLOW", "IMG_2041.jpg" / "a3f9c0.png" -> null. */
export function nameFromFile(file) {
  const stem = String(file ?? '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\b(sheet|ref|reference|front|side|turnaround|v\d+|final|\d+)\b/gi, ' ').replace(/\s+/g, ' ').trim()
  if (!/^[a-z][a-z ]{1,23}$/i.test(stem) || GENERIC_NAMES.test(stem)) return null
  return stem.toUpperCase()
}

function factsFor(tool, info, input) {
  const p = input.params ?? {}
  const facts = []
  const imgs = input.refs.filter((r) => r.kind === 'image')
  if (tool.cat === 'video') {
    const dur = Number(p.duration) || 5
    facts.push(`Duration: ${dur} seconds.`)
    if (p.aspect) facts.push(`Aspect ratio: ${p.aspect}.`)
  }
  if (p.style && p.style !== 'none') facts.push(`A "${p.style}" style suffix is appended automatically - do not add a conflicting style.`)
  imgs.forEach((r, i) => {
    const name = nameFromFile(r.name)
    facts.push(`Image ${i + 1} is attached${name ? ` - call its subject ${name}` : ''}.`)
  })
  if (info.blockFormat) facts.push(`The user's text is ALREADY in block format (${info.headers.join(', ')}). Keep their blocks and wording; fix the format, fill in missing blocks, sharpen weak ones. Do not drop anything they wrote.`)
  if (info.quotes.length > 0) facts.push(`Spoken lines found - keep verbatim, in their original language: ${info.quotes.map((q) => `"${q}"`).join(' | ')}`)
  else if (tool.cat === 'video') facts.push(info.silent ? 'The user wants NO dialogue: use the silent SPEAKERS line and lock "no words" in CONSTRAINTS. Non-verbal sounds the user asked for (breaths, sniffles, sobs) stay allowed and must be audible - never forbid them.' : 'No spoken words were given: do not invent dialogue; non-verbal vocal sounds are fine if the scene implies them.')
  if (tool.cat === 'video' && !info.wantsMusic) facts.push('The user did not ask for music: end AUDIO with "No music."')
  if (!info.english && tool.id !== 'kokoro' && tool.id !== 'voice-clone' && tool.id !== 'drama3') facts.push('The user wrote in another language: write the prompt in English, keep spoken words in their language.')
  if (tool.id === 'ace-step') {
    const lyrics = String(p.lyrics ?? '').trim()
    if (lyrics !== '' && !info.lyrics) facts.push(`Lyrics already entered by the user (keep verbatim): \n${lyrics}`)
  }
  return facts
}

/** Returns { system, user, images, maxTokens } for one enhance call. */
export function enhanceRequest(tool, input) {
  const info = analyze(input.prompt)
  const imgs = input.refs.filter((r) => r.kind === 'image')
  let system
  let maxTokens = 400
  if (tool.cat === 'video') {
    system = `${H3_RULES}\n\n${MODE_NOTES[tool.id] ?? MODE_NOTES['h3-t2v']}`
    maxTokens = 2200
  } else if (tool.id === 'qwen-image') {
    system = imgs.length > 0 ? QWEN_EDIT : QWEN_T2I
  } else if (tool.id === 'krea2' && imgs.length > 0) {
    system = KREA_STYLE_REF
  } else if (tool.id === 'ace-step') {
    system = ACE
    maxTokens = 900
  } else if (tool.id === 'kokoro' || tool.id === 'voice-clone') {
    system = KOKORO
    maxTokens = 900
  } else if (tool.id === 'drama3') {
    system = DRAMA3
    maxTokens = 900
  } else {
    system = ENHANCE[tool.cat] ?? ENHANCE.image
  }
  const facts = factsFor(tool, info, input)
  const user = facts.length > 0
    ? `INPUTS DETECTED:\n${facts.map((f) => `- ${f}`).join('\n')}\n\nUSER PROMPT:\n${input.prompt}`
    : String(input.prompt)
  // Only the image models and the video tools gain anything from seeing the refs.
  const looks = tool.cat === 'video' || tool.id === 'qwen-image' || tool.id === 'krea2'
  return { system, user, images: looks ? imgs.slice(0, 2) : [], maxTokens, info }
}

// ── Reply cleaning ──────────────────────────────────────────────────────────

function stripChatter(text) {
  return String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/^\s*```[a-z]*\s*\n?/i, '')
    .replace(/\n?```\s*$/, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
}

const LANG_TAGS = { pt: 'Portuguese', 'pt-br': 'Portuguese', en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', ja: 'Japanese', jp: 'Japanese', zh: 'Chinese', ko: 'Korean', ru: 'Russian' }

/** Normalise "## SCENE", "**SCENE:**", "SCENE:" etc. to a bare header line. */
function normaliseBlocks(text) {
  const names = H3_BLOCKS.join('|')
  return text
    .replace(/^[ \t]*[-*•][ \t]+/gm, '')
    .replace(new RegExp(`^[ \\t]*(?:#+[ \\t]*)?(?:\\*\\*)?(${names})((?:[ \\t]*\\([^)\\n]*\\))?)(?:\\*\\*)?[ \\t]*:?(?:\\*\\*)?[ \\t]*(.*)$`, 'gmi'), (_, name, suffix, rest) => {
      const head = `${name.toUpperCase()}${suffix}`
      return rest.trim() === '' ? head : `${head}\n${rest.trim()}`
    })
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/<d>\s*\[([a-z]{2}(?:-[a-z]{2})?)\]/gi, (m, code) => (LANG_TAGS[code.toLowerCase()] ? `<d>[${LANG_TAGS[code.toLowerCase()]}]` : m))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Deterministic block prompt, used when the LLM answer is unusable. */
function fallbackBlocks(tool, input, info) {
  const imgs = input.refs.filter((r) => r.kind === 'image')
  const out = []
  if (tool.id === 'h3-r2v') {
    out.push('REFERENCES', ...imgs.map((_, i) => `Image ${i + 1} defines ${i === 0 ? 'the MAIN CHARACTER' : 'the SECOND CHARACTER'} - fully_preserved: same face, hair, outfit and colours. The camera angle may differ from this image.`))
  }
  out.push('SPEAKERS', info.quotes.length > 0 ? 'The on-screen character speaks the quoted lines, verbatim.' : 'No one speaks in this clip. No dialogue, no words.')
  out.push('SCENE', String(input.prompt).trim())
  out.push('CONSTRAINTS', 'No on-screen text, no subtitles, no extra characters. NO slow motion.')
  return out.join('\n')
}

/** Turns the raw LLM reply into { prompt, params? } in the tool's format. */
export function finishEnhance(tool, input, info, raw) {
  const text = stripChatter(raw)
  if (tool.cat === 'video') {
    let prompt = normaliseBlocks(text)
    const has = (b) => new RegExp(`^${b}\\b`, 'm').test(prompt)
    if (!has('SCENE') || !(has('STORY') || has('STORY AND SHOTS'))) prompt = info.blockFormat ? normaliseBlocks(String(input.prompt)) : fallbackBlocks(tool, input, info)
    if (tool.id === 'h3-r2v' && !has('REFERENCES')) {
      const imgs = input.refs.filter((r) => r.kind === 'image')
      prompt = `${['REFERENCES', ...imgs.map((_, i) => `Image ${i + 1} defines ${i === 0 ? 'the MAIN CHARACTER' : 'the SECOND CHARACTER'} - fully_preserved: same face, hair, outfit and colours. The camera angle may differ from this image.`)].join('\n')}\n\n${prompt}`
    }
    if (tool.id !== 'h3-r2v') prompt = prompt.replace(/^REFERENCES\n[\s\S]*?(?=^(?:SPEAKERS|SCENE)\b)/m, '')
    return { prompt: prompt.slice(0, H3_MAX_CHARS).trim() }
  }
  if (tool.id === 'ace-step') {
    const tags = text.match(/^\s*TAGS:\s*(.+)$/mi)?.[1]?.trim()
    const lyrics = text.match(/^\s*LYRICS:\s*\n?([\s\S]*)$/mi)?.[1]?.trim()
    if (!tags) return { prompt: text.split('\n')[0] }
    return lyrics ? { prompt: tags, params: { lyrics } } : { prompt: tags }
  }
  return { prompt: text }
}

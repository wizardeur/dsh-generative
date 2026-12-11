/**
 * dsh-generative — host half.
 *
 * Routes (all behind the same loopback/same-origin fence as dsh-media-preview):
 *
 *   GET  /generative/api/catalog          tools and their form fields
 *   GET  /generative/api/status           ComfyUI reachability, queue, VRAM; the enhancer's model server and the video UNET mode
 *   GET  /generative/api/jobs             job list (newest first)
 *   POST /generative/api/run              { tool, prompt, params, refs[] } -> jobs
 *   POST /generative/api/upload?name=     raw body -> { path }
 *   POST /generative/api/cancel|delete|favorite   { id }
 *   POST /generative/api/enhance          { tool, prompt, params, refs[], llmModel? } -> { prompt, params? } via the model server
 *   GET  /generative/api/models            the enhancer's model server: its default model and the models it lists
 *   GET  /generative/file?path=           serve an upload or output (Range-capable)
 *
 * Generation runs on ComfyUI from the bundled API workflows; Kokoro
 * TTS runs locally on CPU. Results are copied into OUT_DIR so they survive a
 * ComfyUI output cleanup and can be opened from chats.
 */
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { enhanceRequest, finishEnhance } from './prompting.js'
import { adaptVideoUnet, publicCatalog, seedFor, toolById } from './tools.js'

export const name = 'dsh-generative'
export const inject = ['webServer']

const HOME = homedir()
const PKG_DIR = fileURLToPath(new URL('..', import.meta.url))
// State lives under the harness home (`DSH_HOME`, `~/.dsh` without it). On a
// dsh host the service user's HOME is not writable - the deploy of
// 2026-12-11 failed its boot activation on mkdir '~/.dsh/generative' - while
// the harness home is the one directory that deployment guarantees to be
// writable. GENERATIVE_STATE_DIR still wins over both.
const HARNESS_HOME = process.env.DSH_HOME || join(HOME, '.dsh')
const STATE_DIR = process.env.GENERATIVE_STATE_DIR || join(HARNESS_HOME, 'generative')

/**
 * Settings: environment variables win, then <state dir>/config.json,
 * then defaults that assume ComfyUI and llama.cpp run on this machine.
 *   comfyUrl   ComfyUI server                      (COMFY_URL)
 *   llmUrl     OpenAI-compatible server for Enhance (GENERATIVE_LLM_URL)
 *   llmModel   model Enhance asks for there; empty = the server's own default (GENERATIVE_LLM_MODEL)
 *   videoUnet  empty = the video UNET loaders as upstream wrote them; 'gguf' = their Q4 GGUF variants
 *              through ComfyUI-GGUF, for a 16 GB card (GENERATIVE_VIDEO_UNET)
 *   outDir     where finished files are copied     (GENERATIVE_OUT_DIR)
 *   skillsDir  optional: read <skill>/workflows/*.api.json from here instead
 *              of the workflows bundled with the plugin (GENERATIVE_SKILLS_DIR)
 */
function loadConfig() {
  let file = {}
  try {
    file = JSON.parse(readFileSync(join(STATE_DIR, 'config.json'), 'utf8'))
  } catch {}
  const pick = (env, key, def) => process.env[env] || file[key] || def
  const expand = (p) => (p ? p.replace(/^~(?=\/|$)/, HOME) : p)
  return {
    comfyUrl: pick('COMFY_URL', 'comfyUrl', 'http://127.0.0.1:8188').replace(/\/+$/, ''),
    llmUrl: pick('GENERATIVE_LLM_URL', 'llmUrl', 'http://127.0.0.1:8080/v1').replace(/\/+$/, ''),
    llmModel: String(pick('GENERATIVE_LLM_MODEL', 'llmModel', '')).trim().slice(0, 120),
    videoUnet: String(pick('GENERATIVE_VIDEO_UNET', 'videoUnet', '')).trim(),
    outDir: expand(pick('GENERATIVE_OUT_DIR', 'outDir', join(STATE_DIR, 'outputs'))),
    skillsDir: expand(pick('GENERATIVE_SKILLS_DIR', 'skillsDir', '')),
  }
}

const CONFIG = loadConfig()
const COMFY = CONFIG.comfyUrl
const LLM = CONFIG.llmUrl
const LLM_MODEL = CONFIG.llmModel
const VIDEO_UNET = CONFIG.videoUnet === 'gguf' ? 'gguf' : ''
const UPLOAD_DIR = join(STATE_DIR, 'uploads')
const OUT_DIR = CONFIG.outDir
const JOBS_FILE = join(STATE_DIR, 'jobs.json')
// uv is looked up where the service account keeps user binaries (its HOME, then the harness
// home), then on PATH. The voice script gets its own writable HOME under the state directory:
// the service's HOME is read-only for it, and uv's cache, the Python environment and the model
// files (about 340 MB) all live under that HOME.
const UV = [join(HOME, '.local', 'bin', 'uv'), join(HARNESS_HOME, '.local', 'bin', 'uv')].find((p) => existsSync(p)) ?? 'uv'
const KOKORO = join(PKG_DIR, 'scripts', 'kokoro_tts.py')
const KOKORO_HOME = join(STATE_DIR, 'kokoro-home')
const MAX_UPLOAD = 512 * 1024 * 1024
const MAX_JOBS = 600

const TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/opus',
  '.glb': 'model/gltf-binary', '.ply': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
}

export function kindOf(path) {
  const ext = extname(path).toLowerCase()
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext)) return 'image'
  if (['.mp4', '.webm', '.mov', '.mkv'].includes(ext)) return 'video'
  if (['.mp3', '.wav', '.flac', '.ogg', '.opus', '.m4a'].includes(ext)) return 'audio'
  if (['.glb', '.gltf', '.ply', '.obj', '.fbx'].includes(ext)) return 'model'
  return 'file'
}

// ── request fence (same rules as dsh-media-preview) ─────────────────────────
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

function trusted(req, extraHosts) {
  const host = String(req.headers.host ?? '').toLowerCase()
  if (host === '') return false
  const hostname = host.replace(/:\d+$/, '')
  const ok = LOOPBACK.has(hostname) || hostname.startsWith('127.')
    || extraHosts.some((e) => e.toLowerCase() === host || e.toLowerCase() === hostname)
  if (!ok) return false
  const origin = String(req.headers.origin ?? '')
  if (origin !== '') {
    try {
      if (new URL(origin).host.toLowerCase() !== host) return false
    } catch {
      return false
    }
  }
  return String(req.headers['sec-fetch-site'] ?? '') !== 'cross-site'
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readJson(req) {
  if (!String(req.headers['content-type'] ?? '').includes('application/json')) throw new Error('expected application/json')
  return JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString('utf8') || '{}')
}

/** Resolve a client-supplied path and require it to live in our own folders. */
async function ownedPath(raw) {
  if (typeof raw !== 'string' || raw === '') return null
  const expanded = raw.startsWith('~/') ? HOME + raw.slice(1) : raw
  let real
  try {
    real = await realpath(expanded)
  } catch {
    return null
  }
  const roots = await Promise.all([UPLOAD_DIR, OUT_DIR].map((dir) => realpath(dir).catch(() => dir)))
  return roots.some((root) => real.startsWith(root + '/')) ? real : null
}

async function serveFile(req, res, path) {
  let info
  try {
    info = await stat(path)
  } catch {
    return json(res, 404, { error: 'not found' })
  }
  if (!info.isFile()) return json(res, 404, { error: 'not found' })
  const size = info.size
  const head = {
    'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=86400',
  }
  const url = new URL(req.url ?? '/', 'http://x')
  if (url.searchParams.get('download') === '1') head['content-disposition'] = `attachment; filename="${basename(path).replace(/"/g, '')}"`
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''))
  if (m !== null && !(m[1] === '' && m[2] === '')) {
    let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1])
    const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
    if (!(start <= end && start < size)) {
      res.writeHead(416, { 'content-range': `bytes */${size}` })
      return res.end()
    }
    res.writeHead(206, { ...head, 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` })
    return createReadStream(path, { start, end }).on('error', () => res.destroy()).pipe(res)
  }
  res.writeHead(200, { ...head, 'content-length': size })
  createReadStream(path).on('error', () => res.destroy()).pipe(res)
}

// ── ComfyUI client ──────────────────────────────────────────────────────────
async function comfy(path, init = {}, timeout = 15000) {
  const res = await fetch(COMFY + path, { ...init, signal: AbortSignal.timeout(timeout) })
  const text = await res.text()
  let body
  try {
    body = text === '' ? {} : JSON.parse(text)
  } catch {
    body = { raw: text }
  }
  if (!res.ok) {
    const err = new Error(comfyErrorText(body) || `ComfyUI ${res.status}`)
    err.details = body
    throw err
  }
  return body
}

function comfyErrorText(body) {
  if (body?.error?.message === undefined) return body?.raw?.slice(0, 300)
  const nodeErrors = Object.entries(body.node_errors ?? {}).map(([id, e]) =>
    `node ${id} (${e.class_type}): ${(e.errors ?? []).map((x) => x.details || x.message).join('; ')}`)
  return [body.error.message, ...nodeErrors].join(' — ')
}

const uploadCache = new Map()

/** Upload a local file into ComfyUI's input folder; content-hashed, so repeats are free. */
async function uploadToComfy(localPath) {
  const data = await readFile(localPath)
  const hash = createHash('sha1').update(data).digest('hex').slice(0, 16)
  const cached = uploadCache.get(hash)
  if (cached !== undefined) return cached
  const fileName = `gen_${hash}${extname(localPath).toLowerCase() || '.png'}`
  const form = new FormData()
  form.append('image', new Blob([data]), fileName)
  form.append('overwrite', 'true')
  const out = await comfy('/upload/image', { method: 'POST', body: form }, 120000)
  const value = out.subfolder ? `${out.subfolder}/${out.name}` : out.name
  uploadCache.set(hash, value)
  return value
}

/** rel is '<skill>/workflows/<file>': bundled as workflows/<skill>/<file>. */
async function loadWorkflow(rel) {
  const [skill, , file] = rel.split('/')
  const path = CONFIG.skillsDir ? join(CONFIG.skillsDir, rel) : join(PKG_DIR, 'workflows', skill, file)
  return JSON.parse(await readFile(path, 'utf8'))
}

// ── job store ───────────────────────────────────────────────────────────────
class Store {
  jobs = []
  #timer = null

  async load() {
    try {
      this.jobs = JSON.parse(await readFile(JOBS_FILE, 'utf8'))
    } catch {
      this.jobs = []
    }
  }

  save() {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(async () => {
      const tmp = JOBS_FILE + '.tmp'
      await writeFile(tmp, JSON.stringify(this.jobs.slice(0, MAX_JOBS)))
      await rename(tmp, JOBS_FILE)
    }, 300)
  }

  get(id) {
    return this.jobs.find((job) => job.id === id)
  }

  add(job) {
    this.jobs.unshift(job)
    this.save()
  }

  patch(job, fields) {
    Object.assign(job, fields, { updatedAt: Date.now() })
    this.save()
  }
}

const ACTIVE = new Set(['submitting', 'queued', 'running'])

/** The environment of the voice process: its own writable HOME, uv's directory first on
 *  PATH, no Python download (the host's Python 3.12 is inside the script's range) and a
 *  copy rather than a link out of uv's cache, so the environment survives a cache cleanup. */
export function kokoroEnv(home, uv, base = process.env) {
  return { ...base, HOME: home, PATH: `${dirname(uv)}:${base.PATH ?? ''}`, UV_PYTHON_DOWNLOADS: 'never', UV_LINK_MODE: 'copy', UV_NO_PROGRESS: '1' }
}

/** uv runs the script from its lock file only (`--frozen`): what gets installed is what is
 *  committed next to the script, with nothing resolved at run time, so after the first run
 *  the tool needs no network. */
export function kokoroArgs(script, input, out) {
  return ['run', '--script', '--frozen', script, '--text', input.prompt, '--out', out,
    '--voice', String(input.params.voice || 'af_heart'), '--speed', String(Number(input.params.speed) || 1)]
}

/** The model the enhancer asks for: the page's choice for this request, else
 *  the host's default, else nothing (a server holding one model picks its own). */
function pickLlmModel(raw) {
  const chosen = typeof raw === 'string' ? raw.trim().slice(0, 120) : ''
  return chosen !== '' ? chosen : LLM_MODEL
}

export function apply(ctx) {
  for (const dir of [STATE_DIR, UPLOAD_DIR, OUT_DIR]) mkdirSync(dir, { recursive: true })
  // Hosts the web startup was told to trust (--trusted-host). Read when a
  // request is served, never once here: the service may not exist yet when
  // this plugin applies, and the harness renamed it - `webStartup` since
  // 0.2.3; older releases exposed the same value as `webRuntime`.
  const trustedHosts = () => {
    try {
      return ctx.get('webStartup')?.trustedHosts ?? ctx.get('webRuntime')?.trustedHosts ?? []
    } catch {
      return []
    }
  }
  const store = new Store()
  const clientId = randomUUID()
  const titles = new Map() // prompt_id -> { nodeId: title }
  const graphs = new Map() // prompt_id -> submitted graph, kept for one out-of-memory retry
  let ws = null
  let wsTimer = null
  let reconcileTimer = null
  let disposed = false
  let kokoroBusy = false
  const ready = store.load().then(() => {
    // Jobs that were mid-flight when dsh restarted get reconciled against /history.
    for (const job of store.jobs) if (job.status === 'submitting') store.patch(job, { status: 'error', error: 'Interrupted by a dsh restart' })
    for (const job of store.jobs) if (job.tool === 'kokoro' && ACTIVE.has(job.status)) store.patch(job, { status: 'error', error: 'Interrupted by a dsh restart' })
    schedule()
  })

  // ── progress socket ──────────────────────────────────────────────────────
  function connectSocket() {
    if (disposed || ws !== null || typeof WebSocket === 'undefined') return
    try {
      ws = new WebSocket(`${COMFY.replace(/^http/, 'ws')}/ws?clientId=${clientId}`)
    } catch {
      ws = null
      return
    }
    ws.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return
      let msg
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }
      const data = msg.data ?? {}
      const job = data.prompt_id ? store.jobs.find((j) => j.promptId === data.prompt_id) : undefined
      if (job === undefined) return
      if (msg.type === 'execution_start') {
        store.patch(job, { status: 'running', startedAt: job.startedAt ?? Date.now(), queuePos: 0 })
      } else if (msg.type === 'executing' && data.node) {
        const title = titles.get(job.promptId)?.[data.node] ?? data.node
        store.patch(job, { status: 'running', startedAt: job.startedAt ?? Date.now(), stage: title, progress: null, nodesDone: (job.nodesDone ?? 0) + 1 })
      } else if (msg.type === 'progress') {
        job.status = 'running'
        job.progress = { value: data.value, max: data.max }
        job.updatedAt = Date.now()
      } else if (msg.type === 'execution_success' || msg.type === 'execution_error' || msg.type === 'execution_interrupted') {
        reconcile()
      }
    })
    const drop = () => {
      ws = null
      if (!disposed) wsTimer = setTimeout(connectSocket, 5000)
    }
    ws.addEventListener('close', drop)
    ws.addEventListener('error', () => {
      try {
        ws?.close()
      } catch {}
    })
  }

  // ── reconcile ComfyUI jobs against /queue and /history ───────────────────
  let reconciling = false
  async function reconcile() {
    if (reconciling) return
    reconciling = true
    try {
      const active = store.jobs.filter((j) => j.promptId && (j.status === 'queued' || j.status === 'running'))
      if (active.length === 0) return
      const queue = await comfy('/queue')
      const running = new Set((queue.queue_running ?? []).map((q) => q[1]))
      const pending = (queue.queue_pending ?? []).slice().sort((a, b) => a[0] - b[0]).map((q) => q[1])
      for (const job of active) {
        if (running.has(job.promptId)) {
          if (job.status !== 'running') store.patch(job, { status: 'running', startedAt: job.startedAt ?? Date.now(), queuePos: 0 })
          continue
        }
        const pos = pending.indexOf(job.promptId)
        if (pos !== -1) {
          if (job.queuePos !== pos + 1) store.patch(job, { status: 'queued', queuePos: pos + 1 })
          continue
        }
        const hist = await comfy(`/history/${job.promptId}`)
        const entry = hist[job.promptId]
        if (entry === undefined) {
          if (Date.now() - job.createdAt > 60000) store.patch(job, { status: 'error', error: 'ComfyUI lost this job (server restarted?)' })
          continue
        }
        await finishComfyJob(job, entry)
      }
    } catch {
      // Box unreachable: leave jobs as they are and try again next tick.
    } finally {
      reconciling = false
    }
  }

  async function finishComfyJob(job, entry) {
    const status = entry.status ?? {}
    if (status.status_str === 'error') {
      const err = (status.messages ?? []).find((m) => m[0] === 'execution_error')?.[1]
      const interrupted = (status.messages ?? []).some((m) => m[0] === 'execution_interrupted')
      const graph = graphs.get(job.promptId)
      // Models left resident by the previous job (e.g. ACE-Step before TripoSplat)
      // can starve the next one; unload everything and retry that job once.
      if (!interrupted && graph !== undefined && !job.oomRetried && /out of memory|OutOfMemory/i.test(String(err?.exception_message ?? ''))) {
        try {
          await comfy('/free', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }) })
          const out = await comfy('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: graph, client_id: clientId }) }, 60000)
          titles.set(out.prompt_id, titles.get(job.promptId))
          graphs.set(out.prompt_id, graph)
          titles.delete(job.promptId)
          graphs.delete(job.promptId)
          store.patch(job, { status: 'queued', promptId: out.prompt_id, oomRetried: true, stage: 'Retrying after freeing VRAM', progress: null, queuePos: null })
          return
        } catch {}
      }
      graphs.delete(job.promptId)
      store.patch(job, {
        status: interrupted ? 'cancelled' : 'error',
        error: interrupted ? 'Cancelled' : err ? `${err.node_type ?? ''}: ${err.exception_message ?? 'failed'}`.trim() : 'Failed',
        finishedAt: Date.now(),
      })
      titles.delete(job.promptId)
      return
    }
    const items = []
    for (const [nodeId, out] of Object.entries(entry.outputs ?? {})) {
      for (const value of Object.values(out)) {
        if (!Array.isArray(value)) continue
        for (const item of value) {
          if (item && typeof item === 'object' && typeof item.filename === 'string' && item.type === 'output') items.push({ nodeId, ...item })
        }
      }
    }
    const day = new Date().toISOString().slice(0, 10)
    const dir = join(OUT_DIR, day)
    mkdirSync(dir, { recursive: true })
    const outputs = []
    for (const item of items) {
      const q = new URLSearchParams({ filename: item.filename, subfolder: item.subfolder ?? '', type: 'output' })
      try {
        const res = await fetch(`${COMFY}/view?${q}`, { signal: AbortSignal.timeout(300000) })
        if (!res.ok) continue
        const local = join(dir, `${job.id.slice(0, 8)}_${item.filename}`)
        await writeFile(local, Buffer.from(await res.arrayBuffer()))
        outputs.push({ path: local, name: item.filename, kind: kindOf(local), node: titles.get(job.promptId)?.[item.nodeId] ?? item.nodeId })
      } catch {}
    }
    titles.delete(job.promptId)
    graphs.delete(job.promptId)
    store.patch(job, outputs.length > 0
      ? { status: 'done', outputs, finishedAt: Date.now(), progress: null, stage: null }
      : { status: 'error', error: 'Finished without output files', finishedAt: Date.now() })
  }

  function schedule() {
    clearInterval(reconcileTimer)
    reconcileTimer = setInterval(() => {
      if (store.jobs.some((j) => j.promptId && (j.status === 'queued' || j.status === 'running'))) {
        connectSocket()
        reconcile()
      }
    }, 2500)
  }

  // ── run ──────────────────────────────────────────────────────────────────
  async function submitComfy(job, tool, input) {
    try {
      const plan = tool.build(input)
      const prompt = await loadWorkflow(plan.workflow)
      if (VIDEO_UNET === 'gguf') adaptVideoUnet(prompt)
      for (const [nodeId, key, value] of plan.set) {
        if (prompt[nodeId] === undefined) throw new Error(`workflow ${plan.workflow} has no node ${nodeId}`)
        prompt[nodeId].inputs[key] = value
      }
      for (const [nodeId, key, local] of plan.images) {
        if (prompt[nodeId] === undefined) throw new Error(`workflow ${plan.workflow} has no node ${nodeId}`)
        prompt[nodeId].inputs[key] = await uploadToComfy(local)
      }
      const names = {}
      for (const [id, node] of Object.entries(prompt)) names[id] = node._meta?.title ?? node.class_type
      connectSocket()
      // ComfyUI applies /free between prompts, so a running job is not disturbed.
      if (plan.freeFirst) await comfy('/free', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }) })
      const out = await comfy('/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, client_id: clientId }) }, 60000)
      titles.set(out.prompt_id, names)
      graphs.set(out.prompt_id, prompt)
      store.patch(job, { status: 'queued', promptId: out.prompt_id, workflow: plan.workflow, nodeCount: Object.keys(prompt).length, queuePos: null })
    } catch (error) {
      store.patch(job, { status: 'error', error: String(error?.message ?? error), finishedAt: Date.now() })
    }
  }

  async function runKokoro(job, input) {
    while (kokoroBusy) await new Promise((r) => setTimeout(r, 500))
    kokoroBusy = true
    store.patch(job, { status: 'running', startedAt: Date.now(), stage: 'Synthesising on CPU' })
    const dir = join(OUT_DIR, new Date().toISOString().slice(0, 10))
    mkdirSync(dir, { recursive: true })
    const out = join(dir, `${job.id.slice(0, 8)}_kokoro_${input.params.voice || 'af_heart'}.wav`)
    const args = kokoroArgs(KOKORO, input, out)
    mkdirSync(KOKORO_HOME, { recursive: true })
    await new Promise((resolve) => {
      let stderr = ''
      const child = spawn(UV, args, { stdio: ['ignore', 'ignore', 'pipe'], env: kokoroEnv(KOKORO_HOME, UV) })
      job.pid = child.pid
      child.stderr.on('data', (d) => {
        stderr = (stderr + d).slice(-2000)
      })
      child.on('error', (e) => {
        // A missing binary reports itself as a bare "spawn uv ENOENT": name what was looked for.
        const error = e.code === 'ENOENT' ? `uv not found (${UV}): install it for the service account` : String(e.message)
        store.patch(job, { status: 'error', error, finishedAt: Date.now() })
        resolve()
      })
      child.on('close', (code) => {
        delete job.pid
        // The first error stands: the close event that follows a failed spawn carries only an exit code.
        if (job.status === 'cancelled' || job.status === 'error') return resolve()
        if (code === 0 && existsSync(out)) store.patch(job, { status: 'done', outputs: [{ path: out, name: basename(out), kind: 'audio' }], finishedAt: Date.now(), stage: null })
        else store.patch(job, { status: 'error', error: stderr.trim().split('\n').pop() || `kokoro exited ${code}`, finishedAt: Date.now() })
        resolve()
      })
    })
    kokoroBusy = false
  }

  async function run(body) {
    const tool = toolById(body.tool)
    if (tool === undefined) throw new Error('unknown tool')
    const prompt = String(body.prompt ?? '').trim()
    if (!tool.noPrompt && prompt === '') throw new Error('Write a prompt first')
    const refs = []
    for (const raw of Array.isArray(body.refs) ? body.refs : []) {
      const path = await ownedPath(raw)
      if (path === null) throw new Error(`reference not found: ${raw}`)
      refs.push(path)
    }
    const min = tool.refs?.min ?? 0
    const max = tool.refs?.max ?? 0
    if (refs.length < min) throw new Error(`${tool.label} needs ${min === 1 ? 'a reference' : `${min} references`}`)
    if (refs.length > max) refs.length = max
    const params = { ...(body.params ?? {}) }
    const count = Math.max(1, Math.min(4, Number(params.count) || 1))
    const batchId = randomUUID()
    const jobs = []
    for (let i = 0; i < count; i++) {
      const p = { ...params }
      p.seed = seedFor(p.seed, i)
      const job = {
        id: randomUUID(), batchId, tool: tool.id, cat: tool.cat, label: tool.label, prompt, params: p, refs,
        status: 'submitting', createdAt: Date.now(), updatedAt: Date.now(), eta: tool.eta, outputs: [], favorite: false,
      }
      store.add(job)
      jobs.push(job)
    }
    for (const job of jobs) {
      const input = { prompt, params: job.params, refs }
      if (tool.local) runKokoro(job, input)
      else await submitComfy(job, tool, input)
    }
    return jobs
  }

  async function cancel(job) {
    if (job.tool === 'kokoro') {
      if (job.pid) process.kill(job.pid)
      store.patch(job, { status: 'cancelled', error: 'Cancelled', finishedAt: Date.now() })
      return
    }
    if (job.status === 'queued') await comfy('/queue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ delete: [job.promptId] }) }).catch(() => {})
    if (job.status === 'running') await comfy('/interrupt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt_id: job.promptId }) }).catch(() => {})
    store.patch(job, { status: 'cancelled', error: 'Cancelled', finishedAt: Date.now() })
  }

  async function remove(job) {
    if (ACTIVE.has(job.status)) await cancel(job)
    for (const out of job.outputs ?? []) await unlink(out.path).catch(() => {})
    store.jobs = store.jobs.filter((j) => j !== job)
    store.save()
  }

  /** The models the enhancer's server lists (`GET <llmUrl>/models`). A server
   *  that is down, slow or failing yields an empty list: the page then shows no
   *  selector, and the enhancer's own error names the cause. */
  async function llmModels() {
    try {
      const res = await fetch(`${LLM}/models`, { signal: AbortSignal.timeout(4000) })
      if (!res.ok) return []
      const data = await res.json()
      const ids = Array.isArray(data?.data) ? data.data : []
      return [...new Set(ids.map((m) => String(m?.id ?? '').trim().slice(0, 120)).filter((id) => id !== ''))].sort().slice(0, 100)
    } catch {
      return []
    }
  }

  async function enhance(body) {
    const tool = toolById(body.tool)
    if (tool === undefined) throw new Error('unknown tool')
    const refs = []
    for (const raw of Array.isArray(body.refs) ? body.refs : []) {
      const path = await ownedPath(typeof raw === 'string' ? raw : raw?.path)
      if (path !== null) refs.push({ path, kind: kindOf(path), name: typeof raw?.name === 'string' ? raw.name.slice(0, 80) : '' })
    }
    const input = { prompt: String(body.prompt ?? ''), params: body.params && typeof body.params === 'object' ? body.params : {}, refs }
    const model = pickLlmModel(body.llmModel) // the page's choice for this request, else the host's default
    const req = enhanceRequest(tool, input)
    const images = []
    for (const ref of req.images) {
      const info = await stat(ref.path).catch(() => null)
      if (info === null || info.size > 12 * 1024 * 1024) continue
      const mime = TYPES[extname(ref.path).toLowerCase()] ?? 'image/png'
      images.push({ type: 'image_url', image_url: { url: `data:${mime};base64,${(await readFile(ref.path)).toString('base64')}` } })
    }
    const ask = (withImages) => fetch(`${LLM}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        ...(model ? { model } : {}),
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: withImages ? [...images, { type: 'text', text: req.user }] : req.user },
        ],
        max_tokens: req.maxTokens,
        temperature: 0.6,
        chat_template_kwargs: { enable_thinking: false },
      }),
    }).catch((error) => {
      // A hung server surfaces as a bare "The operation was aborted due to timeout"; the address is what tells it apart from the judge on the same box.
      if (error?.name === 'TimeoutError') throw new Error(`timeout: ${LLM} (no answer within 180000ms)`)
      throw error
    })
    let res = await ask(images.length > 0)
    // A text-only model rejects image parts; retry without them rather than fail.
    if (!res.ok && images.length > 0) res = await ask(false)
    if (!res.ok) throw new Error(`Prompt helper unavailable (the model server answered ${res.status}${model ? ` for ${model}` : ''})`)
    const data = await res.json()
    const raw = String(data.choices?.[0]?.message?.content ?? '')
    if (raw.trim() === '') throw new Error(model ? `Prompt helper returned nothing (model ${model})` : 'Prompt helper returned nothing and no model is chosen: pick one on the page or set GENERATIVE_LLM_MODEL')
    return finishEnhance(tool, input, req.info, raw)
  }

  async function status() {
    try {
      const [queue, stats] = await Promise.all([comfy('/queue', {}, 4000), comfy('/system_stats', {}, 4000)])
      const dev = stats.devices?.[0]
      return {
        online: true,
        comfy: COMFY,
        llm: { url: LLM, model: LLM_MODEL },
        videoUnet: VIDEO_UNET,
        running: (queue.queue_running ?? []).length,
        pending: (queue.queue_pending ?? []).length,
        gpu: dev ? { name: String(dev.name ?? '').replace(/^cuda:\d+\s*/, '').replace(/\s*:.*$/, ''), vramTotal: dev.vram_total, vramFree: dev.vram_free } : null,
      }
    } catch {
      return { online: false, comfy: COMFY, llm: { url: LLM, model: LLM_MODEL }, videoUnet: VIDEO_UNET }
    }
  }

  ctx.effect(() => () => {
    disposed = true
    clearInterval(reconcileTimer)
    clearTimeout(wsTimer)
    try {
      ws?.close()
    } catch {}
  }, 'dsh-generative: timers')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/generative',
    handler: async (req, res) => {
      if (!trusted(req, trustedHosts())) return json(res, 403, { error: 'forbidden' })
      await ready
      const url = new URL(req.url ?? '/', 'http://dsh.internal')
      const route = `${req.method} ${url.pathname}`
      try {
        switch (route) {
          case 'GET /generative/file': {
            const path = await ownedPath(url.searchParams.get('path'))
            return path === null ? json(res, 404, { error: 'not found' }) : serveFile(req, res, path)
          }
          case 'GET /generative/api/catalog':
            return json(res, 200, { ...publicCatalog(), outDir: OUT_DIR })
          case 'GET /generative/api/status':
            return json(res, 200, await status())
          case 'GET /generative/api/jobs':
            return json(res, 200, { jobs: store.jobs, now: Date.now() })
          case 'GET /generative/api/models':
            return json(res, 200, { url: LLM, model: LLM_MODEL, models: await llmModels() })
          case 'POST /generative/api/run':
            return json(res, 200, { jobs: await run(await readJson(req)) })
          case 'POST /generative/api/upload': {
            const ext = extname(url.searchParams.get('name') ?? '').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.png'
            const data = await readBody(req, MAX_UPLOAD)
            if (data.length === 0) throw new Error('empty upload')
            const hash = createHash('sha1').update(data).digest('hex').slice(0, 20)
            const path = join(UPLOAD_DIR, `${hash}${ext}`)
            if (!existsSync(path)) await writeFile(path, data)
            return json(res, 200, { path, kind: kindOf(path) })
          }
          case 'POST /generative/api/enhance':
            return json(res, 200, await enhance(await readJson(req)))
          case 'POST /generative/api/cancel':
          case 'POST /generative/api/delete':
          case 'POST /generative/api/favorite': {
            const body = await readJson(req)
            const job = store.get(body.id)
            if (job === undefined) return json(res, 404, { error: 'unknown job' })
            if (route.endsWith('cancel')) await cancel(job)
            else if (route.endsWith('delete')) await remove(job)
            else store.patch(job, { favorite: !job.favorite })
            return json(res, 200, { ok: true })
          }
          default:
            return json(res, 404, { error: 'not found' })
        }
      } catch (error) {
        return json(res, 400, { error: String(error?.message ?? error) })
      }
    },
  }), 'dsh-generative: routes')
}

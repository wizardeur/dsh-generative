#!/usr/bin/env node
/**
 * test-video-unet - the video UNET switch, both ways.
 *
 * The int8 video UNETs upstream ships are 20-21 GB; on a 16 GB card they do not
 * load. With GENERATIVE_VIDEO_UNET=gguf the host half rewrites the video graphs
 * before submission: an `UNETLoader` naming one of those files becomes
 * ComfyUI-GGUF's `UnetLoaderGGUF` with the Q4 file, and upstream's
 * `GGUFLoaderKJ` (KJNodes) becomes the same loader, so one node pack serves
 * every video tool. Without the setting nothing is rewritten.
 *
 * usage: node tests/test-video-unet.mjs   (exit 0 all legs green, 1 named failure)
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRATCH = join(HERE, '.scratch', `video-unet-${process.pid}`)
process.env.GENERATIVE_STATE_DIR = SCRATCH
process.env.COMFY_URL = 'http://127.0.0.1:9'
process.env.GENERATIVE_LLM_URL = 'http://127.0.0.1:9/v1'
process.env.GENERATIVE_VIDEO_UNET = 'gguf'
mkdirSync(SCRATCH, { recursive: true })

let failures = 0
const want = (cond, msg) => { if (cond) return; failures += 1; console.log(`MISMATCH ${msg}`) }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** A fresh copy of a bundled workflow, the way the host half loads it. */
const load = (rel) => {
  const [skill, , file] = rel.split('/')
  return JSON.parse(readFileSync(join(HERE, '..', 'workflows', skill, file), 'utf8'))
}
const VIDEO = [
  'minimax-h3-video/workflows/fasth3_t2v.api.json',
  'minimax-h3-video/workflows/fasth3_i2v.api.json',
  'minimax-h3-video/workflows/i2v_fl2va_int8.api.json',
  'minimax-h3-video/workflows/r2v_gguf_turbo.api.json',
  'minimax-h3-video/workflows/r2v_gguf_turbo_2ref.api.json',
]
const loaders = (graph) => Object.values(graph).filter((n) => /UNETLoader|UnetLoaderGGUF|GGUFLoaderKJ/.test(n.class_type ?? ''))
const others = (graph) => Object.fromEntries(Object.entries(graph).filter(([id]) => id !== '1'))

const { adaptVideoUnet, VIDEO_UNET_GGUF } = await import('../lib/tools.js')

// Text to video, and the fast image to video: the 21 GB int8 file becomes its Q4 GGUF.
for (const rel of [VIDEO[0], VIDEO[1]]) {
  const original = load(rel)
  const graph = adaptVideoUnet(load(rel))
  want(graph['1'].class_type === 'UnetLoaderGGUF' && same(graph['1'].inputs, { unet_name: 'fastvideo_fasth3_8step_v2_pruned-Q4_K_M.gguf' }),
    `${rel}: node 1 is UnetLoaderGGUF with the Q4_K_M file (got ${graph['1'].class_type} ${JSON.stringify(graph['1'].inputs)})`)
  want(same(others(graph), others(original)), `${rel}: every other node is untouched`)
}
// Image to video, the quality model: the 20 GB int8 file becomes its Q4 GGUF.
{
  const rel = VIDEO[2]
  const graph = adaptVideoUnet(load(rel))
  want(graph['1'].class_type === 'UnetLoaderGGUF' && graph['1'].inputs.unet_name === 'minimax_h3_fl2va_pruned-Q4_K.gguf',
    `${rel}: node 1 is UnetLoaderGGUF with the fl2va Q4 file (got ${graph['1'].class_type} ${JSON.stringify(graph['1'].inputs)})`)
}
// Reference to video: upstream's KJNodes loader becomes the same loader, with its pack-only options gone.
for (const rel of [VIDEO[3], VIDEO[4]]) {
  const original = load(rel)
  const graph = adaptVideoUnet(load(rel))
  want(graph['1'].class_type === 'UnetLoaderGGUF' && same(graph['1'].inputs, { unet_name: 'minimax_h3_ref2va_pruned-Q4_K.gguf' }),
    `${rel}: node 1 is UnetLoaderGGUF with the ref2va Q4 file (got ${graph['1'].class_type} ${JSON.stringify(graph['1'].inputs)})`)
  want(graph['2']?.class_type === 'LoraLoaderModelOnly' && same(graph['2'].inputs, original['2'].inputs), `${rel}: the LoRA node is untouched`)
}
// Every video workflow ends with exactly one GGUF loader and no loader from upstream.
for (const rel of VIDEO) {
  const found = loaders(adaptVideoUnet(load(rel)))
  want(found.length === 1 && found[0].class_type === 'UnetLoaderGGUF', `${rel}: exactly one loader, UnetLoaderGGUF (got ${found.map((n) => n.class_type).join(', ') || 'none'})`)
}
// No false rewrite: an image graph keeps its loader; applying twice changes nothing more.
{
  const original = load('krea2/workflows/krea2_t2i.api.json')
  want(same(adaptVideoUnet(load('krea2/workflows/krea2_t2i.api.json')), original), 'an image graph is left as it was')
  want(!(original['1'].inputs.unet_name in VIDEO_UNET_GGUF), 'the image UNET is not in the video map')
  const once = adaptVideoUnet(load(VIDEO[0]))
  want(same(adaptVideoUnet(load(VIDEO[0])), once) && same(adaptVideoUnet(once), once), 'the rewrite is idempotent')
}

// Through the route: what the plugin posts to ComfyUI carries the rewritten graph, and the status says so.
{
  const sent = []
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/prompt')) sent.push(JSON.parse(init.body).prompt)
    const stats = { devices: [{ name: 'cuda:0 Test', vram_total: 1, vram_free: 1 }] }
    const queue = { queue_running: [], queue_pending: [] }
    const reply = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) })
    if (String(url).endsWith('/system_stats')) return reply(stats)
    if (String(url).endsWith('/queue')) return reply(queue)
    const body = String(url).endsWith('/prompt') ? { prompt_id: 'p1', number: 0, node_errors: {} } : {}
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
  }
  const ctx = { effect(fn) { fn() }, get() { return undefined }, webServer: { register(route) { ctx.route = route; return () => {} } } }
  const plugin = await import('../lib/index.js')
  plugin.apply(ctx)
  const call = async (url, json) => {
    const req = { method: json === undefined ? 'GET' : 'POST', url, headers: { host: '127.0.0.1:3080' } }
    if (json !== undefined) {
      req.headers['content-type'] = 'application/json'
      req[Symbol.asyncIterator] = async function * () { yield Buffer.from(JSON.stringify(json)) }
    }
    const res = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
    await ctx.route.handler(req, res)
    let parsed = null
    try { parsed = JSON.parse(res.body) } catch { parsed = null }
    return { status: res.status, body: parsed }
  }
  const status = await call('/generative/api/status')
  want(status.status === 200 && status.body?.videoUnet === 'gguf', `status names the video UNET mode (got ${status.status} ${JSON.stringify(status.body?.videoUnet)})`)
  const run = await call('/generative/api/run', { tool: 'h3-t2v', prompt: 'a red fox in snow', params: { duration: 2 } })
  want(run.status === 200 && run.body?.jobs?.[0]?.status !== 'error', `the text to video job is accepted (got ${run.status} ${JSON.stringify(run.body?.error ?? run.body?.jobs?.[0]?.error)})`)
  want(sent.length === 1 && sent[0]['1']?.class_type === 'UnetLoaderGGUF', `the graph posted to ComfyUI loads the Q4 GGUF (posted ${sent.length}, node 1 is ${sent[0]?.['1']?.class_type})`)
}

rmSync(SCRATCH, { recursive: true, force: true })

// The other direction, in a child process (the setting is read once at boot):
// with no setting the graph goes to ComfyUI as upstream wrote it.
{
  const child = `
process.env.GENERATIVE_STATE_DIR = ${JSON.stringify(SCRATCH)}
process.env.COMFY_URL = 'http://127.0.0.1:9'
delete process.env.GENERATIVE_VIDEO_UNET
const sent = []
globalThis.fetch = async (url, init = {}) => {
  if (String(url).endsWith('/prompt')) sent.push(JSON.parse(init.body).prompt)
  const body = String(url).endsWith('/prompt') ? { prompt_id: 'p1', number: 0, node_errors: {} } : { devices: [], queue_running: [], queue_pending: [] }
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
}
const plugin = await import(${JSON.stringify(join(HERE, '..', 'lib', 'index.js'))})
let dispose = () => {}
const ctx = { effect(fn) { dispose = fn() || dispose }, get() { return undefined }, webServer: { register(route) { ctx.route = route; return () => {} } } }
plugin.apply(ctx)
const req = { method: 'POST', url: '/generative/api/run', headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
  async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ tool: 'h3-t2v', prompt: 'a red fox in snow', params: { duration: 2 } })) } }
const res = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
await ctx.route.handler(req, res)
const st = { method: 'GET', url: '/generative/api/status', headers: { host: '127.0.0.1:3080' } }
const res2 = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
await ctx.route.handler(st, res2)
dispose()
process.stdout.write(JSON.stringify({ node: sent[0]?.['1']?.class_type, file: sent[0]?.['1']?.inputs?.unet_name, videoUnet: JSON.parse(res2.body).videoUnet }) + '\\n', () => process.exit(0))
`
  const env = { ...process.env }
  delete env.GENERATIVE_VIDEO_UNET
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', child], { encoding: 'utf8', env, timeout: 20000 })
  const out = (run.stdout || '').trim().split('\n').at(-1)
  let report = null
  try { report = JSON.parse(out) } catch { report = null }
  want(report !== null, `the child process reported (stderr: ${(run.stderr || '').slice(0, 200)})`)
  want(report?.node === 'UNETLoader' && report?.file === 'fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors' && report?.videoUnet === '',
    `without the setting the graph keeps upstream's loader and the status says so (got ${JSON.stringify(report)})`)
}

rmSync(SCRATCH, { recursive: true, force: true })
console.log(failures === 0 ? 'OK' : `MISMATCH ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)

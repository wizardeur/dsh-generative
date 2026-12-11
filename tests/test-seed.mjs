#!/usr/bin/env node
/**
 * test-seed - every seed the plugin writes stays inside the node's limit.
 *
 * The SeedVR2 upscaler takes a seed up to 4294967295. Upstream drew random
 * seeds from 48 bits, so the upscale tools failed ComfyUI's validation nearly
 * every time they were clicked (2026-12-11). Every seed now comes from
 * `seedFor`: random ones inside the range, typed ones kept when inside and
 * refused by name when not, and a batch advances and rotates at the ceiling.
 *
 * Both directions: the unit function, and the graphs the plugin posts.
 *
 * usage: node tests/test-seed.mjs   (exit 0 all legs green, 1 named failure)
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRATCH = join(HERE, '.scratch', `seed-${process.pid}`)
process.env.GENERATIVE_STATE_DIR = SCRATCH
process.env.COMFY_URL = 'http://127.0.0.1:9'
process.env.GENERATIVE_LLM_URL = 'http://127.0.0.1:9/v1'
delete process.env.GENERATIVE_VIDEO_UNET
mkdirSync(SCRATCH, { recursive: true })

let failures = 0
const want = (cond, msg) => { if (cond) return; failures += 1; console.log(`MISMATCH ${msg}`) }

const { SEED_MAX, seedFor } = await import('../lib/tools.js')

// The function.
want(SEED_MAX === 4294967295, `the ceiling is the upscaler node's maximum (got ${SEED_MAX})`)
want(seedFor(7) === 7 && seedFor(7, 2) === 9, 'a typed seed is kept and advances per image of a batch')
want(seedFor(SEED_MAX, 1) === 0, 'a batch rotates at the ceiling instead of going past it')
want(seedFor('42') === 42, 'a seed typed as text is read as a number')
const refused = `Seed must be a whole number between 0 and ${SEED_MAX}`
for (const bad of [SEED_MAX + 1, -1, 1.5, 'abc', Number.MAX_SAFE_INTEGER]) {
  let message = ''
  try { seedFor(bad) } catch (error) { message = error.message }
  want(message === refused, `seed ${JSON.stringify(bad)} is refused by name (got "${message}")`)
}
let randomsInside = true
for (let i = 0; i < 5000; i++) {
  const seed = seedFor(i % 3 === 0 ? null : i % 3 === 1 ? undefined : '')
  if (!Number.isInteger(seed) || seed < 0 || seed > SEED_MAX) randomsInside = false
}
want(randomsInside, '5000 random seeds are integers inside the range')

// The graphs.
const posted = []
globalThis.fetch = async (url, init = {}) => {
  if (String(url).endsWith('/prompt')) posted.push(JSON.parse(init.body).prompt)
  const path = String(url)
  const body = path.endsWith('/prompt') ? { prompt_id: 'p1', number: 0, node_errors: {} }
    : path.endsWith('/upload/image') ? { name: 'gen_test.png', subfolder: '', type: 'input' }
      : path.endsWith('/queue') ? { queue_running: [], queue_pending: [] }
        : path.endsWith('/system_stats') ? { devices: [] } : {}
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
}
const ctx = { effect(fn) { fn() }, get() { return undefined }, webServer: { register(route) { ctx.route = route; return () => {} } } }
const plugin = await import('../lib/index.js')
plugin.apply(ctx)
mkdirSync(join(SCRATCH, 'uploads'), { recursive: true })
const ref = join(SCRATCH, 'uploads', 'ref.png')
writeFileSync(ref, Buffer.from('89504e470d0a1a0a', 'hex'))
const call = async (json) => {
  const req = { method: 'POST', url: '/generative/api/run', headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(json)) } }
  const res = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
  await ctx.route.handler(req, res)
  let parsed = null
  try { parsed = JSON.parse(res.body) } catch { parsed = null }
  return { status: res.status, body: parsed }
}
const inside = (seed) => Number.isInteger(seed) && seed >= 0 && seed <= SEED_MAX

// The upscaler with no typed seed, five batches of four: every posted seed is inside the range.
for (let round = 0; round < 5; round++) {
  const out = await call({ tool: 'upscale-image', prompt: '', params: { resolution: 1080, count: 4 }, refs: [ref] })
  want(out.status === 200 && out.body?.jobs?.length === 4, `upscale batch ${round} is accepted (got ${out.status} ${JSON.stringify(out.body?.error ?? '')})`)
}
const upscaleSeeds = posted.filter((g) => g['20']?.class_type === 'SeedVR2VideoUpscaler').map((g) => g['20'].inputs.seed)
want(upscaleSeeds.length === 20, `twenty upscaler graphs were posted (got ${upscaleSeeds.length})`)
want(upscaleSeeds.every(inside), `every random upscaler seed is inside 0..${SEED_MAX} (largest ${Math.max(...upscaleSeeds)}, smallest ${Math.min(...upscaleSeeds)})`)

// A typed seed above the ceiling is refused before anything reaches ComfyUI.
const before = posted.length
const tooBig = await call({ tool: 'upscale-image', prompt: '', params: { resolution: 1080, seed: SEED_MAX + 1 }, refs: [ref] })
want(tooBig.status === 400 && tooBig.body?.error === refused, `a seed above the ceiling is refused by name (got ${tooBig.status} ${tooBig.body?.error})`)
want(posted.length === before, 'nothing was posted to ComfyUI for the refused seed')

// A typed seed inside the range is kept exactly, and a batch advances it.
const typed = await call({ tool: 'h3-t2v', prompt: 'a red fox in snow', params: { duration: 2, count: 3, seed: 123 } })
want(typed.status === 200, `a typed seed inside the range is accepted (got ${typed.status} ${typed.body?.error})`)
const foxSeeds = posted.slice(before).filter((g) => g['20']?.inputs?.noise_seed !== undefined).map((g) => g['20'].inputs.noise_seed)
want(JSON.stringify(foxSeeds) === JSON.stringify([123, 124, 125]), `the batch uses 123, 124, 125 (got ${JSON.stringify(foxSeeds)})`)

rmSync(SCRATCH, { recursive: true, force: true })
console.log(failures === 0 ? 'OK' : `MISMATCH ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)

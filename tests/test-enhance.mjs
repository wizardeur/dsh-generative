#!/usr/bin/env node
/**
 * test-enhance - the prompt enhancer names its model, on a fake model server.
 *
 * Upstream wrote the enhancer for a llama.cpp server holding one model, so
 * its request carried no `model`. The vLLM server we run answers such a
 * request with 200 and an empty message (measured 2026-12-11), so the model
 * is now chosen per request: the page's choice, else the host's default,
 * else nothing.
 *
 * Both directions: the default is sent, the page's choice overrides it, a
 * blank choice falls back, and with no model anywhere the field is left out
 * (a child process, because the default is read once at boot); the listing
 * is sorted and empty when the server fails; an empty answer and a failing
 * server are both named.
 *
 * usage: node tests/test-enhance.mjs   (exit 0 all legs green, 1 named failure)
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRATCH = join(HERE, '.scratch', `enhance-${process.pid}`)
process.env.GENERATIVE_STATE_DIR = SCRATCH
process.env.COMFY_URL = 'http://127.0.0.1:9'
process.env.GENERATIVE_LLM_URL = 'http://llm.test/v1'
process.env.GENERATIVE_LLM_MODEL = 'default-model'
mkdirSync(SCRATCH, { recursive: true })

let failures = 0
const want = (cond, msg) => { if (cond) return; failures += 1; console.log(`MISMATCH ${msg}`) }

/** What the model server was asked; what it answers next. */
const seen = []
let reply = { status: 200, body: { model: 'default-model', choices: [{ message: { content: 'A red bicycle by a white wall' } }] } }
let listReply = { status: 200, body: { data: [{ id: 'zeta' }, { id: 'alpha' }, { id: 'alpha' }, { id: '' }] } }
globalThis.fetch = async (url, init) => {
  seen.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null })
  const out = String(url).endsWith('/models') ? listReply : reply
  return { ok: out.status >= 200 && out.status < 300, status: out.status, json: async () => out.body }
}

const ctx = { route: null, effect(fn) { fn() }, get() { return undefined }, webServer: { register(route) { ctx.route = route; return () => {} } } }
const plugin = await import('../lib/index.js')
plugin.apply(ctx)

/** One loopback request through the captured route; `json` becomes its body. */
async function request(url, json) {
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

const ENHANCE = '/generative/api/enhance'
const ask = (extra) => request(ENHANCE, { tool: 'krea2', prompt: 'a red bicycle', ...extra })
const lastChat = () => seen.filter((s) => s.url === 'http://llm.test/v1/chat/completions').at(-1)?.body

// AC2: the listing is the server's ids, sorted, without duplicates or blanks, next to the default.
const list = await request('/generative/api/models')
want(list.status === 200 && list.body?.model === 'default-model' && list.body?.url === 'http://llm.test/v1',
  `models answers the default and the server (got ${list.status} ${JSON.stringify(list.body)})`)
want(JSON.stringify(list.body?.models) === JSON.stringify(['alpha', 'zeta']),
  `models are sorted, deduplicated and blank-free (got ${JSON.stringify(list.body?.models)})`)

// AC2, the other direction: a failing or unreachable server gives an empty list, not an error.
listReply = { status: 500, body: { error: 'boom' } }
const failing = await request('/generative/api/models')
want(failing.status === 200 && JSON.stringify(failing.body?.models) === '[]',
  `a failing model server yields an empty listing with 200 (got ${failing.status} ${JSON.stringify(failing.body)})`)
const realFetch = globalThis.fetch
globalThis.fetch = async () => { throw new Error('ECONNREFUSED') }
const down = await request('/generative/api/models')
want(down.status === 200 && JSON.stringify(down.body?.models) === '[]',
  `an unreachable model server yields an empty listing with 200 (got ${down.status})`)
globalThis.fetch = realFetch

// AC1: the default is sent.
const byDefault = await ask()
want(byDefault.status === 200 && typeof byDefault.body?.prompt === 'string' && byDefault.body.prompt !== '',
  `enhance answers a rewritten prompt (got ${byDefault.status} ${byDefault.body?.error ?? ''})`)
want(lastChat()?.model === 'default-model', `the request names the host's default model (got ${JSON.stringify(lastChat()?.model)})`)

// AC1: the page's choice overrides the default for that call.
await ask({ llmModel: 'page-model' })
want(lastChat()?.model === 'page-model', `the page's choice is sent (got ${JSON.stringify(lastChat()?.model)})`)
await ask({ llmModel: '   ' })
want(lastChat()?.model === 'default-model', `a blank choice falls back to the default (got ${JSON.stringify(lastChat()?.model)})`)

// An empty answer and a failing server both name what was asked.
reply = { status: 200, body: { choices: [{ message: { content: '   ' } }] } }
const empty = await ask({ llmModel: 'page-model' })
want(empty.status === 400 && String(empty.body?.error).includes('model page-model'),
  `an empty answer names the model that gave it (got ${empty.status} ${empty.body?.error})`)
reply = { status: 503, body: {} }
const off = await ask()
want(off.status === 400 && String(off.body?.error).includes('503') && String(off.body?.error).includes('default-model'),
  `a failing server is named with its status and the model (got ${off.status} ${off.body?.error})`)

rmSync(SCRATCH, { recursive: true, force: true })

// AC1, the third direction: with no model chosen anywhere the field is left out,
// so a server holding one model keeps picking its own. The default is read once
// at boot, so this leg runs the plugin in a child process without the variable.
{
  const child = `
process.env.GENERATIVE_STATE_DIR = ${JSON.stringify(SCRATCH)}
process.env.COMFY_URL = 'http://127.0.0.1:9'
process.env.GENERATIVE_LLM_URL = 'http://llm.test/v1'
delete process.env.GENERATIVE_LLM_MODEL
let captured = null
globalThis.fetch = async (url, init) => {
  captured = { url: String(url), body: init?.body ? JSON.parse(init.body) : null }
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '' } }] }) }
}
const plugin = await import(${JSON.stringify(join(HERE, '..', 'lib', 'index.js'))})
let dispose = () => {}
const ctx = { effect(fn) { dispose = fn() || dispose }, get() { return undefined }, webServer: { register(route) { ctx.route = route; return () => {} } } }
plugin.apply(ctx)
const req = { method: 'POST', url: '/generative/api/enhance', headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
  async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ tool: 'krea2', prompt: 'a red bicycle' })) } }
const res = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
await ctx.route.handler(req, res)
dispose()
process.stdout.write(JSON.stringify({ hasModel: Object.hasOwn(captured.body, 'model'), status: res.status, error: JSON.parse(res.body).error }) + '\\n', () => process.exit(0))
`
  const env = { ...process.env }
  delete env.GENERATIVE_LLM_MODEL
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', child], { encoding: 'utf8', env, timeout: 20000 })
  const out = (run.stdout || '').trim().split('\n').at(-1)
  let report = null
  try { report = JSON.parse(out) } catch { report = null }
  want(report !== null, `the child process reported (stderr: ${(run.stderr || '').slice(0, 200)})`)
  want(report?.hasModel === false, `with no model anywhere the request carries no model field (got ${JSON.stringify(report)})`)
  want(report?.status === 400 && String(report?.error).includes('no model is chosen'),
    `an empty answer then says that no model is chosen (got ${report?.status} ${report?.error})`)
}

rmSync(SCRATCH, { recursive: true, force: true })
console.log(failures === 0 ? 'OK' : `MISMATCH ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)

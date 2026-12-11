#!/usr/bin/env node
/**
 * test-enhance-timeout - a hung model server is named, not just "timeout".
 *
 * The vLLM on rtx5090 serves the enhancer AND the judge that grades board
 * cards. When it hangs, the operator saw only "The operation was aborted due
 * to timeout" and could not tell which of the two failed (card dcb24bca). The
 * enhancer's timeout now carries the address it waited on.
 *
 * Both directions: a server that accepts and never answers yields an error
 * naming that server's address; a server that answers normally is untouched;
 * a timeout is named by the address the request actually went to, so a
 * second host reports itself and not the first (a hard-coded address fails
 * that leg).
 *
 * The fake servers are real TCP sockets, because only a real abort produces
 * a real TimeoutError.
 *
 * usage: node tests/test-enhance-timeout.mjs   (exit 0 all legs green, 1 named failure)
 */
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRATCH = join(HERE, '.scratch', `enhance-timeout-${process.pid}`)
mkdirSync(SCRATCH, { recursive: true })

let failures = 0
const want = (cond, msg) => { if (cond) return; failures += 1; console.log(`MISMATCH ${msg}`) }

/** A server that accepts the connection and never answers a request. */
const silent = () => new Promise((resolve) => {
  const server = createServer(() => { /* never respond: the client must time out */ })
  server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/v1` }))
})
/** A server that answers every chat completion with a rewritten prompt. */
const answering = () => new Promise((resolve) => {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: 'A red bicycle by a white wall' } }] }))
  })
  server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/v1` }))
})

/**
 * Run the plugin in a child process against `llmUrl`, with the enhance
 * timeout shortened through the same AbortSignal.timeout the plugin uses, so
 * the leg costs 300ms instead of 180s. The child reports the HTTP answer.
 */
async function enhanceAgainst(llmUrl, timeoutMs = 180000) {
  const child = `
import { pathToFileURL } from 'node:url'
process.env.GENERATIVE_STATE_DIR = ${JSON.stringify(SCRATCH)}
process.env.COMFY_URL = 'http://127.0.0.1:9'
process.env.GENERATIVE_LLM_URL = ${JSON.stringify(llmUrl)}
process.env.GENERATIVE_LLM_MODEL = 'default-model'
const real = AbortSignal.timeout.bind(AbortSignal)
AbortSignal.timeout = (ms) => real(${timeoutMs})
const plugin = await import(pathToFileURL(${JSON.stringify(join(HERE, '..', 'lib', 'index.js'))}).href)
let dispose = () => {}
const ctx = { effect(fn) { dispose = fn() || dispose }, get() { return undefined }, webServer: { register(route) { ctx.route = route; return () => {} } } }
plugin.apply(ctx)
const req = { method: 'POST', url: '/generative/api/enhance', headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
  async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ tool: 'krea2', prompt: 'a red bicycle' })) } }
const res = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
await ctx.route.handler(req, res)
dispose()
const parsed = JSON.parse(res.body)
process.stdout.write(JSON.stringify({ status: res.status, error: parsed.error ?? null, prompt: parsed.prompt ?? null }) + '\\n', () => process.exit(0))
`
  const run = await new Promise((resolve) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', child], { encoding: 'utf8' })
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => { out += d })
    p.stderr.on('data', (d) => { err += d })
    p.on('close', () => resolve({ out, err }))
  })
  const line = (run.out || '').trim().split('\n').at(-1)
  let report = null
  try { report = JSON.parse(line) } catch { report = null }
  return { report, stderr: run.err }
}

const servers = []
try {
  // AC1: a server that accepts and never answers - the error names its address.
  const hung = await silent()
  servers.push(hung)
  const timedOut = await enhanceAgainst(hung.url, 300)
  want(timedOut.report !== null, `the child process reported (stderr: ${(timedOut.stderr || '').slice(0, 300)})`)
  const message = String(timedOut.report?.error ?? '')
  want(timedOut.report?.status === 400, `a hung server answers 400 (got ${timedOut.report?.status})`)
  want(message.includes(hung.url), `the timeout names the model server address ${hung.url} (got ${JSON.stringify(message)})`)
  want(/^timeout: /.test(message), `the message has the shape "timeout: <llmUrl>" (got ${JSON.stringify(message)})`)
  // The falsifier, stated as an assertion: a message that only says "timeout" passes nothing.
  want(!/^(the operation was aborted|timeout)$/i.test(message.trim()), `the message is not a bare "timeout" (got ${JSON.stringify(message)})`)

  // AC1, the other direction: a server that answers is untouched - no address leaks into a success.
  const live = await answering()
  servers.push(live)
  const ok = await enhanceAgainst(live.url, 5000)
  want(ok.report?.status === 200 && ok.report?.prompt === 'A red bicycle by a white wall',
    `an answering server still rewrites the prompt (got ${ok.report?.status} ${JSON.stringify(ok.report?.error ?? ok.report?.prompt)})`)

  // The falsifier: a second host reports ITSELF, so a hard-coded address fails here.
  const second = await silent()
  servers.push(second)
  const other = await enhanceAgainst(second.url, 300)
  const otherMessage = String(other.report?.error ?? '')
  want(otherMessage.includes(second.url), `a second host's timeout names the second host ${second.url} (got ${JSON.stringify(otherMessage)})`)
  want(!otherMessage.includes(hung.url), `a second host's timeout does not name the first host ${hung.url} (got ${JSON.stringify(otherMessage)})`)

  // AC1: an unreachable server is not a timeout, and is not dressed up as one.
  const refused = await enhanceAgainst('http://127.0.0.1:9/v1', 300)
  const refusedMessage = String(refused.report?.error ?? '')
  want(refused.report?.status === 400 && !refusedMessage.startsWith('timeout: '),
    `a refused connection stays a connection error, not a timeout (got ${JSON.stringify(refusedMessage)})`)
} finally {
  for (const { server } of servers) await new Promise((resolve) => server.close(resolve))
  rmSync(SCRATCH, { recursive: true, force: true })
}

console.log(failures === 0 ? 'OK' : `MISMATCH ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)

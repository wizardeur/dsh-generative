#!/usr/bin/env node
/**
 * test-host - the host half's request fence, on a fake context, no network.
 *
 * The fence decides with three inputs: the request's Host (loopback, or a
 * host the web startup declared with --trusted-host), its Origin (equal to
 * the Host when present) and Sec-Fetch-Site (never cross-site). The declared
 * hosts are read from the service that carries them when the REQUEST is
 * served, never once when the plugin applies:
 *
 *   - the harness renamed that service (`webRuntime` became `webStartup`), and
 *     a value read once at apply stays empty forever when the name does not
 *     match: every front-door request answered 403 on 2026-12-11
 *   - a service may not exist yet when a plugin applies.
 *
 * Both directions: the declared host passes, a foreign host, a foreign origin
 * and a service that is absent all refuse with 403; the old name still works.
 *
 * usage: node scripts/test-host.mjs   (exit 0 all legs green, 1 named failure)
 */
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
// Everything the plugin writes stays inside the repository, under a scratch
// directory removed on exit. The ComfyUI and LLM endpoints point at a closed
// port, so `status` answers `online: false` without a network round trip.
const SCRATCH = join(HERE, '.scratch', `host-${process.pid}`)
process.env.GENERATIVE_STATE_DIR = SCRATCH
process.env.COMFY_URL = 'http://127.0.0.1:9'
process.env.GENERATIVE_LLM_URL = 'http://127.0.0.1:9/v1'
mkdirSync(SCRATCH, { recursive: true })

let failures = 0
const want = (cond, msg) => { if (cond) return; failures += 1; console.log(`MISMATCH ${msg}`); }

/** A cordis context with only what the host half touches: effect runs the
 *  registration at once, `get` answers from `services`, webServer captures
 *  the one route. `services` is a function, so a test can make a service
 *  appear after `apply` has run. */
function contextOf(services) {
  const ctx = {
    route: null,
    effect(fn) { fn(); },
    get(name) { return services()[name]; },
    webServer: {
      register(route) { ctx.route = route; return () => {}; },
    },
  }
  return ctx
}

/** One request through the captured route. */
async function request(ctx, { host, origin, site = 'same-origin', method = 'GET', url = '/generative/api/status' }) {
  const headers = { host }
  if (origin !== undefined) headers.origin = origin
  if (site !== undefined) headers['sec-fetch-site'] = site
  const req = { method, url, headers }
  const res = {
    status: null, body: null,
    writeHead(status, outHeaders) { this.status = status; this.headers = outHeaders; },
    end(body) { this.body = body; },
  }
  await ctx.route.handler(req, res)
  let parsed = null
  try { parsed = JSON.parse(res.body); } catch { parsed = null; }
  return { status: res.status, body: parsed }
}

const HOST = 'eagle.lhst.net'
const plugin = await import('../lib/index.js')

rmSync(SCRATCH, { recursive: true, force: true })
mkdirSync(SCRATCH, { recursive: true })
process.exitCode = failures === 0 ? 0 : 1

/* ---- the harness in production: the service is named webStartup ---------- */
{
  let late = false
  const ctx = contextOf(() => (late ? { webStartup: { trustedHosts: [HOST] } } : {}))
  plugin.apply(ctx)
  want(ctx.route !== null && ctx.route.kind === 'prefix' && ctx.route.path === '/generative',
    'the plugin registers one prefix route, /generative')

  // The service did not exist when the plugin applied (the harness provides
  // it later); it exists when the request is served.
  late = true
  const declared = await request(ctx, { host: HOST, origin: `https://${HOST}` })
  want(declared.status === 200 && declared.body?.online === false,
    `a declared host with a matching origin is served (got ${declared.status} ${declared.body?.error ?? ''})`)
  const foreign = await request(ctx, { host: 'evil.example', origin: 'https://evil.example' })
  want(foreign.status === 403 && foreign.body?.error === 'forbidden', 'a host that was not declared is refused with 403')
  const crossOrigin = await request(ctx, { host: HOST, origin: 'https://evil.example' })
  want(crossOrigin.status === 403, 'an origin that differs from the host is refused')
  const crossSite = await request(ctx, { host: HOST, origin: `https://${HOST}`, site: 'cross-site' })
  want(crossSite.status === 403, 'a cross-site request is refused')
  const loopback = await request(ctx, { host: '127.0.0.1:3080' })
  want(loopback.status === 200, 'the loopback host is always served')
}

/* ---- an older harness: the service is named webRuntime -------------------- */
{
  const ctx = contextOf(() => ({ webRuntime: { trustedHosts: [HOST] } }))
  plugin.apply(ctx)
  const old = await request(ctx, { host: HOST, origin: `https://${HOST}` })
  want(old.status === 200, `the old service name still declares trusted hosts (got ${old.status})`)
}

/* ---- no service at all: fail closed --------------------------------------- */
{
  const ctx = contextOf(() => ({}))
  plugin.apply(ctx)
  const none = await request(ctx, { host: HOST, origin: `https://${HOST}` })
  want(none.status === 403 && none.body?.error === 'forbidden', 'with no declared hosts a public host is refused, never guessed')
  const local = await request(ctx, { host: 'localhost:3080' })
  want(local.status === 200, 'with no declared hosts the loopback still works')
}

rmSync(SCRATCH, { recursive: true, force: true })
console.log(failures === 0 ? 'OK' : `MISMATCH ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)

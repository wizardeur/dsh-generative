#!/usr/bin/env node
/**
 * test-state-dir - where the plugin keeps its state, in child processes (the
 * directory is resolved when the module loads, so each case is one node).
 *
 *   GENERATIVE_STATE_DIR            wins over everything
 *   DSH_HOME alone                  the state goes to $DSH_HOME/generative
 *   neither                         ~/.dsh/generative, as upstream
 *   HOME not writable + DSH_HOME    still no throw: the production failure of
 *                                   2026-12-11 was mkdir '~/.dsh/generative'
 *                                   under /opt/dsh-nerve
 *
 * usage: node tests/test-state-dir.mjs   (exit 0 all legs green, 1 failure)
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRATCH = join(HERE, '.scratch', `state-${process.pid}`)
mkdirSync(SCRATCH, { recursive: true })

let failures = 0
const want = (cond, msg) => { if (cond) return; failures += 1; console.log(`MISMATCH ${msg}`); }

// The plugin, applied on a context with only what apply() touches. The module
// creates its directories at apply; the process exits at once because apply
// also arms timers.
const CHILD = `
const plugin = await import(${JSON.stringify(join(HERE, '..', 'lib', 'index.js'))})
const ctx = { effect(fn) { fn() }, get() { return undefined }, webServer: { register() { return () => {} } } }
plugin.apply(ctx)
process.exit(0)
`
const base = { ...process.env, COMFY_URL: 'http://127.0.0.1:9', GENERATIVE_LLM_URL: 'http://127.0.0.1:9/v1' }
delete base.GENERATIVE_STATE_DIR
delete base.DSH_HOME
const run = (env) => spawnSync(process.execPath, ['--input-type=module', '-e', CHILD], { env: { ...base, ...env }, encoding: 'utf8' })

// 1. GENERATIVE_STATE_DIR wins.
const a = join(SCRATCH, 'explicit'), h = join(SCRATCH, 'home-a')
let r = run({ GENERATIVE_STATE_DIR: a, DSH_HOME: h })
want(r.status === 0, `explicit state dir: the plugin applies (exit ${r.status}: ${r.stderr.split('\n')[0]})`)
want(existsSync(join(a, 'uploads')), 'GENERATIVE_STATE_DIR is used even when DSH_HOME is set')
want(!existsSync(join(h, 'generative')), 'the harness home is not used when GENERATIVE_STATE_DIR names a directory')

// 2. DSH_HOME alone.
const h2 = join(SCRATCH, 'home-b')
r = run({ DSH_HOME: h2 })
want(r.status === 0 && existsSync(join(h2, 'generative', 'uploads')), 'with DSH_HOME alone the state goes to $DSH_HOME/generative')

// 3. Neither: ~/.dsh/generative, as upstream.
const h3 = join(SCRATCH, 'home-c')
mkdirSync(h3, { recursive: true })
r = run({ HOME: h3 })
want(r.status === 0 && existsSync(join(h3, '.dsh', 'generative', 'uploads')), 'with neither variable the state goes to ~/.dsh/generative')

// 4. The production shape: HOME cannot be written, DSH_HOME can.
const locked = join(SCRATCH, 'home-locked'), h4 = join(SCRATCH, 'home-d')
mkdirSync(locked, { recursive: true })
chmodSync(locked, 0o555)
r = run({ HOME: locked, DSH_HOME: h4 })
want(r.status === 0, `an unwritable HOME with DSH_HOME set does not throw (exit ${r.status}: ${r.stderr.split('\n')[0]})`)
want(existsSync(join(h4, 'generative', 'uploads')), 'the state went under the harness home')
chmodSync(locked, 0o755)

// 5. The other direction: an unwritable HOME and no DSH_HOME is the failure
//    upstream has (the plugin cannot create its state): it must fail loud.
const h5 = join(SCRATCH, 'home-e')
mkdirSync(h5, { recursive: true })
chmodSync(h5, 0o555)
r = run({ HOME: h5 })
want(r.status !== 0, 'with nothing writable the plugin fails loudly instead of running without its state')
chmodSync(h5, 0o755)

rmSync(SCRATCH, { recursive: true, force: true })
console.log(failures === 0 ? 'OK' : `MISMATCH ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)

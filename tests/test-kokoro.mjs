#!/usr/bin/env node
/**
 * test-kokoro - the local voice tool runs the way a dsh host needs it to.
 *
 * Kokoro is the one tool that does not go through ComfyUI: the host half spawns
 * `uv run --script` on the dsh host's CPU. On 2026-12-11 it answered only
 * "kokoro exited -2" on staging: uv was not installed, the voice script's HOME
 * was the service account's read-only one, its dependencies were unpinned and
 * its model files were downloaded without a checksum.
 *
 * Both directions: the environment and the arguments the process gets, the lock
 * file and the pins, and through the route a missing uv (a named error) and a
 * stand-in uv that records what it was given (a finished job).
 *
 * usage: node tests/test-kokoro.mjs   (exit 0 all legs green, 1 named failure)
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PKG = join(HERE, '..')
const SCRATCH = join(HERE, '.scratch', `kokoro-${process.pid}`)
let failures = 0
const want = (cond, msg) => { if (cond) return; failures += 1; console.log(`MISMATCH ${msg}`) }

mkdirSync(SCRATCH, { recursive: true })
process.env.GENERATIVE_STATE_DIR = join(SCRATCH, 'state')
process.env.COMFY_URL = 'http://127.0.0.1:9'
const { kokoroEnv, kokoroArgs } = await import('../lib/index.js')

// The environment the voice process gets.
{
  const env = kokoroEnv('/state/kokoro-home', '/svc/.local/bin/uv', { PATH: '/usr/bin:/bin', HOME: '/readonly', DSH_HOME: '/harness' })
  want(env.HOME === '/state/kokoro-home', `the process gets its own writable HOME (got ${env.HOME})`)
  want(env.PATH === '/svc/.local/bin:/usr/bin:/bin', `uv's directory comes first on PATH (got ${env.PATH})`)
  want(env.UV_PYTHON_DOWNLOADS === 'never' && env.UV_LINK_MODE === 'copy' && env.UV_NO_PROGRESS === '1', 'no Python download, a copy out of the cache, no progress output')
  want(env.DSH_HOME === '/harness', 'the rest of the environment is passed through')
  const onPath = kokoroEnv('/h', 'uv', { PATH: '/usr/bin' })
  want(onPath.PATH === '.:/usr/bin', `a bare uv name keeps PATH as it was, up to the working directory (got ${onPath.PATH})`)
}
// The arguments.
{
  const args = kokoroArgs('/pkg/scripts/kokoro_tts.py', { prompt: 'Hello there', params: { voice: 'bf_emma', speed: 1.2 } }, '/out/a.wav')
  want(args.slice(0, 4).join(' ') === 'run --script --frozen /pkg/scripts/kokoro_tts.py', `the script runs from its lock only (got ${args.slice(0, 4).join(' ')})`)
  const at = (flag) => args[args.indexOf(flag) + 1]
  want(at('--text') === 'Hello there' && at('--voice') === 'bf_emma' && at('--speed') === '1.2' && at('--out') === '/out/a.wav', 'text, voice, speed and output are passed')
}
// The pins and the lock.
{
  const script = readFileSync(join(PKG, 'scripts', 'kokoro_tts.py'), 'utf8')
  const header = script.match(/# dependencies = \[([^\]]*)\]/)?.[1] ?? ''
  const deps = [...header.matchAll(/"([^"]+)"/g)].map((m) => m[1])
  want(deps.length === 2 && deps.every((d) => /==\d/.test(d)), `every dependency of the script is pinned to one version (got ${JSON.stringify(deps)})`)
  want(/UV_PYTHON|requires-python = ">=3\.10,<3\.14"/.test(script), 'the Python range of the script is the one the host satisfies')
  const digests = [...script.matchAll(/"([a-z0-9.\-]+)": "([0-9a-f]{64})"/g)]
  want(digests.map((m) => m[1]).sort().join() === 'kokoro-v1.0.onnx,voices-v1.0.bin', `both model files carry a sha256 (got ${digests.map((m) => m[1]).join() || 'none'})`)
  want(/sha256\(tmp\.read_bytes\(\)\)/.test(script) && /sha256 mismatch/.test(script), 'the script checks a downloaded model file against that table')
  // ... and the check behaves: the real ensure_models() with a stand-in download. A file that
  // matches the table is kept; a file that does not is deleted and stops the run.
  const HARNESS = `
import hashlib, pathlib, re, sys, types
src = open(sys.argv[1], encoding="utf-8").read()
def block(pattern, more=0):
    m = re.search(pattern, src, re.M | more)
    if not m: sys.exit("block not found: " + pattern)
    return m.group(0)
code = chr(10).join([block(r"^CACHE = .*?$"), block(r"^BASE = .*?$"), block(r"^FILES = .*?$"),
    block(r"^SHA256 = \\{.*?^\\}$", re.S), block(r"^def ensure_models\\(\\).*?(?=^def )", re.S)])
mode = sys.argv[2]
ns = {"pathlib": pathlib, "hashlib": hashlib,
      "urllib": types.SimpleNamespace(request=types.SimpleNamespace(urlretrieve=lambda url, tmp: pathlib.Path(tmp).write_bytes(b"downloaded")))}
exec(code, ns)
if mode == "match": ns["SHA256"] = {name: hashlib.sha256(b"downloaded").hexdigest() for name in ns["FILES"]}
try:
    paths = ns["ensure_models"]()
    print("kept " + ",".join(p.name for p in paths) + " exists=" + str(all(p.exists() for p in paths)))
except SystemExit as e:
    left = sorted(p.name for p in ns["CACHE"].glob("*"))
    print("stopped " + str(e) + " left=" + ",".join(left))
`
  const home = join(SCRATCH, 'pyhome')
  mkdirSync(home, { recursive: true })
  const runPy = (mode) => (spawnSync('python3', ['-I', '-c', HARNESS, join(PKG, 'scripts', 'kokoro_tts.py'), mode], { encoding: 'utf8', env: { ...process.env, HOME: home }, timeout: 20000 }).stdout || '').trim().split('\n').filter(Boolean).at(-1) ?? ''
  const matched = runPy('match')
  want(/^kept kokoro-v1.0.onnx,voices-v1.0.bin exists=True$/.test(matched), `a model file that matches its sha256 is kept (got "${matched.slice(0, 160)}")`)
  rmSync(join(home, '.cache'), { recursive: true, force: true })
  const tampered = runPy('tamper')
  want(/stopped .*sha256 mismatch/.test(tampered) && /left=$/.test(tampered), `a model file that does not match is deleted and the run stops (got "${tampered.slice(0, 200)}")`)
  rmSync(home, { recursive: true, force: true })
  const names = readdirSync(join(PKG, 'scripts'))
  want(names.includes('kokoro_tts.py.lock'), 'the lock file is committed next to the script')
  const lock = readFileSync(join(PKG, 'scripts', 'kokoro_tts.py.lock'), 'utf8')
  for (const d of deps) {
    const [name, version] = d.split('==')
    const re = new RegExp(`name = "${name}"\\nversion = "${version}"`)
    want(re.test(lock), `the lock carries ${name}==${version}`)
  }
  const hashes = [...lock.matchAll(/hash = "sha256:[0-9a-f]{64}"/g)].length
  want(hashes >= 25, `every locked artefact carries a hash (${hashes} hashes)`)
  want(lock.includes('manylinux') && lock.includes('x86_64'), 'the lock covers the Linux hosts the tool runs on')
}
rmSync(SCRATCH, { recursive: true, force: true })

// Through the route, in child processes (HOME and PATH are read once at boot).
const RUN = `
process.env.GENERATIVE_STATE_DIR = ${JSON.stringify(join(SCRATCH, 'state'))}
process.env.COMFY_URL = 'http://127.0.0.1:9'
const plugin = await import(${JSON.stringify(join(PKG, 'lib', 'index.js'))})
let dispose = () => {}
const ctx = { effect(fn) { dispose = fn() || dispose }, get() { return undefined }, webServer: { register(route) { ctx.route = route; return () => {} } } }
plugin.apply(ctx)
const post = async (json) => {
  const req = { method: 'POST', url: '/generative/api/run', headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(json)) } }
  const res = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
  await ctx.route.handler(req, res)
  return JSON.parse(res.body)
}
const run = await post({ tool: 'kokoro', prompt: 'Hello from the test', params: { voice: 'af_heart', speed: 1 } })
let job = null
for (let i = 0; i < 40 && job?.status !== 'error' && job?.status !== 'done'; i++) {
  const req = { method: 'GET', url: '/generative/api/jobs', headers: { host: '127.0.0.1:3080' } }
  const res = { writeHead(status) { this.status = status }, end(body) { this.body = body } }
  await ctx.route.handler(req, res)
  job = JSON.parse(res.body).jobs.find((j) => j.id === run.jobs[0].id)
  if (job.status !== 'error' && job.status !== 'done') await new Promise((r) => setTimeout(r, 250))
}
dispose()
process.stdout.write(JSON.stringify({ status: job.status, error: job.error, outputs: job.outputs }) + '\\n', () => process.exit(0))
`
const child = (env, label, check) => {
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', RUN], { encoding: 'utf8', env, timeout: 30000 })
  const out = (run.stdout || '').trim().split('\n').at(-1)
  let report = null
  try { report = JSON.parse(out) } catch { report = null }
  want(report !== null, `${label}: the child process reported (stderr: ${(run.stderr || '').slice(0, 200)})`)
  if (report) check(report)
}

// No uv anywhere: the job ends with an error that names the binary.
mkdirSync(SCRATCH, { recursive: true })
child({ ...process.env, HOME: join(SCRATCH, 'home'), PATH: '/usr/bin:/bin' }, 'without uv', (report) => {
  want(report.status === 'error' && /uv not found/.test(report.error ?? ''), `a missing uv is named (got ${report.status} ${report.error})`)
  want(!/exited -2/.test(report.error ?? ''), 'the bare exit code of a failed spawn is not what the page shows')
})

// A stand-in uv on the account's path: it records what it was given and writes the output.
{
  const bin = join(SCRATCH, 'home', '.local', 'bin')
  mkdirSync(bin, { recursive: true })
  const seen = join(SCRATCH, 'seen.txt')
  writeFileSync(join(bin, 'uv'), '#!/bin/sh\nout=""\nwhile [ $# -gt 0 ]; do if [ "$1" = "--out" ]; then out="$2"; fi; if [ "$1" = "--frozen" ]; then frozen=yes; fi; shift; done\n' +
    `printf 'HOME=%s\\nPATH=%s\\nPYDL=%s\\nFROZEN=%s\\n' "$HOME" "$PATH" "$UV_PYTHON_DOWNLOADS" "\${frozen:-no}" > ${seen}\n` +
    'printf "RIFF" > "$out"\n')
  chmodSync(join(bin, 'uv'), 0o755)
  child({ ...process.env, HOME: join(SCRATCH, 'home'), PATH: '/usr/bin:/bin' }, 'with a stand-in uv', (report) => {
    want(report.status === 'done' && report.outputs?.[0]?.path?.endsWith('_kokoro_af_heart.wav'), `the job finishes with the WAV (got ${report.status} ${report.error})`)
    const seenText = (() => { try { return readFileSync(seen, 'utf8') } catch { return '' } })()
    want(seenText.startsWith(`HOME=${join(SCRATCH, 'state', 'kokoro-home')}\n`), `the process ran with its own HOME under the state directory (got ${seenText.split('\n')[0]})`)
    want(seenText.includes(`PATH=${bin}:/usr/bin:/bin`), `uv's directory is first on PATH (got ${seenText.split('\n')[1]})`)
    want(seenText.includes('PYDL=never') && seenText.includes('FROZEN=yes'), 'no Python download, and the lock is required')
  })
}
rmSync(SCRATCH, { recursive: true, force: true })
console.log(failures === 0 ? 'OK' : `MISMATCH ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)

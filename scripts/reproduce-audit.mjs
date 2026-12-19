// Clean-room audit: export one committed tree, npm ci from lockfile, then run
// the pure-policy checks without reusing this workspace's node_modules/dist.
// Usage: node scripts/reproduce-audit.mjs [--commit HEAD] [--out docs/probes]
//        [--with-mutation]
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
function option(name, fallback) {
  const at = args.indexOf(name)
  return at === -1 ? fallback : args[at + 1]
}
const commit = option('--commit', 'HEAD')
const outDir = resolve(root, option('--out', 'docs/probes'))
const withMutation = args.includes('--with-mutation')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'

function run(command, commandArgs, cwd, timeout = 300_000) {
  const started = new Date()
  const result = spawnSync(command, commandArgs, {
    cwd, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32' && npm !== undefined && command === npm,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  })
  const ended = new Date()
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  return { command: [command, ...commandArgs].join(' '), started: started.toISOString(), ended: ended.toISOString(), status: result.status, signal: result.signal, error: result.error?.message, output }
}

const sha256 = data => createHash('sha256').update(data).digest('hex')
const scratch = mkdtempSync(join(tmpdir(), 'dsh-ac-cleanroom-'))
const archive = join(scratch, 'source.tar')
const checkout = join(scratch, 'tree')
mkdirSync(checkout)
mkdirSync(outDir, { recursive: true })
const fullCommit = run('git', ['rev-parse', commit], root)
if (fullCommit.status !== 0) throw new Error(fullCommit.output)
const commitHash = fullCommit.output.trim()
const short = commitHash.slice(0, 12)
const report = {
  kind: 'clean-room-reproduction',
  commit: commitHash,
  started: new Date().toISOString(),
  scratchOutsideWorkspace: scratch,
  steps: [],
}
try {
  let r = run('git', ['archive', '--format=tar', `--output=${archive}`, commitHash], root)
  if (r.status !== 0) throw new Error(`git archive failed: ${r.output}`)
  r = run('tar', ['-xf', archive, '-C', checkout], root)
  if (r.status !== 0) throw new Error(`tar failed: ${r.output}`)
  const env = run(process.execPath, ['-e', 'console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch}))'], checkout)
  report.environment = JSON.parse(env.output)
  report.environment.npm = run(npm, ['--version'], checkout).output.trim()
  report.environment.matlabNotRun = true
  const manifest = JSON.parse(readFileSync(join(checkout, 'package.json'), 'utf8'))
  report.package = { name: manifest.name, version: manifest.version }
  report.sourceHashes = Object.fromEntries(['package-lock.json', 'src/policy/core.ts', 'src/policy/mapping.ts', 'src/policy/route.ts', 'src/policy/spec.ts', 'simulation/adaptive_compaction_sim.m'].map(p => [p, sha256(readFileSync(join(checkout, p)))]))

  for (const [name, script] of [
    ['npm-ci', ['ci', '--no-audit', '--no-fund']],
    ['typecheck', ['run', 'typecheck']],
    ['build', ['run', 'build']],
    ['test', ['test']],
    ['coverage', ['run', 'coverage']],
  ]) {
    process.stdout.write(`clean-room ${short}: ${name}... `)
    r = run(npm, script, checkout, name === 'npm-ci' ? 180_000 : 180_000)
    writeFileSync(join(outDir, `cleanroom-${short}-${name}.log`), r.output)
    report.steps.push({ name, command: r.command, started: r.started, ended: r.ended, status: r.status, signal: r.signal, error: r.error, log: `cleanroom-${short}-${name}.log`, logSha256: sha256(r.output) })
    console.log(r.status === 0 ? 'ok' : `FAILED (${r.status ?? r.error})`)
    if (r.status !== 0) throw new Error(`${name} failed:\n${r.output.slice(-4000)}`)
  }
  const coveragePath = join(checkout, 'coverage', 'coverage-summary.json')
  if (!existsSync(coveragePath)) throw new Error('coverage summary missing')
  copyFileSync(coveragePath, join(outDir, `cleanroom-${short}-coverage-summary.json`))
  report.coverageTotal = JSON.parse(readFileSync(coveragePath, 'utf8')).total
  const distPath = join(checkout, 'dist', 'policy', 'core.js')
  report.distPolicyCoreSha256 = sha256(readFileSync(distPath))
  if (withMutation) {
    process.stdout.write(`clean-room ${short}: mutation... `)
    r = run(npm, ['run', 'mutation'], checkout, 2_400_000)
    writeFileSync(join(outDir, `cleanroom-${short}-mutation.log`), r.output)
    report.steps.push({ name: 'mutation', command: r.command, started: r.started, ended: r.ended, status: r.status, log: `cleanroom-${short}-mutation.log`, logSha256: sha256(r.output) })
    console.log(r.status === 0 ? 'ok' : `FAILED (${r.status ?? r.error})`)
    if (r.status !== 0) throw new Error(`mutation failed:\n${r.output.slice(-4000)}`)
  }
} catch (error) {
  report.error = String(error)
  process.exitCode = 1
} finally {
  report.ended = new Date().toISOString()
  writeFileSync(join(outDir, `cleanroom-${short}-summary.json`), JSON.stringify(report, null, 2))
  rmSync(scratch, { recursive: true, force: true })
  console.log(`clean-room summary: ${join(outDir, `cleanroom-${short}-summary.json`)}`)
}

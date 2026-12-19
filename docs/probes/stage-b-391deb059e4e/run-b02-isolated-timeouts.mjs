// Isolated single-worker rerun of the 31 Stryker-reported core.ts timeouts
// Per V02-A-LOCK-001 A-05: concurrency=1, timeoutMS=12000, exact commandRunner command.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'

const REPO_ROOT = 'D:\\Documents\\dsh-adaptive-compaction-taskbook'
const SCRATCH = 'D:\\Temp\\dsh-ac-stageb-391deb059e4e-20261219223123'
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'probes', 'stage-b-391deb059e4e')
const EXPECTED_CORE_SHA256 = 'f352b8f94be7c2a231de6bb04ab70aa1177d7a965c6877863986f80a31a4dcdb'
const EXPECTED_REPORT_SHA256 = 'ac84d0f836871d554c6a72d4cdc81f4439f37461cf2f92c8902d35a9e71b64c2'
const TIMEOUT_MS = 12000
const MAX_ATTEMPTS = 3

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}

function buildLineOffsets(text) {
  const offsets = [0]
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) offsets.push(i + 1)
  }
  return offsets
}

function killTree(pid) {
  if (!pid) return
  try {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true })
  } catch {
    // process may already have exited
  }
}

function runOnce(cwd, timeoutMs) {
  return new Promise((resolve) => {
    const start = Date.now()
    const startedIso = new Date(start).toISOString()
    let stdout = ''
    let stderr = ''
    let stdoutBytes = 0
    let stderrBytes = 0
    let timedOut = false
    let done = false

    const child = spawn(process.execPath, ['scripts/run-tests.mjs', 'test/policy'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })

    const timer = setTimeout(() => {
      if (done) return
      timedOut = true
      killTree(child.pid)
    }, timeoutMs)

    const appendCap = (cur, chunk, cap = 16000) => {
      if (cur.length >= cap) return cur
      return (cur + chunk.toString('utf8')).slice(0, cap)
    }

    child.stdout.on('data', (chunk) => {
      stdoutBytes += chunk.length
      stdout = appendCap(stdout, chunk)
    })
    child.stderr.on('data', (chunk) => {
      stderrBytes += chunk.length
      stderr = appendCap(stderr, chunk)
    })

    child.on('error', (err) => {
      if (done) return
      done = true
      clearTimeout(timer)
      const end = Date.now()
      resolve({
        startedIso,
        endedIso: new Date(end).toISOString(),
        elapsedMs: end - start,
        exitCode: null,
        signal: null,
        timedOut,
        spawnError: String(err),
        stdout,
        stderr,
        stdoutBytes,
        stderrBytes,
      })
    })

    child.on('close', (code, signal) => {
      if (done) return
      done = true
      clearTimeout(timer)
      const end = Date.now()
      resolve({
        startedIso,
        endedIso: new Date(end).toISOString(),
        elapsedMs: end - start,
        exitCode: code,
        signal,
        timedOut,
        spawnError: null,
        stdout,
        stderr,
        stdoutBytes,
        stderrBytes,
      })
    })
  })
}

function summarizeFailure(stdout, stderr) {
  const combined = `${stdout}\n${stderr}`
  const lines = combined.split(/\r?\n/)
  const hits = []
  for (const line of lines) {
    if (/(AssertionError|TypeError|RangeError|SyntaxError|ReferenceError|PolicyStateError|Error \[|not ok |# pass |# fail |# tests |FATAL ERROR|heap out of memory|JavaScript heap)/.test(line)) {
      hits.push(line.trim().slice(0, 240))
    }
    if (hits.length >= 12) break
  }
  return hits
}

async function main() {
  const corePath = path.join(SCRATCH, 'src', 'policy', 'core.ts')
  const origBuf = fs.readFileSync(corePath)
  const origSha = sha256(origBuf)
  if (origSha !== EXPECTED_CORE_SHA256) {
    throw new Error(`Cleanroom core.ts SHA mismatch: ${origSha}`)
  }
  const origText = origBuf.toString('utf8')
  const lineOffsets = buildLineOffsets(origText)
  const posToOff = (loc) => lineOffsets[loc.line - 1] + (loc.column - 1)

  const reportBuf = fs.readFileSync(path.join(REPO_ROOT, 'mutation', 'report.json'))
  const reportSha = sha256(reportBuf)
  if (reportSha !== EXPECTED_REPORT_SHA256) {
    throw new Error(`mutation/report.json SHA mismatch: ${reportSha}`)
  }
  const report = JSON.parse(reportBuf.toString('utf8'))
  const timeouts = report.files['src/policy/core.ts'].mutants.filter((m) => m.status === 'Timeout')
  const list31 = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'probes', 'mutation-dev3-timeouts.json'), 'utf8')).items
  if (timeouts.length !== 31 || list31.length !== 31) {
    throw new Error(`Expected 31 timeouts, got ${timeouts.length} / ${list31.length}`)
  }

  const progressPath = path.join(OUT_DIR, 'b02-progress.log')
  fs.writeFileSync(progressPath, `B-02 isolated rerun started ${new Date().toISOString()} timeoutMS=${TIMEOUT_MS} concurrency=1\n`)
  const logLine = (s) => {
    fs.appendFileSync(progressPath, s + '\n')
    console.log(s)
  }

  // Baseline unmutated control
  const baseline = await runOnce(SCRATCH, TIMEOUT_MS)
  logLine(`BASELINE exit=${baseline.exitCode} timedOut=${baseline.timedOut} elapsedMs=${baseline.elapsedMs}`)
  if (baseline.exitCode !== 0 || baseline.timedOut) {
    throw new Error(`Baseline control failed: ${JSON.stringify(baseline)}`)
  }

  const results = []
  try {
    for (let idx = 0; idx < timeouts.length; idx += 1) {
      const m = timeouts[idx]
      const l = list31[idx]
      if (l.line !== m.location.start.line || l.column !== m.location.start.column || l.mutator !== m.mutatorName || l.replacement !== m.replacement) {
        throw new Error(`Mismatch at index ${idx} mutant id=${m.id}`)
      }
      const startOff = posToOff(m.location.start)
      const endOff = posToOff(m.location.end)
      const origSnippet = origText.slice(startOff, endOff)
      const mutatedText = origText.slice(0, startOff) + m.replacement + origText.slice(endOff)

      fs.writeFileSync(corePath, mutatedText, 'utf8')
      const attempts = []
      let finalStatus = 'unresolved'
      try {
        for (let a = 1; a <= MAX_ATTEMPTS; a += 1) {
          const run = await runOnce(SCRATCH, TIMEOUT_MS)
          const hints = summarizeFailure(run.stdout, run.stderr)
          attempts.push({
            attempt: a,
            startedIso: run.startedIso,
            endedIso: run.endedIso,
            elapsedMs: run.elapsedMs,
            exitCode: run.exitCode,
            signal: run.signal,
            timedOut: run.timedOut,
            spawnError: run.spawnError,
            stdoutBytes: run.stdoutBytes,
            stderrBytes: run.stderrBytes,
            hints,
          })

          if (run.spawnError) {
            if (a < MAX_ATTEMPTS) continue
            finalStatus = 'infra_error'
            break
          }
          if (run.timedOut) {
            // Confirm determinism with a second attempt (and third if attempts disagree).
            if (a === 1) continue
            if (a === 2 && attempts[0].timedOut) {
              finalStatus = 'Timeout'
              break
            }
            if (a === MAX_ATTEMPTS) {
              finalStatus = attempts.filter((x) => x.timedOut).length >= 2 ? 'Timeout' : 'unresolved'
              break
            }
            continue
          }
          if (run.exitCode === 0) {
            finalStatus = 'Survived'
            break
          }
          // Non-zero exit without timeout: record killed (check if OOM separately)
          const isOom = /heap out of memory|JavaScript heap/i.test(`${run.stdout}\n${run.stderr}`)
          finalStatus = isOom ? 'Killed_OOM' : 'Killed'
          break
        }
      } finally {
        fs.writeFileSync(corePath, origBuf)
        const restoredSha = sha256(fs.readFileSync(corePath))
        if (restoredSha !== EXPECTED_CORE_SHA256) {
          throw new Error(`Failed to restore core.ts after mutant id=${m.id}: ${restoredSha}`)
        }
      }

      const last = attempts[attempts.length - 1]
      const rec = {
        index: idx + 1,
        id: m.id,
        line: m.location.start.line,
        column: m.location.start.column,
        endLine: m.location.end.line,
        endColumn: m.location.end.column,
        mutator: m.mutatorName,
        original: origSnippet,
        replacement: m.replacement,
        finalStatus,
        attemptCount: attempts.length,
        attempts,
      }
      results.push(rec)
      logLine(
        `[${idx + 1}/31] id=${m.id} L${rec.line}:${rec.column} ${rec.mutator} => ${finalStatus} ` +
        `attempts=${attempts.length} lastMs=${last.elapsedMs} exit=${last.exitCode} timedOut=${last.timedOut} ` +
        `hint=${(last.hints[0] ?? '').slice(0, 80)}`,
      )
    }
  } finally {
    fs.writeFileSync(corePath, origBuf)
  }

  // Post-run control verification
  const postSha = sha256(fs.readFileSync(corePath))
  const counts = {}
  for (const r of results) counts[r.finalStatus] = (counts[r.finalStatus] ?? 0) + 1
  const out = {
    startedAt: baseline.startedIso,
    finishedAt: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    scratch: SCRATCH,
    command: 'node scripts/run-tests.mjs test/policy',
    concurrency: 1,
    timeoutMS: TIMEOUT_MS,
    maxAttempts: MAX_ATTEMPTS,
    mutationReportSha256: reportSha,
    coreSha256BeforeAndAfter: postSha,
    baseline: {
      exitCode: baseline.exitCode,
      elapsedMs: baseline.elapsedMs,
      timedOut: baseline.timedOut,
      summary: summarizeFailure(baseline.stdout, baseline.stderr),
    },
    counts,
    items: results,
  }
  const outPath = path.join(OUT_DIR, 'b02-isolated-results.json')
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8')
  logLine(`DONE counts=${JSON.stringify(counts)} coreSha=${postSha} saved=${outPath}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

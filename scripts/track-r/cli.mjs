#!/usr/bin/env node
// Track R (V03-R-LOCK-001) offline CLI for A-Zone synthetic testing and B/C-Zone local runs.
// Safety guard: refuses reading/writing real-data paths inside this Git repository
// unless --allow-synthetic is explicitly supplied for fake fixtures.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { probeRawSchema, sanitizeSessions } from './lib/sanitize.mjs'
import { auditPublicAggregate, auditSanitizedEvents } from './lib/audit-l1.mjs'
import { splitByCluster } from './lib/split.mjs'
import { buildPublicAggregate, replayDataset } from './lib/replay-and-aggregate.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function parseArgs(argv) {
  const cmd = argv[0]
  const opts = { _: [] }
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        opts[k] = next
        i += 1
      } else {
        opts[k] = true
      }
    } else {
      opts._.push(a)
    }
  }
  return { cmd, opts }
}

function isInsideRepo(targetPath) {
  const resolved = path.resolve(targetPath)
  const rel = path.relative(REPO_ROOT, resolved)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function guardPrivatePath(label, p, allowSynthetic) {
  if (!p) throw new Error(`Missing required argument --${label}`)
  if (!allowSynthetic && isInsideRepo(p)) {
    throw new Error(
      `Refusing to use repo-internal path for --${label}. Run real data only inside <PRIVATE_WORKSPACE_B> / <PRIVATE_KEY_ISLAND>, or pass --allow-synthetic strictly for fake fixtures.`
    )
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true })
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8')
}

function readJsonlOrArray(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').trim()
  if (raw.startsWith('[')) return JSON.parse(raw)
  return raw.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line))
}

function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2))
  const allowSynthetic = opts['allow-synthetic'] === true

  switch (cmd) {
    case 'probe': {
      guardPrivatePath('input', opts.input, allowSynthetic)
      const raw = readJson(opts.input)
      const report = probeRawSchema(raw)
      if (opts.output) {
        guardPrivatePath('output', opts.output, allowSynthetic)
        writeJson(opts.output, report)
      }
      console.log(JSON.stringify(report, null, 2))
      return
    }
    case 'sanitize': {
      guardPrivatePath('input', opts.input, allowSynthetic)
      guardPrivatePath('key', opts.key, allowSynthetic)
      guardPrivatePath('output', opts.output, allowSynthetic)
      const raw = readJson(opts.input)
      const key = fs.readFileSync(opts.key)
      const result = sanitizeSessions(raw, {
        hmacKey: key,
        minRouteCount: opts['min-route-count'] ? Number(opts['min-route-count']) : undefined,
        windowStartIso: opts['window-start'],
        hardCutoffIso: opts['hard-cutoff'],
      })
      const l1 = auditSanitizedEvents(result.sanitizedEvents, {
        minRouteCount: opts['min-route-count'] ? Number(opts['min-route-count']) : undefined,
      })
      if (!l1.ok) {
        console.error('L1 gate FAILED after sanitize:', l1.errors)
        process.exit(1)
      }
      writeJson(opts.output, result)
      console.log(JSON.stringify({ ok: true, l1CheckedEvents: l1.checkedEvents, windowMeta: result.windowMeta }, null, 2))
      return
    }
    case 'audit-l1': {
      guardPrivatePath('input', opts.input, allowSynthetic)
      const data = readJson(opts.input)
      const events = Array.isArray(data) ? data : data.sanitizedEvents
      const l1 = auditSanitizedEvents(events, {
        minRouteCount: opts['min-route-count'] ? Number(opts['min-route-count']) : undefined,
      })
      console.log(JSON.stringify(l1, null, 2))
      if (!l1.ok) process.exit(1)
      return
    }
    case 'split': {
      guardPrivatePath('input', opts.input, allowSynthetic)
      guardPrivatePath('cluster-map', opts['cluster-map'], allowSynthetic)
      guardPrivatePath('out-dir', opts['out-dir'], allowSynthetic)
      const data = readJson(opts.input)
      const events = Array.isArray(data) ? data : data.sanitizedEvents
      const clusterMap = readJson(opts['cluster-map'])
      const splitRes = splitByCluster(events, clusterMap, { seed: opts.seed ?? 'V03-R-LOCK-001' })
      writeJson(path.join(opts['out-dir'], 'calib.json'), splitRes.eventsBySplit.calib)
      writeJson(path.join(opts['out-dir'], 'holdout.json'), splitRes.eventsBySplit.holdout)
      if (splitRes.scheme === '50/30/20') {
        writeJson(path.join(opts['out-dir'], 'confirm.json'), splitRes.eventsBySplit.confirm)
      }
      writeJson(path.join(opts['out-dir'], 'split-meta-private.json'), {
        scheme: splitRes.scheme,
        coverageGate: splitRes.coverageGate,
        counts: splitRes.counts,
      })
      console.log(JSON.stringify({ scheme: splitRes.scheme, counts: splitRes.counts, coverageGate: splitRes.coverageGate }, null, 2))
      return
    }
    case 'replay': {
      guardPrivatePath('input', opts.input, allowSynthetic)
      guardPrivatePath('output', opts.output, allowSynthetic)
      const events = readJsonlOrArray(opts.input)
      const replay = replayDataset(events)
      writeJson(opts.output, replay)
      console.log(JSON.stringify({ ok: true, policyEngine: replay.policyEngine, taskCount: replay.summary.taskCount }, null, 2))
      return
    }
    case 'aggregate': {
      guardPrivatePath('input', opts.input, allowSynthetic)
      guardPrivatePath('output', opts.output, allowSynthetic)
      const data = readJson(opts.input)
      const events = Array.isArray(data) ? data : data.sanitizedEvents
      const splitLabel = opts['split-label'] ?? 'calib'
      const exclusionCounts = data.exclusionCounts ?? {}
      const windowMeta = data.windowMeta ?? {}
      const pub = buildPublicAggregate(events, {
        splitLabel,
        exclusionCounts,
        windowMeta,
        minCellSize: opts['min-cell-size'] ? Number(opts['min-cell-size']) : 5,
      })
      const check = auditPublicAggregate(pub)
      if (!check.ok) {
        console.error('Public aggregate privacy gate FAILED:', check.errors)
        process.exit(1)
      }
      writeJson(opts.output, pub)
      console.log(JSON.stringify({ ok: true, exitBranch: pub.exitBranch.branch }, null, 2))
      return
    }
    case 'verify-public': {
      if (!opts.input) throw new Error('Missing --input')
      const pub = readJson(opts.input)
      const check = auditPublicAggregate(pub)
      console.log(JSON.stringify(check, null, 2))
      if (!check.ok) process.exit(1)
      return
    }
    default: {
      console.error('Usage: node scripts/track-r/cli.mjs <probe|sanitize|audit-l1|split|replay|aggregate|verify-public> [options]')
      process.exit(2)
    }
  }
}

main()

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  bucketTsDeltaMs,
  probeRawSchema,
  pseudonymize,
  sanitizeSessions,
} from '../../scripts/track-r/lib/sanitize.mjs'
import {
  auditPublicAggregate,
  auditSanitizedEvents,
} from '../../scripts/track-r/lib/audit-l1.mjs'
import { splitByCluster } from '../../scripts/track-r/lib/split.mjs'
import {
  buildPublicAggregate,
  classifyExitBranch,
  POLICY_FINGERPRINT_V1,
  replayDataset,
  suppressCountMap,
} from '../../scripts/track-r/lib/replay-and-aggregate.mjs'

const SYNTHETIC_KEY = crypto.randomBytes(32)
const FIXTURE_PATH = path.resolve('scripts/track-r/fixtures/synthetic-raw.json')
const CLI_PATH = path.resolve('scripts/track-r/cli.mjs')

function makeSyntheticCohort(sessionCount, opts = {}) {
  const sessions = []
  const clusterMap = {}
  const tasksPerSession = opts.tasksPerSession ?? 12
  const highEvery = opts.highEvery ?? 3
  const abnormalEvery = opts.abnormalEvery ?? 10
  for (let s = 0; s < sessionCount; s += 1) {
    const rawSessionId = `SYNTH-COHORT-S${String(s).padStart(3, '0')}`
    const pseudo = pseudonymize(rawSessionId, SYNTHETIC_KEY, 'track-r:session:v1')
    clusterMap[pseudo] = `cluster_${String(s % (opts.clusterCount ?? 10)).padStart(2, '0')}`
    const events = []
    for (let t = 0; t < tasksPerSession; t += 1) {
      const isHigh = t % highEvery === 0
      const isAbnormal = (s * tasksPerSession + t) % abnormalEvery === 0
      const status = isAbnormal ? (t % 2 === 0 ? 'cancelled' : 'failed') : 'normal'
      const d1 = isHigh ? 240_000 : 18_000
      const d2 = isHigh ? 240_000 : 12_000
      events.push({
        taskIndex: t,
        callIndex: 0,
        rawRouteKey: s < 2 && t === 0 ? 'fake/rare-model' : 'fake/common-model',
        W: 1_048_576,
        O: 256_000,
        H: 65_536,
        tsDeltaMs: t === 0 ? null : 15_000,
        deltaVisibleTokens: d1,
        tokenMeterVersion: 'native-usage-v1',
        termStatus: status,
        compactionEvent: null,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        uncachedInputTokens: d1,
        pricingMeterVersion: 'ledger-v1',
      })
      events.push({
        taskIndex: t,
        callIndex: 1,
        rawRouteKey: 'fake/common-model',
        W: 1_048_576,
        O: 256_000,
        H: 65_536,
        tsDeltaMs: 8_000,
        deltaVisibleTokens: d2,
        tokenMeterVersion: 'native-usage-v1',
        termStatus: status,
        compactionEvent: isHigh && t % 2 === 0
          ? {
              occurred: true,
              seq: 1,
              succeeded: status === 'normal',
              retried: status !== 'normal',
              preTokens: 480_000,
              postTokens: 160_000,
              oldSumTokens: 360_000,
              tailKeptTokens: 120_000,
              summaryTokens: 36_000,
              framingTokens: 4_000,
            }
          : null,
        cacheReadTokens: 20_000,
        cacheWriteTokens: 0,
        uncachedInputTokens: d2,
        pricingMeterVersion: 'ledger-v1',
      })
    }
    sessions.push({
      rawSessionId,
      meta: { startedAt: '2026-12-10T10:00:00Z' },
      events,
    })
  }
  return { sessions, clusterMap }
}

describe('Track R (R0) synthetic fixture tests', () => {
  it('Batch-0 zero-content probe never echoes planted secrets, paths, or prompts', () => {
    const raw = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'))
    const probe = probeRawSchema(raw)
    const serialized = JSON.stringify(probe)
    assert.equal(probe.probeMode, 'zero-content-schema-only')
    assert.equal(probe.sessionCount, raw.length)
    assert.ok(!serialized.includes('sk-FAKE'))
    assert.ok(!serialized.includes('FAKE PROMPT'))
    assert.ok(!serialized.includes('C:\\\\Users\\\\fake'))
    assert.ok(!serialized.includes('fake-user@example.invalid'))
    assert.ok(!serialized.includes('https://fake.invalid'))
  })

  it('sanitizer drops non-allowlisted fields, excludes metadata reasons, merges rare routes, and buckets tsDeltaMs', () => {
    const raw = JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'))
    const res = sanitizeSessions(raw, { hmacKey: SYNTHETIC_KEY, minRouteCount: 5 })
    assert.equal(res.exclusionCounts.probe_or_smoke, 1)
    assert.equal(res.exclusionCounts.plugin_meta_test, 1)
    assert.equal(res.exclusionCounts.privacy_sensitive, 1)
    assert.equal(res.exclusionCounts.corrupted_log, 1)
    assert.equal(res.exclusionCounts.outside_window, 1)
    assert.equal(res.windowMeta.keptSessionCount, 1)
    assert.equal(res.sanitizedEvents.length, 3)

    // With minRouteCount=5 and only 1 kept session, every route bucket must merge into 'other'.
    for (const ev of res.sanitizedEvents) assert.equal(ev.routeBucket, 'other')

    // Zero planted secrets/paths/prompts/wall-clock timestamps survive.
    const serialized = JSON.stringify(res.sanitizedEvents)
    assert.ok(!serialized.includes('sk-FAKE'))
    assert.ok(!serialized.includes('FAKE SECRET'))
    assert.ok(!serialized.includes('FAKE SUMMARY TEXT'))
    assert.ok(!serialized.includes('C:\\\\Users'))
    assert.ok(!serialized.includes('2026-12-05'))
    assert.ok(!serialized.includes('SYNTH-RAW-KEEP-001'))

    // L1 gate passes on sanitized output.
    const l1 = auditSanitizedEvents(res.sanitizedEvents, { minRouteCount: 5 })
    assert.equal(l1.ok, true, l1.errors.join('; '))

    // Verify coarse tsDeltaMs buckets.
    assert.equal(bucketTsDeltaMs(null), 'na')
    assert.equal(bucketTsDeltaMs(0), '0s')
    assert.equal(bucketTsDeltaMs(3_000), '1-5s')
    assert.equal(bucketTsDeltaMs(12_000), '6-30s')
    assert.equal(bucketTsDeltaMs(90_000), '31-120s')
    assert.equal(bucketTsDeltaMs(300_000), '121-600s')
    assert.equal(bucketTsDeltaMs(1_800_000), '601-3600s')
    assert.equal(bucketTsDeltaMs(9_000_000), '>3600s')
  })

  it('rejects weak/missing HMAC keys and keeps domain separation', () => {
    assert.throws(() => pseudonymize('abc', Buffer.alloc(16)), /too short/)
    assert.throws(() => pseudonymize('abc', 'not-a-buffer'), /Buffer/)
    const a = pseudonymize('same', SYNTHETIC_KEY, 'track-r:session:v1')
    const b = pseudonymize('same', SYNTHETIC_KEY, 'track-r:route:v1')
    assert.notEqual(a, b)
    assert.match(a, /^[0-9a-f]{64}$/)
  })

  it('L1 deterministic gate catches planted leaks, extra keys, bad enums, rare routes, and public overclaims', () => {
    const { sessions } = makeSyntheticCohort(6, { tasksPerSession: 4 })
    const { sanitizedEvents } = sanitizeSessions(sessions, { hmacKey: SYNTHETIC_KEY, minRouteCount: 5 })
    assert.equal(auditSanitizedEvents(sanitizedEvents, { minRouteCount: 5 }).ok, true)

    // Extra key + secret + rare route bucket
    const badExtra = [{ ...sanitizedEvents[0], prompt: 'leak' }]
    assert.equal(auditSanitizedEvents(badExtra, { minRouteCount: 5 }).ok, false)

    const badSecret = [{ ...sanitizedEvents[0], sessionPseudoId: 'sk-FAKE-1234567890' }]
    assert.equal(auditSanitizedEvents(badSecret, { minRouteCount: 5 }).ok, false)

    const badPath = [{ ...sanitizedEvents[0], routeBucket: 'C:\\Users\\fake\\x' }]
    assert.equal(auditSanitizedEvents(badPath, { minRouteCount: 5 }).ok, false)

    const badTs = [{ ...sanitizedEvents[0], tsDeltaBucket: '2026-12-05T08:00:00Z' }]
    assert.equal(auditSanitizedEvents(badTs, { minRouteCount: 5 }).ok, false)

    const rareBucket = sanitizedEvents.slice(0, 2).map((e) => ({ ...e, routeBucket: 'rb_99' }))
    const rareCheck = auditSanitizedEvents(rareBucket, { minRouteCount: 5 })
    assert.equal(rareCheck.ok, false)
    assert.ok(rareCheck.errors.some((e) => e.includes('rare') || e.includes('minRouteCount')))

    // Public report leakage checks
    const goodPub = buildPublicAggregate(sanitizedEvents, {
      splitLabel: 'synthetic-fixture',
      exclusionCounts: { probe_or_smoke: 2, plugin_meta_test: 0, privacy_sensitive: 1, corrupted_log: 7 },
    })
    assert.equal(auditPublicAggregate(goodPub).ok, true)

    const badPubId = { ...goodPub, sessionPseudoId: 'a'.repeat(64) }
    assert.equal(auditPublicAggregate(badPubId).ok, false)

    const badPubClaim = { ...goodPub, notes: ['数学零泄漏已证明'] }
    assert.equal(auditPublicAggregate(badPubClaim).ok, false)

    const badPubPath = { ...goodPub, notes: ['D:\\private\\raw'] }
    assert.equal(auditPublicAggregate(badPubPath).ok, false)

    const badPubCell = { ...goodPub, exclusionCounts: { x: { suppressed: false, suppressionApplied: true, count: 3, value: 3 } } }
    assert.equal(auditPublicAggregate(badPubCell).ok, false)
  })

  it('cluster splitter enforces zero cluster overlap, 60/40 vs 50/30/20, and minimum coverage gate', () => {
    // 20 sessions -> insufficient_sample
    const c20 = makeSyntheticCohort(20, { clusterCount: 8 })
    const s20 = sanitizeSessions(c20.sessions, { hmacKey: SYNTHETIC_KEY, minRouteCount: 5 })
    const sp20 = splitByCluster(s20.sanitizedEvents, c20.clusterMap)
    assert.equal(sp20.coverageGate.metAll, false)
    assert.equal(sp20.coverageGate.status, 'insufficient_sample')

    // 40 sessions -> 60/40
    const c40 = makeSyntheticCohort(40, { clusterCount: 10, tasksPerSession: 10 })
    const s40 = sanitizeSessions(c40.sessions, { hmacKey: SYNTHETIC_KEY, minRouteCount: 5 })
    const sp40 = splitByCluster(s40.sanitizedEvents, c40.clusterMap)
    assert.equal(sp40.scheme, '60/40')
    assert.equal(sp40.coverageGate.metAll, true)
    assert.equal(sp40.counts.confirmSessions, 0)
    assert.equal(sp40.counts.zeroClusterOverlapVerified, true)

    // 65 sessions -> 50/30/20
    const c65 = makeSyntheticCohort(65, { clusterCount: 15, tasksPerSession: 10, highEvery: 2 })
    const s65 = sanitizeSessions(c65.sessions, { hmacKey: SYNTHETIC_KEY, minRouteCount: 5 })
    const sp65 = splitByCluster(s65.sanitizedEvents, c65.clusterMap)
    assert.equal(sp65.scheme, '50/30/20')
    assert.equal(sp65.coverageGate.metAll, true)
    assert.ok(sp65.counts.calibSessions > 0 && sp65.counts.holdoutSessions > 0 && sp65.counts.confirmSessions > 0)
    assert.equal(sp65.counts.calibSessions + sp65.counts.holdoutSessions + sp65.counts.confirmSessions, 65)
  })

  it('replay uses compiled dist/policy, separates normal vs abnormal, applies primary+secondary <5 suppression, and classifies branches', () => {
    const c40 = makeSyntheticCohort(40, { clusterCount: 10, tasksPerSession: 10 })
    const s40 = sanitizeSessions(c40.sessions, { hmacKey: SYNTHETIC_KEY, minRouteCount: 5 })
    const replay = replayDataset(s40.sanitizedEvents)
    assert.equal(replay.policyFingerprint, POLICY_FINGERPRINT_V1)
    assert.ok(replay.policyEngine.includes('dist/policy/index.js'))
    assert.equal(replay.policies.d1_diagnostic.diagnosticOnly, true)
    assert.equal(replay.policies.d1_diagnostic.candidateEligible, false)
    assert.ok(replay.compactionSummary.counts.normal_succeeded > 0)
    assert.ok(replay.compactionSummary.counts.cancelled_or_failed_task > 0)

    // Primary + secondary suppression when exactly 1 non-zero cell is <5
    const sup = suppressCountMap({ a: 2, b: 10, c: 25, d: 0 }, 5)
    assert.equal(sup.a.suppressed, true)
    assert.equal(sup.a.display, '<5 已抑制')
    assert.equal(sup.b.suppressed, true) // secondary suppression blocks differencing
    assert.equal(sup.c.suppressed, false)
    assert.equal(sup.d.suppressed, false)

    // Branch classification checks
    const metGate = { metAll: true }
    assert.equal(classifyExitBranch({ coverageGate: { metAll: false }, replay }).branch, 'insufficient_sample')
    assert.equal(
      classifyExitBranch({ coverageGate: metGate, replay, observedParams: { summaryScale: 1.4 } }).branch,
      'branch_1_m0_mismatch',
    )
    const branch3Replay = {
      ...replay,
      highDemandInterruptionAttribution: { ...replay.highDemandInterruptionAttribution, candidateOnlyCount: 0, netExcessV1MinusOfficial: 0 },
      policies: {
        ...replay.policies,
        v1_default: { ...replay.policies.v1_default, summaryRatioVsOfficial: 1.05, smallTaskCostSavingPct: 1.2, meanActiveSavingPct: 2.0 },
      },
    }
    assert.equal(classifyExitBranch({ coverageGate: metGate, replay: branch3Replay }).branch, 'branch_3_archive')
  })

  it('CLI enforces repo-internal real-data safety guard and completes end-to-end synthetic run in OS temp dir', () => {
    // Must refuse repo-internal path without --allow-synthetic
    assert.throws(() => {
      execFileSync(process.execPath, [CLI_PATH, 'probe', '--input', FIXTURE_PATH], { stdio: 'pipe' })
    }, /Refusing to use repo-internal path/)

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'track-r-r0-test-'))
    try {
      const keyFile = path.join(tmpDir, 'key.bin')
      const outSan = path.join(tmpDir, 'san.json')
      const outPub = path.join(tmpDir, 'pub.json')
      fs.writeFileSync(keyFile, SYNTHETIC_KEY)

      execFileSync(process.execPath, [
        CLI_PATH, 'sanitize',
        '--input', FIXTURE_PATH,
        '--key', keyFile,
        '--output', outSan,
        '--allow-synthetic',
      ], { stdio: 'pipe' })

      execFileSync(process.execPath, [
        CLI_PATH, 'aggregate',
        '--input', outSan,
        '--split-label', 'synthetic-fixture',
        '--output', outPub,
      ], { stdio: 'pipe' })

      const verifyOut = execFileSync(process.execPath, [CLI_PATH, 'verify-public', '--input', outPub], { encoding: 'utf8' })
      assert.equal(JSON.parse(verifyOut).ok, true)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})

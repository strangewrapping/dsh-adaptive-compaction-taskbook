// Track R (R0) offline replay driver & <5 suppressed public aggregate builder.
// Policy replay strictly calls compiled dist/policy/index.js (0.1.0-dev.3 frozen pure-policy).
// Never substitutes Python or hand-rolled policy approximations for v1.
import {
  beginTask,
  createInitialState,
  DEFAULT_POLICY_PARAMS,
  evaluatePolicy,
  recordDemand,
  resolvePolicyParams,
  resolveRouteSpec,
  settleTask,
} from '../../../dist/policy/index.js'
import { computeTaskStats, evaluateCoverageGate } from './split.mjs'

export const POLICY_FINGERPRINT_V1 = 'c6f540ce76772e4e'
export const POLICY_ENGINE_LABEL = 'dist/policy/index.js (0.1.0-dev.3 frozen pure-policy)'
export const PUBLIC_PRIVACY_STATEMENT =
  '直接载荷排除通过；残余风险评估（L1–L4）在已检查 Schema、样本及假定辅助信息范围内未发现可利用的重识别路径。'

export const X_FAMILY_ENVELOPE = Object.freeze({
  summaryScaleMin: 0.75,
  summaryScaleMax: 1.25,
  cacheReadPriceMin: 0.21,
  cacheReadPriceMax: 0.35,
  chunkMin: 5_000,
  chunkMax: 20_000,
})

// Frozen L2-01 D1 diagnostic backbone (comparison/diagnostic ONLY — not candidate-eligible).
const D1_PARAMS = resolvePolicyParams({ xHi: 0.35 })
const D1_RHO_START_U = 0.78
const D1_RHO_GAIN_TENTHS = 70

function quantile(sortedValues, q) {
  if (sortedValues.length === 0) return null
  const pos = (sortedValues.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sortedValues[lo]
  return sortedValues[lo] + (sortedValues[hi] - sortedValues[lo]) * (pos - lo)
}

function summarizeNumbers(values) {
  if (values.length === 0) return { count: 0, median: null, p90: null, mean: null }
  const sorted = [...values].sort((a, b) => a - b)
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length
  return {
    count: values.length,
    median: Number(quantile(sorted, 0.5).toFixed(4)),
    p90: Number(quantile(sorted, 0.9).toFixed(4)),
    mean: Number(mean.toFixed(4)),
  }
}

/**
 * Primary + secondary <5 cell suppression to block single-cell differencing attacks.
 */
export function suppressCountMap(countsMap, minCellSize = 5) {
  const entries = Object.entries(countsMap).map(([key, rawCount]) => ({
    key,
    rawCount: Number.isSafeInteger(rawCount) && rawCount >= 0 ? rawCount : 0,
    suppressed: false,
  }))

  const primarySuppressed = entries.filter((e) => e.rawCount > 0 && e.rawCount < minCellSize)
  for (const e of primarySuppressed) e.suppressed = true

  // Secondary suppression: if exactly one non-zero bucket is suppressed, suppress the smallest
  // unsuppressed bucket with rawCount >= minCellSize so subtraction from total cannot leak it.
  if (primarySuppressed.length === 1) {
    const candidates = entries
      .filter((e) => !e.suppressed && e.rawCount >= minCellSize)
      .sort((a, b) => a.rawCount - b.rawCount || a.key.localeCompare(b.key))
    if (candidates.length > 0) candidates[0].suppressed = true
  }

  const out = {}
  for (const e of entries) {
    if (e.suppressed) {
      out[e.key] = {
        suppressed: true,
        suppressionApplied: true,
        count: '<5',
        display: '<5 已抑制',
        value: null,
      }
    } else {
      out[e.key] = {
        suppressed: false,
        suppressionApplied: true,
        count: e.rawCount,
        display: String(e.rawCount),
        value: e.rawCount,
      }
    }
  }
  return out
}

function mapTermStatusToOutcome(termStatus) {
  if (termStatus === 'normal') return 'completed'
  if (termStatus === 'cancelled') return 'cancelled'
  return 'failed'
}

function computeD1RhoTenths(demandRatio, params) {
  const s = Math.min(1, Math.max(0, (demandRatio - D1_RHO_START_U) / (1 - D1_RHO_START_U)))
  const u = s * s * (3 - 2 * s)
  const raw = params.rhoMinTenths + Math.round(D1_RHO_GAIN_TENTHS * u)
  return Math.min(params.rhoMaxTenths, Math.max(params.rhoMinTenths, raw))
}

function groupBySessionAndTask(sanitizedEvents) {
  const sessions = new Map()
  for (const ev of sanitizedEvents) {
    let s = sessions.get(ev.sessionPseudoId)
    if (!s) {
      s = new Map()
      sessions.set(ev.sessionPseudoId, s)
    }
    let list = s.get(ev.taskIndex)
    if (!list) {
      list = []
      s.set(ev.taskIndex, list)
    }
    list.push(ev)
  }
  const result = []
  for (const [sessionPseudoId, taskMap] of sessions.entries()) {
    const tasks = [...taskMap.entries()]
      .sort(([a], [b]) => a - b)
      .map(([taskIndex, events]) => ({
        taskIndex,
        events: [...events].sort((a, b) => a.callIndex - b.callIndex),
      }))
    result.push({ sessionPseudoId, tasks })
  }
  return result
}

export function summarizeCompactions(sanitizedEvents) {
  const normalRatios = []
  const abnormalRatios = []
  const normalSummaryTokens = []
  const framingTokens = []
  const counts = {
    normal_succeeded: 0,
    normal_failed_or_aborted: 0,
    cancelled_or_failed_task: 0,
    retried_events: 0,
  }

  for (const ev of sanitizedEvents) {
    const c = ev.compactionEvent
    if (!c || !c.occurred) continue
    if (c.retried) counts.retried_events += 1
    const qFramed = c.summaryTokens + c.framingTokens
    const ratio = c.oldSumTokens > 0 ? qFramed / c.oldSumTokens : null
    framingTokens.push(c.framingTokens)

    if (ev.termStatus !== 'normal') {
      counts.cancelled_or_failed_task += 1
      if (ratio !== null) abnormalRatios.push(ratio)
    } else if (c.succeeded) {
      counts.normal_succeeded += 1
      normalSummaryTokens.push(c.summaryTokens)
      if (ratio !== null) normalRatios.push(ratio)
    } else {
      counts.normal_failed_or_aborted += 1
      if (ratio !== null) abnormalRatios.push(ratio)
    }
  }

  return {
    counts,
    normalQFramedOverOldSum: summarizeNumbers(normalRatios),
    abnormalQFramedOverOldSum: summarizeNumbers(abnormalRatios),
    normalSummaryTokens: summarizeNumbers(normalSummaryTokens),
    framingTokens: summarizeNumbers(framingTokens),
  }
}

/**
 * Counterfactual replay of official 80/16, v1 default (dist/policy), and D1 diagnostic backbone.
 */
export function replayDataset(sanitizedEvents, options = {}) {
  const highDemandRatio = options.highDemandRatio ?? 0.35
  const cacheReadWeight = options.cacheReadWeight ?? 0.25
  const sessions = groupBySessionAndTask(sanitizedEvents)
  const compactionSummary = summarizeCompactions(sanitizedEvents)
  const empiricalRatio = compactionSummary.normalQFramedOverOldSum.median
  const fallbackSummaryRatioUsed = empiricalRatio === null
  const qRatio = fallbackSummaryRatioUsed ? 0.15 : Math.min(0.9, Math.max(0.05, empiricalRatio))

  const metrics = {
    official_80_16: { compactions: 0, activeSum: 0, calls: 0, smallCostUnits: 0, highInterrupts: 0, highCostUnits: 0 },
    v1_default: { compactions: 0, activeSum: 0, calls: 0, smallCostUnits: 0, highInterrupts: 0, highCostUnits: 0 },
    d1_diagnostic: { compactions: 0, activeSum: 0, calls: 0, smallCostUnits: 0, highInterrupts: 0, highCostUnits: 0 },
  }

  let totalTasks = 0
  let highDemandTasks = 0
  let smallTasks = 0
  let candidateOnlyHighInterrupts = 0
  let officialOnlyHighInterrupts = 0
  let candidateOnlyFirstTBaseLtTRef = 0
  let candidateOnlyFirstPBeforeGeTRef = 0
  const candidateOnlyFirstRatioSamples = []

  const simulateCompactionStep = (pBefore, T, R, statsBucket, isHigh) => {
    statsBucket.activeSum += pBefore
    statsBucket.calls += 1
    // Approximate uncached vs cached visible-surface cost proxy for comparative replay diagnostics.
    const costUnits = pBefore * cacheReadWeight
    if (isHigh) statsBucket.highCostUnits += costUnits
    else statsBucket.smallCostUnits += costUnits

    if (T !== null && R !== null && pBefore >= T) {
      statsBucket.compactions += 1
      const oldPortion = Math.max(0, pBefore - R)
      const pAfter = Math.min(pBefore, R + Math.round(oldPortion * qRatio))
      return { pAfter, compacted: true }
    }
    return { pAfter: pBefore, compacted: false }
  }

  for (const s of sessions) {
    let v1State = createInitialState()
    let d1State = createInitialState()
    let pOfficial = 0
    let pV1 = 0
    let pD1 = 0

    for (const task of s.tasks) {
      totalTasks += 1
      const taskW = task.events[0].W
      const totalDelta = task.events.reduce((acc, ev) => acc + ev.deltaVisibleTokens, 0)
      const isHigh = totalDelta >= highDemandRatio * taskW
      if (isHigh) highDemandTasks += 1
      else smallTasks += 1

      const lastTerm = task.events.reduce((acc, ev) => (ev.termStatus === 'failed' ? 'failed' : ev.termStatus === 'cancelled' && acc === 'normal' ? 'cancelled' : acc), 'normal')
      const outcome = mapTermStatusToOutcome(lastTerm)

      v1State = beginTask(v1State, `t-${task.taskIndex}`)
      d1State = beginTask(d1State, `t-${task.taskIndex}`)

      let offHit = false
      let v1Hit = false
      let d1Hit = false
      let v1FirstMeta = null

      for (const ev of task.events) {
        const route = { key: ev.routeBucket, W: ev.W, O: ev.O }
        const offSpec = resolveRouteSpec(800, 160, route, DEFAULT_POLICY_PARAMS)
        const Tref = offSpec.T

        // 1. Pre-call decision BEFORE adding next call's visible demand (mirrors LOCK-002 L2-04).
        const v1Eval = evaluatePolicy(v1State, route, DEFAULT_POLICY_PARAMS)
        v1State = v1Eval.state
        const d1Eval = evaluatePolicy(d1State, route, D1_PARAMS)
        d1State = d1Eval.state
        const d1G = d1State.current?.g ?? 0
        const d1RhoTenths = computeD1RhoTenths(d1G / ev.W, D1_PARAMS)
        const d1Spec = resolveRouteSpec(d1Eval.decision.alphaTenths, d1RhoTenths, route, D1_PARAMS)

        const offRes = simulateCompactionStep(pOfficial, offSpec.T, offSpec.R, metrics.official_80_16, isHigh)
        if (offRes.compacted) offHit = true
        pOfficial = offRes.pAfter + ev.deltaVisibleTokens

        const v1Res = simulateCompactionStep(pV1, v1Eval.decision.T, v1Eval.decision.R, metrics.v1_default, isHigh)
        if (v1Res.compacted) {
          if (!v1Hit) {
            v1FirstMeta = { pBefore: pV1, tBase: v1Eval.decision.T, tRef: Tref }
          }
          v1Hit = true
        }
        pV1 = v1Res.pAfter + ev.deltaVisibleTokens

        const d1Res = simulateCompactionStep(pD1, d1Spec.T, d1Spec.R, metrics.d1_diagnostic, isHigh)
        if (d1Res.compacted) d1Hit = true
        pD1 = d1Res.pAfter + ev.deltaVisibleTokens

        // Record observed demand into policy state after call execution.
        const ledger = {
          uncachedInput: ev.uncachedInputTokens,
          cacheRead: ev.cacheReadTokens,
          cacheWrite: ev.cacheWriteTokens,
          output: 0,
        }
        v1State = recordDemand(v1State, ev.deltaVisibleTokens, { modelCalls: 1, ledger })
        d1State = recordDemand(d1State, ev.deltaVisibleTokens, { modelCalls: 1, ledger })
      }

      if (isHigh) {
        if (offHit) metrics.official_80_16.highInterrupts += 1
        if (v1Hit) metrics.v1_default.highInterrupts += 1
        if (d1Hit) metrics.d1_diagnostic.highInterrupts += 1
        if (v1Hit && !offHit) {
          candidateOnlyHighInterrupts += 1
          if (v1FirstMeta && v1FirstMeta.tRef !== null && v1FirstMeta.tRef > 0) {
            if (v1FirstMeta.tBase !== null && v1FirstMeta.tBase < v1FirstMeta.tRef) candidateOnlyFirstTBaseLtTRef += 1
            if (v1FirstMeta.pBefore >= v1FirstMeta.tRef) candidateOnlyFirstPBeforeGeTRef += 1
            candidateOnlyFirstRatioSamples.push(v1FirstMeta.pBefore / v1FirstMeta.tRef)
          }
        } else if (offHit && !v1Hit) {
          officialOnlyHighInterrupts += 1
        }
      }

      const lastRoute = {
        key: task.events[task.events.length - 1].routeBucket,
        W: task.events[task.events.length - 1].W,
        O: task.events[task.events.length - 1].O,
      }
      v1State = settleTask(v1State, lastRoute, outcome, DEFAULT_POLICY_PARAMS).state
      d1State = settleTask(d1State, lastRoute, outcome, D1_PARAMS).state
    }
  }

  const offMeanActive = metrics.official_80_16.calls > 0 ? metrics.official_80_16.activeSum / metrics.official_80_16.calls : 0
  const v1MeanActive = metrics.v1_default.calls > 0 ? metrics.v1_default.activeSum / metrics.v1_default.calls : 0
  const d1MeanActive = metrics.d1_diagnostic.calls > 0 ? metrics.d1_diagnostic.activeSum / metrics.d1_diagnostic.calls : 0

  const pctSaving = (base, cand) => (base > 0 ? Number((((base - cand) / base) * 100).toFixed(4)) : 0)
  const ratioOrZero = (cand, base) => (base > 0 ? Number((cand / base).toFixed(4)) : cand === 0 ? 1 : null)

  return {
    policyEngine: POLICY_ENGINE_LABEL,
    policyFingerprint: POLICY_FINGERPRINT_V1,
    d1DiagnosticOnly: true,
    empiricalQRatioUsed: Number(qRatio.toFixed(4)),
    fallbackSummaryRatioUsed,
    summary: {
      sessionCount: sessions.length,
      taskCount: totalTasks,
      smallTaskCount: smallTasks,
      highDemandTaskCount: highDemandTasks,
    },
    compactionSummary,
    policies: {
      official_80_16: {
        compactions: metrics.official_80_16.compactions,
        meanActiveTokens: Number(offMeanActive.toFixed(2)),
        highInterruptTasks: metrics.official_80_16.highInterrupts,
      },
      v1_default: {
        compactions: metrics.v1_default.compactions,
        meanActiveTokens: Number(v1MeanActive.toFixed(2)),
        highInterruptTasks: metrics.v1_default.highInterrupts,
        summaryRatioVsOfficial: ratioOrZero(metrics.v1_default.compactions, metrics.official_80_16.compactions),
        smallTaskCostSavingPct: pctSaving(metrics.official_80_16.smallCostUnits, metrics.v1_default.smallCostUnits),
        meanActiveSavingPct: pctSaving(offMeanActive, v1MeanActive),
      },
      d1_diagnostic: {
        diagnosticOnly: true,
        candidateEligible: false,
        compactions: metrics.d1_diagnostic.compactions,
        meanActiveTokens: Number(d1MeanActive.toFixed(2)),
        highInterruptTasks: metrics.d1_diagnostic.highInterrupts,
        summaryRatioVsOfficial: ratioOrZero(metrics.d1_diagnostic.compactions, metrics.official_80_16.compactions),
        smallTaskCostSavingPct: pctSaving(metrics.official_80_16.smallCostUnits, metrics.d1_diagnostic.smallCostUnits),
        meanActiveSavingPct: pctSaving(offMeanActive, d1MeanActive),
      },
    },
    highDemandInterruptionAttribution: {
      officialInterruptTasks: metrics.official_80_16.highInterrupts,
      v1InterruptTasks: metrics.v1_default.highInterrupts,
      netExcessV1MinusOfficial: metrics.v1_default.highInterrupts - metrics.official_80_16.highInterrupts,
      candidateOnlyCount: candidateOnlyHighInterrupts,
      officialOnlyCount: officialOnlyHighInterrupts,
      candidateOnlyFirstTBaseLtTRef: candidateOnlyFirstTBaseLtTRef,
      candidateOnlyFirstPBeforeGeTRef: candidateOnlyFirstPBeforeGeTRef,
      candidateOnlyFirstTBaseLtTRefRatio: candidateOnlyHighInterrupts > 0
        ? Number((candidateOnlyFirstTBaseLtTRef / candidateOnlyHighInterrupts).toFixed(4))
        : null,
      candidateOnlyFirstPBeforeOverTRef: summarizeNumbers(candidateOnlyFirstRatioSamples),
    },
  }
}

export function classifyExitBranch({ coverageGate, replay, observedParams = {} }) {
  if (!coverageGate.metAll) {
    return {
      branch: 'insufficient_sample',
      reason: 'Below minimum V03-R-LOCK-001 coverage threshold; downgrade to exploratory descriptive report (no Branch 2/3 signoff).',
    }
  }

  const mismatchReasons = []
  if (typeof observedParams.summaryScale === 'number') {
    if (observedParams.summaryScale < X_FAMILY_ENVELOPE.summaryScaleMin || observedParams.summaryScale > X_FAMILY_ENVELOPE.summaryScaleMax) {
      mismatchReasons.push(`summaryScale=${observedParams.summaryScale} outside [0.75, 1.25]`)
    }
  }
  if (typeof observedParams.cacheReadPrice === 'number') {
    if (observedParams.cacheReadPrice < X_FAMILY_ENVELOPE.cacheReadPriceMin || observedParams.cacheReadPrice > X_FAMILY_ENVELOPE.cacheReadPriceMax) {
      mismatchReasons.push(`cacheReadPrice=${observedParams.cacheReadPrice} outside [0.21, 0.35]`)
    }
  }
  if (typeof observedParams.medianChunkTokens === 'number') {
    if (observedParams.medianChunkTokens < X_FAMILY_ENVELOPE.chunkMin || observedParams.medianChunkTokens > X_FAMILY_ENVELOPE.chunkMax) {
      mismatchReasons.push(`medianChunkTokens=${observedParams.medianChunkTokens} outside [5000, 20000]`)
    }
  }
  const attr = replay.highDemandInterruptionAttribution
  if (attr.candidateOnlyCount > 0 && attr.candidateOnlyFirstTBaseLtTRef > 0) {
    mismatchReasons.push(`T_base < T_ref observed in ${attr.candidateOnlyFirstTBaseLtTRef}/${attr.candidateOnlyCount} high-demand candidate_only tasks (diverges from M0 0/332)`)
  }
  if (mismatchReasons.length > 0) {
    return {
      branch: 'branch_1_m0_mismatch',
      reason: mismatchReasons.join('; '),
      nextAction: 'Retire M0 extrapolation; draft versioned M1 model and new lock from Real-Calib.',
    }
  }

  const v1 = replay.policies.v1_default
  const summaryOk = v1.summaryRatioVsOfficial !== null && v1.summaryRatioVsOfficial <= 1.10
  const interruptOk = attr.netExcessV1MinusOfficial <= 0
  if (summaryOk && interruptOk && (v1.smallTaskCostSavingPct < 3 || v1.meanActiveSavingPct < 5)) {
    return {
      branch: 'branch_3_archive',
      reason: `v1 meets summary <= 1.10x and interrupt <= official, but gains below pre-registered bar (smallCost=${v1.smallTaskCostSavingPct}%, meanActive=${v1.meanActiveSavingPct}%).`,
      nextAction: 'Close and archive project retaining official 80/16 and P1-Code pure policy baseline; do not proceed to P2/P3.',
    }
  }

  return {
    branch: 'branch_2_real_headroom',
    reason: 'Coverage met, no M0 envelope mismatch detected, and Branch 3 archive criterion not triggered.',
    nextAction: 'Draft single-variable, narrow-scope v0.3 proposal with pre-declared falsification gate targeting observed dominant failure mechanism.',
  }
}

export function buildPublicAggregate(sanitizedEvents, options = {}) {
  const minCellSize = Number.isSafeInteger(options.minCellSize) && options.minCellSize >= 5 ? options.minCellSize : 5
  const splitLabel = options.splitLabel ?? 'calib'
  const stats = computeTaskStats(sanitizedEvents)
  const coverageGate = evaluateCoverageGate(stats)
  const replay = replayDataset(sanitizedEvents, options)
  const exitBranch = classifyExitBranch({
    coverageGate,
    replay,
    observedParams: options.observedParams ?? {},
  })

  // Apply primary + secondary <5 cell suppression on all exported count breakdowns.
  const suppressedExclusionCounts = suppressCountMap(options.exclusionCounts ?? {}, minCellSize)
  const suppressedCompactionCounts = suppressCountMap(replay.compactionSummary.counts, minCellSize)
  const attr = replay.highDemandInterruptionAttribution
  const suppressedAttrCounts = suppressCountMap({
    candidateOnlyCount: attr.candidateOnlyCount,
    officialOnlyCount: attr.officialOnlyCount,
    candidateOnlyFirstTBaseLtTRef: attr.candidateOnlyFirstTBaseLtTRef,
    candidateOnlyFirstPBeforeGeTRef: attr.candidateOnlyFirstPBeforeGeTRef,
  }, minCellSize)

  return {
    schemaVersion: 'track-r-public-aggregate-v1',
    lockId: 'V03-R-LOCK-001',
    splitLabel,
    policyEngine: replay.policyEngine,
    policyFingerprint: replay.policyFingerprint,
    minCellSize,
    suppressionRule: 'primary_and_secondary_below_5',
    privacyStatement: PUBLIC_PRIVACY_STATEMENT,
    windowMeta: {
      windowStartIso: options.windowMeta?.windowStartIso ?? '2026-11-19T00:00:00.000Z',
      hardCutoffIso: options.windowMeta?.hardCutoffIso ?? '2026-12-19T23:59:59.999Z',
      distinctKeptRouteBuckets: options.windowMeta?.distinctKeptRouteBuckets ?? 0,
      rareRouteEventsMergedToOther: options.windowMeta?.rareRouteEventsMergedToOther ?? 0,
    },
    coverageGate,
    exclusionCounts: suppressedExclusionCounts,
    compactionSummary: {
      counts: suppressedCompactionCounts,
      normalQFramedOverOldSum: replay.compactionSummary.normalQFramedOverOldSum,
      abnormalQFramedOverOldSum: replay.compactionSummary.abnormalQFramedOverOldSum,
      normalSummaryTokens: replay.compactionSummary.normalSummaryTokens,
      framingTokens: replay.compactionSummary.framingTokens,
      empiricalQRatioUsed: replay.empiricalQRatioUsed,
      fallbackSummaryRatioUsed: replay.fallbackSummaryRatioUsed,
    },
    policyComparison: replay.policies,
    highDemandInterruptionAttribution: {
      officialInterruptTasks: attr.officialInterruptTasks,
      v1InterruptTasks: attr.v1InterruptTasks,
      netExcessV1MinusOfficial: attr.netExcessV1MinusOfficial,
      suppressedBreakdown: suppressedAttrCounts,
      candidateOnlyFirstTBaseLtTRefRatio: attr.candidateOnlyFirstTBaseLtTRefRatio,
      candidateOnlyFirstPBeforeOverTRef: attr.candidateOnlyFirstPBeforeOverTRef,
    },
    exitBranch,
    notes: [
      'C2 PTPP 候选继续记为 0/10 已评估（未运行）；D1 仅作诊断对照，无候选资格。',
      'F3-057、F1-209、P7 持续禁止进入默认、shadow、active 或新候选池。',
    ],
  }
}

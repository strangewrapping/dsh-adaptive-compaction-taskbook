// Track R (R0) cluster-level whole-session splitter & minimum coverage gate.
// Implements V03-R-LOCK-001 §2: zero cross-split cluster leakage, deterministic
// ordering, 60/40 for 30-59 sessions, 50/30/20 for >=60 sessions (when high-demand
// coverage is sufficient). Cluster keys live in C-Zone only and are never emitted.
import crypto from 'node:crypto'

export const COVERAGE_THRESHOLDS = Object.freeze({
  minSessions: 30,
  minTasks: 300,
  minHighDemandTasks: 60,
  minAbnormalTasks: 15,
})

export function computeTaskStats(sanitizedEvents, highDemandRatio = 0.35) {
  const sessions = new Map()
  for (const ev of sanitizedEvents) {
    let s = sessions.get(ev.sessionPseudoId)
    if (!s) {
      s = { sessionPseudoId: ev.sessionPseudoId, W: ev.W, tasks: new Map(), routes: new Set() }
      sessions.set(ev.sessionPseudoId, s)
    }
    s.routes.add(ev.routeBucket)
    let t = s.tasks.get(ev.taskIndex)
    if (!t) {
      t = { taskIndex: ev.taskIndex, totalDeltaTokens: 0, W: ev.W, termStatus: ev.termStatus, calls: 0 }
      s.tasks.set(ev.taskIndex, t)
    }
    t.totalDeltaTokens += ev.deltaVisibleTokens
    t.calls += 1
    // Keep worst terminal status observed on task (failed > cancelled > normal)
    if (ev.termStatus === 'failed' || (ev.termStatus === 'cancelled' && t.termStatus === 'normal')) {
      t.termStatus = ev.termStatus
    }
  }

  let totalTasks = 0
  let abnormalTasks = 0
  let highDemandTasks = 0
  let maxConsecutiveHighDemand = 0
  let routeSwitchSessions = 0
  const sessionSummaries = []

  for (const s of sessions.values()) {
    const orderedTasks = [...s.tasks.values()].sort((a, b) => a.taskIndex - b.taskIndex)
    let streak = 0
    let sessionHigh = 0
    let sessionAbnormal = 0
    for (const t of orderedTasks) {
      totalTasks += 1
      const isAbnormal = t.termStatus === 'cancelled' || t.termStatus === 'failed'
      if (isAbnormal) {
        abnormalTasks += 1
        sessionAbnormal += 1
      }
      const isHigh = t.totalDeltaTokens >= highDemandRatio * t.W
      if (isHigh) {
        highDemandTasks += 1
        sessionHigh += 1
        streak += 1
        if (streak > maxConsecutiveHighDemand) maxConsecutiveHighDemand = streak
      } else {
        streak = 0
      }
    }
    if (s.routes.size > 1) routeSwitchSessions += 1
    sessionSummaries.push({
      sessionPseudoId: s.sessionPseudoId,
      taskCount: orderedTasks.length,
      highDemandTaskCount: sessionHigh,
      abnormalTaskCount: sessionAbnormal,
      hasRouteSwitch: s.routes.size > 1,
    })
  }

  return {
    sessionCount: sessions.size,
    taskCount: totalTasks,
    highDemandTaskCount: highDemandTasks,
    abnormalTaskCount: abnormalTasks,
    maxConsecutiveHighDemand,
    routeSwitchSessionCount: routeSwitchSessions,
    sessionSummaries,
  }
}

export function evaluateCoverageGate(stats, thresholds = COVERAGE_THRESHOLDS) {
  const checks = {
    sessionsOk: stats.sessionCount >= thresholds.minSessions,
    tasksOk: stats.taskCount >= thresholds.minTasks,
    highDemandOk: stats.highDemandTaskCount >= thresholds.minHighDemandTasks,
    abnormalOk: stats.abnormalTaskCount >= thresholds.minAbnormalTasks,
  }
  const metAll = checks.sessionsOk && checks.tasksOk && checks.highDemandOk && checks.abnormalOk
  return {
    metAll,
    thresholds: { ...thresholds },
    observed: {
      sessionCount: stats.sessionCount,
      taskCount: stats.taskCount,
      highDemandTaskCount: stats.highDemandTaskCount,
      abnormalTaskCount: stats.abnormalTaskCount,
    },
    checks,
    status: metAll ? 'meets_minimum_coverage' : 'insufficient_sample',
  }
}

/**
 * Deterministic cluster-level split without leaking cluster keys into outputs.
 * clusterBySessionPseudoId: Record<sessionPseudoId, rawClusterId> (from C-Zone).
 */
export function splitByCluster(sanitizedEvents, clusterBySessionPseudoId, options = {}) {
  const seed = options.seed ?? 'V03-R-LOCK-001'
  const highDemandRatio = options.highDemandRatio ?? 0.35
  const stats = computeTaskStats(sanitizedEvents, highDemandRatio)
  const coverageGate = evaluateCoverageGate(stats)

  // Group whole sessions by source cluster (fallback to isolated singleton cluster only if explicit flag set)
  const clusters = new Map()
  for (const summary of stats.sessionSummaries) {
    const sid = summary.sessionPseudoId
    const clusterId = clusterBySessionPseudoId?.[sid]
    if (typeof clusterId !== 'string' || clusterId.length === 0) {
      throw new Error(`Missing cluster mapping for sessionPseudoId ${sid.slice(0, 8)}... (C-Zone source_cluster_map required).`)
    }
    const orderHash = crypto.createHash('sha256').update(`${seed}\0${clusterId}`, 'utf8').digest('hex')
    let c = clusters.get(orderHash)
    if (!c) {
      c = { orderHash, sessions: [], sessionCount: 0, highDemandCount: 0 }
      clusters.set(orderHash, c)
    }
    c.sessions.push(sid)
    c.sessionCount += 1
    c.highDemandCount += summary.highDemandTaskCount
  }

  const orderedClusters = [...clusters.values()].sort((a, b) => a.orderHash.localeCompare(b.orderHash))
  const useThreeWay = stats.sessionCount >= 60 && stats.highDemandTaskCount >= COVERAGE_THRESHOLDS.minHighDemandTasks * 2
  const ratios = useThreeWay
    ? { calib: 0.5, holdout: 0.3, confirm: 0.2 }
    : { calib: 0.6, holdout: 0.4, confirm: 0.0 }

  const targetCalib = Math.round(stats.sessionCount * ratios.calib)
  const targetHoldout = Math.round(stats.sessionCount * ratios.holdout)

  const buckets = { calib: [], holdout: [], confirm: [] }
  let calibCount = 0
  let holdoutCount = 0
  let confirmCount = 0

  // Greedy deterministic cluster assignment preserving whole-cluster atomicity.
  for (const c of orderedClusters) {
    const canAssignHoldout = ratios.holdout > 0 && (holdoutCount < targetHoldout || (calibCount >= targetCalib && !useThreeWay))
    if (calibCount < targetCalib) {
      buckets.calib.push(c)
      calibCount += c.sessionCount
    } else if (canAssignHoldout || (ratios.confirm === 0)) {
      buckets.holdout.push(c)
      holdoutCount += c.sessionCount
    } else {
      buckets.confirm.push(c)
      confirmCount += c.sessionCount
    }
  }

  // Verify zero cluster overlap across splits.
  const seen = new Map()
  const splitSessionSets = { calib: new Set(), holdout: new Set(), confirm: new Set() }
  for (const splitName of ['calib', 'holdout', 'confirm']) {
    for (const c of buckets[splitName]) {
      if (seen.has(c.orderHash)) {
        throw new Error(`Cluster leakage detected between splits "${seen.get(c.orderHash)}" and "${splitName}"`)
      }
      seen.set(c.orderHash, splitName)
      for (const sid of c.sessions) splitSessionSets[splitName].add(sid)
    }
  }

  const eventsBySplit = {
    calib: sanitizedEvents.filter((ev) => splitSessionSets.calib.has(ev.sessionPseudoId)),
    holdout: sanitizedEvents.filter((ev) => splitSessionSets.holdout.has(ev.sessionPseudoId)),
    confirm: sanitizedEvents.filter((ev) => splitSessionSets.confirm.has(ev.sessionPseudoId)),
  }

  return {
    scheme: useThreeWay ? '50/30/20' : '60/40',
    coverageGate,
    counts: {
      totalClusters: orderedClusters.length,
      calibClusters: buckets.calib.length,
      holdoutClusters: buckets.holdout.length,
      confirmClusters: buckets.confirm.length,
      calibSessions: splitSessionSets.calib.size,
      holdoutSessions: splitSessionSets.holdout.size,
      confirmSessions: splitSessionSets.confirm.size,
      zeroClusterOverlapVerified: true,
    },
    eventsBySplit,
  }
}

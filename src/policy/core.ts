import { mapDemandToTarget } from './mapping.js'
import { resolveRouteSpec } from './route.js'
import type { PolicyReason, PolicyStatus, ResolvedPolicySpec, RouteInput, ValidRoute } from './route.js'
import type { PolicyParams } from './spec.js'
import { DEFAULT_POLICY_PARAMS, POLICY_SPEC, POLICY_STATE_VERSION } from './spec.js'

export type TaskOutcome = 'completed' | 'cancelled' | 'failed'

/** Billing buckets are secondary evidence only; none of them feeds D_i or thresholds. */
export interface BillingLedger {
  readonly uncachedInput: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly output: number
}

export const ZERO_LEDGER: BillingLedger = Object.freeze({
  uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 0,
})

export interface DemandDetails {
  readonly modelCalls?: number
  readonly ledger?: Partial<BillingLedger>
  readonly normalSettlement?: boolean
}

export interface CurrentTask {
  readonly id: string
  readonly g: number
  readonly modelCalls: number
  readonly ledger: BillingLedger
  readonly normalSettlement: boolean
}

/** Numeric-only per-task record. No message text, tool output, path, or credential can enter this shape. */
export interface TaskRecord {
  readonly id: string
  readonly D: number
  readonly outcome: TaskOutcome
  readonly modelCalls: number
  readonly valid: boolean
  readonly low: boolean
  readonly eligible: boolean
  readonly ledger: BillingLedger
}

export interface PolicyState {
  readonly spec: typeof POLICY_SPEC
  readonly version: typeof POLICY_STATE_VERSION
  readonly nextTaskId: number
  readonly current: CurrentTask | null
  readonly records: readonly TaskRecord[]
  /** Aggregates below are derived at settlement so evaluation is O(1) in history length. */
  readonly validCompletedCount: number
  readonly eligibleCount: number
  readonly anomalyCount: number
  readonly eligibleSumD: number
  readonly ledgerSums: BillingLedger
  /** Valid completed D values kept in ascending order for O(1) median reads. */
  readonly sortedValidD: readonly number[]
  readonly alphaTenths: number
  readonly rhoTenths: number
  readonly basis: string | null
  readonly temporaryRaised: boolean
}

export interface Rational {
  readonly num: number
  readonly den: number
}

export interface PolicyStats {
  readonly validCompletedCount: number
  readonly eligibleCount: number
  readonly excludedLowCount: number
  readonly anomalyCount: number
  readonly eligibleSumD: number
  readonly meanEligibleD: Rational | null
  readonly ledgerMean: BillingLedger | null
}

export interface PolicyDecision {
  readonly status: PolicyStatus
  readonly reason?: PolicyReason
  readonly alphaTenths: number
  readonly rhoTenths: number
  readonly T: number | null
  readonly R: number | null
  readonly W: number | null
  readonly O: number | null
  readonly H: number
  readonly coldStart: boolean
  readonly temporaryRaised: boolean
  readonly cooling: boolean
  readonly dHat: Rational
  readonly historicalTarget: { readonly alphaTenths: number; readonly rhoTenths: number }
  readonly stats: PolicyStats
}

export interface Evaluation {
  readonly state: PolicyState
  readonly decision: PolicyDecision
}

export interface Settlement {
  readonly state: PolicyState
  readonly record: TaskRecord
  readonly decision: PolicyDecision
}

export class PolicyStateError extends Error {
  override readonly name = 'PolicyStateError'
  constructor(readonly code: 'NO_ACTIVE_TASK' | 'TASK_ALREADY_ACTIVE' | 'INVALID_DEMAND' | 'INTEGER_OVERFLOW', message: string) {
    super(message)
  }
}

export function createInitialState(): PolicyState {
  return Object.freeze({
    spec: POLICY_SPEC,
    version: POLICY_STATE_VERSION,
    nextTaskId: 1,
    current: null,
    records: Object.freeze([]),
    validCompletedCount: 0,
    eligibleCount: 0,
    anomalyCount: 0,
    eligibleSumD: 0,
    ledgerSums: ZERO_LEDGER,
    sortedValidD: Object.freeze([]),
    alphaTenths: 550,
    rhoTenths: 150,
    basis: null,
    temporaryRaised: false,
  })
}

function safeAdd(a: number, b: number, what: string): number {
  const sum = a + b
  if (!Number.isSafeInteger(sum)) throw new PolicyStateError('INTEGER_OVERFLOW', `${what} exceeds Number.MAX_SAFE_INTEGER`)
  return sum
}

function ledgerValue(value: unknown, name: string): number {
  if (value === undefined) return 0
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new PolicyStateError('INVALID_DEMAND', `ledger.${name} must be a non-negative safe integer`)
  }
  return value as number
}

/** Start a direct-human task segment; an existing unsettled segment must settle first. */
export function beginTask(state: PolicyState, id = `task-${state.nextTaskId}`): PolicyState {
  if (state.current !== null) {
    throw new PolicyStateError('TASK_ALREADY_ACTIVE', `task "${state.current.id}" is still active`)
  }
  if (typeof id !== 'string' || id.length === 0) throw new PolicyStateError('INVALID_DEMAND', 'task id must be non-empty')
  return {
    ...state,
    nextTaskId: safeAdd(state.nextTaskId, 1, 'nextTaskId'),
    current: Object.freeze({ id, g: 0, modelCalls: 0, ledger: ZERO_LEDGER, normalSettlement: true }),
  }
}

/**
 * Add newly model-visible tokens to the active task. g is monotone within a
 * task: shadowing old nodes later never subtracts from what the task demanded.
 */
export function recordDemand(state: PolicyState, tokens: number, details: DemandDetails = {}): PolicyState {
  const current = state.current
  if (current === null) throw new PolicyStateError('NO_ACTIVE_TASK', 'cannot record demand without an active task')
  if (!Number.isSafeInteger(tokens) || tokens < 0) {
    throw new PolicyStateError('INVALID_DEMAND', 'tokens must be a non-negative safe integer')
  }
  const calls = details.modelCalls ?? 0
  if (!Number.isSafeInteger(calls) || calls < 0) throw new PolicyStateError('INVALID_DEMAND', 'modelCalls must be a non-negative safe integer')
  if (details.normalSettlement !== undefined && typeof details.normalSettlement !== 'boolean') {
    throw new PolicyStateError('INVALID_DEMAND', 'normalSettlement must be a boolean')
  }
  const ledger = details.ledger ?? {}
  const nextLedger: BillingLedger = Object.freeze({
    uncachedInput: safeAdd(current.ledger.uncachedInput, ledgerValue(ledger.uncachedInput, 'uncachedInput'), 'ledger.uncachedInput'),
    cacheRead: safeAdd(current.ledger.cacheRead, ledgerValue(ledger.cacheRead, 'cacheRead'), 'ledger.cacheRead'),
    cacheWrite: safeAdd(current.ledger.cacheWrite, ledgerValue(ledger.cacheWrite, 'cacheWrite'), 'ledger.cacheWrite'),
    output: safeAdd(current.ledger.output, ledgerValue(ledger.output, 'output'), 'ledger.output'),
  })
  return {
    ...state,
    current: Object.freeze({
      ...current,
      g: safeAdd(current.g, tokens, 'current.g'),
      modelCalls: safeAdd(current.modelCalls, calls, 'current.modelCalls'),
      ledger: nextLedger,
      normalSettlement: details.normalSettlement ?? current.normalSettlement,
    }),
  }
}

/** Summaries are derived on demand; the sum stays exact and is never rounded into control. */
export function computeStats(state: PolicyState): PolicyStats {
  const valid = state.validCompletedCount
  return Object.freeze({
    validCompletedCount: valid,
    eligibleCount: state.eligibleCount,
    excludedLowCount: valid - state.eligibleCount,
    anomalyCount: state.anomalyCount,
    eligibleSumD: state.eligibleSumD,
    meanEligibleD: state.eligibleCount === 0 ? null : Object.freeze({ num: state.eligibleSumD, den: state.eligibleCount }),
    ledgerMean: valid === 0 ? null : Object.freeze({
      uncachedInput: state.ledgerSums.uncachedInput / valid,
      cacheRead: state.ledgerSums.cacheRead / valid,
      cacheWrite: state.ledgerSums.cacheWrite / valid,
      output: state.ledgerSums.output / valid,
    }),
  })
}

function isWindow(value: unknown): value is number {
  // Number.isSafeInteger is already false for every non-number runtime value.
  return Number.isSafeInteger(value) && (value as number) > 0
}

interface ParsedRoute {
  readonly validRoute: ValidRoute
  readonly basis: string
}

/** Parse both capacity fields once; a valid W with a malformed O is not a usable route. */
function parseRoute(route: RouteInput | null | undefined, params: PolicyParams): ParsedRoute | null {
  const W = route?.W
  const O = route?.O
  if (!isWindow(W) || typeof O !== 'number' || !Number.isSafeInteger(O) || O < 0) return null
  const key = typeof route?.key === 'string' ? route.key : 'anonymous'
  return {
    validRoute: { key, W, O },
    basis: `${key}|${W}|${O}|${params.headroomTokens}`,
  }
}

interface HistoryView {
  readonly stats: PolicyStats
  readonly historicalTarget: { readonly alphaTenths: number; readonly rhoTenths: number }
  readonly dHat: Rational
  readonly coldStart: boolean
}

function historyView(state: PolicyState, route: ValidRoute, params: PolicyParams): HistoryView {
  const stats = computeStats(state)
  const g = state.current?.g ?? 0
  const midpointAlpha = Math.round((params.alphaMinTenths + params.alphaMaxTenths) / 2)
  const midpointRho = Math.round((params.rhoMinTenths + params.rhoMaxTenths) / 2)
  if (stats.meanEligibleD !== null) {
    const { num, den } = stats.meanEligibleD
    const historicalTarget = mapDemandToTarget(num / den, route.W, params)
    const observed = g * den > num
    return {
      stats,
      historicalTarget,
      dHat: observed ? { num: g, den: 1 } : { num, den },
      coldStart: false,
    }
  }
  if (stats.validCompletedCount < params.warmupTasks) {
    const priorDemand = ((params.xLo + params.xHi) / 2) * route.W
    const observed = g >= priorDemand
    return {
      stats,
      historicalTarget: { alphaTenths: midpointAlpha, rhoTenths: midpointRho },
      dHat: observed ? { num: g, den: 1 } : { num: Math.round(priorDemand), den: 1 },
      coldStart: true,
    }
  }
  return {
    stats,
    historicalTarget: { alphaTenths: params.alphaMinTenths, rhoTenths: params.rhoMinTenths },
    dHat: { num: g, den: 1 },
    coldStart: false,
  }
}

function makeDecision(
  state: PolicyState,
  params: PolicyParams,
  route: RouteInput | null | undefined,
  levels: { alphaTenths: number; rhoTenths: number },
  history: HistoryView,
  temporaryRaised: boolean,
): { state: PolicyState; decision: PolicyDecision } {
  const spec: ResolvedPolicySpec = resolveRouteSpec(levels.alphaTenths, levels.rhoTenths, route, params)
  const cooling = !temporaryRaised
    && (levels.alphaTenths > history.historicalTarget.alphaTenths || levels.rhoTenths > history.historicalTarget.rhoTenths)
  const nextState: PolicyState = {
    ...state,
    alphaTenths: levels.alphaTenths,
    rhoTenths: levels.rhoTenths,
    basis: parseRoute(route, params)?.basis ?? state.basis,
    temporaryRaised,
  }
  const decision: PolicyDecision = {
    status: spec.status,
    ...spec.reason === undefined ? {} : { reason: spec.reason },
    alphaTenths: spec.alphaTenths,
    rhoTenths: spec.rhoTenths,
    T: spec.T,
    R: spec.R,
    W: spec.W,
    O: spec.O,
    H: spec.H,
    coldStart: history.coldStart,
    temporaryRaised,
    cooling,
    dHat: Object.freeze({ ...history.dHat }),
    historicalTarget: Object.freeze({ ...history.historicalTarget }),
    stats: history.stats,
  }
  return { state: nextState, decision: Object.freeze(decision) }
}

/**
 * Pure pre-step evaluation. Route changes re-normalize raw D history against
 * the target window. Only upward moves are considered here; decreases belong
 * exclusively to a settlement boundary.
 */
export function evaluatePolicy(state: PolicyState, route: RouteInput | null | undefined, params: PolicyParams = DEFAULT_POLICY_PARAMS): Evaluation {
  if (state.spec !== POLICY_SPEC || state.version !== POLICY_STATE_VERSION) {
    throw new PolicyStateError('INVALID_DEMAND', 'unsupported policy state')
  }
  const parsed = parseRoute(route, params)
  if (parsed === null) {
    const placeholder: HistoryView = {
      stats: computeStats(state),
      historicalTarget: { alphaTenths: state.alphaTenths, rhoTenths: state.rhoTenths },
      dHat: { num: state.current?.g ?? 0, den: 1 },
      coldStart: false,
    }
    // With no valid window there is no normalization basis; resolveRouteSpec returns an explicit fallback/unavailable.
    return makeDecision(state, params, route, { alphaTenths: state.alphaTenths, rhoTenths: state.rhoTenths }, placeholder, false)
  }
  const { validRoute, basis } = parsed
  const history = historyView(state, validRoute, params)
  const sameBasis = state.basis === basis
  let alpha = sameBasis ? state.alphaTenths : history.historicalTarget.alphaTenths
  let rho = sameBasis ? state.rhoTenths : history.historicalTarget.rhoTenths
  let temporaryRaised = sameBasis ? state.temporaryRaised : false
  const g = state.current?.g ?? 0
  const historical = history.stats.meanEligibleD
  let candidate = history.historicalTarget
  if (historical !== null) {
    if (g * historical.den > historical.num) candidate = mapDemandToTarget(g, validRoute.W, params)
  } else if (g > 0) {
    // A value below the warm-up midpoint maps below the prior, so the upward
    // deadband naturally leaves the prior unchanged without a second threshold.
    candidate = mapDemandToTarget(g, validRoute.W, params)
  }
  const raisedAlpha = candidate.alphaTenths >= alpha + params.deltaUpTenths
  const raisedRho = candidate.rhoTenths >= rho + params.deltaUpTenths
  if (raisedAlpha) alpha = candidate.alphaTenths
  if (raisedRho) rho = candidate.rhoTenths
  if (raisedAlpha || raisedRho) temporaryRaised = true
  return makeDecision(state, params, route, { alphaTenths: alpha, rhoTenths: rho }, history, temporaryRaised)
}

function medianSorted(sorted: readonly number[]): number {
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** Insert into the immutable ascending valid-D series at the upper-bound position. */
function insertSorted(sorted: readonly number[], value: number): readonly number[] {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid]! <= value) lo = mid + 1
    else hi = mid
  }
  const result = new Array<number>(sorted.length + 1)
  for (let i = 0; i < lo; i += 1) result[i] = sorted[i]!
  result[lo] = value
  for (let i = lo; i < sorted.length; i += 1) result[i + 1] = sorted[i]!
  return Object.freeze(result)
}

/**
 * Settle the active task. Successful normal completions with model calls enter
 * the sample; failures, cancellations and zero-call segments are anomalies.
 * Downward moves are capped per settlement; route changes start from fresh
 * normalized history, never from the old route's percentage.
 */
export function settleTask(
  state: PolicyState,
  route: RouteInput | null | undefined,
  outcome: TaskOutcome,
  params: PolicyParams = DEFAULT_POLICY_PARAMS,
): Settlement {
  const current = state.current
  if (current === null) throw new PolicyStateError('NO_ACTIVE_TASK', 'cannot settle without an active task')
  const parsed = parseRoute(route, params)
  if (parsed === null) {
    throw new PolicyStateError('INVALID_DEMAND', 'settlement requires a valid current route window and output reservation')
  }
  const { validRoute, basis } = parsed
  // Normalize a changed route against settled history only (no online evidence).
  const normalized = historyView({ ...state, current: null }, validRoute, params).historicalTarget
  let alpha = state.basis === basis ? state.alphaTenths : normalized.alphaTenths
  let rho = state.basis === basis ? state.rhoTenths : normalized.rhoTenths

  const valid = outcome === 'completed' && current.modelCalls > 0 && current.normalSettlement
  let low = false
  let eligible = false
  let sortedValidD = state.sortedValidD
  if (valid) {
    sortedValidD = insertSorted(sortedValidD, current.g)
    const gmin = Math.max(params.gminAbs, params.windowFloorRatio * validRoute.W)
    const floor = Math.max(gmin, params.theta * medianSorted(sortedValidD))
    low = current.g < floor
    eligible = !low
  }
  const record: TaskRecord = Object.freeze({
    id: current.id,
    D: current.g,
    outcome,
    modelCalls: current.modelCalls,
    valid,
    low,
    eligible,
    ledger: current.ledger,
  })
  const records = Object.freeze([...state.records, record])
  const ledgerSums: BillingLedger = valid ? Object.freeze({
    uncachedInput: safeAdd(state.ledgerSums.uncachedInput, current.ledger.uncachedInput, 'ledgerSums.uncachedInput'),
    cacheRead: safeAdd(state.ledgerSums.cacheRead, current.ledger.cacheRead, 'ledgerSums.cacheRead'),
    cacheWrite: safeAdd(state.ledgerSums.cacheWrite, current.ledger.cacheWrite, 'ledgerSums.cacheWrite'),
    output: safeAdd(state.ledgerSums.output, current.ledger.output, 'ledgerSums.output'),
  }) : state.ledgerSums
  const afterSamples: PolicyState = {
    ...state,
    records,
    validCompletedCount: state.validCompletedCount + (valid ? 1 : 0),
    eligibleCount: state.eligibleCount + (eligible ? 1 : 0),
    anomalyCount: state.anomalyCount + (valid ? 0 : 1),
    eligibleSumD: eligible ? safeAdd(state.eligibleSumD, current.g, 'eligibleSumD') : state.eligibleSumD,
    ledgerSums,
    sortedValidD,
    current: null,
    temporaryRaised: false,
  }
  const history = historyView(afterSamples, validRoute, params)
  const target = history.historicalTarget
  alpha = adjustSettledLevel(alpha, target.alphaTenths, params.maxAlphaDownTenths, params.deltaUpTenths)
  rho = adjustSettledLevel(rho, target.rhoTenths, params.maxRhoDownTenths, params.deltaUpTenths)
  const finalState: PolicyState = {
    ...afterSamples,
    alphaTenths: alpha,
    rhoTenths: rho,
    basis,
  }
  return { state: finalState, record, decision: evaluatePolicy(finalState, route, params).decision }
}

/** One-dimensional settlement rule: raise with deadband, cool by cap, otherwise hold. */
function adjustSettledLevel(current: number, target: number, maxDown: number, deltaUp: number): number {
  if (target >= current + deltaUp) return target
  if (target < current) return Math.max(target, current - maxDown)
  return current
}

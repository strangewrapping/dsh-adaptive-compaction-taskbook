import { test } from 'node:test'
import {
  PolicyConfigError, PolicyStateError, beginTask, computeStats, createInitialState, evaluatePolicy,
  mapDemandToTarget, policyParamsHash, recordDemand, resolvePolicyParams, resolveRouteSpec, settleTask,
} from '../../src/policy/index.js'
import { DESKTOP_ROUTE, DEFAULTS, assert } from './helpers.js'

function exactError(fn: () => unknown, Ctor: typeof Error, name: string, message: string, code?: string): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof Ctor)
    assert.equal(error.name, name)
    assert.equal(error.message, message)
    if (code !== undefined) assert.equal((error as Error & { code: string }).code, code)
    return true
  })
}

function demandWhere(predicate: (target: { alphaTenths: number; rhoTenths: number }) => boolean): number {
  for (let g = 100; g < 800_000; g += 100) {
    if (predicate(mapDemandToTarget(g, DESKTOP_ROUTE.W))) return g
  }
  throw new Error('fixture demand not found')
}

function routeBasis(): string {
  return `${DESKTOP_ROUTE.key}|${DESKTOP_ROUTE.W}|${DESKTOP_ROUTE.O}|${DEFAULTS.headroomTokens}`
}

function craftedActive(g: number, alphaTenths: number, rhoTenths: number, id = 'crafted', base = createInitialState()) {
  return {
    ...recordDemand(beginTask(base, id), g, { modelCalls: 1 }),
    alphaTenths, rhoTenths, basis: routeBasis(),
  }
}

test('hardening: state error names and every public error message are stable contracts', () => {
  const active = beginTask(createInitialState(), 'active-id')
  exactError(() => beginTask(active), PolicyStateError, 'PolicyStateError', 'task "active-id" is still active', 'TASK_ALREADY_ACTIVE')
  exactError(() => beginTask(createInitialState(), ''), PolicyStateError, 'PolicyStateError', 'task id must be non-empty', 'INVALID_DEMAND')
  exactError(() => recordDemand(createInitialState(), 1), PolicyStateError, 'PolicyStateError', 'cannot record demand without an active task', 'NO_ACTIVE_TASK')
  exactError(() => recordDemand(active, 1.5), PolicyStateError, 'PolicyStateError', 'tokens must be a non-negative safe integer', 'INVALID_DEMAND')
  exactError(() => recordDemand(active, 1, { modelCalls: 1.5 }), PolicyStateError, 'PolicyStateError', 'modelCalls must be a non-negative safe integer', 'INVALID_DEMAND')
  exactError(() => recordDemand(active, 1, { normalSettlement: 'no' as never }), PolicyStateError, 'PolicyStateError', 'normalSettlement must be a boolean', 'INVALID_DEMAND')
  for (const [key, value] of [['uncachedInput', -1], ['cacheRead', 1.5], ['cacheWrite', NaN], ['output', '1']] as const) {
    exactError(() => recordDemand(active, 1, { ledger: { [key]: value as never } }), PolicyStateError, 'PolicyStateError',
      `ledger.${key} must be a non-negative safe integer`, 'INVALID_DEMAND')
  }
  exactError(() => recordDemand(active, 1, { ledger: { cacheRead: Number.MAX_SAFE_INTEGER + 1 } }), PolicyStateError, 'PolicyStateError',
    'ledger.cacheRead must be a non-negative safe integer', 'INVALID_DEMAND')
  exactError(() => evaluatePolicy({ ...active, spec: 'bad' } as never, DESKTOP_ROUTE), PolicyStateError, 'PolicyStateError', 'unsupported policy state', 'INVALID_DEMAND')
  exactError(() => settleTask(createInitialState(), DESKTOP_ROUTE, 'completed'), PolicyStateError, 'PolicyStateError', 'cannot settle without an active task', 'NO_ACTIVE_TASK')
  exactError(() => settleTask(active, { W: DESKTOP_ROUTE.W }, 'completed'), PolicyStateError, 'PolicyStateError',
    'settlement requires a valid current route window and output reservation', 'INVALID_DEMAND')
  exactError(() => settleTask(active, { W: 0, O: 0 }, 'completed'), PolicyStateError, 'PolicyStateError',
    'settlement requires a valid current route window and output reservation', 'INVALID_DEMAND')
  exactError(() => beginTask({ ...createInitialState(), nextTaskId: Number.MAX_SAFE_INTEGER }), PolicyStateError, 'PolicyStateError',
    'nextTaskId exceeds Number.MAX_SAFE_INTEGER', 'INTEGER_OVERFLOW')
  for (const key of ['uncachedInput', 'cacheRead', 'cacheWrite', 'output'] as const) {
    const heavy = recordDemand(beginTask(createInitialState(), `heavy-${key}`), 0, { ledger: { [key]: Number.MAX_SAFE_INTEGER } })
    exactError(() => recordDemand(heavy, 0, { ledger: { [key]: 1 } }), PolicyStateError, 'PolicyStateError',
      `ledger.${key} exceeds Number.MAX_SAFE_INTEGER`, 'INTEGER_OVERFLOW')
  }
  assert.equal(computeStats(createInitialState()).ledgerMean, null)
})

test('hardening: ledger sums keep all four buckets separate and average by division', () => {
  let state = recordDemand(beginTask(createInitialState(), 'ledger'), 50_000, {
    modelCalls: 1, ledger: { uncachedInput: 10, cacheRead: 20, cacheWrite: 30, output: 40 },
  })
  state = settleTask(state, DESKTOP_ROUTE, 'completed').state
  state = recordDemand(beginTask(state, 'ledger-2'), 60_000, {
    modelCalls: 1, ledger: { uncachedInput: 30, cacheRead: 40, cacheWrite: 50, output: 60 },
  })
  state = settleTask(state, DESKTOP_ROUTE, 'completed').state
  assert.deepEqual(computeStats(state).ledgerMean, { uncachedInput: 20, cacheRead: 30, cacheWrite: 40, output: 50 })
  assert.deepEqual(state.ledgerSums, { uncachedInput: 40, cacheRead: 60, cacheWrite: 80, output: 100 })
})

test('hardening: online upward deadband is inclusive at exactly 0.5pp and never lowers a cooling level', () => {
  const initial = beginTask(createInitialState(), 'online-boundary')
  assert.equal(initial.temporaryRaised, false)
  const atAlphaBoundary = demandWhere(t => t.alphaTenths === 555)
  const alphaEdge = evaluatePolicy(recordDemand(initial, atAlphaBoundary), DESKTOP_ROUTE)
  assert.equal(alphaEdge.decision.alphaTenths, 555)
  assert.equal(alphaEdge.decision.temporaryRaised, true)
  assert.equal(Object.hasOwn(alphaEdge.decision, 'reason'), false)
  assert.equal(alphaEdge.state.temporaryRaised, true)
  const frozen = evaluatePolicy(alphaEdge.state, DESKTOP_ROUTE)
  assert.deepEqual([frozen.decision.alphaTenths, frozen.decision.rhoTenths], [alphaEdge.decision.alphaTenths, alphaEdge.decision.rhoTenths])
  assert.equal(frozen.decision.cooling, false)

  const atRhoBoundary = demandWhere(t => t.rhoTenths === 155)
  const rhoEdge = evaluatePolicy(recordDemand(initial, atRhoBoundary), DESKTOP_ROUTE)
  assert.equal(rhoEdge.decision.rhoTenths, 155)
  assert.equal(rhoEdge.decision.temporaryRaised, true)

  // Only alpha clears the deadband: OR must still mark temporaryRaised.
  const alphaOnlyG = demandWhere(t => t.alphaTenths >= 555 && t.rhoTenths < 155)
  const alphaOnly = evaluatePolicy(recordDemand(initial, alphaOnlyG), DESKTOP_ROUTE)
  assert.ok(alphaOnly.decision.alphaTenths >= 555)
  assert.equal(alphaOnly.decision.rhoTenths, 150)
  assert.equal(alphaOnly.decision.temporaryRaised, true)
  assert.equal(alphaOnly.decision.cooling, false)

  // Craft a rho-only raise above an alpha level the candidate cannot reach.
  const rhoOnlyG = demandWhere(t => t.alphaTenths === 565 && t.rhoTenths === 155)
  const rhoOnly = evaluatePolicy(craftedActive(rhoOnlyG, 570, 150), DESKTOP_ROUTE)
  assert.equal(rhoOnly.decision.alphaTenths, 570)
  assert.equal(rhoOnly.decision.rhoTenths, 155)
  assert.equal(rhoOnly.decision.temporaryRaised, true)

  // Idle evaluation on a residual cooled level: no lower move, cooling true for either coordinate alone.
  const alphaResidual = evaluatePolicy(craftedActive(0, 580, 150), DESKTOP_ROUTE)
  assert.deepEqual([alphaResidual.decision.alphaTenths, alphaResidual.decision.rhoTenths], [580, 150])
  assert.equal(alphaResidual.decision.cooling, true)
  assert.equal(alphaResidual.decision.temporaryRaised, false)
  const rhoResidual = evaluatePolicy(craftedActive(0, 550, 160), DESKTOP_ROUTE)
  assert.deepEqual([rhoResidual.decision.alphaTenths, rhoResidual.decision.rhoTenths], [550, 160])
  assert.equal(rhoResidual.decision.cooling, true)
  const bothResidual = evaluatePolicy(craftedActive(0, 580, 160), DESKTOP_ROUTE)
  assert.equal(bothResidual.decision.cooling, true)
})

test('hardening: warm-up dHat, invalid-route placeholder, and cold start reports prior without fake mean', () => {
  const initial = beginTask(createInitialState(), 'placeholder')
  const low = evaluatePolicy(recordDemand(initial, 10_000), DESKTOP_ROUTE).decision
  assert.equal(low.coldStart, true)
  assert.equal(low.dHat.den, 1)
  assert.equal(low.dHat.num, Math.round(0.175 * DESKTOP_ROUTE.W))
  const observed = evaluatePolicy(recordDemand(initial, 200_000), DESKTOP_ROUTE).decision
  assert.deepEqual(observed.dHat, { num: 200_000, den: 1 })
  assert.equal(observed.temporaryRaised, true)
  const invalid = evaluatePolicy(initial, { W: DESKTOP_ROUTE.W, O: -1 })
  assert.deepEqual(invalid.decision.dHat, { num: 0, den: 1 })
  assert.deepEqual(invalid.decision.historicalTarget, { alphaTenths: 550, rhoTenths: 150 })
  assert.equal(invalid.decision.temporaryRaised, false)
  assert.equal(invalid.decision.W, DESKTOP_ROUTE.W)
  assert.equal(invalid.decision.O, null)
  assert.equal(invalid.decision.H, DEFAULTS.headroomTokens)
})

test('hardening: eligible-history dHat rational, equal-mean boundary, coldStart and warm-up count boundary', () => {
  let state = createInitialState()
  const demands = [100_000, 120_000, 150_000, 230_000]
  for (const [index, D] of demands.entries()) {
    state = recordDemand(beginTask(state, `hist-${index}`), D, { modelCalls: 1 })
    state = settleTask(state, DESKTOP_ROUTE, 'completed').state
  }
  assert.deepEqual(computeStats(state).meanEligibleD, { num: 600_000, den: 4 })
  assert.equal(state.eligibleCount, 4)
  const idle = evaluatePolicy(beginTask(state, 'idle-after-mean'), DESKTOP_ROUTE).decision
  assert.equal(idle.coldStart, false)
  assert.deepEqual(idle.dHat, { num: 600_000, den: 4 })
  assert.equal(evaluatePolicy(recordDemand(beginTask(state, 'above-mean'), 160_000), DESKTOP_ROUTE).decision.dHat.num, 160_000)
  // Equality g == mean must keep the exact rational representation, not rewrite it to den=1.
  const equalOut = evaluatePolicy(craftedActive(150_000, idle.alphaTenths, idle.rhoTenths, 'equal-probe', state), DESKTOP_ROUTE)
  assert.deepEqual(equalOut.decision.dHat, { num: 600_000, den: 4 })
  const aboveOut = evaluatePolicy(craftedActive(160_000, idle.alphaTenths, idle.rhoTenths, 'above-probe', state), DESKTOP_ROUTE)
  assert.deepEqual(aboveOut.decision.dHat, { num: 160_000, den: 1 })

  // Fourth low task crosses warmupTasks=4: prior is no longer cold, even with no eligible sample.
  let lowState = createInitialState()
  for (let i = 0; i < 4; i += 1) {
    lowState = recordDemand(beginTask(lowState, `low-${i}`), 1_000 + i, { modelCalls: 1 })
    lowState = settleTask(lowState, DESKTOP_ROUTE, 'completed').state
    if (i < 3) assert.equal(evaluatePolicy(beginTask(lowState, `probe-${i}`), DESKTOP_ROUTE).decision.coldStart, true)
  }
  const warmed = evaluatePolicy(lowState, DESKTOP_ROUTE).decision
  assert.equal(warmed.coldStart, false)
  assert.equal(warmed.stats.validCompletedCount, 4)
})

test('hardening: route key normalization and invalid-route evaluation leave state untouched', () => {
  const initial = beginTask(createInitialState(), 'basis-probe')
  const from = (route: Record<string, unknown>) => evaluatePolicy(initial, route as never).state
  assert.equal(from({ W: DESKTOP_ROUTE.W, O: DESKTOP_ROUTE.O }).basis, `${'anonymous'}|${DESKTOP_ROUTE.W}|${DESKTOP_ROUTE.O}|65536`)
  assert.equal(from({ key: 123, W: DESKTOP_ROUTE.W, O: DESKTOP_ROUTE.O }).basis, `${'anonymous'}|${DESKTOP_ROUTE.W}|${DESKTOP_ROUTE.O}|65536`)
  assert.equal(from({ key: 'named/route', W: DESKTOP_ROUTE.W, O: DESKTOP_ROUTE.O }).basis, `named/route|${DESKTOP_ROUTE.W}|${DESKTOP_ROUTE.O}|65536`)
  for (const route of [
    { W: 0, O: 12 }, { W: -1, O: 12 }, { W: 10.5, O: 12 }, { W: 0.5, O: 12 },
    { W: Number.MAX_SAFE_INTEGER + 1, O: 12 }, { W: NaN, O: 12 }, { W: 'bad', O: 12 },
    { W: DESKTOP_ROUTE.W, O: undefined }, null,
  ]) {
    const out = evaluatePolicy(initial, route as never)
    assert.equal(out.decision.status, 'unavailable')
    assert.equal(out.state.alphaTenths, initial.alphaTenths)
    assert.equal(out.state.rhoTenths, initial.rhoTenths)
    assert.equal(out.state.basis, initial.basis)
    assert.equal(out.state.temporaryRaised, false)
    assert.equal(out.state.current?.g, 0)
  }
})

test('hardening: median of even samples is the average of the two middle values', () => {
  const params = resolvePolicyParams({ gminAbs: 0, windowFloorRatio: 0, theta: 0.5 })
  // Insertion must locate the sorted position, not rely on nondecreasing arrivals.
  let ordered = createInitialState()
  for (const [index, D] of [100_000, 300_000, 200_000, 10_000].entries()) {
    ordered = recordDemand(beginTask(ordered, `order-${index}`), D, { modelCalls: 1 })
    ordered = settleTask(ordered, DESKTOP_ROUTE, 'completed', params).state
    const expected = ordered.records.map(r => r.D).sort((a, b) => a - b)
    assert.deepEqual(ordered.sortedValidD, expected)
  }
  // First 100k qualifies; second 40k is above avg(70k)*0.5=35k but below max(100k)*0.5=50k.
  let state = recordDemand(beginTask(createInitialState(), 'median-1'), 100_000, { modelCalls: 1 })
  state = settleTask(state, DESKTOP_ROUTE, 'completed', params).state
  state = recordDemand(beginTask(state, 'median-2'), 40_000, { modelCalls: 1 })
  state = settleTask(state, DESKTOP_ROUTE, 'completed', params).state
  assert.equal(state.records[1]?.low, false)
  assert.equal(state.records[1]?.eligible, true)
  assert.deepEqual(state.sortedValidD, [40_000, 100_000])
  // A 30k second sample is below avg(65k)*0.5=32.5k and must be low.
  let other = recordDemand(beginTask(createInitialState(), 'median-a'), 100_000, { modelCalls: 1 })
  other = settleTask(other, DESKTOP_ROUTE, 'completed', params).state
  other = recordDemand(beginTask(other, 'median-b'), 30_000, { modelCalls: 1 })
  other = settleTask(other, DESKTOP_ROUTE, 'completed', params).state
  assert.equal(other.records[1]?.low, true)
  assert.equal(other.records[1]?.eligible, false)
})

test('hardening: settlement raises on exact deadband, holds inside it, cools capped, and normalizes before sampling', () => {
  const exactRise = settleTask(craftedActive(demandWhere(t => t.alphaTenths === 505), 500, 100), DESKTOP_ROUTE, 'completed')
  assert.equal(exactRise.state.alphaTenths, 505)
  const holdAbove = settleTask(craftedActive(demandWhere(t => t.alphaTenths === 553), 550, 150), DESKTOP_ROUTE, 'completed')
  assert.equal(holdAbove.state.alphaTenths, 550)
  const exactRhoRise = settleTask(craftedActive(demandWhere(t => t.rhoTenths === 135), 500, 130), DESKTOP_ROUTE, 'completed')
  assert.equal(exactRhoRise.state.rhoTenths, 135)
  const holdRho = settleTask(craftedActive(demandWhere(t => t.rhoTenths === 153), 550, 150), DESKTOP_ROUTE, 'completed')
  assert.equal(holdRho.state.rhoTenths, 150)

  // Valid samples cool at most cap per coordinate; anomaly records never become low/eligible.
  const anomaly = recordDemand(beginTask(createInitialState(), 'anomaly'), 400_000)
  const anomalyOut = settleTask(anomaly, DESKTOP_ROUTE, 'failed')
  assert.equal(anomalyOut.record.valid, false)
  assert.equal(anomalyOut.record.low, false)
  assert.equal(anomalyOut.record.eligible, false)
  assert.equal(anomalyOut.state.validCompletedCount, 0)
  assert.equal(anomalyOut.state.anomalyCount, 1)

  // Route switched only at settlement: no prior evaluate on target basis; both coordinates must re-normalize.
  const other = { key: 'other/model', W: 524_288, O: 100_000 }
  for (const [a, r] of [[500, 120], [700, 200]] as const) {
    const out = settleTask(craftedActive(160_000, a, r), other, 'completed')
    const target = mapDemandToTarget(160_000, other.W)
    assert.deepEqual([out.state.alphaTenths, out.state.rhoTenths], [target.alphaTenths, target.rhoTenths])
    assert.equal(out.state.basis, `other/model|${other.W}|${other.O}|65536`)
  }
  const lowerTarget = mapDemandToTarget(100_000, other.W)
  const cooled = settleTask(craftedActive(100_000, 700, 200), other, 'completed')
  assert.deepEqual([cooled.state.alphaTenths, cooled.state.rhoTenths], [lowerTarget.alphaTenths, lowerTarget.rhoTenths])
  for (let i = 0; i < 12; i += 1) {
    let overflow = recordDemand(beginTask(createInitialState(), `sum-overflow-${i}`), 1, {
      modelCalls: 1, ledger: { uncachedInput: 1, cacheRead: 1, cacheWrite: 1, output: 1 },
    })
    const key = (['uncachedInput', 'cacheRead', 'cacheWrite', 'output'] as const)[i % 4]!
    overflow = { ...overflow, ledgerSums: { ...overflow.ledgerSums, [key]: Number.MAX_SAFE_INTEGER }, validCompletedCount: 1 }
    if (i < 4) {
      exactError(() => settleTask(overflow, DESKTOP_ROUTE, 'completed'), PolicyStateError, 'PolicyStateError',
        `ledgerSums.${key} exceeds Number.MAX_SAFE_INTEGER`, 'INTEGER_OVERFLOW')
    }
  }
})

test('hardening: resolveRouteSpec directly validates malformed routes and all reason branches', () => {
  const p = DEFAULTS
  const invalidW: unknown[] = [undefined, null, '100', {}, 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]
  for (const W of invalidW) {
    const out = resolveRouteSpec(550, 150, { W, O: 12 }, p)
    assert.equal(out.status, 'unavailable')
    assert.equal(out.reason, 'INVALID_WINDOW')
    assert.equal(out.W, null)
    assert.equal(out.O, 12)
  }
  for (const O of ['x', {}, null, NaN, 1.5]) {
    const out = resolveRouteSpec(550, 150, { W: 0, O }, p)
    assert.equal(out.reason, 'INVALID_WINDOW')
    assert.equal(out.O, null)
  }
  for (const O of [undefined, null, '1', {}, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const out = resolveRouteSpec(550, 150, { W: DESKTOP_ROUTE.W, O }, p)
    assert.equal(out.status, 'unavailable')
    assert.equal(out.reason, 'INVALID_OUTPUT_RESERVATION')
    assert.deepEqual([out.W, out.O], [DESKTOP_ROUTE.W, null])
  }
  // Message budget > 0 but pressure budget < 0, and exact zero boundaries.
  const squeezed = resolveRouteSpec(400, 100, { W: 60_000, O: 0 }, p)
  assert.equal(squeezed.reason, 'PRESSURE_BUDGET_EXHAUSTED')
  assert.equal(squeezed.pressureBudgetTokens, -5_536)
  for (const route of [{ W: 65_536, O: 0 }, { W: 100_000, O: 100_000 - 65_536 }]) {
    const out = resolveRouteSpec(400, 100, route, p)
    assert.equal(out.reason, 'PRESSURE_BUDGET_EXHAUSTED')
    assert.equal(out.pressureBudgetTokens, 0)
  }
  assert.equal(resolveRouteSpec(400, 100, { W: 100, O: 200 }, p).reason, 'PRESSURE_BUDGET_EXHAUSTED')
  // Fractional levels and one-fractional coordinate combinations fail the level domain.
  for (const [a, r] of [[400.5, 100], [400, 100.5], [NaN, 100], [400, NaN], [1000.5, 100]] as const) {
    const out = resolveRouteSpec(a, r, DESKTOP_ROUTE, p)
    assert.equal(out.status, 'fallback')
    assert.equal(out.reason, 'POLICY_LEVELS_INVALID')
  }
  // Exact equality on both capacity and R/T boundaries.
  const eqParams = resolvePolicyParams({ headroomTokens: 6 })
  const eqCap = resolveRouteSpec(400, 100, { W: 10, O: 0 }, eqParams)
  assert.equal(eqCap.status, 'adaptive')
  assert.deepEqual([eqCap.T, eqCap.R], [4, 1])
  const zeroGuard = resolveRouteSpec(400, 100, { W: 1, O: 0 }, resolvePolicyParams({ headroomTokens: 0 }))
  assert.equal(zeroGuard.reason, 'RETENTION_NOT_BELOW_THRESHOLD')
  const fallbackTieParams = resolvePolicyParams({ headroomTokens: 9 })
  const tie = resolveRouteSpec(399, 100, { W: 10, O: 0 }, fallbackTieParams)
  assert.equal(tie.status, 'unavailable')
  assert.equal(tie.reason, 'RETENTION_NOT_BELOW_THRESHOLD')
})

test('hardening: configuration errors use exact names, fields and messages', () => {
  const checkConfig = (fn: () => unknown, message: string, code = 'INVALID_POLICY_CONFIG') =>
    exactError(fn, PolicyConfigError, 'PolicyConfigError', message, code)
  checkConfig(() => resolvePolicyParams(null as never), 'overrides: must be a plain object')
  checkConfig(() => resolvePolicyParams({ nope: 1 }), 'unknown policy parameter "nope"', 'UNKNOWN_POLICY_PARAM')
  checkConfig(() => resolvePolicyParams({ xLo: 0 }), 'xLo: must be a finite number in [0.01, 0.25]')
  checkConfig(() => resolvePolicyParams({ theta: 0 }), 'theta: must be a finite number in (0, 1]')
  checkConfig(() => resolvePolicyParams({ xLo: 0.25, xHi: 0.25 }), 'xLo: must be strictly less than xHi (0.25)')
  checkConfig(() => resolvePolicyParams({ xLo: 0.25, xHi: 0.2 }), 'xLo: must be strictly less than xHi (0.2)')
  checkConfig(() => resolvePolicyParams({ xHi: 0.9 }), 'xHi: must be a finite number in [0.1, 0.8]')
  checkConfig(() => resolvePolicyParams({ xHi: NaN }), 'xHi: must be a finite number in [0.1, 0.8]')
  checkConfig(() => resolvePolicyParams({ warmupTasks: '3' }), 'warmupTasks: must be an integer in [1, 100]')
  checkConfig(() => resolvePolicyParams({ warmupTasks: 1.5 }), 'warmupTasks: must be an integer in [1, 100]')
  checkConfig(() => resolvePolicyParams({ gminAbs: 1.5 }), 'gminAbs: must be an integer in [0, 100000000]')
  checkConfig(() => resolvePolicyParams({ headroomTokens: '1' }), 'headroomTokens: must be an integer in [0, 10000000]')
  checkConfig(() => resolvePolicyParams({ deltaUpTenths: 1.5 }), 'deltaUpTenths: must be an integer in [1, 50]')
  checkConfig(() => resolvePolicyParams({ maxAlphaDownTenths: 1.5 }), 'maxAlphaDownTenths: must be an integer in [1, 100]')
  checkConfig(() => resolvePolicyParams({ maxRhoDownTenths: 1.5 }), 'maxRhoDownTenths: must be an integer in [1, 50]')
  const unknown = resolvePolicyParams({})
  assert.throws(() => resolvePolicyParams({ alphaMinTenths: 1 }), /alphaMinTenths: is a frozen policy-spec v1 structural constant/)
  assert.deepEqual(unknown, resolvePolicyParams())
})

test('hardening: canonical parameter hash is pinned and zero-pads short hex', () => {
  assert.equal(policyParamsHash(), 'c6f540ce76772e4e')
  const leadingZero = resolvePolicyParams({ theta: 0.30015 })
  assert.equal(policyParamsHash(leadingZero), '09581070c0dc23ae')
})

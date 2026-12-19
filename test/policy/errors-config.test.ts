import { test } from 'node:test'
import { DEFAULTS, DESKTOP_ROUTE, assert } from './helpers.js'
import {
  DEFAULT_POLICY_PARAMS, beginTask, computeStats, continuousTarget,
  createInitialState, evaluatePolicy, mapDemandToTarget, policyParamsHash, recordDemand,
  resolvePolicyParams, resolveRouteSpec, settleTask,
} from '../../src/policy/index.js'

test('policy configuration accepts every bounded calibration field and rejects malformed input', () => {
  const tuned = resolvePolicyParams({
    xLo: 0.08, xHi: 0.40, warmupTasks: 7, theta: 0.6, gminAbs: 0,
    windowFloorRatio: 0.10, headroomTokens: 0, deltaUpTenths: 1,
    maxAlphaDownTenths: 100, maxRhoDownTenths: 50,
  })
  assert.deepEqual({ ...tuned }, {
    ...DEFAULT_POLICY_PARAMS, xLo: 0.08, xHi: 0.40, warmupTasks: 7, theta: 0.6, gminAbs: 0,
    windowFloorRatio: 0.10, headroomTokens: 0, deltaUpTenths: 1, maxAlphaDownTenths: 100, maxRhoDownTenths: 50,
  })
  assert.equal(resolvePolicyParams({ theta: 1 }).theta, 1)
  assert.equal(resolvePolicyParams({ xLo: 0.01, xHi: 0.80 }).xHi, 0.80)
  for (const bad of [null, [], 'x', 3] as unknown[]) {
    assert.throws(() => resolvePolicyParams(bad as Record<string, unknown>), (error: unknown) => {
      return error instanceof Error && (error as { code?: string }).code === 'INVALID_POLICY_CONFIG'
    })
  }
  assert.throws(() => resolvePolicyParams({ nope: 1 }), (error: unknown) => {
    return error instanceof Error && (error as { code?: string }).code === 'UNKNOWN_POLICY_PARAM'
  })
  for (const key of ['alphaMinTenths', 'alphaMaxTenths', 'rhoMinTenths', 'rhoMaxTenths', 'fallbackThresholdTenths']) {
    assert.throws(() => resolvePolicyParams({ [key]: 1 }), /frozen policy-spec v1 structural constant/)
  }
  const invalidNumbers: Record<string, unknown>[] = [
    { xLo: 0.001 }, { xLo: 0.3, xHi: 0.4 }, { xLo: 'bad' }, { xHi: 0.9 }, { xHi: NaN },
    { warmupTasks: 0 }, { warmupTasks: 101 }, { warmupTasks: 1.5 }, { warmupTasks: '3' },
    { theta: 0 }, { theta: 1.0001 }, { theta: Infinity }, { theta: 'half' },
    { gminAbs: -1 }, { gminAbs: 100_000_001 }, { gminAbs: 1.1 }, { gminAbs: '8192' },
    { windowFloorRatio: 0.21 }, { windowFloorRatio: 0.2 }, { windowFloorRatio: -0.1 }, { windowFloorRatio: NaN },
    { headroomTokens: -1 }, { headroomTokens: 10_000_001 }, { headroomTokens: 0.5 }, { headroomTokens: '1' },
    { deltaUpTenths: 0 }, { deltaUpTenths: 51 }, { deltaUpTenths: 1.1 }, { deltaUpTenths: '5' },
    { maxAlphaDownTenths: 0 }, { maxAlphaDownTenths: 101 }, { maxAlphaDownTenths: 1.5 }, { maxAlphaDownTenths: null },
    { maxRhoDownTenths: 0 }, { maxRhoDownTenths: 51 }, { maxRhoDownTenths: 1.5 }, { maxRhoDownTenths: '10' },
  ]
  for (const candidate of invalidNumbers) {
    if (candidate.windowFloorRatio === 0.2) {
      assert.equal(resolvePolicyParams(candidate).windowFloorRatio, 0.2)
      continue
    }
    assert.throws(() => resolvePolicyParams(candidate), /must be|strictly less/, JSON.stringify(candidate))
  }
})

test('parameter fingerprint is stable, canonical, and sensitive to calibration changes', () => {
  const hash = policyParamsHash()
  assert.match(hash, /^[0-9a-f]{16}$/)
  assert.equal(policyParamsHash(DEFAULT_POLICY_PARAMS), hash)
  assert.equal(policyParamsHash({ ...DEFAULT_POLICY_PARAMS }), hash)
  assert.notEqual(policyParamsHash(resolvePolicyParams({ theta: 0.51 })), hash)
  assert.notEqual(policyParamsHash(resolvePolicyParams({ deltaUpTenths: 6 })), hash)
})

test('continuous mapping exposes raw curve values and validates its numeric domain', () => {
const mid = continuousTarget(0.175 * DESKTOP_ROUTE.W, DESKTOP_ROUTE.W)
  assert.ok(Math.abs(mid.alpha - 0.55) < 1e-12)
  assert.ok(Math.abs(mid.rho - 0.15) < 1e-12)
  assert.ok(Math.abs(mid.s - 0.5) < 1e-12 && Math.abs(mid.u - 0.5) < 1e-12)
  assert.equal(continuousTarget(0, DESKTOP_ROUTE.W).alpha, 0.4)
  assert.equal(continuousTarget(2 * DESKTOP_ROUTE.W, DESKTOP_ROUTE.W).rho, 0.2)
  for (const bad of [-1, NaN, Infinity, '1']) {
    assert.throws(() => mapDemandToTarget(bad as number, 100), /^RangeError: demand: must be finite and >= 0$/)
    assert.throws(() => continuousTarget(bad as number, 100), /^RangeError: demand: must be finite and >= 0$/)
    assert.throws(() => mapDemandToTarget(1, bad as number), /^RangeError: window: must be finite and > 0$/)
    assert.throws(() => continuousTarget(1, bad as number), /^RangeError: window: must be finite and > 0$/)
  }
  for (const bad of [0, -5, NaN, Infinity, '10']) {
    assert.throws(() => mapDemandToTarget(1, bad as number), /^RangeError: window: must be finite and > 0$/)
    assert.throws(() => continuousTarget(1, bad as number), /^RangeError: window: must be finite and > 0$/)
  }
  assert.equal(mapDemandToTarget(Number.MAX_SAFE_INTEGER, 1).alphaTenths, 700)
})

test('route resolver covers invalid levels, both ranges, and capacity fallbacks', () => {
  assert.equal(resolveRouteSpec(399, 100, DESKTOP_ROUTE, DEFAULTS).reason, 'POLICY_LEVELS_INVALID')
  assert.equal(resolveRouteSpec(400, 99, DESKTOP_ROUTE, DEFAULTS).reason, 'POLICY_LEVELS_INVALID')
  assert.equal(resolveRouteSpec(400, 201, DESKTOP_ROUTE, DEFAULTS).reason, 'POLICY_LEVELS_INVALID')
  assert.equal(resolveRouteSpec(701, 100, DESKTOP_ROUTE, DEFAULTS).reason, 'POLICY_LEVELS_INVALID')
  assert.equal(resolveRouteSpec(400, 100, { W: 100_000, O: 0 }, DEFAULTS).reason, 'CAPACITY_BELOW_ADAPTIVE_FLOOR')
})

test('policy state rejects ambiguous task lifecycles and non-numeric accounting inputs', () => {
  const initial = createInitialState()
  assert.throws(() => recordDemand(initial, 1), /without an active task/)
  const active = beginTask(initial)
  assert.throws(() => beginTask(active), /still active/)
  assert.throws(() => beginTask(initial, ''), /task id must be non-empty/)
  assert.throws(() => beginTask(initial, 5 as unknown as string), /task id must be non-empty/)
  for (const bad of [-1, 1.5, NaN, Infinity, '1'] as unknown[]) {
    assert.throws(() => recordDemand(active, bad as number), /tokens must be/)
  }
  for (const bad of [-1, 1.5, NaN, Infinity, '1'] as unknown[]) {
    assert.throws(() => recordDemand(active, 1, { modelCalls: bad as number }), /modelCalls must be/)
  }
  assert.throws(() => recordDemand(active, 1, { normalSettlement: 1 as unknown as boolean }), /normalSettlement must be/)
  for (const key of ['uncachedInput', 'cacheRead', 'cacheWrite', 'output'] as const) {
    for (const bad of [-1, 1.5, NaN, Infinity, '1'] as unknown[]) {
      assert.throws(() => recordDemand(active, 1, { ledger: { [key]: bad } }), /ledger\./)
    }
  }
  assert.throws(() => evaluatePolicy({ ...initial, spec: 'policy-spec-v0' } as never, DESKTOP_ROUTE), /unsupported policy state/)
  assert.throws(() => evaluatePolicy({ ...initial, version: 2 } as never, DESKTOP_ROUTE), /unsupported policy state/)
  assert.throws(() => settleTask(initial, DESKTOP_ROUTE, 'completed'), /without an active task/)
  assert.throws(() => settleTask(active, { W: 0, O: 0 }, 'completed'), /settlement requires/)
})

test('integer overflow fails loud instead of silently rounding history', () => {
  const almostFull = { ...createInitialState(), nextTaskId: Number.MAX_SAFE_INTEGER }
  assert.throws(() => beginTask(almostFull), /exceeds Number\.MAX_SAFE_INTEGER/)
  const active = beginTask(createInitialState())
  const heavy = { ...active, current: { ...active.current!, g: Number.MAX_SAFE_INTEGER } }
  assert.throws(() => recordDemand(heavy, 1), /current\.g exceeds/)
  const heavyCalls = { ...active, current: { ...active.current!, modelCalls: Number.MAX_SAFE_INTEGER } }
  assert.throws(() => recordDemand(heavyCalls, 1, { modelCalls: 1 }), /current\.modelCalls exceeds/)
  const heavyLedger = {
    ...active,
    current: { ...active.current!, ledger: { uncachedInput: Number.MAX_SAFE_INTEGER, cacheRead: 0, cacheWrite: 0, output: 0 } },
  }
  assert.throws(() => recordDemand(heavyLedger, 0, { ledger: { uncachedInput: 1 } }), /ledger\.uncachedInput exceeds/)
  // An aggregate overflow can only appear through an inconsistent restored state; reject it at settlement.
  const overflowSum = {
    ...active,
    current: { ...active.current!, g: 40_000, modelCalls: 1 },
    eligibleSumD: Number.MAX_SAFE_INTEGER, validCompletedCount: 1, eligibleCount: 1,
  }
  assert.throws(() => settleTask(overflowSum, DESKTOP_ROUTE, 'completed'), /eligibleSumD exceeds/)
  const overflowLedger = {
    ...active,
    current: { ...active.current!, modelCalls: 1, ledger: { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: 1 } },
    ledgerSums: { uncachedInput: 0, cacheRead: 0, cacheWrite: 0, output: Number.MAX_SAFE_INTEGER },
    validCompletedCount: 1,
  }
  assert.throws(() => settleTask(overflowLedger, DESKTOP_ROUTE, 'completed'), /ledgerSums\.output exceeds/)
})

test('invalid-route evaluation is side-effect free on an idle cold state too', () => {
  const idle = createInitialState()
  const out = evaluatePolicy(idle, null)
  assert.equal(out.decision.status, 'unavailable')
  assert.equal(out.decision.coldStart, false)
  assert.deepEqual(out.decision.dHat, { num: 0, den: 1 })
  assert.equal(out.state.alphaTenths, 550)
  assert.equal(computeStats(out.state).validCompletedCount, 0)
})

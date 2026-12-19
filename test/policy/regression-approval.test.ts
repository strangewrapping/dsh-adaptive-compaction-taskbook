import { test } from 'node:test'
import {
  DESKTOP_ROUTE, assert, beginTask, computeStats, createInitialState, evaluatePolicy,
  recordDemand, resolvePolicyParams, resolveRouteSpec, settleTask,
} from './helpers.js'

const MAX = Number.MAX_SAFE_INTEGER

/** Independent BigInt oracle: never recomputes through the production helper. */
function exactScaledFloor(amount: number | bigint, tenths: number | bigint): number {
  return Number((BigInt(amount) * BigInt(tenths)) / 1000n)
}

test('approval blocker: adaptive branch must reject R>=T when zero headroom makes both budgets zero', () => {
  const noHeadroom = resolvePolicyParams({ headroomTokens: 0 })
  const spec = resolveRouteSpec(400, 100, { W: 1, O: 0 }, noHeadroom)
  assert.equal(spec.status, 'unavailable')
  assert.equal(spec.reason, 'RETENTION_NOT_BELOW_THRESHOLD')
  assert.equal(spec.T, null)
  assert.equal(spec.R, null)

  // Same zero-headroom route with feasible larger budgets stays adaptive and R<T.
  const feasible = resolveRouteSpec(400, 100, { W: 1_000, O: 0 }, noHeadroom)
  assert.equal(feasible.status, 'adaptive')
  assert.deepEqual([feasible.T, feasible.R], [400, 100])
  assert.ok(feasible.R! < feasible.T!)
})

test('approval blocker: floor budgets are exact near Number.MAX_SAFE_INTEGER', () => {
  const expectedT = exactScaledFloor(MAX, 700)
  const expectedR = exactScaledFloor(MAX, 200)
  const spec = resolveRouteSpec(700, 200, { W: MAX, O: 0 }, resolvePolicyParams({ headroomTokens: 0 }))
  assert.equal(spec.status, 'adaptive')
  assert.equal(spec.T, expectedT)
  assert.equal(spec.R, expectedR)
  assert.ok(spec.R! < spec.T!)

  const noHeadroom = resolvePolicyParams({ headroomTokens: 0 })
  for (let alpha = 400; alpha <= 700; alpha += 1) {
    const rho = 100 + Math.floor(((alpha - 400) * 100) / 300)
    const out = resolveRouteSpec(alpha, rho, { W: MAX, O: 0 }, noHeadroom)
    assert.equal(out.status, 'adaptive')
    assert.equal(out.T, exactScaledFloor(MAX, alpha), `T for ${alpha}/1000`)
    assert.equal(out.R, exactScaledFloor(MAX, rho), `R for ${rho}/1000`)
    assert.ok(out.R! < out.T!)
  }
})

test('approval blocker: capacity comparison and fallback floors do not overflow near MAX_SAFE_INTEGER', () => {
  const params = resolvePolicyParams({ headroomTokens: 0 })
  // 399/1000 of W is below the adaptive floor; pressure budget must still be compared exactly.
  const Wnear = 10n ** 15n + 7n // within safe integer range, but W*1000 exceeds 2^53
  const w = Number(Wnear)
  assert.ok(Number.isSafeInteger(w))
  const out = resolveRouteSpec(400, 100, { W: w, O: 0 }, params)
  assert.equal(out.status, 'adaptive')
  assert.equal(out.T, exactScaledFloor(Wnear, 400))
  assert.equal(out.R, exactScaledFloor(Wnear, 100))

  const fallback = resolveRouteSpec(399, 100, { W: MAX, O: 0 }, params)
  assert.equal(fallback.status, 'fallback')
  assert.equal(fallback.T, exactScaledFloor(MAX, 800))
  assert.equal(fallback.R, exactScaledFloor(MAX, 160))

  // A non-integer/unsafe reservation is rejected before any arithmetic.
  for (const O of [undefined, null, -1, 1.5, NaN, Infinity, '0', MAX + 1]) {
    const invalid = resolveRouteSpec(550, 150, { W: MAX, O }, params)
    assert.equal(invalid.status, 'unavailable')
    assert.equal(invalid.reason, 'INVALID_OUTPUT_RESERVATION')
  }
})

test('approval blocker: settleTask rejects missing or invalid route.O without writing history', () => {
  const base = recordDemand(beginTask(createInitialState(), 'pollution-probe'), 400_000, { modelCalls: 1 })
  const beforeStats = computeStats(base)
  for (const route of [
    { W: 10.5, O: 12 },
    { W: 0.5, O: 12 },
    { W: Number.MAX_SAFE_INTEGER + 1, O: 12 },
    { W: DESKTOP_ROUTE.W },
    { W: DESKTOP_ROUTE.W, O: undefined },
    { W: DESKTOP_ROUTE.W, O: null },
    { W: DESKTOP_ROUTE.W, O: -1 },
    { W: DESKTOP_ROUTE.W, O: 1.5 },
    { W: DESKTOP_ROUTE.W, O: NaN },
    { W: DESKTOP_ROUTE.W, O: Infinity },
    { W: DESKTOP_ROUTE.W, O: '256000' },
  ]) {
    assert.throws(() => settleTask(base, route as never, 'completed'), /valid current route window and output reservation/)
    assert.deepEqual(computeStats(base), beforeStats)
    assert.equal(base.validCompletedCount, 0)
    assert.equal(base.eligibleCount, 0)
    assert.equal(base.records.length, 0)
    assert.equal(base.current?.id, 'pollution-probe')
  }
  // Invalid route evaluation remains non-throwing and side-effect free on task accounting.
  const evaluated = evaluatePolicy(base, { W: DESKTOP_ROUTE.W, O: -7 })
  assert.equal(evaluated.decision.status, 'unavailable')
  assert.equal(evaluated.decision.reason, 'INVALID_OUTPUT_RESERVATION')
  assert.equal(evaluated.decision.T, null)
  assert.equal(evaluated.state.alphaTenths, base.alphaTenths)
  assert.equal(evaluated.state.rhoTenths, base.rhoTenths)
  assert.equal(evaluated.state.basis, base.basis)
  assert.equal(evaluated.state.records.length, 0)
  assert.equal(evaluated.state.validCompletedCount, 0)
})

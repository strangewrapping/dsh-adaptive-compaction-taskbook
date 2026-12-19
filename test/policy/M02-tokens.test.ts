import { test } from 'node:test'
import {
  DEFAULTS, DESKTOP_ROUTE, assert, beginTask, computeStats, createInitialState, evaluatePolicy,
  initial, recordDemand, resolvePolicyParams, resolveRouteSpec, settleDemand,
} from './helpers.js'

test('M-02 published desktop token points are exact integers with floor', () => {
  const min = resolveRouteSpec(400, 100, DESKTOP_ROUTE, DEFAULTS)
  const mid = resolveRouteSpec(550, 150, DESKTOP_ROUTE, DEFAULTS)
  const max = resolveRouteSpec(700, 200, DESKTOP_ROUTE, DEFAULTS)
  assert.deepEqual([min.T, min.R], [419_430, 79_257])
  assert.deepEqual([mid.T, mid.R], [576_716, 118_886])
  assert.deepEqual([max.T, max.R], [727_040, 158_515])
  assert.equal(max.status, 'adaptive')
  assert.equal(max.T, 734_003 - 6_963, '70% nominal product is capped by W-O-H')
  for (const spec of [min, mid, max]) {
    assert.ok(Number.isSafeInteger(spec.T))
    assert.ok(Number.isSafeInteger(spec.R))
    assert.equal(spec.T, Math.floor(spec.T!))
    assert.equal(spec.R, Math.floor(spec.R!))
  }
})

test('cold start evaluates at 55/15 and a large first task reaches the capped maximum in-task', () => {
  const cold = evaluatePolicy(initial(), DESKTOP_ROUTE).decision
  assert.equal(cold.status, 'adaptive')
  assert.deepEqual([cold.alphaTenths, cold.rhoTenths, cold.T, cold.R], [550, 150, 576_716, 118_886])
  assert.equal(cold.coldStart, true)

  let state = beginTask(createInitialState(), 'big')
  state = recordDemand(state, 400_000)
  const hot = evaluatePolicy(state, DESKTOP_ROUTE)
  assert.equal(hot.decision.alphaTenths, 700)
  assert.equal(hot.decision.rhoTenths, 200)
  assert.deepEqual([hot.decision.T, hot.decision.R], [727_040, 158_515])
  assert.equal(hot.decision.temporaryRaised, true)
})

test('all-low settled history cools to the 40/10 floor and never underflows', () => {
  let state = initial()
  for (let i = 0; i < 12; i += 1) {
    state = settleDemand(state, 1_000 + i).state
  }
  const settled = evaluatePolicy(state, DESKTOP_ROUTE)
  assert.equal(settled.decision.status, 'adaptive')
  assert.deepEqual([settled.decision.alphaTenths, settled.decision.rhoTenths], [400, 100])
  assert.deepEqual([settled.decision.T, settled.decision.R], [419_430, 79_257])
  assert.equal(settled.decision.coldStart, false)
  assert.equal(settled.decision.cooling, false)
  assert.equal(computeStats(state).eligibleCount, 0)
})

test('calibration can tighten the safety headroom without changing frozen percentage bounds', () => {
  const custom = resolvePolicyParams({ headroomTokens: 32_768, deltaUpTenths: 4 })
  const initialCustom = beginTask(createInitialState(), 'custom')
  const out = evaluatePolicy(recordDemand(initialCustom, 400_000), DESKTOP_ROUTE, custom)
  assert.equal(out.decision.H, 32_768)
  assert.equal(out.decision.T, Math.floor(1_048_576 * 0.70))
  assert.ok(out.decision.R! < out.decision.T!)
})

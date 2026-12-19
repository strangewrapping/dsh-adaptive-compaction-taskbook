import { test } from 'node:test'
import {
  DEFAULTS, DESKTOP_ROUTE, assert, assertFiniteInteger, beginTask, evaluatePolicy, initial,
  mapDemandToTarget, mulberry32, recordDemand, resolvePolicyParams,
} from './helpers.js'

test('M-01 adaptive percentages stay inside their domains and effective alpha respects capacity', () => {
  const rng = mulberry32(0xac01)
  for (let index = 0; index < 2_000; index += 1) {
    const W = 700_000 + Math.floor(rng() * 2_000_000)
    const O = Math.floor(rng() * Math.min(W * 0.35, 400_000))
    const route = { W, O }
    let state = beginTask({ ...initial(), current: null }, 'grid')
    const demand = index < 50 ? Math.floor(index * 0.02 * W) : Math.floor(rng() * W * 1.4)
    state = recordDemand(state, demand)
    const { state: next, decision } = evaluatePolicy(state, route)
    assert.equal(decision.status, 'adaptive')
    assert.ok(next.alphaTenths >= DEFAULTS.alphaMinTenths && next.alphaTenths <= DEFAULTS.alphaMaxTenths)
    assert.ok(next.rhoTenths >= DEFAULTS.rhoMinTenths && next.rhoTenths <= DEFAULTS.rhoMaxTenths)
    assertFiniteInteger(decision.alphaTenths)
    assertFiniteInteger(decision.rhoTenths)
    assert.ok(decision.T !== null && decision.R !== null && decision.W !== null)
    assertFiniteInteger(decision.T)
    assertFiniteInteger(decision.R)
    assert.ok(decision.T <= W - O - DEFAULTS.headroomTokens)
    assert.ok(decision.T * 1000 <= next.alphaTenths * W)
    assert.ok(decision.R * 1000 <= next.rhoTenths * (W - O))
  }
})

test('invalid policy constants are rejected rather than silently widening bounds', () => {
  assert.throws(() => resolvePolicyParams({ alphaMinTenths: 390 }), /alphaMinTenths/)
  assert.throws(() => resolvePolicyParams({ alphaMinTenths: 600, alphaMaxTenths: 500 }), /alphaMinTenths/)
  assert.throws(() => resolvePolicyParams({ rhoMaxTenths: 201 }), /rhoMaxTenths/)
  assert.throws(() => resolvePolicyParams({ xLo: 0.3, xHi: 0.3 }), /xLo/)
  assert.throws(() => resolvePolicyParams({ warmupTasks: 0 }), /warmupTasks/)
  assert.throws(() => resolvePolicyParams({ theta: 1.1 }), /theta/)
  assert.throws(() => resolvePolicyParams({ windowFloorRatio: -0.01 }), /windowFloorRatio/)
  assert.throws(() => resolvePolicyParams({ headroomTokens: 1.5 }), /headroomTokens/)
  assert.throws(() => resolvePolicyParams({ deltaUpTenths: 0 }), /deltaUpTenths/)
})

test('desktop example grid follows the published smoothstep anchors', () => {
  const expected = [
    [0, 400, 100],
    [0.10, 431, 110],
    [0.15, 506, 135],
    [0.175, 550, 150],
    [0.30, 700, 200],
  ] as const
  for (const [fraction, alpha, rho] of expected) {
    const target = mapDemandToTarget(Math.round(fraction * DESKTOP_ROUTE.W), DESKTOP_ROUTE.W)
    assert.equal(target.alphaTenths, alpha, `alpha at ${fraction}W`)
    assert.equal(target.rhoTenths, rho, `rho at ${fraction}W`)
  }
  const cold = evaluatePolicy(initial(), DESKTOP_ROUTE)
  assert.equal(cold.decision.alphaTenths, 550)
  assert.equal(cold.decision.rhoTenths, 150)
})

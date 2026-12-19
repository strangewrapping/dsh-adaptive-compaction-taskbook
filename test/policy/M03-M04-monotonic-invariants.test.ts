import { test } from 'node:test'
import {
  DEFAULTS, DESKTOP_ROUTE, assert, beginTask, createInitialState, evaluatePolicy,
  mapDemandToTarget, mulberry32, recordDemand, resolveRouteSpec,
} from './helpers.js'

test('M-03 smoothstep target is continuous, monotone non-decreasing, and plateaued at both ends', () => {
  let previous = mapDemandToTarget(0, DESKTOP_ROUTE.W)
  assert.deepEqual(previous, { alphaTenths: 400, rhoTenths: 100 })
  for (let i = 1; i <= 1_500; i += 1) {
    const next = mapDemandToTarget((i / 1_000) * DESKTOP_ROUTE.W, DESKTOP_ROUTE.W)
    assert.ok(next.alphaTenths >= previous.alphaTenths, `alpha decreased at step ${i}`)
    assert.ok(next.rhoTenths >= previous.rhoTenths, `rho decreased at step ${i}`)
    assert.ok(next.alphaTenths >= 400 && next.alphaTenths <= 700)
    assert.ok(next.rhoTenths >= 100 && next.rhoTenths <= 200)
    previous = next
  }
  assert.deepEqual(mapDemandToTarget(0.30 * DESKTOP_ROUTE.W, DESKTOP_ROUTE.W), { alphaTenths: 700, rhoTenths: 200 })
  assert.deepEqual(mapDemandToTarget(30 * DESKTOP_ROUTE.W, DESKTOP_ROUTE.W), { alphaTenths: 700, rhoTenths: 200 })
})

test('M-04 every adaptive route obeys R<T, T<=W-O-H and T<=alpha*W', () => {
  const rng = mulberry32(0xac04)
  for (let i = 0; i < 20_000; i += 1) {
    const W = 1 + Math.floor(rng() * 4_000_000)
    const O = Math.floor(rng() * Math.min(W + 50_000, 600_000))
    const a = 400 + Math.floor(rng() * 301)
    const r = 100 + Math.floor(rng() * 101)
    const spec = resolveRouteSpec(a, r, { W, O }, DEFAULTS)
    if (spec.status === 'adaptive') {
      assert.ok(spec.R! < spec.T!, `R<T failed for ${W}/${O}/${a}/${r}`)
      assert.ok(spec.T! <= W - O - DEFAULTS.headroomTokens)
      assert.ok(spec.T! <= (a * W) / 1000)
      assert.ok(spec.R! <= (r * (W - O)) / 1000)
    } else if (spec.status === 'fallback') {
      assert.ok(spec.R! < spec.T!)
      assert.ok(spec.T! <= W - O - DEFAULTS.headroomTokens)
      assert.ok(spec.T! <= (800 * W) / 1000)
    } else {
      assert.equal(spec.T, null)
      assert.equal(spec.R, null)
    }
  }
})

test('online demand evidence never lowers either percentage', () => {
  let state = beginTask(createInitialState(), 'online')
  let lastAlpha = 0
  let lastRho = 0
  for (const g of [0, 10_000, 50_000, 120_000, 200_000, 200_000, 315_000, 600_000]) {
    state = recordDemand(state, Math.max(0, g - (state.current?.g ?? 0)))
    const out = evaluatePolicy(state, DESKTOP_ROUTE)
    assert.ok(out.decision.alphaTenths >= lastAlpha)
    assert.ok(out.decision.rhoTenths >= lastRho)
    lastAlpha = out.decision.alphaTenths
    lastRho = out.decision.rhoTenths
  }
  assert.equal(lastAlpha, 700)
  assert.equal(lastRho, 200)
})


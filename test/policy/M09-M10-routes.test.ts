import { test } from 'node:test'
import {
  DEFAULTS, DESKTOP_ROUTE, assert, beginTask, computeStats, createInitialState, evaluatePolicy,
  initial, mapDemandToTarget, nextTask, recordDemand, resolveRouteSpec, settleDemand,
} from './helpers.js'

test('M-09 malformed or missing capacity fails closed without throwing', () => {
  const state = initial()
  const badRoutes: unknown[] = [
    undefined, null, {}, { W: 1_048_576 }, { O: 256_000 },
    { W: 0, O: 1 }, { W: -1, O: 1 }, { W: NaN, O: 1 }, { W: Infinity, O: 1 }, { W: 10.5, O: 1 },
    { W: '1048576', O: 256000 }, { W: 1_048_576, O: -1 }, { W: 1_048_576, O: 1.5 },
    { W: 1_048_576, O: NaN }, { W: 1_048_576, O: Infinity }, { W: 1_048_576, O: null },
  ]
  for (const route of badRoutes) {
    const out = evaluatePolicy(state, route as never)
    assert.notEqual(out.decision.status, 'adaptive')
    assert.equal(out.decision.status, 'unavailable')
    assert.equal(out.decision.T, null)
    assert.equal(out.decision.R, null)
  }
  assert.equal(evaluatePolicy(state, undefined).decision.reason, 'INVALID_WINDOW')
  assert.equal(evaluatePolicy(state, { W: 1_000, O: 2_000 }).decision.reason, 'PRESSURE_BUDGET_EXHAUSTED')
})

test('M-09 small-window routes below the 40% adaptive floor use fixed 0.8/16% only when feasible', () => {
  const tiny = { W: 200_000, O: 100_000 }
  const spec = resolveRouteSpec(400, 100, tiny, DEFAULTS)
  assert.equal(spec.status, 'fallback')
  assert.equal(spec.reason, 'CAPACITY_BELOW_ADAPTIVE_FLOOR')
  assert.equal(spec.alphaTenths, 800)
  assert.equal(spec.rhoTenths, 160)
  assert.equal(spec.T, 34_464)
  assert.equal(spec.R, 16_000)
  assert.ok(spec.R! < spec.T!)
  const out = evaluatePolicy(initial(), tiny).decision
  assert.equal(out.status, 'fallback')
  assert.equal(out.T, 34_464)
  assert.equal(out.R, 16_000)
  assert.equal(out.H, 65_536)
  // Even the fallback cannot fit its 16% retention under its threshold here.
  const exhausted = evaluatePolicy(initial(), { W: 70_000, O: 0 }).decision
  assert.equal(exhausted.status, 'unavailable')
  assert.equal(exhausted.reason, 'RETENTION_NOT_BELOW_THRESHOLD')
})

test('M-09 adaptive capacity cap is visible through actual T rather than the nominal ratio', () => {
  const W = 900_000
  const O = 250_000
  const spec = resolveRouteSpec(700, 200, { W, O }, DEFAULTS)
  assert.equal(spec.status, 'adaptive')
  assert.equal(spec.T, W - O - 65_536)
  assert.equal(spec.T, 584_464)
  assert.ok(spec.T! < W * 0.70)
  assert.equal(spec.R, Math.floor((W - O) * 0.20))
})

test('M-10 raw D samples survive route changes and levels re-normalize under target W/O', () => {
  const route1 = DESKTOP_ROUTE
  const route2 = { key: 'other/model', W: 524_288, O: 100_000 }
  let state = initial()
  for (let i = 0; i < 4; i += 1) state = settleDemand(state, 150_000).state
  const statsBefore = computeStats(state)
  assert.equal(statsBefore.eligibleSumD, 600_000)
  assert.equal(state.alphaTenths, mapDemandToTarget(150_000, route1.W).alphaTenths)
  const rawD = state.records.map(record => record.D)
  const target2 = mapDemandToTarget(150_000, route2.W)

  const onTwo = evaluatePolicy(state, route2)
  assert.equal(onTwo.decision.status, 'adaptive')
  assert.equal(onTwo.state.alphaTenths, target2.alphaTenths)
  assert.equal(onTwo.state.rhoTenths, target2.rhoTenths)
  assert.deepEqual(onTwo.state.records.map(record => record.D), rawD)
  assert.deepEqual(computeStats(onTwo.state).meanEligibleD, { num: 600_000, den: 4 })
  assert.equal(onTwo.decision.T, Math.min(Math.floor((target2.alphaTenths * route2.W) / 1000), route2.W - route2.O - 65_536))
  assert.equal(onTwo.decision.R, Math.floor((target2.rhoTenths * (route2.W - route2.O)) / 1000))

  // Add more evidence on the second route; raw values stay untouched and its new level is normalized for W2.
  let active2 = recordDemand(nextTask(onTwo.state), 400_000)
  active2 = evaluatePolicy(active2, route2).state
  const settled2 = settleDemand(active2, 0, route2)
  state = settled2.state
  assert.deepEqual(state.records.slice(0, 4).map(record => record.D), rawD)
  assert.equal(computeStats(state).eligibleCount, 5)
  assert.equal(state.basis, `other/model|${route2.W}|${route2.O}|65536`)
  assert.ok(state.alphaTenths >= target2.alphaTenths)

  const back = evaluatePolicy(state, route1)
  const targetBack = mapDemandToTarget(computeStats(state).meanEligibleD!.num / 5, route1.W)
  assert.equal(back.state.alphaTenths, targetBack.alphaTenths)
  assert.equal(back.state.rhoTenths, targetBack.rhoTenths)
  assert.equal(back.decision.T, Math.min(Math.floor((targetBack.alphaTenths * route1.W) / 1000), route1.W - route1.O - 65_536))
  assert.deepEqual(back.state.records.map(record => record.D), state.records.map(record => record.D))
})

test('M-10 route basis includes W/O/H and capacity changes never reuse the old percentage', () => {
  let state = settleDemand(initial(), 400_000).state
  assert.equal(state.alphaTenths, 700)
  const changedWindow = evaluatePolicy(state, { ...DESKTOP_ROUTE, W: DESKTOP_ROUTE.W * 2 })
  const target = mapDemandToTarget(400_000, DESKTOP_ROUTE.W * 2)
  assert.equal(changedWindow.state.alphaTenths, target.alphaTenths)
  assert.ok(target.alphaTenths < 700)
  assert.equal(changedWindow.decision.status, 'adaptive')
  const changedHeadroom = evaluatePolicy(state, DESKTOP_ROUTE, { ...DEFAULTS, headroomTokens: 32_768 })
  assert.equal(changedHeadroom.state.basis, `${DESKTOP_ROUTE.key}|${DESKTOP_ROUTE.W}|${DESKTOP_ROUTE.O}|32768`)
  assert.equal(changedHeadroom.decision.H, 32_768)
})

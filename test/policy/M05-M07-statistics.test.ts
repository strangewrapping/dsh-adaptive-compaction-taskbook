import { test } from 'node:test'
import {
  DESKTOP_ROUTE, assert, beginTask, computeStats, createInitialState, evaluatePolicy, initial, nextTask,
  recordDemand, settleDemand,
} from './helpers.js'

test('M-05 one 300k task survives 100 short 5k questions; only it is eligible', () => {
  let state = initial()
  for (let i = 0; i < 100; i += 1) state = settleDemand(state, 5_000).state
  const before = computeStats(state)
  assert.equal(before.validCompletedCount, 100)
  assert.equal(before.eligibleCount, 0)
  assert.equal(before.excludedLowCount, 100)
  const out = settleDemand(state, 300_000)
  state = out.state
  const stats = computeStats(state)
  assert.equal(out.record.eligible, true)
  assert.equal(out.record.low, false)
  assert.equal(stats.validCompletedCount, 101)
  assert.equal(stats.eligibleCount, 1)
  assert.equal(stats.excludedLowCount, 100)
  assert.equal(stats.eligibleSumD, 300_000)
  assert.deepEqual(stats.meanEligibleD, { num: 300_000, den: 1 })
  assert.equal(evaluatePolicy(state, DESKTOP_ROUTE).decision.dHat.num, 300_000)
})

test('M-05 threshold is inclusive: exactly ell qualifies and ell-1 is low', () => {
  const smallRoute = { W: 100_000, O: 0 }
  const at = settleDemand(initial(), 8_192, smallRoute)
  assert.equal(at.record.low, false)
  assert.equal(at.record.eligible, true)
  const below = settleDemand(initial(), 8_191, smallRoute)
  assert.equal(below.record.low, true)
  assert.equal(below.record.eligible, false)
  // 3% of the current W_ref is 31,457.28 on desktop, above the absolute floor.
  const relative = settleDemand(initial(), 31_457)
  assert.equal(relative.record.low, true)
  const atRelative = settleDemand(initial(), 31_458)
  assert.equal(atRelative.record.low, false)
  const overRelative = settleDemand(initial(), 31_459)
  assert.equal(overRelative.record.eligible, true)
})

test('M-05 empty and all-low histories have no measured mean', () => {
  const initialStats = computeStats(createInitialState())
  assert.equal(initialStats.validCompletedCount, 0)
  assert.equal(initialStats.meanEligibleD, null)
  let state = initial()
  for (let i = 0; i < 12; i += 1) state = settleDemand(state, 500 + i).state
  const stats = computeStats(state)
  assert.equal(stats.eligibleCount, 0)
  assert.equal(stats.meanEligibleD, null)
  assert.equal(stats.excludedLowCount, 12)
  assert.equal(evaluatePolicy(state, DESKTOP_ROUTE).decision.dHat.num, 0)
})

test('M-06 warm-up keeps 55/15 while small tasks cannot raise it; a sudden big task rises within the task', () => {
  let state = initial()
  for (let i = 0; i < 3; i += 1) {
    if (state.current === null) state = nextTask(state)
    state = recordDemand(state, 5_000 + i * 1_000)
    const live = evaluatePolicy(state, DESKTOP_ROUTE).decision
    assert.equal(live.coldStart, true)
    assert.deepEqual([live.alphaTenths, live.rhoTenths], [550, 150])
    assert.equal(live.temporaryRaised, false)
    state = settleDemand(state, 0).state
  }
  state = beginTask(state, 'sudden-big')
  state = recordDemand(state, 250_000)
  const rising = evaluatePolicy(state, DESKTOP_ROUTE).decision
  assert.equal(rising.coldStart, true)
  assert.equal(rising.temporaryRaised, true)
  assert.ok(rising.alphaTenths > 550, `expected alpha >550, got ${rising.alphaTenths}`)
  assert.equal(rising.alphaTenths, Math.min(700, Math.max(rising.alphaTenths, rising.historicalTarget.alphaTenths)))
  assert.equal(rising.R! < rising.T!, true)
})

test('M-07 arithmetic mean stays an exact rational and anomalies never contaminate it', () => {
  let state = initial()
  let ledgerSum = 0
  for (const D of [100_000, 150_000, 400_000]) {
    state = settleDemand(state, D).state
    if (state.records.at(-1)?.valid) ledgerSum += state.records.at(-1)!.ledger.output
  }
  let stats = computeStats(state)
  assert.equal(stats.eligibleCount, 3)
  assert.equal(stats.eligibleSumD, 650_000)
  assert.deepEqual(stats.meanEligibleD, { num: 650_000, den: 3 })
  const mean = stats.meanEligibleD!
  assert.ok(mean.num / mean.den > 216_666 && mean.num / mean.den < 216_667, 'control must not round 216666.67')
  assert.equal(stats.ledgerMean?.output, ledgerSum / 3)
  const idle = evaluatePolicy(state, DESKTOP_ROUTE).decision
  assert.deepEqual(idle.dHat, stats.meanEligibleD)

  let cancelled = beginTask(state, 'cancelled')
  cancelled = recordDemand(cancelled, 900_000, { modelCalls: 2, ledger: { output: 9_999 } })
  const cancelOut = settleDemand(cancelled, 0, DESKTOP_ROUTE, 'cancelled', 0)
  // settleDemand records zero additional demand and preserves accumulated calls/ledger.
  assert.equal(cancelOut.record.modelCalls, 2)
  assert.equal(cancelOut.record.valid, false)
  state = cancelOut.state
  let failed = beginTask(state, 'failed')
  failed = recordDemand(failed, 800_000, { modelCalls: 3, ledger: { output: 8_888 } })
  state = settleDemand(failed, 0, DESKTOP_ROUTE, 'failed', 0).state
  let zero = beginTask(state, 'zero')
  zero = settleDemand(zero, 700_000, DESKTOP_ROUTE, 'completed', 0).state
  let notNormal = beginTask(zero, 'not-normal')
  notNormal = recordDemand(notNormal, 600_000, { modelCalls: 1, normalSettlement: false })
  state = settleDemand(notNormal, 0, DESKTOP_ROUTE, 'completed', 0).state
  stats = computeStats(state)
  assert.equal(stats.eligibleSumD, 650_000)
  assert.equal(stats.eligibleCount, 3)
  assert.equal(stats.validCompletedCount, 3)
  assert.equal(stats.anomalyCount, 4)
  assert.equal(stats.ledgerMean?.output, ledgerSum / 3)
})

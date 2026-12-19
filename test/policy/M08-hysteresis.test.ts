import { test } from 'node:test'
import {
  DEFAULTS, DESKTOP_ROUTE, assert, beginTask, computeStats, createInitialState, evaluatePolicy,
  initial, nextTask, recordDemand, settleDemand, settleTask,
} from './helpers.js'

test('M-08 upward moves need 0.5pp fresh evidence and happen immediately within the task', () => {
  // First settle a large task so the historical target is high, then cool back to the low floor.
  let state = settleDemand(initial(), 400_000).state
  assert.equal(state.alphaTenths, 700)
  assert.equal(state.rhoTenths, 200)
  for (let i = 0; i < 30; i += 1) {
    state = settleDemand(state, 32_000).state
  }
  const floor = evaluatePolicy(state, DESKTOP_ROUTE).decision
  assert.ok(floor.alphaTenths < 500, `expected cooled alpha, got ${floor.alphaTenths}`)
  const before = state
  state = recordDemand(nextTask(state), 400_000)
  const hot = evaluatePolicy(state, DESKTOP_ROUTE)
  assert.equal(hot.decision.alphaTenths, 700)
  assert.equal(hot.decision.rhoTenths, 200)
  assert.equal(hot.decision.temporaryRaised, true)
  assert.equal(hot.state.temporaryRaised, true)
  assert.equal(before.alphaTenths, floor.alphaTenths, 'evaluation must be pure and not mutate prior state')
  // Repeating with unchanged evidence is idempotent.
  const again = evaluatePolicy(hot.state, DESKTOP_ROUTE)
  assert.equal(again.state.alphaTenths, hot.state.alphaTenths)
  assert.equal(again.state.rhoTenths, hot.state.rhoTenths)
})

test('M-08 cooling descends at most 2.0pp alpha and 1.0pp rho per settled task', () => {
  let state = settleDemand(initial(), 400_000).state
  let alpha = state.alphaTenths
  let rho = state.rhoTenths
  for (let i = 0; i < 30; i += 1) {
    const out = settleDemand(state, 32_000)
    const dropA = alpha - out.state.alphaTenths
    const dropR = rho - out.state.rhoTenths
    assert.ok(dropA >= 0 && dropA <= DEFAULTS.maxAlphaDownTenths, `alpha drop ${dropA}`)
    assert.ok(dropR >= 0 && dropR <= DEFAULTS.maxRhoDownTenths, `rho drop ${dropR}`)
    alpha = out.state.alphaTenths
    rho = out.state.rhoTenths
    assert.ok(alpha >= 400 && alpha <= 700)
    assert.ok(rho >= 100 && rho <= 200)
    state = out.state
  }
  assert.equal(alpha, 400)
  assert.equal(rho, 100)
})

test('M-08 raising during a cancelled or failed task is rolled back under the cooling cap', () => {
  let state = settleDemand(initial(), 1_000).state
  for (let i = 0; i < 12; i += 1) state = settleDemand(state, 1_000).state
  const settledAlpha = state.alphaTenths
  const settledRho = state.rhoTenths
  let task = recordDemand(nextTask(state), 400_000, { modelCalls: 1 })
  task = evaluatePolicy(task, DESKTOP_ROUTE).state
  assert.equal(task.alphaTenths, 700)
  assert.equal(task.temporaryRaised, true)
  const cancelled = settleTask(task, DESKTOP_ROUTE, 'cancelled')
  assert.ok(cancelled.state.alphaTenths <= 700 && cancelled.state.alphaTenths >= settledAlpha)
  assert.ok(cancelled.state.rhoTenths <= 200 && cancelled.state.rhoTenths >= settledRho)
  assert.ok(700 - cancelled.state.alphaTenths <= DEFAULTS.maxAlphaDownTenths)
  assert.ok(200 - cancelled.state.rhoTenths <= DEFAULTS.maxRhoDownTenths)
  assert.equal(cancelled.state.temporaryRaised, false)
  assert.equal(cancelled.decision.temporaryRaised, false)
  assert.ok(computeStats(cancelled.state).anomalyCount === 1)
  assert.equal(computeStats(cancelled.state).eligibleCount, 0)
  state = cancelled.state
  for (let i = 0; i < 30; i += 1) {
    const failed = settleDemand(nextTask(state), 0, DESKTOP_ROUTE, 'failed', 0)
    state = failed.state
    assert.ok(state.alphaTenths >= 400 && state.alphaTenths <= 700)
  }
  assert.equal(state.alphaTenths, 400)
  assert.equal(state.rhoTenths, 100)
})

test('M-08 ten thousand alternating settlements keep bounds and bounded per-task descent', () => {
  let state = initial()
  let alpha = state.alphaTenths
  let rho = state.rhoTenths
  let minObserved = 1000
  let maxObserved = 0
  let downSteps = 0
  for (let i = 0; i < 10_000; i += 1) {
    const big = i % 2 === 0
    const D = big ? 260_000 + (i % 7) * 2_000 : 4_000 + (i % 5) * 100
    if (state.current === null) state = nextTask(state)
    state = recordDemand(state, D, { modelCalls: 1 })
    const live = evaluatePolicy(state, DESKTOP_ROUTE)
    state = live.state
    assert.equal(live.decision.status, 'adaptive')
    assert.ok(state.alphaTenths >= 400 && state.alphaTenths <= 700)
    assert.ok(state.rhoTenths >= 100 && state.rhoTenths <= 200)
    const settled = settleTask(state, DESKTOP_ROUTE, 'completed')
    state = settled.state
    const da = alpha - state.alphaTenths
    const dr = rho - state.rhoTenths
    if (da > 0) {
      downSteps += 1
      assert.ok(da <= DEFAULTS.maxAlphaDownTenths, `step ${i}: alpha dropped ${da}`)
    }
    if (dr > 0) assert.ok(dr <= DEFAULTS.maxRhoDownTenths, `step ${i}: rho dropped ${dr}`)
    alpha = state.alphaTenths
    rho = state.rhoTenths
    if (i >= 200) {
      // After mixing has stabilised, the total envelope remains well inside the legal domain.
      if (i === 500) { minObserved = alpha; maxObserved = alpha }
      minObserved = Math.min(minObserved, alpha)
      maxObserved = Math.max(maxObserved, alpha)
    }
  }
  assert.ok(downSteps > 0)
  assert.ok(maxObserved - minObserved <= 40, `alpha envelope ${minObserved}..${maxObserved} was wider than 4pp`)
  assert.ok(computeStats(state).eligibleCount > 0)
  assert.ok(computeStats(state).excludedLowCount > 0)
})

test('M-06/M-08 zero evidence below the prior is a fixed point and prior is not reported as measured mean', () => {
  let state = beginTask(createInitialState(), 'idle-cold')
  state = recordDemand(state, 10_000)
  const out = evaluatePolicy(state, DESKTOP_ROUTE)
  assert.deepEqual([out.state.alphaTenths, out.state.rhoTenths], [550, 150])
  assert.equal(out.decision.stats.meanEligibleD, null)
  assert.equal(out.decision.temporaryRaised, false)
})

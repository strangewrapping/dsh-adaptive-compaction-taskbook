// Pure policy latency baseline against compiled dist/policy (run `npm run build` first).
import { performance } from 'node:perf_hooks'
import {
  beginTask, createInitialState, evaluatePolicy, recordDemand, settleTask,
} from '../dist/policy/index.js'

const ROUTE = { key: 'deepseek-account/deepseek-flash', W: 1_048_576, O: 256_000 }
const WARM = 300
const SAMPLES = 3_000

function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1)]
}

function build(n) {
  let state = beginTask(createInitialState())
  for (let i = 0; i < n; i += 1) {
    state = recordDemand(state, i % 5 === 0 ? 6_000 : 40_000 + (i % 97) * 500, { modelCalls: 1 })
    state = settleTask(state, ROUTE, 'completed').state
    state = beginTask(state)
  }
  return recordDemand(state, 180_000, { modelCalls: 1 })
}

for (const n of [1_000, 10_000]) {
  const state = build(n)
  for (let i = 0; i < WARM; i += 1) evaluatePolicy(state, ROUTE)
  const evals = []
  for (let i = 0; i < SAMPLES; i += 1) {
    const start = performance.now()
    evaluatePolicy(state, ROUTE)
    evals.push(performance.now() - start)
  }
  const settled = settleTask(state, ROUTE, 'completed').state
  for (let i = 0; i < WARM; i += 1) {
    const active = beginTask(settled)
    recordDemand(active, 180_000, { modelCalls: 1 })
    settleTask(recordDemand(active, 1_000, { modelCalls: 1 }), ROUTE, 'completed')
  }
  const settles = []
  for (let i = 0; i < SAMPLES; i += 1) {
    const active = recordDemand(beginTask(settled), 180_000, { modelCalls: 1 })
    const start = performance.now()
    settleTask(active, ROUTE, 'completed')
    settles.push(performance.now() - start)
  }
  console.log(JSON.stringify({
    historyNodes: n,
    samples: SAMPLES,
    evaluateP50Ms: quantile(evals, 0.50),
    evaluateP95Ms: quantile(evals, 0.95),
    evaluateP99Ms: quantile(evals, 0.99),
    settleP50Ms: quantile(settles, 0.50),
    settleP95Ms: quantile(settles, 0.95),
    settleP99Ms: quantile(settles, 0.99),
  }))
}

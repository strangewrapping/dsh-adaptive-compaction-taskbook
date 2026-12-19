// Stage C / C0 author-side MATLAB<->TypeScript policy-mirror trace.
// Uses the frozen dev.3 public pure-policy entry only; no Host/profile access.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  beginTask, createInitialState, evaluatePolicy, mapDemandToTarget, recordDemand, settleTask,
} from '../dist/policy/index.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'simulation', 'v0.2', 'results')
fs.mkdirSync(outDir, { recursive: true })
const route = Object.freeze({ key: 'deepseek-account/deepseek-flash', W: 1_048_576, O: 256_000 })
const W = route.W
const quantD = [0, 1000, 12_500, 52_428, 52_429, 65_536, 131_072, 262_144, 314_573, 419_430,
  524_288, 628_000, 734_003, 786_432, 917_504, 1_048_576, 1_100_000, 2_097_152, 52_428.8, 366_001.25]
for (let i = 0; i <= 300; i += 1) quantD.push(Math.round((i / 250) * W))
for (let i = 0; i < 128; i += 1) {
  const x = ((i * 2654435761) >>> 0) / 0xffffffff
  quantD.push(Math.round(x * 1.25 * W))
}
const quant = quantD.map((D) => ({ D, ...mapDemandToTarget(D, W) }))

// Normal completed tasks: varied demand, warmup, eligible sample growth, up/down hysteresis.
const demand = [10_000, 32_000, 7_000, 260_000, 32_000, 180_000, 4_000, 400_000, 32_000,
  50_000, 300_000, 15_000, 120_000, 400_000, 32_000, 32_000, 32_000, 32_000, 250_000,
  20_000, 500_000, 260_000, 40_000, 310_000, 33_000, 35_000, 29_000, 260_000, 5_000, 400_000]
let state = createInitialState()
const trace = []
for (const D of demand) {
  state = beginTask(state)
  state = recordDemand(state, D, { modelCalls: 1, ledger: { uncachedInput: D, cacheRead: 0, cacheWrite: 0, output: 1 } })
  const live = evaluatePolicy(state, route)
  state = live.state
  const settled = settleTask(state, route, 'completed')
  state = settled.state
  trace.push({
    D,
    live: {
      alphaTenths: live.decision.alphaTenths, rhoTenths: live.decision.rhoTenths,
      T: live.decision.T, R: live.decision.R, temporaryRaised: live.decision.temporaryRaised,
      coldStart: live.decision.coldStart, status: live.decision.status,
    },
    settled: {
      alphaTenths: state.alphaTenths, rhoTenths: state.rhoTenths,
      temporaryRaised: state.temporaryRaised, basis: state.basis,
      validCompletedCount: settled.decision.stats.validCompletedCount,
      eligibleCount: settled.decision.stats.eligibleCount,
      excludedLowCount: settled.decision.stats.excludedLowCount,
      meanEligibleD: settled.decision.stats.meanEligibleD,
      T: settled.decision.T, R: settled.decision.R,
    },
  })
}
const output = {
  schema: 'adaptive-compaction-policy-trace-v1',
  source: 'dist/policy/index.js built from frozen dev.3 source 391deb0',
  route, policyFingerprint: 'c6f540ce76772e4e', quant, trace,
}
const target = process.argv[2] ?? path.join(outDir, 'ts_policy_trace.json')
fs.writeFileSync(target, JSON.stringify(output, null, 2) + '\n', 'utf8')
console.log(`wrote ${target}: quant=${quant.length} trace=${trace.length}`)

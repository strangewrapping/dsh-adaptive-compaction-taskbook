import assert from 'node:assert/strict'
import type { PolicyParams } from '../../src/policy/index.js'
import {
  beginTask, computeStats, createInitialState, evaluatePolicy, mapDemandToTarget, recordDemand,
  resolvePolicyParams, resolveRouteSpec, settleTask,
} from '../../src/policy/index.js'

/** The taskbook's desktop route: current model window/output reservation and fixed headroom. */
export const DESKTOP_ROUTE = Object.freeze({ key: 'deepseek-account/deepseek-flash', W: 1_048_576, O: 256_000 })

export const DEFAULTS: PolicyParams = resolvePolicyParams()

export function initial() {
  return beginTask(createInitialState(), 'task-1')
}

export function settleDemand(
  state: ReturnType<typeof initial>,
  D: number,
  route: { key?: string; W?: number; O?: number } = DESKTOP_ROUTE,
  outcome: 'completed' | 'cancelled' | 'failed' = 'completed',
  modelCalls = 1,
) {
  const id = state.current?.id ?? `task-${state.nextTaskId}`
  let next = state.current ? state : beginTask(state, id)
  next = recordDemand(next, D, { modelCalls, ledger: { uncachedInput: D, cacheRead: 0, cacheWrite: 0, output: 1 } })
  return settleTask(next, route, outcome)
}

export function nextTask<T extends { nextTaskId: number }>(state: T): T {
  return beginTask(state, `task-${state.nextTaskId}`)
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function assertFiniteInteger(value: unknown): asserts value is number {
  assert.equal(typeof value, 'number')
  assert.ok(Number.isSafeInteger(value), `expected safe integer, got ${String(value)}`)
}

export {
  assert, evaluatePolicy, recordDemand, beginTask, settleTask, resolvePolicyParams, mapDemandToTarget,
  createInitialState, computeStats, resolveRouteSpec,
}

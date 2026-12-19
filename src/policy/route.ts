import type { PolicyParams } from './spec.js'

/** Untrusted route-shaped input accepted by the policy boundary. */
export interface RouteInput {
  readonly key?: string
  readonly W?: unknown
  readonly O?: unknown
}

export interface ValidRoute {
  readonly key: string
  readonly W: number
  readonly O: number
}

export type PolicyStatus = 'adaptive' | 'fallback' | 'unavailable'

export type PolicyReason =
  | 'CAPACITY_BELOW_ADAPTIVE_FLOOR'
  | 'INVALID_WINDOW'
  | 'INVALID_OUTPUT_RESERVATION'
  | 'PRESSURE_BUDGET_EXHAUSTED'
  | 'RETENTION_NOT_BELOW_THRESHOLD'
  | 'POLICY_LEVELS_INVALID'

export interface ResolvedPolicySpec {
  readonly status: PolicyStatus
  readonly reason?: PolicyReason
  readonly alphaTenths: number
  readonly rhoTenths: number
  readonly T: number | null
  readonly R: number | null
  readonly W: number | null
  readonly O: number | null
  readonly H: number
  readonly pressureBudgetTokens: number | null
}

const THOUSAND = 1000n

/**
 * Exact non-negative floor(amount * tenths / 1000). Inputs are safe integers
 * and tenths is bounded; BigInt avoids losing one token when amount*tenths
 * crosses Number.MAX_SAFE_INTEGER.
 */
function floorRatio(amount: number, tenths: number): number {
  return Number((BigInt(amount) * BigInt(tenths)) / THOUSAND)
}

function unavailable(reason: PolicyReason, params: PolicyParams, W: number | null, O: number | null, budget: number | null): ResolvedPolicySpec {
  return Object.freeze({
    status: 'unavailable',
    reason,
    alphaTenths: params.fallbackThresholdTenths,
    rhoTenths: params.fallbackRetainTenths,
    T: null, R: null, W, O, H: params.headroomTokens, pressureBudgetTokens: budget,
  })
}

/**
 * Parse one route and resolve concrete token budgets. Any malformed or
 * infeasible route fails closed to the official fixed safety constants, or to
 * an explicit unavailable result when even those cannot satisfy R < T.
 */
export function resolveRouteSpec(
  alphaTenths: number,
  rhoTenths: number,
  route: RouteInput | null | undefined,
  params: PolicyParams,
): ResolvedPolicySpec {
  const W = route?.W
  const O = route?.O
  if (!Number.isSafeInteger(W) || (W as number) <= 0) {
    return unavailable('INVALID_WINDOW', params, null, Number.isSafeInteger(O) ? O as number : null, null)
  }
  const window = W as number
  if (!Number.isSafeInteger(O) || (O as number) < 0) {
    return unavailable('INVALID_OUTPUT_RESERVATION', params, window, null, null)
  }
  const output = O as number
  const H = params.headroomTokens
  const messageBudget = window - output
  const pressureBudget = messageBudget - H
  // H is non-negative, so pressureBudget <= 0 already covers messageBudget <= 0.
  if (pressureBudget <= 0) {
    return unavailable('PRESSURE_BUDGET_EXHAUSTED', params, window, output, pressureBudget)
  }
  const levelsInRange = Number.isSafeInteger(alphaTenths) && Number.isSafeInteger(rhoTenths)
    && alphaTenths >= params.alphaMinTenths && alphaTenths <= params.alphaMaxTenths
    && rhoTenths >= params.rhoMinTenths && rhoTenths <= params.rhoMaxTenths
  const capacitySufficient = BigInt(pressureBudget) * THOUSAND >= BigInt(window) * BigInt(params.alphaMinTenths)
  if (levelsInRange && capacitySufficient) {
    const T = Math.min(floorRatio(window, alphaTenths), pressureBudget)
    const R = floorRatio(messageBudget, rhoTenths)
    // Feasibility is checked at runtime for every route, including H=0 or
    // tiny integer windows where both floors can collapse to the same token.
    if (R >= T) return unavailable('RETENTION_NOT_BELOW_THRESHOLD', params, window, output, pressureBudget)
    return Object.freeze({
      status: 'adaptive', alphaTenths, rhoTenths, T, R, W: window, O: output, H, pressureBudgetTokens: pressureBudget,
    })
  }
  const T = Math.min(floorRatio(window, params.fallbackThresholdTenths), pressureBudget)
  const R = floorRatio(messageBudget, params.fallbackRetainTenths)
  if (R >= T) return unavailable('RETENTION_NOT_BELOW_THRESHOLD', params, window, output, pressureBudget)
  return Object.freeze({
    status: 'fallback',
    reason: !capacitySufficient ? 'CAPACITY_BELOW_ADAPTIVE_FLOOR' : 'POLICY_LEVELS_INVALID',
    alphaTenths: params.fallbackThresholdTenths,
    rhoTenths: params.fallbackRetainTenths,
    T, R, W: window, O: output, H, pressureBudgetTokens: pressureBudget,
  })
}

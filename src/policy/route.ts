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

function floorRatio(amount: number, tenths: number): number {
  return Math.floor((amount * tenths) / 1000)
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
  if (typeof W !== 'number' || !Number.isSafeInteger(W) || W <= 0) {
    return unavailable('INVALID_WINDOW', params, null, typeof O === 'number' && Number.isSafeInteger(O) ? O : null, null)
  }
  if (typeof O !== 'number' || !Number.isSafeInteger(O) || O < 0) {
    return unavailable('INVALID_OUTPUT_RESERVATION', params, W, null, null)
  }
  const H = params.headroomTokens
  const messageBudget = W - O
  const pressureBudget = messageBudget - H
  if (messageBudget <= 0 || pressureBudget <= 0) {
    return unavailable('PRESSURE_BUDGET_EXHAUSTED', params, W, O, pressureBudget)
  }
  const levelsInRange = alphaTenths >= params.alphaMinTenths && alphaTenths <= params.alphaMaxTenths
    && rhoTenths >= params.rhoMinTenths && rhoTenths <= params.rhoMaxTenths
  const capacitySufficient = pressureBudget * 1000 >= W * params.alphaMinTenths
  if (levelsInRange && capacitySufficient) {
      const T = Math.min(floorRatio(W, alphaTenths), pressureBudget)
      const R = floorRatio(messageBudget, rhoTenths)
      // With alpha >= 0.40W and rho <= 0.20(W-O), R < T is a mathematical invariant.
      return Object.freeze({
        status: 'adaptive', alphaTenths, rhoTenths, T, R, W, O, H, pressureBudgetTokens: pressureBudget,
      })
  }
  const T = Math.min(floorRatio(W, params.fallbackThresholdTenths), pressureBudget)
  const R = floorRatio(messageBudget, params.fallbackRetainTenths)
  if (R >= T) return unavailable('RETENTION_NOT_BELOW_THRESHOLD', params, W, O, pressureBudget)
  return Object.freeze({
    status: 'fallback',
    reason: !capacitySufficient ? 'CAPACITY_BELOW_ADAPTIVE_FLOOR' : 'POLICY_LEVELS_INVALID',
    alphaTenths: params.fallbackThresholdTenths,
    rhoTenths: params.fallbackRetainTenths,
    T, R, W, O, H, pressureBudgetTokens: pressureBudget,
  })
}

/** Frozen constants and configuration validation for policy-spec v1. */

export const POLICY_SPEC = 'policy-spec-v1' as const
export const POLICY_STATE_VERSION = 1 as const

export type PolicyConfigErrorCode =
  | 'INVALID_POLICY_CONFIG'
  | 'UNKNOWN_POLICY_PARAM'

export class PolicyConfigError extends Error {
  override readonly name = 'PolicyConfigError'
  constructor(readonly code: PolicyConfigErrorCode, message: string) {
    super(message)
  }
}

/** All rate fields are integer tenths of one percentage point: 550 = 55.0%. */
export interface PolicyParams {
  readonly alphaMinTenths: 400
  readonly alphaMaxTenths: 700
  readonly rhoMinTenths: 100
  readonly rhoMaxTenths: 200
  readonly xLo: number
  readonly xHi: number
  readonly warmupTasks: number
  readonly theta: number
  readonly gminAbs: number
  readonly windowFloorRatio: number
  readonly headroomTokens: number
  readonly deltaUpTenths: number
  readonly maxAlphaDownTenths: number
  readonly maxRhoDownTenths: number
  readonly fallbackThresholdTenths: 800
  readonly fallbackRetainTenths: 160
}

export const DEFAULT_POLICY_PARAMS: Readonly<PolicyParams> = Object.freeze({
  alphaMinTenths: 400,
  alphaMaxTenths: 700,
  rhoMinTenths: 100,
  rhoMaxTenths: 200,
  xLo: 0.05,
  xHi: 0.30,
  warmupTasks: 4,
  theta: 0.50,
  gminAbs: 8_192,
  windowFloorRatio: 0.03,
  headroomTokens: 65_536,
  deltaUpTenths: 5,
  maxAlphaDownTenths: 20,
  maxRhoDownTenths: 10,
  fallbackThresholdTenths: 800,
  fallbackRetainTenths: 160,
})

const MUTABLE_KEYS = [
  'xLo', 'xHi', 'warmupTasks', 'theta', 'gminAbs', 'windowFloorRatio',
  'headroomTokens', 'deltaUpTenths', 'maxAlphaDownTenths', 'maxRhoDownTenths',
] as const
const ALL_KEYS: ReadonlySet<string> = new Set(Object.keys(DEFAULT_POLICY_PARAMS))

function invalid(name: string, detail: string): never {
  throw new PolicyConfigError('INVALID_POLICY_CONFIG', `${name}: ${detail}`)
}

function finiteIn(name: string, value: unknown, lo: number, hi: number, loOpen = false): number {
  if (!Number.isFinite(value) || (value as number) > hi || (loOpen ? (value as number) <= lo : (value as number) < lo)) {
    invalid(name, `must be a finite number in ${loOpen ? '(' : '['}${lo}, ${hi}]`)
  }
  return value as number
}

function integerIn(name: string, value: unknown, lo: number, hi: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < lo || (value as number) > hi) {
    invalid(name, `must be an integer in [${lo}, ${hi}]`)
  }
  return value as number
}

/**
 * Validate calibration overrides. Structural bounds (40–70% / 10–20%) are
 * frozen v1 constants and cannot be widened by runtime configuration.
 */
export function resolvePolicyParams(overrides: Readonly<Record<string, unknown>> = {}): PolicyParams {
  if (overrides === null || typeof overrides !== 'object' || Array.isArray(overrides)) {
    invalid('overrides', 'must be a plain object')
  }
  for (const key of Object.keys(overrides)) {
    if (!ALL_KEYS.has(key)) throw new PolicyConfigError('UNKNOWN_POLICY_PARAM', `unknown policy parameter "${key}"`)
    if (!(MUTABLE_KEYS as readonly string[]).includes(key)) {
      invalid(key, 'is a frozen policy-spec v1 structural constant')
    }
  }
  if (overrides.xLo !== undefined) finiteIn('xLo', overrides.xLo, 0.01, 0.25)
  if (overrides.xHi !== undefined) finiteIn('xHi', overrides.xHi, 0.10, 0.80)
  const xLo = overrides.xLo === undefined ? DEFAULT_POLICY_PARAMS.xLo : overrides.xLo as number
  const xHi = overrides.xHi === undefined ? DEFAULT_POLICY_PARAMS.xHi : overrides.xHi as number
  if (xLo >= xHi) invalid('xLo', `must be strictly less than xHi (${xHi})`)
  const result: Record<string, number> = { ...DEFAULT_POLICY_PARAMS }
  if (overrides.warmupTasks !== undefined) {
    result.warmupTasks = integerIn('warmupTasks', overrides.warmupTasks, 1, 100)
  }
  if (overrides.theta !== undefined) result.theta = finiteIn('theta', overrides.theta, 0, 1, true)
  if (overrides.gminAbs !== undefined) {
    result.gminAbs = integerIn('gminAbs', overrides.gminAbs, 0, 100_000_000)
  }
  if (overrides.windowFloorRatio !== undefined) {
    result.windowFloorRatio = finiteIn('windowFloorRatio', overrides.windowFloorRatio, 0, 0.20)
  }
  if (overrides.headroomTokens !== undefined) {
    result.headroomTokens = integerIn('headroomTokens', overrides.headroomTokens, 0, 10_000_000)
  }
  if (overrides.deltaUpTenths !== undefined) {
    result.deltaUpTenths = integerIn('deltaUpTenths', overrides.deltaUpTenths, 1, 50)
  }
  if (overrides.maxAlphaDownTenths !== undefined) {
    result.maxAlphaDownTenths = integerIn('maxAlphaDownTenths', overrides.maxAlphaDownTenths, 1, 100)
  }
  if (overrides.maxRhoDownTenths !== undefined) {
    result.maxRhoDownTenths = integerIn('maxRhoDownTenths', overrides.maxRhoDownTenths, 1, 50)
  }
  result.xLo = xLo
  result.xHi = xHi
  return Object.freeze(result) as unknown as PolicyParams
}

/** Stable, dependency-free FNV-1a fingerprint over the algorithm parameters. */
export function policyParamsHash(params: PolicyParams = DEFAULT_POLICY_PARAMS): string {
  const canonical = JSON.stringify(params, Object.keys(DEFAULT_POLICY_PARAMS).sort())
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= BigInt(canonical.charCodeAt(i))
    hash = BigInt.asUintN(64, hash * 0x100000001b3n)
  }
  return hash.toString(16).padStart(16, '0')
}

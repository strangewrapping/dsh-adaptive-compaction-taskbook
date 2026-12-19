import type { PolicyParams } from './spec.js'
import { DEFAULT_POLICY_PARAMS } from './spec.js'

/** Quantized target levels in integer tenths of a percentage point. */
export interface TargetLevels {
  readonly alphaTenths: number
  readonly rhoTenths: number
}

function invalid(name: string, detail: string): never {
  throw new RangeError(`${name}: ${detail}`)
}

/**
 * Map demand D_hat to the coupled smoothstep target. The continuous curve is
 * rounded half-up to 0.1pp only after the closed-form transformation.
 */
export function mapDemandToTarget(demand: number, window: number, params: PolicyParams = DEFAULT_POLICY_PARAMS): TargetLevels {
  if (typeof demand !== 'number' || !Number.isFinite(demand) || demand < 0) invalid('demand', 'must be finite and >= 0')
  if (typeof window !== 'number' || !Number.isFinite(window) || window <= 0) invalid('window', 'must be finite and > 0')
  const x = demand / window
  const s = Math.min(1, Math.max(0, (x - params.xLo) / (params.xHi - params.xLo)))
  const u = s * s * (3 - 2 * s)
  const alphaSpan = params.alphaMaxTenths - params.alphaMinTenths
  const rhoSpan = params.rhoMaxTenths - params.rhoMinTenths
  const alphaTenths = params.alphaMinTenths + Math.round(alphaSpan * u)
  const rhoTenths = params.rhoMinTenths + Math.round(rhoSpan * u)
  return { alphaTenths, rhoTenths }
}

/** Continuous percentages before control quantization; used only in explanatory output. */
export function continuousTarget(demand: number, window: number, params: PolicyParams = DEFAULT_POLICY_PARAMS): { alpha: number; rho: number; s: number; u: number } {
  if (typeof demand !== 'number' || !Number.isFinite(demand) || demand < 0) invalid('demand', 'must be finite and >= 0')
  if (typeof window !== 'number' || !Number.isFinite(window) || window <= 0) invalid('window', 'must be finite and > 0')
  const s = Math.min(1, Math.max(0, (demand / window - params.xLo) / (params.xHi - params.xLo)))
  const u = s * s * (3 - 2 * s)
  const alphaMin = params.alphaMinTenths / 1000
  const alphaMax = params.alphaMaxTenths / 1000
  const rhoMin = params.rhoMinTenths / 1000
  const rhoMax = params.rhoMaxTenths / 1000
  return { alpha: alphaMin + (alphaMax - alphaMin) * u, rho: rhoMin + (rhoMax - rhoMin) * u, s, u }
}


// Track R (R0) deterministic L1 privacy & schema leakage gate.
// First hard gate in the L1-L4 residual-risk assessment pipeline (V03-R-LOCK-001).
import {
  ALLOWED_COMPACTION_KEYS,
  ALLOWED_EVENT_KEYS,
  ALLOWED_PRICING_METER_VERSIONS,
  ALLOWED_TERM_STATUS,
  ALLOWED_TOKEN_METER_VERSIONS,
  ALLOWED_TS_DELTA_BUCKETS,
  DEFAULT_MIN_ROUTE_COUNT,
  SANITIZED_SCHEMA_VERSION,
} from './sanitize.mjs'

const PSEUDO_ID_RE = /^[0-9a-f]{64}$/
const ROUTE_BUCKET_RE = /^(?:rb_[0-9]{2,4}|other)$/
const ALLOWED_EVENT_SET = new Set(ALLOWED_EVENT_KEYS)
const ALLOWED_COMPACTION_SET = new Set(ALLOWED_COMPACTION_KEYS)

const FORBIDDEN_PATTERNS = [
  { name: 'windows_abs_path', re: /[A-Za-z]:\\/ },
  { name: 'posix_user_or_sys_path', re: /\/(?:Users|home|var|etc|tmp|root|opt|mnt)\// },
  { name: 'file_url', re: /file:\/\//i },
  { name: 'http_url', re: /https?:\/\//i },
  { name: 'secret_prefix', re: /(?:sk-|pk-|ghp_|gho_|AKIA[0-9A-Z]{8,}|xox[baprs]-|AIza[0-9A-Za-z_-]{10,}|Bearer\s+)/i },
  { name: 'email', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  { name: 'iso_wall_clock_date', re: /\b20\d{2}-\d{2}-\d{2}\b/ },
]

const FORBIDDEN_PUBLIC_KEYS = new Set([
  'sessionPseudoId',
  'rawSessionId',
  'clusterKey',
  'clusterPseudoId',
  'rawRouteKey',
  'events',
  'sessions',
  'timelines',
  'prompt',
  'message',
  'content',
  'stdout',
  'stderr',
  'filePath',
  'rawPath',
  'hmacKey',
])

const OVERCLAIM_RE = /(?:绝对零泄漏|数学零泄漏|完全零泄漏|zero\s+leakage\s+proven|零泄漏已证明)/i

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

function scanStringForLeaks(value, location, errors) {
  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.re.test(value)) {
      errors.push(`${location}: matched forbidden pattern ${pat.name}`)
    }
  }
}

export function auditSanitizedEvents(events, options = {}) {
  const minRouteCount = Number.isSafeInteger(options.minRouteCount) && options.minRouteCount >= 1
    ? options.minRouteCount
    : DEFAULT_MIN_ROUTE_COUNT
  const errors = []
  const warnings = []
  const routeSessions = new Map()

  if (!Array.isArray(events)) {
    return { ok: false, errors: ['sanitizedEvents must be an array'], warnings, checkedEvents: 0, distinctSessions: 0 }
  }

  const allSessions = new Set()
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i]
    const loc = `event[${i}]`
    if (!isPlainObject(ev)) {
      errors.push(`${loc}: must be a plain object`)
      continue
    }

    const keys = Object.keys(ev)
    for (const k of keys) {
      if (!ALLOWED_EVENT_SET.has(k)) errors.push(`${loc}: non-allowlisted key "${k}"`)
    }
    for (const req of ALLOWED_EVENT_KEYS) {
      if (!(req in ev)) errors.push(`${loc}: missing required key "${req}"`)
    }

    if (ev.schemaVersion !== SANITIZED_SCHEMA_VERSION) {
      errors.push(`${loc}.schemaVersion: expected ${SANITIZED_SCHEMA_VERSION}`)
    }
    if (typeof ev.sessionPseudoId !== 'string' || !PSEUDO_ID_RE.test(ev.sessionPseudoId)) {
      errors.push(`${loc}.sessionPseudoId: must be 64-char lowercase HMAC-SHA256 hex`)
      if (typeof ev.sessionPseudoId === 'string') scanStringForLeaks(ev.sessionPseudoId, `${loc}.sessionPseudoId`, errors)
    } else {
      allSessions.add(ev.sessionPseudoId)
    }

    if (typeof ev.routeBucket !== 'string' || !ROUTE_BUCKET_RE.test(ev.routeBucket)) {
      errors.push(`${loc}.routeBucket: invalid anonymized route bucket`)
      if (typeof ev.routeBucket === 'string') scanStringForLeaks(ev.routeBucket, `${loc}.routeBucket`, errors)
    } else if (ev.routeBucket !== 'other' && typeof ev.sessionPseudoId === 'string') {
      let set = routeSessions.get(ev.routeBucket)
      if (!set) {
        set = new Set()
        routeSessions.set(ev.routeBucket, set)
      }
      set.add(ev.sessionPseudoId)
    }

    if (!Number.isSafeInteger(ev.W) || ev.W <= 0) errors.push(`${loc}.W: must be positive safe integer`)
    for (const field of ['O', 'H', 'taskIndex', 'callIndex', 'deltaVisibleTokens', 'cacheReadTokens', 'cacheWriteTokens', 'uncachedInputTokens']) {
      if (!Number.isSafeInteger(ev[field]) || ev[field] < 0) {
        errors.push(`${loc}.${field}: must be non-negative safe integer`)
      }
    }
    if (Number.isSafeInteger(ev.W) && Number.isSafeInteger(ev.O) && Number.isSafeInteger(ev.H) && ev.O + ev.H >= ev.W) {
      warnings.push(`${loc}: infeasible route capacity O+H >= W (kept for fallback verification)`)
    }

    if (typeof ev.tsDeltaBucket !== 'string' || !ALLOWED_TS_DELTA_BUCKETS.includes(ev.tsDeltaBucket)) {
      errors.push(`${loc}.tsDeltaBucket: invalid coarse time bucket`)
      if (typeof ev.tsDeltaBucket === 'string') scanStringForLeaks(ev.tsDeltaBucket, `${loc}.tsDeltaBucket`, errors)
    }
    if (typeof ev.tokenMeterVersion !== 'string' || !ALLOWED_TOKEN_METER_VERSIONS.includes(ev.tokenMeterVersion)) {
      errors.push(`${loc}.tokenMeterVersion: invalid enum`)
    }
    if (typeof ev.termStatus !== 'string' || !ALLOWED_TERM_STATUS.includes(ev.termStatus)) {
      errors.push(`${loc}.termStatus: invalid enum`)
    }
    if (typeof ev.pricingMeterVersion !== 'string' || !ALLOWED_PRICING_METER_VERSIONS.includes(ev.pricingMeterVersion)) {
      errors.push(`${loc}.pricingMeterVersion: invalid enum`)
    }

    if (ev.compactionEvent !== null) {
      if (!isPlainObject(ev.compactionEvent)) {
        errors.push(`${loc}.compactionEvent: must be null or plain object`)
      } else {
        const c = ev.compactionEvent
        for (const ck of Object.keys(c)) {
          if (!ALLOWED_COMPACTION_SET.has(ck)) errors.push(`${loc}.compactionEvent: non-allowlisted key "${ck}"`)
        }
        for (const req of ALLOWED_COMPACTION_KEYS) {
          if (!(req in c)) errors.push(`${loc}.compactionEvent: missing required key "${req}"`)
        }
        if (typeof c.occurred !== 'boolean') errors.push(`${loc}.compactionEvent.occurred: must be boolean`)
        if (c.occurred === true && (!Number.isSafeInteger(c.seq) || c.seq < 1)) {
          errors.push(`${loc}.compactionEvent.seq: must be integer >= 1 when occurred=true`)
        }
        if (typeof c.succeeded !== 'boolean') errors.push(`${loc}.compactionEvent.succeeded: must be boolean`)
        if (typeof c.retried !== 'boolean') errors.push(`${loc}.compactionEvent.retried: must be boolean`)
        for (const cf of ['preTokens', 'postTokens', 'oldSumTokens', 'tailKeptTokens', 'summaryTokens', 'framingTokens']) {
          if (!Number.isSafeInteger(c[cf]) || c[cf] < 0) {
            errors.push(`${loc}.compactionEvent.${cf}: must be non-negative safe integer`)
          }
        }
      }
    }
  }

  for (const [bucket, sids] of routeSessions.entries()) {
    if (sids.size < minRouteCount) {
      errors.push(`routeBucket "${bucket}" has only ${sids.size} sessions (< minRouteCount=${minRouteCount}); must merge into "other"`)
    }
  }

  return {
    ok: errors.length === 0,
    checkedEvents: events.length,
    distinctSessions: allSessions.size,
    errors,
    warnings,
  }
}

/**
 * Audit a candidate public aggregate report before it may leave B-Zone into A-Zone Git.
 */
export function auditPublicAggregate(report, options = {}) {
  const minCellSize = Number.isSafeInteger(options.minCellSize) && options.minCellSize >= 5
    ? options.minCellSize
    : 5
  const errors = []

  if (!isPlainObject(report)) {
    return { ok: false, errors: ['public aggregate report must be a plain object'] }
  }
  if (report.schemaVersion !== 'track-r-public-aggregate-v1') {
    errors.push('schemaVersion must be track-r-public-aggregate-v1')
  }
  if (report.lockId !== 'V03-R-LOCK-001') {
    errors.push('lockId must be V03-R-LOCK-001')
  }
  if (!Number.isSafeInteger(report.minCellSize) || report.minCellSize < minCellSize) {
    errors.push(`minCellSize must be >= ${minCellSize}`)
  }
  if (typeof report.privacyStatement !== 'string' || !report.privacyStatement.includes('残余风险评估')) {
    errors.push('privacyStatement must use the direct-exclusion + residual-risk phrasing')
  }

  function walk(node, path) {
    if (typeof node === 'string') {
      if (OVERCLAIM_RE.test(node)) errors.push(`${path}: contains forbidden zero-leakage overclaim`)
      for (const pat of FORBIDDEN_PATTERNS) {
        // Allow ISO dates only under windowMeta fields where fixed window bounds live.
        if (pat.name === 'iso_wall_clock_date' && /^report\.windowMeta\.(windowStartIso|hardCutoffIso)$/.test(path)) continue
        if (pat.re.test(node)) errors.push(`${path}: matched forbidden pattern ${pat.name}`)
      }
      if (/^[0-9a-f]{64}$/.test(node) && !/Sha256$/i.test(path)) {
        errors.push(`${path}: unexpected 64-hex string (possible sessionPseudoId leak)`)
      }
      return
    }
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${path}[${idx}]`))
      return
    }
    if (!isPlainObject(node)) return

    // Check cell suppression contract: suppressed cell must NEVER carry raw numeric count/value.
    if (node.suppressed === true) {
      if ('count' in node && typeof node.count === 'number') {
        errors.push(`${path}: suppressed cell leaks raw numeric count`)
      }
      if ('value' in node && node.value !== null && node.value !== undefined) {
        errors.push(`${path}: suppressed cell leaks raw value`)
      }
    } else if ('count' in node && typeof node.count === 'number' && node.suppressionApplied === true) {
      if (node.count > 0 && node.count < minCellSize) {
        errors.push(`${path}: unsuppressed cell count=${node.count} violates <${minCellSize} rule`)
      }
    }

    for (const [k, v] of Object.entries(node)) {
      if (FORBIDDEN_PUBLIC_KEYS.has(k)) {
        errors.push(`${path}.${k}: forbidden key in public aggregate report`)
      }
      walk(v, `${path}.${k}`)
    }
  }

  walk(report, 'report')
  return { ok: errors.length === 0, errors }
}

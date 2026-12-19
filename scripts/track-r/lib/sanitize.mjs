// Track R (R0) zero-dependency offline sanitizer & Batch-0 zero-content schema probe.
// Strictly implements V03-R-LOCK-001: physical allowlist projection, metadata-only
// exclusions, HMAC-SHA256 pseudonymization (C-Zone key), coarse tsDelta bucketing,
// and rare route bucket merging.
import crypto from 'node:crypto'

export const SANITIZED_SCHEMA_VERSION = 'track-r-sanitized-v1'
export const DEFAULT_HARD_CUTOFF_ISO = '2026-12-19T23:59:59.999Z'
export const DEFAULT_WINDOW_START_ISO = '2026-11-19T00:00:00.000Z'
export const DEFAULT_MIN_ROUTE_COUNT = 5
export const MIN_HMAC_KEY_BYTES = 32

export const ALLOWED_EVENT_KEYS = Object.freeze([
  'schemaVersion',
  'sessionPseudoId',
  'routeBucket',
  'W',
  'O',
  'H',
  'taskIndex',
  'callIndex',
  'tsDeltaBucket',
  'deltaVisibleTokens',
  'tokenMeterVersion',
  'termStatus',
  'compactionEvent',
  'cacheReadTokens',
  'cacheWriteTokens',
  'uncachedInputTokens',
  'pricingMeterVersion',
])

export const ALLOWED_COMPACTION_KEYS = Object.freeze([
  'occurred',
  'seq',
  'succeeded',
  'retried',
  'preTokens',
  'postTokens',
  'oldSumTokens',
  'tailKeptTokens',
  'summaryTokens',
  'framingTokens',
])

export const ALLOWED_TS_DELTA_BUCKETS = Object.freeze([
  '0s', '1-5s', '6-30s', '31-120s', '121-600s', '601-3600s', '>3600s', 'na',
])

export const ALLOWED_TERM_STATUS = Object.freeze(['normal', 'cancelled', 'failed'])
export const ALLOWED_TOKEN_METER_VERSIONS = Object.freeze(['native-usage-v1', 'estimate-v1', 'unknown'])
export const ALLOWED_PRICING_METER_VERSIONS = Object.freeze(['ledger-v1', 'unknown'])

export const EXCLUSION_REASONS = Object.freeze([
  'probe_or_smoke',
  'plugin_meta_test',
  'privacy_sensitive',
  'corrupted_log',
  'outside_window',
])

const PROBE_TAG_RE = /^(?:p0-probe|smoke|probe|smoke-test|synthetic-probe)(?:[-_:]|$)/i
const NON_NEGATIVE_INT = (v) => Number.isSafeInteger(v) && v >= 0

export function validateHmacKey(hmacKey) {
  if (!Buffer.isBuffer(hmacKey) && !(hmacKey instanceof Uint8Array)) {
    throw new Error('HMAC key must be provided as a Buffer or Uint8Array from <PRIVATE_KEY_ISLAND>.')
  }
  if (hmacKey.byteLength < MIN_HMAC_KEY_BYTES) {
    throw new Error(`HMAC key too short: got ${hmacKey.byteLength} bytes, require >= ${MIN_HMAC_KEY_BYTES} bytes.`)
  }
  return Buffer.from(hmacKey)
}

export function pseudonymize(rawId, hmacKey, domain = 'track-r:session:v1') {
  const key = validateHmacKey(hmacKey)
  if (typeof rawId !== 'string' || rawId.length === 0) {
    throw new Error('Cannot pseudonymize empty or non-string identifier.')
  }
  return crypto.createHmac('sha256', key).update(`${domain}\0${rawId}`, 'utf8').digest('hex')
}

export function bucketTsDeltaMs(ms) {
  if (ms === null || ms === undefined || typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return 'na'
  if (ms === 0) return '0s'
  if (ms <= 5_000) return '1-5s'
  if (ms <= 30_000) return '6-30s'
  if (ms <= 120_000) return '31-120s'
  if (ms <= 600_000) return '121-600s'
  if (ms <= 3_600_000) return '601-3600s'
  return '>3600s'
}

function normalizeTokenMeterVersion(raw) {
  if (typeof raw === 'string' && ALLOWED_TOKEN_METER_VERSIONS.includes(raw)) return raw
  return 'unknown'
}

function normalizePricingMeterVersion(raw) {
  if (typeof raw === 'string' && ALLOWED_PRICING_METER_VERSIONS.includes(raw)) return raw
  return 'unknown'
}

/**
 * Metadata-only exclusion check. Never inspects task length, token volume,
 * or policy winners/losers.
 */
export function shouldExcludeSession(session, windowOpts = {}) {
  if (!session || typeof session !== 'object') {
    return { excluded: true, reason: 'corrupted_log' }
  }
  const meta = session.meta && typeof session.meta === 'object' ? session.meta : {}
  const sourceTag = typeof meta.sourceTag === 'string' ? meta.sourceTag : ''

  if (meta.isProbeOrSmoke === true || PROBE_TAG_RE.test(sourceTag)) {
    return { excluded: true, reason: 'probe_or_smoke' }
  }
  if (meta.isPluginMetaTest === true || /compaction[-_]?meta[-_]?test/i.test(sourceTag)) {
    return { excluded: true, reason: 'plugin_meta_test' }
  }
  if (meta.containsHighSensitivity === true || meta.privacyExclude === true) {
    return { excluded: true, reason: 'privacy_sensitive' }
  }
  if (meta.corruptedLog === true || session.truncated === true) {
    return { excluded: true, reason: 'corrupted_log' }
  }

  if (windowOpts.windowStartMs !== undefined && windowOpts.hardCutoffMs !== undefined) {
    if (typeof meta.startedAt === 'string') {
      const ts = Date.parse(meta.startedAt)
      if (!Number.isFinite(ts)) return { excluded: true, reason: 'corrupted_log' }
      if (ts < windowOpts.windowStartMs || ts > windowOpts.hardCutoffMs) {
        return { excluded: true, reason: 'outside_window' }
      }
    }
  }

  if (!Array.isArray(session.events) || session.events.length === 0) {
    return { excluded: true, reason: 'corrupted_log' }
  }
  if (typeof session.rawSessionId !== 'string' || session.rawSessionId.length === 0) {
    return { excluded: true, reason: 'corrupted_log' }
  }

  for (const ev of session.events) {
    if (!ev || typeof ev !== 'object') return { excluded: true, reason: 'corrupted_log' }
    if (!NON_NEGATIVE_INT(ev.callIndex) || !NON_NEGATIVE_INT(ev.taskIndex)) {
      return { excluded: true, reason: 'corrupted_log' }
    }
    if (!ALLOWED_TERM_STATUS.includes(ev.termStatus)) {
      return { excluded: true, reason: 'corrupted_log' }
    }
    if (!Number.isSafeInteger(ev.W) || ev.W <= 0 || !NON_NEGATIVE_INT(ev.O) || !NON_NEGATIVE_INT(ev.H)) {
      return { excluded: true, reason: 'corrupted_log' }
    }
    if (!NON_NEGATIVE_INT(ev.deltaVisibleTokens)) {
      return { excluded: true, reason: 'corrupted_log' }
    }
    if (ev.compactionEvent !== null && ev.compactionEvent !== undefined) {
      const c = ev.compactionEvent
      if (typeof c !== 'object' || c.occurred !== true || !Number.isSafeInteger(c.seq) || c.seq < 1) {
        return { excluded: true, reason: 'corrupted_log' }
      }
      if (typeof c.succeeded !== 'boolean' || typeof c.retried !== 'boolean') {
        return { excluded: true, reason: 'corrupted_log' }
      }
      for (const field of ['preTokens', 'postTokens', 'oldSumTokens', 'tailKeptTokens', 'summaryTokens', 'framingTokens']) {
        if (!NON_NEGATIVE_INT(c[field])) return { excluded: true, reason: 'corrupted_log' }
      }
    }
  }

  return { excluded: false, reason: null }
}

function projectCompaction(rawCompaction) {
  if (rawCompaction === null || rawCompaction === undefined) return null
  return Object.freeze({
    occurred: true,
    seq: rawCompaction.seq,
    succeeded: rawCompaction.succeeded,
    retried: rawCompaction.retried,
    preTokens: rawCompaction.preTokens,
    postTokens: rawCompaction.postTokens,
    oldSumTokens: rawCompaction.oldSumTokens,
    tailKeptTokens: rawCompaction.tailKeptTokens,
    summaryTokens: rawCompaction.summaryTokens,
    framingTokens: rawCompaction.framingTokens,
  })
}

/**
 * Sanitize raw sessions into allowlisted numeric-only events.
 * Non-allowlisted fields are physically dropped (never masked-with-fragments).
 */
export function sanitizeSessions(rawSessions, options = {}) {
  const key = validateHmacKey(options.hmacKey)
  const minRouteCount = Number.isSafeInteger(options.minRouteCount) && options.minRouteCount >= 1
    ? options.minRouteCount
    : DEFAULT_MIN_ROUTE_COUNT
  const windowStartIso = options.windowStartIso ?? DEFAULT_WINDOW_START_ISO
  const hardCutoffIso = options.hardCutoffIso ?? DEFAULT_HARD_CUTOFF_ISO
  const windowStartMs = Date.parse(windowStartIso)
  const hardCutoffMs = Date.parse(hardCutoffIso)
  if (!Number.isFinite(windowStartMs) || !Number.isFinite(hardCutoffMs) || windowStartMs > hardCutoffMs) {
    throw new Error('Invalid window bounds.')
  }

  const exclusionCounts = Object.fromEntries(EXCLUSION_REASONS.map((r) => [r, 0]))
  const kept = []

  for (const session of rawSessions) {
    const verdict = shouldExcludeSession(session, { windowStartMs, hardCutoffMs })
    if (verdict.excluded) {
      exclusionCounts[verdict.reason] = (exclusionCounts[verdict.reason] ?? 0) + 1
      continue
    }
    kept.push(session)
  }

  // Count distinct sessions per raw route key, then pseudonymize & sort deterministically
  // so bucket indices reveal neither alphabetical names nor popularity ordering.
  const routeSessionSets = new Map()
  for (const s of kept) {
    const sid = pseudonymize(s.rawSessionId, key, 'track-r:session:v1')
    for (const ev of s.events) {
      const rKey = typeof ev.rawRouteKey === 'string' && ev.rawRouteKey.length > 0 ? ev.rawRouteKey : '__missing__'
      const rHash = pseudonymize(rKey, key, 'track-r:route:v1')
      let set = routeSessionSets.get(rHash)
      if (!set) {
        set = new Set()
        routeSessionSets.set(rHash, set)
      }
      set.add(sid)
    }
  }

  const eligibleRouteHashes = [...routeSessionSets.entries()]
    .filter(([, sids]) => sids.size >= minRouteCount)
    .map(([rHash]) => rHash)
    .sort()

  const routeBucketByHash = new Map()
  const padWidth = Math.max(2, String(eligibleRouteHashes.length).length)
  eligibleRouteHashes.forEach((rHash, idx) => {
    routeBucketByHash.set(rHash, `rb_${String(idx + 1).padStart(padWidth, '0')}`)
  })

  const sanitizedEvents = []
  let rareRoutesMergedCount = 0
  for (const s of kept) {
    const sessionPseudoId = pseudonymize(s.rawSessionId, key, 'track-r:session:v1')
    // Derive call-to-call delta within task only, then bucket immediately and discard raw timestamps.
    let prevTask = null
    let prevTsMs = null
    const ordered = [...s.events].sort((a, b) => (a.taskIndex - b.taskIndex) || (a.callIndex - b.callIndex))

    for (const ev of ordered) {
      const rKey = typeof ev.rawRouteKey === 'string' && ev.rawRouteKey.length > 0 ? ev.rawRouteKey : '__missing__'
      const rHash = pseudonymize(rKey, key, 'track-r:route:v1')
      const mappedBucket = routeBucketByHash.get(rHash)
      const routeBucket = mappedBucket ?? 'other'
      if (!mappedBucket) rareRoutesMergedCount += 1

      let deltaMs = null
      if (typeof ev.tsDeltaMs === 'number' && Number.isFinite(ev.tsDeltaMs)) {
        deltaMs = ev.tsDeltaMs
        prevTask = ev.taskIndex
        prevTsMs = null
      } else if (typeof ev.timestamp === 'string') {
        const curMs = Date.parse(ev.timestamp)
        if (Number.isFinite(curMs)) {
          if (prevTask === ev.taskIndex && prevTsMs !== null) {
            deltaMs = curMs - prevTsMs
          } else {
            deltaMs = null
          }
          prevTask = ev.taskIndex
          prevTsMs = curMs
        }
      } else {
        prevTask = ev.taskIndex
        prevTsMs = null
      }

      // Brand-new object containing ONLY allowlisted keys.
      sanitizedEvents.push(Object.freeze({
        schemaVersion: SANITIZED_SCHEMA_VERSION,
        sessionPseudoId,
        routeBucket,
        W: ev.W,
        O: ev.O,
        H: ev.H,
        taskIndex: ev.taskIndex,
        callIndex: ev.callIndex,
        tsDeltaBucket: bucketTsDeltaMs(deltaMs),
        deltaVisibleTokens: ev.deltaVisibleTokens,
        tokenMeterVersion: normalizeTokenMeterVersion(ev.tokenMeterVersion),
        termStatus: ev.termStatus,
        compactionEvent: projectCompaction(ev.compactionEvent),
        cacheReadTokens: NON_NEGATIVE_INT(ev.cacheReadTokens) ? ev.cacheReadTokens : 0,
        cacheWriteTokens: NON_NEGATIVE_INT(ev.cacheWriteTokens) ? ev.cacheWriteTokens : 0,
        uncachedInputTokens: NON_NEGATIVE_INT(ev.uncachedInputTokens) ? ev.uncachedInputTokens : 0,
        pricingMeterVersion: normalizePricingMeterVersion(ev.pricingMeterVersion),
      }))
    }
  }

  return {
    sanitizedEvents,
    exclusionCounts,
    windowMeta: {
      windowStartIso,
      hardCutoffIso,
      inputSessionCount: rawSessions.length,
      keptSessionCount: kept.length,
      sanitizedEventCount: sanitizedEvents.length,
      minRouteCount,
      distinctKeptRouteBuckets: eligibleRouteHashes.length,
      rareRouteEventsMergedToOther: rareRoutesMergedCount,
    },
  }
}

/**
 * Batch-0 zero-content schema probe (R1): prints ONLY field names, value types,
 * missingness percentages, and coarse key counts — NEVER echoes field values.
 */
export function probeRawSchema(rawSessions) {
  const sessionCount = Array.isArray(rawSessions) ? rawSessions.length : 0
  let eventCount = 0
  const sessionFields = new Map()
  const eventFields = new Map()
  const compactionFields = new Map()

  const recordField = (map, key, val) => {
    let entry = map.get(key)
    if (!entry) {
      entry = { present: 0, missing: 0, types: new Set() }
      map.set(key, entry)
    }
    if (val === undefined || val === null) {
      entry.missing += 1
      entry.types.add(val === null ? 'null' : 'undefined')
    } else {
      entry.present += 1
      entry.types.add(Array.isArray(val) ? 'array' : typeof val)
    }
  }

  for (const s of (Array.isArray(rawSessions) ? rawSessions : [])) {
    if (!s || typeof s !== 'object') continue
    for (const k of Object.keys(s)) {
      recordField(sessionFields, k, s[k])
    }
    if (Array.isArray(s.events)) {
      for (const ev of s.events) {
        if (!ev || typeof ev !== 'object') continue
        eventCount += 1
        for (const k of Object.keys(ev)) {
          recordField(eventFields, k, ev[k])
        }
        if (ev.compactionEvent && typeof ev.compactionEvent === 'object') {
          for (const k of Object.keys(ev.compactionEvent)) {
            recordField(compactionFields, k, ev.compactionEvent[k])
          }
        }
      }
    }
  }

  const formatMap = (map, denom) => [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, e]) => ({
      field: key,
      types: [...e.types].sort(),
      presentCount: e.present,
      missingPct: denom === 0 ? 100 : Number((((denom - e.present) / denom) * 100).toFixed(2)),
    }))

  return {
    probeMode: 'zero-content-schema-only',
    sessionCount,
    eventCount,
    sessionFields: formatMap(sessionFields, sessionCount),
    eventFields: formatMap(eventFields, eventCount),
    compactionFields: formatMap(compactionFields, eventCount),
    allowlistedEventFields: [...ALLOWED_EVENT_KEYS],
    allowlistedCompactionFields: [...ALLOWED_COMPACTION_KEYS],
  }
}

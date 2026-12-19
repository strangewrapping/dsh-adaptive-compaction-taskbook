// P0 compatibility probe against the installed DSH runtime. Read-only: no profile edits.
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Context } from '@deepseek-ai/cordis'
import { BasicCompactionEngine } from '@deepseek-ai/dsh-compaction-basic'

const require = createRequire(import.meta.url)
const version = (name) => JSON.parse(
  require('node:fs').readFileSync(require.resolve(`${name}/package.json`), 'utf8'),
).version

const methods = Object.fromEntries(
  ['compactIfNeeded', 'compactRegion', 'compactNow', 'summarize', 'compactPressure', 'regionDependencies']
    .map((name) => {
      const d = Object.getOwnPropertyDescriptor(BasicCompactionEngine.prototype, name)
      return [name, d === undefined ? 'absent' : { enumerable: d.enumerable, configurable: d.configurable, writable: d.writable }]
    }),
)

/** Minimal controlled subclass: only public/protected API, never private helpers or fields. */
class ControlledSubclass extends BasicCompactionEngine {
  static inject = BasicCompactionEngine.inject
  async compactIfNeeded(_agent, _trigger, _signal) { return null }
  probeProtected() {
    return {
      summarize: typeof this.summarize,
      compactRegion: typeof this.compactRegion,
      compactNow: typeof this.compactNow,
    }
  }
}

const ctx = new Context()
const calls = { measured: 0 }
ctx.provide('llm', {
  resolveModelInfo: async () => ({ context: { contextWindow: 1048576 }, defaultMaxTokens: 256000 }),
})
ctx.provide('tokenMeter', {
  measure: () => { calls.measured += 1; return { totalTokens: 0, nodes: [] } },
  estimateMessage: () => 1,
})
ctx.provide('sessions', { flush: async () => {} })
ctx.provide('sessionProjections', { register: async () => ({ stateOf: () => null }) })

const fiber = ctx.plugin(ControlledSubclass, { auto: false })
await Promise.race([Promise.resolve(fiber), new Promise((resolve) => setTimeout(resolve, 500))])
const engine = ctx.get('compaction')
let manualProbe
if (engine) {
  const fakeAgent = {
    session: { id: 'probe', requestHeader: () => undefined, surface: { nodes: [] } },
    options: {},
    runMaintenance: async (task) => task(new AbortController().signal),
  }
  manualProbe = await engine.compactNow(fakeAgent, new AbortController().signal)
}

const result = {
  probe: 'AC-P0-001',
  observedAt: new Date().toISOString(),
  packages: Object.fromEntries(
    ['@deepseek-ai/cordis', '@deepseek-ai/dsh-compaction', '@deepseek-ai/dsh-compaction-basic',
      '@deepseek-ai/dsh-token-meter', '@deepseek-ai/dsh-agent-loop', '@deepseek-ai/dsh-client-ui-conversation']
      .map((name) => [name, version(name)]),
  ),
  prototypeDescriptors: methods,
  controlledSubclass: {
    injected: [...BasicCompactionEngine.inject],
    activated: fiber.state === 2 && engine instanceof ControlledSubclass,
    configAuto: engine?.config.auto,
    members: engine?.probeProtected(),
    overrideReturned: await engine?.compactIfNeeded({}, 'pressure', new AbortController().signal),
    inheritedManualWithoutSurfaceRange: manualProbe,
    measuredCalls: calls.measured,
  },
  conclusion: {
    route: '1b-controlled-subclass',
    feasible: fiber.state === 2 && engine instanceof ControlledSubclass,
    rationale: [
      'auto:false activates the official engine without its automatic listeners.',
      'compactIfNeeded and compactRegion are public virtual methods; compactNow and protected summarize are inherited.',
      'Policy helpers compactPressure/regionDependencies are non-public and must NOT be called or patched.',
      'The adaptive subclass must reimplement only the pressure trigger, range selection and automatic listeners using public tokenMeter/llm/pruner/session APIs, then delegate mutation to inherited compactRegion.',
    ],
  },
}
console.log(JSON.stringify(result, null, 2))

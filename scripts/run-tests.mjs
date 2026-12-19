// Portable test discovery: Node's test runner receives explicit files on every platform.
import { readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'

const roots = process.argv.slice(2)
if (roots.length === 0) roots.push('test/policy')
const files = []
function walk(path) {
  const stat = statSync(path)
  if (stat.isDirectory()) {
    for (const entry of readdirSync(path)) walk(join(path, entry))
  } else if (/\.test\.ts$/.test(path)) {
    files.push(resolve(path))
  }
}
for (const root of roots) walk(root)
files.sort()
if (files.length === 0) {
  console.error('No test files found')
  process.exit(1)
}
const args = ['--enable-source-maps', '--import', 'tsx', '--test', ...files]
const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
if (result.error) throw result.error
process.exit(result.status ?? 1)

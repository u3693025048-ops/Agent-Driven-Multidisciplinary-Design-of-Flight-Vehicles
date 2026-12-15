/**
 * End-to-end check of the chain path: the offline chain opens MATLAB once, keeps it
 * warm across structure -> propulsion -> gnc (it is closed while the CFD runs, which is
 * the point of the idle TTL) and leaves nothing running when it returns.
 *
 *   node _chain_tool_test.mjs
 */

import { apply } from './index.js'

const tools = new Map()
const ctx = {
  tools: { register: (definition) => tools.set(definition.name, definition) },
  get(name) {
    if (name === 'webServer') return { register: () => () => {} }
    if (name === 'workingDirectory') return { defaultDirectory: process.cwd() }
    return undefined
  },
  effect: () => {},
}

apply(ctx, {})
await new Promise((resolve) => setTimeout(resolve, 500))

const fresh = process.argv.includes('--fresh')
const started = Date.now()
const result = await tools.get('mdo_engines').execute({ chain: true, fresh })
console.log(result.text)
console.log(`\nchain wall clock: ${((Date.now() - started) / 1000).toFixed(1)} s, ok ${result.ok}`)

const processes = await tools.get('mdo_processes').execute({})
console.log(`\n${processes.text}`)

/**
 * Tool-level test of the process lifecycle: register the Host half against a stub
 * context and call the tools the way the agent does.
 *
 *   node _plugin_tools_test.mjs
 */

import { apply } from './index.js'

const tools = new Map()
const routes = []
const cleanups = []
const ctx = {
  tools: { register: (definition) => tools.set(definition.name, definition) },
  get(name) {
    if (name === 'webServer') {
      return {
        register(route) {
          routes.push(route)
          return () => {}
        },
      }
    }
    if (name === 'workingDirectory') return { defaultDirectory: process.cwd() }
    return undefined
  },
  effect(fn) { cleanups.push(fn()) },
}

apply(ctx, {})
await new Promise((resolve) => setTimeout(resolve, 500))

const show = (title, value) => {
  console.log(`\n=== ${title} ===`)
  console.log(value.text ?? JSON.stringify(value, null, 2))
}

console.log(`registered tools: ${[...tools.keys()].join(', ')}`)
console.log(`panel route: ${routes.map((r) => r.path).join(', ') || 'none'}`)

show('mdo_processes (idle)', await tools.get('mdo_processes').execute({}))

const probe = await tools.get('mdo_engines').execute({})
show('mdo_engines (probe)', probe)

const oneShot = await tools.get('mdo_engines').execute({ unit: 'structure', fresh: true })
show('mdo_engines unit=structure fresh', oneShot)

show('mdo_processes after the one-shot run', await tools.get('mdo_processes').execute({}))

const closed = await tools.get('mdo_processes').execute({ close: 'all' })
show('mdo_processes close=all', closed)

// unload the plugin: the cleanup must release every tool process
for (const cleanup of cleanups) cleanup()
console.log('\nplugin disposed')

process.exitCode = 0

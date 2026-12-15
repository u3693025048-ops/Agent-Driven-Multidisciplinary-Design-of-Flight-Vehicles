import { engineLayout, probeEngines, runEngine, runRealChain, compareChains } from './lib/engines/index.js'
import { X0, CONDITIONS } from './lib/params.js'
import { evaluate } from './lib/discipline.js'

const pkgDir = process.cwd()
const layout = engineLayout({ packageDir: pkgDir })
const condition = CONDITIONS.find((c) => c.id === 'A-15km')

const only = (process.argv[2] ?? 'all').split(',')

const probes = await probeEngines(layout)
console.log('=== engine availability ===')
for (const p of probes) {
  console.log(
    (p.available ? 'OK  ' : 'MISS') + '  ' + p.id.padEnd(13) + p.tool.padEnd(10)
    + (p.available ? '' : ' missing: ' + p.missing.join(', ')),
  )
}

async function run(id, extra = {}) {
  if (only[0] !== 'all' && !only.includes(id)) return null
  const started = Date.now()
  const r = await runEngine(id, { design: X0, condition, ...extra }, layout, { fresh: process.env.FRESH === '1' })
  const ms = Date.now() - started
  console.log('\n--- ' + id + ' (' + ms + ' ms' + (r.cached ? ', cached' : '') + ') ---')
  if (!r.ok) {
    console.log('FAILED: ' + r.error)
    if (r.log) console.log(r.log.slice(-1200))
    return null
  }
  console.log(JSON.stringify(r.result, null, 2).slice(0, 1400))
  return r.result
}

const design = await run('design')
const geometry = await run('geometry')
const structure = await run('structure')
const propulsion = await run('propulsion')
const mesh = await run('mesh')
const aero = await run('aero', { iterations: Number(process.env.ITER ?? 120) })
const gnc = structure && propulsion
  ? await run('gnc', {
    upstream: { f1: structure.f1, omegaSp: structure.omegaSp, iyy: structure.iyy, mass: structure.mass, moment: propulsion.moment },
  })
  : null
const trajectory = await run('trajectory', { steps: 1200 })

const opt = only[0] === 'all' || only.includes('optimization')
  ? await run('optimization', {
    optimization: {
      x0: [0.5, 0.203, 0.3078, 3.32, 1.9, 0.075, 19.54, 4.0],
      xl: [0.4, 0.185, 0.24, 3.1, 1.62, 0.068, 12, 3],
      xu: [0.62, 0.22, 0.4, 3.44, 2.08, 0.082, 24, 5.5],
      f0: 104.6,
      df: [0, -240, 0, 0, 55, 0, 0, 0],
      g0: [0.12, -0.5, -0.9, -0.3, -0.2, -0.5],
      dg: [[0, -1.2, 0, 0, 0.2, 0, 0.3, 0], [0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, -0.5, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, -0.1, 0], [0, 0, 0, 0, 0, 0, 0, 0]],
    },
  })
  : null

if (only[0] === 'all') {
  const record = evaluate(X0, condition, {}, {})
  const units = { design, geometry, structure, mesh, aero, propulsion, gnc, trajectory }
  console.log('\n=== real chain vs calibrated chain ===')
  console.log(JSON.stringify(compareChains(units, record), null, 2))
}

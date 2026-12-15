/**
 * Probe: can SU2 solve cells away from the template design point, in parallel,
 * and what does each cost? This decides whether a 53-condition offline campaign
 * is affordable.
 */
import { engineLayout, runEngine } from '../../missile-mdo/lib/engines/index.js'
import { X0, CONDITIONS } from '../../missile-mdo/lib/params.js'

const layout = engineLayout({ packageDir: 'C:/Users/Lenovo/Desktop/SCI2/code/missile-mdo' })

const cells = [
  { mach: 0.70, alphaDeg: 2.0 },
  { mach: 1.10, alphaDeg: 4.0 },
  { mach: 1.80, alphaDeg: 2.0 },
  { mach: 1.90, alphaDeg: 5.0 },
]

const t0 = Date.now()
const out = await Promise.all(cells.map(async (c) => {
  const condition = { id: `probe-${c.mach}-${c.alphaDeg}`, altitudeKm: 6.5, mach: c.mach }
  const t = Date.now()
  const r = await runEngine('aero', {
    design: X0, condition, alphaDeg: c.alphaDeg, iterations: 150, timeoutMs: 600000,
  }, layout, { fresh: true })
  return { c, ok: r.ok, ms: Date.now() - t, err: r.error, res: r.result }
}))

for (const o of out) {
  const rr = o.res || {}
  console.log(`Ma ${o.c.mach.toFixed(2)} a ${o.c.alphaDeg.toFixed(1)}: ${o.ok ? 'ok' : 'FAIL'}`
    + ` ${(o.ms / 1000).toFixed(1)} s  CL ${rr.CL ?? '—'} CD ${rr.CD ?? '—'} CMz ${rr.CMz ?? '—'}`
    + ` it ${rr.iterations ?? '—'} res ${rr.residual ?? '—'} ${o.err ? String(o.err).slice(0, 60) : ''}`)
}
console.log(`wall clock ${((Date.now() - t0) / 1000).toFixed(1)} s for ${cells.length} cases in parallel`)

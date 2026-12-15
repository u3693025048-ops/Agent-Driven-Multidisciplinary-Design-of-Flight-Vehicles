/**
 * Recalibration sweep: extend the coefficient table's incidence band with SU2.
 *
 * The controller refuses a condition whose incidence falls outside the calibrated
 * band instead of extrapolating. That refusal is the signal that the offline artefact
 * — not the online workflow — has to change: the band is widened, SU2 is run at the new
 * incidences, and the campaign continues on the extended table.
 *
 * Writes one JSON row per (Mach, alpha) point so that a rebuild can assemble the table
 * without repeating the solves.
 */
import { writeFile, mkdir } from 'node:fs/promises'

import { runEngine, engineLayout } from '../../missile-mdo/lib/engines/index.js'
import { X0 } from '../../missile-mdo/lib/params.js'
import { conditionsAt } from '../online/recalib_points.mjs'

const layout = engineLayout({ packageDir: 'code/missile-mdo' })
const MACH = [0.9, 1.9, 3.0]
const ALPHA = [7.0, 8.5, 10.0]

async function main() {
  await mkdir('code/exp/out/recal', { recursive: true })
  const rows = []
  for (const mach of MACH) {
    for (const alpha of ALPHA) {
      const condition = conditionsAt(mach)
      const t0 = Date.now()
      const run = await runEngine('aero', {
        design: X0, condition, alphaDeg: alpha, iterations: 300, timeoutMs: 900000,
      }, layout, {})
      const ok = run.ok && Number.isFinite(run.result?.CL)
      rows.push({
        mach, alpha,
        ok,
        CL: run.result?.CL,
        CD: run.result?.CD,
        CMz: run.result?.CMz,
        seconds: (Date.now() - t0) / 1000,
        error: ok ? undefined : run.error,
      })
      console.log(`Ma ${mach}  alpha ${alpha}  ok ${ok}  CL ${run.result?.CL}  ` +
        `CD ${run.result?.CD}  CMz ${run.result?.CMz}  ${((Date.now() - t0) / 1000).toFixed(1)} s`)
    }
  }
  await writeFile('code/exp/out/recal/extended.json', JSON.stringify({ rows }, null, 2), 'utf8')
  console.log('wrote code/exp/out/recal/extended.json')
}

main()

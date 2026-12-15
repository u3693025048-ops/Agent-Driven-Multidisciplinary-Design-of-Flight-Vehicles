/**
 * Is the offline calibration still valid at the design the campaign reached?
 *
 * `outside` is raised by geometry drift of the coefficient family (fin area ratio,
 * length, fin arm), not by Mach: a design that moves away from the reference airframe
 * leaves the band the corrections were fitted on. This probe measures what that costs,
 * by solving SU2 at the campaign's final shape over the table's Mach axis and comparing
 * it with the table the campaign was using.
 *
 * The numbers decide the recalibration question on cost: k flagged conditions at 400
 * L1-equivalents each against a rebuild over six Mach stations at 400 each.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'

import { runEngine, engineLayout } from '../../missile-mdo/lib/engines/index.js'
import { X0, XSPEC, VAR_ORDER } from '../../missile-mdo/lib/params.js'
import { aeroLookup, aeroUnit, geometryOf } from '../../missile-mdo/lib/discipline.js'
import { CONDITIONS } from '../../missile-mdo/lib/params.js'
import { conditionsAt } from '../online/recalib_points.mjs'

const PKG = 'C:/Users/Lenovo/Desktop/SCI2/code/missile-mdo'
const layout = engineLayout({ packageDir: PKG })
const MACH = [0.6, 1.1, 1.9, 2.5, 3.5, 4.5]

async function finalDesign() {
  try {
    const raw = JSON.parse(await readFile('code/exp/out/e10_online.json', 'utf8'))
    const arms = raw.arms
    const arm = Array.isArray(arms)
      ? arms.find((a) => a.arm === 'C') ?? arms[0]
      : arms.C
    if (arm?.design) return { ...X0, ...arm.design }
  } catch (error) {
    console.log('could not read the campaign design:', error.message)
  }
  return { ...X0 }
}

async function main() {
  await mkdir('code/exp/out/recal', { recursive: true })
  const x = await finalDesign()
  const geo = geometryOf(x)
  const flagged = CONDITIONS.filter((c) => aeroUnit(x, geo, c, 'L1', { aeroCalls: 0 }).outside)
  console.log('design drift (Sf, ln, xf ratios):'
    + ` ${(geo.finAreaRatio).toFixed(3)} ${(x.ln / X0.ln).toFixed(3)} ${(x.xf / X0.xf).toFixed(3)}`)
  console.log(`conditions flagged by the validity gate: ${flagged.length}`)

  const rows = []
  for (const mach of MACH) {
    const table = aeroLookup(mach, 2.0)
    const t0 = Date.now()
    const run = await runEngine('aero', {
      design: x, condition: conditionsAt(mach), alphaDeg: 2.0,
      iterations: 300, timeoutMs: 900000,
    }, layout, {})
    const ok = run.ok && Number.isFinite(run.result?.CL)
    const row = {
      mach,
      ok,
      CLtable: table.CL,
      CL: run.result?.CL,
      CD: run.result?.CD,
      CDtable: table.CD,
      CMztable: table.CMz,
      CMz: run.result?.CMz,
      seconds: (Date.now() - t0) / 1000,
      error: ok ? undefined : run.error,
    }
    if (ok) {
      row.dCLpct = 100 * (row.CL - row.CLtable) / Math.abs(row.CLtable)
    }
    rows.push(row)
    console.log(`Ma ${String(mach).padEnd(4)} table CL ${table.CL.toFixed(4)}`
      + `  SU2 CL ${ok ? row.CL.toFixed(4) : '—'}  Δ ${ok ? row.dCLpct.toFixed(1) + ' %' : row.error}`
      + `  ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  }
  const good = rows.filter((r) => r.ok)
  const meanAbs = good.length
    ? good.reduce((s, r) => s + Math.abs(r.dCLpct), 0) / good.length
    : NaN
  const out = {
    design: x, geometry: geo, flagged: flagged.map((c) => c.id),
    rows, meanAbsCLDeltaPct: meanAbs,
    costPromote: 400 * flagged.length, costRebuild: 400 * MACH.length,
  }
  await writeFile('code/exp/out/recal/probe.json', JSON.stringify(out, null, 2), 'utf8')
  console.log(`\nmean |ΔCL| at the drifted shape: ${meanAbs.toFixed(1)} %`)
  console.log(`cost of promoting the ${flagged.length} flagged cases: ${out.costPromote} L1-eq`
    + `  vs rebuilding over ${MACH.length} stations: ${out.costRebuild} L1-eq`)
}

main()

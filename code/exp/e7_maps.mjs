/**
 * e7 — the coupling map at the two final designs of the equal-budget comparison.
 *
 * Arm A ends outside the declared geometry band of the coefficient table and its
 * aero unit is still at the surrogate level; arm C ends inside the band after one
 * promotion. The two maps are the evidence that the process pressure, and not the
 * constraint margin, is what differs between them.
 *
 * Output: code/exp/out/e7_maps.json
 */
import fs from 'node:fs'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { CONDITIONS } from '../missile-mdo/lib/params.js'
import { saveJson } from './lib/common.mjs'

const conditions = ['A-15km', 'I-6.5-1.8', 'I-3.0-1.8', 'I-9.0-1.4']

const arms = JSON.parse(fs.readFileSync('code/exp/out/e3_arms.json', 'utf8'))

const maps = {}
for (const arm of ['A', 'C']) {
  const runs = arms.results[arm]
  const design = runs[0].design
  const levels = runs[0].levels
  const rows = []
  for (const id of conditions) {
    const c = CONDITIONS.find((x) => x.id === id)
    const rec = evaluate(design, c, levels, {})
    rows.push({
      condition: id,
      outside: rec.units.aero.outside,
      pz: Math.max(...rec.constraints.map((k) => k.weight * k.phiZ)),
      pd: Math.max(...rec.constraints.map((k) => k.weight * k.phiD)),
      constraints: rec.constraints.map((k) => ({
        id: k.id, weight: k.weight, phiD: k.phiD, phiZ: k.phiZ,
        wd: k.weight * k.phiD, wz: k.weight * k.phiZ,
      })),
    })
  }
  maps[arm] = { design, levels, rows }
  console.log(`arm ${arm}: aero level ${levels.aero}, outside ${rows.map((r) => r.outside).join(',')},`
    + ` pz ${rows.map((r) => r.pz.toFixed(2)).join(',')}, pd ${rows.map((r) => r.pd.toFixed(2)).join(',')}`)
}

saveJson('e7_maps.json', { generatedAt: new Date().toISOString(), maps })

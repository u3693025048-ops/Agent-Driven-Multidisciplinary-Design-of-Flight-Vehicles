// M7: propellant - CEP trade-off with D held at the table calibration diameter.
// Scans grain length lg with the other variables at their optimisation values.
import fs from 'node:fs'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { X0, XSPEC, CONDITIONS } from '../missile-mdo/lib/params.js'

const condition = CONDITIONS.find((c) => c.id === 'A-15km')
const levels = {}
const rows = []
for (let lg = 1.62; lg <= 2.081; lg += 0.005) {
  const x = { ...X0, D: 0.203, lg: Number(lg.toFixed(4)) }
  const rec = evaluate(x, condition, levels, {})
  rows.push({
    lg: x.lg, propellant: rec.J, cep: rec.cep, miss: rec.miss,
    g: rec.constraints.map((c) => c.g), feasible: rec.feasible,
  })
}
fs.writeFileSync('code/exp/out/m7_scan.json', JSON.stringify({ condition: 'A-15km', rows }, null, 1))
console.log('wrote m7_scan.json', rows.length)
console.log('f range', rows[0].propellant.toFixed(2), rows[rows.length - 1].propellant.toFixed(2))
console.log('cep range', rows[0].cep.toFixed(3), rows[rows.length - 1].cep.toFixed(3))

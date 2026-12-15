/**
 * Data behind the re-plotted thrust-control block.
 *
 * The thrust history is read from the six-degree-of-freedom flight log, so the profile
 * is the one the paper actually flew. The two derived effects use the constants the model
 * carries — lateral thrust offset eT and line-of-thrust misalignment epsT — and the trim
 * sensitivity uses the same coefficient slope the trim equation (13) is built from.
 */
import { readFile, writeFile } from 'node:fs/promises'

import { slopes, geometryOf } from '../missile-mdo/lib/discipline.js'
import { atmosphere as atmos } from '../missile-mdo/lib/params.js'
import { FIXED, X0 } from '../missile-mdo/lib/params.js'

async function main() {
  const raw = await readFile('code/jsbsim/flight_log.csv', 'utf8')
  const lines = raw.trim().split('\n')
  const cols = lines[0].split(',')
  const idx = (name) => cols.indexOf(name)
  const rows = lines.slice(1).map((line) => {
    const v = line.split(',')
    return {
      t: Number(v[idx('t')]),
      h: Number(v[idx('h_m')]),
      range: Number(v[idx('range_m')]),
      mach: Number(v[idx('mach')]),
      alpha: Number(v[idx('alpha_deg')]),
      gamma: Number(v[idx('gamma_deg')]),
      q: Number(v[idx('qbar_Pa')]),
      thrust: Number(v[idx('thrust_N')]),
    }
  })

  // trim sensitivity: Cmδ·δ + T·e/(q S L) = 0  →  δ(e) = T·e/(q S L |Cmδ|)
  const geo = geometryOf(X0)
  const conditions = [
    { label: 'Ma 2.5, h 15 km', mach: 2.5, altKm: 15 },
    { label: 'Ma 4.0, h 9 km', mach: 4.0, altKm: 9 },
  ].map((c) => {
    const at = atmos(c.altKm)
    const speed = c.mach * at.a
    const q = 0.5 * at.rho * speed * speed
    const cMd = Math.abs(slopes(c.mach, 1, 1).cMd)
    const tBoost = 27000
    const curve = []
    for (let e = 0; e <= 10.0001; e += 0.5) {
      const deg = (tBoost * (e / 1000)) / (q * geo.Sref * geo.length * 0.158 * cMd) * 180 / Math.PI
      curve.push([e, deg])
    }
    return { ...c, q, cMd, curve, slope: curve[curve.length - 1][1] / 10 }
  })

  const out = {
    thrust: rows.map((r) => [r.t, r.thrust]),
    flight: rows.map((r) => ({ t: r.t, h: r.h, range: r.range, mach: r.mach, q: r.q, alpha: r.alpha, gamma: r.gamma })),
    eT: FIXED.eT,
    epsT: FIXED.epsT,
    Sref: geo.Sref,
    Lref: geo.length * 0.158,
    conditions,
  }
  await writeFile('code/exp/out/fig13_data.json', JSON.stringify(out), 'utf8')
  console.log('thrust rows', out.thrust.length, 'peak kN', (Math.max(...out.thrust.map((p) => p[1])) / 1000).toFixed(1))
  for (const c of conditions) {
    console.log(`${c.label}: q ${(c.q / 1000).toFixed(1)} kPa  |Cmδ| ${c.cMd.toFixed(3)}`
      + `  δ(10 mm) ${(c.slope * 10).toFixed(3)} deg`)
  }
  console.log(`eT ${out.eT} m, epsT ${out.epsT} rad, Sref ${out.Sref}, Lref ${out.Lref}`)
}

main()

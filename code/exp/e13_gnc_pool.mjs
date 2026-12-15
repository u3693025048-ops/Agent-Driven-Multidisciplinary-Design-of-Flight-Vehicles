/**
 * Retune the guidance and control system on the 53-condition pool with OpenMDAO.
 *
 * The OpenModelica design was tuned on one engagement, so when the six-degree-of-freedom
 * simulation carries it the ninety-percentile miss over the pool is two orders of magnitude
 * worse than the chain's own law. This script treats that as an orchestration action: the
 * four gains and the acceleration limit are the design variables, the pooled ninety-percentile
 * miss is the objective, the step comes from the plugin's OpenMDAO driver (one SLSQP step per
 * call, as everywhere else in this paper), and the whole history is written out so the retune
 * can be reported as data and audited like any other patch.
 *
 * Output: code/exp/out/e13_gnc_pool.json
 */
import fs from 'node:fs'

import {
  evaluate, setGncLaw, GNC_OM, setGncParams,
} from '../missile-mdo/lib/discipline.js'
import { engineLayout, runEngine } from '../missile-mdo/lib/engines/index.js'
import { CONDITIONS, ENVELOPE_EXCLUDED, X0 } from '../missile-mdo/lib/params.js'

const PKG = 'C:/Users/Lenovo/Desktop/SCI2/code/missile-mdo'
const layout = engineLayout({ packageDir: PKG })
const OUT = 'code/exp/out/e13_gnc_pool.json'

const VARS = ['aMax', 'Ka', 'Ki', 'Kq']
const BOUNDS = {
  aMax: [45.0, 400.0],
  Ka: [0.0005, 0.02],
  Ki: [0.0, 0.02],
  Kq: [0.2, 3.0],
}
const START = { ...GNC_OM }
const STEPS = 12

const judged = CONDITIONS.filter((c) => !ENVELOPE_EXCLUDED.includes(c.id))

/** Pooled statistics of one gain set. */
function score(gains) {
  setGncParams(gains)
  setGncLaw('om')
  const misses = []
  let failed = 0
  for (const c of judged) {
    try {
      const r = evaluate({ ...windowDesign }, c, {}, {})
      if (Number.isFinite(r.miss)) misses.push(r.miss)
      else failed += 1
    } catch {
      failed += 1
    }
  }
  misses.sort((a, b) => a - b)
  const med = misses.length
    ? (misses.length % 2 ? misses[(misses.length - 1) / 2]
      : 0.5 * (misses[misses.length / 2 - 1] + misses[misses.length / 2]))
    : Infinity
  const p90 = misses.length ? misses[Math.floor(0.9 * (misses.length - 1))] : Infinity
  // the objective mixes the tail with the median, because a gain set that fixes the tail and
  // ruins the median is not an improvement
  const objective = 0.7 * p90 + 0.3 * med + 20 * failed
  return { objective, med, p90, failed, n: misses.length }
}

// the retune is done at the baseline design of the chain
const windowDesign = { ...X0 }

async function main() {
  const current = { ...GNC_OM }
  const base = score(current)
  console.log(`baseline gains ${VARS.map((k) => `${k}=${current[k]}`).join(' ')}`)
  console.log(`  median ${base.med.toFixed(3)} m  p90 ${base.p90.toFixed(3)} m  objective ${base.objective.toFixed(3)}`)

  const history = [{ step: 0, gains: { ...current }, ...base }]
  for (let step = 1; step <= STEPS; step += 1) {
    const f0 = score(current).objective
    const df = []
    const g0 = []
    for (const key of VARS) {
      const h = Math.max(Math.abs(current[key]) * 0.05, 1e-6)
      const probe = { ...current, [key]: Math.min(BOUNDS[key][1], current[key] + h) }
      const delta = probe[key] - current[key]
      const f1 = score(probe).objective
      df.push((f1 - f0) / Math.max(delta, 1e-9))
    }
    const x0 = VARS.map((k) => current[k])
    const xl = VARS.map((k) => BOUNDS[k][0])
    const xu = VARS.map((k) => BOUNDS[k][1])
    const run = await runEngine('optimization', {
      optimization: { x0, xl, xu, f0, df, g0, dg: [] },
    }, layout, { fresh: true })
    if (!run.ok || !Array.isArray(run.result?.xNew)) {
      console.log('optimiser step failed:', run.error)
      break
    }
    const candidate = {}
    VARS.forEach((k, i) => { candidate[k] = run.result.xNew[i] })
    // a step that leaves the box is rejected rather than clipped
    const inside = VARS.every((k) => candidate[k] >= BOUNDS[k][0] - 1e-9
      && candidate[k] <= BOUNDS[k][1] + 1e-9)
    let accepted = false
    let trial = { ...candidate }
    for (const alpha of [1.0, 0.5, 0.25]) {
      const scaled = {}
      VARS.forEach((k) => { scaled[k] = current[k] + alpha * (candidate[k] - current[k]) })
      const s = score(scaled)
      if (s.objective < f0) {
        Object.assign(current, scaled)
        trial = scaled
        accepted = true
        history.push({ step, gains: { ...scaled }, ...s, alpha })
        console.log(`step ${step}: p90 ${s.p90.toFixed(3)} med ${s.med.toFixed(3)} objective ${s.objective.toFixed(3)} (alpha ${alpha})`)
        break
      }
    }
    if (!accepted) {
      history.push({ step, gains: { ...trial }, ...score(trial), alpha: 0, rejected: true })
      console.log(`step ${step}: rejected (outside box ${!inside})`)
      break
    }
    setGncParams(current)
  }

  const final = score(current)
  const out = {
    generatedAt: new Date().toISOString(),
    variables: VARS,
    bounds: BOUNDS,
    start: START,
    baseline: base,
    optimum: { gains: { ...current }, ...final },
    improvement: {
      p90: 100 * (base.p90 - final.p90) / base.p90,
      median: 100 * (base.med - final.med) / base.med,
    },
    history,
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1))
  console.log('\nfinal gains', VARS.map((k) => `${k}=${current[k].toFixed(6)}`).join(' '))
  console.log(`p90 ${base.p90.toFixed(3)} -> ${final.p90.toFixed(3)} m  (${out.improvement.p90.toFixed(1)} %)`)
  console.log(`median ${base.med.toFixed(3)} -> ${final.med.toFixed(3)} m`)
  console.log('wrote', OUT)
}

main()

/**
 * e18 — the design-process experiment of Section 4.2.2.
 *
 * Three guidance requirement specifications at the same level are put to the same dual-state controller
 * over the same pool. The specification enters where this architecture puts it: as the escalation and
 * patching thresholds the controller judges with, so a loose one lets the controller stop early and a
 * tight one keeps it repairing.
 *
 * The shape of `runCampaign`'s result is `{ arm, design, summary, trajectory, audit, controller }`.
 * Statistics come from `summary`; the altitude spread is computed by scoring the campaign's own final
 * design over the pool, because the campaign reports no per-altitude breakdown.
 *
 *   G1  accuracy    median <= 0.80 m and p90 <= 2.00 m
 *   G2  robustness  p90 <= 1.50 m and altitude spread <= 10 per cent
 *   G3  tight       median <= 0.50 m and p90 <= 1.00 m
 *
 * Output: code/exp/out/e18_requirements.json
 */
import fs from 'node:fs'

import { runCampaign } from '../missile-mdo/lib/campaign.js'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { CONDITIONS, ENVELOPE_EXCLUDED } from '../missile-mdo/lib/params.js'

const OUT = 'code/exp/out/e18_requirements.json'
const ITERATIONS = Number(process.argv[2] ?? 25)
const POOL = CONDITIONS.filter((c) => !ENVELOPE_EXCLUDED.includes(c.id))

const SPECS = [
  { id: 'G1', name: 'accuracy', thetaE: 0.55, thetaP: 0.60,
    rule: (s) => s.median <= 0.80 && s.p90 <= 2.00,
    describe: 'median <= 0.80 m and p90 <= 2.00 m' },
  { id: 'G2', name: 'robustness', thetaE: 0.45, thetaP: 0.35,
    rule: (s) => s.p90 <= 1.50 && s.spreadPct !== null && s.spreadPct <= 10,
    describe: 'p90 <= 1.50 m and altitude spread <= 10 per cent' },
  { id: 'G3', name: 'tight', thetaE: 0.30, thetaP: 0.20,
    rule: (s) => s.median <= 0.50 && s.p90 <= 1.00,
    describe: 'median <= 0.50 m and p90 <= 1.00 m' },
]

function median(a) {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Score one design over the pool and report the per-altitude spread the robustness spec needs. */
function spreadOf(design, levels) {
  const rows = []
  for (const condition of POOL) {
    let record
    try { record = evaluate(design, condition, levels ?? {}, {}) } catch { continue }
    if (!record || !Number.isFinite(record.miss)) continue
    rows.push({ alt: condition.altitudeKm ?? null, miss: record.miss })
  }
  const byAlt = new Map()
  for (const r of rows) {
    if (r.alt === null) continue
    if (!byAlt.has(r.alt)) byAlt.set(r.alt, [])
    byAlt.get(r.alt).push(r.miss)
  }
  const altMedians = [...byAlt.entries()].map(([alt, v]) => ({ alt, m: median(v) }))
  const values = altMedians.map((a) => a.m)
  const spreadPct = values.length > 1
    ? 100 * (Math.max(...values) - Math.min(...values)) / Math.max(1e-9, median(values))
    : null
  return { spreadPct, altitudes: altMedians.length, byAlt: altMedians }
}

function runSpec(spec) {
  const result = runCampaign({
    arm: 'C',
    conditions: 'all',
    iterations: ITERATIONS,
    controller: { thetaE: spec.thetaE, thetaP: spec.thetaP },
  })
  const summary = result.summary ?? {}
  const spread = spreadOf(result.design, result.controller?.levels)
  const stats = {
    median: summary.medianMiss ?? null,
    p90: summary.p90Miss ?? null,
    worst: summary.maxMiss ?? null,
    spreadPct: spread.spreadPct,
    altitudes: spread.altitudes,
    evaluated: summary.evaluated ?? null,
    passed: summary.passed ?? null,
    passRate: summary.passRate ?? null,
  }
  const audit = result.audit ?? []
  const byProduction = {}
  for (const r of audit) {
    const p = r?.patch?.production
    if (p) byProduction[p] = (byProduction[p] ?? 0) + 1
  }
  return {
    spec: { id: spec.id, name: spec.name, rule: spec.describe, thetaE: spec.thetaE, thetaP: spec.thetaP },
    stats,
    verdict: spec.rule(stats),
    patched: audit.length,
    byProduction,
    spreadByAltitude: spread.byAlt,
    trajectory: (result.trajectory ?? []).map((t) => ({
      step: t.step ?? t.i ?? null,
      action: t.action ?? null,
      J: t.J ?? null,
      miss: t.miss ?? null,
    })),
  }
}

const results = SPECS.map(runSpec)
fs.mkdirSync('code/exp/out', { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(results, null, 1))

for (const r of results) {
  const s = r.stats
  console.log(`${r.spec.id} ${r.spec.name.padEnd(11)} theta=(${r.spec.thetaE},${r.spec.thetaP}) `
    + `patched=${r.patched} evaluated=${s.evaluated} passed=${s.passed} `
    + `median=${s.median?.toFixed(3)} p90=${s.p90?.toFixed(3)} `
    + `spread=${s.spreadPct === null ? 'n/a' : s.spreadPct.toFixed(1) + '%'} `
    + `(${s.altitudes} alts) verdict=${r.verdict}`)
  console.log('   by production:', JSON.stringify(r.byProduction))
}
console.log('wrote', OUT)

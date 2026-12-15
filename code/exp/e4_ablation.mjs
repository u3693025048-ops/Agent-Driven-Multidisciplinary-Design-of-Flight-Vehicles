/**
 * e4 — ablation of the orchestration mechanisms (Section 4.3).
 *
 * Six variants remove one mechanism each from the proposed arm C and are run at
 * the same budget, the same seeds and the same condition set. D0 removes the
 * controller altogether and is arm A; D4 is arm D of the comparison. The
 * remaining variants are produced by deleting one method from the resident
 * controller, so the disciplinary plugins and the campaign loop are untouched:
 *
 *   D1  shared state bus        a patch must rewrite the calling sequence, so its
 *                               closure grows by the call sites of the unit and its
 *                               migration term is charged per rewritten site
 *   D2  arbitration rule        competing proposals are applied in requirement
 *                               order rather than by weighted pressure
 *   D3  independent verification the audit record is written but never checked
 *   D5  skill grammar           the |Vπ| ≤ 3 bound and the production/unit
 *                               compatibility test are dropped, so a repair may
 *                               rewrite a subgraph of up to five units
 *
 * Output: code/exp/out/e4_ablation.json
 */
import fs from 'node:fs'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { runCampaign } from '../missile-mdo/lib/campaign.js'
import { Orchestrator, RELATIONS } from '../missile-mdo/lib/controller.js'
import {
  X0, XSPEC, CONDITIONS, ENVELOPE_EXCLUDED, CONTROL,
} from '../missile-mdo/lib/params.js'
import { saveJson, seededStart, median, mean, stdev, wilcoxonSignedRank, quantile } from './lib/common.mjs'

const VARIANTS = ['C', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5']
const SEEDS = Number(process.argv[2] ?? 10)
const BUDGET = Number(process.argv[3] ?? 12000)
const ITERATIONS = Number(process.argv[4] ?? 600)
const only = process.argv[5] ? process.argv[5].split(',') : VARIANTS

const REFERENCE_LEVELS = Object.freeze({
  design: 'L0', structure: 'L2', geometry: 'L0', mesh: 'L2', aero: 'L2',
  propulsion: 'L1', trajectory: 'L2', gnc: 'L2', optimization: 'L1',
})

/** Call sites of a unit: how many relations a point-to-point wiring must edit. */
function callSites(unit) {
  return RELATIONS.filter((r) => r.from === unit || r.to === unit).length
}

/* ------------------------------------------------------------------ */
/* the six deletions                                                   */
/* ------------------------------------------------------------------ */

const proto = Orchestrator.prototype
const original = {
  propose: proto.propose,
  price: proto.price,
  buildPatch: proto.buildPatch,
  admissible: proto.admissible,
  verify: proto.verify,
}

function restore() {
  proto.propose = original.propose
  proto.price = original.price
  proto.buildPatch = original.buildPatch
  proto.admissible = original.admissible
  proto.verify = original.verify
}

function installD1() {
  // A point-to-point wiring has no bus: a patch has to rewrite every relation the
  // unit participates in, so the patch grows to its closure and the migration
  // term is charged per rewritten call site instead of once.
  proto.price = function price(candidate) {
    const base = original.price.call(this, candidate)
    const sites = Math.max(1, callSites(candidate.unit) + (candidate.other ? callSites(candidate.other) : 0))
    return {
      ...base,
      migrateCost: base.migrateCost * sites,
      total: base.switchCost + base.migrateCost * sites + base.recompute,
      callSites: sites,
    }
  }
  proto.buildPatch = function buildPatch(candidate) {
    const built = original.buildPatch.call(this, candidate)
    if (!built.ok) return built
    const closure = new Set(built.patch.V)
    for (const id of built.patch.V) {
      for (const r of RELATIONS) {
        if (r.from === id) closure.add(r.to)
        if (r.to === id) closure.add(r.from)
      }
    }
    built.patch.V = [...closure]
    return built
  }
}

function installD2() {
  // No arbitration: proposals are applied in the order the requirement table
  // lists them, not in the order of weighted pressure.
  proto.propose = function propose() {
    const candidates = original.propose.call(this)
    return candidates.slice().sort((a, b) => {
      const ai = Number(String(a.constraint).slice(1))
      const bi = Number(String(b.constraint).slice(1))
      return ai - bi
    })
  }
}

function installD3() {
  proto.verify = function verify() { return [] }
}

function installD5() {
  // No grammar: neither the minimality bound of Eq. (8) nor the production/unit
  // compatibility is checked, and a repair may rewrite up to five units.
  proto.admissible = function admissible(candidate) {
    if (!candidate.unit) return { ok: false, reason: 'no unit' }
    return { ok: true }
  }
  proto.buildPatch = function buildPatch(candidate) {
    const built = original.buildPatch.call(this, candidate)
    if (!built.ok) return built
    const extra = RELATIONS
      .filter((r) => r.from === candidate.unit || r.to === candidate.unit)
      .map((r) => (r.from === candidate.unit ? r.to : r.from))
      .filter((id) => !built.patch.V.includes(id) && id !== 'optimization')
    built.patch.V = [...built.patch.V, ...extra].slice(0, 5)
    return built
  }
}

function install(variant) {
  restore()
  if (variant === 'D1') installD1()
  if (variant === 'D2') installD2()
  if (variant === 'D3') installD3()
  if (variant === 'D5') installD5()
}

/* ------------------------------------------------------------------ */
/* measurement                                                         */
/* ------------------------------------------------------------------ */

function evaluateDesign(design, levels) {
  let judged = 0
  let passed = 0
  let outside = 0
  const misses = []
  for (const c of CONDITIONS) {
    if (ENVELOPE_EXCLUDED.includes(c.id)) continue
    judged++
    const rec = evaluate(design, c, levels, {})
    if (rec.feasible) passed++
    if (rec.units.aero.outside) outside++
    misses.push(rec.miss)
  }
  const s = misses.slice().sort((a, b) => a - b)
  return { passRate: passed / judged, passed, judged, medianMiss: median(s), p90Miss: quantile(s, 0.9), outside }
}

const results = {}
for (const variant of only) {
  results[variant] = []
  const arm = variant === 'D0' ? 'A' : variant === 'D4' ? 'D' : 'C'
  const variantTag = variant === 'C' ? null : variant === 'D4' ? null : variant
  for (let seed = 1; seed <= SEEDS; seed++) {
    install(variantTag)
    const start = seededStart(X0, XSPEC, seed, 0.015)
    const t0 = Date.now()
    let run
    try {
      run = runCampaign({
        arm, budget: BUDGET, iterations: ITERATIONS,
        controller: { budget: BUDGET }, design: start,
      })
    } finally {
      restore()
    }
    const own = evaluateDesign(run.design, run.controller.levels)
    const ref = evaluateDesign(run.design, REFERENCE_LEVELS)
    const patchSizes = run.audit.map((a) => a.patch?.V?.length ?? 0)
    const flagged = run.audit.reduce((s, a) => s + (a.verification?.length ?? 0), 0)
    const records = run.audit.length
    results[variant].push({
      seed,
      iterations: run.iterations,
      budget: run.summary.budget,
      passRate: own.passRate,
      medianMiss: own.medianMiss,
      refPassRate: ref.passRate,
      refMedianMiss: ref.medianMiss,
      outsideAtOwnLevel: own.outside,
      reconfigurations: run.summary.reconfigurations,
      l2Promotions: run.summary.l2Promotions,
      auditRecords: records,
      auditFlagged: flagged,
      recordCoverage: run.iterations ? records / run.iterations : 0,
      meanPatchSize: patchSizes.length ? mean(patchSizes) : 0,
      patchSizeSd: patchSizes.length ? stdev(patchSizes) : 0,
      budgetPerReconfiguration: run.summary.reconfigurations
        ? run.summary.budget / run.summary.reconfigurations : 0,
      rejectedProposals: run.audit.reduce((s, a) => s + (/rejected|already at|exceeds/.test(a.decision?.reason ?? '') ? 1 : 0), 0),
      wallSeconds: (Date.now() - t0) / 1000,
      design: run.design,
      actionCounts: run.trajectory.reduce((acc, t) => {
        acc[t.action] = (acc[t.action] ?? 0) + 1
        return acc
      }, {}),
      patchFamilies: run.audit.reduce((acc, a) => {
        const key = a.patch ? `${a.patch.production}` : 'none'
        acc[key] = (acc[key] ?? 0) + 1
        return acc
      }, {}),
      trajectory: run.trajectory.map((t) => ({ i: t.i, budget: t.budget, J: t.J, violation: t.violation, miss: t.miss, action: t.action })),
    })
    const r = results[variant][seed - 1]
    console.log(`${variant} seed ${seed}: ${r.iterations} it, own ${(100 * r.passRate).toFixed(1)}%,`
      + ` ref ${(100 * r.refPassRate).toFixed(1)}%/${r.refMedianMiss.toFixed(3)} m, patches ${r.reconfigurations},`
      + ` size ${r.meanPatchSize.toFixed(2)}, records ${r.auditRecords}, flagged ${r.auditFlagged}, ${r.wallSeconds.toFixed(1)} s`)
  }
}

const aggregate = {}
for (const [variant, runs] of Object.entries(results)) {
  const col = (k) => runs.map((r) => r[k])
  aggregate[variant] = {
    n: runs.length,
    passRate: mean(col('passRate')),
    passRateSd: stdev(col('passRate')),
    medianMiss: median(col('medianMiss')),
    refPassRate: mean(col('refPassRate')),
    refMedianMiss: median(col('refMedianMiss')),
    outsideAtOwnLevel: mean(col('outsideAtOwnLevel')),
    reconfigurations: mean(col('reconfigurations')),
    l2Promotions: mean(col('l2Promotions')),
    auditRecords: mean(col('auditRecords')),
    auditFlagged: mean(col('auditFlagged')),
    recordCoverage: mean(col('recordCoverage')),
    meanPatchSize: mean(col('meanPatchSize')),
    budgetPerReconfiguration: mean(col('budgetPerReconfiguration').filter((v) => v > 0)),
    rejectedProposals: mean(col('rejectedProposals')),
    iterations: mean(col('iterations')),
    wallSeconds: mean(col('wallSeconds')),
    actionCounts: runs.reduce((acc, r) => {
      for (const [k, v] of Object.entries(r.actionCounts)) acc[k] = (acc[k] ?? 0) + v
      return acc
    }, {}),
    patchFamilies: runs.reduce((acc, r) => {
      for (const [k, v] of Object.entries(r.patchFamilies)) acc[k] = (acc[k] ?? 0) + v
      return acc
    }, {}),
  }
}

const paired = {}
if (results.C) {
  for (const variant of Object.keys(results)) {
    if (variant === 'C') continue
    paired[`C_vs_${variant}`] = {
      passRate: wilcoxonSignedRank(results.C.map((r) => r.passRate), results[variant].map((r) => r.passRate)),
      medianMiss: wilcoxonSignedRank(results.C.map((r) => r.medianMiss), results[variant].map((r) => r.medianMiss)),
      budgetPerReconfiguration: wilcoxonSignedRank(
        results.C.map((r) => r.budgetPerReconfiguration), results[variant].map((r) => r.budgetPerReconfiguration),
      ),
      meanPatchSize: wilcoxonSignedRank(
        results.C.map((r) => r.meanPatchSize), results[variant].map((r) => r.meanPatchSize),
      ),
    }
  }
}

saveJson('e4_ablation.json', {
  generatedAt: new Date().toISOString(), budget: BUDGET, seeds: SEEDS, aggregate, paired, results,
})

console.log('')
console.log('var  own%   ref%  refMiss  outside  patch  size  budget/patch  records  flagged  rejected')
for (const [v, a] of Object.entries(aggregate)) {
  console.log(`${v.padEnd(4)} ${(100 * a.passRate).toFixed(1).padStart(5)} ${(100 * a.refPassRate).toFixed(1).padStart(5)}`
    + ` ${a.refMedianMiss.toFixed(3).padStart(7)} ${a.outsideAtOwnLevel.toFixed(1).padStart(8)}`
    + ` ${a.reconfigurations.toFixed(1).padStart(6)} ${a.meanPatchSize.toFixed(2).padStart(5)}`
    + ` ${a.budgetPerReconfiguration.toFixed(0).padStart(12)} ${a.auditRecords.toFixed(0).padStart(8)}`
    + ` ${a.auditFlagged.toFixed(1).padStart(8)} ${a.rejectedProposals.toFixed(1).padStart(9)}`)
}
for (const [k, v] of Object.entries(paired)) {
  console.log(`${k}: pass p=${v.passRate.p?.toFixed(3)}  patchsize p=${v.meanPatchSize.p?.toFixed(3)}`)
}

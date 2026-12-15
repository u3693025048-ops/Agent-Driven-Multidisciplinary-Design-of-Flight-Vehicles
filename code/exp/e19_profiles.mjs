/**
 * e19 — the orchestration-profile sweep of Section 4.2.2.
 *
 * The same controller, the same pool and the same cost model are put to a set of specifications that differ
 * only in how the requirement enters the criterion (θe, θp) and in how much topology repair is allowed
 * (patchBudget). Each profile is run in its own process, because a retune patch mutates module-level
 * guidance parameters and one profile must not colour the next.
 *
 *   node code/exp/e19_profiles.mjs P2        # one profile, JSON on stdout
 *   node code/exp/e19_profiles.mjs --list
 */
import { runCampaign } from '../missile-mdo/lib/campaign.js'
import { evaluate } from '../missile-mdo/lib/discipline.js'
import { CONDITIONS, ENVELOPE_EXCLUDED } from '../missile-mdo/lib/params.js'

const POOL = CONDITIONS.filter((c) => !ENVELOPE_EXCLUDED.includes(c.id))

/**
 * The profile set. `thetaE` is how readily the controller escalates, `thetaP` how readily it patches, so the
 * pair is what turns one requirement into a different decision footprint.
 */
export const PROFILES = {
  P0: { name: 'loose', thetaE: 0.90, thetaP: 0.90, patchBudget: 6,
    rule: 'no requirement: thresholds above every pressure the pool reaches' },
  P1: { name: 'accuracy', thetaE: 0.55, thetaP: 0.60, patchBudget: 6,
    rule: 'median <= 0.80 m and p90 <= 2.00 m',
    test: (s) => s.median <= 0.80 && s.p90 <= 2.00 },
  P2: { name: 'robustness', thetaE: 0.45, thetaP: 0.35, patchBudget: 6,
    rule: 'p90 <= 1.50 m and altitude spread <= 10 per cent',
    test: (s) => s.p90 <= 1.50 && s.spreadPct !== null && s.spreadPct <= 10 },
  P3: { name: 'tight', thetaE: 0.30, thetaP: 0.20, patchBudget: 6,
    rule: 'median <= 0.50 m and p90 <= 1.00 m',
    test: (s) => s.median <= 0.50 && s.p90 <= 1.00 },
  P4: { name: 'patch-first', thetaE: 0.95, thetaP: 0.05, patchBudget: 6,
    rule: 'patching is cheap to trigger, escalation is not: the topology does the work' },
  P5: { name: 'fidelity-first', thetaE: 0.05, thetaP: 0.95, patchBudget: 2,
    rule: 'promotion is cheap to trigger, patching is not: the fidelity ladder does the work' },
  P6: { name: 'budget-bound', thetaE: 0.40, thetaP: 0.30, patchBudget: 1,
    rule: 'median <= 0.80 m with one patch allowed: repair once, then escalate' },
}

function median(a) {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function spreadOf(design, levels) {
  const rows = []
  for (const c of POOL) {
    let r
    try { r = evaluate(design, c, levels ?? {}, {}) } catch { continue }
    if (r && Number.isFinite(r.miss)) rows.push({ alt: c.altitudeKm ?? null, miss: r.miss })
  }
  const byAlt = new Map()
  for (const r of rows) {
    if (r.alt === null) continue
    if (!byAlt.has(r.alt)) byAlt.set(r.alt, [])
    byAlt.get(r.alt).push(r.miss)
  }
  const meds = [...byAlt.entries()].map(([alt, v]) => ({ alt, m: median(v) }))
  const vals = meds.map((a) => a.m)
  return {
    spreadPct: vals.length > 1 ? 100 * (Math.max(...vals) - Math.min(...vals)) / Math.max(1e-9, median(vals)) : null,
    byAlt: meds,
  }
}

const args = process.argv.slice(2)
if (args[0] === '--list') {
  for (const [id, p] of Object.entries(PROFILES)) console.log(id, p.name, p.rule)
  process.exit(0)
}
function opt(name, fallback = null) {
  const i = args.indexOf('--' + name)
  return i >= 0 ? args[i + 1] : fallback
}

const id = args[0] ?? 'P1'
const profile = PROFILES[id] ?? PROFILES.P1
if (!PROFILES[id]) throw new Error('unknown profile ' + id)

const pool = opt('pool', 'all')
const levelsArg = opt('levels', '')
const levelOverride = {}
if (levelsArg) {
  for (const part of levelsArg.split(',')) {
    const [k, v] = part.split('=')
    if (k === 'all') {
      for (const id of ['design', 'structure', 'geometry', 'aero', 'propulsion', 'trajectory', 'gnc', 'optimization']) {
        levelOverride[id] = v
      }
    } else levelOverride[k] = v
  }
}
const startKind = opt('start', 'nominal')
const startDesign = startKind === 'perturbed'
  ? { Sf: 0.29, ln: 0.50, xf: 3.30, D: 0.207, lg: 1.85, dt: 0.076, wc: 17.0, kg: 4.2 }
  : undefined

const result = runCampaign({
  arm: 'C',
  conditions: pool,
  iterations: Number(opt('iterations', 25)),
  design: startDesign,
  controller: {
    thetaE: Number(opt('thetae', profile.thetaE)),
    thetaP: Number(opt('thetap', profile.thetaP)),
    patchBudget: Number(opt('patchbudget', profile.patchBudget)),
    ...(Object.keys(levelOverride).length ? { levels: levelOverride } : {}),
  },
})
const s = result.summary ?? {}
const spread = spreadOf(result.design, result.controller?.levels)

const byProduction = {}
for (const r of result.audit ?? []) {
  const p = r?.patch?.production ?? 'unknown'
  byProduction[p] = (byProduction[p] ?? 0) + 1
}
const actions = {}
for (const t of result.trajectory ?? []) actions[t.action] = (actions[t.action] ?? 0) + 1

const stats = {
  median: s.medianMiss ?? null,
  p90: s.p90Miss ?? null,
  worst: s.maxMiss ?? null,
  spreadPct: spread.spreadPct,
  passRate: s.passRate ?? null,
  evaluated: s.evaluated ?? null,
  passed: s.passed ?? null,
}
const out = {
  id,
  name: profile.name + (pool === 'all' ? '' : ':' + pool) + (startKind === 'nominal' ? '' : ':' + startKind)
    + (levelsArg ? ':' + levelsArg : ''),
  rule: profile.rule,
  thetaE: profile.thetaE,
  thetaP: profile.thetaP,
  patchBudget: profile.patchBudget,
  verdict: profile.test ? profile.test(stats) : null,
  stats,
  actions,
  patches: (result.audit ?? []).length,
  byProduction,
  budgetSpent: result.controller?.budgetSpent ?? null,
  iterations: result.iterations ?? null,
  levels: result.controller?.levels ?? null,
  trajectory: (result.trajectory ?? []).map((t) => ({ i: t.i, action: t.action, pd: t.pd, pz: t.pz,
    miss: t.miss, patches: t.patches, sigma: t.sigma })),
  spreadByAltitude: spread.byAlt,
}
console.log(JSON.stringify(out))

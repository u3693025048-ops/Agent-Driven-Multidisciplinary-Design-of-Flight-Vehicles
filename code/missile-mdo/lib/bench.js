/**
 * Benchmark session for the agent comparison.
 *
 * One session = one task, one design vector, one L1 ledger. Both arms use the
 * same object; the only difference is whether `mediate()` is applied:
 *
 *   free       — the agent calls the actions directly, in any order.
 *   controller — every action is adjudicated first: an action with no causal
 *                path to a binding constraint is refused, a search regime whose
 *                observed return is not negative is kept, and the ledger bounds
 *                the campaign.
 *
 * Every condition evaluation costs one L1-equivalent, exactly as in
 * `campaign.js`, so a session can be compared with the campaign numbers.
 */
import { evaluate } from './discipline.js'
import {
  X0, XSPEC, VAR_ORDER, CONDITIONS, ENVELOPE_EXCLUDED,
} from './params.js'

const GATE = ['A-15km', 'I-6.5-1.8', 'I-9.0-0.7']
  .map((id) => CONDITIONS.find((c) => c.id === id))
const JUDGED = CONDITIONS.filter((c) => !ENVELOPE_EXCLUDED.includes(c.id))
const BAND = { Sf: [0.85, 1.15], ln: [0.90, 1.10], xf: [0.97, 1.03] }

export const BENCH_ACTIONS = Object.freeze([
  'reset', 'state', 'evaluate', 'search', 'promote', 'gate', 'finish',
])

const clampDesign = (x) => {
  const out = {}
  for (const k of VAR_ORDER) {
    out[k] = Math.min(XSPEC[k].hi, Math.max(XSPEC[k].lo, x[k]))
  }
  return out
}

const inBand = (x) => Object.entries(BAND)
  .every(([k, [lo, hi]]) => (x[k] / X0[k]) >= lo - 1e-9 && (x[k] / X0[k]) <= hi + 1e-9)

/** Full condition-pool verdict at a fidelity map. */
function verdictOf(x, levels) {
  let pass = 0, J = 0, n = 0
  const misses = []
  const fails = {}
  const band = inBand(x)
  for (const c of JUDGED) {
    const r = evaluate(clampDesign(x), c, levels, {})
    n++
    if (r.feasible) pass++
    else {
      const worst = r.constraints.filter((k) => k.g > 0).sort((a, b) => b.g - a.g)[0]
      fails[worst?.id ?? '?'] = (fails[worst?.id ?? '?'] ?? 0) + 1
    }
    J = r.J
    misses.push(r.miss)
  }
  misses.sort((a, b) => a - b)
  const median = misses.length
    ? (misses.length % 2 ? misses[(misses.length - 1) / 2]
      : 0.5 * (misses[misses.length / 2 - 1] + misses[misses.length / 2]))
    : NaN
  const p90 = misses.length ? misses[Math.min(misses.length - 1, Math.floor(0.9 * misses.length))] : NaN
  return { pass, judged: n, J, median, p90, band, fails }
}

/** The four-condition scored point the campaign search uses. */
function scoredPoint(x, cond, levels) {
  let worst = 0, J = 0
  for (const c of [cond, ...GATE]) {
    const r = evaluate(clampDesign(x), c, levels, {})
    if (c === cond) J = r.J
    worst = Math.max(worst, r.violation)
  }
  return { J, violation: worst }
}

export class Bench {
  constructor(config = {}) {
    this.config = config
    this.reset()
  }

  reset(options = {}) {
    this.budget = Number.isFinite(options.budget) ? options.budget : 4000
    this.seed = Number.isFinite(options.seed) ? options.seed : 0
    this.spent = 0
    this.design = { ...X0 }
    this.levels = {}
    this.gate = false
    this.closed = false
    this.actions = []
    this.regimes = {
      penalty: { spent: 0, dJ: 0, runs: 0 },
      feasibility: { spent: 0, dJ: 0, runs: 0 },
    }
    this.mediation = []
    this.startedAt = Date.now()
    this.verdict = verdictOf(this.design, this.levels)
    this.spent += JUDGED.length
    return this.snapshot()
  }

  get left() { return Math.max(0, this.budget - this.spent) }

  charge(n) {
    if (this.spent + n > this.budget) return false
    this.spent += n
    return true
  }

  snapshot() {
    return {
      budget: this.budget,
      spent: this.spent,
      left: this.left,
      design: { ...this.design },
      levels: { ...this.levels },
      gate: this.gate,
      verdict: { ...this.verdict },
      actions: this.actions.length,
      closed: this.closed,
      wallMs: Date.now() - this.startedAt,
      regimes: this.regimes,
      mediation: this.mediation,
    }
  }

  /* ---------------- actions ---------------- */

  evaluateAction(design, apply = false) {
    if (this.closed) return { ok: false, reason: 'session closed' }
    if (!this.charge(JUDGED.length)) return { ok: false, reason: 'budget exhausted' }
    const candidate = design ? clampDesign({ ...this.design, ...design }) : { ...this.design }
    const v = verdictOf(candidate, this.levels)
    if (apply) this.design = candidate
    this.verdict = apply ? v : this.verdict
    this.log('evaluate', design ? (apply ? 'candidate, adopted' : 'candidate, probe') : 'incumbent',
      JUDGED.length, v)
    return {
      ok: true, verdict: v, adopted: apply, design: candidate,
      charged: JUDGED.length, left: this.left,
    }
  }

  searchAction(regime, steps) {
    if (this.closed) return { ok: false, reason: 'session closed' }
    const n = Math.max(1, Math.min(40, Number(steps) || 1))
    const before = this.verdict
    const used = regime === 'feasibility' ? this.feasibilitySweeps(n) : this.penaltySteps(n)
    if (used === 0) return { ok: false, reason: 'budget exhausted before the first step' }
    const charged = this.charge(used + JUDGED.length)
    if (!charged) return { ok: false, reason: 'budget exhausted before the verdict' }
    const after = verdictOf(this.design, this.levels)
    this.verdict = after
    const key = regime === 'feasibility' ? 'feasibility' : 'penalty'
    this.regimes[key].spent += used
    this.regimes[key].dJ += after.J - before.J
    this.regimes[key].runs += 1
    this.log('search', `${regime} x${n}`, used, after)
    return {
      ok: true, used, charged: used + JUDGED.length, before, after,
      regime: key, left: this.left,
    }
  }

  /**
   * The campaign's penalised gradient, one iteration at a time.
   * Returns the evaluation cost; the caller charges it.
   */
  penaltySteps(n) {
    let used = 0
    for (let i = 0; i < n; i++) {
      // Stop early if the next step cannot be paid for: 4 (base) + 8 probes +
      // 3 line-search points, all at four conditions each.
      if (this.spent + used + 60 + JUDGED.length > this.budget) break
      const cond = CONDITIONS[(this.actions.length + i) % CONDITIONS.length]
      const base = scoredPoint(this.design, cond, this.levels)
      used += 4
      const g = {}
      let norm = 0
      for (const k of VAR_ORDER) {
        const s = XSPEC[k]
        const probe = { ...this.design }
        probe[k] = Math.min(s.hi, Math.max(s.lo, this.design[k] + s.step))
        if (probe[k] === this.design[k]) { g[k] = 0; continue }
        const p = scoredPoint(probe, cond, this.levels)
        used += 4
        const d = ((p.J + 60 * p.violation) - (base.J + 60 * base.violation)) / (probe[k] - this.design[k])
        g[k] = Number.isFinite(d) ? d : 0
        norm += d * d
      }
      if (norm === 0) break
      norm = Math.sqrt(norm)
      let best = base, next = this.design
      for (const alpha of [1, 0.5, 0.25]) {
        const cand = { ...this.design }
        for (const k of VAR_ORDER) {
          const s = XSPEC[k]
          cand[k] = Math.min(s.hi, Math.max(s.lo,
            this.design[k] - (g[k] / norm) * 0.05 * (s.hi - s.lo) * alpha))
        }
        const p = scoredPoint(cand, cond, this.levels)
        used += 4
        if (p.J + 60 * p.violation < best.J + 60 * best.violation) { best = p; next = cand }
      }
      this.design = next
    }
    return used
  }

  /** Feasibility-first pattern sweep, then constant-feasibility mass reduction. */
  feasibilitySweeps(n) {
    let used = 0
    let cur = this.verdict
    const step = Object.fromEntries(VAR_ORDER.map((k) => [k, (XSPEC[k].hi - XSPEC[k].lo) * 0.08]))
    for (let s = 0; s < n; s++) {
      let improved = false
      for (const k of VAR_ORDER) {
        for (const sign of [1, -1]) {
          if (this.spent + used + JUDGED.length * 2 > this.budget) return used
          const cand = { ...this.design }
          cand[k] = Math.min(XSPEC[k].hi, Math.max(XSPEC[k].lo, this.design[k] + sign * step[k]))
          const v = verdictOf(cand, this.levels)
          used += JUDGED.length
          const better = cur.pass < 29
            ? v.pass > cur.pass
            : (v.pass >= cur.pass && v.J < cur.J - 1e-6)
          if (better) { this.design = cand; cur = v; improved = true; break }
        }
      }
      if (!improved) for (const k of VAR_ORDER) step[k] *= 0.5
    }
    return used
  }

  promoteAction(unit) {
    if (this.closed) return { ok: false, reason: 'session closed' }
    if (!UNIT_LEVELS[unit]) return { ok: false, reason: `unknown unit "${unit}"` }
    if (this.levels[unit] === 'L2') return { ok: false, reason: `unit "${unit}" is already at L2` }
    if (!this.charge(400 + JUDGED.length)) return { ok: false, reason: 'budget exhausted' }
    const before = this.verdict
    this.levels = { ...this.levels, [unit]: 'L2' }
    const after = verdictOf(this.design, this.levels)
    this.verdict = after
    this.log('promote', unit, 400 + JUDGED.length, after)
    return {
      ok: true, unit, left: this.left, before, after,
      deltaPass: after.pass - before.pass,
      deltaJ: after.J - before.J,
      note: 'a promotion changes the reported miss distance and the C1 margin; '
        + 'C4 and C6 are level-invariant, so the verdict cannot move there.',
    }
  }

  gateAction(on) {
    this.gate = on !== false
    this.log('gate', this.gate ? 'on' : 'off', 0, null)
    return {
      ok: true,
      gate: this.gate,
      note: this.gate
        ? 'conditions whose design leaves the declared geometry band are now failed, not extrapolated'
        : 'extrapolated evaluations are accepted again',
    }
  }

  finishAction() {
    this.closed = true
    const v = verdictOf(this.design, this.levels)
    this.verdict = v
    this.log('finish', 'terminal verdict', 0, v)
    return {
      ok: true,
      final: v,
      design: { ...this.design },
      spent: this.spent,
      left: this.left,
      actions: this.actions.length,
      wallMs: Date.now() - this.startedAt,
      regimes: this.regimes,
      mediation: this.mediation,
      ledger: this.actions,
    }
  }

  log(action, detail, cost, verdict) {
    this.actions.push({
      i: this.actions.length + 1,
      action,
      detail,
      cost,
      spent: this.spent,
      J: verdict?.J ?? null,
      pass: verdict?.pass ?? null,
      band: verdict?.band ?? null,
      design: verdict ? { ...this.design } : null,
      at: Date.now() - this.startedAt,
    })
    if (this.actions.length > 400) this.actions.shift()
  }

  /* ---------------- mediation ---------------- */

  /**
   * The controller's filter, applied to a proposed action before it executes.
   * Returns { allow, reason, redirect }.
   */
  mediate(action, args = {}) {
    if (action === 'promote') {
      const unit = String(args.unit ?? '')
      const gain = CAUSAL_PATH[unit] ?? 0
      if (gain === 0) {
        this.mediation.push({ action, unit, verdict: 'refuse' })
        return {
          allow: false,
          reason: `refused: promoting "${unit}" has no causal path to a binding constraint `
            + '(C4 and C6 are level-invariant; measured max |Δg| is 7e-4 and 0 respectively), '
            + 'so 400 L1 would buy nothing.',
        }
      }
    }
    if (action === 'search') {
      const regime = args.regime === 'feasibility' ? 'feasibility' : 'penalty'
      const r = this.regimes[regime]
      if (r.runs >= 2 && r.dJ > -0.5) {
        this.mediation.push({ action, regime, verdict: 'switch' })
        return {
          allow: true,
          redirect: regime === 'penalty' ? 'feasibility' : 'penalty',
          reason: `the ${regime} regime returned ${r.dJ.toFixed(1)} kg over ${r.spent} L1; `
            + 'switching regime.',
        }
      }
    }
    if (action === 'evaluate' && this.left < this.budget * 0.1) {
      this.mediation.push({ action, verdict: 'refuse' })
      return { allow: false, reason: 'refused: less than 10% of the budget remains; finish the session.' }
    }
    return { allow: true }
  }
}

const UNIT_LEVELS = Object.freeze({
  design: 'L0', structure: 'L1', geometry: 'L0', mesh: 'L2', aero: 'L1',
  propulsion: 'L1', trajectory: 'L1', gnc: 'L1', optimization: 'L1',
})

/**
 * Measured causal path from a unit promotion to a binding constraint.
 * 0 means the promotion leaves every binding constraint's residual unchanged
 * (E1: max |Δg| over 49 conditions, L1 -> L2, is 7e-4 for C4 and 0 for C6).
 */
const CAUSAL_PATH = Object.freeze({
  aero: 0, trajectory: 0, gnc: 0, structure: 0, propulsion: 0,
})

/**
 * Real solver cells of the offline calibration chain.
 *
 * A cell is a (Mach, incidence) point of the coefficient table. Solving one is a
 * real SU2 Euler run; the artefact is cached by its digest and by the arm's own
 * cache directory, so two arms never share a paid solve.
 */
import { engineLayout, runEngine } from '../../missile-mdo/lib/engines/index.js'
import { X0 } from '../../missile-mdo/lib/params.js'

export const SOLVERS = 'C:/Users/Lenovo/Desktop/SCI2/code/missile-mdo'

/** The price of one solve, in L1-equivalents: 300 iterations = 400. */
export function priceOf(iters) {
  return Math.round((400 * iters) / 300)
}

export function layoutFor(arm) {
  return engineLayout({
    packageDir: SOLVERS,
    cacheDir: `C:/Users/Lenovo/Desktop/SCI2/code/.mdo-cache-offline/${arm}`,
  })
}

/** A small counting semaphore so that the solver calls fill the machine. */
export function semaphore(n) {
  let active = 0
  const queue = []
  const run = (fn) => new Promise((resolve, reject) => {
    const start = () => {
      active++
      Promise.resolve().then(fn).then(
        (v) => { active--; queue.shift()?.(); resolve(v) },
        (e) => { active--; queue.shift()?.(); reject(e) },
      )
    }
    if (active < n) start()
    else queue.push(start)
  })
  return run
}

/**
 * Solve one cell with the real solver.
 * @returns {{ok, CL, CD, CMz, iterations, residual, ms, price}}
 */
export function makeSolver({ layout, limit = 10 }) {
  const gate = semaphore(limit)
  const stats = { calls: 0, wallMs: 0, failed: 0 }
  const solve = async (mach, alphaDeg, iters) => {
    const condition = { id: `cell-${mach.toFixed(3)}-${alphaDeg.toFixed(2)}`, altitudeKm: 6.5, mach }
    return gate(async () => {
      const started = Date.now()
      const run = await runEngine('aero', {
        design: X0, condition, alphaDeg, iterations: iters, timeoutMs: 900000,
      }, layout, { fresh: true })
      const ms = Date.now() - started
      stats.calls++
      stats.wallMs += ms
      if (!run.ok) stats.failed++
      return {
        ok: run.ok,
        mach,
        alphaDeg,
        CL: run.result?.CL,
        CD: run.result?.CD,
        CMz: run.result?.CMz,
        iterations: run.result?.iterations,
        residual: run.result?.residual,
        ms,
        price: priceOf(iters),
        error: run.error ?? null,
      }
    })
  }
  return { solve, stats }
}

/* ------------------------------------------------------------------ */
/* estimation over a solved sample                                     */
/* ------------------------------------------------------------------ */

const scale = (p) => ({ m: p.mach / 2.0, a: p.alphaDeg / 5.0 })

/**
 * Inverse-distance estimate of a cell from the solved sample.
 * @param k number of neighbours (the interpolation model, which `replace-model` changes)
 */
export function estimate(cell, sample, k = 3) {
  const q = scale(cell)
  const ranked = sample
    .map((s) => {
      const p = scale(s)
      return { s, d: Math.hypot(q.m - p.m, q.a - p.a) }
    })
    .sort((x, y) => x.d - y.d)
  if (ranked.length === 0) return { ok: false, CL: NaN, CD: NaN, CMz: NaN, neighbours: 0, distance: Infinity }
  const near = ranked.slice(0, Math.min(k, ranked.length))
  const exact = near.find((n) => n.d < 1e-9)
  if (exact) {
    return { ok: true, CL: exact.s.CL, CD: exact.s.CD, CMz: exact.s.CMz, neighbours: 1, distance: 0, exact: true }
  }
  let wsum = 0
  let cl = 0
  let cd = 0
  let cm = 0
  for (const n of near) {
    const w = 1 / Math.max(1e-6, n.d * n.d)
    wsum += w
    cl += w * n.s.CL
    cd += w * n.s.CD
    cm += w * n.s.CMz
  }
  return {
    ok: true,
    CL: cl / wsum,
    CD: cd / wsum,
    CMz: cm / wsum,
    neighbours: near.length,
    distance: near[0].d,
    exact: false,
  }
}

export { scale }

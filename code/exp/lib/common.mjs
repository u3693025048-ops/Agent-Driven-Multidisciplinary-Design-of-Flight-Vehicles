/** Shared helpers for the experimental campaign drivers. */
import fs from 'node:fs'
import path from 'node:path'

export const ROOT = process.cwd()
export const OUT = path.join(ROOT, 'code', 'exp', 'out')

export function ensureOut(...sub) {
  const dir = path.join(OUT, ...sub)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function saveJson(name, value) {
  ensureOut()
  const file = path.join(OUT, name)
  fs.writeFileSync(file, JSON.stringify(value, null, 1))
  return file
}

export function mean(a) {
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0
}

export function median(a) {
  const s = a.slice().sort((x, y) => x - y)
  if (!s.length) return 0
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

export function quantile(a, p) {
  const s = a.slice().sort((x, y) => x - y)
  if (!s.length) return 0
  const i = Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))
  return s[i]
}

export function iqr(a) {
  return { q1: quantile(a, 0.25), q3: quantile(a, 0.75), median: median(a) }
}

export function stdev(a) {
  if (a.length < 2) return 0
  const m = mean(a)
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1))
}

/** Deterministic 32-bit PRNG so that a seed reproduces a campaign exactly. */
export function mulberry32(seed) {
  let a = seed >>> 0
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Seeded starting design of a campaign.
 *
 * The nine disciplinary models are deterministic, so a "seed" cannot change the
 * chain: it perturbs the point from which the campaign starts, by at most
 * ±jitter of the declared box of each variable. Ten seeds are therefore ten
 * independent campaigns that differ in their starting design, which is what the
 * paired comparison of Table 8 needs.
 */
export function seededStart(X0, XSPEC, seed, jitter = 0.015) {
  const rnd = mulberry32(1000 + seed * 7919)
  const out = { ...X0 }
  for (const key of Object.keys(X0)) {
    const span = XSPEC[key].hi - XSPEC[key].lo
    const delta = (rnd() * 2 - 1) * jitter * span
    out[key] = Math.min(XSPEC[key].hi, Math.max(XSPEC[key].lo, X0[key] + delta))
  }
  return out
}

/** Two-sided Wilcoxon signed-rank test on paired samples (normal approximation). */
export function wilcoxonSignedRank(a, b) {
  const diffs = a.map((v, i) => v - b[i]).filter((d) => Math.abs(d) > 1e-12)
  const n = diffs.length
  if (n < 3) return { n, W: null, z: null, p: null }
  const ranked = diffs
    .map((d) => ({ d, r: Math.abs(d) }))
    .sort((x, y) => x.r - y.r)
  let i = 0
  while (i < ranked.length) {
    let j = i
    while (j + 1 < ranked.length && Math.abs(ranked[j + 1].r - ranked[i].r) < 1e-12) j++
    const avg = (i + j + 2) / 2
    for (let k = i; k <= j; k++) ranked[k].rank = avg
    i = j + 1
  }
  const wPlus = ranked.filter((x) => x.d > 0).reduce((s, x) => s + x.rank, 0)
  const wMinus = ranked.filter((x) => x.d < 0).reduce((s, x) => s + x.rank, 0)
  const W = Math.min(wPlus, wMinus)
  const mu = (n * (n + 1)) / 4
  const sigma = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24)
  const z = (W - mu) / sigma
  // normal CDF
  const p = 2 * (1 - 0.5 * (1 + erf(Math.abs(z) / Math.SQRT2)))
  return { n, W, z, p, r: Math.abs(z) / Math.sqrt(n) }
}

function erf(x) {
  const sign = x < 0 ? -1 : 1
  const ax = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * ax)
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax)
  return sign * y
}

/** Normal two-sided p value, for a Welch-style comparison of two samples. */
export function welch(a, b) {
  const ma = mean(a)
  const mb = mean(b)
  const va = (stdev(a) ** 2) / Math.max(1, a.length)
  const vb = (stdev(b) ** 2) / Math.max(1, b.length)
  const se = Math.sqrt(va + vb)
  if (se === 0) return { t: 0, p: 1 }
  const t = (ma - mb) / se
  const p = 2 * (1 - 0.5 * (1 + erf(Math.abs(t) / Math.SQRT2)))
  return { t, p }
}

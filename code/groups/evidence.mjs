/**
 * Evidence-based repair selection (v2 controller principle).
 *
 * The v1 criterion picks the constraint with the largest weighted pressure. On the repair battery every
 * constraint carries phiZ = 1 whenever the model is off its declared behaviour, so the pressures saturate
 * and the target degenerates to the first constraint in the array. On S1 that is C2, which is *satisfied*
 * (g = -0.45): the controller proposes a servo repair for a channel fault, and the executor declines.
 *
 * The v2 principle replaces "largest symptom" with "most parsimonious cause":
 *
 *   1. a row is a hypothesis about *which* unit holds a defect, and its signature is the set of
 *      constraints that defect is able to raise;
 *   2. among the violated constraints, the row whose signature explains the most of them is
 *      preferred — a channel fault explains C8 and C9 at once, a thrust fault explains only C6;
 *   3. a row already applied while its constraint still binds is deferred until every other
 *      symptomatic constraint has had one attempt (coverage), so a consumed row is not retried;
 *   4. ties fall back to the weighted pressure.
 *
 * The ordering is a decision rule over the same record the v1 controller sees; it adds no measurement and
 * no parameter that the free arm does not also have.
 */

/** Constraints a defect row is able to raise. C8 and C9 are the two signatures of the channel map. */
export const SIGNATURE = Object.freeze({
  C2: ['C2'],
  C6: ['C6'],
  C8: ['C8', 'C9'],
  C9: ['C8', 'C9'],
})

/**
 * Repair identity: rows that declare the same restoration are the same repair. C8 and C9 both rewrite the
 * channel map, so installing one consumes the other; C2's two revisions (servo, rate gain) are distinct.
 */
export const REPAIR_ID = Object.freeze({
  C2: 'C2', C6: 'C6', C8: 'channels', C9: 'channels',
})

/** A constraint is symptomatic when it is violated, or when its measured quantity is off the declared one. */
export function symptomatic(c, phiZThreshold = 0.7) {
  if (!c) return false
  return c.g > 0 || (c.phiZ ?? 0) >= phiZThreshold
}

/** Mean evidence over the signature: a violation counts 1, a deviation counts 0.5. */
export function score(cid, byId, signature = SIGNATURE, phiZThreshold = 0.7) {
  const sig = signature[cid] ?? [cid]
  let total = 0
  for (const k of sig) {
    const c = byId[k]
    if (!c) continue
    total += (c.g > 0 ? 1 : 0) + 0.5 * (c.phiZ ?? 0)
  }
  return total / sig.length
}

/** Number of symptomatic constraints the row's signature explains. */
export function explained(cid, byId, signature = SIGNATURE, phiZThreshold = 0.7) {
  const sig = signature[cid] ?? [cid]
  return sig.filter((k) => symptomatic(byId[k], phiZThreshold)).length
}

/**
 * Reorder the admissible candidates in place of the v1 pressure sort.
 *
 * @param ok        array of { candidate, built } (candidate carries constraint, unit, pressure)
 * @param record    the controller's record (constraints with g, phiD, phiZ)
 * @param attempted rows already applied or declined in this group
 * @param options   { signature, phiZThreshold, coverage }
 */
export function evidenceOrder(ok, record, attempted = [], options = {}) {
  const signature = options.signature ?? SIGNATURE
  const phiZThreshold = options.phiZThreshold ?? 0.7
  const coverage = options.coverage !== false
  const byId = Object.fromEntries(record.constraints.map((c) => [c.id, c]))

  // A repair already installed (or refused, when the row is shared) cannot be installed twice.
  const doneIds = new Set()
  for (const a of attempted) {
    const id = REPAIR_ID[a.constraint] ?? a.constraint
    if (!a.declined || id === 'channels') doneIds.add(id)
  }
  const consumed = (cid) => doneIds.has(REPAIR_ID[cid] ?? cid)

  const retried = (cand) => coverage && attempted.some((a) => a.constraint === cand.constraint
    && a.unit === cand.unit && !a.declined)
    && (byId[cand.constraint]?.g ?? 0) > 0

  return [...ok].map((x) => ({ ...x, _consumed: consumed(x.candidate.constraint) })).sort((a, b) => {
    const ca = a._consumed ? 1 : 0
    const cb = b._consumed ? 1 : 0
    if (ca !== cb) return ca - cb
    const ra = retried(a.candidate) ? 1 : 0
    const rb = retried(b.candidate) ? 1 : 0
    if (ra !== rb) return ra - rb
    const ea = explained(a.candidate.constraint, byId, signature, phiZThreshold)
    const eb = explained(b.candidate.constraint, byId, signature, phiZThreshold)
    if (ea !== eb) return eb - ea
    const sa = score(a.candidate.constraint, byId, signature, phiZThreshold)
    const sb = score(b.candidate.constraint, byId, signature, phiZThreshold)
    if (Math.abs(sa - sb) > 1e-9) return sb - sa
    return b.candidate.pressure - a.candidate.pressure
  })
}

export default evidenceOrder

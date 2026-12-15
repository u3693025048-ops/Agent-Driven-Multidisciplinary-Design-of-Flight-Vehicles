/**
 * The condition records the recalibration sweep needs.
 *
 * `runEngine('aero')` reads Mach, altitude and incidence from a condition record; the
 * sweep fixes the altitude at the mid band and varies Mach, so the extended rows are
 * comparable with the rows the original table was built from.
 */
import { CONDITIONS } from '../../missile-mdo/lib/params.js'

/** A condition record at the requested Mach, with the altitude of the nearest case. */
export function conditionsAt(mach) {
  let best = CONDITIONS[0]
  let bestGap = Infinity
  for (const c of CONDITIONS) {
    const gap = Math.abs(c.mach - mach)
    if (gap < bestGap) {
      bestGap = gap
      best = c
    }
  }
  return { ...best, mach }
}

export { CONDITIONS }

/**
 * How much of the model error the controller's promotions actually capture.
 *
 * The campaign promotes a handful of conditions to SU2 and leaves the rest on the
 * coefficient table. This script asks the only question that separates the two arms on
 * that point: if every condition were solved at the high fidelity, where would the
 * promoted ones rank in true model error? A promotion that lands in the top decile of
 * the error ranking buys much more than its share of the budget; one that lands in the
 * middle buys nothing.
 *
 * Running all 53 conditions through SU2 takes about half an hour; the SU2 runs are
 * cached on disk by digest, so a repeat is cheap.
 */
import { writeFile } from 'node:fs/promises'

import { evaluate } from '../../missile-mdo/lib/discipline.js'
import { engineLayout } from '../../missile-mdo/lib/engines/index.js'
import { CONDITIONS, X0, ENVELOPE_EXCLUDED } from '../../missile-mdo/lib/params.js'
import { evaluateGraph } from '../../missile-mdo/lib/online/evaluate.mjs'
import { defaultTopology } from '../../missile-mdo/lib/online/evaluate.mjs'

const layout = engineLayout({})

async function main() {
  const topoTable = defaultTopology()
  const topoHigh = { ...topoTable, levels: { ...topoTable.levels, aero: 'L2' } }
  const cache = new Map()
  const rows = []
  for (const condition of CONDITIONS) {
    const t0 = Date.now()
    const table = await evaluateGraph({ x: X0, condition, topo: topoTable, cache, layout })
    const high = await evaluateGraph({ x: X0, condition, topo: topoHigh, cache, layout })
    const error = Math.abs((high.miss ?? 0) - (table.miss ?? 0))
    rows.push({
      id: condition.id,
      group: condition.group,
      excluded: ENVELOPE_EXCLUDED.includes(condition.id),
      missTable: table.miss,
      missHigh: high.miss,
      error,
      tableFeasible: table.feasible,
      highFeasible: high.feasible,
      seconds: (Date.now() - t0) / 1000,
    })
    console.log(`${condition.id.padEnd(12)} table ${String(table.miss?.toFixed?.(3)).padStart(8)}`
      + `  SU2 ${String(high.miss?.toFixed?.(3)).padStart(8)}`
      + `  |err| ${error.toFixed(3)}  ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  }
  const judged = rows.filter((r) => !r.excluded && Number.isFinite(r.error))
  judged.sort((a, b) => b.error - a.error)
  const total = judged.reduce((s, r) => s + r.error, 0)
  const promoted = ['C-150']
  let captured = 0
  for (const r of judged) {
    if (promoted.includes(r.id)) captured += r.error
  }
  const top = (k) => judged.slice(0, k).map((r) => r.id)
  await writeFile('code/exp/out/e12_error_ranking.json', JSON.stringify({
    rows, totalError: total, promoted, capturedError: captured,
    share: total ? captured / total : 0, top10: top(10), top5: top(5),
  }, null, 2), 'utf8')
  console.log(`\ntotal model error over ${judged.length} judged conditions: ${total.toFixed(2)} m`)
  console.log(`promoted ${promoted.join(', ')} carry ${captured.toFixed(2)} m = ${(100 * captured / total).toFixed(1)} %`)
  console.log('top five by error:', top(5).join(', '))
}

main()

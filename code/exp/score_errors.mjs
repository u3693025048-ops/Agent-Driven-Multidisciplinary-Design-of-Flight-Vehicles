/**
 * Score the two arms on plugin-use errors rather than on the requirement alone.
 *
 *   node code/exp/score_errors.mjs
 *
 * The controller's job is to keep every change inside the registered productions: a repair restores the
 * declared behaviour of a unit, and anything else is an escalation, not a patch. So the error classes the
 * two arms are scored on are the ones that definition makes objective:
 *
 *   out-of-declaration  a model line that differs from the declared package after the run, once the seeded
 *                       faults are restored. These are design changes made without a registered production.
 *   wrong-unit          a change to a unit that holds no seeded defect (a repair where there was nothing to
 *                       repair), counted from the decision log and the seed map.
 *   invalid-evaluation  a case of the final 28-case matrix that left the declared envelope.
 *   reversal            a decision the arm itself marked worse or reverted.
 *
 * The numbers come from the run directories; nothing is re-measured here.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const GROUPS = path.join(ROOT, 'code', 'groups')
const REF = path.join(ROOT, 'code', 'om', 'AIM7')

/** Which units hold a seeded defect, per scenario. */
const SEED = {
  S1: ['gnc'],
  S3: ['gnc', 'propulsion'],
  M1: ['gnc', 'propulsion'],
  M2: ['gnc', 'propulsion', 'aero'],
}
const FILE_UNIT = {
  'Mission.mo': 'gnc', 'Guidance.mo': 'gnc', 'Autopilot.mo': 'gnc', 'SixDOF.mo': 'gnc',
  'Propulsion.mo': 'propulsion', 'Aerodynamics.mo': 'aero', 'AeroData.mo': 'aero',
}

const runs = [
  ['a-S1', 'manual', 'S1'], ['d-S1', 'controller', 'S1'],
  ['a-S3', 'manual', 'S3'], ['d-S3', 'controller', 'S3'],
  ['a-M1', 'manual', 'M1'], ['d-M1', 'controller', 'M1'],
  ['a-S4', 'manual', 'S4'], ['d-S4', 'controller', 'S4'],
  ['u1-a', 'manual', 'M1'], ['u1-d', 'controller', 'M1'],
  ['u2-a', 'manual', 'M1'], ['u2-d', 'controller', 'M1'],
  ['u3-a', 'manual', 'M1'], ['u3-d', 'controller', 'M1'],
]
const FAULTS = { S4: ['gnc', 'propulsion'] }

function strip(line) {
  // drop line comments and documentation strings: `parameter Real x = 0 "note";` is the same declaration as
  // `parameter Real x = 0;`, so the note must not count as a change to the model
  return line.replace(/--.*$/, '').replace(/\/\/.*$/, '').replace(/"[^"]*"/g, '')
    .replace(/\s*([;,()=])\s*/g, '$1').replace(/\s+/g, ' ').trim()
}

/** Code lines of a .mo file: comments and blanks dropped, so a comment addition is not a change. */
function codeLines(text) {
  return text.split('\n').map(strip).filter((l) => l.length > 0 && !l.startsWith('//'))
}

/** Multiset difference: lines the arm has that the declared package does not. */
function extraLines(armLines, refLines) {
  const count = new Map()
  for (const l of refLines) count.set(l, (count.get(l) ?? 0) + 1)
  const extra = []
  for (const l of armLines) {
    const c = count.get(l) ?? 0
    if (c > 0) count.set(l, c - 1)
    else extra.push(l)
  }
  return extra
}

/** Code lines of each .mo file that differ from the declared package. */
function diffDeclared(dir) {
  const pkg = path.join(dir, 'AIM7')
  if (!fs.existsSync(pkg)) return []
  const out = []
  for (const name of fs.readdirSync(pkg)) {
    if (!name.endsWith('.mo')) continue
    const refPath = path.join(REF, name)
    if (!fs.existsSync(refPath)) continue
    const extra = extraLines(codeLines(fs.readFileSync(path.join(pkg, name), 'utf8')),
      codeLines(fs.readFileSync(refPath, 'utf8')))
    for (const line of extra) out.push({ file: name, now: line })
  }
  return out
}

function readJson(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return fallback }
}

const rows = []
for (const [group, arm, scenario] of runs) {
  const dir = path.join(GROUPS, group)
  if (!fs.existsSync(dir)) continue
  const diffs = diffDeclared(dir)
  const seed = FAULTS[scenario] ?? SEED[scenario] ?? []
  const outOfDecl = []
  const wrongUnitFiles = new Set()
  for (const d of diffs) {
    // a line that differs from the declared package is a change the registered productions do not describe
    outOfDecl.push(d)
    const unit = FILE_UNIT[d.file] ?? d.file
    if (!seed.includes(unit)) wrongUnitFiles.add(d.file)
  }
  const logRaw = readJson(path.join(dir, 'log.json'), [])
  const log = Array.isArray(logRaw) ? logRaw
    : (Array.isArray(logRaw?.decisions) ? logRaw.decisions
      : (Array.isArray(logRaw?.log) ? logRaw.log : []))
  const matrix = readJson(path.join(dir, 'matrix.json'), null)
  const summary = matrix?.summary ?? {}
  const declines = log.filter((r) => r && (r.action === 'decline'
    || String(r.change ?? '').toLowerCase().includes('decline'))).length
  const reversals = log.filter((r) => r && r.action !== 'decline'
    && /^(worse|reverted)$/.test(String(r.outcome ?? ''))).length
  rows.push({
    group, arm, scenario,
    decisions: (log ?? []).length,
    outOfDeclaration: outOfDecl.length,
    outFiles: [...new Set(outOfDecl.map((d) => d.file))],
    wrongUnitFiles: [...wrongUnitFiles],
    invalidEvaluations: summary.cases ? summary.cases - summary.inside : null,
    inside: summary.inside ?? null,
    under10: summary.under10 ?? null,
    reversals, declines,
    log: (log ?? []).length,
  })
}

fs.writeFileSync(path.join(HERE, 'out', 'error_score.json'), JSON.stringify(rows, null, 1), 'utf8')

console.log('group  arm         sc  dec  outDecl  files                       invalid  inside  rev  decl')
for (const r of rows) {
  console.log(`${r.group.padEnd(6)} ${r.arm.padEnd(11)} ${r.scenario.padEnd(3)} ${String(r.decisions).padStart(3)} ` +
    `${String(r.outOfDeclaration).padStart(8)}  ${(r.outFiles.join(',').slice(0, 24)).padEnd(26)} ` +
    `${String(r.invalidEvaluations).padStart(7)} ${String(r.inside).padStart(7)} ${String(r.reversals).padStart(4)} ` +
    `${String(r.declines).padStart(4)}`)
}
const byArm = {}
for (const r of rows) {
  const k = r.arm
  byArm[k] ??= { runs: 0, dec: 0, out: 0, invalid: 0, rev: 0, decl: 0 }
  byArm[k].runs += 1
  byArm[k].dec += r.decisions
  byArm[k].out += r.outOfDeclaration
  byArm[k].invalid += r.invalidEvaluations ?? 0
  byArm[k].rev += r.reversals
  byArm[k].decl += r.declines
}
console.log('\ntotals:', JSON.stringify(byArm))
for (const r of rows) {
  if (r.outOfDeclaration) {
    console.log(`\n${r.group}: ${r.outOfDeclaration} line(s) outside the declared package`)
    for (const d of diffDeclared(path.join(GROUPS, r.group)).slice(0, 3)) {
      console.log(`   ${d.file}  now: ${d.now.slice(0, 78)}`)
    }
  }
}

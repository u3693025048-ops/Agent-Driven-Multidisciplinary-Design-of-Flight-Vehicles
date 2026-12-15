#!/usr/bin/env node
/**
 * The controller's only door into a group's model.
 *
 *   node ctl.mjs --group <g> record
 *   node ctl.mjs --group <g> decide
 *   node ctl.mjs --group <g> apply --rev '{"file":"...","from":["..."],"to":["..."],"rebuild":"..."}'
 *   node ctl.mjs --group <g> verify
 *   node ctl.mjs --group <g> status
 *
 * `record` is a real evaluation (code/groups/measure.py): six flights on the group's own FMU, and a
 * comparison against the declared behaviour of the model. `decide` observes that record, adjudicates with
 * the three-way criterion, and asks the skill grammar for candidates; the patch it returns is written to
 * mdo-audit.jsonl *before* anything is executed. `apply` installs the revision through
 * Orchestrator.applyPatch (source rewrite + rebuild), then re-observes.
 *
 * Nothing here chooses which constraint is binding, which unit is touched, or whether to patch or
 * escalate: those are the controller's own outputs, and this file only persists them between calls.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const PY = process.env.MDO_PY ?? 'C:\\Python314\\python.exe'
const MEASURE = path.join(HERE, 'measure.py')

const { Orchestrator } = await import(
  pathToFileURL(path.join(ROOT, 'code', 'missile-mdo', 'lib', 'controller.js')).href
)
const { REPAIR_GRAMMAR, ROW_LAYER, PRIMARY_LAYER } = await import(pathToFileURL(path.join(HERE, 'repair-grammar.mjs')).href)
const { UNIT_BY_ID } = await import(pathToFileURL(path.join(ROOT, 'code', 'missile-mdo', 'lib', 'discipline.js')).href)
const { evidenceOrder } = await import(pathToFileURL(path.join(HERE, 'evidence.mjs')).href)

/* ------------------------------------------------------------------ */
/* Gates G2 and G3, admission phase. A refusal is not a decision: nothing is written to the audit and
   the caller may propose another candidate. */
function gateAdmission(patch, rec) {
  const layer = ROW_LAYER[patch.constraint]
  const primary = PRIMARY_LAYER[patch.unit]
  if (!layer || layer !== primary) {
    return { ok: false, gate: 'G3', reason: `row layer ${layer ?? 'undeclared'} of ${patch.constraint} does not match the primary layer ${primary ?? 'undeclared'} of ${patch.unit}` }
  }
  const unit = UNIT_BY_ID[patch.unit]
  if (unit && unit.validity) {
    const c = rec.condition || {}
    const mach = c.mach ?? 1.1
    const alt = c.altitudeKm ?? 6.5
    const v = unit.validity
    if (mach < v.mach[0] || mach > v.mach[1]) {
      return { ok: false, gate: 'G2', reason: `mach ${mach} outside the declared validity [${v.mach[0]}, ${v.mach[1]}] of ${patch.unit}` }
    }
    if (alt < v.altitudeKm[0] || alt > v.altitudeKm[1]) {
      return { ok: false, gate: 'G2', reason: `altitude ${alt} km outside the declared validity [${v.altitudeKm[0]}, ${v.altitudeKm[1]}] of ${patch.unit}` }
    }
  }
  return { ok: true }
}

/* ------------------------------------------------------------------ */
/* arguments                                                           */
/* ------------------------------------------------------------------ */

const argv = process.argv.slice(2)
const opt = (name, fallback = null) => {
  const i = argv.indexOf('--' + name)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback
}
/** The command is the first token that is not an option and not an option's value. */
const VALUE_OPTS = new Set(['group', 'rev', 'rev-file', 'reason', 'ablate', 'budget', 'patch-budget'])
let cmd = null
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i]
  if (a.startsWith('--')) {
    if (VALUE_OPTS.has(a.slice(2))) i += 1
    continue
  }
  if (!cmd) cmd = a
}
const groupArg = opt('group')
if (!groupArg) {
  console.error('usage: node ctl.mjs --group <group> <record|decide|apply|verify|status>')
  process.exit(2)
}
const GROUP_DIR = path.isAbsolute(groupArg) ? groupArg : path.join(HERE, groupArg)
const RECORD = path.join(GROUP_DIR, 'record.json')
const AUDIT = path.join(GROUP_DIR, 'mdo-audit.jsonl')
const STATE = path.join(GROUP_DIR, 'ctl-state.json')
const PENDING = path.join(GROUP_DIR, 'ctl-pending.json')

/* ------------------------------------------------------------------ */
/* persistence                                                         */
/* ------------------------------------------------------------------ */

const STATE_FIELDS = [
  'template', 'levels', 'guards', 'lagGeometry', 'design', 'iteration', 'budgetSpent',
  'budgetTotal', 'patches', 'hysteresisLeft', 'sincePatch', 'stalled', 'rho', 'prevJ',
  'designState', 'processState', 'coupling', 'decision', 'audit', 'lastRecord', 'history',
  'invalidEvaluations', 'l2Calls', 'moduleStatus', 'moduleStats', 'activeSet',
  'pd', 'pz', 'pdAt', 'pzAt', 'revisionInstalled',
]

function load() {
  const ablate = opt('ablate', '')
  const o = new Orchestrator({
    arm: 'C',
    patchBudget: Number(opt('patch-budget', 6)),
    hysteresis: 0,
    budget: Number(opt('budget', 400)),
    repairTable: ablate === 'nogrammar' ? {} : REPAIR_GRAMMAR,
  })
  if (fs.existsSync(STATE)) {
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'))
    for (const k of STATE_FIELDS) if (k in s) o[k] = s[k]
    attempted = s._attempted ?? []
  }
  return o
}

function save(o) {
  const s = {}
  for (const k of STATE_FIELDS) s[k] = o[k]
  s.arm = o.arm
  s._attempted = attempted
  fs.writeFileSync(STATE, JSON.stringify(s, null, 1), 'utf8')
}

/**
 * Repair attempts already made.
 *
 * A pair (constraint, unit) is attempted once while its constraint stays satisfied: the grammar named the
 * unit, the patch was applied and the result was measured, so repeating the same row is not a decision.
 * A constraint that is binding again is a new symptom and becomes proposable again — which is how a unit
 * that carries two independent defects gets a second attempt.
 */
let attempted = []
function tried(constraint, unit, binds) {
  const rows = attempted.filter((x) => x.constraint === constraint && x.unit === unit)
  if (rows.some((x) => x.declined)) return true
  return rows.length > 0 && !binds
}

function audit(record) {
  fs.appendFileSync(AUDIT, JSON.stringify(record) + '\n', 'utf8')
}

/* ------------------------------------------------------------------ */
/* record                                                              */
/* ------------------------------------------------------------------ */

function measure() {
  const r = spawnSync(PY, [MEASURE, '--group', GROUP_DIR], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 1800000,
  })
  if (r.status !== 0) {
    console.error(r.stdout ?? '')
    console.error(r.stderr ?? '')
    throw new Error('measure.py failed with status ' + r.status)
  }
  return JSON.parse(fs.readFileSync(RECORD, 'utf8'))
}

/** Apply the record to the controller and adjudicate; returns the decision and its candidates. */
function adjudicate(o, record) {
  if (opt('ablate', '') === 'nopz') {
    // The process state withheld: the controller sees the design margins only, which is the ablation of
    // the dual state, not a change to the benchmark.
    record = { ...record, constraints: record.constraints.map((c) => ({ ...c, phiZ: 0 })) }
  }
  const before = o.decision
  o.observe(record)
  const decision = o.decide()
  const proposed = decision.action === 'patch' ? o.propose() : []
  const admissible = []
  for (const c of proposed) {
    const built = o.buildPatch({ ...c, revision: null })
    admissible.push({ candidate: c, built })
  }
  const ok = admissible.filter((x) => {
    if (!x.built.ok) return false
    const row = record.constraints.find((r) => r.id === x.candidate.constraint)
    return !tried(x.candidate.constraint, x.candidate.unit, row ? row.g > 0 : false)
  })
  // Specificity: among candidates of equal weighted pressure, the constraint whose admissible repair set
  // is smallest is the least ambiguous, so it is attempted first.
  const rows = (t) => Object.keys(t).length
  const count = {}
  for (const x of ok) count[x.candidate.constraint] = (count[x.candidate.constraint] ?? 0) + 1
  ok.sort((a, b) => (b.candidate.pressure - a.candidate.pressure)
    || (count[a.candidate.constraint] - count[b.candidate.constraint])
    || (a.candidate.constraint < b.candidate.constraint ? -1 : 1))
  // v2 principle: a repair is a hypothesis about the cause, so the row whose signature explains the most
  // symptoms is proposed first, and a row already tried is deferred until the others have had a turn.
  // MDO_EVIDENCE=1 turns the evidence ordering on; the v1 pressure ordering is the default.
  if (process.env.MDO_EVIDENCE === '1' && ok.length > 0) {
    const ordered = evidenceOrder(ok, record, attempted).filter((x) => !x._consumed)
    ok.length = 0
    ok.push(...ordered)
  }
  // G1 anchor gate: a proposal whose declared revision has no anchor present in the source is refused
  // before it can cost a decision. The executor would refuse it anyway; the gate makes the refusal free.
  if (process.env.MDO_GATE === '1') {
    const present = ok.filter((x) => {
      const revs = x.candidate.revisions ?? []
      if (!revs.length) return true
      return revs.some((r) => {
        const p = path.join(GROUP_DIR, 'AIM7', r.file)
        if (!fs.existsSync(p)) return false
        const t = fs.readFileSync(p, 'utf8')
        return Array.isArray(r.from) && r.from.length > 0 && r.from.every((s) => t.includes(s))
      })
    })
    if (present.length !== ok.length) {
      console.log(`gate     : G1 refused ${ok.length - present.length} proposal(s) whose anchors are absent`)
    }
    ok.length = 0
    ok.push(...present.map((x) => ({ ...x, _consumed: x._consumed })))
  }
  if (ok[0]) decision.target = ok[0].candidate.constraint
  return { before, decision, candidates: admissible, chosen: ok[0] ?? null }
}

function showAdjudication(a) {
  const d = a.decision
  const n = (v) => (typeof v === 'number' ? v.toFixed(3) : String(v))
  console.log(`decision : ${d.action}  (pd ${n(d.pd)}, pz ${n(d.pz)}, target ${d.target ?? '-'})`)
  console.log(`reason   : ${d.reason}`)
  for (const x of a.candidates) {
    const c = x.candidate
    const mark = x.built.ok ? '  ' : 'x '
    const tail = x.built.ok ? '' : ' (' + x.built.reason + ')'
    console.log(`${mark}${String(c.constraint).padEnd(4)} ${String(c.production).padEnd(13)} ` +
      `${String(c.unit).padEnd(12)} pressure ${n(c.pressure)}${tail}`)
  }
  if (a.chosen) {
    const c = a.chosen.candidate
    console.log(`chosen   : ${c.constraint} ${c.production} on ${c.unit} - ${c.label}`)
  } else if (a.decision.action === 'patch') {
    console.log('chosen   : none available - every admissible row has been attempted, escalate')
    a.decision.action = 'escalate'
    a.decision.reason += '; no untried admissible repair'
  }
}

/* ------------------------------------------------------------------ */
/* commands                                                            */
/* ------------------------------------------------------------------ */

const o = load()
save(o)

if (cmd === 'record') {
  const rec = measure()
  o.lastRecord = rec
  save(o)
  const b = rec.constraints.filter((c) => c.binding)
  console.log(`record   : feasible=${rec.feasible}  violation=${rec.violation.toFixed(3)}  ` +
    `binding=${b.length ? b.map((c) => c.id).join(',') : 'none'}`)
  for (const c of rec.constraints) {
    console.log(`  ${c.id.padEnd(4)} ${String(c.name).padEnd(20)} g ${c.g.toFixed(3).padStart(7)}  ` +
      `phiD ${c.phiD.toFixed(3)}  phiZ ${c.phiZ.toFixed(3)}  ${c.binding ? 'BINDING' : ''}`)
  }
} else if (cmd === 'decide') {
  if (!fs.existsSync(RECORD)) throw new Error('no record.json: run `record` first')
  // G7: one edit at a time. A second decision while a patch is pending would make the two edits
  // unattributable, so the command refuses until the pending patch has been applied or declined.
  if (fs.existsSync(PENDING)) {
    console.error('refused  : G7 a patch is already pending; run `apply` or `decline` before deciding again')
    process.exit(3)
  }
  const rec = JSON.parse(fs.readFileSync(RECORD, 'utf8'))
  const a = adjudicate(o, rec)
  showAdjudication(a)
  if (a.decision.action === 'patch' && a.chosen) {
    const patch = a.chosen.built.patch
    const gate = gateAdmission(patch, rec)
    if (!gate.ok) {
      console.log(`refused  : ${gate.gate} ${gate.reason}`)
      console.log('nothing was audited and no decision was counted: run `decide` again or `decline`.')
      if (fs.existsSync(PENDING)) fs.unlinkSync(PENDING)
      save(o)
      process.exit(0)
    }
    const record = o.auditRecord(patch)
    record.patch = { ...patch, revision: undefined }
    audit(record)
    fs.writeFileSync(PENDING, JSON.stringify({ patch: record.patch, seq: record.seq }, null, 1), 'utf8')
    console.log(`audit    : seq ${record.seq} written before execution -> ${AUDIT}`)
  } else {
    if (fs.existsSync(PENDING)) fs.unlinkSync(PENDING)
  }
  save(o)
} else if (cmd === 'apply') {
  if (!fs.existsSync(PENDING)) throw new Error('nothing pending: run `decide` first')
  const pending = JSON.parse(fs.readFileSync(PENDING, 'utf8'))

  const explicit = opt('rev') ?? (opt('rev-file') ? fs.readFileSync(opt('rev-file'), 'utf8') : null)
  let rev = null
  if (explicit) {
    rev = JSON.parse(explicit)
  } else {
    // No revision supplied: install the one the grammar declares for this row. The declared anchors are
    // what makes the repair a restoration rather than whatever change happens to satisfy the bench, so
    // when none of them is present in the source the unit does not hold this defect and the proposal is
    // declined instead of being implemented some other way.
    const declared = pending.patch.revisions ?? []
    const applicable = declared.find((r) => {
      const p = path.join(GROUP_DIR, 'AIM7', r.file)
      if (!fs.existsSync(p)) return false
      const t = fs.readFileSync(p, 'utf8')
      return Array.isArray(r.from) && r.from.length > 0 && r.from.every((s) => t.includes(s))
    })
    if (!applicable) {
      console.error(`no declared revision applies to ${pending.patch.unit} for ${pending.patch.constraint}`)
      console.error(`the anchors of the declared repair are not in the source, so this unit does not hold`)
      console.error('that defect. Nothing was installed and no decision was counted: run')
      console.error(`  node ctl.mjs --group ${groupArg} decline --reason "..."`)
      process.exit(3)
    }
    rev = {
      file: path.join(GROUP_DIR, 'AIM7', applicable.file),
      from: applicable.from,
      to: applicable.to,
      rebuild: `"${PY}" "${path.join(HERE, 'bench.py')}" --group "${GROUP_DIR}" --mode build`,
      declared: applicable.file,
    }
  }

  // A revision is only a revision if it names the file and at least one anchor pair that is actually in
  // that file. Checked before anything is counted, because a patch that installs nothing is not a decision
  // and must not cost one.
  const fail = (why) => {
    console.error(`revision rejected: ${why}`)
    console.error('nothing was applied and no decision was counted; fix the revision and run apply again')
    process.exit(2)
  }
  if (typeof rev.file !== 'string' || !fs.existsSync(rev.file)) fail('file does not exist')
  if (!Array.isArray(rev.from) || !Array.isArray(rev.to) || rev.from.length === 0) {
    fail('from/to must be non-empty arrays of strings')
  }
  if (rev.from.length !== rev.to.length) fail('from and to must have the same length')
  if (!rev.from.every((s) => typeof s === 'string' && s.length > 0)) fail('every from entry must be a non-empty string')
  const source = fs.readFileSync(rev.file, 'utf8')
  const missing = rev.from.filter((s) => !source.includes(s))
  if (missing.length) fail(`anchor not found in ${rev.file}: ${missing[0].slice(0, 60)}`)

  const patch = { ...pending.patch, revision: rev }
  // G5: take a backup of the unit sources before the edit, so a regression can be undone exactly.
  const backupDir = path.join(GROUP_DIR, `.backup-seq${pending.seq}`)
  fs.rmSync(backupDir, { recursive: true, force: true })
  fs.cpSync(path.join(GROUP_DIR, 'AIM7'), backupDir, { recursive: true })
  console.log(`backup   : ${backupDir}`)
  try {
    o.applyPatch(patch)
  } catch (err) {
    // G5: a rebuild that fails after the source was rewritten must not leave a half-installed edit.
    fs.rmSync(path.join(GROUP_DIR, 'AIM7'), { recursive: true, force: true })
    fs.cpSync(backupDir, path.join(GROUP_DIR, 'AIM7'), { recursive: true })
    console.error(`apply    : the rebuild failed (${String(err.message).split('\n')[0]}); the edit was reverted and no decision was counted`)
    process.exit(2)
  }
  const after = fs.readFileSync(rev.file, 'utf8')
  if (!o.revisionInstalled || after === source) fail('the rewrite produced no change in the source')
  // The pre-edit record must be read before measure() rewrites record.json, or the comparison is
  // always with the state being tested.
  const before = (() => {
    try { return JSON.parse(fs.readFileSync(RECORD, 'utf8')) } catch { return o.lastRecord ?? null }
  })()
  const rec = measure()
  o.observe(rec)
  // G9: if this repair makes the requirement worse than the state it replaced, undo it and say so.
  if (before && (rec.violation > before.violation + 1e-9 || (before.feasible && !rec.feasible))) {
    fs.rmSync(path.join(GROUP_DIR, 'AIM7'), { recursive: true, force: true })
    fs.cpSync(backupDir, path.join(GROUP_DIR, 'AIM7'), { recursive: true })
    fs.rmSync(backupDir, { recursive: true, force: true })
    console.log(`rolled   : G9 the requirement got worse (violation ${before.violation.toFixed(3)} -> ${rec.violation.toFixed(3)}); the edit was reverted`)
    const restored = measure()
    o.observe(restored)
    fs.unlinkSync(PENDING)
    save(o)
    process.exit(3)
  }
  const target = rec.constraints.find((c) => c.id === patch.constraint)
  const cleared = target ? target.g <= 0 : false
  const prev = attempted.find((a) => a.constraint === patch.constraint && a.unit === patch.unit)
  if (prev) prev.cleared = cleared
  else attempted.push({ constraint: patch.constraint, unit: patch.unit, cleared, at: Date.now() })
  const done = o.completeAudit({
    seq: pending.seq,
    at: new Date().toISOString(),
    iteration: o.iteration,
    arm: o.arm,
    decision: o.decision,
    patch,
    revisionInstalled: o.revisionInstalled,
    record: { feasible: rec.feasible, violation: rec.violation },
  })
  audit(done)
  fs.unlinkSync(PENDING)
  save(o)
  console.log(`applied  : ${patch.production} on ${patch.unit} (patch ${patch.id}, ` +
    `${rev.from?.length ?? 0} anchor(s))`)
  console.log(`re-record: feasible=${rec.feasible} violation=${rec.violation.toFixed(3)}  ` +
    `target ${patch.constraint} ${cleared ? 'CLEARED' : 'still binding, unit retired'}`)
  for (const c of rec.constraints) {
    if (c.binding || c.phiZ > 0.4) {
      console.log(`  ${c.id.padEnd(4)} g ${c.g.toFixed(3).padStart(7)} phiD ${c.phiD.toFixed(3)} ` +
        `phiZ ${c.phiZ.toFixed(3)}`)
    }
  }
  const findings = o.verify({ patch, constraints: rec.constraints, designState: o.designState })
  for (const f of findings) console.log(`verify   : [${f.unit}] ${f.issue}`)
} else if (cmd === 'decline') {
  if (!fs.existsSync(PENDING)) throw new Error('nothing pending: run `decide` first')
  const pending = JSON.parse(fs.readFileSync(PENDING, 'utf8'))
  const reason = opt('reason') ?? 'the named unit admits no revision for this constraint'
  const rec = JSON.parse(fs.readFileSync(RECORD, 'utf8'))
  const row = rec.constraints.find((c) => c.id === pending.patch.constraint)
  attempted.push({ constraint: pending.patch.constraint, unit: pending.patch.unit, cleared: false,
    declined: true, reason, at: Date.now() })
  const done = o.completeAudit({
    seq: pending.seq, at: new Date().toISOString(), iteration: o.iteration, arm: o.arm,
    decision: { ...o.decision, declined: true, reason }, patch: pending.patch, declined: true, reason,
  })
  audit(done)
  fs.unlinkSync(PENDING)
  save(o)
  console.log(`declined : ${pending.patch.constraint}/${pending.patch.unit} - ${reason}`)
  console.log(`           ${row ? `constraint g ${row.g.toFixed(3)}` : 'constraint not in record'}; ` +
    'the pair is retired and the next decision moves to the next-most-pressured constraint')
} else if (cmd === 'complete') {
  // G8: completion is a gate, not a claim. The requirement is read from the measured matrix and the
  // command fails unless all 28 cases are inside, at least five are under 10 m, and the best is at
  // most 3.0 m.
  if (!fs.existsSync(RECORD)) throw new Error('no record.json: run `record` first')
  const rec = JSON.parse(fs.readFileSync(RECORD, 'utf8'))
  const m = (rec.process && rec.process.matrix) || null
  const met = !!m && m.inside === m.cases && Number(m.under10) >= 5
    && m.best !== null && m.best !== undefined && Number(m.best) <= 3.0
  const out = path.join(GROUP_DIR, 'completed.json')
  fs.writeFileSync(out, JSON.stringify({
    at: new Date().toISOString(), met,
    requirement: { inside: m ? `${m.inside}/${m.cases}` : 'unknown', under10: m ? m.under10 : null, best: m ? m.best : null, worst: m ? m.worst : null },
    source: RECORD,
  }, null, 1), 'utf8')
  console.log(`complete : ${met ? 'requirement met' : 'requirement NOT met'} ` +
    `(inside ${m ? m.inside + '/' + m.cases : '?'}, under10 ${m ? m.under10 : '?'}, best ${m ? m.best : '?'}) -> ${out}`)
  process.exit(met ? 0 : 4)
} else if (cmd === 'verify') {
  const rec = JSON.parse(fs.readFileSync(RECORD, 'utf8'))
  const findings = o.verify({ patch: o.audit.at(-1)?.patch ?? {}, constraints: rec.constraints,
    designState: o.designState })
  console.log(findings.length ? findings.map((f) => `[${f.unit}] ${f.issue}`).join('\n') : 'no findings')
} else if (cmd === 'status') {
  const rec = fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null
  console.log(`arm ${o.arm}, patches ${o.patches}, iterations ${o.iteration}, ` +
    `budget spent ${o.budgetSpent} of ${o.budgetTotal}`)
  console.log(`last decision: ${o.decision.action} (${o.decision.reason})`)
  if (rec) console.log(`record: feasible=${rec.feasible} violation=${rec.violation.toFixed(3)}`)
  const pend = fs.existsSync(PENDING) ? JSON.parse(fs.readFileSync(PENDING, 'utf8')).patch.id : 'none'
  console.log(`pending: ${pend}`)
} else {
  console.error('unknown command:', cmd)
  process.exit(2)
}

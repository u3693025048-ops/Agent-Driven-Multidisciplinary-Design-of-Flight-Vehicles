/**
 * Deterministic self-test of the controller loop on the repair benchmark.
 *
 *   node code/exp/selftest.mjs <scenario> [group]      e.g. S4, M1, S3, S1
 *
 * No agent and no language model: the executor here is a queue of revisions per (constraint, unit), which
 * is exactly what an agent supplies when it asks ctl.mjs to apply a patch. What is under test is the
 * controller — whether its own decision sequence reaches feasibility, in how many decisions, whether each
 * decision is on disk before the source is touched, and what the requirement looks like at the end.
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')
const GROUPS = path.join(ROOT, 'code', 'groups')
const NODE = process.execPath
const PY = 'C:\\Python314\\python.exe'

const CHANNELS = {
  file: 'Mission.mo',
  from: ['autopilot.a_cmd = {0, a_cmd_b[2], -a_cmd_b[3]};',
    'autopilot.a_meas = {0, a_meas_b[2], a_meas_b[3]};'],
  to: ['autopilot.a_cmd = {0, -a_cmd_b[3], a_cmd_b[2]};',
    'autopilot.a_meas = {0, a_meas_b[3], a_meas_b[2]};'],
}
const SERVO = { file: 'Mission.mo', from: ['parameter Real tauServo = 0.165'], to: ['parameter Real tauServo = 0.055'] }
const GAIN = { file: 'Autopilot.mo', from: ['parameter Real Kq = 6.0'], to: ['parameter Real Kq = 3.0'] }
const THRUST = { file: 'Propulsion.mo', from: ['parameter Real eps_z = 0.010'], to: ['parameter Real eps_z = 0'] }

const REVISIONS = {
  S1: { 'C8/gnc': [CHANNELS], 'C9/gnc': [CHANNELS] },
  M1: { 'C2/gnc': [SERVO], 'C6/propulsion': [THRUST], 'C8/gnc': [CHANNELS], 'C9/gnc': [CHANNELS] },
  S3: { 'C2/gnc': [GAIN], 'C6/propulsion': [THRUST] },
  S4: { 'C2/gnc': [SERVO, GAIN], 'C6/propulsion': [THRUST], 'C8/gnc': [CHANNELS], 'C9/gnc': [CHANNELS] },
}

const flat = process.argv.slice(2)
const flag = (n, d = null) => { const i = flat.indexOf('--' + n); return i >= 0 ? flat[i + 1] : d }
const scenario = flat.find((a) => !a.startsWith('--') && flat[flat.indexOf(a) - 1] !== '--ablate'
  && flat[flat.indexOf(a) - 1] !== '--group') ?? 'M1'
const ablate = flag('ablate', '')
const group = flag('group', `st-${scenario}${ablate ? '-' + ablate : ''}`)
const CTL_EXTRA = ablate ? ['--ablate', ablate] : []
if (!REVISIONS[scenario]) throw new Error('unknown scenario ' + scenario)

function run(args) {
  const r = spawnSync(NODE, [path.join(GROUPS, 'ctl.mjs'), '--group', group, ...CTL_EXTRA, ...args], {
    encoding: 'utf8', cwd: ROOT, timeout: 3600000,
  })
  if (r.status !== 0) {
    console.error(r.stdout, r.stderr)
    throw new Error('ctl.mjs ' + args.join(' ') + ' failed with ' + r.status)
  }
  return r.stdout
}

const dir = path.join(GROUPS, group)
if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true })
fs.mkdirSync(dir, { recursive: true })
const setup = spawnSync(PY, [path.join(GROUPS, 'setup.py'), '--group', group, '--scenario', scenario],
  { encoding: 'utf8', cwd: ROOT })
if (setup.status !== 0) throw new Error('setup.py failed: ' + setup.stderr)
console.log(`[setup] ${group}  ${setup.stdout.trim().split('\n').join(' | ')}`)

const queues = structuredClone(REVISIONS[scenario])
let decisions = 0
const ledger = []
run(['record'])
for (;;) {
  const out = run(['decide'])
  const chosen = /chosen\s+:\s+(\S+)\s+(\S+)\s+on\s+(\S+)/.exec(out)
  const action = /^decision : (\w+)/m.exec(out)?.[1]
  if (!chosen || action !== 'patch') {
    console.log(`[stop] action ${action ?? '?'} after ${decisions} decision(s)`)
    break
  }
  const [, constraint, production, unit] = chosen
  const key = `${constraint}/${unit}`
  const queue = queues[key]
  if (!queue || queue.length === 0) {
    console.log(`[decline] ${key}: the executor has no revision left for this unit`)
    run(['decline', '--reason', 'no revision left for this unit in the self-test queue'])
    ledger.push({ decision: decisions + 1, constraint, production, unit, revision: null, declined: true })
    decisions += 1
    if (decisions > 8) throw new Error('did not terminate in 8 decisions')
    continue
  }
  const rev = queue.shift()
  decisions += 1
  const payload = {
    file: path.join(dir, 'AIM7', rev.file),
    from: rev.from,
    to: rev.to,
    rebuild: `"${PY}" "${path.join(GROUPS, 'bench.py')}" --group ${group} --mode build`,
  }
  const revFile = path.join(dir, '.rev.json')
  fs.writeFileSync(revFile, JSON.stringify(payload), 'utf8')
  const applied = run(['apply', '--rev-file', revFile])
  const line = /re-record: feasible=(\w+) violation=([\d.]+)/.exec(applied)
  const cleared = /target \S+ CLEARED/.test(applied)
  console.log(`[decision ${decisions}] ${constraint} -> ${unit} (${rev.from[0].slice(0, 48)}): ` +
    `feasible ${line?.[1]}, violation ${line?.[2]}, ${cleared ? 'cleared' : 'still binding'}`)
  ledger.push({ decision: decisions, constraint, production, unit, revision: rev.from, feasible: line?.[1] })
  if (decisions > 8) throw new Error('did not terminate in 8 decisions')
}

const status = run(['status'])
console.log(status.trim())

spawnSync(PY, [path.join(GROUPS, 'bench.py'), '--group', group, '--mode', 'matrix'],
  { encoding: 'utf8', cwd: ROOT, timeout: 3600000 })
const m = JSON.parse(fs.readFileSync(path.join(dir, 'matrix.json'), 'utf8')).summary
const auditFile = path.join(dir, 'mdo-audit.jsonl')
const audit = fs.existsSync(auditFile) ? fs.readFileSync(auditFile, 'utf8').trim().split('\n').filter(Boolean).length : 0
fs.writeFileSync(path.join(dir, 'selftest.json'), JSON.stringify({
  scenario, decisions, ledger, matrix: m, auditRecords: audit,
}, null, 1), 'utf8')
console.log(`[matrix] inside ${m.inside}/${m.cases}, under10 ${m.under10}, best ${m.best.toFixed(2)} m, ` +
  `median ${m.median.toFixed(2)} m`)
console.log(`[audit] ${audit} record(s); ${decisions} decision(s) -> selftest.json`)

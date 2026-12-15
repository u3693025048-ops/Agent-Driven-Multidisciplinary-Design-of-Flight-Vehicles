/**
 * Lifecycle test for the engine process policy.
 *
 * The behaviour under test is the one the requirement asks for:
 *   - one discipline, nothing else scheduled  -> the tool process is closed with the job;
 *   - a plan whose later units need MATLAB    -> one session is kept warm and reused,
 *                                                and closed when the plan stops needing it;
 *   - a warm session nobody uses              -> reaped by the idle TTL;
 *   - a process tree that ignores the timeout  -> killed with its children, not orphaned.
 *
 * It runs the real tools (MATLAB starts twice, about a minute in total) and compares the
 * results against the ones already in the cache, so a resident run has to reproduce the
 * one-shot answer numerically.
 *
 *   node _lifecycle_test.mjs
 */

import {
  engineLayout, engineProcessState, engineTable, runEngine,
} from './lib/engines/index.js'
import { EngineSupervisor } from './lib/engines/supervisor.js'
import { censusNow } from './lib/engines/processes.js'
import { runProcess } from './lib/engines/runner.js'
import { CONDITIONS, X0 } from './lib/params.js'

const layout = engineLayout({ packageDir: process.cwd() })
const condition = CONDITIONS.find((c) => c.id === 'A-15km') ?? CONDITIONS[0]
const ctxBase = { design: { ...X0 }, condition }

const failures = []
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures.push(name)
}
const close = (a, b, tol = 1e-9) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol
// `matlab.exe` is the launcher; `MATLAB.exe` (capitalised) is the ~1 GB session process
const matlabProcesses = () => censusNow().filter((r) => /^MATLAB\.exe$/.test(r.name))

console.log(`layout  ${layout.cache}`)
console.log(`MATLAB  ${layout.paths.matlabExe}\n`)

/* ------------------------------------------------------------------ */
/* 0. the answers the cache already holds (produced before this change) */
/* ------------------------------------------------------------------ */

const structPre = await runEngine('structure', ctxBase, layout, {})
const propPre = await runEngine('propulsion', ctxBase, layout, {})
const upstreamPre = {
  f1: structPre.result?.f1,
  omegaSp: structPre.result?.omegaSp,
  iyy: structPre.result?.iyy,
  mass: structPre.result?.mass,
  moment: propPre.result?.moment,
}
const gncPre = await runEngine('gnc', { ...ctxBase, upstream: upstreamPre }, layout, {})
for (const [unit, run] of [['structure', structPre], ['propulsion', propPre], ['gnc', gncPre]]) {
  console.log(`cache ${unit.padEnd(11)} ${run.cached ? 'hit' : `MISS (ran ${Math.round(run.ms)} ms)`}`)
}
const pre = { structure: structPre.result, propulsion: propPre.result, gnc: gncPre.result }

/* ------------------------------------------------------------------ */
/* 1. one discipline, nothing scheduled after it: close immediately    */
/* ------------------------------------------------------------------ */

const oneShot = await runEngine('structure', ctxBase, layout, { fresh: true })
check('single unit runs one-shot', oneShot.mode === 'one-shot' && oneShot.ok,
  `${oneShot.mode}, ${Math.round(oneShot.ms)} ms`)
check('single unit leaves no MATLAB process behind', matlabProcesses().length === 0,
  `${matlabProcesses().length} MATLAB.exe live`)
check('single unit result equals the cached one-shot result',
  close(oneShot.result?.f1, pre.structure?.f1) && close(oneShot.result?.mass, pre.structure?.mass),
  `f1 ${oneShot.result?.f1?.toFixed(4)} vs ${pre.structure?.f1?.toFixed(4)} Hz`)

/* ------------------------------------------------------------------ */
/* 2. a plan whose later units need MATLAB: open one session, keep it  */
/* ------------------------------------------------------------------ */

const planStarted = Date.now()
const planStart = await runEngine('structure', ctxBase, layout, {
  fresh: true,
  remaining: ['mesh', 'aero', 'propulsion', 'gnc', 'trajectory'],
})
const planStartMs = Date.now() - planStarted
check('plan start runs in a resident session', planStart.mode === 'resident' && planStart.ok,
  `${planStart.mode}, session start + unit ${(planStartMs / 1000).toFixed(1)} s, unit ${Math.round(planStart.ms)} ms`)
check('plan start leaves exactly one MATLAB session', matlabProcesses().length === 1,
  `${matlabProcesses().length} MATLAB.exe live`)

const warmState = engineProcessState(layout)
check('the session is reported with its memory',
  warmState.sessions.length === 1 && (warmState.sessions[0].rssMb ?? 0) > 500,
  `${warmState.sessions.length} session(s), ${warmState.sessions[0]?.rssMb ?? 0} MB`)
check('the decision trail says why it was kept',
  /still need MATLAB/.test(warmState.decisions.at(-1)?.reason ?? ''),
  warmState.decisions.at(-1)?.reason ?? 'none')

/* ------------------------------------------------------------------ */
/* 3. the later units reuse it, and the plan end closes it             */
/* ------------------------------------------------------------------ */

const propRun = await runEngine('propulsion', ctxBase, layout, { fresh: true, remaining: ['gnc'] })
check('second unit reuses the warm session', propRun.mode === 'resident' && propRun.ms < 20000,
  `${propRun.mode}, ${Math.round(propRun.ms)} ms`)
check('second unit result equals the cached one-shot result',
  close(propRun.result?.thrust, pre.propulsion?.thrust, 1e-6),
  `thrust ${propRun.result?.thrust?.toFixed(1)} vs ${pre.propulsion?.thrust?.toFixed(1)} N`)

const gncRun = await runEngine('gnc', { ...ctxBase, upstream: upstreamPre }, layout, {
  fresh: true, remaining: [],
})
check('third unit reuses the warm session', gncRun.mode === 'resident',
  `${gncRun.mode}, ${Math.round(gncRun.ms)} ms`)
check('third unit result equals the cached one-shot result',
  close(gncRun.result?.gm, pre.gnc?.gm, 1e-6) && close(gncRun.result?.pm, pre.gnc?.pm, 1e-6),
  `gm ${gncRun.result?.gm?.toFixed(3)} vs ${pre.gnc?.gm?.toFixed(3)} dB`)
check('the plan end closes the session', matlabProcesses().length === 0,
  `${matlabProcesses().length} MATLAB.exe live`)

/* ------------------------------------------------------------------ */
/* 4. a warm session nobody uses is reaped by the idle TTL             */
/* ------------------------------------------------------------------ */

const idleSupervisor = new EngineSupervisor({
  layout,
  table: engineTable(layout),
  config: { idleTtlMs: 3000 },
})
const fake = {
  alive: true,
  lastUsedAt: Date.now() - 6000,
  pid: 999999,
  closed: false,
  state: () => ({ runtime: 'matlab', pid: 999999, alive: true, rssMb: 0, jobs: 1, idleS: 6 }),
  async close() { this.closed = true; this.alive = false },
}
idleSupervisor.sessions.set('matlab', fake)
await idleSupervisor.reapIdle()
check('idle TTL closes an unused session', fake.closed && idleSupervisor.sessions.size === 0,
  `closed ${fake.closed}, open ${idleSupervisor.sessions.size}`)
check('the reaper records the idle close',
  /idle TTL/.test(idleSupervisor.decisions.at(-1)?.reason ?? ''),
  idleSupervisor.decisions.at(-1)?.reason ?? 'none')

/* ------------------------------------------------------------------ */
/* 5. a process tree that ignores its work is killed with its children */
/* ------------------------------------------------------------------ */

const script = [
  'import subprocess, sys, time',
  'child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])',
  'print("child=%d" % child.pid, flush=True)',
  'time.sleep(30)',
].join('\n')
const runaway = await runProcess(layout.paths.pythonExe, ['-c', script], { timeoutMs: 3000 })
const childPid = Number(/child=(\d+)/.exec(runaway.stdout ?? '')?.[1] ?? 0)
check('a timed-out job times out', runaway.timedOut === true, `${Math.round(runaway.ms)} ms`)
await new Promise((resolve) => setTimeout(resolve, 500))
const stillThere = censusNow().some((row) => row.pid === childPid)
check('the timeout kills the whole tree, not only the launcher', childPid > 0 && !stillThere,
  `child pid ${childPid || '?'} ${stillThere ? 'still alive' : 'gone'}`)

/* ------------------------------------------------------------------ */

const finalState = engineProcessState(layout)
console.log('\nfinal state')
console.log(`  live tool processes : ${finalState.totals.live} (${finalState.totals.rssMb} MB)`)
console.log(`  counters            : ${JSON.stringify(finalState.counters)}`)
for (const decision of finalState.decisions) {
  console.log(`  ${decision.at.slice(11, 19)}  ${String(decision.unit ?? decision.runtime).padEnd(11)} `
    + `${decision.action.padEnd(9)} ${decision.reason}`)
}

if (failures.length) {
  console.log(`\n${failures.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall checks passed')
}

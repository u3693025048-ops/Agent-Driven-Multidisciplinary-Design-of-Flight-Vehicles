/**
 * Solver bridge: run one external engineering tool as a job.
 *
 * Every engine follows the same contract:
 *   <workDir>/job.json    written by the caller (design, condition, parameters)
 *   <workDir>/result.json written by the solver script
 *
 * A job is cached by the digest of its inputs, because a solver call is what the
 * controller prices at 400 L1-equivalents: paying twice for the same case is the
 * mistake the offline calibration chain exists to avoid.
 */

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'

import { killTree, namedPids, sweepSurvivors } from './processes.js'

/** Stable digest of a JSON-serialisable value. */
export function digestOf(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex').slice(0, 16)
}

/** Deterministic JSON serialisation with sorted keys. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}'
}

/**
 * Run one command to completion.
 *
 * The timeout kills the process *tree*, not just the direct child: `matlab.exe` launches
 * `MATLAB.exe` (about a gigabyte) and the aerodynamic driver launches `SU2_CFD.exe`, and
 * killing only the launcher would leave the heavy process running with nothing to report
 * to. `onSpawn`/`onExit` let the supervisor register the process for the panel.
 *
 * @returns {{ code: number|null, stdout: string, stderr: string, ms: number, timedOut: boolean }}
 */
export function runProcess(exe, args, options = {}) {
  const { cwd, timeoutMs = 120000, env, input, onSpawn, onExit } = options
  return new Promise((resolveRun) => {
    const started = Date.now()
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let child
    try {
      child = spawn(exe, args, {
        cwd,
        env: { ...process.env, ...(env ?? {}) },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolveRun({ code: -1, stdout: '', stderr: String(error?.message ?? error), ms: 0, timedOut: false })
      return
    }
    if (onSpawn) onSpawn(child)
    const timer = setTimeout(() => {
      timedOut = true
      try { killTree(child.pid) } catch { /* already gone */ }
      try { child.kill('SIGKILL') } catch { /* already gone */ }
    }, timeoutMs)
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })
    child.on('error', (error) => {
      stderr += String(error?.message ?? error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (onExit) {
        try { onExit(child) } catch { /* advisory */ }
      }
      resolveRun({ code, stdout, stderr, ms: Date.now() - started, timedOut })
    })
    if (input !== undefined) {
      try { child.stdin.end(input) } catch { /* ignore */ }
    } else {
      try { child.stdin.end() } catch { /* ignore */ }
    }
  })
}

/** Whether a path exists. */
export async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * Execute one solver job through a script.
 *
 * The script receives its work directory as argv[1]; it must write
 * `result.json` there. The job is cached by the digest of `inputs`.
 *
 * `exec` takes over the execution step (the lifecycle supervisor uses it to run the
 * unit inside a warm MATLAB session), and `sidecars` names the heavy child processes a
 * one-shot job must not leave behind: any such process that did not exist before the
 * job and still exists afterwards is killed and reported in `swept`.
 *
 * @param options.engine engine id, used for the cache bucket and the record
 * @param options.script absolute path of the solver script (diagnostics only)
 * @param options.command (workDir) -> { exe, args, env } of a one-shot run
 * @param options.exec (workDir) -> runProcess-shaped result, when not spawning directly
 * @param options.sidecars image names to sweep after a one-shot job
 * @param options.baseline pids of those images taken before the job
 * @param options.inputs everything that determines the result
 * @param options.job payload written to job.json
 * @param options.cacheDir root of the cache
 * @param options.timeoutMs hard wall-clock bound
 * @returns {{ ok: boolean, cached: boolean, ms: number, result: object|null, error: string|null, log: string }}
 */
export async function runJob(options) {
  const {
    engine, inputs, job, cacheDir, timeoutMs = 180000, fresh = false, command, exec,
    sidecars = [], baseline = null,
  } = options
  const digest = digestOf(inputs)
  const bucket = join(cacheDir, engine)
  const workDir = join(bucket, digest)
  const resultPath = join(workDir, 'result.json')

  if (!fresh && await exists(resultPath)) {
    try {
      const cached = JSON.parse(await readFile(resultPath, 'utf8'))
      // A failed run must never be cached: the next call has to retry it.
      if (!cached?.error) {
        return {
          ok: true, cached: true, ms: 0, result: cached, error: null, log: 'cache hit',
          digest, workDir, swept: [],
        }
      }
    } catch {
      // fall through and recompute a corrupt entry
    }
  }

  await mkdir(workDir, { recursive: true })
  await writeFile(join(workDir, 'job.json'), JSON.stringify(job ?? inputs, null, 2), 'utf8')
  try { await rm(resultPath, { force: true }) } catch { /* ignore */ }

  const sweepBaseline = baseline ?? (sidecars.length ? namedPids(sidecars) : null)
  let run
  if (typeof exec === 'function') {
    run = await exec(workDir)
  } else {
    const { exe, args, env } = command(workDir)
    run = await runProcess(exe, args, { cwd: workDir, timeoutMs, env })
  }
  // nothing a one-shot job started may survive it: close the survivors it left behind
  const swept = sweepBaseline ? sweepSurvivors(sweepBaseline, sidecars) : []
  const notes = []
  if (swept.length) {
    notes.push(`[lifecycle] closed ${swept.length} leftover ${sidecars.join('/')} process(es): ${swept.join(', ')}`)
  }
  const log = [run.stdout?.slice(-4000), run.stderr?.slice(-4000), ...notes]
    .filter(Boolean).join('\n').trim()

  if (!await exists(resultPath)) {
    const reason = run.timedOut
      ? `timed out after ${timeoutMs} ms`
      : `no result.json (exit ${run.code})`
    return { ok: false, cached: false, ms: run.ms, result: null, error: reason, log, digest, swept }
  }
  try {
    const result = JSON.parse(await readFile(resultPath, 'utf8'))
    if (result?.error) {
      return { ok: false, cached: false, ms: run.ms, result, error: String(result.error), log, digest, swept }
    }
    result.engine = engine
    result.solverMs = run.ms
    result.digest = digest
    return {
      ok: true, cached: false, ms: run.ms, result, error: null, log, digest, workDir, swept,
      resident: run.resident === true,
    }
  } catch (error) {
    return { ok: false, cached: false, ms: run.ms, result: null, error: `unparsable result.json: ${error.message}`, log, digest, swept }
  }
}

/** Resolve a path relative to a base directory. */
export function resolveFrom(base, path) {
  return isAbsolute(path) ? path : resolve(base, path)
}

/**
 * The cached result of a job without running anything, or null.
 * The supervisor consults this before starting a resident session: a cache hit executes
 * no tool, so paying 25 s and a gigabyte to keep one warm for it would be waste.
 */
export async function cachedJobResult({ engine, inputs, cacheDir, fresh = false }) {
  if (fresh) return null
  const digest = digestOf(inputs)
  try {
    const cached = JSON.parse(await readFile(join(cacheDir, engine, digest, 'result.json'), 'utf8'))
    if (cached?.error) return null
    return { ...cached, engine, digest }
  } catch {
    return null
  }
}

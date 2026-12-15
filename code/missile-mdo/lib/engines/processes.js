/**
 * Process census and tree-kill for the external engineering tools.
 *
 * A solver job is a process *tree*, not a single process: `matlab.exe` is a thin
 * launcher whose child `MATLAB.exe` is the ~1 GB session, and an aerodynamic case is
 * `python.exe` -> `SU2_CFD.exe`. Killing only the direct child therefore leaves the
 * heavy process behind — a gigabyte of memory and a core still in use after the
 * discipline has finished. Every kill here goes through `taskkill /T /F`, and every
 * finished one-shot job is swept for survivors whose baseline was taken before the run.
 *
 * The registry also answers the panel's question "what is currently open, and how much
 * memory does it hold": `tasklist` is the only Windows API needed for that.
 */

import { spawnSync } from 'node:child_process'

const WINDOWS = process.platform === 'win32'

/** Process table cache, so a 1.5 s panel poll costs one `tasklist`. */
const CENSUS_TTL_MS = 1500
let censusCache = { at: 0, rows: [] }

/** Tool processes opened by the orchestration, by pid. */
const tracked = new Map()

/* ------------------------------------------------------------------ */
/* process table                                                       */
/* ------------------------------------------------------------------ */

function runSync(exe, args, timeoutMs = 15000) {
  try {
    const res = spawnSync(exe, args, { windowsHide: true, encoding: 'utf8', timeout: timeoutMs })
    return { code: res.status ?? 1, stdout: res.stdout ?? '', stderr: res.stderr ?? '' }
  } catch (error) {
    return { code: -1, stdout: '', stderr: String(error?.message ?? error) }
  }
}

/** Parse one `tasklist /FO CSV /NH` row: "name","pid","session","#","mem". */
function parseRow(line) {
  const m = /^"([^"]+)","(\d+)","([^"]*)","(\d+)","([^"]*)"$/.exec(line.trim())
  if (!m) return null
  const kb = Number.parseInt((m[5] ?? '').replace(/[^\d]/g, ''), 10)
  return {
    name: m[1],
    pid: Number(m[2]),
    session: m[3],
    sessionNo: Number(m[4]),
    rssMb: Number.isFinite(kb) ? Math.round(kb / 1024) : null,
  }
}

/**
 * One snapshot of the process table.
 * @param ttlMs reuse a snapshot younger than this (the panel polls every 1.5 s)
 */
export function census(ttlMs = CENSUS_TTL_MS) {
  if (!WINDOWS) return []
  const now = Date.now()
  if (now - censusCache.at < ttlMs) return censusCache.rows
  const { stdout } = runSync('tasklist', ['/FO', 'CSV', '/NH'])
  const rows = []
  for (const line of stdout.split(/\r?\n/)) {
    const row = parseRow(line)
    if (row) rows.push(row)
  }
  censusCache = { at: now, rows }
  return rows
}

/** Force a fresh process table (used right after a kill). */
export function censusNow() {
  censusCache = { at: 0, rows: [] }
  return census(0)
}

/** Whether an image name matches one of the names (".exe" optional, case-insensitive). */
export function nameMatches(name, names) {
  const bare = String(name).toLowerCase().replace(/\.exe$/, '')
  return names.some((n) => String(n).toLowerCase().replace(/\.exe$/, '') === bare)
}

/** Pids of the named images. */
export function namedPids(names, table = null) {
  const rows = table ?? census(0)
  return rows.filter((r) => nameMatches(r.name, names)).map((r) => r.pid)
}

/** Total resident memory of one pid plus the named sidecars it owns (MB). */
export function rssMbOf(pid, memNames = [], excludePids = []) {
  const rows = census()
  const skip = new Set(excludePids)
  let total = 0
  let found = false
  for (const row of rows) {
    if (row.rssMb == null) continue
    if (row.pid === pid) { total += row.rssMb; found = true; continue }
    if (memNames.length && !skip.has(row.pid) && nameMatches(row.name, memNames)) {
      total += row.rssMb
      found = true
    }
  }
  return found ? total : null
}

/* ------------------------------------------------------------------ */
/* kills                                                               */
/* ------------------------------------------------------------------ */

/**
 * Kill a process and its whole tree.
 * @returns {{ ok: boolean, stderr: string }}
 */
export function killTree(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return { ok: false, stderr: 'invalid pid' }
  if (!WINDOWS) {
    try {
      process.kill(pid, 'SIGKILL')
      return { ok: true, stderr: '' }
    } catch (error) {
      return { ok: false, stderr: String(error?.message ?? error) }
    }
  }
  const res = runSync('taskkill', ['/PID', String(pid), '/T', '/F'])
  return { ok: res.code === 0, stderr: res.stderr.trim() }
}

/**
 * Pids of the named images that appeared since `baseline`.
 * This is how a one-shot job proves it released its sidecars.
 */
export function survivors(baseline, names) {
  const before = new Set(baseline ?? [])
  return censusNow()
    .filter((row) => nameMatches(row.name, names) && !before.has(row.pid))
    .map((row) => row.pid)
}

/** Kill every survivor of a one-shot job; returns the pids that were swept. */
export function sweepSurvivors(baseline, names) {
  if (!names?.length) return []
  const pids = survivors(baseline, names)
  for (const pid of pids) killTree(pid)
  if (pids.length) censusNow()
  return pids
}

/* ------------------------------------------------------------------ */
/* registry                                                            */
/* ------------------------------------------------------------------ */

/** Note one live tool process. */
export function track(pid, meta = {}) {
  if (!Number.isFinite(pid) || pid <= 0) return null
  const now = Date.now()
  const entry = {
    ...meta,
    pid,
    engine: meta.engine ?? null,
    tool: meta.tool ?? null,
    mode: meta.mode ?? 'one-shot',
    since: now,
    lastJobAt: now,
    jobs: 0,
  }
  tracked.set(pid, entry)
  return entry
}

/** Forget one process (it has exited). */
export function untrack(pid) {
  return tracked.delete(pid)
}

/** Mark one process as just used, and count the job. */
export function touch(pid) {
  const entry = tracked.get(pid)
  if (!entry) return null
  entry.lastJobAt = Date.now()
  entry.jobs = (entry.jobs ?? 0) + 1
  return entry
}

/** Everything still registered. */
export function trackedEntries() {
  return [...tracked.values()]
}

/**
 * Registry view for the panel: only processes that are actually alive, each with its
 * memory, age and idle time.
 */
export function trackedSnapshot() {
  const rows = census()
  const byPid = new Map(rows.map((r) => [r.pid, r]))
  const now = Date.now()
  const live = []
  for (const entry of tracked.values()) {
    const row = byPid.get(entry.pid)
    if (!row) {
      tracked.delete(entry.pid)
      continue
    }
    live.push({
      pid: entry.pid,
      engine: entry.engine,
      tool: entry.tool ?? row.name,
      label: entry.label ?? null,
      mode: entry.mode,
      alive: true,
      rssMb: entry.memNames?.length
        ? rssMbOf(entry.pid, entry.memNames, entry.memBaseline ?? [])
        : row.rssMb,
      ageS: Math.round((now - entry.since) / 1000),
      idleS: Math.round((now - entry.lastJobAt) / 1000),
      jobs: entry.jobs ?? 0,
    })
  }
  return live
}

/** Kill every tracked process, synchronously (used by the process exit hook). */
export function killAllSync() {
  const pids = [...tracked.keys()]
  for (const pid of pids) {
    try { runSync('taskkill', ['/PID', String(pid), '/T', '/F'], 5000) } catch { /* best effort */ }
  }
  tracked.clear()
  return pids
}

// A Host that exits must not leave a MATLAB session behind: the exit hook is
// synchronous because 'exit' handlers cannot await, and `taskkill` is synchronous.
process.once('exit', () => {
  if (tracked.size > 0) killAllSync()
})

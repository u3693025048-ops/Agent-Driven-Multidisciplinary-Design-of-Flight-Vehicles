/**
 * Process lifecycle supervisor for the capability units.
 *
 * Every unit is executed through here. The supervisor decides, for each job, whether
 * the tool runs as a one-shot process (start, compute, exit) or inside a resident
 * session that is kept warm because a later unit of the same plan still needs it; and
 * after the job it applies the policy of `lifecycle.js`: close now, or keep for later.
 *
 * The accounting is the point as much as the behaviour: `state()` reports what is open,
 * how much memory it holds, when it was last used, and why it was kept or closed, so the
 * panel and `mdo_processes` can show that nothing is left running for nothing.
 */

import { namedPids, track, trackedSnapshot, untrack } from './processes.js'
import { cachedJobResult, runJob, runProcess } from './runner.js'
import { DEFAULT_LIFECYCLE, describePolicy, fateOf, runtimeOf } from './lifecycle.js'
import { MatlabSession } from './matlab_session.js'

export class EngineSupervisor {
  /**
   * @param options.layout  resolved engine layout (see engineLayout)
   * @param options.table   engine table of that layout (see engineTable)
   * @param options.config  lifecycle configuration
   */
  constructor({ layout, table, config = {} }) {
    this.layout = layout
    this.table = table
    this.config = { ...DEFAULT_LIFECYCLE, ...(config ?? {}) }
    this.sessions = new Map()
    this.decisions = []
    this.counters = {
      runs: 0, warmStarted: 0, warmReused: 0, closed: 0, swept: 0, fallbacks: 0, cached: 0,
    }
    this.disabled = new Set()
    this.last = null
    this.reaper = null
  }

  /** Adopt a new lifecycle configuration (the bundle may change it at runtime). */
  configure(config = {}) {
    this.config = { ...this.config, ...(config ?? {}) }
    return this
  }

  /* ---------------- decisions ---------------- */

  /** Record one lifecycle decision. */
  note(entry) {
    const record = { at: new Date().toISOString(), ...entry }
    this.decisions.push(record)
    if (this.decisions.length > 40) this.decisions.shift()
    return record
  }

  /** Units of the plan that still need the runtime of `unitId`. */
  later(unitId, remaining) {
    const runtime = runtimeOf(unitId)
    if (!runtime) return []
    return (remaining ?? []).filter((u) => u !== unitId && runtimeOf(u)?.kind === runtime.kind)
  }

  /**
   * Whether this job may run inside a warm session: either one is already alive, or a
   * later unit of the plan needs the same tool — a resident session is only started
   * when it will actually be reused.
   */
  wantsWarm(unitId, remaining) {
    const runtime = runtimeOf(unitId)
    if (!runtime?.resident || !this.config.resident) return false
    if (this.disabled.has(runtime.kind)) return false
    if (this.sessions.has(runtime.kind)) return true
    return this.later(unitId, remaining).length > 0
  }

  /* ---------------- sessions ---------------- */

  /**
   * The live session of a runtime, starting one when needed and admissible.
   * A session that cannot start is not retried for the rest of this supervisor's life:
   * the units fall back to one-shot processes, which is always correct, only slower.
   */
  async sessionFor(runtime, unitId) {
    const existing = this.sessions.get(runtime.kind)
    if (existing?.alive) return existing
    if (existing) {
      const pid = existing.pid
      const rssMb = existing.state().rssMb
      this.sessions.delete(runtime.kind)
      await existing.close('the session died between two units')
      this.note({
        unit: unitId, runtime: runtime.kind, action: 'close', pid, rssMb,
        reason: 'the session died between two units',
      })
    }
    if (runtime.kind !== 'matlab') return null
    await this.evictFor(runtime.kind)

    const session = new MatlabSession({
      exe: this.layout.paths.matlabExe,
      solversDir: this.layout.solvers,
      rootDir: this.layout.sessions,
      idleTimeoutMs: this.config.matlabIdleTimeoutMs,
      readyTimeoutMs: this.config.matlabReadyTimeoutMs,
      memoryNames: runtime.memoryNames,
    })
    try {
      const info = await session.start()
      this.sessions.set(runtime.kind, session)
      this.counters.warmStarted++
      this.armReaper()
      this.note({
        unit: unitId, runtime: runtime.kind, action: 'start', pid: info.pid,
        version: info.version,
        reason: 'a later unit of this plan still needs MATLAB, so one session is kept warm',
      })
      return session
    } catch (error) {
      this.disabled.add(runtime.kind)
      this.counters.fallbacks++
      this.note({
        unit: unitId, runtime: runtime.kind, action: 'fallback',
        reason: `${error.message} — the remaining units run one-shot`,
      })
      return null
    }
  }

  /** Keep at most `maxWarm` sessions: the least recently used one is closed first. */
  async evictFor(kind) {
    const limit = Math.max(1, this.config.maxWarm ?? 1)
    while (this.sessions.size >= limit) {
      const oldest = [...this.sessions.entries()]
        .sort((a, b) => (a[1].lastUsedAt ?? 0) - (b[1].lastUsedAt ?? 0))[0]
      if (!oldest || oldest[0] === kind) break
      const [key, session] = oldest
      const pid = session.pid
      const rssMb = session.state().rssMb
      await session.close(`warm-session limit ${limit} reached`)
      this.sessions.delete(key)
      this.counters.closed++
      this.note({ runtime: key, action: 'close', pid, rssMb, reason: `warm-session limit ${limit} reached` })
    }
  }

  /** Close a warm session once the plan no longer needs it. */
  async settle(unitId, remaining) {
    const runtime = runtimeOf(unitId)
    if (!runtime?.resident) return null
    const session = this.sessions.get(runtime.kind)
    if (!session) return null
    const fate = fateOf(unitId, remaining, this.config)
    if (fate.keep) {
      this.note({
        unit: unitId, runtime: runtime.kind, action: 'keep', pid: session.pid,
        rssMb: session.state().rssMb, reason: fate.reason,
      })
      return fate
    }
    const pid = session.pid
    const rssMb = session.state().rssMb
    await session.close(fate.reason)
    this.sessions.delete(runtime.kind)
    this.counters.closed++
    this.note({ unit: unitId, runtime: runtime.kind, action: 'close', pid, rssMb, reason: fate.reason })
    return fate
  }

  /** Idle reaper: a warm session that is not used within the TTL is closed. */
  armReaper() {
    if (this.reaper) return
    this.reaper = setInterval(() => { void this.reapIdle() }, 5000)
    this.reaper.unref?.()
  }

  async reapIdle() {
    const ttl = this.config.idleTtlMs
    for (const [kind, session] of [...this.sessions]) {
      if (!session.alive) {
        this.sessions.delete(kind)
        continue
      }
      const idleMs = Date.now() - (session.lastUsedAt ?? Date.now())
      if (idleMs <= ttl) continue
      const pid = session.pid
      const rssMb = session.state().rssMb
      await session.close(`idle for ${Math.round(idleMs / 1000)} s`)
      this.sessions.delete(kind)
      this.counters.closed++
      this.note({
        runtime: kind, action: 'close', pid, rssMb,
        reason: `idle TTL of ${Math.round(ttl / 1000)} s reached`,
      })
    }
    if (this.sessions.size === 0 && this.reaper) {
      clearInterval(this.reaper)
      this.reaper = null
    }
  }

  /* ---------------- execution ---------------- */

  /**
   * Run one capability unit under the lifecycle policy.
   * @param unitId  design|geometry|structure|mesh|aero|propulsion|gnc|trajectory|optimization
   * @param ctx     engine inputs (design, condition, upstream, ...)
   * @param options { fresh, timeoutMs, remaining, ... }
   */
  async run(unitId, ctx, options = {}) {
    const entry = this.table[unitId]
    if (!entry) {
      return { ok: false, cached: false, ms: 0, result: null, error: `no engine registered for "${unitId}"`, log: '', digest: null }
    }
    const runtime = runtimeOf(unitId)
    const remaining = Array.isArray(options.remaining) ? options.remaining : []
    const timeoutMs = options.timeoutMs ?? entry.timeoutMs
    const inputs = entry.inputs(ctx)
    const job = { ...entry.job(ctx), unit: unitId }

    // A cached job executes no tool, so no session is started for it; a session that is
    // already warm is still reused, and the policy still settles its fate afterwards.
    const hadSession = this.sessions.has(runtime?.kind)
    const cached = await cachedJobResult({
      engine: unitId, inputs, cacheDir: this.layout.cache, fresh: options.fresh === true,
    })
    const warm = this.sessions.get(runtime?.kind)
      ?? (cached ? null : (this.wantsWarm(unitId, remaining) ? await this.sessionFor(runtime, unitId) : null))
    const session = warm ?? null
    const mode = cached ? 'cache' : (session ? 'resident' : 'one-shot')
    const sidecars = session ? [] : (runtime?.sidecarNames ?? [])
    const baseline = sidecars.length ? namedPids(sidecars) : null

    const exec = session
      ? (workDir) => session.exec(runtime.fn, workDir, timeoutMs)
      : (workDir) => {
        const { exe, args, env } = entry.command(workDir, ctx)
        return runProcess(exe, args, {
          cwd: workDir,
          timeoutMs,
          env,
          onSpawn: (child) => track(child.pid, { engine: unitId, tool: entry.tool, mode: 'one-shot' }),
          onExit: (child) => untrack(child.pid),
        })
      }

    this.counters.runs++
    this.last = { unit: unitId, mode, at: new Date().toISOString() }
    const decisionBefore = this.decisions.length
    let result = null
    try {
      result = await runJob({
        engine: unitId,
        inputs,
        job,
        cacheDir: this.layout.cache,
        timeoutMs,
        fresh: options.fresh === true,
        exec,
        sidecars,
        baseline,
      })
    } finally {
      // the policy is applied whether the job succeeded, failed or timed out
      await this.settle(unitId, remaining)
      if (session && hadSession) this.counters.warmReused++
      this.counters.cached += result?.cached ? 1 : 0
      this.counters.swept += result?.swept?.length ?? 0
    }

    // the decision this job produced, not the one a previous unit left behind
    const lifecycle = this.decisions.slice(decisionBefore).at(-1) ?? null
    return {
      ...result,
      mode,
      resident: Boolean(session) && !cached,
      lifecycle,
    }
  }

  /** Close the tool process of one unit, or every one, on request. */
  async close(target = 'all') {
    if (target === 'all' || target == null) {
      const result = await this.releaseAll('closed on request')
      if (result.closed.length === 0) result.reason = 'no engineering software is running'
      return result
    }
    const runtime = runtimeOf(target)
    const session = runtime ? this.sessions.get(runtime.kind) : null
    if (!session) return { closed: [], reason: `no open tool process for ${target}` }
    const pid = session.pid
    const rssMb = session.state().rssMb
    await session.close('closed on request')
    this.sessions.delete(runtime.kind)
    this.counters.closed++
    this.note({ unit: target, runtime: runtime.kind, action: 'close', pid, rssMb, reason: 'closed on request' })
    return { closed: [{ runtime: runtime.kind, pid, rssMb }], reason: `closed the ${runtime.tool} process of ${target}` }
  }

  /** Close everything: end of a plan, plugin shutdown, host exit. */
  async releaseAll(reason = 'plan complete') {
    const closed = []
    for (const [kind, session] of [...this.sessions]) {
      const pid = session.pid
      const rssMb = session.state().rssMb
      await session.close(reason)
      this.sessions.delete(kind)
      this.counters.closed++
      closed.push({ runtime: kind, pid, rssMb })
      this.note({ runtime: kind, action: 'close', pid, rssMb, reason })
    }
    if (this.reaper) {
      clearInterval(this.reaper)
      this.reaper = null
    }
    return { closed, reason }
  }

  /* ---------------- reporting ---------------- */

  /** Panel view: policy, open sessions, live tool processes and the decision trail. */
  state() {
    const live = trackedSnapshot()
    const sessions = [...this.sessions.values()].map((session) => session.state())
    const rss = live.reduce((sum, process) => sum + (process.rssMb ?? 0), 0)
    return {
      policy: describePolicy(this.config),
      sessions,
      live,
      totals: { live: live.length, rssMb: rss },
      counters: { ...this.counters },
      last: this.last,
      decisions: this.decisions.slice(-10),
    }
  }
}

/* ---------------- one-shot process registration ---------------- */

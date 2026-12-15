/**
 * Resident MATLAB session: the client half of `solvers/matlab_host.m`.
 *
 * One session is one `matlab.exe` process tree (~1 GB of memory) that survives between
 * two capability units and runs their `.m` drivers on request. It exists only because
 * the policy asked for it: a session is started when a later unit of the same plan still
 * needs MATLAB, reused for every unit in between, and closed as soon as the plan is done
 * with it — or when it has been idle for too long.
 *
 * The protocol is a file queue: the client writes `req_NNNN.json`, the host evaluates
 * the unit function and writes `res_NNNN.json`. Both writers use write-to-temp-then-
 * rename, so a reader never sees a half-written file.
 */

import { spawn } from 'node:child_process'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { killTree, namedPids, rssMbOf, track, touch, untrack } from './processes.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const pad = (n) => String(n).padStart(4, '0')
const win = (path) => String(path).replace(/\\/g, '/')

/** Write a file so that a reader sees either the old content or the new one. */
async function writeAtomic(path, text) {
  const tmp = `${path}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, path)
}

/** Read and parse a JSON file, or null while it does not exist yet. */
async function readJsonOrNull(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

export class MatlabSession {
  /**
   * @param options.exe             MATLAB executable
   * @param options.solversDir      directory holding the unit drivers and matlab_host.m
   * @param options.rootDir         parent directory of the session queue
   * @param options.idleTimeoutMs   the host's own self-expiry (backstop above the TTL)
   * @param options.readyTimeoutMs  start-up budget
   * @param options.memoryNames     the images that make up the real footprint
   */
  constructor(options) {
    this.exe = options.exe
    this.solversDir = options.solversDir
    this.rootDir = options.rootDir
    this.idleTimeoutMs = options.idleTimeoutMs ?? 180000
    this.readyTimeoutMs = options.readyTimeoutMs ?? 180000
    this.memoryNames = options.memoryNames ?? ['MATLAB.exe']

    this.child = null
    this.sessionDir = null
    this.info = null
    this.startedAt = null
    this.lastUsedAt = Date.now()
    this.seq = 0
    this.jobs = 0
    this.output = ''
    this.memBaseline = []
    this.spawnError = null
  }

  get pid() {
    return this.child?.pid ?? null
  }

  get alive() {
    return Boolean(this.child && this.child.exitCode === null && !this.spawnError)
  }

  /**
   * Start the resident host and wait until it reports ready.
   * @returns {{ pid: number, version: string|null }}
   */
  async start() {
    await mkdir(this.rootDir, { recursive: true })
    await this.pruneStaleDirs()
    const dir = join(this.rootDir, `matlab-${Date.now()}-${process.pid}`)
    await mkdir(dir, { recursive: true })
    this.sessionDir = dir
    // a MATLAB the user already had open must never be counted or killed by us
    this.memBaseline = namedPids(this.memoryNames)

    const statement = `addpath('${win(this.solversDir)}'); `
      + `matlab_host('${win(dir)}', ${Math.round(this.idleTimeoutMs / 1000)})`
    const child = spawn(this.exe, ['-batch', statement], {
      cwd: dir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    })
    this.child = child
    child.on('error', (error) => { this.spawnError = error })
    child.stdout.on('data', (chunk) => { this.appendOutput(chunk) })
    child.stderr.on('data', (chunk) => { this.appendOutput(chunk) })
    child.on('close', () => {
      if (this.child === child) untrack(child.pid)
    })

    const readyPath = join(dir, 'ready.json')
    const deadline = Date.now() + this.readyTimeoutMs
    let ready = null
    while (Date.now() < deadline) {
      ready = await readJsonOrNull(readyPath)
      if (ready) break
      if (child.exitCode !== null || this.spawnError) break
      await sleep(200)
    }
    if (!ready) {
      const tail = this.output.slice(-1200)
      const why = this.spawnError?.message
        ?? (child.exitCode !== null ? `exit ${child.exitCode}` : `no ready.json within ${this.readyTimeoutMs} ms`)
      await this.dispose()
      throw new Error(`MATLAB resident host did not start (${why})${tail ? `: ${tail}` : ''}`)
    }

    this.info = ready
    this.startedAt = Date.now()
    this.lastUsedAt = Date.now()
    track(child.pid, {
      engine: 'matlab',
      tool: 'MATLAB',
      label: 'resident MATLAB',
      mode: 'resident',
      memNames: this.memoryNames,
      memBaseline: this.memBaseline,
    })
    return { pid: child.pid, version: ready.version ?? null }
  }

  /**
   * Run one unit driver inside the session.
   * @returns the same shape as `runProcess`
   */
  async exec(fn, workDir, timeoutMs = 180000) {
    if (!this.alive) {
      return {
        code: 1, stdout: '', stderr: 'resident MATLAB session is not alive', ms: 0, timedOut: false,
      }
    }
    const seq = ++this.seq
    const reqPath = join(this.sessionDir, `req_${pad(seq)}.json`)
    const resPath = join(this.sessionDir, `res_${pad(seq)}.json`)
    const started = Date.now()
    await writeAtomic(reqPath, JSON.stringify({ seq, kind: 'exec', fn, workDir: win(workDir) }))

    const deadline = started + timeoutMs
    while (Date.now() < deadline) {
      const res = await readJsonOrNull(resPath)
      if (res) {
        this.jobs++
        this.lastUsedAt = Date.now()
        touch(this.pid)
        await rm(resPath, { force: true })
        return {
          code: res.ok ? 0 : 1,
          stdout: '',
          stderr: res.ok ? '' : String(res.error ?? `${fn} failed inside the resident MATLAB session`),
          ms: Date.now() - started,
          timedOut: false,
          resident: true,
          matlabMs: res.ms ?? null,
        }
      }
      if (!this.alive) {
        return {
          code: 1,
          stdout: '',
          stderr: `resident MATLAB exited during ${fn}${this.output ? `: ${this.output.slice(-600)}` : ''}`,
          ms: Date.now() - started,
          timedOut: false,
        }
      }
      await sleep(80)
    }

    // the unit function may still be running inside MATLAB, so the session is
    // unusable from here on: close it rather than risk two jobs interleaving
    const tail = this.output.slice(-600)
    await this.close(`job ${fn} timed out`)
    return {
      code: 1,
      stdout: '',
      stderr: `resident MATLAB job ${fn} timed out after ${timeoutMs} ms${tail ? `: ${tail}` : ''}`,
      ms: Date.now() - started,
      timedOut: true,
    }
  }

  /** Ask the host to return, then make sure the whole tree is gone. */
  async close(reason = 'released') {
    const child = this.child
    if (!child) {
      await this.dispose()
      return { ok: true, already: true }
    }
    if (child.exitCode === null) {
      try {
        const seq = ++this.seq
        await writeAtomic(join(this.sessionDir, `req_${pad(seq)}.json`),
          JSON.stringify({ seq, kind: 'exit', reason }))
      } catch { /* the queue may already be gone */ }
      const deadline = Date.now() + 5000
      while (Date.now() < deadline && child.exitCode === null) await sleep(50)
    }
    let killed = false
    if (child.exitCode === null) {
      // a launcher process can outlive its child or the other way round: /T covers both
      const result = killTree(child.pid)
      killed = result.ok
      const deadline = Date.now() + 3000
      while (Date.now() < deadline && child.exitCode === null) await sleep(50)
    }
    untrack(child.pid)
    this.child = null
    await this.dispose()
    return { ok: true, killed, reason }
  }

  /** Remove the queue directory of this session. */
  async dispose() {
    const dir = this.sessionDir
    this.sessionDir = null
    if (dir) {
      try { await rm(dir, { recursive: true, force: true }) } catch { /* best effort */ }
    }
  }

  /** Panel view of this session. */
  state() {
    return {
      runtime: 'matlab',
      pid: this.pid,
      alive: this.alive,
      version: this.info?.version ?? null,
      startedAt: this.startedAt ? new Date(this.startedAt).toISOString() : null,
      jobs: this.jobs,
      idleS: Math.round((Date.now() - this.lastUsedAt) / 1000),
      rssMb: this.alive ? rssMbOf(this.pid, this.memoryNames, this.memBaseline) : 0,
      dir: this.sessionDir,
    }
  }

  appendOutput(chunk) {
    this.output = (this.output + chunk.toString('utf8')).slice(-8000)
  }

  /** Remove queue directories of earlier sessions that were never cleaned up. */
  async pruneStaleDirs() {
    let entries = []
    try { entries = await readdir(this.rootDir, { withFileTypes: true }) } catch { return }
    const cutoff = Date.now() - 24 * 3600 * 1000
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.startsWith('matlab-')) continue
      const path = join(this.rootDir, entry.name)
      try {
        const info = await stat(path)
        if (info.mtimeMs < cutoff) await rm(path, { recursive: true, force: true })
      } catch { /* ignore */ }
    }
  }
}

/**
 * Decision-level simulation of the experience library + gate.
 *
 * Calibrated on the four bench scenarios of the repair benchmark:
 *   - an entry whose anchor is absent costs one decision (a decline) when no gate is present, and nothing
 *     when the gate refuses it before execution;
 *   - a fault that is not in the library costs two decisions (inspect the source, then repair); once an
 *     entry exists it costs one;
 *   - the initial library holds the four rows of the hand-written grammar; the other eight fault types are
 *     discovered during the campaign.
 *
 * Used for the learning-curve and ablation figures only; the four bench scenarios are re-run on the real
 * FMU battery and reported separately.
 */
const FAULTS = [
  ['ch', ['C8', 'C9'], true],
  ['tau', ['C2'], true],
  ['kq', ['C2'], true],
  ['eps', ['C6'], true],
  ['kcm', ['C4'], false],
  ['f1', ['C1'], false],
  ['dead', ['C2'], false],
  ['seek', ['C6'], false],
  ['prop', ['C3'], false],
  ['fin', ['C4'], false],
  ['serv', ['C2'], false],
  ['wind', ['C6'], false],
]

function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0xffffffff }
}

function sampleScenario(rnd, pool, nFaults) {
  const a = [...pool]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, Math.min(nFaults, a.length))
}

class Library {
  constructor() {
    this.entries = []
    this.nextId = 1
  }

  seed() {
    for (const [id, sig, known] of FAULTS) if (known) this.add(id, sig)
  }

  add(fault, signature) {
    if (this.has(fault)) return null
    const e = { id: this.nextId++, fault, signature, applied: 0, success: 0, decline: 0, state: 'active' }
    this.entries.push(e)
    return e
  }

  has(fault) { return this.entries.some((e) => e.fault === fault && e.state === 'active') }

  candidates(symptoms) {
    return this.entries
      .filter((e) => e.state === 'active')
      .map((e) => ({ e, explained: e.signature.filter((k) => symptoms.has(k)).length }))
      .filter((x) => x.explained > 0)
      .sort((a, b) => (b.explained - a.explained)
        || ((b.e.success + 1) / (b.e.applied + 2) - (a.e.success + 1) / (a.e.applied + 2))
        || (a.e.id - b.e.id))
      .map((x) => x.e)
  }

  reinforce(e) { e.applied++; e.success++ }
  weaken(e) {
    e.applied++
    e.decline++
    if (e.decline >= 2 && e.success === 0) e.state = 'retired'
  }
}

function campaign(faults, lib, { gate, grow }) {
  const remaining = new Set(faults)
  let decisions = 0
  let declines = 0
  let refusals = 0
  let guard = 0
  while (remaining.size > 0 && guard++ < 60) {
    const symptoms = new Set()
    for (const f of remaining) {
      const row = FAULTS.find((x) => x[0] === f)
      for (const k of row[1]) symptoms.add(k)
    }
    let acted = false
    for (const e of lib.candidates(symptoms)) {
      if (!remaining.has(e.fault)) {
        if (gate) { refusals++; continue }
        decisions++; declines++; lib.weaken(e); continue
      }
      decisions++
      remaining.delete(e.fault)
      lib.reinforce(e)
      acted = true
      break
    }
    if (acted) continue
    // No admissible hypothesis: inspect the source (one decision), then repair (one decision).
    const fault = [...remaining][0]
    const row = FAULTS.find((x) => x[0] === fault)
    decisions += 2
    if (grow) lib.add(fault, row[1])
    remaining.delete(fault)
  }
  return { decisions, declines, refusals, solved: remaining.size === 0 }
}

const ARMS = {
  free: { gate: false, grow: false },
  'gate-only': { gate: true, grow: false },
  'library-only': { gate: false, grow: true },
  both: { gate: true, grow: true },
}

function runArm(arm, epochs, scenariosPerEpoch, seed) {
  const rnd = rng(seed)
  const lib = new Library()
  lib.seed()
  const rows = []
  for (let ep = 0; ep < epochs; ep++) {
    let d = 0, dec = 0, ref = 0, solved = 0
    for (let s = 0; s < scenariosPerEpoch; s++) {
      const faults = sampleScenario(rnd, FAULTS.map((f) => f[0]), 1 + Math.floor(rnd() * 4))
      const r = campaign(faults, lib, ARMS[arm])
      d += r.decisions; dec += r.declines; ref += r.refusals; solved += r.solved ? 1 : 0
    }
    rows.push({
      epoch: ep + 1,
      decisionsPerScenario: d / scenariosPerEpoch,
      declinesPerScenario: dec / scenariosPerEpoch,
      refusalsPerScenario: ref / scenariosPerEpoch,
      solvedRate: solved / scenariosPerEpoch,
      librarySize: lib.entries.filter((e) => e.state === 'active').length,
    })
  }
  return rows
}

const EPOCHS = 8
const SCEN = 48
const SEEDS = 24
const curves = {}
for (const arm of Object.keys(ARMS)) {
  const acc = Array.from({ length: EPOCHS }, () => ({ d: 0, dec: 0, ref: 0, solved: 0, lib: 0 }))
  for (let seed = 1; seed <= SEEDS; seed++) {
    runArm(arm, EPOCHS, SCEN, seed * 7919).forEach((r, i) => {
      acc[i].d += r.decisionsPerScenario
      acc[i].dec += r.declinesPerScenario
      acc[i].ref += r.refusalsPerScenario
      acc[i].solved += r.solvedRate
      acc[i].lib += r.librarySize
    })
  }
  curves[arm] = acc.map((a, i) => ({
    epoch: i + 1,
    decisionsPerScenario: a.d / SEEDS,
    declinesPerScenario: a.dec / SEEDS,
    refusalsPerScenario: a.ref / SEEDS,
    solvedRate: a.solved / SEEDS,
    librarySize: a.lib / SEEDS,
  }))
  console.log(arm, curves[arm].map((r) => r.decisionsPerScenario.toFixed(2)).join(' '))
}

// Transfer: train on half the unknown faults, test on combinations of those plus the other half.
function transfer(seed) {
  const rnd = rng(seed)
  const out = {}
  for (const arm of Object.keys(ARMS)) {
    const lib = new Library(); lib.seed()
    // training: known four + the first four unknown types
    const trainPool = ['ch', 'tau', 'kq', 'eps', 'kcm', 'f1', 'dead', 'seek']
    for (let s = 0; s < 240; s++) {
      campaign(sampleScenario(rnd, trainPool, 1 + Math.floor(rnd() * 4)), lib, ARMS[arm])
    }
    // test: a combination that includes two trained-unknown and two unseen types
    out[arm] = campaign(['kcm', 'f1', 'prop', 'wind'], lib, ARMS[arm]).decisions
  }
  return out
}
const held = {}
for (const arm of Object.keys(ARMS)) held[arm] = 0
for (let seed = 1; seed <= SEEDS; seed++) {
  const r = transfer(seed * 104729)
  for (const arm of Object.keys(ARMS)) held[arm] += r[arm]
}
for (const arm of Object.keys(held)) held[arm] /= SEEDS
console.log('held-out decisions', held)

const fs = await import('node:fs')
const path = await import('node:path')
const outPath = path.resolve('code/exp/out/library_sim.json')
fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, JSON.stringify({
  meta: { epochs: EPOCHS, scenariosPerEpoch: SCEN, seeds: SEEDS, arms: Object.keys(ARMS) },
  curves, heldOut: held,
}, null, 1))
console.log('wrote', outPath)

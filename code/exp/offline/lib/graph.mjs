/**
 * Offline calibration campaign: the executable workflow graph.
 *
 * The nine capability units are nodes of a directed acyclic graph whose edges are
 * named port bindings. A topology descriptor declares the nodes, their ports and
 * the fidelity at which each is invoked; `compile` turns it into an execution
 * order; `execute` runs each node whose declared inputs have changed and re-uses
 * the cached artefact of every node whose inputs are unchanged.
 *
 * This is what makes a patch physical: replacing a node, inserting a check,
 * re-sequencing two nodes or changing the fidelity of one node changes which
 * solver calls are actually made, and therefore the cost and the answer.
 */
import { createHash } from 'node:crypto'

export function digestOf(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(digestOf).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + digestOf(value[k])).join(',') + '}'
}

/**
 * Build a topology descriptor.
 * @param nodes  [{ id, unit, in: {port: sourceKey}, out: [names], level, params }]
 *               `in` maps an input port to either a literal (`lit:...`) or the
 *               `nodeId.port` of an upstream node.
 */
export function descriptor(nodes) {
  return { nodes: nodes.map((n) => ({ ...n })) }
}

/** Structural validation: unique ids, resolvable edges, no cycle. */
export function validate(desc, registry) {
  const problems = []
  const ids = new Set()
  for (const n of desc.nodes) {
    if (ids.has(n.id)) problems.push(`duplicate node id "${n.id}"`)
    ids.add(n.id)
    if (!registry[n.unit]) problems.push(`unit "${n.unit}" is not registered`)
  }
  for (const n of desc.nodes) {
    for (const [port, src] of Object.entries(n.in ?? {})) {
      if (typeof src !== 'string' || src.startsWith('lit:')) continue
      const [up, upPort] = src.split('.')
      if (!ids.has(up)) problems.push(`${n.id}.${port} reads missing node "${up}"`)
      else {
        const node = desc.nodes.find((x) => x.id === up)
        if (!(node.out ?? []).includes(upPort)) {
          problems.push(`${n.id}.${port} reads "${up}.${upPort}" which the node does not publish`)
        }
      }
    }
  }
  // cycle check by depth-first colouring
  const colour = new Map()
  const visit = (id, stack) => {
    if (colour.get(id) === 'grey') { problems.push(`cycle: ${stack.concat(id).join(' -> ')}`); return }
    if (colour.get(id) === 'black') return
    colour.set(id, 'grey')
    const node = desc.nodes.find((x) => x.id === id)
    for (const src of Object.values(node.in ?? {})) {
      if (typeof src !== 'string' || src.startsWith('lit:')) continue
      visit(src.split('.')[0], stack.concat(id))
    }
    colour.set(id, 'black')
  }
  for (const n of desc.nodes) visit(n.id, [])
  return problems
}

/** Topological order of the descriptor. */
export function compile(desc) {
  const order = []
  const depth = new Map()
  const depthOf = (id) => {
    if (depth.has(id)) return depth.get(id)
    const node = desc.nodes.find((x) => x.id === id)
    let d = 0
    for (const src of Object.values(node.in ?? {})) {
      if (typeof src !== 'string' || src.startsWith('lit:')) continue
      d = Math.max(d, depthOf(src.split('.')[0]) + 1)
    }
    depth.set(id, d)
    return d
  }
  for (const n of desc.nodes) depthOf(n.id)
  return desc.nodes.map((n) => n.id).sort((a, b) => depth.get(a) - depth.get(b) || (a < b ? -1 : 1))
    .map((id) => desc.nodes.find((n) => n.id === id))
}

/**
 * Execute a compiled descriptor.
 *
 * @param order   output of `compile`
 * @param ctx     { design, condition, executors, cache, onNode }
 * @param cache   Map keyed by node digest -> artefact; survives a patch, so an
 *                untouched node is not recomputed
 * @returns { artifacts, calls, reused, failed }
 */
export async function execute(order, ctx) {
  const artefacts = {}
  const report = { calls: [], reused: [], failed: [] }
  for (const node of order) {
    const executor = ctx.executors[node.unit]
    if (!executor) {
      report.failed.push({ node: node.id, reason: `no executor for unit ${node.unit}` })
      continue
    }
    // resolve the declared inputs from upstream artefacts or literals
    const inputs = {}
    let upstreamDigest = ''
    for (const [port, src] of Object.entries(node.in ?? {})) {
      if (typeof src === 'string' && src.startsWith('lit:')) {
        inputs[port] = JSON.parse(src.slice(4))
        continue
      }
      const [up, upPort] = String(src).split('.')
      inputs[port] = artefacts[up]?.[upPort]
      upstreamDigest += digestOf({ up, upPort, value: inputs[port] })
    }
    const key = digestOf({
      unit: node.unit, id: node.id, level: node.level, params: node.params ?? {},
      inputs, design: ctx.design,
      // a node whose answer does not depend on the flight condition is keyed
      // without it, so the artefact is computed once and re-used across all the
      // conditions of the campaign: this is what the warm start buys
      condition: ctx.keyConditionOf ? ctx.keyConditionOf(node.unit) : ctx.condition,
      up: upstreamDigest,
    })
    if (ctx.cache?.has(key)) {
      const hit = ctx.cache.get(key)
      artefacts[node.id] = hit.artefact
      report.reused.push(node.id)
      ctx.onNode?.(node, hit, true)
      continue
    }
    const started = Date.now()
    let result
    try {
      result = await executor({ node, inputs, design: ctx.design, condition: ctx.condition })
    } catch (error) {
      report.failed.push({ node: node.id, reason: String(error?.message ?? error) })
      artefacts[node.id] = { ok: false, error: String(error?.message ?? error) }
      continue
    }
    const ms = Date.now() - started
    const artefact = { ok: result.ok !== false, ...result }
    artefacts[node.id] = artefact
    ctx.cache?.set(key, { artefact, ms })
    report.calls.push({ node: node.id, unit: node.unit, level: node.level, ms })
    ctx.onNode?.(node, artefact, false)
    if (!artefact.ok) report.failed.push({ node: node.id, reason: artefact.error ?? 'executor failed' })
  }
  return { artefacts, report }
}

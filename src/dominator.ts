export const VIRTUAL_ROOT = "__ROOT__";

export interface GraphNode { readonly id: string; readonly weight: number; }
export interface DirectedGraph {
  readonly roots: readonly string[];
  readonly nodes: ReadonlyMap<string, GraphNode>;
  readonly edges: ReadonlyMap<string, readonly string[]>;
}
export interface NodeMetrics {
  readonly id: string;
  readonly immediateDominator: string;
  readonly selfWeight: number;
  readonly exclusiveWeight: number;
  readonly exclusiveCount: number;
  readonly reachableWeight: number;
  readonly reachableCount: number;
  readonly dominatedNodes: readonly string[];
}
export interface DominatorReport {
  readonly roots: readonly string[];
  readonly totalNodes: number;
  readonly totalWeight: number;
  readonly unreachableCount: number;
  readonly nodes: readonly NodeMetrics[];
  readonly byId: ReadonlyMap<string, NodeMetrics>;
}

/** Iterative Cooper-Harvey-Kennedy (2001) dominator tree from virtual __ROOT__. */
export function analyzeDominators(graph: DirectedGraph): DominatorReport {
  const validRoots = [...new Set(graph.roots)].filter((r) => graph.nodes.has(r));

  // Iterative DFS from virtual root to collect reverse postorder (RPO).
  const visited = new Set<string>();
  const postorder: string[] = [];
  const stack: Array<{ id: string | null; neighbors: readonly string[]; next: number }> = [
    { id: null, neighbors: validRoots, next: 0 },
  ];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.next < frame.neighbors.length) {
      const target = frame.neighbors[frame.next++];
      if (!graph.nodes.has(target) || visited.has(target)) continue;
      visited.add(target);
      stack.push({ id: target, neighbors: graph.edges.get(target) ?? [], next: 0 });
    } else {
      stack.pop();
      if (frame.id !== null) postorder.push(frame.id);
    }
  }

  // Index 0 = virtual root; 1..count-1 = reachable nodes in RPO.
  const count = postorder.length + 1;
  const rpoIds: string[] = [VIRTUAL_ROOT];
  const idToRpo = new Map<string, number>();
  for (let i = postorder.length - 1; i >= 0; i--) {
    idToRpo.set(postorder[i], rpoIds.length);
    rpoIds.push(postorder[i]);
  }

  const outs: number[][] = Array.from({ length: count }, () => []);
  const preds: number[][] = Array.from({ length: count }, () => []);
  for (const r of validRoots) {
    const idx = idToRpo.get(r)!;
    outs[0].push(idx);
    preds[idx].push(0);
  }
  for (let u = 1; u < count; u++) {
    const seen = new Set<number>();
    for (const target of graph.edges.get(rpoIds[u]) ?? []) {
      const v = idToRpo.get(target);
      if (v === undefined || v === u || seen.has(v)) continue;
      seen.add(v);
      outs[u].push(v);
      preds[v].push(u);
    }
  }

  // Cooper-Harvey-Kennedy fixed point: smaller RPO index = higher in dominator tree.
  const idom = new Int32Array(count).fill(-1);
  idom[0] = 0;
  const intersect = (b1: number, b2: number): number => {
    let f1 = b1, f2 = b2;
    while (f1 !== f2) {
      while (f1 > f2) f1 = idom[f1];
      while (f2 > f1) f2 = idom[f2];
    }
    return f1;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (let b = 1; b < count; b++) {
      let nextIdom = -1;
      for (const p of preds[b]) {
        if (idom[p] !== -1) nextIdom = nextIdom === -1 ? p : intersect(p, nextIdom);
      }
      if (idom[b] !== nextIdom) { idom[b] = nextIdom; changed = true; }
    }
  }

  const domChildren: number[][] = Array.from({ length: count }, () => []);
  const weights = new Float64Array(count);
  let totalWeight = 0;
  for (let u = 1; u < count; u++) {
    domChildren[idom[u]].push(u);
    weights[u] = graph.nodes.get(rpoIds[u])!.weight;
    totalWeight += weights[u];
  }

  const mark = new Int32Array(count);
  const queue = new Int32Array(count);
  const metrics: NodeMetrics[] = [];
  for (let u = 1; u < count; u++) {
    const dominated: string[] = [];
    let exclusiveWeight = 0;
    for (let h = 0, t = (queue[0] = u, 1); h < t; ) {
      const cur = queue[h++];
      dominated.push(rpoIds[cur]);
      exclusiveWeight += weights[cur];
      for (const ch of domChildren[cur]) queue[t++] = ch;
    }
    dominated.sort();

    let reachableCount = 0, reachableWeight = 0;
    mark[u] = u;
    for (let h = 0, t = (queue[0] = u, 1); h < t; ) {
      const cur = queue[h++];
      reachableCount++;
      reachableWeight += weights[cur];
      for (const nxt of outs[cur]) {
        if (mark[nxt] !== u) { mark[nxt] = u; queue[t++] = nxt; }
      }
    }

    metrics.push({
      id: rpoIds[u],
      immediateDominator: rpoIds[idom[u]],
      selfWeight: weights[u],
      exclusiveWeight,
      exclusiveCount: dominated.length,
      reachableWeight,
      reachableCount,
      dominatedNodes: dominated,
    });
  }

  metrics.sort(
    (a, b) =>
      b.exclusiveWeight - a.exclusiveWeight ||
      b.exclusiveCount - a.exclusiveCount ||
      b.reachableWeight - a.reachableWeight ||
      a.id.localeCompare(b.id),
  );
  return {
    roots: validRoots,
    totalNodes: count - 1,
    totalWeight,
    unreachableCount: graph.nodes.size - (count - 1),
    nodes: metrics,
    byId: new Map(metrics.map((m) => [m.id, m])),
  };
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { runCli } from "../src/cli.ts";
import { VIRTUAL_ROOT, analyzeDominators } from "../src/dominator.ts";
import type { DirectedGraph, GraphNode } from "../src/dominator.ts";
import { extractStaticSpecifiers, scanImports } from "../src/imports.ts";
import { loadLockfile, parseLockfile } from "../src/lockfile.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLE_LOCK = path.join(REPO_ROOT, "examples", "sample-lock.json");
const MINI_APP_ENTRY = path.join(REPO_ROOT, "examples", "mini-app", "main.ts");

function makeGraph(
  roots: readonly string[],
  nodeWeights: Record<string, number>,
  adj: Record<string, readonly string[]>,
): DirectedGraph {
  const nodes = new Map<string, GraphNode>();
  for (const [id, weight] of Object.entries(nodeWeights)) {
    nodes.set(id, { id, weight });
  }
  const edges = new Map<string, readonly string[]>();
  for (const [u, vs] of Object.entries(adj)) {
    edges.set(u, vs);
  }
  return { roots, nodes, edges };
}

/**
 * Independent brute-force oracle:
 * Runs BFS from graph.roots on G and on G \ {cutNode}.
 * The exact set of nodes removed by cutting `cutNode` is Reachable(G) \ Reachable(G \ {cutNode}).
 */
function bfsReachable(graph: DirectedGraph, blocked: string | null): Set<string> {
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const r of graph.roots) {
    if (r === blocked || !graph.nodes.has(r) || seen.has(r)) continue;
    seen.add(r);
    queue.push(r);
  }
  while (queue.length > 0) {
    const u = queue.shift()!;
    for (const v of graph.edges.get(u) ?? []) {
      if (v === blocked || !graph.nodes.has(v) || seen.has(v)) continue;
      seen.add(v);
      queue.push(v);
    }
  }
  return seen;
}

function assertMatchesBruteForceOracle(graph: DirectedGraph, label: string): void {
  const report = analyzeDominators(graph);
  const allReachable = bfsReachable(graph, null);
  assert.equal(report.totalNodes, allReachable.size, `${label}: totalNodes mismatch`);

  for (const u of allReachable) {
    const afterCut = bfsReachable(graph, u);
    const expectedRemoved = [...allReachable].filter((x) => !afterCut.has(x)).sort();
    const expectedWeight = expectedRemoved.reduce((sum, id) => sum + graph.nodes.get(id)!.weight, 0);

    const actual = report.byId.get(u);
    assert.ok(actual, `${label}: missing metrics for ${u}`);
    assert.deepEqual(
      actual.dominatedNodes,
      expectedRemoved,
      `${label}: dominatedNodes(${u}) != brute-force BFS deletion`,
    );
    assert.equal(actual.exclusiveCount, expectedRemoved.length, `${label}: exclusiveCount(${u})`);
    assert.equal(actual.exclusiveWeight, expectedWeight, `${label}: exclusiveWeight(${u})`);
    assert.ok(
      actual.exclusiveWeight <= actual.reachableWeight,
      `${label}: exclusiveWeight > reachableWeight for ${u}`,
    );
    assert.ok(
      actual.exclusiveCount <= actual.reachableCount,
      `${label}: exclusiveCount > reachableCount for ${u}`,
    );
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function captureCli(argv: readonly string[]): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const code = runCli(argv, {
    stdout: (s) => {
      stdout += s;
    },
    stderr: (s) => {
      stderr += s;
    },
  });
  return { code, stdout, stderr };
}

describe("dominator tree core", () => {
  it("computes exact suffix domination on a linear chain", () => {
    const g = makeGraph(["a"], { a: 10, b: 20, c: 30 }, { a: ["b"], b: ["c"], c: [] });
    const report = analyzeDominators(g);
    assert.equal(report.totalNodes, 3);
    assert.equal(report.totalWeight, 60);
    assert.deepEqual(report.byId.get("a")?.dominatedNodes, ["a", "b", "c"]);
    assert.equal(report.byId.get("a")?.exclusiveWeight, 60);
    assert.equal(report.byId.get("b")?.immediateDominator, "a");
    assert.deepEqual(report.byId.get("b")?.dominatedNodes, ["b", "c"]);
    assert.equal(report.byId.get("b")?.exclusiveWeight, 50);
    assert.deepEqual(report.byId.get("c")?.dominatedNodes, ["c"]);
    assertMatchesBruteForceOracle(g, "linear-chain");
  });

  it("handles diamond sharing so neither branch claims the shared merge node", () => {
    const g = makeGraph(
      ["a"],
      { a: 1, b: 2, c: 3, d: 100 },
      { a: ["b", "c"], b: ["d"], c: ["d"], d: [] },
    );
    const report = analyzeDominators(g);
    assert.equal(report.byId.get("b")?.exclusiveWeight, 2);
    assert.equal(report.byId.get("b")?.reachableWeight, 102);
    assert.equal(report.byId.get("c")?.exclusiveWeight, 3);
    assert.equal(report.byId.get("c")?.reachableWeight, 103);
    assert.equal(report.byId.get("d")?.immediateDominator, "a");
    assertMatchesBruteForceOracle(g, "diamond");
  });

  it("handles cycles, back-edges, and self-loops cleanly", () => {
    const g = makeGraph(
      ["a"],
      { a: 5, b: 7, c: 11, d: 13 },
      { a: ["a", "b"], b: ["c", "b"], c: ["a", "d"], d: ["b"] },
    );
    const report = analyzeDominators(g);
    assert.deepEqual(report.byId.get("a")?.dominatedNodes, ["a", "b", "c", "d"]);
    assert.equal(report.byId.get("b")?.immediateDominator, "a");
    assert.equal(report.byId.get("c")?.immediateDominator, "b");
    assert.equal(report.byId.get("d")?.immediateDominator, "c");
    assert.equal(report.byId.get("d")?.reachableCount, 4);
    assert.equal(report.byId.get("d")?.exclusiveCount, 1);
    assertMatchesBruteForceOracle(g, "cycles");
  });

  it("assigns virtual __ROOT__ as idom for nodes shared across multiple roots", () => {
    const g = makeGraph(
      ["r1", "r2"],
      { r1: 10, r2: 20, shared: 50, leaf: 5 },
      { r1: ["shared"], r2: ["shared"], shared: ["leaf"], leaf: [] },
    );
    const report = analyzeDominators(g);
    assert.equal(report.byId.get("shared")?.immediateDominator, VIRTUAL_ROOT);
    assert.equal(report.byId.get("r1")?.exclusiveWeight, 10);
    assert.equal(report.byId.get("r2")?.exclusiveWeight, 20);
    assert.equal(report.byId.get("shared")?.exclusiveWeight, 55);
    assertMatchesBruteForceOracle(g, "multi-root");
  });

  it("excludes unreachable islands and counts them accurately", () => {
    const g = makeGraph(
      ["a"],
      { a: 1, b: 2, island1: 100, island2: 200 },
      { a: ["b"], island1: ["island2"], island2: ["island1"] },
    );
    const report = analyzeDominators(g);
    assert.equal(report.totalNodes, 2);
    assert.equal(report.unreachableCount, 2);
    assert.equal(report.byId.has("island1"), false);
    assertMatchesBruteForceOracle(g, "unreachable");
  });

  it("handles empty graph and nonexistent roots without crashing", () => {
    const g = makeGraph(["ghost"], {}, {});
    const report = analyzeDominators(g);
    assert.equal(report.totalNodes, 0);
    assert.equal(report.totalWeight, 0);
    assert.deepEqual(report.nodes, []);
  });

  it("matches brute-force BFS deletion on irreducible control-flow and multi-cycle graphs", () => {
    // Classic irreducible CFG (two entry points into a mutual loop).
    const irreducible = makeGraph(
      ["entry"],
      { entry: 1, left: 2, right: 3, exit: 4 },
      { entry: ["left", "right"], left: ["right", "exit"], right: ["left", "exit"], exit: [] },
    );
    assertMatchesBruteForceOracle(irreducible, "irreducible-cfg");

    // Multi-root interleaved cycles with nested diamonds.
    const complex = makeGraph(
      ["r1", "r2", "r3"],
      { r1: 1, r2: 2, r3: 3, a: 4, b: 5, c: 6, d: 7, e: 8, f: 9 },
      {
        r1: ["a", "b"],
        r2: ["b", "c"],
        r3: ["d"],
        a: ["e"],
        b: ["e", "a"],
        c: ["f", "r2"],
        d: ["f", "r3"],
        e: ["f", "a"],
        f: ["e"],
      },
    );
    assertMatchesBruteForceOracle(complex, "complex-multi-cycle");
  });

  it("matches brute-force BFS-after-deletion oracle 100% across 60 seeded random directed graphs", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rand = mulberry32(seed * 7919);
      const n = 5 + Math.floor(rand() * 20); // 5..24 nodes
      const rootCount = 1 + Math.floor(rand() * Math.min(4, n));
      const edgeProb = 0.08 + rand() * 0.25;

      const ids = Array.from({ length: n }, (_, i) => `n${i}`);
      const weights: Record<string, number> = {};
      const adj: Record<string, string[]> = {};

      for (const id of ids) {
        weights[id] = 1 + Math.floor(rand() * 100);
        const outs: string[] = [];
        for (const target of ids) {
          if (rand() < edgeProb) outs.push(target);
        }
        adj[id] = outs;
      }

      const roots = ids.slice(0, rootCount);
      const graph = makeGraph(roots, weights, adj);
      assertMatchesBruteForceOracle(graph, `random-seed-${seed}`);
    }
  });
});

describe("lockfile parser", () => {
  it("parses examples/sample-lock.json v3 including hoisting, diamonds, and cycles", () => {
    const parsed = loadLockfile(SAMPLE_LOCK);
    assert.equal(parsed.lockfileVersion, 3);
    assert.equal(parsed.projectName, "acme-dashboard");

    const report = analyzeDominators(parsed.graph);
    assert.equal(report.totalNodes, 15);
    assert.equal(report.byId.get("pdf-exporter@2.1.0")?.exclusiveCount, 6);
    assert.equal(report.byId.get("pdf-exporter@2.1.0")?.reachableCount, 8);
    assert.equal(report.byId.get("http-client@3.0.0")?.exclusiveCount, 2);
    assert.equal(report.byId.get("http-client@3.0.0")?.reachableCount, 4);
    assert.equal(report.byId.get("legacy-auth@1.2.0")?.exclusiveCount, 3);
    assert.equal(report.byId.get("shared-utils@1.4.0")?.immediateDominator, VIRTUAL_ROOT);
    assert.equal(report.byId.get("graph-a@1.0.0")?.exclusiveCount, 2);
    assert.equal(report.byId.get("graph-b@1.0.0")?.exclusiveCount, 1);
    assertMatchesBruteForceOracle(parsed.graph, "sample-lock");
  });

  it("supports lockfileVersion 2 and workspace link entries", () => {
    const lockV2 = JSON.stringify({
      name: "mono",
      lockfileVersion: 2,
      packages: {
        "": { dependencies: { "@app/core": "*" } },
        "node_modules/@app/core": { link: true, resolved: "packages/core" },
        "packages/core": { name: "@app/core", version: "1.0.0", dependencies: { util: "1.0.0" } },
        "node_modules/util": { version: "1.0.0" },
      },
    });
    const parsed = parseLockfile(lockV2, "v2.json");
    const report = analyzeDominators(parsed.graph);
    assert.equal(parsed.lockfileVersion, 2);
    assert.equal(report.totalNodes, 2);
    assert.equal(report.byId.get("@app/core@1.0.0")?.exclusiveCount, 2);
  });

  it("rejects v1 lockfiles, invalid JSON, and missing root packages entry", () => {
    assert.throws(() => parseLockfile("{bad json"), /Invalid JSON/);
    assert.throws(
      () => parseLockfile(JSON.stringify({ lockfileVersion: 1, dependencies: {} })),
      /unsupported lockfileVersion/,
    );
    assert.throws(
      () => parseLockfile(JSON.stringify({ lockfileVersion: 3, packages: {} })),
      /missing root "" entry/,
    );
  });
});

describe("local import scanner", () => {
  it("scans examples/mini-app with real byte sizes and ignores commented imports", () => {
    const scanned = scanImports(MINI_APP_ENTRY);
    assert.equal(scanned.entryId, "main.ts");
    assert.ok(scanned.entryBytes > 0);

    const report = analyzeDominators(scanned.graph);
    assert.equal(report.totalNodes, 8);
    assert.equal(report.byId.get("telemetry.ts")?.exclusiveCount, 3);
    assert.equal(report.byId.get("telemetry.ts")?.reachableCount, 5);
    assert.equal(report.byId.get("router.ts")?.exclusiveCount, 1);
    assert.equal(report.byId.get("router.ts")?.reachableCount, 4);
    assert.equal(report.byId.get("shared/logger.ts")?.immediateDominator, VIRTUAL_ROOT);
    assert.equal(report.byId.get("shared/logger.ts")?.exclusiveCount, 2);
    assertMatchesBruteForceOracle(scanned.graph, "mini-app");
  });

  it("extracts static ESM, re-exports, side-effect imports, and CJS require while skipping type/dynamic/commented", () => {
    const sample = `
      // import "./commented-line.ts";
      /* export { x } from "./commented-block.ts"; */
      import type { OnlyType } from "./type-only.ts";
      export type { AnotherType } from "./export-type.ts";
      import { a } from "./alpha.ts";
      import "./polyfill.js";
      export * from "./reexport.ts";
      const mod = require("./legacy.cjs");
      export function load(name: string) {
        return import(name);
      }
      const dynamic = import("./lazy-not-traced.ts");
    `;
    const specs = extractStaticSpecifiers(sample);
    assert.deepEqual(specs, ["./alpha.ts", "./reexport.ts", "./polyfill.js", "./legacy.cjs"]);
  });
});

describe("CLI interface", () => {
  it("supports --lock with --json and --budget-exclusive-nodes exit codes", () => {
    const clean = captureCli(["--lock", SAMPLE_LOCK, "--json", "--budget-exclusive-nodes", "6"]);
    assert.equal(clean.code, 0);
    const parsedClean = JSON.parse(clean.stdout);
    assert.equal(parsedClean.mode, "lock");
    assert.equal(parsedClean.budget.breached, false);
    assert.equal(parsedClean.nodes[0].id, "pdf-exporter@2.1.0");
    assert.equal(parsedClean.nodes[0].exclusiveCount, 6);

    const breach = captureCli(["--lock", SAMPLE_LOCK, "--json", "--budget-exclusive-nodes", "5"]);
    assert.equal(breach.code, 1);
    const parsedBreach = JSON.parse(breach.stdout);
    assert.equal(parsedBreach.budget.breached, true);
    assert.deepEqual(parsedBreach.budget.breachingIds, ["pdf-exporter@2.1.0"]);
  });

  it("supports --entry with --budget-kb exit codes, --top, and pure-ASCII table output", () => {
    const clean = captureCli(["--entry", MINI_APP_ENTRY, "--top", "3", "--budget-kb", "10"]);
    assert.equal(clean.code, 0);
    assert.match(clean.stdout, /telemetry\.ts/);
    assert.match(clean.stdout, /showing top 3 of 8/);
    // Verify strictly ASCII output (safe for Windows cp1252 terminals).
    assert.equal(/[^\x09\x0A\x0D\x20-\x7E]/.test(clean.stdout), false);

    const breach = captureCli(["--entry", MINI_APP_ENTRY, "--budget-kb", "5"]);
    assert.equal(breach.code, 1);
    assert.match(breach.stdout, /BUDGET BREACH/);
    assert.match(breach.stdout, /telemetry\.ts/);
  });

  it("returns exit code 2 on invalid flags, incompatible flags, or missing files", () => {
    assert.equal(captureCli([]).code, 2);
    assert.equal(captureCli(["--lock", SAMPLE_LOCK, "--entry", MINI_APP_ENTRY]).code, 2);
    assert.equal(captureCli(["--lock", SAMPLE_LOCK, "--budget-kb", "5"]).code, 2);
    assert.equal(captureCli(["--unknown"]).code, 2);
    assert.equal(captureCli(["--entry", "does-not-exist.ts"]).code, 2);
    assert.equal(captureCli(["--help"]).code, 0);
  });

  it("executes natively via node src/cli.ts subprocess with expected exit codes", () => {
    const cliPath = path.join(REPO_ROOT, "src", "cli.ts");
    const out = execFileSync(process.execPath, [cliPath, "--entry", MINI_APP_ENTRY, "--json", "--top", "2"], {
      encoding: "utf8",
    });
    const payload = JSON.parse(out);
    assert.equal(payload.mode, "entry");
    assert.equal(payload.nodes.length, 2);
    assert.equal(payload.nodes[0].id, "telemetry.ts");

    let exitCode = 0;
    try {
      execFileSync(process.execPath, [cliPath, "--entry", MINI_APP_ENTRY, "--budget-kb", "1"], {
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (err) {
      exitCode = (err as { status?: number }).status ?? -1;
    }
    assert.equal(exitCode, 1);
  });
});

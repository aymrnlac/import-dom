# import-dom

Compute **exact single-cut dependency and module removal savings** using an iterative **Cooper-Harvey-Kennedy dominator tree**.

Zero dependencies. Runs natively on Node.js (`>=22.18.0`, verified on `v26.13.0`) with no `npm install` and no build step.

## Why Dominator Trees?

Naive dependency analyzers sum everything *reachable* from a package or module. That overcounts shared dependencies in diamond graphs: if both `pdf-exporter` and `http-client` depend on `shared-utils`, removing `pdf-exporter` does **not** remove `shared-utils`.

A node `v` disappears when you cut `u` if and only if **every** path from the root to `v` passes through `u` — i.e., `u` **dominates** `v`. Rolling up weights across each node's subtree in the dominator tree (rooted at virtual `__ROOT__`) yields the exact single-cut savings in one pass over arbitrary directed graphs, including cycles, diamonds, and multiple roots.

## Quick Start

Requires Node.js `>=22.18.0` (native TypeScript type stripping enabled by default).

### Analyze `package-lock.json` (v2 / v3)

```bash
node src/cli.ts --lock examples/sample-lock.json --top 8
```

```text
import-dom | mode: lockfile (v3) | source: examples/sample-lock.json
Reachable packages: 15 | Direct roots: 4 | Unreachable: 0

Rank | Package            | Exclusive Cut | Reachable | Share
-----+--------------------+---------------+-----------+------
   1 | pdf-exporter@2.1.0 |        6 pkgs |    8 pkgs | 40.0%
   2 | font-kit@1.5.0     |        3 pkgs |    3 pkgs | 20.0%
   3 | legacy-auth@1.2.0  |        3 pkgs |    3 pkgs | 20.0%
   4 | http-client@3.0.0  |        2 pkgs |    4 pkgs | 13.3%
   5 | graph-a@1.0.0      |        2 pkgs |    2 pkgs | 13.3%
   6 | shared-utils@1.4.0 |        2 pkgs |    2 pkgs | 13.3%
   7 | zlib-codec@0.9.0   |        2 pkgs |    2 pkgs | 13.3%
   8 | glyph-parser@2.0.1 |         1 pkg |    2 pkgs |  6.7%
... showing top 8 of 15 nodes (use --top N to see more)
```

Notice `pdf-exporter@2.1.0` reaches 8 packages, but cutting it removes exactly **6** — `shared-utils@1.4.0` and `tiny-hash@1.0.0` remain pinned by `http-client@3.0.0`.

### Analyze Local JS/TS Import Graph with a CI Budget

```bash
node src/cli.ts --entry examples/mini-app/main.ts --budget-kb 5
```

```text
import-dom | mode: imports | entry: main.ts (0.29 KB)
Reachable modules: 8 (7.13 KB) | Direct imports: 3

Rank | Module                 | Exclusive Cut |   Reachable | Share
-----+------------------------+---------------+-------------+------
   1 | telemetry.ts           |   6.38 KB (3) | 6.58 KB (5) | 89.4%
   2 | vendor/serializer.ts   |   6.13 KB (2) | 6.13 KB (2) | 85.9%
   3 | vendor/heavy-buffer.ts |   5.79 KB (1) | 5.79 KB (1) | 81.1%
   4 | router.ts              |   0.23 KB (1) | 0.62 KB (4) |  3.2%
   5 | shared/logger.ts       |   0.20 KB (2) | 0.20 KB (2) |  2.8%
   6 | ui/format.ts           |   0.19 KB (1) | 0.19 KB (1) |  2.6%
   7 | ui/theme.ts            |   0.14 KB (1) | 0.33 KB (2) |  1.9%
   8 | shared/clock.ts        |   0.07 KB (1) | 0.07 KB (1) |  1.0%

BUDGET BREACH (exclusive size <= 5.00 KB): 3 node(s) exceeded limit:
  - telemetry.ts: 6.38 KB
  - vendor/serializer.ts: 6.13 KB
  - vendor/heavy-buffer.ts: 5.79 KB
```

## CLI Reference

```text
node src/cli.ts --lock <package-lock.json> [--top N] [--json] [--budget-exclusive-nodes N]
node src/cli.ts --entry <entry.ts|js> [--top N] [--json] [--budget-kb N]
```

| Flag | Description |
| :--- | :--- |
| `--lock <file>` | Parse a `package-lock.json` v2/v3 `packages` dependency graph (weight = 1 per package). |
| `--entry <file>` | Scan local `.ts`/`.tsx`/`.js`/`.mjs`/`.cjs` static imports with on-disk byte sizes. |
| `--top <N>` | Limit displayed/JSON rows to top `N` nodes (default `15`). |
| `--json` | Emit deterministic JSON report (`mode`, `summary`, `budget`, `nodes`). |
| `--budget-exclusive-nodes <N>` | Exit `1` if any node's `exclusiveCount` exceeds `N`. |
| `--budget-kb <N>` | (`--entry` only) Exit `1` if any module's `exclusiveWeight` exceeds `N * 1024` bytes. |

**Exit codes:** `0` clean, `1` budget breach, `2` CLI or input error.

## Architecture

- [`src/dominator.ts`](src/dominator.ts) — Iterative Cooper-Harvey-Kennedy (2001) dominator tree from virtual `__ROOT__`; computes `immediateDominator`, `selfWeight`, `exclusiveWeight`/`exclusiveCount`, `reachableWeight`/`reachableCount`, and `dominatedNodes`.
- [`src/lockfile.ts`](src/lockfile.ts) — `package-lock.json` v2/v3 parser supporting npm hoisting resolution, nested duplicate versions, and `link: true` workspace entries.
- [`src/imports.ts`](src/imports.ts) — Comment-aware static scanner for local ESM `import`/`export ... from` and CJS `require("...")` edges with real byte sizes.
- [`src/cli.ts`](src/cli.ts) — Pure-ASCII CLI reporter, JSON output, and CI budget enforcement.

## Known Scope & Limits

- **Static local imports only (`--entry`):** Traces static relative `import`, `export ... from`, side-effect `import "./x"`, and `require("./x")` statements. Type-only imports (`import type` / `export type`), bare package specifiers, and dynamic `import(expr)` calls are intentionally excluded.
- **Lockfiles (`--lock`):** Supports npm `lockfileVersion` 2 and 3 (`packages` map). Legacy `lockfileVersion` 1 is rejected with exit code `2`.
- **Erasable TypeScript:** Source uses strictly erasable TypeScript syntax (`import type`, explicit `.ts` extensions, no `enum` or parameter properties) so Node executes `.ts` directly without compilation.

## Testing

```bash
node --test test/import-dom.test.ts
```

The test suite (17 tests) includes a **brute-force BFS-after-deletion oracle** that verifies `dominatedNodes(u)`, `exclusiveCount(u)`, and `exclusiveWeight(u)` match exact `Reachable(G) \ Reachable(G \ {u})` across linear chains, diamonds, cycles, irreducible control-flow graphs, multi-root graphs, both example fixtures, and **60 seeded random directed graphs**.

## License

MIT — Copyright (c) 2026 aymrnlac

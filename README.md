# import-dom

Want to know how many npm packages you will actually delete if you remove one dependency from `package.json`?

Most dependency tools count every sub-package a library touches. That misleads you when two libraries share the same helper: if both `pdf-exporter` and `http-client` rely on `shared-utils`, removing `pdf-exporter` does **not** get rid of `shared-utils`.

`import-dom` finds the exact set of packages (or local files) that exist *only* because of one dependency. Cut that one line, and you know down to the exact package or kilobyte what actually disappears.

Zero external packages. Runs directly on Node.js (`>=22.18.0`) with no `npm install` and no compile step.

## Video walkthrough

Watch the 48-second toolkit explainer (`import-dom` appears at `0:27`):

https://github.com/user-attachments/assets/3174f9c0-a9b6-4846-af2a-9958787c93bb

## Try it in 10 seconds

Clone the repo and run either example straight with `node`:

### 1. Check a `package-lock.json` file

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

Look at row 1: `pdf-exporter@2.1.0` touches 8 packages (`Reachable`), but deleting it actually removes **6** (`Exclusive Cut`). The other 2 stay behind because `http-client@3.0.0` still needs them.

### 2. Check your own TypeScript or JavaScript files (with a size limit)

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

Here, removing `telemetry.ts` alone drops 6.38 KB (almost 90% of the app). Because `--budget-kb 5` was exceeded, the command exits with code `1` so you can catch bundle bloat in CI.

## All CLI options

```text
node src/cli.ts --lock <package-lock.json> [--top N] [--json] [--budget-exclusive-nodes N]
node src/cli.ts --entry <entry.ts|js> [--top N] [--json] [--budget-kb N]
```

- `--lock <file>`: inspects an npm `package-lock.json` (v2 or v3).
- `--entry <file>`: follows local `.ts`, `.tsx`, `.js`, `.mjs`, and `.cjs` imports starting from your entry file.
- `--top <N>`: how many rows to print (default `15`).
- `--json`: prints JSON instead of the text table.
- `--budget-exclusive-nodes <N>` / `--budget-kb <N>`: fail with exit code `1` if any single package or file owns too much weight.

Exit codes: `0` clean, `1` budget exceeded, `2` bad arguments or unreadable file.

## How it works (for the curious)

`import-dom` builds a *dominator tree* (the same Cooper-Harvey-Kennedy algorithm compilers use) from a virtual root node. A package `B` disappears when you delete `A` if and only if every path from your project to `B` goes through `A`. That handles shared dependencies, loops, and multiple entry roots in one fast pass.

## Limits

- In `--entry` mode, it reads static local imports (`import`, `export ... from`, `require("./...")`). Type-only imports, third-party npm names, and dynamic `import(variable)` expressions are skipped on purpose.
- In `--lock` mode, npm `lockfileVersion` 2 and 3 are supported; legacy v1 lockfiles exit with code `2`.

## Running the tests

```bash
node --test test/import-dom.test.ts
```

The 17 tests include a brute-force checker that literally deletes each node one by one across diamonds, cycles, and 60 random graphs to confirm the dominator tree matches 100% of the time.

## License

MIT. Copyright (c) 2026 aymrnlac.

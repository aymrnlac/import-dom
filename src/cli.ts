import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeDominators } from "./dominator.ts";
import type { DominatorReport, NodeMetrics } from "./dominator.ts";
import { scanImports } from "./imports.ts";
import { loadLockfile } from "./lockfile.ts";

export interface CliIo { readonly stdout: (text: string) => void; readonly stderr: (text: string) => void; }
interface ParsedArgs {
  readonly mode: "lock" | "entry";
  readonly target: string;
  readonly top: number;
  readonly json: boolean;
  readonly budgetExclusiveNodes: number | null;
  readonly budgetKb: number | null;
}

const USAGE = `Usage:
  node src/cli.ts --lock <package-lock.json> [--top N] [--json] [--budget-exclusive-nodes N]
  node src/cli.ts --entry <entry.ts|js> [--top N] [--json] [--budget-kb N]

Exit codes: 0 clean, 1 budget breach, 2 error
`;

function parseNum(flag: string, val: string | undefined, intOnly: boolean): number {
  if (!val?.trim()) throw new Error(`Missing value for ${flag}`);
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || (intOnly && !Number.isInteger(n))) {
    throw new Error(`Invalid ${intOnly ? "non-negative integer" : "non-negative number"} for ${flag}: ${val}`);
  }
  return n;
}

function parseArgs(argv: readonly string[]): ParsedArgs | "help" {
  let lockFile: string | null = null, entryFile: string | null = null, top = 15, json = false;
  let budgetExclusiveNodes: number | null = null, budgetKb: number | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") return "help";
    else if (arg === "--json") json = true;
    else if (arg === "--lock") { lockFile = argv[++i] ?? ""; if (!lockFile) throw new Error("Missing path for --lock"); }
    else if (arg === "--entry") { entryFile = argv[++i] ?? ""; if (!entryFile) throw new Error("Missing path for --entry"); }
    else if (arg === "--top") { top = parseNum("--top", argv[++i], true); if (top < 1) throw new Error("--top must be >= 1"); }
    else if (arg === "--budget-exclusive-nodes") budgetExclusiveNodes = parseNum(arg, argv[++i], true);
    else if (arg === "--budget-kb") budgetKb = parseNum(arg, argv[++i], false);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (lockFile && entryFile) throw new Error("Specify either --lock or --entry, not both");
  if (!lockFile && !entryFile) throw new Error("Must specify either --lock <file> or --entry <file>");
  if (lockFile && budgetKb !== null) throw new Error("--budget-kb is only supported with --entry");
  return { mode: lockFile ? "lock" : "entry", target: (lockFile ?? entryFile)!, top, json, budgetExclusiveNodes, budgetKb };
}

const fmtKb = (b: number): string => `${(b / 1024).toFixed(2)} KB`;
const fmtPct = (p: number, t: number): string => (t === 0 ? "0.0%" : `${((p / t) * 100).toFixed(1)}%`);

function renderTable(headers: readonly string[], rows: readonly (readonly string[])[], right: readonly boolean[]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const fmt = (cols: readonly string[]): string => cols.map((c, i) => (right[i] ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join(" | ");
  return [fmt(headers), widths.map((w) => "-".repeat(w)).join("-+-"), ...rows.map(fmt)].join("\n");
}

function renderReport(args: ParsedArgs, header: string, summary: string, report: DominatorReport, breaches: readonly NodeMetrics[]): string {
  const lines = [header, summary, ""];
  const shown = report.nodes.slice(0, args.top);
  if (shown.length === 0) {
    lines.push("(no reachable dependencies found)");
  } else if (args.mode === "lock") {
    const rows = shown.map((n, i) => [
      String(i + 1), n.id, `${n.exclusiveCount} pkg${n.exclusiveCount === 1 ? "" : "s"}`,
      `${n.reachableCount} pkg${n.reachableCount === 1 ? "" : "s"}`, fmtPct(n.exclusiveWeight, report.totalWeight),
    ]);
    lines.push(renderTable(["Rank", "Package", "Exclusive Cut", "Reachable", "Share"], rows, [true, false, true, true, true]));
  } else {
    const rows = shown.map((n, i) => [
      String(i + 1), n.id, `${fmtKb(n.exclusiveWeight)} (${n.exclusiveCount})`,
      `${fmtKb(n.reachableWeight)} (${n.reachableCount})`, fmtPct(n.exclusiveWeight, report.totalWeight),
    ]);
    lines.push(renderTable(["Rank", "Module", "Exclusive Cut", "Reachable", "Share"], rows, [true, false, true, true, true]));
  }
  if (report.nodes.length > shown.length) lines.push(`... showing top ${shown.length} of ${report.nodes.length} nodes (use --top N to see more)`);
  if (breaches.length > 0) {
    const limits: string[] = [];
    if (args.budgetExclusiveNodes !== null) limits.push(`exclusive nodes <= ${args.budgetExclusiveNodes}`);
    if (args.budgetKb !== null) limits.push(`exclusive size <= ${args.budgetKb.toFixed(2)} KB`);
    lines.push("", `BUDGET BREACH (${limits.join(", ")}): ${breaches.length} node(s) exceeded limit:`);
    for (const b of breaches) lines.push(`  - ${b.id}: ${args.mode === "lock" ? `${b.exclusiveCount} pkgs` : fmtKb(b.exclusiveWeight)}`);
  }
  return lines.join("\n") + "\n";
}

export function runCli(
  argv: readonly string[],
  io: CliIo = { stdout: (s) => process.stdout.write(s), stderr: (s) => process.stderr.write(s) },
): number {
  let args: ParsedArgs | "help";
  try { args = parseArgs(argv); } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n\n${USAGE}`);
    return 2;
  }
  if (args === "help") { io.stdout(USAGE); return 0; }

  try {
    let report: DominatorReport, header: string, summary: string, extraMeta: Record<string, unknown>;
    if (args.mode === "lock") {
      const parsed = loadLockfile(args.target);
      report = analyzeDominators(parsed.graph);
      header = `import-dom | mode: lockfile (v${parsed.lockfileVersion}) | source: ${args.target}`;
      summary = `Reachable packages: ${report.totalNodes} | Direct roots: ${report.roots.length} | Unreachable: ${report.unreachableCount}`;
      extraMeta = { projectName: parsed.projectName, lockfileVersion: parsed.lockfileVersion };
    } else {
      const scanned = scanImports(args.target);
      report = analyzeDominators(scanned.graph);
      header = `import-dom | mode: imports | entry: ${scanned.entryId} (${fmtKb(scanned.entryBytes)})`;
      summary = `Reachable modules: ${report.totalNodes} (${fmtKb(report.totalWeight)}) | Direct imports: ${report.roots.length}`;
      extraMeta = { entryId: scanned.entryId, entryBytes: scanned.entryBytes };
    }
    const breaches = report.nodes.filter(
      (n) => (args.budgetExclusiveNodes !== null && n.exclusiveCount > args.budgetExclusiveNodes) ||
             (args.budgetKb !== null && n.exclusiveWeight > args.budgetKb * 1024),
    );
    if (args.json) {
      io.stdout(JSON.stringify({
        mode: args.mode, source: args.target, ...extraMeta,
        summary: { totalNodes: report.totalNodes, totalWeight: report.totalWeight, directRoots: report.roots.length, unreachableCount: report.unreachableCount },
        budget: { maxExclusiveNodes: args.budgetExclusiveNodes, maxExclusiveKb: args.budgetKb, breached: breaches.length > 0, breachingIds: breaches.map((b) => b.id) },
        nodes: report.nodes.slice(0, args.top),
      }, null, 2) + "\n");
    } else {
      io.stdout(renderReport(args, header, summary, report, breaches));
    }
    return breaches.length > 0 ? 1 : 0;
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }
}

if (process.argv[1]) {
  const invoked = path.resolve(process.argv[1]), self = fileURLToPath(import.meta.url);
  if (process.platform === "win32" ? invoked.toLowerCase() === self.toLowerCase() : invoked === self) {
    process.exitCode = runCli(process.argv.slice(2));
  }
}

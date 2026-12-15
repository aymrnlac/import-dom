import fs from "node:fs";
import type { DirectedGraph, GraphNode } from "./dominator.ts";

interface LockPkg {
  readonly name?: string;
  readonly version?: string;
  readonly link?: boolean;
  readonly resolved?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}
interface LockJson {
  readonly name?: string;
  readonly lockfileVersion?: number;
  readonly packages?: Readonly<Record<string, LockPkg>>;
}
export interface LockfileGraphResult {
  readonly projectName: string;
  readonly lockfileVersion: number;
  readonly graph: DirectedGraph;
}

function resolveDepPath(fromPath: string, dep: string, pkgs: Readonly<Record<string, LockPkg>>): string | null {
  let scope: string | null = fromPath;
  while (scope !== null) {
    const candidate = scope === "" ? `node_modules/${dep}` : `${scope}/node_modules/${dep}`;
    const target = pkgs[candidate];
    if (target) return target.link && target.resolved && pkgs[target.resolved] ? target.resolved : candidate;
    if (scope === "") break;
    const idx = scope.lastIndexOf("node_modules/");
    scope = idx <= 0 ? "" : scope.slice(0, idx - 1);
  }
  return null;
}

export function parseLockfile(content: string, sourceLabel = "package-lock.json"): LockfileGraphResult {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (err) {
    throw new Error(`Invalid JSON in ${sourceLabel}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(`${sourceLabel}: expected top-level JSON object`);
  }
  const lock = raw as LockJson;
  if (lock.lockfileVersion !== 2 && lock.lockfileVersion !== 3) {
    throw new Error(`${sourceLabel}: unsupported lockfileVersion (${String(lock.lockfileVersion ?? "missing")}); expected 2 or 3`);
  }
  if (!lock.packages || typeof lock.packages !== "object" || Array.isArray(lock.packages)) {
    throw new Error(`${sourceLabel}: missing v2/v3 "packages" map`);
  }
  const pkgs = lock.packages;
  const rootEntry = pkgs[""];
  if (!rootEntry) throw new Error(`${sourceLabel}: missing root "" entry in "packages"`);

  const labelCounts = new Map<string, number>();
  const rawLabels = new Map<string, string>();
  for (const [pkgPath, entry] of Object.entries(pkgs)) {
    if (pkgPath === "" || (entry.link && entry.resolved && pkgs[entry.resolved])) continue;
    const idx = pkgPath.lastIndexOf("node_modules/");
    const name = idx !== -1 ? pkgPath.slice(idx + 13) : (entry.name ?? pkgPath);
    const label = entry.version ? `${name}@${entry.version}` : name;
    rawLabels.set(pkgPath, label);
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }

  const pathToId = new Map<string, string>();
  const nodes = new Map<string, GraphNode>();
  for (const [pkgPath, label] of rawLabels) {
    const id = (labelCounts.get(label) ?? 0) > 1 ? `${label} [${pkgPath}]` : label;
    pathToId.set(pkgPath, id);
    nodes.set(id, { id, weight: 1 });
  }

  const resolveList = (fromPath: string, names: readonly string[]): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const dep of names) {
      const resolved = resolveDepPath(fromPath, dep, pkgs);
      const id = resolved ? pathToId.get(resolved) : undefined;
      if (id && !seen.has(id)) { seen.add(id); out.push(id); }
    }
    return out;
  };

  const roots = resolveList("", [
    ...Object.keys(rootEntry.dependencies ?? {}),
    ...Object.keys(rootEntry.optionalDependencies ?? {}),
    ...Object.keys(rootEntry.devDependencies ?? {}),
  ]);
  const edges = new Map<string, readonly string[]>();
  for (const [pkgPath, id] of pathToId) {
    const entry = pkgs[pkgPath];
    edges.set(id, resolveList(pkgPath, [
      ...Object.keys(entry.dependencies ?? {}),
      ...Object.keys(entry.optionalDependencies ?? {}),
      ...Object.keys(entry.peerDependencies ?? {}),
    ]));
  }

  return { projectName: rootEntry.name ?? lock.name ?? sourceLabel, lockfileVersion: lock.lockfileVersion, graph: { roots, nodes, edges } };
}

export function loadLockfile(filePath: string): LockfileGraphResult {
  return parseLockfile(fs.readFileSync(filePath, "utf8"), filePath);
}

import fs from "node:fs";
import path from "node:path";
import type { DirectedGraph, GraphNode } from "./dominator.ts";

const EXTS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"] as const;
const JS_TO_TS: Readonly<Record<string, readonly string[]>> = {
  ".js": [".ts", ".tsx"], ".jsx": [".tsx", ".ts"], ".mjs": [".mts", ".ts"], ".cjs": [".cts", ".ts"],
};

export interface ImportGraphResult {
  readonly entryId: string;
  readonly entryBytes: number;
  readonly baseDir: string;
  readonly graph: DirectedGraph;
}

// shortcut: regex literals containing quotes/slashes are not tokenized; static import/require statements are unaffected.
function stripComments(source: string): string {
  let out = "", quote = "";
  for (let i = 0; i < source.length; i++) {
    const ch = source[i], next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && i + 1 < source.length) { out += next; i++; }
      else if (ch === quote) quote = "";
    } else if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
    } else if (ch === "/" && next === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") i++;
      if (i < source.length) out += "\n";
    } else if (ch === "/" && next === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i++;
      }
      i++;
      out += " ";
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Extracts static ESM `import`/`export ... from` and CJS `require("...")` specifiers.
 * Type-only (`import type`/`export type`) and dynamic `import(expr)` are excluded.
 */
export function extractStaticSpecifiers(source: string): string[] {
  const clean = stripComments(source);
  const found = new Set<string>();
  for (const m of clean.matchAll(/\b(?:import|export)\s+(?!type\b)[^;'"`()=]*?\bfrom\s*(['"])([^'"]+)\1/g)) found.add(m[2]);
  for (const m of clean.matchAll(/(?:^|[;\n}])\s*import\s*(['"])([^'"]+)\1/g)) found.add(m[2]);
  for (const m of clean.matchAll(/\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g)) found.add(m[2]);
  return [...found];
}

function isFile(p: string): boolean {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function resolveRelativeImport(fromFile: string, spec: string): string | null {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  if (isFile(base)) return fs.realpathSync(base);
  const ext = path.extname(base);
  for (const alt of JS_TO_TS[ext] ?? []) {
    const p = base.slice(0, -ext.length) + alt;
    if (isFile(p)) return fs.realpathSync(p);
  }
  for (const s of EXTS) if (isFile(base + s)) return fs.realpathSync(base + s);
  for (const s of EXTS) {
    const idx = path.join(base, `index${s}`);
    if (isFile(idx)) return fs.realpathSync(idx);
  }
  return null;
}

export function scanImports(entryPath: string): ImportGraphResult {
  if (!isFile(entryPath)) throw new Error(`Entry file not found: ${entryPath}`);
  const entryAbs = fs.realpathSync(entryPath);
  const baseDir = path.dirname(entryAbs);
  const rel = (abs: string): string => path.relative(baseDir, abs).split(path.sep).join("/");

  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, readonly string[]>();
  const roots: string[] = [];
  const visited = new Set<string>([entryAbs]);
  const queue = [entryAbs];

  while (queue.length > 0) {
    const curAbs = queue.shift()!;
    const deps: string[] = [];
    const seen = new Set<string>();
    for (const spec of extractStaticSpecifiers(fs.readFileSync(curAbs, "utf8"))) {
      const targetAbs = resolveRelativeImport(curAbs, spec);
      if (!targetAbs || targetAbs === entryAbs) continue;
      const targetId = rel(targetAbs);
      if (!seen.has(targetId)) { seen.add(targetId); deps.push(targetId); }
      if (!visited.has(targetAbs)) {
        visited.add(targetAbs);
        nodes.set(targetId, { id: targetId, weight: fs.statSync(targetAbs).size });
        queue.push(targetAbs);
      }
    }
    if (curAbs === entryAbs) roots.push(...deps);
    else edges.set(rel(curAbs), deps);
  }

  return { entryId: rel(entryAbs), entryBytes: fs.statSync(entryAbs).size, baseDir, graph: { roots, nodes, edges } };
}

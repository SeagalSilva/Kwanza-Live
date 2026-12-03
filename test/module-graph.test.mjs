import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";

function walkJs(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(p));
    else if (p.endsWith(".js") || p.endsWith(".mjs")) out.push(p);
  }
  return out;
}

function collectExports(filePath, cache) {
  if (cache.has(filePath)) return cache.get(filePath);
  const src = fs.readFileSync(filePath, "utf8");
  const exportsSet = new Set();

  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
    exportsSet.add(m[1]);
  }
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(",")) {
      const cleaned = part.trim();
      if (!cleaned) continue;
      const asMatch = cleaned.match(/\bas\s+([A-Za-z0-9_$]+)/);
      exportsSet.add(asMatch ? asMatch[1] : cleaned.split(/\s+/)[0]);
    }
  }
  for (const m of src.matchAll(/export\s+\*\s+from\s+["'](\.[^"']+)["']/g)) {
    const reexportTarget = path.normalize(path.join(path.dirname(filePath), m[1]));
    if (fs.existsSync(reexportTarget)) {
      for (const name of collectExports(reexportTarget, cache)) {
        if (name !== "default") exportsSet.add(name);
      }
    }
  }
  if (/export\s+default\b/.test(src)) exportsSet.add("default");

  cache.set(filePath, exportsSet);
  return exportsSet;
}

test("all relative ES module imports and named exports resolve cleanly across client and server", () => {
  const files = ["server.js", ...walkJs("js"), ...walkJs("server"), ...walkJs("api")];
  const exportCache = new Map();
  const errors = [];

  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");

    for (const m of src.matchAll(/import\s+(?:type\s+)?([^;]+?)\s+from\s+["']([^"']+)["']/g)) {
      const clause = m[1].trim();
      const rel = m[2];
      if (!rel.startsWith(".")) continue;
      const target = path.normalize(path.join(path.dirname(file), rel));
      if (!fs.existsSync(target)) {
        errors.push(`${file}: missing imported module '${rel}' -> ${target}`);
        continue;
      }
      if (clause.includes("{")) {
        const targetExports = collectExports(target, exportCache);
        const inner = clause.slice(clause.indexOf("{") + 1, clause.lastIndexOf("}"));
        for (const spec of inner.split(",")) {
          const s = spec.trim();
          if (!s) continue;
          const orig = s.split(/\s+as\s+/)[0].trim();
          if (!targetExports.has(orig)) {
            errors.push(`${file}: missing export '${orig}' in ${target}`);
          }
        }
      }
    }

    for (const m of src.matchAll(/import\s*\(\s*["'](\.[^"']+)["']\s*\)/g)) {
      const target = path.normalize(path.join(path.dirname(file), m[1]));
      if (!fs.existsSync(target)) {
        errors.push(`${file}: missing dynamically imported module '${m[1]}'`);
      }
    }
  }

  assert.deepEqual(errors, []);
});

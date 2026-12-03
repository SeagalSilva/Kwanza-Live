// Deterministic city-scoped resource generation & Firebase RTDB sync for Mines (ores) and Forest (trees).
// Ensures all players in the same city see identical node positions, tiers, HP, and respawn updates
// across single-server, serverless multi-instance, and live WebSocket presence sync.
import { dbState, saveDb } from "../db.js";

const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");
const FIREBASE_DB_SECRET = process.env.FIREBASE_DB_SECRET || process.env.FIREBASE_DATABASE_SECRET || "";

const SYNC_TTL_MS = 2500;
const lastRtdbHydrateAt = new Map(); // `${kind}:${cityId}` -> ms

export function resolveGatherCityId(rawCityId) {
  const cities = Array.isArray(dbState.govState?.cities) ? dbState.govState.cities : [];
  const defaultId = cities[0]?.id || "kwanza_central";
  const clean = typeof rawCityId === "string"
    ? rawCityId.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40)
    : "";
  if (!clean) return defaultId;
  if (cities.length > 0 && cities.some((c) => c && c.id === clean)) return clean;
  return clean || defaultId;
}

/** Deterministic FNV-1a 32-bit hash mapped to [0, 1). */
export function seededUnit(seedStr) {
  const str = String(seedStr || "");
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1_000_000) / 1_000_000;
}

export function seededInt(seedStr, min, max) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.floor(seededUnit(seedStr) * (hi - lo + 1)) + lo;
}

/**
 * Computes deterministic, non-overlapping walkable coordinates for `count` resource nodes
 * inside a given city, respecting walk corridors and minimum tile spacing.
 */
export function buildDeterministicCitySpots(cityId, kind, count, {
  minX,
  maxX,
  minY,
  maxY,
  isExcluded = () => false,
  minManhattanGap = 2
} = {}) {
  const candidates = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (isExcluded(x, y)) continue;
      candidates.push({
        x,
        y,
        score: seededUnit(`${kind}:spot:${cityId}:${x}_${y}`)
      });
    }
  }
  candidates.sort((a, b) => a.score - b.score || a.y - b.y || a.x - b.x);

  const picked = [];
  for (const cand of candidates) {
    if (picked.length >= count) break;
    const tooClose = picked.some(
      (p) => Math.abs(p.x - cand.x) + Math.abs(p.y - cand.y) < minManhattanGap
    );
    if (!tooClose) picked.push({ x: cand.x, y: cand.y });
  }
  // Fallback if grid is crowded
  if (picked.length < count) {
    for (const cand of candidates) {
      if (picked.length >= count) break;
      if (!picked.some((p) => p.x === cand.x && p.y === cand.y)) {
        picked.push({ x: cand.x, y: cand.y });
      }
    }
  }
  return picked;
}

export function mergeGatherNode(current, incoming) {
  if (!incoming || typeof incoming !== "object" || !incoming.id) return current || null;
  if (!current || typeof current !== "object") return { ...incoming };

  const curTs = Number(current.updatedAt) || 0;
  const incTs = Number(incoming.updatedAt) || 0;
  const curCycle = Number(current.cycle) || 0;
  const incCycle = Number(incoming.cycle) || 0;

  // Higher respawn cycle always supersedes older cycle
  if (incCycle > curCycle) return { ...incoming };
  if (curCycle > incCycle) return current;

  if (incTs > curTs) return { ...incoming };
  if (incTs === curTs && (Number(incoming.hp) || 0) < (Number(current.hp) || 0)) {
    return { ...incoming };
  }
  return current;
}

async function rtdbRequest(method, dbPath, authToken, payload = undefined) {
  if (!authToken) return null;
  const query = `?auth=${encodeURIComponent(authToken)}`;
  const res = await fetch(`${FIREBASE_DB_URL}/${dbPath}.json${query}`, {
    method,
    headers: payload !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(4000)
  });
  if (!res.ok) return null;
  if (method === "GET") return await res.json().catch(() => null);
  return true;
}

export async function persistGatherNodeToRtdb(cityId, kind, node) {
  if (!FIREBASE_DB_SECRET || !cityId || !kind || !node?.id) return false;
  try {
    return Boolean(await rtdbRequest(
      "PUT",
      `world/gatherState/${encodeURIComponent(cityId)}/${encodeURIComponent(kind)}/${encodeURIComponent(node.id)}`,
      FIREBASE_DB_SECRET,
      node
    ));
  } catch (_) {
    return false;
  }
}

export async function persistAllGatherNodesToRtdb(cityId, kind, nodesMap) {
  if (!FIREBASE_DB_SECRET || !cityId || !kind || !nodesMap) return false;
  try {
    return Boolean(await rtdbRequest(
      "PUT",
      `world/gatherState/${encodeURIComponent(cityId)}/${encodeURIComponent(kind)}`,
      FIREBASE_DB_SECRET,
      nodesMap
    ));
  } catch (_) {
    return false;
  }
}

export async function hydrateGatherFromRtdbIfNeeded(cityId, kind, targetMap, force = false) {
  if (!FIREBASE_DB_SECRET || !cityId || !kind || !targetMap) return false;
  const cacheKey = `${kind}:${cityId}`;
  const now = Date.now();
  if (!force && now - (lastRtdbHydrateAt.get(cacheKey) || 0) < SYNC_TTL_MS) {
    return false;
  }
  lastRtdbHydrateAt.set(cacheKey, now);

  try {
    const remote = await rtdbRequest(
      "GET",
      `world/gatherState/${encodeURIComponent(cityId)}/${encodeURIComponent(kind)}`,
      FIREBASE_DB_SECRET
    );
    if (!remote || typeof remote !== "object") return false;

    let changed = false;
    for (const [id, rawNode] of Object.entries(remote)) {
      if (!rawNode || typeof rawNode !== "object") continue;
      const merged = mergeGatherNode(targetMap[id], { ...rawNode, id: rawNode.id || id, cityId });
      if (merged && merged !== targetMap[id]) {
        targetMap[id] = merged;
        changed = true;
      }
    }
    if (changed) saveDb();
    return changed;
  } catch (_) {
    return false;
  }
}

export function resetGatherHydrateCacheForTests() {
  lastRtdbHydrateAt.clear();
}

import { getToolMaxDurability } from "../../js/data/tools.js";
import { dbState, saveDb } from "../db.js";

export function getMaxDurability(toolId) {
  return getToolMaxDurability(toolId);
}

export function getUserToolDurabilityMap(uid) {
  if (!dbState.users || typeof dbState.users !== "object") dbState.users = {};
  const key = String(uid);
  if (!dbState.users[key]) {
    dbState.users[key] = { inventory: {}, wallet: { bronze: 100, silver: 0, gold: 0 }, toolDurability: {} };
  }
  const u = dbState.users[key];
  if (!u.toolDurability || typeof u.toolDurability !== "object") {
    u.toolDurability = {};
  }
  return u.toolDurability;
}

export function getToolDurability(uid, toolId) {
  if (!toolId) return { current: 0, max: 0, broken: false };
  const durMap = getUserToolDurabilityMap(uid);
  const max = getMaxDurability(toolId);
  if (durMap[toolId] === undefined || durMap[toolId] === null) {
    durMap[toolId] = max;
  }
  const raw = Number(durMap[toolId]);
  const current = Math.max(0, Math.min(max, Number.isFinite(raw) ? raw : max));
  return {
    current,
    max,
    broken: current <= 0
  };
}

export function consumeToolDurability(uid, toolId, amount = 1) {
  if (!uid || !toolId) return { allowed: true, current: 1, max: 1, broken: false };
  const durMap = getUserToolDurabilityMap(uid);
  const max = getMaxDurability(toolId);
  if (durMap[toolId] === undefined || durMap[toolId] === null) {
    durMap[toolId] = max;
  }
  const prevRaw = Number(durMap[toolId]);
  const prev = Number.isFinite(prevRaw) ? Math.max(0, Math.min(max, prevRaw)) : max;
  const dec = Math.max(1, Math.floor(Number(amount) || 1));
  const current = Math.max(0, prev - dec);
  durMap[toolId] = current;
  saveDb();
  return {
    allowed: current > 0,
    current,
    max,
    broken: current <= 0
  };
}

export function repairToolDurability(uid, toolId) {
  if (!uid || !toolId) return { ok: false, error: "Missing uid or toolId" };
  const durMap = getUserToolDurabilityMap(uid);
  const max = getMaxDurability(toolId);
  durMap[toolId] = max;
  saveDb();
  return { ok: true, current: max, max, broken: false };
}

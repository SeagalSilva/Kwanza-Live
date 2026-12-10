import { getToolSpec } from "../../js/data/tools.js";
import { dbState, saveDb } from "../db.js";

const TIER_BASE_DURABILITY = {
  wood: 50,
  improvised_iron: 85,
  iron: 120,
  gold: 180,
  diamond: 300
};

const RARITY_MULTIPLIERS = {
  common: 1.0,
  uncommon: 1.25,
  rare: 1.6,
  epic: 2.2,
  legendary: 3.2
};

export function getMaxDurability(toolId) {
  const spec = getToolSpec(toolId);
  if (!spec) return 60;
  const base = TIER_BASE_DURABILITY[spec.tier] || 60;
  const mult = RARITY_MULTIPLIERS[spec.rarity] || 1.0;
  return Math.round(base * mult);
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
  const current = Math.max(0, Math.min(max, Number(durMap[toolId]) || 0));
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
  const current = Math.max(0, (Number(durMap[toolId]) || max) - Math.max(1, Number(amount) || 1));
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

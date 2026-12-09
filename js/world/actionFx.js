// Procedural world & character action animations: planting, harvesting, clearing, and mining.
import { TILE } from "../config.js";
import { CROPS } from "../data/crops.js";
import { RESOURCES } from "../data/resources.js";

export const ACTION_DURATIONS = {
  plant: 430,
  harvest: 480,
  mine: 440,
  chop: 450,
  attack: 390,
  fish: 1350,
  eat: 5000,
  cook: 2200,
  exhausted: 1200,
  talk: 800,
  wave: 700,
  emote: 600
};

const TIER_SPARK_PALETTES = {
  common: ["#b0bec5", "#78909c", "#eceff1"],
  uncommon: ["#e67e22", "#ffbe76", "#8b8378"],
  rare: ["#00bcd4", "#80f3ff", "#4a5f73"],
  epic: ["#ab47bc", "#f39cff", "#7d728a"],
  legendary: ["#f5c518", "#fff4a3", "#d4af37"]
};

const TREE_CHIP_PALETTES = {
  pine: ["#d7a96d", "#8d582c", "#5ea84f"],
  oak: ["#c99a5b", "#6e421e", "#43a047"],
  mahogany: ["#c96e4b", "#7a301c", "#e67e22"],
  elder: ["#e5dcc5", "#ffe066", "#38bfa7"]
};

const EFFECTS_BY_ROOM = new Map();
const MAX_EFFECTS_PER_ROOM = 160;
let seqCounter = 0;
let localActionHook = null;

export function registerLocalActionHook(fn) {
  localActionHook = typeof fn === "function" ? fn : null;
}

function roomEffects(room = "world") {
  let list = EFFECTS_BY_ROOM.get(room);
  if (!list) {
    list = [];
    EFFECTS_BY_ROOM.set(room, list);
  }
  return list;
}

function pushEffect(room, fx) {
  const list = roomEffects(room);
  list.push(fx);
  if (list.length > MAX_EFFECTS_PER_ROOM) {
    list.splice(0, list.length - MAX_EFFECTS_PER_ROOM);
  }
}

export function clearActionEffects(room = null) {
  if (room) EFFECTS_BY_ROOM.delete(room);
  else EFFECTS_BY_ROOM.clear();
}

export function getEffectCount(room = "world") {
  return roomEffects(room).length;
}

/** Trigger an action pose animation on a player object (`me`). */
export function triggerPlayerAction(actor, kind, opts = {}, nowMs = Date.now()) {
  if (!actor || !ACTION_DURATIONS[kind]) return null;
  const durationMs = Math.max(180, Number(opts.durationMs) || ACTION_DURATIONS[kind]);
  seqCounter += 1;
  const action = {
    kind,
    startedAt: nowMs,
    durationMs,
    dir: opts.dir || actor.dir || "down",
    tx: typeof opts.tx === "number" ? opts.tx : null,
    ty: typeof opts.ty === "number" ? opts.ty : null,
    cropId: opts.cropId || null,
    tier: opts.tier || null,
    toolId: opts.toolId || null,
    emoji: opts.emoji || null,
    seq: seqCounter
  };
  actor.action = action;
  if (localActionHook) {
    try { localActionHook(actor, action); } catch (_) {}
  }
  return action;
}

/** Resolve active normalized action state `{ kind, t, dir, tx, ty, toolId, emoji }` or null if finished. */
export function getActivePlayerAction(actor, nowMs = Date.now()) {
  if (!actor) return null;
  const raw = actor.action;
  if (raw && raw.kind && ACTION_DURATIONS[raw.kind]) {
    const durationMs = Math.max(180, Number(raw.durationMs) || ACTION_DURATIONS[raw.kind]);
    const elapsed = nowMs - raw.startedAt;
    if (elapsed >= 0 && elapsed < durationMs) {
      return {
        kind: raw.kind,
        t: Math.max(0, Math.min(1, elapsed / durationMs)),
        dir: raw.dir || actor.dir || "down",
        tx: raw.tx ?? null,
        ty: raw.ty ?? null,
        cropId: raw.cropId || null,
        tier: raw.tier || null,
        toolId: raw.toolId || null,
        emoji: raw.emoji || null
      };
    }
    actor.action = null;
  }

  // Fallback for remote synced presence snapshot (`actor.act`)
  const remote = actor.act;
  if (remote && remote.k && ACTION_DURATIONS[remote.k]) {
    const durationMs = Math.max(180, Number(remote.durationMs) || ACTION_DURATIONS[remote.k]);
    const age = nowMs - Number(remote.at || 0);
    if (age >= 0 && age < durationMs) {
      return {
        kind: remote.k,
        t: Math.max(0, Math.min(1, age / durationMs)),
        dir: remote.d || actor.d || "down",
        tx: typeof remote.tx === "number" ? remote.tx : null,
        ty: typeof remote.ty === "number" ? remote.ty : null,
        cropId: null,
        tier: null,
        toolId: remote.tool || null,
        emoji: remote.emote || null
      };
    }
  }
  return null;
}

/** Spawn seed scatter, soil-pat ripple, and sprout sparkles on a planted plot. */
export function spawnPlantFx({
  room = "world",
  tx,
  ty,
  cropId = "corn",
  fromX = null,
  fromY = null,
  nowMs = Date.now()
} = {}) {
  const targetX = (tx + 0.5) * TILE;
  const targetY = (ty + 0.58) * TILE;
  const startX = typeof fromX === "number" ? fromX * TILE : targetX;
  const startY = typeof fromY === "number" ? (fromY - 0.35) * TILE : targetY - 12;

  // 1. Parabolic seed toss pellets
  for (let i = 0; i < 4; i++) {
    const jitterX = (i - 1.5) * 4.2;
    const jitterY = ((i % 2) - 0.5) * 4.5;
    pushEffect(room, {
      kind: "arcSeed",
      startedAt: nowMs + i * 28,
      durationMs: 280,
      sx: startX,
      sy: startY,
      ex: targetX + jitterX,
      ey: targetY + jitterY,
      arcH: 13 + (i % 2) * 5,
      color: i % 2 === 0 ? "#ffe066" : "#a8e05f"
    });
  }

  // 2. Soil mound pat ring (appears right as seeds land)
  pushEffect(room, {
    kind: "ring",
    startedAt: nowMs + 140,
    durationMs: 380,
    x: targetX,
    y: targetY + 2,
    rx0: 4,
    ry0: 2,
    rx1: 16,
    ry1: 7.5,
    color: "rgba(130, 224, 110, 0.88)",
    lineWidth: 2
  });

  // 3. Soil crumb clods hopping outward
  for (let i = 0; i < 9; i++) {
    const angle = (Math.PI * 2 * i) / 9 + 0.25;
    const speed = 13 + (i % 3) * 6;
    pushEffect(room, {
      kind: "crumb",
      startedAt: nowMs + 110,
      durationMs: 420 + (i % 3) * 50,
      x: targetX,
      y: targetY,
      vx: Math.cos(angle) * speed,
      vy: -16 - (i % 3) * 7,
      gravity: 78,
      size: 1.8 + (i % 2) * 0.9,
      color: i % 2 === 0 ? "#5c3a1e" : "#80532c"
    });
  }

  // 4. Rising sprout sparkles
  for (let i = 0; i < 4; i++) {
    pushEffect(room, {
      kind: "sparkle",
      startedAt: nowMs + 180 + i * 45,
      durationMs: 520,
      x: targetX + (i - 1.5) * 5.5,
      y: targetY - 2,
      vy: -18 - i * 2,
      size: 4.5,
      color: i % 2 === 0 ? "#8cf57a" : "#ffe680"
    });
  }

  const emoji = CROPS[cropId]?.emoji || "🌱";
  pushEffect(room, {
    kind: "floatText",
    startedAt: nowMs + 130,
    durationMs: 750,
    x: targetX,
    y: targetY - 12,
    vy: -20,
    text: `🌱 ${emoji}`,
    color: "#b8ff9e"
  });
}

/** Spawn lush harvest burst, arcing fruit to player, sparkles, and +yield badge. */
export function spawnHarvestFx({
  room = "world",
  tx,
  ty,
  cropId = "corn",
  yieldQty = 1,
  toX = null,
  toY = null,
  nowMs = Date.now()
} = {}) {
  const originX = (tx + 0.5) * TILE;
  const originY = (ty + 0.5) * TILE;
  const destX = typeof toX === "number" ? toX * TILE : originX;
  const destY = typeof toY === "number" ? (toY - 0.55) * TILE : originY - 20;
  const cropEmoji = CROPS[cropId]?.emoji || "🌾";

  // 1. Expanding golden harvest aura ring
  pushEffect(room, {
    kind: "ring",
    startedAt: nowMs,
    durationMs: 480,
    x: originX,
    y: originY + 3,
    rx0: 6,
    ry0: 3,
    rx1: 22,
    ry1: 11,
    color: "rgba(255, 224, 102, 0.92)",
    lineWidth: 2.3
  });

  // 2. Fluttering green leaves + golden harvest sparkles
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI * 2 * i) / 8 + 0.15;
    pushEffect(room, {
      kind: "crumb",
      startedAt: nowMs,
      durationMs: 540,
      x: originX,
      y: originY - 2,
      vx: Math.cos(angle) * (18 + (i % 2) * 8),
      vy: -22 - (i % 3) * 6,
      gravity: 68,
      size: 2.3,
      color: i % 2 === 0 ? "#5ad64f" : "#95ed7b"
    });
  }

  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI * 2 * i) / 6;
    pushEffect(room, {
      kind: "sparkle",
      startedAt: nowMs + i * 35,
      durationMs: 560,
      x: originX + Math.cos(angle) * 10,
      y: originY - 4 + Math.sin(angle) * 5,
      vy: -22,
      size: 5.5,
      color: i % 2 === 0 ? "#ffe680" : "#ffffff"
    });
  }

  // 3. Arcing harvested crop orb flying into player's hands
  pushEffect(room, {
    kind: "arcEmoji",
    startedAt: nowMs + 40,
    durationMs: 420,
    sx: originX,
    sy: originY - 6,
    ex: destX,
    ey: destY,
    arcH: 22,
    emoji: cropEmoji,
    size: 16
  });

  // 4. Floating +yield badge
  pushEffect(room, {
    kind: "floatText",
    startedAt: nowMs + 80,
    durationMs: 920,
    x: originX,
    y: originY - 16,
    vy: -24,
    text: `+${Math.max(1, Number(yieldQty) || 1)} ${cropEmoji}`,
    color: "#ffe66d"
  });
}

/** Dust swirl when clearing a withered crop. */
export function spawnClearFx({ room = "world", tx, ty, nowMs = Date.now() } = {}) {
  const cx = (tx + 0.5) * TILE;
  const cy = (ty + 0.55) * TILE;
  for (let i = 0; i < 8; i++) {
    const angle = (Math.PI * 2 * i) / 8;
    pushEffect(room, {
      kind: "crumb",
      startedAt: nowMs,
      durationMs: 430,
      x: cx,
      y: cy,
      vx: Math.cos(angle) * 18,
      vy: -14 - (i % 2) * 6,
      gravity: 54,
      size: 2.2,
      color: i % 2 === 0 ? "#8a6d4b" : "#b89f7d"
    });
  }
}

/** Spawn pickaxe impact sparks, stone/ore chips, and shatter burst in Mines. */
export function spawnMineHitFx({
  room = "mines",
  rock,
  broken = false,
  tier = "common",
  fromX = null,
  fromY = null,
  loot = null,
  nowMs = Date.now()
} = {}) {
  if (!rock) return;
  const rx = (rock.x + 0.5) * TILE;
  const ry = (rock.y + 0.45) * TILE;
  const baseAngle = typeof fromX === "number" && typeof fromY === "number"
    ? Math.atan2(ry - fromY * TILE, rx - fromX * TILE)
    : 0;
  const palette = TIER_SPARK_PALETTES[tier] || TIER_SPARK_PALETTES.common;

  // 1. Metallic pickaxe impact flash star
  pushEffect(room, {
    kind: "impactFlash",
    startedAt: nowMs,
    durationMs: broken ? 290 : 210,
    x: rx - Math.cos(baseAngle) * 5,
    y: ry - Math.sin(baseAngle) * 4 - 2,
    radius: broken ? 18 : 11,
    color: broken ? "#fff3b0" : "#ffd166"
  });

  // 2. Impact shockwave ring
  pushEffect(room, {
    kind: "ring",
    startedAt: nowMs,
    durationMs: broken ? 480 : 300,
    x: rx,
    y: ry + 8,
    rx0: 6,
    ry0: 3,
    rx1: broken ? 28 : 17,
    ry1: broken ? 13 : 7.5,
    color: broken ? "rgba(255, 224, 115, 0.9)" : "rgba(255, 209, 102, 0.72)",
    lineWidth: broken ? 2.6 : 1.8
  });

  // 3. Flying pickaxe sparks
  const sparkCount = broken ? 14 : 7;
  for (let i = 0; i < sparkCount; i++) {
    const spread = ((i / sparkCount) - 0.5) * Math.PI * 1.45;
    const angle = baseAngle + spread;
    const spd = (broken ? 28 : 20) + (i % 4) * 9;
    pushEffect(room, {
      kind: "crumb",
      startedAt: nowMs,
      durationMs: (broken ? 480 : 320) + (i % 3) * 45,
      x: rx,
      y: ry - 2,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd * 0.5 - 18 - (i % 3) * 6,
      gravity: 95,
      size: broken ? 2.4 : 1.8,
      color: i % 2 === 0 ? "#fff5b8" : "#ff9f43"
    });
  }

  // 4. Flying ore/rock fragments matching rock tier
  const shardCount = broken ? 12 : 5;
  for (let i = 0; i < shardCount; i++) {
    const angle = (Math.PI * 2 * i) / shardCount + 0.3;
    const spd = (broken ? 26 : 14) + (i % 3) * 8;
    pushEffect(room, {
      kind: "shard",
      startedAt: nowMs,
      durationMs: broken ? 620 : 400,
      x: rx,
      y: ry,
      vx: Math.cos(angle) * spd,
      vy: -24 - (i % 4) * 7,
      gravity: 112,
      size: broken ? 3.2 : 2.3,
      rot: i * 0.8,
      vrot: (i % 2 === 0 ? 1 : -1) * 9,
      color: palette[i % palette.length]
    });
  }

  // 5. Broken loot pop badge
  if (broken && loot) {
    const badges = [];
    if (loot.pp > 0) badges.push(`+${loot.pp} PP`);
    if (loot.ores) {
      for (const [oreId, qty] of Object.entries(loot.ores)) {
        if (qty > 0) {
          badges.push(`+${qty}${RESOURCES[oreId]?.emoji || "🪨"}`);
          break;
        }
      }
    }
    if (badges.length > 0) {
      pushEffect(room, {
        kind: "floatText",
        startedAt: nowMs + 60,
        durationMs: 960,
        x: rx,
        y: ry - 14,
        vy: -24,
        text: badges.join(" "),
        color: tier === "legendary" ? "#fff078" : "#9ef7b0"
      });
    }
  }
}

/** Spawn axe strike flash, flying wood splinters, canopy leaves, and loot badge in Forest. */
export function spawnTreeChopFx({
  room = "forest",
  tree,
  felled = false,
  tier = "pine",
  fromX = null,
  fromY = null,
  loot = null,
  nowMs = Date.now()
} = {}) {
  if (!tree) return;
  const tx = (tree.x + 0.5) * TILE;
  const ty = (tree.y + 0.55) * TILE;
  const baseAngle = typeof fromX === "number" && typeof fromY === "number"
    ? Math.atan2(ty - fromY * TILE, tx - fromX * TILE)
    : 0;
  const palette = TREE_CHIP_PALETTES[tier] || TREE_CHIP_PALETTES.pine;

  // 1. Crisp axe-on-trunk flash
  pushEffect(room, {
    kind: "impactFlash",
    startedAt: nowMs,
    durationMs: felled ? 300 : 200,
    x: tx - Math.cos(baseAngle) * 5,
    y: ty - Math.sin(baseAngle) * 4,
    radius: felled ? 17 : 10,
    color: felled ? "#e6ff9e" : "#fff5cc"
  });

  // 2. Ground shockwave ring
  pushEffect(room, {
    kind: "ring",
    startedAt: nowMs,
    durationMs: felled ? 500 : 310,
    x: tx,
    y: ty + 9,
    rx0: 5,
    ry0: 2.5,
    rx1: felled ? 28 : 16,
    ry1: felled ? 12 : 7,
    color: felled ? "rgba(130, 224, 110, 0.9)" : "rgba(215, 170, 109, 0.78)",
    lineWidth: felled ? 2.6 : 1.8
  });

  // 3. Spinning wood splinters & bark chips
  const chipCount = felled ? 14 : 6;
  for (let i = 0; i < chipCount; i++) {
    const spread = ((i / chipCount) - 0.5) * Math.PI * 1.5;
    const angle = baseAngle + spread;
    const spd = (felled ? 26 : 16) + (i % 3) * 8;
    pushEffect(room, {
      kind: "shard",
      startedAt: nowMs,
      durationMs: (felled ? 580 : 380) + (i % 3) * 45,
      x: tx,
      y: ty,
      vx: Math.cos(angle) * spd,
      vy: -20 - (i % 4) * 6,
      gravity: 96,
      size: felled ? 3.1 : 2.2,
      rot: i * 0.9,
      vrot: (i % 2 === 0 ? 1 : -1) * 10,
      color: palette[i % 2]
    });
  }

  // 4. Drifting canopy leaves
  const leafCount = felled ? 10 : 4;
  for (let i = 0; i < leafCount; i++) {
    const angle = (Math.PI * 2 * i) / leafCount + 0.2;
    pushEffect(room, {
      kind: "crumb",
      startedAt: nowMs,
      durationMs: 520 + (i % 3) * 60,
      x: tx + Math.cos(angle) * 6,
      y: ty - 18,
      vx: Math.cos(angle) * (14 + (i % 3) * 5),
      vy: -12 - (i % 2) * 8,
      gravity: 42,
      size: 2.3,
      color: palette[2]
    });
  }

  // 5. Felled loot pop badge
  if (felled && loot) {
    const badges = [];
    if (loot.pp > 0) badges.push(`+${loot.pp} PP`);
    if (loot.woods) {
      for (const [woodId, qty] of Object.entries(loot.woods)) {
        if (qty > 0) {
          badges.push(`+${qty}${RESOURCES[woodId]?.emoji || "🪵"}`);
          break;
        }
      }
    }
    if (badges.length > 0) {
      pushEffect(room, {
        kind: "floatText",
        startedAt: nowMs + 60,
        durationMs: 960,
        x: tx,
        y: ty - 18,
        vy: -24,
        text: badges.join(" "),
        color: tier === "elder" ? "#a6ffe8" : "#c7ff9e"
      });
    }
  }
}

/** Spawn water ripples, droplets, and arcing caught fish toward the angler. */
export function spawnFishFx({
  room = "world",
  tx,
  ty,
  fishId = "fish_sardine",
  qty = 1,
  fromX,
  fromY,
  caught = true,
  nowMs = Date.now()
}) {
  const cx = (tx + 0.5) * TILE;
  const cy = (ty + 0.5) * TILE;
  const px = (typeof fromX === "number" ? fromX : tx + 0.5) * TILE;
  const py = (typeof fromY === "number" ? fromY : ty + 0.5) * TILE - 18;
  const spec = RESOURCES[fishId] || { emoji: "🐟" };

  pushEffect(room, {
    kind: "ring",
    x: cx,
    y: cy,
    rx0: 3,
    ry0: 2,
    rx1: 16,
    ry1: 10,
    color: "rgba(179, 229, 252, 0.85)",
    lineWidth: 2,
    startedAt: nowMs,
    durationMs: 480
  });
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.4;
    const spd = 20 + Math.random() * 24;
    pushEffect(room, {
      kind: "crumb",
      x: cx,
      y: cy,
      vx: Math.cos(ang) * spd,
      vy: -24 - Math.random() * 18,
      gravity: 95,
      size: 2.1,
      color: i % 2 ? "#e1f5fe" : "#4fc3f7",
      startedAt: nowMs + 40,
      durationMs: 420
    });
  }
  if (caught) {
    pushEffect(room, {
      kind: "arcEmoji",
      sx: cx,
      sy: cy,
      ex: px,
      ey: py,
      arcH: 28,
      emoji: spec.emoji || "🐟",
      size: 16,
      startedAt: nowMs + 80,
      durationMs: 460
    });
    pushEffect(room, {
      kind: "floatText",
      x: px,
      y: py - 14,
      vy: -22,
      text: `+${qty} ${spec.emoji || "🐟"}`,
      color: fishId === "fish_golden" ? "#ffe066" : "#80d8ff",
      startedAt: nowMs + 140,
      durationMs: 880
    });
  }
}

/** Draw all live world-space action effects for the active room. */
export function drawActionEffects(ctx, room = "world", nowMs = Date.now()) {
  const list = EFFECTS_BY_ROOM.get(room);
  if (!list || list.length === 0) return;

  let writeIdx = 0;
  for (let i = 0; i < list.length; i++) {
    const fx = list[i];
    const elapsed = nowMs - fx.startedAt;
    if (elapsed < 0) {
      list[writeIdx++] = fx;
      continue;
    }
    const t = elapsed / fx.durationMs;
    if (t >= 1) continue;
    list[writeIdx++] = fx;

    const fade = Math.max(0, 1 - t);
    ctx.save();

    if (fx.kind === "ring") {
      const ease = 1 - (1 - t) * (1 - t);
      const rx = fx.rx0 + (fx.rx1 - fx.rx0) * ease;
      const ry = fx.ry0 + (fx.ry1 - fx.ry0) * ease;
      ctx.globalAlpha = fade;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = fx.lineWidth || 2;
      ctx.beginPath();
      ctx.ellipse(fx.x, fx.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (fx.kind === "arcSeed") {
      const x = fx.sx + (fx.ex - fx.sx) * t;
      const y = fx.sy + (fx.ey - fx.sy) * t - Math.sin(t * Math.PI) * fx.arcH;
      ctx.globalAlpha = Math.min(1, 0.5 + fade);
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.ellipse(x, y, 2.3, 1.6, t * 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === "crumb") {
      const sec = elapsed / 1000;
      const x = fx.x + fx.vx * sec;
      const y = fx.y + fx.vy * sec + 0.5 * fx.gravity * sec * sec;
      ctx.globalAlpha = fade;
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(x, y, fx.size * (0.65 + fade * 0.35), 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === "shard") {
      const sec = elapsed / 1000;
      const x = fx.x + fx.vx * sec;
      const y = fx.y + fx.vy * sec + 0.5 * fx.gravity * sec * sec;
      ctx.globalAlpha = fade;
      ctx.translate(x, y);
      ctx.rotate(fx.rot + fx.vrot * sec);
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.moveTo(-fx.size, 0);
      ctx.lineTo(0, -fx.size * 1.15);
      ctx.lineTo(fx.size, 0.3);
      ctx.lineTo(0, fx.size * 0.8);
      ctx.closePath();
      ctx.fill();
    } else if (fx.kind === "sparkle") {
      const y = fx.y + (fx.vy * elapsed) / 1000;
      const r = fx.size * Math.sin(t * Math.PI);
      ctx.globalAlpha = fade;
      ctx.translate(fx.x, y);
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(0, 0, r, 0);
      ctx.quadraticCurveTo(0, 0, 0, r);
      ctx.quadraticCurveTo(0, 0, -r, 0);
      ctx.quadraticCurveTo(0, 0, 0, -r);
      ctx.fill();
    } else if (fx.kind === "impactFlash") {
      const scale = Math.sin(t * Math.PI);
      const r = fx.radius * scale;
      ctx.globalAlpha = fade * 0.92;
      ctx.translate(fx.x, fx.y);
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.24, -r * 0.24);
      ctx.lineTo(r, 0);
      ctx.lineTo(r * 0.24, r * 0.24);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.24, r * 0.24);
      ctx.lineTo(-r, 0);
      ctx.lineTo(-r * 0.24, -r * 0.24);
      ctx.closePath();
      ctx.fill();
    } else if (fx.kind === "arcEmoji") {
      const ease = 1 - Math.pow(1 - t, 2);
      const x = fx.sx + (fx.ex - fx.sx) * ease;
      const y = fx.sy + (fx.ey - fx.sy) * ease - Math.sin(ease * Math.PI) * fx.arcH;
      const sc = 0.85 + Math.sin(t * Math.PI) * 0.45;
      ctx.globalAlpha = t > 0.78 ? (1 - t) / 0.22 : 1;
      ctx.translate(x, y);
      ctx.scale(sc, sc);
      ctx.font = `${fx.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(fx.emoji, 0, 0);
    } else if (fx.kind === "floatText") {
      const y = fx.y + (fx.vy * elapsed) / 1000;
      ctx.globalAlpha = t < 0.2 ? t / 0.2 : Math.max(0, (1 - t) / 0.8);
      ctx.font = "700 11px system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(10, 18, 12, 0.85)";
      ctx.strokeText(fx.text, fx.x, y);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, fx.x, y);
    }

    ctx.restore();
  }
  list.length = writeIdx;
}

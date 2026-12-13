import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { recordDailyPoints } from "../services/dailyPool.js";
import { resolveOptionalFirebaseUid, persistUserPoolToFirebase } from "../services/firebasePoolSync.js";
import {
  DUNGEON_PHASES,
  getPhaseConfig,
  getFloorTemplate,
  getFloorLayout,
  getFloorPuzzleState,
  getMonsterSpec,
  buildFloorEnemies,
  buildFloorRunState,
  isValidStartShortcutFloor,
  rollEnemyDrop,
  rollChestLoot,
  createEmptyBag,
  addLootToBag,
  hasBagLoot,
  randomInt
} from "../dungeonData.js";
import { getToolDurability, consumeToolDurability } from "../services/durability.js";
import { recordMissionProgress } from "../services/missionsService.js";

const router = Router();
const DROP_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function parseGearBonus(raw) {
  const b = raw && typeof raw === "object" ? raw : {};
  const clamp = (v, min, max) => Math.max(min, Math.min(max, Number(v) || 0));
  return {
    swordPower: Math.round(clamp(b.swordPower, 0, 16)),
    armorPower: Math.round(clamp(b.armorPower, 0, 16)),
    swordId: typeof b.swordId === "string" ? b.swordId : "",
    armorId: typeof b.armorId === "string" ? b.armorId : "",
    maxHpBonus: Math.round(clamp(b.maxHpBonus, 0, 150)),
    attackDmgBonus: Math.round(clamp(b.attackDmgBonus, 0, 60)),
    critChancePct: Math.round(clamp(b.critChancePct, 0, 40)),
    cookingHealBonus: Math.round(clamp(b.cookingHealBonus, 0, 80))
  };
}

function pruneDrops(now = Date.now()) {
  if (!Array.isArray(dbState.dungeonDrops)) dbState.dungeonDrops = [];
  const before = dbState.dungeonDrops.length;
  dbState.dungeonDrops = dbState.dungeonDrops.filter(
    (d) => d && d.bag && hasBagLoot(d.bag) && (d.expiresAt || 0) > now
  );
  return dbState.dungeonDrops.length !== before;
}

function getDropsForFloor(phaseId, floor, now = Date.now()) {
  pruneDrops(now);
  return dbState.dungeonDrops.filter(
    (d) => d.phaseId === phaseId && Number(d.floor) === Number(floor)
  );
}

function getOrCreateUser(uid, name = "Jogador") {
  if (!dbState.dungeonUsers || typeof dbState.dungeonUsers !== "object") {
    dbState.dungeonUsers = {};
  }
  const key = String(uid);
  const unlockedIds = DUNGEON_PHASES.filter((p) => p.unlockedByDefault && !p.comingSoon).map((p) => p.id);
  if (!dbState.dungeonUsers[key]) {
    dbState.dungeonUsers[key] = {
      uid: key,
      name: String(name || "Jogador"),
      highestFloorByPhase: {},
      clearsByPhase: {},
      completedFloorsByPhase: {},
      totalKills: 0,
      totalChests: 0,
      totalDeaths: 0,
      activeRun: null,
      updatedAt: Date.now()
    };
  }
  const u = dbState.dungeonUsers[key];
  if (!u.highestFloorByPhase || typeof u.highestFloorByPhase !== "object") {
    u.highestFloorByPhase = {};
  }
  if (!u.clearsByPhase || typeof u.clearsByPhase !== "object") {
    u.clearsByPhase = {};
  }
  if (!u.completedFloorsByPhase || typeof u.completedFloorsByPhase !== "object") {
    u.completedFloorsByPhase = {};
  }
  for (const pid of unlockedIds) {
    if (!u.highestFloorByPhase[pid]) u.highestFloorByPhase[pid] = 1;
    if (typeof u.clearsByPhase[pid] !== "number") u.clearsByPhase[pid] = 0;
    if (!Array.isArray(u.completedFloorsByPhase[pid])) u.completedFloorsByPhase[pid] = [];
  }
  if (name && typeof name === "string" && name.trim()) {
    u.name = name.trim();
  }
  return u;
}

function markFloorCompleted(user, phaseId, floorNum) {
  if (!user.completedFloorsByPhase || typeof user.completedFloorsByPhase !== "object") {
    user.completedFloorsByPhase = {};
  }
  const arr = Array.isArray(user.completedFloorsByPhase[phaseId])
    ? user.completedFloorsByPhase[phaseId]
    : [];
  const f = Math.floor(Number(floorNum));
  if (Number.isFinite(f) && f >= 1 && !arr.includes(f)) {
    arr.push(f);
    arr.sort((a, b) => a - b);
  }
  user.completedFloorsByPhase[phaseId] = arr;
}

export function canUseUpwardTenShortcut(user, phaseId, floorNum) {
  const f = Math.floor(Number(floorNum));
  if (!Number.isFinite(f) || f < 10 || f % 10 !== 0) return false;
  const clears = Number(user?.clearsByPhase?.[phaseId]) || 0;
  if (clears >= 1) return true;
  const completed = new Set(user?.completedFloorsByPhase?.[phaseId] || []);
  for (let i = Math.max(1, f - 9); i <= f; i++) {
    if (!completed.has(i)) return false;
  }
  return true;
}

export function canUseDownwardFiveShortcut(user, phaseId, floorNum) {
  const f = Math.floor(Number(floorNum));
  if (!Number.isFinite(f) || f < 5 || f % 5 !== 0 || f % 10 === 0) return false;
  const phase = getPhaseConfig(phaseId);
  const totalFloors = phase ? phase.totalFloors : 10;
  if (f + 5 > totalFloors) return false;
  const maxUnlocked = Math.max(1, Number(user?.highestFloorByPhase?.[phaseId]) || 1);
  return maxUnlocked >= f + 5;
}

function decorateRunShortcutFlags(user, run) {
  if (!run) return null;
  if (!run.layout) {
    run.layout = getFloorLayout(run.phaseId, run.floor);
  }
  if (run.puzzle === undefined) {
    run.puzzle = getFloorPuzzleState(run.phaseId, run.floor);
  }
  run.puzzleSolved = run.puzzle ? Boolean(run.puzzle.solved) : true;
  if (!run.difficultyType) {
    const tpl = getFloorTemplate(run.phaseId, run.floor);
    run.difficultyType = tpl?.difficultyType || run.layout?.difficultyType || "standard";
  }
  if (!run.floorStates || typeof run.floorStates !== "object") {
    run.floorStates = {};
  }
  for (const e of run.enemies || []) {
    if (!e) continue;
    const spec = getMonsterSpec(e.kind);
    if (e.visionRange == null) e.visionRange = spec.visionRange;
    if (e.attackRange == null) e.attackRange = spec.attackRange;
    if (e.atkCooldownMs == null) e.atkCooldownMs = spec.atkCooldownMs;
    if (e.windupMs == null) e.windupMs = spec.windupMs;
    if (!e.attackShape) e.attackShape = spec.attackShape;
    if (e.attackRadius == null && spec.attackRadius != null) e.attackRadius = spec.attackRadius;
    if (e.attackLength == null && spec.attackLength != null) e.attackLength = spec.attackLength;
    if (e.attackWidth == null && spec.attackWidth != null) e.attackWidth = spec.attackWidth;
    if (e.attackArcDeg == null && spec.attackArcDeg != null) e.attackArcDeg = spec.attackArcDeg;
  }
  const f = Number(run.floor) || 1;
  run.shortcut = null;
  if (f % 5 === 0 && f % 10 !== 0) {
    run.shortcut = {
      direction: "down",
      targetFloor: f + 5,
      unlocked: canUseDownwardFiveShortcut(user, run.phaseId, f)
    };
  } else if (f % 10 === 0) {
    const targetFloor = Math.max(0, f - 10);
    run.shortcut = {
      direction: "up",
      targetFloor,
      unlocked: canUseUpwardTenShortcut(user, run.phaseId, f)
    };
  }
  return run;
}

function serializePhases(user) {
  return DUNGEON_PHASES.map((p) => {
    const unlocked = !!p.unlockedByDefault && !p.comingSoon;
    const highestFloor = unlocked
      ? Math.max(1, Math.min(p.totalFloors, Number(user?.highestFloorByPhase?.[p.id]) || 1))
      : 0;
    const clears = Number(user?.clearsByPhase?.[p.id]) || 0;
    const completedFloors = unlocked
      ? [...(user?.completedFloorsByPhase?.[p.id] || [])]
      : [];
    return {
      ...p,
      unlocked,
      highestFloor,
      clears,
      completedFloors
    };
  });
}

function saveCurrentFloorSnapshot(run) {
  if (!run) return;
  if (!run.floorStates || typeof run.floorStates !== "object") {
    run.floorStates = {};
  }
  const key = String(run.floor);
  run.floorStates[key] = {
    enemies: JSON.parse(JSON.stringify(run.enemies || [])),
    cleared: !!run.cleared || (Array.isArray(run.enemies) && run.enemies.every((e) => e.hp <= 0)),
    chest: run.chest ? JSON.parse(JSON.stringify(run.chest)) : null,
    springUsed: !!run.springUsed,
    puzzle: run.puzzle ? JSON.parse(JSON.stringify(run.puzzle)) : null
  };
}

function transitionRunToFloor(user, run, targetFloor, { healOnAdvance = 0, now = Date.now() } = {}) {
  saveCurrentFloorSnapshot(run);
  const floorStates = run.floorStates || {};
  const phase = getPhaseConfig(run.phaseId);
  const maxFloors = phase ? phase.totalFloors : 10;
  const clampedTarget = Math.max(1, Math.min(maxFloors, Math.floor(Number(targetFloor) || 1)));
  const template = getFloorTemplate(run.phaseId, clampedTarget);
  const gear = parseGearBonus(run.gearBonus);

  const saved = floorStates[String(clampedTarget)];
  let nextEnemies;
  let nextCleared = false;
  let nextChest;
  let nextSpringUsed = false;
  let nextPuzzle = getFloorPuzzleState(run.phaseId, clampedTarget);
  let respawned = false;

  if (saved) {
    const allDead = !!saved.cleared || (Array.isArray(saved.enemies) && saved.enemies.length > 0 && saved.enemies.every((e) => e.hp <= 0));
    if (allDead) {
      // Returning to an annihilated floor respawns monsters
      nextEnemies = buildFloorEnemies(run.phaseId, clampedTarget);
      nextCleared = false;
      respawned = true;
    } else {
      nextEnemies = JSON.parse(JSON.stringify(saved.enemies || buildFloorEnemies(run.phaseId, clampedTarget)));
      nextCleared = false;
    }
    const chestPos = template.chest || { x: 14, y: 3.4 };
    nextChest = saved.chest
      ? JSON.parse(JSON.stringify(saved.chest))
      : { x: chestPos.x, y: chestPos.y, opened: false, loot: null };
    nextSpringUsed = !!saved.springUsed;
    if (saved.puzzle) {
      nextPuzzle = JSON.parse(JSON.stringify(saved.puzzle));
    }
  } else {
    const fresh = buildFloorRunState(run.phaseId, clampedTarget, run.bag);
    nextEnemies = fresh.enemies;
    nextChest = fresh.chest;
    nextSpringUsed = false;
    nextCleared = false;
    nextPuzzle = fresh.puzzle;
  }

  const baseMaxHp = 120 + gear.maxHpBonus + gear.armorPower * 8;
  const nextHp = healOnAdvance > 0
    ? Math.min(baseMaxHp, (run.hp || baseMaxHp) + healOnAdvance)
    : Math.min(baseMaxHp, run.hp || baseMaxHp);

  const nextRun = {
    phaseId: run.phaseId,
    phaseNumber: run.phaseNumber,
    phaseNamePt: run.phaseNamePt,
    phaseNameEn: run.phaseNameEn,
    theme: run.theme,
    totalFloors: maxFloors,
    floor: clampedTarget,
    floorNamePt: template.namePt,
    floorNameEn: template.nameEn,
    difficultyType: template.difficultyType || "standard",
    isBossFloor: clampedTarget === maxFloors,
    layout: getFloorLayout(run.phaseId, clampedTarget),
    puzzle: nextPuzzle,
    puzzleSolved: nextPuzzle ? Boolean(nextPuzzle.solved) : true,
    hp: nextHp,
    maxHp: baseMaxHp,
    atkMin: 16 + gear.swordPower * 3 + gear.attackDmgBonus,
    atkMax: 24 + gear.swordPower * 4 + gear.attackDmgBonus,
    gearBonus: gear,
    springUsed: nextSpringUsed,
    bag: run.bag ? JSON.parse(JSON.stringify(run.bag)) : createEmptyBag(),
    enemies: nextEnemies,
    chest: nextChest,
    cleared: nextCleared,
    phaseCompleted: false,
    floorStates,
    startedAt: run.startedAt || now,
    lastActionAt: now
  };

  decorateRunShortcutFlags(user, nextRun);
  return { nextRun, respawned };
}

function handlePlayerDeath(user, run, playerX, playerY, now = Date.now()) {
  const lostBag = run?.bag ? JSON.parse(JSON.stringify(run.bag)) : createEmptyBag();
  let dropCreated = null;

  if (run && hasBagLoot(lostBag)) {
    if (!Array.isArray(dbState.dungeonDrops)) dbState.dungeonDrops = [];
    const layoutW = Number(run.layout?.width) || 22;
    const layoutH = Number(run.layout?.height) || 14;
    const px = Number.isFinite(Number(playerX)) ? Math.max(2, Math.min(layoutW - 2.5, Number(playerX))) : Math.floor(layoutW / 2);
    const py = Number.isFinite(Number(playerY)) ? Math.max(2.5, Math.min(layoutH - 2.5, Number(playerY))) : Math.floor(layoutH / 2);
    dropCreated = {
      id: `drop_${now}_${Math.random().toString(36).slice(2, 7)}`,
      phaseId: run.phaseId,
      floor: run.floor,
      x: Math.round(px * 10) / 10,
      y: Math.round(py * 10) / 10,
      victimUid: user.uid,
      victimName: user.name || "Jogador",
      bag: lostBag,
      createdAt: now,
      expiresAt: now + DROP_TTL_MS
    };
    dbState.dungeonDrops.push(dropCreated);
  }

  user.totalDeaths = (user.totalDeaths || 0) + 1;
  user.activeRun = null;
  return { lostBag, dropCreated };
}

router.get("/state", (req, res) => {
  const now = Date.now();
  const pruned = pruneDrops(now);
  const uid = req.query.uid ? String(req.query.uid) : "";
  const user = uid ? getOrCreateUser(uid) : null;
  if (user?.activeRun) {
    decorateRunShortcutFlags(user, user.activeRun);
  }
  if (uid || pruned) saveDb();

  const phaseId = req.query.phaseId || user?.activeRun?.phaseId || "forest_entrance";
  const floor = req.query.floor || user?.activeRun?.floor || 1;
  const floorDrops = getDropsForFloor(phaseId, floor, now);

  res.json({
    phases: serializePhases(user),
    progress: user
      ? {
          highestFloorByPhase: user.highestFloorByPhase,
          clearsByPhase: user.clearsByPhase,
          completedFloorsByPhase: user.completedFloorsByPhase,
          totalKills: user.totalKills || 0,
          totalChests: user.totalChests || 0,
          totalDeaths: user.totalDeaths || 0
        }
      : null,
    activeRun: user?.activeRun || null,
    floorDrops,
    serverNow: now
  });
});

router.get("/drops", (req, res) => {
  const now = Date.now();
  const pruned = pruneDrops(now);
  if (pruned) saveDb();
  const phaseId = String(req.query.phaseId || "forest_entrance");
  const floor = Number(req.query.floor || 1);
  res.json({
    floorDrops: getDropsForFloor(phaseId, floor, now),
    serverNow: now
  });
});

router.post("/start", (req, res) => {
  const { uid, name, phaseId = "forest_entrance", startFloor, gearBonus, energyCurrent } = req.body || {};
  if (!uid) return res.status(400).json({ error: "Missing uid" });

  const curEnergy = Number(energyCurrent !== undefined ? energyCurrent : 100);
  if (curEnergy < 30) {
    return res.status(400).json({ error: "Energia insuficiente! Precisas de pelo menos 30 de energia (⚡) para entrar na dungeon." });
  }

  const phase = getPhaseConfig(phaseId);
  if (!phase) return res.status(404).json({ error: "Phase not found" });
  if (phase.comingSoon || !phase.unlockedByDefault) {
    return res.status(403).json({ error: "Phase is locked" });
  }

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const gear = parseGearBonus(gearBonus);
  const maxUnlocked = Math.max(1, Math.min(phase.totalFloors, Number(user.highestFloorByPhase[phase.id]) || 1));

  // Resume active run if already live
  if (
    startFloor === undefined &&
    user.activeRun &&
    user.activeRun.phaseId === phase.id &&
    user.activeRun.hp > 0 &&
    !user.activeRun.phaseCompleted
  ) {
    if (!user.activeRun.bag) user.activeRun.bag = createEmptyBag();
    user.activeRun.gearBonus = gear;
    decorateRunShortcutFlags(user, user.activeRun);
    return res.json({
      ok: true,
      resumed: true,
      phases: serializePhases(user),
      activeRun: user.activeRun,
      floorDrops: getDropsForFloor(user.activeRun.phaseId, user.activeRun.floor, now)
    });
  }

  let targetFloor = 1;
  if (startFloor !== undefined) {
    const reqFloor = Math.floor(Number(startFloor));
    if (!isValidStartShortcutFloor(reqFloor, maxUnlocked, phase.totalFloors)) {
      return res.status(400).json({
        error: "Atalho inválido. Apenas o Andar 1 ou atalhos de 5 em 5 andares desbloqueados."
      });
    }
    targetFloor = reqFloor;
  }

  const run = buildFloorRunState(phase.id, targetFloor);
  const hpBonus = gear.maxHpBonus + gear.armorPower * 8;
  run.maxHp += hpBonus;
  run.hp = run.maxHp;
  run.atkMin = (run.atkMin || 16) + gear.swordPower * 3 + gear.attackDmgBonus;
  run.atkMax = (run.atkMax || 24) + gear.swordPower * 4 + gear.attackDmgBonus;
  run.gearBonus = gear;
  run.startedAt = now;
  run.lastActionAt = now;
  decorateRunShortcutFlags(user, run);

  user.activeRun = run;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    resumed: false,
    phases: serializePhases(user),
    activeRun: user.activeRun,
    floorDrops: getDropsForFloor(run.phaseId, run.floor, now)
  });
});

router.post("/attack", (req, res) => {
  const { uid, name, enemyId, energyCurrent, playerX, playerY, gearBonus } = req.body || {};
  if (!uid || !enemyId) return res.status(400).json({ error: "Missing uid or enemyId" });

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ allowed: false, error: "No active run" });
  }
  if (!run.bag) run.bag = createEmptyBag();

  const enemy = (run.enemies || []).find((e) => e.id === enemyId);
  if (!enemy || enemy.hp <= 0) {
    return res.status(400).json({ allowed: false, error: "Enemy not available" });
  }

  const energyCost = 1;
  if (Number(energyCurrent) < energyCost) {
    return res.status(400).json({ allowed: false, error: "Insufficient energy", energyCost });
  }

  const gear = gearBonus ? parseGearBonus(gearBonus) : parseGearBonus(run.gearBonus);
  run.gearBonus = gear;

  if (gear.swordId) {
    const dur = getToolDurability(uid, gear.swordId);
    if (dur.broken) {
      return res.status(400).json({ allowed: false, error: "Sua espada quebrou! Repare-a no ferreiro.", swordBroken: true });
    }
  }

  const critProb = Math.min(0.65, 0.24 + gear.critChancePct / 100);
  const isCrit = Math.random() < critProb;
  const minAtk = Math.max(run.atkMin || 16, 16 + gear.swordPower * 3 + gear.attackDmgBonus);
  const maxAtk = Math.max(run.atkMax || 24, 24 + gear.swordPower * 4 + gear.attackDmgBonus);
  const baseDmg = randomInt(minAtk, maxAtk);
  const playerDmg = isCrit ? Math.round(baseDmg * 1.6) : baseDmg;

  enemy.hp = Math.max(0, enemy.hp - playerDmg);
  if (gear.swordId) {
    consumeToolDurability(uid, gear.swordId, 1);
  }

  let enemyKilled = false;
  let enemyDmg = 0;
  let healOnKill = 0;
  let drop = null;

  if (enemy.hp <= 0) {
    enemyKilled = true;
    user.totalKills = (user.totalKills || 0) + 1;
    recordMissionProgress(uid, "dungeon_kills", 1, now);
    drop = rollEnemyDrop(run.floor, enemy, run.phaseNumber || 1);
    addLootToBag(run.bag, drop);

    const cookExtra = Math.round(gear.cookingHealBonus * 0.2);
    healOnKill = (enemy.isMiniBoss ? 22 : enemy.isBoss ? 30 : 10) + cookExtra;
    run.hp = Math.min(run.maxHp, run.hp + healOnKill);
  } else {
    const armorRed = Math.min(0.55, gear.armorPower * 0.045);
    const rawDmg = Math.max(1, enemy.atk + randomInt(-2, 2));
    enemyDmg = Math.max(1, Math.round(rawDmg * (1 - armorRed)));
    run.hp = Math.max(0, run.hp - enemyDmg);
    enemy.lastHitAt = now;
    if (gear.armorId && enemyDmg > 0) {
      consumeToolDurability(uid, gear.armorId, 1);
    }
  }

  const allDead = run.enemies.every((e) => e.hp <= 0);
  if (allDead) {
    const wasAlreadyCleared = !!run.cleared;
    run.cleared = true;
    if (!wasAlreadyCleared) {
      recordMissionProgress(uid, "dungeon_floors", 1, now);
    }
    markFloorCompleted(user, run.phaseId, run.floor);
    const phase = getPhaseConfig(run.phaseId);
    const maxFloor = phase ? phase.totalFloors : 10;
    const prevHigh = Number(user.highestFloorByPhase[run.phaseId]) || 1;
    if (run.floor < maxFloor && run.floor + 1 > prevHigh) {
      user.highestFloorByPhase[run.phaseId] = run.floor + 1;
    }
    if (run.floor >= maxFloor && !run.phaseCompleted) {
      run.phaseCompleted = true;
      user.highestFloorByPhase[run.phaseId] = maxFloor;
      user.clearsByPhase[run.phaseId] = (user.clearsByPhase[run.phaseId] || 0) + 1;
    }
    decorateRunShortcutFlags(user, run);
  }

  let defeated = false;
  let lostBag = null;
  let dropCreated = null;
  if (run.hp <= 0) {
    defeated = true;
    const death = handlePlayerDeath(user, run, playerX, playerY, now);
    lostBag = death.lostBag;
    dropCreated = death.dropCreated;
  } else {
    run.lastActionAt = now;
  }

  user.updatedAt = now;
  saveDb();

  res.json({
    allowed: true,
    energyCost,
    combat: {
      enemyId: enemy.id,
      playerDmg,
      isCrit,
      enemyDmg,
      enemyKilled,
      healOnKill,
      floorCleared: allDead,
      defeated
    },
    drop,
    lostBag,
    dropCreated,
    phases: serializePhases(user),
    activeRun: user.activeRun
  });
});

// Active enemy strike against player in real-time combat
router.post("/enemy-hit", (req, res) => {
  const { uid, name, enemyId, playerX, playerY, gearBonus } = req.body || {};
  if (!uid || !enemyId) return res.status(400).json({ error: "Missing uid or enemyId" });

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ hit: false, error: "No active run" });
  }

  const enemy = (run.enemies || []).find((e) => e.id === enemyId);
  if (!enemy || enemy.hp <= 0) {
    return res.status(400).json({ hit: false, error: "Enemy not alive" });
  }

  const spec = getMonsterSpec(enemy.kind);
  const cooldownMs = enemy.atkCooldownMs || spec.atkCooldownMs || 1900;
  const minInterval = Math.max(850, cooldownMs - 250);
  if (enemy.lastHitAt && now - enemy.lastHitAt < minInterval) {
    return res.json({ hit: false, reason: "cooldown", activeRun: run });
  }

  const gear = gearBonus ? parseGearBonus(gearBonus) : parseGearBonus(run.gearBonus);
  const armorRed = Math.min(0.55, gear.armorPower * 0.045);
  enemy.lastHitAt = now;
  const rawDmg = Math.max(1, enemy.atk + randomInt(-2, 2));
  const enemyDmg = Math.max(1, Math.round(rawDmg * (1 - armorRed)));
  run.hp = Math.max(0, run.hp - enemyDmg);

  let defeated = false;
  let lostBag = null;
  let dropCreated = null;
  if (run.hp <= 0) {
    defeated = true;
    const death = handlePlayerDeath(user, run, playerX, playerY, now);
    lostBag = death.lostBag;
    dropCreated = death.dropCreated;
  } else {
    run.lastActionAt = now;
  }

  user.updatedAt = now;
  saveDb();

  res.json({
    hit: true,
    enemyId: enemy.id,
    enemyDmg,
    defeated,
    lostBag,
    dropCreated,
    phases: serializePhases(user),
    activeRun: user.activeRun
  });
});

router.post("/heal", (req, res) => {
  const { uid, gearBonus } = req.body || {};
  if (!uid) return res.status(400).json({ error: "Missing uid" });

  const user = getOrCreateUser(uid);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  if (run.springUsed) {
    return res.status(400).json({ error: "Spring already used on this floor" });
  }

  const gear = gearBonus ? parseGearBonus(gearBonus) : parseGearBonus(run.gearBonus);
  const healAmt = 45 + Math.round(gear.cookingHealBonus * 0.5);
  const before = run.hp;
  run.hp = Math.min(run.maxHp, run.hp + healAmt);
  run.springUsed = true;
  run.lastActionAt = Date.now();
  user.updatedAt = Date.now();
  saveDb();

  res.json({
    ok: true,
    healed: run.hp - before,
    activeRun: user.activeRun
  });
});

router.post("/puzzle", (req, res) => {
  const { uid, name, nodeId } = req.body || {};
  if (!uid || !nodeId) return res.status(400).json({ error: "Missing uid or nodeId" });

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  const puzzle = run.puzzle;
  if (!puzzle || !Array.isArray(puzzle.nodes)) {
    return res.status(400).json({ error: "No puzzle on this floor" });
  }
  if (puzzle.solved) {
    return res.json({
      ok: true,
      alreadySolved: true,
      solvedNow: false,
      sequenceReset: false,
      activeRun: user.activeRun
    });
  }

  const node = puzzle.nodes.find((n) => n.id === nodeId);
  if (!node) return res.status(404).json({ error: "Puzzle node not found" });

  let sequenceReset = false;
  let solvedNow = false;
  let activated = false;
  let toggledIds = [node.id];

  if (puzzle.mode === "sequence") {
    const expectedOrder = (Number(puzzle.stepOrder) || 0) + 1;
    if (node.active) {
      return res.json({ ok: true, activated: false, mode: "sequence", nodeId: node.id, solvedNow: false, sequenceReset: false, activeRun: user.activeRun });
    }
    if (Number(node.order) === expectedOrder) {
      node.active = true;
      activated = true;
      puzzle.stepOrder = expectedOrder;
      if (expectedOrder >= puzzle.nodes.length) {
        puzzle.solved = true;
        run.puzzleSolved = true;
        for (const g of puzzle.gates || []) g.open = true;
        solvedNow = true;
      }
    } else {
      sequenceReset = true;
      puzzle.stepOrder = 0;
      for (const n of puzzle.nodes) n.active = false;
    }
  } else if (puzzle.mode === "toggle") {
    const toToggle = Array.isArray(node.toggles) && node.toggles.length > 0 ? node.toggles : [node.id];
    toggledIds = [];
    for (const targetId of toToggle) {
      const targetNode = puzzle.nodes.find((n) => n.id === targetId);
      if (targetNode) {
        targetNode.active = !targetNode.active;
        toggledIds.push(targetNode.id);
      }
    }
    activated = true;
    if (puzzle.nodes.every((n) => n.active)) {
      puzzle.solved = true;
      run.puzzleSolved = true;
      for (const g of puzzle.gates || []) g.open = true;
      solvedNow = true;
    }
  } else if (puzzle.mode === "cycle") {
    const cycleCount = Math.max(2, Number(puzzle.cycleCount) || 3);
    node.state = ((Number(node.state) || 0) + 1) % cycleCount;
    node.active = Number(node.state) === Number(node.targetState);
    activated = true;
    if (puzzle.nodes.every((n) => Number(n.state) === Number(n.targetState))) {
      puzzle.solved = true;
      run.puzzleSolved = true;
      for (const g of puzzle.gates || []) g.open = true;
      solvedNow = true;
    }
  } else {
    // "all" pressure plates mode
    node.active = true;
    activated = true;
    if (puzzle.nodes.every((n) => n.active)) {
      puzzle.solved = true;
      run.puzzleSolved = true;
      for (const g of puzzle.gates || []) g.open = true;
      solvedNow = true;
    }
  }

  if (solvedNow) {
    recordMissionProgress(uid, "dungeon_puzzles", 1, now);
  }

  run.lastActionAt = now;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    activated,
    mode: puzzle.mode || "all",
    nodeId: node.id,
    toggledIds,
    solvedNow,
    sequenceReset,
    activeRun: user.activeRun
  });
});

router.post("/open-chest", (req, res) => {
  const { uid, name } = req.body || {};
  if (!uid) return res.status(400).json({ error: "Missing uid" });

  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  if (!run.cleared) {
    return res.status(400).json({ error: "Defeat all enemies on this floor first" });
  }
  if (run.puzzle && !run.puzzle.solved) {
    return res.status(400).json({ error: "Solve the floor rune puzzle to open the gate first", puzzleLocked: true });
  }
  if (!run.chest || run.chest.opened) {
    return res.status(400).json({ error: "Chest already opened" });
  }
  if (!run.bag) run.bag = createEmptyBag();

  const loot = rollChestLoot(run.floor, run.phaseNumber || 1);
  run.chest.opened = true;
  run.chest.loot = loot;
  addLootToBag(run.bag, loot);
  user.totalChests = (user.totalChests || 0) + 1;

  run.lastActionAt = Date.now();
  user.updatedAt = Date.now();
  saveDb();

  res.json({
    ok: true,
    loot,
    phases: serializePhases(user),
    activeRun: user.activeRun
  });
});

router.post("/pickup-drop", (req, res) => {
  const { uid, name, dropId } = req.body || {};
  if (!uid || !dropId) return res.status(400).json({ error: "Missing uid or dropId" });

  const now = Date.now();
  pruneDrops(now);
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "Must be in an active dungeon run" });
  }
  if (!run.bag) run.bag = createEmptyBag();

  const idx = dbState.dungeonDrops.findIndex((d) => d.id === dropId);
  if (idx === -1) {
    return res.status(404).json({ error: "Loot drop already claimed or expired" });
  }
  const drop = dbState.dungeonDrops[idx];
  if (String(drop.victimUid) === String(uid)) {
    return res.status(403).json({ error: "You cannot recover your own lost loot drop" });
  }

  const claimedBag = drop.bag;
  addLootToBag(run.bag, claimedBag);
  dbState.dungeonDrops.splice(idx, 1);

  run.lastActionAt = now;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    victimName: drop.victimName,
    claimedBag,
    activeRun: user.activeRun,
    floorDrops: getDropsForFloor(run.phaseId, run.floor, now)
  });
});

router.post("/next-floor", async (req, res) => {
  const { uid: rawUid, name, pursued } = req.body || {};
  if (!rawUid) return res.status(400).json({ error: "Missing uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  if (pursued) {
    return res.status(400).json({ error: "Cannot leave floor while pursued by an enemy", pursued: true });
  }
  if (!run.cleared) {
    return res.status(400).json({ error: "Floor is not cleared yet" });
  }
  if (run.puzzle && !run.puzzle.solved) {
    return res.status(400).json({ error: "Solve the floor rune puzzle to open the gate first", puzzleLocked: true });
  }

  const phase = getPhaseConfig(run.phaseId);
  const maxFloors = phase ? phase.totalFloors : 10;

  if (run.floor >= maxFloors) {
    const bankedLoot = run.bag ? JSON.parse(JSON.stringify(run.bag)) : createEmptyBag();
    let dailyPoints = null;
    if ((bankedLoot.pp || 0) > 0) {
      const updated = recordDailyPoints(uid, user.name, bankedLoot.pp, now);
      dailyPoints = updated?.points ?? null;
      if (auth.idToken) {
        persistUserPoolToFirebase(uid, auth.idToken).catch(() => {});
      }
    }

    user.activeRun = null;
    user.updatedAt = now;
    saveDb();
    return res.json({
      ok: true,
      completedPhase: true,
      bankedLoot,
      dailyPoints,
      phases: serializePhases(user),
      activeRun: null
    });
  }

  const { nextRun, respawned } = transitionRunToFloor(user, run, run.floor + 1, {
    healOnAdvance: 35,
    now
  });

  user.activeRun = nextRun;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    completedPhase: false,
    respawned,
    phases: serializePhases(user),
    activeRun: user.activeRun,
    floorDrops: getDropsForFloor(nextRun.phaseId, nextRun.floor, now)
  });
});

// Return floor-by-floor (floor -> floor - 1) toward dungeon exit
router.post("/prev-floor", (req, res) => {
  const { uid, name, pursued } = req.body || {};
  if (!uid) return res.status(400).json({ error: "Missing uid" });

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  if (pursued) {
    return res.status(400).json({ error: "Cannot leave floor while pursued by an enemy", pursued: true });
  }
  if (run.floor <= 1) {
    return res.status(400).json({ error: "Already on Floor 1; use the exit door to leave the dungeon." });
  }

  const { nextRun, respawned } = transitionRunToFloor(user, run, run.floor - 1, {
    healOnAdvance: 0,
    now
  });

  user.activeRun = nextRun;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    respawned,
    phases: serializePhases(user),
    activeRun: user.activeRun,
    floorDrops: getDropsForFloor(nextRun.phaseId, nextRun.floor, now)
  });
});

// 5-floor downward-only shortcut (Floor 5, 15...) & 10-floor upward shortcut (Floor 10, 20...)
router.post("/shortcut", async (req, res) => {
  const { uid: rawUid, name, direction, pursued } = req.body || {};
  if (!rawUid) return res.status(400).json({ error: "Missing uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  if (pursued) {
    return res.status(400).json({ error: "Cannot leave floor while pursued by an enemy", pursued: true });
  }

  const f = Number(run.floor) || 1;
  const dir = direction === "up" ? "up" : direction === "down" ? "down" : "";
  if (!dir) return res.status(400).json({ error: "Invalid shortcut direction" });

  // Every 5th floor (5, 15, ...) can ONLY take you downward
  if (dir === "down") {
    if (f % 5 !== 0 || f % 10 === 0) {
      return res.status(400).json({ error: "Downward shortcut is only available on floor 5 intervals" });
    }
    if (!canUseDownwardFiveShortcut(user, run.phaseId, f)) {
      return res.status(403).json({ error: "Downward 5-floor shortcut not unlocked yet" });
    }
    const { nextRun, respawned } = transitionRunToFloor(user, run, f + 5, { healOnAdvance: 0, now });
    user.activeRun = nextRun;
    user.updatedAt = now;
    saveDb();
    return res.json({
      ok: true,
      direction: "down",
      respawned,
      exitedToSurface: false,
      phases: serializePhases(user),
      activeRun: user.activeRun,
      floorDrops: getDropsForFloor(nextRun.phaseId, nextRun.floor, now)
    });
  }

  // Every 10th floor (10, 20, ...) allows ascending 10 floors if upper floors completed
  if (f % 10 !== 0) {
    return res.status(400).json({ error: "Upward 10-floor shortcut is only available every 10 floors" });
  }
  if (!canUseUpwardTenShortcut(user, run.phaseId, f)) {
    return res.status(403).json({ error: "Complete the floors above first to unlock the 10-floor upward shortcut" });
  }

  const target = f - 10;
  if (target <= 0) {
    const bankedLoot = run.bag ? JSON.parse(JSON.stringify(run.bag)) : createEmptyBag();
    let dailyPoints = null;
    if ((bankedLoot.pp || 0) > 0) {
      const updated = recordDailyPoints(uid, user.name, bankedLoot.pp, now);
      dailyPoints = updated?.points ?? null;
      if (auth.idToken) {
        persistUserPoolToFirebase(uid, auth.idToken).catch(() => {});
      }
    }
    user.activeRun = null;
    user.updatedAt = now;
    saveDb();
    return res.json({
      ok: true,
      direction: "up",
      exitedToSurface: true,
      bankedLoot,
      dailyPoints,
      phases: serializePhases(user),
      activeRun: null
    });
  }

  const { nextRun, respawned } = transitionRunToFloor(user, run, target, { healOnAdvance: 0, now });
  user.activeRun = nextRun;
  user.updatedAt = now;
  saveDb();
  return res.json({
    ok: true,
    direction: "up",
    respawned,
    exitedToSurface: false,
    phases: serializePhases(user),
    activeRun: user.activeRun,
    floorDrops: getDropsForFloor(nextRun.phaseId, nextRun.floor, now)
  });
});

// Safe extraction via Dungeon Exit Door on Floor 1: banks run.bag loot to wallet & Daily Pool
router.post("/extract", async (req, res) => {
  const { uid: rawUid, name, pursued } = req.body || {};
  if (!rawUid) return res.status(400).json({ error: "Missing uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    user.activeRun = null;
    saveDb();
    return res.json({ ok: true, bankedLoot: createEmptyBag(), phases: serializePhases(user), activeRun: null });
  }
  if (pursued) {
    return res.status(400).json({ error: "Cannot leave floor while pursued by an enemy", pursued: true });
  }
  if (Number(run.floor) > 1) {
    return res.status(400).json({
      error: "Return floor by floor to Floor 1 to exit the dungeon.",
      mustReturnFloorByFloor: true
    });
  }

  const bankedLoot = run.bag ? JSON.parse(JSON.stringify(run.bag)) : createEmptyBag();
  let dailyPoints = null;
  if ((bankedLoot.pp || 0) > 0) {
    const updated = recordDailyPoints(uid, user.name, bankedLoot.pp, now);
    dailyPoints = updated?.points ?? null;
    if (auth.idToken) {
      persistUserPoolToFirebase(uid, auth.idToken).catch(() => {});
    }
  }

  user.activeRun = null;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    bankedLoot,
    dailyPoints,
    phases: serializePhases(user),
    activeRun: null
  });
});

router.post("/abandon", (req, res) => {
  const { uid } = req.body || {};
  if (!uid) return res.status(400).json({ error: "Missing uid" });

  const user = getOrCreateUser(uid);
  user.activeRun = null;
  user.updatedAt = Date.now();
  saveDb();

  res.json({
    ok: true,
    phases: serializePhases(user),
    activeRun: null
  });
});

export default router;

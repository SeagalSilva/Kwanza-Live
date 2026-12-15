import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { recordDailyPoints } from "../services/dailyPool.js";
import { resolveOptionalFirebaseUid, persistUserPoolToFirebase } from "../services/firebasePoolSync.js";
import { atomicAdjustUserCurrency } from "../services/firebaseWallet.js";
import {
  TOTAL_DUNGEON_FLOORS,
  DUNGEON_PHASES,
  getPhaseConfig,
  getPhaseForGlobalFloor,
  getFloorTemplate,
  getFloorLayout,
  getFloorPuzzleState,
  getMonsterSpec,
  buildFloorEnemies,
  buildFloorRunState,
  isValidStartShortcutFloor,
  rollEnemyDrop,
  rollChestLoot,
  rollSecretChestLoot,
  createEmptyBag,
  addLootToBag,
  hasBagLoot,
  randomInt
} from "../dungeonData.js";
import { getToolDurability, consumeToolDurability } from "../services/durability.js";
import { recordMissionProgress } from "../services/missionsService.js";
import { getConsumableSpec } from "../../js/data/consumables.js";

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

function getEffectiveGearForDurability(uid, gear) {
  const out = { ...gear };
  let swordDur = null;
  let armorDur = null;
  if (out.swordId) {
    swordDur = getToolDurability(uid, out.swordId);
    if (swordDur.broken) out.swordPower = 0;
  }
  if (out.armorId) {
    armorDur = getToolDurability(uid, out.armorId);
    if (armorDur.broken) out.armorPower = 0;
  }
  return { gear: out, swordDur, armorDur };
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
  const fNum = Number(floor);
  return dbState.dungeonDrops.filter(
    (d) => Number(d.floor) === fNum && (!phaseId || d.phaseId === phaseId || getPhaseForGlobalFloor(fNum).id === d.phaseId)
  );
}

function syncLegacyPhaseProgress(user) {
  const globalHigh = Math.max(1, Math.min(TOTAL_DUNGEON_FLOORS, Math.floor(Number(user.highestFloor) || 1)));
  user.highestFloor = globalHigh;

  const set = new Set();
  for (const f of user.completedFloors || []) {
    const n = Math.floor(Number(f));
    if (Number.isFinite(n) && n >= 1 && n <= TOTAL_DUNGEON_FLOORS) set.add(n);
  }
  for (const arr of Object.values(user.completedFloorsByPhase || {})) {
    if (!Array.isArray(arr)) continue;
    for (const f of arr) {
      const n = Math.floor(Number(f));
      if (Number.isFinite(n) && n >= 1 && n <= TOTAL_DUNGEON_FLOORS) set.add(n);
    }
  }
  user.completedFloors = [...set].sort((a, b) => a - b);

  if (!user.highestFloorByPhase || typeof user.highestFloorByPhase !== "object") {
    user.highestFloorByPhase = {};
  }
  if (!user.completedFloorsByPhase || typeof user.completedFloorsByPhase !== "object") {
    user.completedFloorsByPhase = {};
  }
  if (!user.clearsByPhase || typeof user.clearsByPhase !== "object") {
    user.clearsByPhase = {};
  }

  for (const p of DUNGEON_PHASES) {
    if (typeof user.clearsByPhase[p.id] !== "number") user.clearsByPhase[p.id] = 0;
    const prevPhase = p.number > 1 ? DUNGEON_PHASES.find((x) => x.number === p.number - 1) : null;
    const unlocked = p.number === 1 || globalHigh >= p.startFloor || (prevPhase && (user.clearsByPhase[prevPhase.id] || 0) >= 1);
    if (unlocked) {
      const phaseHigh = Math.max(p.startFloor, Math.min(p.endFloor, globalHigh));
      user.highestFloorByPhase[p.id] = Math.max(phaseHigh, Number(user.highestFloorByPhase[p.id]) || p.startFloor);
    } else {
      user.highestFloorByPhase[p.id] = 0;
    }
    user.completedFloorsByPhase[p.id] = user.completedFloors.filter((f) => f >= p.startFloor && f <= p.endFloor);
  }
}

function getOrCreateUser(uid, name = "Jogador") {
  if (!dbState.dungeonUsers || typeof dbState.dungeonUsers !== "object") {
    dbState.dungeonUsers = {};
  }
  const key = String(uid);
  if (!dbState.dungeonUsers[key]) {
    dbState.dungeonUsers[key] = {
      uid: key,
      name: String(name || "Jogador"),
      highestFloor: 1,
      completedFloors: [],
      highestFloorByPhase: { forest_entrance: 1 },
      clearsByPhase: { forest_entrance: 0, crystal_caverns: 0, ember_ruins: 0 },
      completedFloorsByPhase: { forest_entrance: [], crystal_caverns: [], ember_ruins: [] },
      claimedSecrets: { floor20_silver: false },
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
  if (!u.claimedSecrets || typeof u.claimedSecrets !== "object") {
    u.claimedSecrets = { floor20_silver: false };
  }
  if (typeof u.claimedSecrets.floor20_silver !== "boolean") {
    u.claimedSecrets.floor20_silver = false;
  }

  // Migrate legacy highestFloorByPhase -> global highestFloor if needed
  const legacyMax = Math.max(
    1,
    Number(u.highestFloor) || 1,
    Number(u.highestFloorByPhase.forest_entrance) || 1,
    Number(u.highestFloorByPhase.crystal_caverns) || 0,
    Number(u.highestFloorByPhase.ember_ruins) || 0,
    (u.clearsByPhase.forest_entrance || 0) >= 1 ? 11 : 1,
    (u.clearsByPhase.crystal_caverns || 0) >= 1 ? 31 : 1
  );
  u.highestFloor = Math.min(TOTAL_DUNGEON_FLOORS, legacyMax);
  if (!Array.isArray(u.completedFloors)) {
    u.completedFloors = [];
  }
  syncLegacyPhaseProgress(u);

  if (name && typeof name === "string" && name.trim()) {
    u.name = name.trim();
  }
  return u;
}

function getEffectiveHighestFloor(user) {
  let maxF = Math.max(
    1,
    Number(user?.highestFloor) || 1,
    Number(user?.highestFloorByPhase?.forest_entrance) || 1,
    Number(user?.highestFloorByPhase?.crystal_caverns) || 0,
    Number(user?.highestFloorByPhase?.ember_ruins) || 0
  );
  if ((user?.clearsByPhase?.forest_entrance || 0) >= 1) maxF = Math.max(maxF, 11);
  if ((user?.clearsByPhase?.crystal_caverns || 0) >= 1) maxF = Math.max(maxF, 31);
  if ((user?.clearsByPhase?.ember_ruins || 0) >= 1) maxF = TOTAL_DUNGEON_FLOORS;
  return Math.min(TOTAL_DUNGEON_FLOORS, maxF);
}

function isPhaseUnlocked(user, phase) {
  if (!phase || phase.comingSoon) return false;
  if (phase.number === 1) return true;
  const high = getEffectiveHighestFloor(user);
  if (high >= phase.startFloor) return true;
  const prevPhase = DUNGEON_PHASES.find((p) => p.number === phase.number - 1);
  return Boolean(prevPhase && (user?.clearsByPhase?.[prevPhase.id] || 0) >= 1);
}

function markFloorCompleted(user, floorNum) {
  if (!Array.isArray(user.completedFloors)) user.completedFloors = [];
  const f = Math.floor(Number(floorNum));
  if (Number.isFinite(f) && f >= 1 && f <= TOTAL_DUNGEON_FLOORS && !user.completedFloors.includes(f)) {
    user.completedFloors.push(f);
    user.completedFloors.sort((a, b) => a - b);
  }
  syncLegacyPhaseProgress(user);
}

export function canUseUpwardTenShortcut(user, phaseIdOrFloor, maybeFloorNum = undefined) {
  const raw = maybeFloorNum !== undefined ? maybeFloorNum : phaseIdOrFloor;
  const f = Math.floor(Number(raw));
  if (!Number.isFinite(f) || f < 10 || f % 10 !== 0 || f > TOTAL_DUNGEON_FLOORS) return false;

  const phase = getPhaseForGlobalFloor(f);
  const clears = Number(user?.clearsByPhase?.[phase?.id]) || 0;
  if (clears >= 1) return true;
  if (getEffectiveHighestFloor(user) > f) return true;

  const completed = new Set([
    ...(user?.completedFloors || []),
    ...(user?.completedFloorsByPhase?.[phase?.id] || [])
  ]);
  for (let i = Math.max(1, f - 9); i <= f; i++) {
    if (!completed.has(i)) return false;
  }
  return true;
}

export function canUseDownwardFiveShortcut(user, phaseIdOrFloor, maybeFloorNum = undefined) {
  const raw = maybeFloorNum !== undefined ? maybeFloorNum : phaseIdOrFloor;
  const f = Math.floor(Number(raw));
  if (!Number.isFinite(f) || f < 5 || f % 5 !== 0 || f % 10 === 0) return false;
  if (f + 5 > TOTAL_DUNGEON_FLOORS) return false;
  const maxUnlocked = getEffectiveHighestFloor(user);
  return maxUnlocked >= f + 5;
}

function decorateRunShortcutFlags(user, run) {
  if (!run) return null;
  const f = Math.max(1, Math.min(TOTAL_DUNGEON_FLOORS, Math.floor(Number(run.floor) || 1)));
  const phase = getPhaseForGlobalFloor(f);
  run.phaseId = phase.id;
  run.phaseNumber = phase.number;
  run.phaseNamePt = phase.namePt;
  run.phaseNameEn = phase.nameEn;
  run.phaseStartFloor = phase.startFloor;
  run.phaseEndFloor = phase.endFloor;
  run.phaseTotalFloors = phase.totalFloors;
  run.nextPhaseId = phase.nextPhaseId || null;
  run.totalFloors = TOTAL_DUNGEON_FLOORS;
  run.isBossFloor = f === phase.endFloor;
  run.isFinalDungeonFloor = f === TOTAL_DUNGEON_FLOORS;

  if (!run.layout) {
    run.layout = getFloorLayout(phase.id, f);
  }
  if (run.puzzle === undefined) {
    run.puzzle = getFloorPuzzleState(phase.id, f);
  }
  run.puzzleSolved = run.puzzle ? Boolean(run.puzzle.solved) : true;
  if (run.secret === undefined) {
    const tpl = getFloorTemplate(phase.id, f);
    run.secret = tpl?.secret
      ? {
          wall: { ...tpl.secret.wall },
          chest: { ...tpl.secret.chest },
          roomTiles: (tpl.secret.roomTiles || []).map((rt) => ({ ...rt })),
          isFloor20Silver: Boolean(tpl.secret.isFloor20Silver),
          opened: false,
          chestOpened: false,
          loot: null
        }
      : null;
  }
  if (!run.difficultyType) {
    const tpl = getFloorTemplate(phase.id, f);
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

  run.shortcut = null;
  if (f % 5 === 0 && f % 10 !== 0 && f + 5 <= TOTAL_DUNGEON_FLOORS) {
    run.shortcut = {
      direction: "down",
      targetFloor: f + 5,
      unlocked: canUseDownwardFiveShortcut(user, phase.id, f)
    };
  } else if (f % 10 === 0) {
    const targetFloor = Math.max(0, f - 10);
    run.shortcut = {
      direction: "up",
      targetFloor,
      unlocked: canUseUpwardTenShortcut(user, phase.id, f)
    };
  }
  return run;
}

function serializePhases(user) {
  const high = user ? getEffectiveHighestFloor(user) : 1;
  const completedAll = new Set(user?.completedFloors || []);
  return DUNGEON_PHASES.map((p) => {
    const unlocked = user ? isPhaseUnlocked(user, p) : p.number === 1;
    const highestFloor = unlocked
      ? Math.max(p.startFloor, Math.min(p.endFloor, high))
      : 0;
    const clears = Number(user?.clearsByPhase?.[p.id]) || 0;
    const completedFloors = unlocked
      ? [...completedAll].filter((f) => f >= p.startFloor && f <= p.endFloor).sort((a, b) => a - b)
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
    puzzle: run.puzzle ? JSON.parse(JSON.stringify(run.puzzle)) : null,
    secret: run.secret ? JSON.parse(JSON.stringify(run.secret)) : null
  };
}

function transitionRunToFloor(user, run, targetFloor, { healOnAdvance = 0, now = Date.now() } = {}) {
  saveCurrentFloorSnapshot(run);
  const floorStates = run.floorStates || {};
  const clampedTarget = Math.max(1, Math.min(TOTAL_DUNGEON_FLOORS, Math.floor(Number(targetFloor) || 1)));
  const targetPhase = getPhaseForGlobalFloor(clampedTarget);
  const template = getFloorTemplate(targetPhase.id, clampedTarget);
  const { gear } = getEffectiveGearForDurability(user.uid, parseGearBonus(run.gearBonus));

  const saved = floorStates[String(clampedTarget)];
  let nextEnemies;
  let nextCleared = false;
  let nextChest;
  let nextSpringUsed = false;
  let nextPuzzle = getFloorPuzzleState(targetPhase.id, clampedTarget);
  let nextSecret = template.secret
    ? {
        wall: { ...template.secret.wall },
        chest: { ...template.secret.chest },
        roomTiles: (template.secret.roomTiles || []).map((rt) => ({ ...rt })),
        isFloor20Silver: Boolean(template.secret.isFloor20Silver),
        opened: false,
        chestOpened: false,
        loot: null
      }
    : null;
  let respawned = false;

  if (saved) {
    const allDead = !!saved.cleared || (Array.isArray(saved.enemies) && saved.enemies.length > 0 && saved.enemies.every((e) => e.hp <= 0));
    if (allDead) {
      nextEnemies = buildFloorEnemies(targetPhase.id, clampedTarget);
      nextCleared = false;
      respawned = true;
    } else {
      nextEnemies = JSON.parse(JSON.stringify(saved.enemies || buildFloorEnemies(targetPhase.id, clampedTarget)));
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
    if (saved.secret) {
      nextSecret = JSON.parse(JSON.stringify(saved.secret));
    }
  } else {
    const fresh = buildFloorRunState(targetPhase.id, clampedTarget, run.bag);
    nextEnemies = fresh.enemies;
    nextChest = fresh.chest;
    nextSpringUsed = false;
    nextCleared = false;
    nextPuzzle = fresh.puzzle;
    nextSecret = fresh.secret;
  }

  const baseMaxHp = 120 + gear.maxHpBonus + gear.armorPower * 8;
  const nextHp = healOnAdvance > 0
    ? Math.min(baseMaxHp, (run.hp || baseMaxHp) + healOnAdvance)
    : Math.min(baseMaxHp, run.hp || baseMaxHp);

  const nextRun = {
    phaseId: targetPhase.id,
    phaseNumber: targetPhase.number,
    phaseNamePt: targetPhase.namePt,
    phaseNameEn: targetPhase.nameEn,
    phaseStartFloor: targetPhase.startFloor,
    phaseEndFloor: targetPhase.endFloor,
    phaseTotalFloors: targetPhase.totalFloors,
    nextPhaseId: targetPhase.nextPhaseId || null,
    theme: targetPhase.theme,
    totalFloors: TOTAL_DUNGEON_FLOORS,
    floor: clampedTarget,
    floorNamePt: template.namePt,
    floorNameEn: template.nameEn,
    difficultyType: template.difficultyType || "standard",
    isBossFloor: clampedTarget === targetPhase.endFloor,
    isFinalDungeonFloor: clampedTarget === TOTAL_DUNGEON_FLOORS,
    layout: getFloorLayout(targetPhase.id, clampedTarget),
    puzzle: nextPuzzle,
    puzzleSolved: nextPuzzle ? Boolean(nextPuzzle.solved) : true,
    secret: nextSecret,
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
    totalFloors: TOTAL_DUNGEON_FLOORS,
    phases: serializePhases(user),
    progress: user
      ? {
          highestFloor: user.highestFloor,
          completedFloors: user.completedFloors,
          highestFloorByPhase: user.highestFloorByPhase,
          clearsByPhase: user.clearsByPhase,
          completedFloorsByPhase: user.completedFloorsByPhase,
          claimedSecrets: user.claimedSecrets,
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

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  if (!isPhaseUnlocked(user, phase)) {
    return res.status(403).json({ error: "Fase bloqueada! Conclua a fase anterior para desbloquear este marco." });
  }

  const { gear } = getEffectiveGearForDurability(uid, parseGearBonus(gearBonus));
  const maxUnlocked = Math.max(phase.startFloor, Math.min(phase.endFloor, getEffectiveHighestFloor(user)));

  // Resume active run if already live
  if (
    startFloor === undefined &&
    user.activeRun &&
    user.activeRun.hp > 0 &&
    !(Number(user.activeRun.floor) >= TOTAL_DUNGEON_FLOORS && user.activeRun.cleared && user.activeRun.phaseCompleted)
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

  let targetFloor = phase.startFloor;
  if (startFloor !== undefined) {
    const reqFloor = Math.floor(Number(startFloor));
    if (!isValidStartShortcutFloor(reqFloor, maxUnlocked, phase.id)) {
      return res.status(400).json({
        error: "Atalho inválido. Apenas o andar inicial do marco ou atalhos de 5 em 5 andares desbloqueados."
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

  const rawGear = gearBonus ? parseGearBonus(gearBonus) : parseGearBonus(run.gearBonus);
  const { gear, swordDur, armorDur } = getEffectiveGearForDurability(uid, rawGear);
  run.gearBonus = gear;

  if (gear.swordId && swordDur?.broken) {
    return res.status(400).json({ allowed: false, error: "Sua espada quebrou! Repare-a no ferreiro.", swordBroken: true, toolBroken: true });
  }

  const critProb = Math.min(0.65, 0.24 + gear.critChancePct / 100);
  const isCrit = Math.random() < critProb;
  const minAtk = 16 + gear.swordPower * 3 + gear.attackDmgBonus;
  const maxAtk = 24 + gear.swordPower * 4 + gear.attackDmgBonus;
  run.atkMin = minAtk;
  run.atkMax = maxAtk;
  const baseDmg = randomInt(minAtk, maxAtk);
  const playerDmg = isCrit ? Math.round(baseDmg * 1.6) : baseDmg;

  enemy.hp = Math.max(0, enemy.hp - playerDmg);
  let swordDurAfter = swordDur;
  let armorDurAfter = armorDur;
  if (gear.swordId) {
    swordDurAfter = consumeToolDurability(uid, gear.swordId, 1);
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
    const armorRed = armorDur?.broken ? 0 : Math.min(0.55, gear.armorPower * 0.045);
    const rawDmg = Math.max(1, enemy.atk + randomInt(-2, 2));
    enemyDmg = Math.max(1, Math.round(rawDmg * (1 - armorRed)));
    run.hp = Math.max(0, run.hp - enemyDmg);
    enemy.lastHitAt = now;
    if (gear.armorId && !armorDur?.broken && enemyDmg > 0) {
      armorDurAfter = consumeToolDurability(uid, gear.armorId, 1);
    }
  }

  const allDead = run.enemies.every((e) => e.hp <= 0);
  if (allDead) {
    const wasAlreadyCleared = !!run.cleared;
    run.cleared = true;
    if (!wasAlreadyCleared) {
      recordMissionProgress(uid, "dungeon_floors", 1, now);
    }
    const phase = getPhaseForGlobalFloor(run.floor);
    const prevHigh = getEffectiveHighestFloor(user);
    if (run.floor < TOTAL_DUNGEON_FLOORS && run.floor + 1 > prevHigh) {
      user.highestFloor = run.floor + 1;
    }
    if (run.floor === phase.endFloor && !run.phaseCompleted) {
      run.phaseCompleted = true;
      user.clearsByPhase[phase.id] = (user.clearsByPhase[phase.id] || 0) + 1;
    }
    markFloorCompleted(user, run.floor);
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
    toolDurability: {
      swordId: gear.swordId || null,
      sword: swordDurAfter,
      armorId: gear.armorId || null,
      armor: armorDurAfter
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

  const rawGear = gearBonus ? parseGearBonus(gearBonus) : parseGearBonus(run.gearBonus);
  const { gear, armorDur } = getEffectiveGearForDurability(uid, rawGear);
  const armorRed = armorDur?.broken ? 0 : Math.min(0.55, gear.armorPower * 0.045);
  enemy.lastHitAt = now;
  const rawDmg = Math.max(1, enemy.atk + randomInt(-2, 2));
  const enemyDmg = Math.max(1, Math.round(rawDmg * (1 - armorRed)));
  run.hp = Math.max(0, run.hp - enemyDmg);

  let armorDurAfter = armorDur;
  if (gear.armorId && !armorDur?.broken && enemyDmg > 0) {
    armorDurAfter = consumeToolDurability(uid, gear.armorId, 1);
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
    hit: true,
    enemyId: enemy.id,
    enemyDmg,
    defeated,
    lostBag,
    dropCreated,
    toolDurability: {
      armorId: gear.armorId || null,
      armor: armorDurAfter
    },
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

router.post("/consume-food", (req, res) => {
  const { uid, name, itemId, cookBonus } = req.body || {};
  if (!uid || !itemId) return res.status(400).json({ allowed: false, error: "Missing uid or itemId" });

  const spec = getConsumableSpec(itemId);
  if (!spec) {
    return res.status(400).json({ allowed: false, error: "Item is not edible" });
  }

  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ allowed: false, error: "No active dungeon run" });
  }

  const bonus = spec.kind === "dish" ? Math.max(0, Math.min(80, Math.round(Number(cookBonus) || 0))) : 0;
  const totalHpGain = Math.max(0, (Number(spec.hpGain) || 0) + bonus);
  const before = run.hp;
  run.hp = Math.min(run.maxHp, run.hp + totalHpGain);
  const hpGained = Math.max(0, run.hp - before);

  run.lastActionAt = Date.now();
  user.updatedAt = Date.now();
  saveDb();

  res.json({
    ok: true,
    allowed: true,
    itemId,
    hpGained,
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

router.post("/secret-open", (req, res) => {
  const { uid, name } = req.body || {};
  if (!uid) return res.status(400).json({ error: "Missing uid" });

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  if (!run.secret) {
    return res.status(400).json({ error: "No secret passage on this floor" });
  }
  if (run.secret.opened) {
    return res.json({ ok: true, alreadyOpened: true, secret: run.secret, activeRun: user.activeRun });
  }

  run.secret.opened = true;
  run.lastActionAt = now;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    alreadyOpened: false,
    secret: run.secret,
    activeRun: user.activeRun
  });
});

router.post("/secret-chest", async (req, res) => {
  const { uid: rawUid, name } = req.body || {};
  if (!rawUid) return res.status(400).json({ error: "Missing uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  const now = Date.now();
  const user = getOrCreateUser(uid, name);
  const run = user.activeRun;
  if (!run || run.hp <= 0) {
    return res.status(400).json({ error: "No active run" });
  }
  if (!run.secret) {
    return res.status(400).json({ error: "No secret chamber on this floor" });
  }
  if (!run.secret.opened) {
    return res.status(400).json({ error: "Open the cracked secret wall first" });
  }
  if (run.secret.chestOpened) {
    return res.status(400).json({ error: "Secret chest already opened on this floor" });
  }
  if (!run.bag) run.bag = createEmptyBag();
  if (!user.claimedSecrets || typeof user.claimedSecrets !== "object") {
    user.claimedSecrets = { floor20_silver: false };
  }

  const alreadyClaimedFloor20Silver = Boolean(user.claimedSecrets.floor20_silver);
  const loot = rollSecretChestLoot(run.floor, run.phaseNumber || 1, { alreadyClaimedFloor20Silver });

  run.secret.chestOpened = true;
  run.secret.loot = loot;
  user.totalChests = (user.totalChests || 0) + 1;

  const silverClaimed = Math.max(0, Number(loot.silver) || 0);
  let creditedServerSide = false;
  let newSilver = null;

  if (silverClaimed > 0) {
    user.claimedSecrets.floor20_silver = true;
    if (auth.verified && auth.idToken) {
      const walletRes = await atomicAdjustUserCurrency(uid, auth.idToken, "silver", silverClaimed);
      if (walletRes.ok) {
        creditedServerSide = true;
        newSilver = walletRes.current;
      }
    }
  }

  // Add only non-silver loot to the carry bag so silver is never double-credited
  addLootToBag(run.bag, {
    pp: loot.pp || 0,
    silver: 0,
    seeds: loot.seeds || {},
    items: loot.items || {}
  });

  run.lastActionAt = now;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    loot,
    silverClaimed,
    silverAlreadyClaimed: Boolean(loot.silverAlreadyClaimed),
    newSilver,
    creditedServerSide,
    phases: serializePhases(user),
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

  if (run.floor >= TOTAL_DUNGEON_FLOORS) {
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
      completedDungeon: true,
      bankedLoot,
      dailyPoints,
      phases: serializePhases(user),
      activeRun: null
    });
  }

  const prevPhaseId = run.phaseId;
  const prevPhaseNumber = run.phaseNumber;
  const { nextRun, respawned } = transitionRunToFloor(user, run, run.floor + 1, {
    healOnAdvance: 35,
    now
  });

  if (nextRun.floor > getEffectiveHighestFloor(user)) {
    user.highestFloor = nextRun.floor;
  }
  syncLegacyPhaseProgress(user);

  const crossedMilestone = prevPhaseId !== nextRun.phaseId;
  const phaseTransition = crossedMilestone
    ? {
        fromPhaseId: prevPhaseId,
        fromPhaseNumber: prevPhaseNumber,
        toPhaseId: nextRun.phaseId,
        toPhaseNumber: nextRun.phaseNumber,
        toPhaseNamePt: nextRun.phaseNamePt,
        toPhaseNameEn: nextRun.phaseNameEn
      }
    : null;

  user.activeRun = nextRun;
  user.updatedAt = now;
  saveDb();

  res.json({
    ok: true,
    completedPhase: Boolean(phaseTransition),
    completedDungeon: false,
    phaseTransition,
    respawned,
    phases: serializePhases(user),
    activeRun: user.activeRun,
    floorDrops: getDropsForFloor(nextRun.phaseId, nextRun.floor, now)
  });
});

// Return floor-by-floor (floor -> floor - 1) toward dungeon exit (works seamlessly across phase boundaries)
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

// 5-floor downward-only shortcut (Floor 5, 15, 25, 35, 45, 55) & 10-floor upward shortcut (Floor 10, 20, 30, 40, 50, 60)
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

  if (dir === "down") {
    if (f % 5 !== 0 || f % 10 === 0 || f + 5 > TOTAL_DUNGEON_FLOORS) {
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

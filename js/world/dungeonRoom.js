// Walkable Forest Dungeon room ("A entrada da Dungeon" - Phase 1, 10 unique floors + extensible themes).
// Features per-monster vision/range/cooldown, single ground attack telegraphs, floor-by-floor backtracking,
// 5-floor downward & 10-floor upward shortcuts, pursuit-locked exits, and respawn on annihilated floors.
import { TILE } from "../config.js";
import { S, energy, equippedTool, getLocalEquippedGear } from "../state.js";
import { emit } from "../bus.js";
import { t, getLang } from "../i18n.js";
import { getToolSpec } from "../data/tools.js";
import { itemName } from "../data/items.js";
import { updateLocalToolDurability } from "../systems/blacksmith.js";
import { getPlayerSkillSummary } from "../systems/skills.js";
import {
  playEnterBuilding,
  playSwordHit,
  playPunchHit,
  playPlayerHit,
  playEnemyDefeat,
  playDungeonHeal,
  playDungeonChest,
  playDungeonVictory,
  playCasinoLoss,
  playMonsterSound,
  playPuzzleNode,
  playSecretPassage
} from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { isModalOpen } from "../ui/modal.js";
import { drawCharacter } from "./character.js";
import { vectorToDir8 } from "./player.js";
import {
  triggerPlayerAction,
  getActivePlayerAction,
  drawActionEffects,
  spawnPlayerAttackFx,
  spawnPuzzleNodeFx,
  spawnPuzzleResetFx,
  spawnPuzzleSolvedFx,
  spawnDungeonSpringFx,
  spawnDungeonChestFx,
  spawnDungeonPortalFx,
  spawnSecretPassageFx,
  spawnPhaseTransitionFx
} from "./actionFx.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import {
  drawDungeonEnemy,
  drawEnemyAttackTelegraph,
  drawDungeonObstacle,
  drawDungeonPuzzleConduits,
  drawDungeonPuzzleSwitch,
  drawDungeonRuneGate,
  drawDungeonSecretWall,
  draw3DSecretChest,
  drawPlayerDungeonHpBar,
  drawDungeonDropBag,
  isPointInAttackArea
} from "./dungeonSprites.js";
import { getDungeonExit } from "./map.js";
import { commit, savePath } from "../systems/db.js";
import { increment } from "../firebase.js";
import { checkAndTriggerRoomTutorial } from "../ui/modals/roomTutorial.js";

async function getAuthHeaders(includeJson = false) {
  const headers = {};
  if (includeJson) headers["Content-Type"] = "application/json";
  try {
    if (S.user && typeof S.user.getIdToken === "function") {
      const token = await S.user.getIdToken();
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
  } catch (_) {}
  return headers;
}

function getDungeonGearBonus() {
  const swordId = equippedTool("sword");
  const armorId = equippedTool("armor");
  const swordSpec = getToolSpec(swordId, "sword");
  const armorSpec = getToolSpec(armorId, "armor");
  const skills = getPlayerSkillSummary();
  return {
    swordPower: swordSpec?.power || 0,
    armorPower: armorSpec?.power || 0,
    swordId: swordId || "",
    armorId: armorId || "",
    maxHpBonus: skills.maxHpBonus || 0,
    attackDmgBonus: skills.attackDmgBonus || 0,
    critChancePct: skills.critChancePct || 0,
    cookingHealBonus: skills.cookingHealBonus || 0
  };
}

export const DUNGEON_W = 22;
export const DUNGEON_H = 14;
export const DUNGEON_SPAWN = { x: 11, y: 11.4 };
export const DUNGEON_RETURN_SPAWN = { x: 11, y: 3.1 };
export const DUNGEON_EXIT = { x: 11, y: 12.9 };
export const DUNGEON_PORTAL = { x: 11, y: 2.0 };
export const DUNGEON_SPRING = { x: 3.5, y: 7.2 };
export const DUNGEON_SHORTCUT = { x: 18.2, y: 7.2 };

export function getDungeonDims(run = S.dungeon?.activeRun) {
  const layout = run?.layout;
  const w = Math.max(12, Math.min(36, Number(layout?.width) || DUNGEON_W));
  const h = Math.max(10, Math.min(24, Number(layout?.height) || DUNGEON_H));
  const cx = Math.floor(w / 2);
  const a = layout?.anchors || {};
  return {
    w,
    h,
    cx,
    exitCols: [cx - 1, cx],
    spawn: a.spawn || { x: cx, y: h - 2.6 },
    returnSpawn: a.returnSpawn || { x: cx, y: 3.1 },
    exit: a.exit || { x: cx, y: h - 1.1 },
    portal: a.portal || { x: cx, y: 2.0 },
    spring: a.spring || { x: 2.8, y: Math.round(h * 0.5) + 0.2 },
    shortcut: a.shortcut || { x: w - 3.2, y: Math.round(h * 0.5) + 0.2 }
  };
}

// Guardião Silvestre now guards the Dungeon Entrance outside in Town rather than inside floors.
export const DUNGEON_NPCS = [];

const DEFAULT_OBSTACLES = [
  { x: 5, y: 4, kind: "pillar" },
  { x: 16, y: 4, kind: "pillar" },
  { x: 5, y: 9, kind: "pillar" },
  { x: 16, y: 9, kind: "pillar" }
];

function getFloorObstacles(run = S.dungeon?.activeRun) {
  const obs = run?.layout?.obstacles;
  return Array.isArray(obs) && obs.length ? obs : DEFAULT_OBSTACLES;
}

let actionBusy = false;
let enemyStrikePending = false;
let lastDropsPollAt = 0;
let lastAutoPlateAt = 0;
let playerHurtUntil = 0;
let attackComboIdx = 0;
const enemyAiState = new Map();
const monsterAggroSoundAt = new Map();
const combatFloaters = [];

function pushFloater(x, y, text, color = "#ffffff") {
  combatFloaters.push({
    x,
    y,
    text,
    color,
    bornAt: Date.now(),
    ttl: 1200
  });
}

function createEnemyAiEntry(e) {
  const cooldownSec = (e.atkCooldownMs || 1900) / 1000;
  return {
    originX: e.x,
    originY: e.y,
    vx: 0,
    vy: 0,
    state: "patrol",
    patrolTimer: Math.random() * 4,
    patrolVx: 0,
    patrolVy: 0,
    atkCooldownRemaining: cooldownSec * 0.45,
    windupRemaining: 0,
    windupTotal: (e.windupMs || 680) / 1000,
    attackAngle: 0,
    facing: 1,
    lungeUntil: 0,
    lungeDx: 0,
    lungeDy: 0
  };
}

function resetAiStateForFloor(run) {
  enemyAiState.clear();
  monsterAggroSoundAt.clear();
  if (!run?.enemies) return;
  for (const e of run.enemies) {
    enemyAiState.set(e.id, createEnemyAiEntry(e));
  }
}

// Preserves live enemy positions whenever the server sends an update for the SAME floor/phase
export function applyServerActiveRun(nextRun, dungeonState = S.dungeon) {
  if (!dungeonState) return null;
  if (!nextRun) {
    dungeonState.activeRun = null;
    return null;
  }
  const prev = dungeonState.activeRun;
  if (
    prev &&
    prev.phaseId === nextRun.phaseId &&
    Number(prev.floor) === Number(nextRun.floor) &&
    Array.isArray(prev.enemies) &&
    Array.isArray(nextRun.enemies)
  ) {
    const prevById = new Map(prev.enemies.map((e) => [e.id, e]));
    for (const ne of nextRun.enemies) {
      const pe = prevById.get(ne.id);
      if (pe && Number.isFinite(pe.x) && Number.isFinite(pe.y)) {
        ne.x = pe.x;
        ne.y = pe.y;
      }
    }
  }
  dungeonState.activeRun = nextRun;
  return nextRun;
}

export function isPlayerPursuedInDungeon(run = S.dungeon?.activeRun) {
  if (!run || !Array.isArray(run.enemies)) return false;
  for (const e of run.enemies) {
    if (!e || e.hp <= 0) continue;
    const ai = enemyAiState.get(e.id);
    if (ai && (ai.state === "aggro" || ai.windupRemaining > 0)) {
      return true;
    }
  }
  return false;
}

export async function fetchDungeonState() {
  if (!S.uid) return null;
  try {
    const res = await fetch(`/api/dungeon/state?uid=${encodeURIComponent(S.uid)}`);
    if (!res.ok) return null;
    const data = await res.json();
    S.dungeon.phases = data.phases || [];
    S.dungeon.progress = data.progress || null;
    applyServerActiveRun(data.activeRun || null);
    S.dungeon.floorDrops = data.floorDrops || [];
    return data;
  } catch (_) {
    return null;
  }
}

async function pollFloorDrops(run) {
  if (!run) return;
  try {
    const res = await fetch(
      `/api/dungeon/drops?phaseId=${encodeURIComponent(run.phaseId)}&floor=${encodeURIComponent(run.floor)}`
    );
    if (!res.ok) return;
    const data = await res.json();
    S.dungeon.floorDrops = data.floorDrops || [];
  } catch (_) {}
}

export function enterDungeonRoomWithRun(me, run, exitEditFn, floorDrops = null) {
  if (exitEditFn) exitEditFn();
  if (run) S.dungeon.activeRun = run;
  if (Array.isArray(floorDrops)) S.dungeon.floorDrops = floorDrops;
  S.room = "dungeon";
  const dims = getDungeonDims(run);
  me.x = dims.spawn.x;
  me.y = dims.spawn.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  combatFloaters.length = 0;
  playerHurtUntil = 0;
  enemyStrikePending = false;
  lastDropsPollAt = Date.now();
  resetAiStateForFloor(run);
  playEnterBuilding();
  const floorNum = run?.floor || 1;
  const phaseName = getLang() === "en" ? (run?.phaseNameEn || "The Dungeon Entrance") : (run?.phaseNamePt || "A entrada da Dungeon");
  toast(t("dun.enteredFloor", { phase: phaseName, floor: floorNum, total: run?.totalFloors || 10 }), "good");
  if (run?.puzzle && !run.puzzle.solved) {
    const hint = getLang() === "en" ? run.puzzle.hintEn : run.puzzle.hintPt;
    if (hint) toast(`🔮 ${hint}`, "good", 5500);
  }
  checkAndTriggerRoomTutorial("dungeon");
}

let worldDungeonReturnedAt = 0;

export function canAutoEnterDungeon() {
  return Date.now() - worldDungeonReturnedAt > 1800;
}

export function markDungeonModalClosed(me) {
  worldDungeonReturnedAt = Date.now();
  if (me) {
    const de = getDungeonExit();
    me.x = Math.max(me.x, de.returnX);
    me.dir = "right";
    me.target = null;
    me.pending = null;
  }
}

export function exitDungeonRoom(me) {
  S.room = "world";
  enemyAiState.clear();
  monsterAggroSoundAt.clear();
  worldDungeonReturnedAt = Date.now();
  const de = getDungeonExit();
  me.x = de.returnX;
  me.y = de.returnY;
  me.dir = "right";
  me.target = null;
  me.pending = null;
}

function isTileWallOrPillar(tx, ty, run = S.dungeon?.activeRun) {
  const dims = getDungeonDims(run);
  if (tx < 1 || ty < 1 || tx >= dims.w - 1 || ty >= dims.h - 1) {
    if (ty === dims.h - 1 && (tx === dims.exitCols[0] || tx === dims.exitCols[1])) return false;
    return true;
  }
  for (const p of getFloorObstacles(run)) {
    if (tx === p.x && ty === p.y) return true;
  }
  if (run?.secret?.wall && !run.secret.opened) {
    if (tx === run.secret.wall.x && ty === run.secret.wall.y) return true;
  }
  if (run?.puzzle && !run.puzzle.solved) {
    for (const g of run.puzzle.gates || []) {
      if (!g.open && tx === g.x && ty === g.y) return true;
    }
  }
  return false;
}

export function isDungeonBlocked(tx, ty) {
  const run = S.dungeon?.activeRun;
  if (isTileWallOrPillar(tx, ty, run)) return true;
  if (run) {
    for (const e of run.enemies || []) {
      if (e && e.hp > 0 && Math.floor(e.x + 0.5) === tx && Math.floor(e.y + 0.5) === ty) {
        return true;
      }
    }
    if (run.chest && Math.floor(run.chest.x) === tx && Math.floor(run.chest.y) === ty) {
      return true;
    }
    if (run.secret?.chest && Math.floor(run.secret.chest.x) === tx && Math.floor(run.secret.chest.y) === ty) {
      return true;
    }
  }
  return false;
}

function canEnemyOccupy(nx, ny, selfId, run, me) {
  const dims = getDungeonDims(run);
  const cx = nx + 0.5, cy = ny + 0.5;
  if (cx < 1.35 || cx > dims.w - 1.35 || cy < 1.5 || cy > dims.h - 1.8) return false;
  if (isTileWallOrPillar(Math.floor(cx), Math.floor(cy), run)) return false;
  if (run?.chest && Math.hypot(cx - (run.chest.x + 0.5), cy - (run.chest.y + 0.5)) < 0.85) return false;
  if (Math.hypot(cx - me.x, cy - me.y) < 0.92) return false;
  for (const other of run?.enemies || []) {
    if (!other || other.id === selfId || other.hp <= 0) continue;
    if (Math.hypot(cx - (other.x + 0.5), cy - (other.y + 0.5)) < 0.85) return false;
  }
  return true;
}

async function triggerEnemyStrike(enemy, me, handleLeaveDungeon, strikeAngle = null) {
  if (enemyStrikePending || S.room !== "dungeon") return;
  enemyStrikePending = true;
  try {
    const res = await fetch("/api/dungeon/enemy-hit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: S.uid,
        name: S.profile?.username || "Jogador",
        enemyId: enemy.id,
        playerX: me.x,
        playerY: me.y,
        gearBonus: getDungeonGearBonus()
      })
    });
    const data = await res.json();
    if (!res.ok || !data.hit) return;

    const nowMs = Date.now();
    const ai = enemyAiState.get(enemy.id);
    if (ai) {
      const ang = strikeAngle !== null ? strikeAngle : Math.atan2(me.y - (enemy.y + 0.5), me.x - (enemy.x + 0.5));
      ai.lungeUntil = nowMs + 190;
      ai.lungeDx = Math.cos(ang) * 10;
      ai.lungeDy = Math.sin(ang) * 10;
    }

    playPlayerHit();
    playMonsterSound(enemy.kind, "attack");
    playerHurtUntil = nowMs + 280;
    pushFloater(me.x * TILE, me.y * TILE - 32, `-${data.enemyDmg} ❤️`, "#ff5252");

    if (data.toolDurability?.armorId && data.toolDurability?.armor) {
      updateLocalToolDurability(data.toolDurability.armorId, data.toolDurability.armor);
      if (data.toolDurability.armor.broken) {
        toast(t("dun.armorJustBroke"), "bad", 4500);
      }
    }

    if (data.phases) S.dungeon.phases = data.phases;
    applyServerActiveRun(data.activeRun || null);

    if (data.defeated) {
      playCasinoLoss();
      toast(
        data.dropCreated
          ? t("dun.defeatedDropped")
          : t("dun.defeated"),
        "bad",
        6000
      );
      handleLeaveDungeon();
    }
  } catch (_) {
  } finally {
    enemyStrikePending = false;
  }
}

export function updateDungeon(dt, me, handleLeaveDungeon) {
  if (S.room !== "dungeon" || !S.uid) return;
  const run = S.dungeon?.activeRun;
  if (!run || run.hp <= 0) return;

  const nowMs = Date.now();
  if (nowMs - lastDropsPollAt > 2500) {
    lastDropsPollAt = nowMs;
    pollFloorDrops(run);
  }

  if (isModalOpen()) return;

  // Auto-step trigger for simultaneous "all" pressure plate puzzles
  if (run.puzzle && !run.puzzle.solved && run.puzzle.mode === "all" && !actionBusy && nowMs - lastAutoPlateAt > 900) {
    for (const node of run.puzzle.nodes || []) {
      if (!node || node.active) continue;
      if (Math.hypot(me.x - (node.x + 0.5), me.y - (node.y + 0.5)) < 0.72) {
        lastAutoPlateAt = nowMs;
        performDungeonAction({ kind: "puzzleNode", nodeId: node.id, node }, handleLeaveDungeon, me);
        break;
      }
    }
  }

  for (const e of run.enemies || []) {
    if (!e || e.hp <= 0) continue;
    let ai = enemyAiState.get(e.id);
    if (!ai) {
      ai = createEnemyAiEntry(e);
      enemyAiState.set(e.id, ai);
    }

    const ex = e.x + 0.5, ey = e.y + 0.5;
    const dx = me.x - ex, dy = me.y - ey;
    const dist = Math.hypot(dx, dy);
    const visionRange = Number(e.visionRange) || 6.2;
    const attackRange = Number(e.attackRange) || 1.65;
    const cooldownSec = (Number(e.atkCooldownMs) || 1900) / 1000;
    const windupSec = (Number(e.windupMs) || 680) / 1000;

    // Distance-based monster vision detection (no exit-door aggro exploit)
    if (dist <= visionRange) {
      if (ai.state !== "aggro") {
        ai.state = "aggro";
        const prevCry = monsterAggroSoundAt.get(e.id) || 0;
        if (nowMs - prevCry >= 4000) {
          monsterAggroSoundAt.set(e.id, nowMs);
          playMonsterSound(e.kind, "aggro");
        }
      }
    } else if (ai.state === "aggro" && ai.windupRemaining <= 0 && dist > visionRange * 1.4) {
      ai.state = "patrol";
    }

    ai.atkCooldownRemaining = Math.max(0, ai.atkCooldownRemaining - dt);

    let targetVx = 0;
    let targetVy = 0;

    if (ai.windupRemaining > 0) {
      // Locked in windup telegraph: enemy plants feet and keeps direction fixed
      ai.windupRemaining -= dt;
      ai.vx = 0;
      ai.vy = 0;
      ai.facing = Math.cos(ai.attackAngle) >= 0 ? 1 : -1;

      if (ai.windupRemaining <= 0) {
        ai.windupRemaining = 0;
        ai.atkCooldownRemaining = cooldownSec;
        if (isPointInAttackArea(me.x, me.y, ex, ey, ai.attackAngle, e)) {
          if (!enemyStrikePending && !actionBusy) {
            triggerEnemyStrike(e, me, handleLeaveDungeon, ai.attackAngle);
          }
        } else {
          pushFloater(me.x * TILE, me.y * TILE - 32, t("dun.dodged"), "#59d17a");
        }
      }
      continue;
    }

    if (ai.state === "aggro") {
      if (dist <= attackRange && ai.atkCooldownRemaining <= 0 && !enemyStrikePending && !actionBusy) {
        // Begin ground-telegraphed attack windup
        ai.windupTotal = windupSec;
        ai.windupRemaining = windupSec;
        ai.attackAngle = Math.atan2(dy, dx);
        ai.vx = 0;
        ai.vy = 0;
        ai.facing = Math.cos(ai.attackAngle) >= 0 ? 1 : -1;
        playMonsterSound(e.kind, "windup");
        continue;
      }
      if (dist > Math.max(0.95, attackRange * 0.72)) {
        const spd = e.speed || 1.7;
        targetVx = (dx / Math.max(0.01, dist)) * spd;
        targetVy = (dy / Math.max(0.01, dist)) * spd;
      }
    } else {
      ai.patrolTimer -= dt;
      if (ai.patrolTimer <= 0) {
        ai.patrolTimer = 3 + Math.random() * 4;
        const angle = Math.random() * Math.PI * 2;
        const pSpd = (e.speed || 1.7) * 0.4;
        ai.patrolVx = Math.cos(angle) * pSpd;
        ai.patrolVy = Math.sin(angle) * pSpd;
      }
      const distFromOrigin = Math.hypot(e.x - ai.originX, e.y - ai.originY);
      if (distFromOrigin > 3.0) {
        const odx = ai.originX - e.x;
        const ody = ai.originY - e.y;
        const odist = Math.max(0.01, Math.hypot(odx, ody));
        targetVx = (odx / odist) * ((e.speed || 1.7) * 0.5);
        targetVy = (ody / odist) * ((e.speed || 1.7) * 0.5);
      } else {
        targetVx = ai.patrolVx || 0;
        targetVy = ai.patrolVy || 0;
      }
    }

    ai.vx += (targetVx - ai.vx) * Math.min(1, dt * 6);
    ai.vy += (targetVy - ai.vy) * Math.min(1, dt * 6);

    const nx = e.x + ai.vx * dt;
    const ny = e.y + ai.vy * dt;

    if (canEnemyOccupy(nx, e.y, e.id, run, me)) {
      e.x = nx;
    } else {
      ai.vx = 0;
    }
    if (canEnemyOccupy(e.x, ny, e.id, run, me)) {
      e.y = ny;
    } else {
      ai.vy = 0;
    }

    if (Math.abs(ai.vx) > 0.02) {
      ai.facing = ai.vx >= 0 ? 1 : -1;
    } else if (Math.abs(dx) > 0.05) {
      ai.facing = dx >= 0 ? 1 : -1;
    }
  }
}

export function computeDungeonFocus(me) {
  const run = S.dungeon?.activeRun;
  const dims = getDungeonDims(run);

  // 1. Fallen player loot drops on this floor
  for (const drop of S.dungeon?.floorDrops || []) {
    const dist = Math.hypot(me.x - drop.x, me.y - drop.y);
    if (dist < 1.9) {
      return { kind: "drop", dropId: drop.id, drop };
    }
  }

  if (run) {
    // 2. Living enemies
    let closestEnemy = null;
    let closestDist = 2.05;
    for (const e of run.enemies || []) {
      if (!e || e.hp <= 0) continue;
      const dist = Math.hypot(me.x - (e.x + 0.5), me.y - (e.y + 0.5));
      if (dist < closestDist) {
        closestDist = dist;
        closestEnemy = e;
      }
    }
    if (closestEnemy) {
      return { kind: "enemy", enemyId: closestEnemy.id, enemy: closestEnemy };
    }

    // 2.5 Puzzle Rune Nodes
    if (run.puzzle && !run.puzzle.solved) {
      for (const node of run.puzzle.nodes || []) {
        if (!node) continue;
        const distNode = Math.hypot(me.x - (node.x + 0.5), me.y - (node.y + 0.5));
        if (distNode < 1.65) {
          return { kind: "puzzleNode", nodeId: node.id, node, puzzle: run.puzzle };
        }
      }
    }

    // 2.6 Secret passage wall & secret bonus alcove chest
    if (run.secret) {
      if (!run.secret.opened && run.secret.wall) {
        const distWall = Math.hypot(me.x - (run.secret.wall.x + 0.5), me.y - (run.secret.wall.y + 0.5));
        if (distWall < 1.85) {
          return { kind: "secretWall", secret: run.secret };
        }
      } else if (run.secret.opened && !run.secret.chestOpened && run.secret.chest) {
        const distSecChest = Math.hypot(me.x - (run.secret.chest.x + 0.5), me.y - (run.secret.chest.y + 0.5));
        if (distSecChest < 1.95) {
          return { kind: "secretChest", secret: run.secret };
        }
      }
    }

    // 3. Treasure chest
    if (run.chest && !run.chest.opened) {
      const distChest = Math.hypot(me.x - (run.chest.x + 0.5), me.y - (run.chest.y + 0.5));
      if (distChest < 2.1) {
        return { kind: "chest", chest: run.chest };
      }
    }

    // 4. Next floor / completion portal
    const distPortal = Math.hypot(me.x - dims.portal.x, me.y - dims.portal.y);
    if (distPortal < 2.0) {
      return { kind: "portal", run };
    }

    // 5. Floor 5 (downward-only) or Floor 10 (upward 10 floors) Shortcut Pedestal
    if (run.shortcut && Math.hypot(me.x - dims.shortcut.x, me.y - dims.shortcut.y) < 2.0) {
      return { kind: "shortcut", shortcut: run.shortcut, run };
    }

    // 6. Healing Spring
    if (!run.springUsed && run.hp < run.maxHp) {
      const distSpring = Math.hypot(me.x - dims.spring.x, me.y - dims.spring.y);
      if (distSpring < 2.0) {
        return { kind: "spring" };
      }
    }
  }

  // 7. Exit / Back Door (Floor 1 -> Exit to Town; Floor > 1 -> Back to Floor - 1)
  if (Math.hypot(me.x - dims.exit.x, me.y - dims.exit.y) < 1.8) {
    return { kind: "exit", run };
  }

  return null;
}

export function focusLabelDungeon(f) {
  if (!f) return null;
  const lang = getLang();
  const run = f.run || S.dungeon?.activeRun;
  const pursued = isPlayerPursuedInDungeon(run);

  if (f.kind === "secretWall") {
    return `🧱 ${t("dun.secretWallPrompt")}`;
  }
  if (f.kind === "secretChest") {
    return f.secret?.isFloor20Silver
      ? `🪙 ${t("dun.secretChestSilverPrompt")}`
      : `🎁 ${t("dun.secretChestPrompt")}`;
  }
  if (f.kind === "puzzleNode") {
    const nName = lang === "en" ? (f.node.labelEn || f.node.labelPt) : f.node.labelPt;
    const puz = f.puzzle || run?.puzzle;
    const pMode = puz?.mode || "all";
    if (pMode === "toggle") {
      return `🔮 ${t("dun.toggleRune", { name: nName })}`;
    }
    if (pMode === "cycle") {
      const icons = puz?.cycleIcons || ["🔥", "💎", "🌿"];
      const curIco = icons[Number(f.node.state) || 0] || "◆";
      const tgtIco = icons[Number(f.node.targetState) || 0] || "◆";
      return f.node.active
        ? `✅ ${nName} (${curIco})`
        : `🔮 ${t("dun.cycleRune", { name: `${curIco} → ${tgtIco}` })}`;
    }
    if (f.node.active) return `✅ ${nName}`;
    return `🔮 ${t("dun.activateRune", { name: nName })}`;
  }
  if (f.kind === "exit") {
    if (pursued) return `🚫 ${t("dun.exitBlockedPursuit")}`;
    if (run && Number(run.floor) > 1) {
      return `🚪 ${t("dun.prevFloor", { n: Number(run.floor) - 1 })}`;
    }
    return `🚪 ${t("dun.exitDoor")}`;
  }
  if (f.kind === "shortcut") {
    if (pursued) return `🚫 ${t("dun.exitBlockedPursuit")}`;
    const sc = f.shortcut;
    if (!sc) return null;
    if (sc.direction === "down") {
      return sc.unlocked
        ? `⬇️ ${t("dun.shortcutDown", { n: sc.targetFloor })}`
        : `🔒 ${t("dun.shortcutDownLocked", { n: sc.targetFloor })}`;
    }
    if (!sc.unlocked) return `🔒 ${t("dun.shortcutUpLocked")}`;
    return sc.targetFloor <= 0
      ? `⬆️ ${t("dun.shortcutUpExit")}`
      : `⬆️ ${t("dun.shortcutUp", { n: sc.targetFloor })}`;
  }
  if (f.kind === "spring") return t("dun.useSpring");
  if (f.kind === "drop") {
    const mine = String(f.drop.victimUid) === String(S.uid);
    return mine
      ? `💀 ${t("dun.ownDropHint", { name: f.drop.victimName })}`
      : `🎒 ${t("dun.pickupDrop", { name: f.drop.victimName })}`;
  }
  if (f.kind === "enemy") {
    const name = lang === "en" ? f.enemy.nameEn : f.enemy.namePt;
    const hasSword = !!equippedTool("sword");
    return hasSword
      ? `⚔️ ${t("dun.attackEnemy", { name })} [⚡1]`
      : `👊 ${t("dun.punchEnemy", { name })} [⚡1]`;
  }
  if (f.kind === "chest") {
    if (run?.puzzle && !run.puzzle.solved) return `🔮 ${t("dun.puzzleLocked")}`;
    return S.dungeon?.activeRun?.cleared ? `🎁 ${t("dun.openChest")}` : `🔒 ${t("dun.chestLocked")}`;
  }
  if (f.kind === "portal") {
    if (pursued) return `🚫 ${t("dun.exitBlockedPursuit")}`;
    if (run?.puzzle && !run.puzzle.solved) return `🔮 ${t("dun.puzzleLocked")}`;
    if (!run?.cleared) return `🔒 ${t("dun.portalLocked")}`;
    const pName = run ? (lang === "en" ? (run.phaseNameEn || "Phase") : (run.phaseNamePt || "Fase")) : "Fase";
    return run.floor >= (run.totalFloors || 60)
      ? `🏆 ${t("dun.finishPhase", { phase: pName })}`
      : `🌀 ${t("dun.nextFloor", { n: run.floor + 1 })}`;
  }
  return null;
}

function countBagSeeds(loot) {
  if (!loot?.seeds) return 0;
  let total = 0;
  for (const qty of Object.values(loot.seeds)) total += Number(qty) || 0;
  return total;
}

function countBagItems(loot) {
  if (!loot?.items) return 0;
  let total = 0;
  for (const qty of Object.values(loot.items)) total += Number(qty) || 0;
  return total;
}

function formatLootList(loot) {
  if (!loot) return [];
  const msgs = [];
  if (loot.pp > 0) msgs.push(`+${loot.pp} PP`);
  if (loot.silver > 0) msgs.push(`+${loot.silver} ${t("dun.silverWord")}`);
  const seedTotal = countBagSeeds(loot);
  if (seedTotal > 0) msgs.push(`+${seedTotal} ${t("dun.seedWord")}`);
  if (loot.items && typeof loot.items === "object") {
    for (const [itemId, qty] of Object.entries(loot.items)) {
      const n = Number(qty) || 0;
      if (n <= 0) continue;
      msgs.push(n > 1 ? `+${n}× ${itemName(itemId)}` : `+1 ${itemName(itemId)}`);
    }
  }
  return msgs;
}

async function applyLootToFirebase(loot) {
  if (!loot || !S.uid) return [];
  const updates = {};

  if (loot.pp > 0) updates[savePath(S.uid, "wallet/pp")] = increment(loot.pp);
  if (loot.silver > 0) updates[savePath(S.uid, "wallet/silver")] = increment(loot.silver);
  if (loot.seeds) {
    for (const [seedId, qty] of Object.entries(loot.seeds)) {
      if (qty > 0) updates[savePath(S.uid, `inv/${seedId}`)] = increment(qty);
    }
  }
  if (loot.items) {
    for (const [itemId, qty] of Object.entries(loot.items)) {
      if (qty > 0) updates[savePath(S.uid, `inv/${itemId}`)] = increment(qty);
    }
  }

  if (Object.keys(updates).length > 0) {
    const ok = await commit(updates);
    if (ok) {
      if (!S.save) S.save = {};
      if (!S.save.wallet) S.save.wallet = {};
      if (!S.save.inv) S.save.inv = {};
      if (loot.pp > 0) S.save.wallet.pp = (Number(S.save.wallet.pp) || 0) + Number(loot.pp);
      if (loot.silver > 0) S.save.wallet.silver = (Number(S.save.wallet.silver) || 0) + Number(loot.silver);
      for (const [sid, qty] of Object.entries(loot.seeds || {})) {
        if (qty > 0) S.save.inv[sid] = (Number(S.save.inv[sid]) || 0) + Number(qty);
      }
      for (const [iid, qty] of Object.entries(loot.items || {})) {
        if (qty > 0) S.save.inv[iid] = (Number(S.save.inv[iid]) || 0) + Number(qty);
      }
      emit("save");
    }
  }
  return formatLootList(loot);
}

function placePlayerAtFloorEntry(me, nextRun, fromBottom = true) {
  const dims = getDungeonDims(nextRun);
  if (fromBottom) {
    me.x = dims.spawn.x;
    me.y = dims.spawn.y;
    me.dir = "up";
  } else {
    me.x = dims.returnSpawn.x;
    me.y = dims.returnSpawn.y;
    me.dir = "down";
  }
  me.target = null;
  me.pending = null;
  combatFloaters.length = 0;
  resetAiStateForFloor(nextRun);
}

export async function performDungeonAction(f, handleLeaveDungeon, me) {
  if (!f || actionBusy) return;
  const activeRun = S.dungeon?.activeRun;

  if (f.kind === "puzzleNode") {
    const run = activeRun;
    if (!run?.puzzle || run.puzzle.solved) return;
    const targetNodeId = f.nodeId || f.node?.id;
    const prevNode = (run.puzzle.nodes || []).find((n) => n.id === targetNodeId) || f.node;
    const prevMode = run.puzzle.mode || "all";
    if (prevNode) {
      me.dir = vectorToDir8(prevNode.x + 0.5 - me.x, prevNode.y + 0.5 - me.y, me.dir);
      triggerPlayerAction(me, "plant", { tx: Math.floor(prevNode.x), ty: Math.floor(prevNode.y) });
    }
    actionBusy = true;
    try {
      const res = await fetch("/api/dungeon/puzzle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: S.uid,
          nodeId: targetNodeId,
          playerX: me.x,
          playerY: me.y
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        return;
      }
      applyServerActiveRun(data.activeRun || null);
      const nextPuz = data.activeRun?.puzzle || run.puzzle;
      const updNode = (nextPuz?.nodes || []).find((n) => n.id === targetNodeId) || prevNode;

      if (data.sequenceReset) {
        playPuzzleNode(prevMode, false, false, true);
        spawnPuzzleResetFx({ room: "dungeon", nodes: nextPuz?.nodes || run.puzzle.nodes });
        toast(t("dun.puzzleReset"), "bad");
      } else if (data.solvedNow) {
        playPuzzleNode(prevMode, true, true, false);
        if (updNode) {
          spawnPuzzleNodeFx({
            room: "dungeon",
            x: updNode.x,
            y: updNode.y,
            mode: prevMode,
            active: true
          });
        }
        spawnPuzzleSolvedFx({ room: "dungeon", gates: nextPuz?.gates || run.puzzle.gates });
        pushFloater(me.x * TILE, me.y * TILE - 34, `🔮 ${t("dun.puzzleSolvedShort")}`, "#7df9d6");
        toast(t("dun.puzzleSolved"), "good", 4500);
      } else if (data.activated) {
        const linkedTargets = [];
        if (prevMode === "toggle" && Array.isArray(prevNode?.toggles)) {
          for (const tid of prevNode.toggles) {
            if (tid === targetNodeId) continue;
            const tn = (nextPuz?.nodes || []).find((n) => n.id === tid);
            if (tn) linkedTargets.push({ x: tn.x, y: tn.y });
          }
        }
        const gates = nextPuz?.gates || [];
        if (gates.length > 0) {
          const mg = gates[Math.floor(gates.length / 2)];
          linkedTargets.push({ x: mg.x, y: mg.y });
        }
        if (updNode) {
          spawnPuzzleNodeFx({
            room: "dungeon",
            x: updNode.x,
            y: updNode.y,
            mode: prevMode,
            active: !!updNode.active,
            linkedTargets
          });
        }
        playPuzzleNode(prevMode, !!updNode?.active, false, false, updNode?.state ?? updNode?.order ?? 0);
        const floatMsg = prevMode === "cycle"
          ? `${(nextPuz?.cycleIcons || ["🔥", "💎", "🌿"])[Number(updNode?.state) || 0] || "🔮"}`
          : (updNode?.active ? "🔮 +1" : "💠");
        pushFloater(me.x * TILE, me.y * TILE - 30, floatMsg, updNode?.active ? "#7df9d6" : "#7dd3fc");
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  // Enforce pursuit lock on all floor-exit actions
  if (f.kind === "exit" || f.kind === "portal" || f.kind === "shortcut") {
    if (isPlayerPursuedInDungeon(activeRun)) {
      toast(t("dun.cannotExitPursued"), "bad");
      return;
    }
  }

  if (f.kind === "exit") {
    // Floor > 1: must return floor by floor
    if (activeRun && Number(activeRun.floor) > 1) {
      actionBusy = true;
      try {
        const res = await fetch("/api/dungeon/prev-floor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uid: S.uid,
            name: S.profile?.username || "Jogador",
            pursued: false
          })
        });
        const data = await res.json();
        if (!res.ok || !data.activeRun) {
          toast(data.error || t("msg.error"), "bad");
          return;
        }
        S.dungeon.phases = data.phases || S.dungeon.phases;
        S.dungeon.activeRun = data.activeRun;
        if (Array.isArray(data.floorDrops)) S.dungeon.floorDrops = data.floorDrops;
        playEnterBuilding();
        placePlayerAtFloorEntry(me, data.activeRun, false);
        const phaseName = getLang() === "en" ? data.activeRun.phaseNameEn : data.activeRun.phaseNamePt;
        toast(t("dun.enteredFloor", { phase: phaseName, floor: data.activeRun.floor, total: data.activeRun.totalFloors }), "good");
        if (data.respawned) {
          toast(t("dun.monstersRespawned"), "bad", 4000);
        }
      } catch (_) {
        toast(t("msg.error"), "bad");
      } finally {
        actionBusy = false;
      }
      return;
    }

    // Floor 1: Safe extraction out to town
    actionBusy = true;
    let extractedOk = false;
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch("/api/dungeon/extract", {
        method: "POST",
        headers,
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador",
          pursued: false
        })
      });
      const data = await res.json();
      if (res.ok) {
        extractedOk = true;
        S.dungeon.phases = data.phases || S.dungeon.phases;
        S.dungeon.activeRun = null;
        const msgs = await applyLootToFirebase(data.bankedLoot);
        if (msgs.length > 0) {
          toast(t("dun.extractedLoot", { loot: msgs.join(" · ") }), "good", 5000);
        }
      } else {
        toast(data.error || t("msg.error"), "bad");
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
      if (extractedOk) handleLeaveDungeon();
    }
    return;
  }

  if (f.kind === "shortcut") {
    const sc = f.shortcut || activeRun?.shortcut;
    if (!sc) return;
    if (!sc.unlocked) {
      toast(sc.direction === "down" ? t("dun.shortcutDownLocked", { n: sc.targetFloor }) : t("dun.shortcutUpLocked"), "bad");
      return;
    }
    actionBusy = true;
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch("/api/dungeon/shortcut", {
        method: "POST",
        headers,
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador",
          direction: sc.direction,
          pursued: false
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        return;
      }
      S.dungeon.phases = data.phases || S.dungeon.phases;
      if (Array.isArray(data.floorDrops)) S.dungeon.floorDrops = data.floorDrops;

      if (data.exitedToSurface) {
        S.dungeon.activeRun = null;
        const msgs = await applyLootToFirebase(data.bankedLoot);
        toast(
          msgs.length > 0
            ? t("dun.extractedLoot", { loot: msgs.join(" · ") })
            : t("dun.shortcutUpExitToast"),
          "good",
          5000
        );
        handleLeaveDungeon();
        return;
      }

      const dims = getDungeonDims(data.activeRun || activeRun);
      spawnDungeonPortalFx({
        room: "dungeon",
        x: dims.shortcut.x,
        y: dims.shortcut.y,
        color: sc.direction === "down" ? "#60a5fa" : "#f5c518"
      });
      S.dungeon.activeRun = data.activeRun || null;
      playEnterBuilding();
      placePlayerAtFloorEntry(me, data.activeRun, sc.direction === "down");
      const next = data.activeRun;
      const phaseName = getLang() === "en" ? next.phaseNameEn : next.phaseNamePt;
      toast(t("dun.enteredFloor", { phase: phaseName, floor: next.floor, total: next.totalFloors }), "good");
      if (data.respawned) {
        toast(t("dun.monstersRespawned"), "bad", 4000);
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  if (f.kind === "drop") {
    if (String(f.drop.victimUid) === String(S.uid)) {
      toast(t("dun.cannotPickupOwnDrop"), "bad");
      return;
    }
    actionBusy = true;
    try {
      const res = await fetch("/api/dungeon/pickup-drop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador",
          dropId: f.dropId
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        pollFloorDrops(S.dungeon?.activeRun);
        return;
      }
      applyServerActiveRun(data.activeRun);
      S.dungeon.floorDrops = data.floorDrops || [];
      playDungeonChest();
      const msgs = formatLootList(data.claimedBag);
      toast(t("dun.dropClaimed", { name: data.victimName, loot: msgs.join(" · ") }), "good", 5000);
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  if (f.kind === "spring") {
    actionBusy = true;
    try {
      const dims = getDungeonDims(activeRun);
      const res = await fetch("/api/dungeon/heal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: S.uid, gearBonus: getDungeonGearBonus() })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        return;
      }
      applyServerActiveRun(data.activeRun);
      playDungeonHeal();
      spawnDungeonSpringFx({ room: "dungeon", x: dims.spring.x, y: dims.spring.y, healed: data.healed });
      pushFloater(me.x * TILE, me.y * TILE - 32, `+${data.healed} ❤️`, "#59d17a");
      toast(t("dun.springUsed", { hp: data.healed }), "good");
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  if (f.kind === "enemy") {
    const run = S.dungeon?.activeRun;
    const enemy = (run?.enemies || []).find((e) => e.id === f.enemyId);
    if (!enemy || enemy.hp <= 0) return;

    const swordId = equippedTool("sword") || null;

    const curEnergy = energy().current;
    if (curEnergy < 1) {
      triggerPlayerAction(me, "exhausted");
      toast(t("mines.notEnoughEnergy"), "bad");
      return;
    }

    const SWORD_STYLES = ["slash", "cleave", "thrust", "spin"];
    const UNARMED_STYLES = ["jab", "uppercut", "smash"];
    const stylePool = swordId ? SWORD_STYLES : UNARMED_STYLES;
    const attackStyle = stylePool[attackComboIdx % stylePool.length];
    attackComboIdx += 1;

    const dx = enemy.x + 0.5 - me.x;
    const dy = enemy.y + 0.5 - me.y;
    me.dir = vectorToDir8(dx, dy, me.dir);
    triggerPlayerAction(me, "attack", {
      toolId: swordId,
      tx: Math.floor(enemy.x),
      ty: Math.floor(enemy.y),
      attackStyle
    });
    spawnPlayerAttackFx({
      room: "dungeon",
      fromX: me.x,
      fromY: me.y,
      targetX: enemy.x + 0.5,
      targetY: enemy.y + 0.5,
      style: attackStyle,
      hasSword: !!swordId,
      isCrit: false
    });

    actionBusy = true;
    try {
      const res = await fetch("/api/dungeon/attack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador",
          enemyId: enemy.id,
          energyCurrent: curEnergy,
          playerX: me.x,
          playerY: me.y,
          gearBonus: getDungeonGearBonus()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.allowed) {
        if (data?.swordBroken && swordId) {
          updateLocalToolDurability(swordId, { current: 0, max: 85, broken: true });
        }
        toast(data.error === "Insufficient energy" ? t("mines.notEnoughEnergy") : (data.error || t("msg.error")), "bad");
        return;
      }

      if (data.toolDurability?.swordId && data.toolDurability?.sword) {
        updateLocalToolDurability(data.toolDurability.swordId, data.toolDurability.sword);
        if (data.toolDurability.sword.broken) {
          toast(t("dun.swordJustBroke"), "bad", 4500);
        }
      }
      if (data.toolDurability?.armorId && data.toolDurability?.armor) {
        updateLocalToolDurability(data.toolDurability.armorId, data.toolDurability.armor);
        if (data.toolDurability.armor.broken) {
          toast(t("dun.armorJustBroke"), "bad", 4500);
        }
      }

      const c = data.combat || {};
      if (swordId) {
        playSwordHit(!!c.isCrit);
      } else {
        playPunchHit(!!c.isCrit);
      }
      if (c.isCrit) {
        spawnPlayerAttackFx({
          room: "dungeon",
          fromX: me.x,
          fromY: me.y,
          targetX: enemy.x + 0.5,
          targetY: enemy.y + 0.5,
          style: attackStyle,
          hasSword: !!swordId,
          isCrit: true
        });
      }

      const nextEnergy = Math.max(0, curEnergy - (data.energyCost || 1));
      S.save.energy.current = nextEnergy;
      await commit({
        [savePath(S.uid, "energy/current")]: nextEnergy
      });

      const ex = (enemy.x + 0.5) * TILE;
      const ey = (enemy.y + 0.2) * TILE;
      const hitPrefix = swordId ? "" : "👊 ";
      const critPrefix = swordId ? "CRIT " : "💥 CRIT ";
      pushFloater(
        ex,
        ey,
        c.isCrit ? `${critPrefix}-${c.playerDmg}!` : `${hitPrefix}-${c.playerDmg}`,
        c.isCrit ? "#f5c518" : (swordId ? "#ffffff" : "#ffe599")
      );

      if (c.enemyDmg > 0) {
        const ai = enemyAiState.get(enemy.id);
        if (ai) {
          ai.atkCooldownRemaining = (enemy.atkCooldownMs || 1900) / 1000;
          ai.windupRemaining = 0;
          ai.lungeUntil = Date.now() + 180;
          ai.lungeDx = (me.x - (enemy.x + 0.5)) * 6;
          ai.lungeDy = (me.y - (enemy.y + 0.5)) * 6;
        }
        setTimeout(() => {
          playPlayerHit();
          playMonsterSound(enemy.kind, "attack");
          playerHurtUntil = Date.now() + 260;
          pushFloater(me.x * TILE, me.y * TILE - 32, `-${c.enemyDmg} ❤️`, "#ff5252");
        }, 120);
      }

      if (c.enemyKilled) {
        playEnemyDefeat();
        playMonsterSound(enemy.kind, "defeat");
        enemyAiState.delete(enemy.id);
        monsterAggroSoundAt.delete(enemy.id);
        if (c.healOnKill > 0 && !c.defeated) {
          pushFloater(me.x * TILE + 12, me.y * TILE - 46, `+${c.healOnKill} ❤️`, "#59d17a");
        }
        if (data.drop) {
          const msgs = formatLootList(data.drop);
          if (msgs.length > 0) {
            pushFloater(ex, ey - 18, `🎒 ${msgs.join(" ")}`, "#ffe066");
          }
        }
      }

      S.dungeon.phases = data.phases || S.dungeon.phases;
      applyServerActiveRun(data.activeRun || null);

      if (c.defeated) {
        playCasinoLoss();
        toast(data.dropCreated ? t("dun.defeatedDropped") : t("dun.defeated"), "bad", 6000);
        handleLeaveDungeon();
        return;
      }

      if (c.floorCleared) {
        if (run.isBossFloor) {
          playDungeonVictory();
          const bossObj = (run.enemies || []).find((x) => x.isBoss) || enemy;
          const bossName = getLang() === "en" ? (bossObj.nameEn || bossObj.namePt) : (bossObj.namePt || bossObj.nameEn);
          toast(t("dun.bossCleared", { boss: bossName }), "good", 5000);
        } else {
          toast(t("dun.floorCleared"), "good", 3500);
        }
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  if (f.kind === "secretWall") {
    const run = S.dungeon?.activeRun;
    if (!run?.secret || run.secret.opened) return;
    actionBusy = true;
    try {
      const sw = run.secret.wall;
      if (sw) {
        me.dir = vectorToDir8(sw.x + 0.5 - me.x, sw.y + 0.5 - me.y, me.dir);
        triggerPlayerAction(me, "mine", { tx: sw.x, ty: sw.y });
      }
      const res = await fetch("/api/dungeon/secret-open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador"
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        return;
      }
      applyServerActiveRun(data.activeRun || null);
      if (sw) {
        spawnSecretPassageFx({ room: "dungeon", x: sw.x, y: sw.y });
      }
      playSecretPassage();
      toast(t("dun.secretWallDiscovered"), "good", 4200);
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  if (f.kind === "secretChest") {
    const run = S.dungeon?.activeRun;
    if (!run?.secret || !run.secret.opened || run.secret.chestOpened) return;
    actionBusy = true;
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch("/api/dungeon/secret-chest", {
        method: "POST",
        headers,
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador"
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        return;
      }
      if (run.secret.chest) {
        spawnDungeonChestFx({ room: "dungeon", x: run.secret.chest.x, y: run.secret.chest.y });
      }
      S.dungeon.phases = data.phases || S.dungeon.phases;
      applyServerActiveRun(data.activeRun || null);
      playDungeonChest();

      const silverClaimed = Math.max(0, Number(data.silverClaimed) || 0);
      if (silverClaimed > 0) {
        if (!data.creditedServerSide && S.uid) {
          await commit({ [savePath(S.uid, "wallet/silver")]: increment(silverClaimed) });
        }
        if (!S.save) S.save = {};
        if (!S.save.wallet) S.save.wallet = {};
        S.save.wallet.silver = data.newSilver !== null && data.newSilver !== undefined
          ? Number(data.newSilver)
          : (Number(S.save.wallet.silver) || 0) + silverClaimed;
        emit("save");
        pushFloater(me.x * TILE, me.y * TILE - 34, `+${silverClaimed} 🪙`, "#e2e8f0");
      }

      const msgs = formatLootList(data.loot);
      if (silverClaimed > 0) {
        toast(t("dun.secretChestSilver2", { loot: msgs.join(" · ") }), "good", 5600);
      } else if (data.silverAlreadyClaimed) {
        toast(`${t("dun.secretChestLooted", { loot: msgs.join(" · ") })} (${t("dun.secretChestRepeat")})`, "good", 5200);
      } else {
        toast(t("dun.secretChestLooted", { loot: msgs.join(" · ") }), "good", 5000);
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  if (f.kind === "chest") {
    const run = S.dungeon?.activeRun;
    if (run?.puzzle && !run.puzzle.solved) {
      toast(t("dun.puzzleLocked"), "bad");
      return;
    }
    if (!run?.cleared) {
      toast(t("dun.chestLocked"), "bad");
      return;
    }
    actionBusy = true;
    try {
      const res = await fetch("/api/dungeon/open-chest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador"
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        return;
      }
      if (run.chest) {
        spawnDungeonChestFx({ room: "dungeon", x: run.chest.x, y: run.chest.y });
      }
      S.dungeon.phases = data.phases || S.dungeon.phases;
      applyServerActiveRun(data.activeRun || null);
      playDungeonChest();
      const msgs = formatLootList(data.loot);
      toast(t("dun.chestLootedBag", { loot: msgs.join(" · ") }), "good", 5000);
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
    return;
  }

  if (f.kind === "portal") {
    const run = S.dungeon?.activeRun;
    if (run?.puzzle && !run.puzzle.solved) {
      toast(t("dun.puzzleLocked"), "bad");
      return;
    }
    if (!run?.cleared) {
      toast(t("dun.portalLocked"), "bad");
      return;
    }
    const portalDims = getDungeonDims(run);
    spawnDungeonPortalFx({
      room: "dungeon",
      x: portalDims.portal.x,
      y: portalDims.portal.y,
      color: run.isBossFloor ? "#f5c518" : "#59d17a"
    });
    actionBusy = true;
    try {
      const headers = await getAuthHeaders(true);
      const res = await fetch("/api/dungeon/next-floor", {
        method: "POST",
        headers,
        body: JSON.stringify({
          uid: S.uid,
          name: S.profile?.username || "Jogador",
          pursued: false
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || t("msg.error"), "bad");
        return;
      }
      S.dungeon.phases = data.phases || S.dungeon.phases;
      S.dungeon.activeRun = data.activeRun || null;
      if (Array.isArray(data.floorDrops)) S.dungeon.floorDrops = data.floorDrops;

      if (data.completedDungeon || (data.completedPhase && !data.activeRun)) {
        playDungeonVictory();
        const completedPhaseName = getLang() === "en" ? (run.phaseNameEn || "Dungeon") : (run.phaseNamePt || "Dungeon");
        const msgs = await applyLootToFirebase(data.bankedLoot);
        toast(
          msgs.length > 0
            ? `${t("dun.phaseCompletedToast", { phase: completedPhaseName })} (${msgs.join(" · ")})`
            : t("dun.phaseCompletedToast", { phase: completedPhaseName }),
          "good",
          6000
        );
        handleLeaveDungeon();
        return;
      }

      const next = data.activeRun;
      const nextDims = getDungeonDims(next);
      if (data.phaseTransition) {
        playDungeonVictory();
        spawnPhaseTransitionFx({
          room: "dungeon",
          x: nextDims.spawn.x,
          y: nextDims.spawn.y,
          color: next.phaseId === "ember_ruins" ? "#fb923c" : "#38bdf8"
        });
        placePlayerAtFloorEntry(me, next, true);
        const nextPhaseName = getLang() === "en" ? data.phaseTransition.toPhaseNameEn : data.phaseTransition.toPhaseNamePt;
        toast(
          t("dun.phaseAdvanceToast", {
            n: data.phaseTransition.toPhaseNumber,
            name: nextPhaseName,
            floor: next.floor
          }),
          "good",
          5600
        );
      } else {
        playEnterBuilding();
        placePlayerAtFloorEntry(me, next, true);
        const phaseName = getLang() === "en" ? next.phaseNameEn : next.phaseNamePt;
        toast(t("dun.enteredFloor", { phase: phaseName, floor: next.floor, total: next.totalFloors }), "good");
      }

      if (data.respawned) {
        toast(t("dun.monstersRespawned"), "bad", 4000);
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
    } finally {
      actionBusy = false;
    }
  }
}

export function handleDungeonTap(wx, wy, me) {
  for (const drop of S.dungeon?.floorDrops || []) {
    if (Math.hypot(wx - drop.x, wy - drop.y) < 0.95) {
      me.target = { x: drop.x, y: drop.y + 0.5 };
      me.pending = { kind: "drop", dropId: drop.id, drop };
      return;
    }
  }

  const run = S.dungeon?.activeRun;
  const dims = getDungeonDims(run);
  if (run) {
    for (const e of run.enemies || []) {
      if (!e || e.hp <= 0) continue;
      if (Math.hypot(wx - (e.x + 0.5), wy - (e.y + 0.5)) < 1.0) {
        me.target = { x: e.x + 0.5, y: e.y + 0.9 };
        me.pending = { kind: "enemy", enemyId: e.id };
        return;
      }
    }
    if (run.puzzle && !run.puzzle.solved) {
      for (const node of run.puzzle.nodes || []) {
        if (!node) continue;
        if (Math.hypot(wx - (node.x + 0.5), wy - (node.y + 0.5)) < 0.95) {
          me.target = { x: node.x + 0.5, y: node.y + 0.5 };
          me.pending = { kind: "puzzleNode", nodeId: node.id, node, puzzle: run.puzzle };
          return;
        }
      }
    }
    if (run.secret && !run.secret.opened && run.secret.wall) {
      const sw = run.secret.wall;
      if (Math.hypot(wx - (sw.x + 0.5), wy - (sw.y + 0.5)) < 1.05) {
        me.target = { x: sw.x - 0.5, y: sw.y + 0.5 };
        me.pending = { kind: "secretWall", secret: run.secret };
        return;
      }
    }
    if (run.secret && run.secret.opened && !run.secret.chestOpened && run.secret.chest) {
      const sc = run.secret.chest;
      if (Math.hypot(wx - (sc.x + 0.5), wy - (sc.y + 0.5)) < 1.0) {
        me.target = { x: sc.x + 0.5, y: sc.y + 1.0 };
        me.pending = { kind: "secretChest", secret: run.secret };
        return;
      }
    }
    if (run.chest && !run.chest.opened && Math.hypot(wx - (run.chest.x + 0.5), wy - (run.chest.y + 0.5)) < 0.95) {
      me.target = { x: run.chest.x + 0.5, y: run.chest.y + 1.0 };
      me.pending = { kind: "chest" };
      return;
    }
    if (Math.hypot(wx - dims.portal.x, wy - dims.portal.y) < 1.1) {
      me.target = { x: dims.portal.x, y: dims.portal.y + 0.5 };
      me.pending = { kind: "portal", run };
      return;
    }
    if (run.shortcut && Math.hypot(wx - dims.shortcut.x, wy - dims.shortcut.y) < 1.1) {
      me.target = { x: dims.shortcut.x - 0.6, y: dims.shortcut.y + 0.4 };
      me.pending = { kind: "shortcut", shortcut: run.shortcut, run };
      return;
    }
    if (Math.hypot(wx - dims.spring.x, wy - dims.spring.y) < 1.1) {
      me.target = { x: dims.spring.x, y: dims.spring.y + 0.5 };
      me.pending = { kind: "spring" };
      return;
    }
  }

  if (Math.hypot(wx - dims.exit.x, wy - dims.exit.y) < 1.2) {
    me.target = { x: dims.exit.x, y: dims.exit.y };
    me.pending = { kind: "exit", run };
    return;
  }

  me.target = { x: wx, y: wy };
  me.pending = null;
}

export function tickDungeonPending(me, handleLeaveDungeon) {
  const p = me.pending;
  if (!p || actionBusy) return;
  const run = S.dungeon?.activeRun;
  const dims = getDungeonDims(run);

  let px = me.x, py = me.y, range = 1.6;
  if (p.kind === "drop") {
    const d = (S.dungeon?.floorDrops || []).find((x) => x.id === p.dropId);
    if (!d) { me.pending = null; return; }
    px = d.x; py = d.y; range = 1.85;
  } else if (p.kind === "enemy") {
    const e = (run?.enemies || []).find((x) => x.id === p.enemyId && x.hp > 0);
    if (!e) { me.pending = null; return; }
    px = e.x + 0.5; py = e.y + 0.5; range = 1.95;
  } else if (p.kind === "puzzleNode") {
    const node = (run?.puzzle?.nodes || []).find((n) => n.id === p.nodeId);
    if (!node || run?.puzzle?.solved) { me.pending = null; return; }
    px = node.x + 0.5; py = node.y + 0.5; range = 1.5;
  } else if (p.kind === "secretWall") {
    if (!run?.secret || run.secret.opened || !run.secret.wall) { me.pending = null; return; }
    px = run.secret.wall.x + 0.5; py = run.secret.wall.y + 0.5; range = 1.85;
  } else if (p.kind === "secretChest") {
    if (!run?.secret || !run.secret.opened || run.secret.chestOpened || !run.secret.chest) { me.pending = null; return; }
    px = run.secret.chest.x + 0.5; py = run.secret.chest.y + 0.5; range = 1.9;
  } else if (p.kind === "chest") {
    if (!run?.chest || run.chest.opened) { me.pending = null; return; }
    px = run.chest.x + 0.5; py = run.chest.y + 0.5; range = 1.95;
  } else if (p.kind === "portal") {
    px = dims.portal.x; py = dims.portal.y; range = 1.7;
  } else if (p.kind === "shortcut") {
    px = dims.shortcut.x; py = dims.shortcut.y; range = 1.9;
  } else if (p.kind === "spring") {
    px = dims.spring.x; py = dims.spring.y; range = 1.8;
  } else if (p.kind === "exit") {
    px = dims.exit.x; py = dims.exit.y; range = 1.4;
  }

  if (Math.hypot(me.x - px, me.y - py) <= range) {
    const act = { ...p };
    if (act.kind === "enemy") {
      act.enemy = (run?.enemies || []).find((x) => x.id === p.enemyId);
    } else if (act.kind === "portal" || act.kind === "exit") {
      act.run = run;
    } else if (act.kind === "shortcut") {
      act.run = run;
      act.shortcut = run?.shortcut;
    } else if (act.kind === "drop") {
      act.drop = (S.dungeon?.floorDrops || []).find((x) => x.id === p.dropId);
    }
    me.pending = null;
    me.target = null;
    performDungeonAction(act, handleLeaveDungeon, me);
  }
}

const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";

function drawCharacterNameTag(ctx, text, cx, y, border = null) {
  ctx.save();
  ctx.font = `600 11px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 12;
  const h = 18;
  ctx.fillStyle = "rgba(10,20,14,0.84)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(cx - w / 2, y - h / 2, w, h, 6);
  else ctx.rect(cx - w / 2, y - h / 2, w, h);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, cx, y + 0.5);
  ctx.restore();
}

function isFloorStoneTile(tx, ty, pathStyle, dims) {
  const w = dims.w;
  const h = dims.h;
  const cx = dims.cx;
  const mx = cx - 0.5;
  const my = (h - 1) / 2;

  if (tx >= dims.exitCols[0] && tx <= dims.exitCols[1] && ty >= 2) {
    if (pathStyle === "twin" && ty >= 4 && ty <= h - 5) return false;
    if (pathStyle === "maze_corridor") return ty <= 3 || ty >= h - 3;
    return true;
  }
  switch (pathStyle) {
    case "plaza":
      return tx >= cx - 4 && tx <= cx + 3 && ty >= 4 && ty <= h - 4;
    case "twin":
      return ((tx === 5 || tx === w - 6) && ty >= 4 && ty <= h - 5) ||
        ((ty === 4 || ty === h - 5) && tx >= 5 && tx <= w - 6);
    case "zig":
      return (ty === 4 && tx >= 6 && tx <= cx) ||
        (tx === 6 && ty >= 4 && ty <= h - 5) ||
        (ty === h - 5 && tx >= 6 && tx <= w - 7);
    case "diamond":
      return Math.abs(tx - mx) + Math.abs(ty - my) <= Math.min(w, h) * 0.34;
    case "ruin_cross":
      return ty === Math.floor(h / 2) && tx >= 4 && tx <= w - 5;
    case "altar_ring":
      return Math.abs(tx - mx) <= 4 && Math.abs(ty - my) <= 3;
    case "split_bridge":
      return (ty === Math.floor(h / 2) - 1 || ty === Math.floor(h / 2)) && tx >= 4 && tx <= w - 5;
    case "sanctuary_hall":
      return (tx >= cx - 2 && tx <= cx + 1 && ty >= 3 && ty <= h - 3) ||
        (ty === Math.floor(h / 2) && tx >= 5 && tx <= w - 6);
    case "royal_carpet":
      return tx >= cx - 2 && tx <= cx + 1 && ty >= 2;
    case "maze_corridor":
      return ((tx + ty) % 4 === 0) && tx >= 3 && tx <= w - 4 && ty >= 3 && ty <= h - 4;
    case "boss_ring":
      return (Math.abs(tx - mx) <= 5 && Math.abs(ty - my) <= 3) || (tx >= cx - 2 && tx <= cx + 1 && ty >= 2);
    default:
      return false;
  }
}

function drawFloorDecoration(ctx, dec, palette) {
  const cx = dec.x * TILE + TILE / 2;
  const cy = dec.y * TILE + TILE / 2;
  ctx.save();
  if (dec.kind === "flower") {
    ctx.fillStyle = palette.accent || "#59d17a";
    ctx.beginPath(); ctx.arc(cx - 4, cy + 2, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffe082";
    ctx.beginPath(); ctx.arc(cx + 4, cy - 3, 2.2, 0, Math.PI * 2); ctx.fill();
  } else if (dec.kind === "mushroom") {
    ctx.fillStyle = "#d7ccc8";
    ctx.fillRect(cx - 2, cy + 2, 4, 5);
    ctx.fillStyle = palette.torchColor || "#7df9d6";
    ctx.beginPath(); ctx.arc(cx, cy + 1, 5, Math.PI, 0); ctx.fill();
  } else if (dec.kind === "web") {
    ctx.strokeStyle = "rgba(235, 220, 255, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - 10); ctx.lineTo(cx + 10, cy + 10);
    ctx.moveTo(cx + 10, cy - 10); ctx.lineTo(cx - 10, cy + 10);
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.stroke();
  } else if (dec.kind === "rune") {
    ctx.strokeStyle = palette.accent || "#64ffda";
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy);
    ctx.moveTo(cx, cy - 5); ctx.lineTo(cx, cy + 5);
    ctx.stroke();
  } else if (dec.kind === "ember_moss") {
    ctx.fillStyle = "rgba(255, 112, 67, 0.35)";
    ctx.beginPath(); ctx.ellipse(cx, cy + 2, 8, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  } else if (dec.kind === "crystal_sprout") {
    ctx.fillStyle = "#f5c518";
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy + 5); ctx.lineTo(cx, cy - 6); ctx.lineTo(cx + 4, cy + 5);
    ctx.closePath();
    ctx.fill();
  } else if (dec.kind === "crystal_cluster") {
    ctx.fillStyle = palette.accent || "#38bdf8";
    ctx.beginPath();
    ctx.moveTo(cx - 6, cy + 5); ctx.lineTo(cx - 3, cy - 5); ctx.lineTo(cx, cy + 5);
    ctx.moveTo(cx - 1, cy + 5); ctx.lineTo(cx + 3, cy - 7); ctx.lineTo(cx + 6, cy + 5);
    ctx.closePath();
    ctx.fill();
  } else if (dec.kind === "lava_crack") {
    ctx.strokeStyle = "#f97316";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 3); ctx.lineTo(cx - 2, cy + 2); ctx.lineTo(cx + 7, cy - 2);
    ctx.stroke();
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else if (dec.kind === "crack") {
    ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(cx - 7, cy - 4); ctx.lineTo(cx - 1, cy + 1); ctx.lineTo(cx + 7, cy - 2);
    ctx.stroke();
  } else {
    // fern
    ctx.fillStyle = "rgba(110, 210, 120, 0.25)";
    ctx.beginPath(); ctx.ellipse(cx, cy, 7, 3.2, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx, cy, 7, 3.2, 0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawDungeonArchitecture(ctx, nowSec, run, dims) {
  const worldW = dims.w * TILE, worldH = dims.h * TILE;
  const layout = run?.layout || {};
  const pal = layout.palette || {
    groundA: "#214229",
    groundB: "#1d3b25",
    pathA: "#4b584d",
    pathB: "#424e44",
    borderBg: "#102417",
    canopyA: "#173b23",
    canopyB: "#215430",
    canopyHi: "#357d49",
    wallTop: "#4d5e52",
    wallA: "#38473c",
    wallB: "#253028",
    moss: "#2e7d32",
    torchColor: "#ffca28",
    accent: "#59d17a"
  };
  const pathStyle = layout.pathStyle || "straight";

  // 1. Floor tiles with floor-unique theme palette & stone pattern
  for (let ty = 1; ty < dims.h - 1; ty++) {
    for (let tx = 1; tx < dims.w - 1; tx++) {
      const x = tx * TILE, y = ty * TILE;
      const isStonePath = isFloorStoneTile(tx, ty, pathStyle, dims);
      if (isStonePath) {
        ctx.fillStyle = (tx + ty) % 2 ? pal.pathA : pal.pathB;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fillRect(x + 2, y + 2, TILE - 4, 3);
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(x + 1, y + TILE - 3, TILE - 2, 2);
        ctx.strokeStyle = "rgba(16,28,18,0.35)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 1.5, y + 1.5, TILE - 3, TILE - 3);
      } else {
        ctx.fillStyle = (tx + ty) % 2 ? pal.groundA : pal.groundB;
        ctx.fillRect(x, y, TILE, TILE);
        if ((tx * 11 + ty * 17) % 7 === 0) {
          ctx.fillStyle = pal.accent || "rgba(120, 220, 140, 0.14)";
          ctx.globalAlpha = 0.16;
          ctx.beginPath();
          ctx.arc(x + 12, y + 16, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  // Ground decorations
  for (const dec of layout.decorations || []) {
    if (dec.x > 0 && dec.x < dims.w - 1 && dec.y > 0 && dec.y < dims.h - 1) {
      drawFloorDecoration(ctx, dec, pal);
    }
  }

  // 2. 2.5D North Ancient Temple Wall
  ctx.fillStyle = pal.borderBg;
  ctx.fillRect(0, 0, worldW, TILE);
  ctx.fillStyle = pal.wallTop;
  ctx.fillRect(TILE * 0.5, 4, worldW - TILE, 11);
  const wallGrad = ctx.createLinearGradient(0, 15, 0, TILE + 4);
  wallGrad.addColorStop(0, pal.wallA);
  wallGrad.addColorStop(1, pal.wallB);
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 15, worldW, TILE - 11);

  ctx.strokeStyle = "rgba(0,0,0,0.28)";
  ctx.lineWidth = 1;
  for (let tx = 1; tx < dims.w - 1; tx++) {
    const x = tx * TILE;
    ctx.strokeRect(x, 15, TILE, TILE - 11);
    if (tx % 2 === 0) {
      ctx.fillStyle = pal.moss;
      ctx.fillRect(x + 4, 12, 14, 6);
      ctx.fillRect(x + 7, 18, 4, 7);
    }
  }

  const nShadow = ctx.createLinearGradient(0, TILE + 4, 0, TILE * 1.55);
  nShadow.addColorStop(0, "rgba(0,0,0,0.44)");
  nShadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = nShadow;
  ctx.fillRect(TILE, TILE + 4, worldW - TILE * 2, TILE * 0.55);

  const torchLeftX = Math.max(4, Math.floor(dims.w * 0.35)) * TILE;
  const torchRightX = Math.min(dims.w - 4, Math.ceil(dims.w * 0.65)) * TILE;
  for (const bx of [torchLeftX, torchRightX]) {
    const by = 22;
    const flick = 0.8 + Math.sin(nowSec * 8 + bx) * 0.18;
    const tGrad = ctx.createRadialGradient(bx, by + 6, 2, bx, by + 10, 38);
    tGrad.addColorStop(0, `rgba(255, 190, 75, ${(0.28 * flick).toFixed(2)})`);
    tGrad.addColorStop(1, "rgba(255, 150, 30, 0)");
    ctx.fillStyle = tGrad;
    ctx.beginPath(); ctx.arc(bx, by + 10, 38, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#4d311c"; ctx.fillRect(bx - 2, by, 4, 9);
    ctx.fillStyle = pal.torchColor || "#ffca28";
    ctx.beginPath(); ctx.arc(bx, by - 1, 3.6 * flick, 0, Math.PI * 2); ctx.fill();
  }

  // 3. Side & Bottom Forest Ruin Canopy Borders + Exit Doorway
  for (let ty = 0; ty < dims.h; ty++) {
    for (let tx = 0; tx < dims.w; tx++) {
      const isBorder = tx === 0 || tx === dims.w - 1 || ty === dims.h - 1;
      if (!isBorder) continue;
      const x = tx * TILE, y = ty * TILE;
      const isExitDoor = ty === dims.h - 1 && (tx === dims.exitCols[0] || tx === dims.exitCols[1]);
      if (isExitDoor) continue;

      ctx.fillStyle = pal.borderBg;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = pal.canopyA;
      ctx.beginPath(); ctx.arc(x + TILE / 2 + 2, y + TILE / 2 + 2, TILE * 0.48, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = (tx + ty) % 2 ? pal.canopyB : pal.canopyA;
      ctx.beginPath(); ctx.arc(x + TILE / 2, y + TILE / 2, TILE * 0.44, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.canopyHi;
      ctx.beginPath(); ctx.arc(x + TILE / 2 - 4, y + TILE / 2 - 4, TILE * 0.24, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Exit / Back Gateway at bottom-center
  const exX = dims.exitCols[0] * TILE, exY = (dims.h - 1) * TILE;
  ctx.fillStyle = "#5c4a36";
  ctx.fillRect(exX, exY, 2 * TILE, TILE);
  const exGlow = ctx.createLinearGradient(0, exY - 12, 0, exY + TILE);
  exGlow.addColorStop(0, "rgba(245, 197, 24, 0)");
  exGlow.addColorStop(1, Number(run?.floor) > 1 ? "rgba(120, 210, 255, 0.34)" : "rgba(245, 197, 24, 0.34)");
  ctx.fillStyle = exGlow;
  ctx.fillRect(exX, exY - 12, 2 * TILE, TILE + 12);
  ctx.fillStyle = pal.wallTop;
  ctx.fillRect(exX - 5, exY - 6, 8, TILE + 6);
  ctx.fillRect(exX + 2 * TILE - 3, exY - 6, 8, TILE + 6);
}

function draw3DShortcutPedestal(ctx, sx, sy, shortcut, nowSec) {
  if (!shortcut) return;
  const isDown = shortcut.direction === "down";
  const unlocked = !!shortcut.unlocked;
  ctx.save();

  ctx.fillStyle = "rgba(0,0,0,0.34)";
  ctx.beginPath();
  ctx.ellipse(sx + 3, sy + 7, 20, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#3b424d";
  ctx.beginPath(); ctx.ellipse(sx, sy + 4, 19, 10.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#5b6675";
  ctx.beginPath(); ctx.ellipse(sx, sy + 1, 16, 8.5, 0, 0, Math.PI * 2); ctx.fill();

  const pulse = 0.65 + Math.sin(nowSec * 4) * 0.25;
  const mainColor = !unlocked
    ? "#6c757d"
    : isDown
      ? `rgba(88, 178, 255, ${pulse})`
      : `rgba(245, 197, 24, ${pulse})`;

  ctx.fillStyle = unlocked
    ? (isDown ? "rgba(52, 152, 219, 0.25)" : "rgba(245, 197, 24, 0.25)")
    : "rgba(40, 44, 52, 0.4)";
  ctx.beginPath();
  ctx.ellipse(sx, sy + 1, 13, 6.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Directional arrow glyph floating above pedestal
  const floatY = sy - 11 + Math.sin(nowSec * 3.5) * 2.5;
  ctx.fillStyle = mainColor;
  ctx.beginPath();
  if (isDown) {
    ctx.moveTo(sx, floatY + 9);
    ctx.lineTo(sx - 8, floatY - 1);
    ctx.lineTo(sx - 3, floatY - 1);
    ctx.lineTo(sx - 3, floatY - 8);
    ctx.lineTo(sx + 3, floatY - 8);
    ctx.lineTo(sx + 3, floatY - 1);
    ctx.lineTo(sx + 8, floatY - 1);
  } else {
    ctx.moveTo(sx, floatY - 9);
    ctx.lineTo(sx - 8, floatY + 1);
    ctx.lineTo(sx - 3, floatY + 1);
    ctx.lineTo(sx - 3, floatY + 8);
    ctx.lineTo(sx + 3, floatY + 8);
    ctx.lineTo(sx + 3, floatY + 1);
    ctx.lineTo(sx + 8, floatY + 1);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function draw3DSpringFountain(ctx, sx, sy, active, nowSec) {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.34)";
  ctx.beginPath();
  ctx.ellipse(sx + 4, sy + 5, 22, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#3d4a41";
  ctx.beginPath(); ctx.ellipse(sx, sy + 4, 21, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#697c6f";
  ctx.beginPath(); ctx.ellipse(sx, sy, 21, 12.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#263029";
  ctx.beginPath(); ctx.ellipse(sx, sy + 1, 16, 9, 0, 0, Math.PI * 2); ctx.fill();

  const wGrad = ctx.createRadialGradient(sx - 3, sy - 1, 2, sx, sy + 1, 16);
  if (active) {
    wGrad.addColorStop(0, "#7df9d6");
    wGrad.addColorStop(1, "#0e8a72");
  } else {
    wGrad.addColorStop(0, "#506660");
    wGrad.addColorStop(1, "#2f3d39");
  }
  ctx.fillStyle = wGrad;
  ctx.beginPath(); ctx.ellipse(sx, sy + 1.5, 15, 8.5, 0, 0, Math.PI * 2); ctx.fill();

  if (active) {
    const rip = (nowSec * 0.9) % 1;
    ctx.strokeStyle = `rgba(210, 255, 240, ${(1 - rip) * 0.65})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(sx, sy + 1, 3 + rip * 11, 1.8 + rip * 6, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#778a7d";
    ctx.fillRect(sx - 3, sy - 11, 6, 9);
    ctx.fillStyle = "#7df9d6";
    ctx.fillRect(sx - 1, sy - 5, 2, 6);
  }
  ctx.restore();
}

function draw3DPortalArchway(ctx, px, py, open, isBossFloor, nowSec) {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.36)";
  ctx.beginPath(); ctx.ellipse(px + 4, py + 8, 28, 12, 0, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = "#3f4d43";
  ctx.beginPath(); ctx.ellipse(px, py + 7, 26, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#5a6e60";
  ctx.beginPath(); ctx.ellipse(px, py + 4, 23, 9.5, 0, 0, Math.PI * 2); ctx.fill();

  for (const side of [-1, 1]) {
    const ox = px + side * 20 - 4;
    ctx.fillStyle = "#5b6e61";
    ctx.fillRect(ox, py - 24, 7, 28);
    ctx.fillStyle = "#36453a";
    ctx.fillRect(ox + 6, py - 24, 3, 28);
    ctx.fillStyle = open ? (isBossFloor ? "#f5c518" : "#59d17a") : "#49564e";
    ctx.fillRect(ox + 2, py - 18, 2, 12);
  }

  ctx.fillStyle = "#6c8072";
  ctx.fillRect(px - 22, py - 28, 44, 7);
  ctx.fillStyle = "#46574b";
  ctx.fillRect(px - 22, py - 23, 44, 3);

  if (open) {
    const pulse = 0.72 + Math.sin(nowSec * 4) * 0.25;
    const vGrad = ctx.createRadialGradient(px, py - 8, 2, px, py - 8, 18);
    vGrad.addColorStop(0, isBossFloor ? "#fff6b0" : "#b9ffcf");
    vGrad.addColorStop(0.55, isBossFloor ? `rgba(245,197,24,${0.8 * pulse})` : `rgba(89,209,122,${0.8 * pulse})`);
    vGrad.addColorStop(1, "rgba(10,30,18,0.1)");
    ctx.fillStyle = vGrad;
    ctx.beginPath();
    ctx.ellipse(px, py - 8, 14, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    const spin = nowSec * 3;
    ctx.strokeStyle = isBossFloor ? "#fff3a6" : "#a8ffca";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py - 8, 11, spin, spin + Math.PI * 1.2);
    ctx.stroke();
  } else {
    ctx.fillStyle = "#16211a";
    ctx.beginPath();
    ctx.ellipse(px, py - 8, 13, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#46574c";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

function draw3DTreasureChest(ctx, rx, ry, opened, unlocked, nowSec) {
  const cx = rx + TILE / 2;
  const cy = ry + TILE / 2 + 2;
  ctx.save();

  if (!opened && unlocked) {
    const glow = 0.25 + Math.sin(nowSec * 5) * 0.14;
    ctx.fillStyle = `rgba(245, 197, 24, ${glow})`;
    ctx.beginPath();
    ctx.arc(cx, cy - 2, 21, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "rgba(0,0,0,0.36)";
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 10, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  const trim = unlocked ? "#f5c518" : "#8c969c";
  ctx.fillStyle = "#7a441e";
  ctx.fillRect(cx - 12, cy - 2, 20, 12);
  ctx.fillStyle = "#4f2a10";
  ctx.fillRect(cx + 8, cy - 4, 5, 12);
  ctx.fillStyle = trim;
  ctx.fillRect(cx - 12, cy - 2, 20, 2.5);
  ctx.fillRect(cx - 8, cy - 2, 3, 12);
  ctx.fillRect(cx + 3, cy - 2, 3, 12);

  if (opened) {
    ctx.fillStyle = "#241307";
    ctx.fillRect(cx - 10, cy - 5, 16, 4);
    ctx.fillStyle = "#5c3214";
    ctx.fillRect(cx - 12, cy - 13, 21, 7);
    ctx.fillStyle = trim;
    ctx.fillRect(cx - 12, cy - 13, 21, 2);
  } else {
    ctx.fillStyle = "#9c5928";
    ctx.fillRect(cx - 12, cy - 9, 20, 7);
    ctx.fillStyle = "#613515";
    ctx.fillRect(cx + 8, cy - 11, 5, 7);
    ctx.fillStyle = trim;
    ctx.fillRect(cx - 3, cy - 4, 4, 5);
  }

  ctx.restore();
}

export function renderDungeonRoom(ctx, view, g, { sanitizeLook }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom;
  const run = S.dungeon?.activeRun;
  const dims = getDungeonDims(run);
  const worldW = dims.w * TILE, worldH = dims.h * TILE;

  let cx = g.me.x * TILE - vw / 2, cy = g.me.y * TILE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx; view.camY = cy;

  const pal = run?.layout?.palette || {};

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = pal.borderBg || "#0b1911";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  const nowSec = g.time;
  const nowMs = Date.now();

  drawDungeonArchitecture(ctx, nowSec, run, dims);

  // 2.5D Healing Spring of the Forest
  draw3DSpringFountain(ctx, dims.spring.x * TILE, dims.spring.y * TILE, !!(run && !run.springUsed), nowSec);

  // 2.5D Shortcut Pedestal on Floor 5 (downward-only) & Floor 10 (upward 10 floors)
  if (run?.shortcut) {
    draw3DShortcutPedestal(ctx, dims.shortcut.x * TILE, dims.shortcut.y * TILE, run.shortcut, nowSec);
  }

  // 2.5D Next Floor / Completion Portal at top-center
  const portalOpen = !!run?.cleared && (!run?.puzzle || !!run.puzzle.solved);
  draw3DPortalArchway(ctx, dims.portal.x * TILE, dims.portal.y * TILE, portalOpen, !!run?.isBossFloor, nowSec);

  // Puzzle floor pressure plates / rune switches & energy conduits (floor layer)
  if (run?.puzzle) {
    drawDungeonPuzzleConduits(ctx, run.puzzle, nowSec, TILE);
    for (const node of run.puzzle.nodes || []) {
      drawDungeonPuzzleSwitch(
        ctx,
        (node.x + 0.5) * TILE,
        (node.y + 0.5) * TILE,
        node,
        nowSec,
        TILE,
        run.puzzle.mode,
        run.puzzle
      );
    }
  }

  // Ground Layer: Single unified attack telegraph per winding-up monster (drawn on floor underneath entities)
  if (run) {
    for (const e of run.enemies || []) {
      if (!e || e.hp <= 0) continue;
      const ai = enemyAiState.get(e.id);
      if (ai && ai.windupRemaining > 0) {
        const progress = 1 - ai.windupRemaining / Math.max(0.05, ai.windupTotal || 0.68);
        drawEnemyAttackTelegraph(
          ctx,
          e,
          (e.x + 0.5) * TILE,
          (e.y + 0.5) * TILE,
          ai.attackAngle,
          progress,
          TILE
        );
      }
    }
  }

  // Secret bonus alcove floor highlight
  if (run?.secret?.roomTiles) {
    ctx.save();
    for (const rt of run.secret.roomTiles) {
      ctx.fillStyle = run.secret.opened
        ? (run.secret.isFloor20Silver ? "rgba(226, 232, 240, 0.14)" : "rgba(56, 189, 248, 0.12)")
        : "rgba(15, 23, 42, 0.55)";
      ctx.fillRect(rt.x * TILE, rt.y * TILE, TILE, TILE);
    }
    ctx.restore();
  }

  const entities = [];

  // Floor-unique obstacles & maze walls
  for (const p of getFloorObstacles(run)) {
    entities.push({
      y: (p.y + 1) * TILE,
      draw: () => drawDungeonObstacle(ctx, p.x * TILE, p.y * TILE, p.kind, pal, TILE)
    });
  }

  // Secret wall & secret alcove chest
  if (run?.secret?.wall) {
    const sw = run.secret.wall;
    entities.push({
      y: (sw.y + 1) * TILE,
      draw: () => drawDungeonSecretWall(ctx, sw.x * TILE, sw.y * TILE, !!run.secret.opened, nowSec, pal, TILE)
    });
  }
  if (run?.secret?.chest && run.secret.opened) {
    const sc = run.secret.chest;
    entities.push({
      y: (sc.y + 1) * TILE,
      draw: () => draw3DSecretChest(ctx, sc.x * TILE, sc.y * TILE, !!run.secret.chestOpened, !!run.secret.isFloor20Silver, nowSec, TILE)
    });
  }

  // Locked puzzle rune gates
  if (run?.puzzle && !run.puzzle.solved) {
    for (const gate of run.puzzle.gates || []) {
      entities.push({
        y: (gate.y + 1) * TILE,
        draw: () => drawDungeonRuneGate(ctx, gate.x * TILE, gate.y * TILE, false, nowSec, TILE)
      });
    }
  }

  // Treasure Chest
  if (run?.chest) {
    const chObj = run.chest;
    const rx = chObj.x * TILE, ry = chObj.y * TILE;
    const chestOpenable = !!run.cleared && (!run.puzzle || !!run.puzzle.solved);
    entities.push({
      y: (chObj.y + 1) * TILE,
      draw: () => draw3DTreasureChest(ctx, rx, ry, chObj.opened, chestOpenable, nowSec)
    });
  }

  // Fallen player death loot bags on floor
  for (const drop of S.dungeon?.floorDrops || []) {
    const isMine = String(drop.victimUid) === String(S.uid);
    entities.push({
      y: drop.y * TILE,
      draw: () => {
        drawDungeonDropBag(ctx, drop, drop.x * TILE, drop.y * TILE, nowSec, isMine);
      }
    });
  }

  // Enemies
  if (run) {
    for (const e of run.enemies || []) {
      if (!e || e.hp <= 0) continue;
      const ex = (e.x + 0.5) * TILE, ey = (e.y + 0.5) * TILE;
      const isFocused = g.focus?.kind === "enemy" && g.focus.enemyId === e.id;
      const ai = enemyAiState.get(e.id);
      const isLunging = ai && nowMs < ai.lungeUntil;

      entities.push({
        y: (e.y + 0.9) * TILE,
        draw: () => {
          drawDungeonEnemy(ctx, e, ex, ey, nowSec, {
            isFocused,
            facing: ai?.facing || 1,
            lungeX: isLunging ? ai.lungeDx : 0,
            lungeY: isLunging ? ai.lungeDy : 0
          });
        }
      });
    }
  }

  // Player & others in room
  const look = sanitizeLook(S.profile?.look);
  const myGear = getLocalEquippedGear();
  const hasMySword = !!(myGear?.sword || equippedTool("sword"));
  for (const o of g.others) {
    if ((o.p.room || "world") !== "dungeon") continue;
    const remoteHasSword = !!(o.p.eq?.sword);
    entities.push({
      y: o.p.dy * TILE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE, o.p.dy * TILE, o.p.look, {
        dir: o.p.d || "down", phase: o.p.phase, moving: !!o.p.m, action: getActivePlayerAction(o.p, nowMs), equipped: o.p.eq, holdTool: remoteHasSword ? "sword" : null
      })
    });
  }
  entities.push({
    y: g.me.y * TILE,
    draw: () => {
      if (nowMs < playerHurtUntil) {
        ctx.save();
        ctx.fillStyle = "rgba(255, 60, 60, 0.35)";
        ctx.beginPath();
        ctx.arc(g.me.x * TILE, g.me.y * TILE - 12, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      drawCharacter(ctx, g.me.x * TILE, g.me.y * TILE, look, {
        dir: g.me.dir, phase: g.me.phase, moving: g.me.moving, action: getActivePlayerAction(g.me, nowMs), equipped: myGear, holdTool: hasMySword ? "sword" : null
      });
    }
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawGroundDrops(ctx, "dungeon", TILE, nowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);
  drawActionEffects(ctx, "dungeon", nowMs);

  // Floor-themed ambient particles
  const pColor = pal.particleColor || "rgba(182, 255, 130,";
  for (let i = 0; i < 16; i++) {
    const fx = ((Math.sin(nowSec * 0.6 + i * 2.1) * 0.4 + 0.5) * (dims.w - 2) + 1) * TILE;
    const fy = ((Math.cos(nowSec * 0.5 + i * 1.7) * 0.4 + 0.5) * (dims.h - 2) + 1) * TILE;
    const alpha = 0.25 + (Math.sin(nowSec * 3 + i) + 1) * 0.28;
    ctx.fillStyle = `${pColor} ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(fx, fy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const lang = getLang();

  for (const drop of S.dungeon?.floorDrops || []) {
    const b = drop.bag || {};
    const label = `💀 ${drop.victimName} (${b.pp || 0}PP · ${countBagSeeds(b)}🌱)`;
    const isMine = String(drop.victimUid) === String(S.uid);
    drawCharacterNameTag(ctx, label, drop.x * TILE, drop.y * TILE - 25, isMine ? "#d9534f" : "#f5c518");
  }

  if (run) {
    for (const e of run.enemies || []) {
      if (!e || e.hp <= 0) continue;
      const ai = enemyAiState.get(e.id);
      const isAggro = ai && (ai.state === "aggro" || ai.windupRemaining > 0);
      const eName = lang === "en" ? e.nameEn : e.namePt;
      const prefix = e.isBoss ? "👑 " : isAggro ? "❗ " : "";
      const yOffset = e.isBoss ? -31 : -20;
      drawCharacterNameTag(
        ctx,
        `${prefix}${eName} (${e.hp}/${e.maxHp})`,
        (e.x + 0.5) * TILE,
        e.y * TILE + yOffset,
        e.isBoss ? "#f5c518" : (isAggro ? "#ff5252" : "#d9534f")
      );
    }
  }

  for (const o of g.others) {
    if ((o.p.room || "world") !== "dungeon") continue;
    drawCharacterNameTag(ctx, o.p.name || "?", o.p.dx * TILE, o.p.dy * TILE - 54);
  }

  if (run) {
    drawPlayerDungeonHpBar(ctx, g.me.x * TILE, g.me.y * TILE - 53, run.hp, run.maxHp);
  }

  for (let i = combatFloaters.length - 1; i >= 0; i--) {
    const fl = combatFloaters[i];
    const age = nowMs - fl.bornAt;
    if (age >= fl.ttl) {
      combatFloaters.splice(i, 1);
      continue;
    }
    const p = age / fl.ttl;
    ctx.save();
    ctx.globalAlpha = 1 - Math.pow(p, 2);
    ctx.font = `800 13px ${UI_FONT}`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.fillText(fl.text, fl.x + 1, fl.y - p * 28 + 1);
    ctx.fillStyle = fl.color;
    ctx.fillText(fl.text, fl.x, fl.y - p * 28);
    ctx.restore();
  }

  // Top-center compact Dungeon Status Banner
  if (run) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const phaseName = lang === "en" ? run.phaseNameEn : run.phaseNamePt;
    const floorName = lang === "en" ? run.floorNameEn : run.floorNamePt;
    const diffType = run.layout?.difficultyType || "standard";
    const typeBadge = t(`dun.type.${diffType}`);
    const aliveCount = (run.enemies || []).filter((e) => e.hp > 0).length;
    const bag = run.bag || {};
    const itemCount = countBagItems(bag);
    const bagTxt = itemCount > 0
      ? `🎒 ${bag.pp || 0}PP · ${countBagSeeds(bag)}🌱 · ${itemCount}🎁`
      : `🎒 ${bag.pp || 0}PP · ${countBagSeeds(bag)}🌱`;
    const pursued = isPlayerPursuedInDungeon(run);
    const pursueTag = pursued ? ` · ⚠️ ${t("dun.pursuedTag")}` : "";
    const phaseIcon = run.phaseId === "crystal_caverns" ? "💎" : run.phaseId === "ember_ruins" ? "🔥" : "🌲";
    const puzzleHint = run.puzzle && !run.puzzle.solved
      ? ` · 🔮 ${lang === "en" ? (run.puzzle.hintEn || run.puzzle.hintPt) : run.puzzle.hintPt}`
      : "";
    const label = `${phaseIcon} ${phaseName} · ${t("dun.floorShort", { n: run.floor, total: run.totalFloors })} [${typeBadge}] (${floorName}) · ❤️ ${run.hp}/${run.maxHp} · 👾 ${aliveCount} · ${bagTxt}${puzzleHint}${pursueTag}`;

    ctx.font = `700 12px ${UI_FONT}`;
    const textW = ctx.measureText(label).width;
    const boxW = Math.min(cw - 24, textW + 28);
    const boxX = (cw - boxW) / 2;
    const boxY = cw < 960 ? 114 : 12;

    ctx.fillStyle = "rgba(10, 22, 14, 0.9)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(boxX, boxY, boxW, 30, 10);
    else ctx.rect(boxX, boxY, boxW, 30);
    ctx.fill();
    ctx.strokeStyle = pursued || run.hp <= run.maxHp * 0.3 ? "#e74c3c" : (portalOpen ? "#59d17a" : "#f5c518");
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cw / 2, boxY + 15, boxW - 14);
    ctx.restore();
  }
}

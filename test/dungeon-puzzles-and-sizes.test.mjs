import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DB_PATH = path.join(ROOT_DIR, "data", "server-db.json");

const {
  getAllFloorTemplates,
  buildFloorRunState
} = await import("../server/dungeonData.js");
const { dbState } = await import("../server/db.js");
const { default: dungeonRouter } = await import("../server/routes/dungeon.js");

let originalDbRaw = null;
let originalDbExisted = false;

before(() => {
  originalDbExisted = fs.existsSync(DB_PATH);
  if (originalDbExisted) {
    originalDbRaw = fs.readFileSync(DB_PATH, "utf8");
  }
});

after(() => {
  if (originalDbExisted && originalDbRaw !== null) {
    fs.writeFileSync(DB_PATH, originalDbRaw, "utf8");
    const parsed = JSON.parse(originalDbRaw);
    dbState.dungeonUsers = parsed.dungeonUsers || {};
    dbState.missionsUsers = parsed.missionsUsers || {};
  }
});

function hasWalkablePath(layout, startPos, goalPos, closedGates = []) {
  const w = layout.width;
  const h = layout.height;
  const blocked = new Set();
  for (const o of layout.obstacles || []) {
    blocked.add(`${Math.round(o.x)},${Math.round(o.y)}`);
  }
  for (const g of closedGates || []) {
    blocked.add(`${Math.round(g.x)},${Math.round(g.y)}`);
  }

  const sx = Math.round(startPos.x);
  const sy = Math.round(startPos.y);
  const gx = Math.round(goalPos.x);
  const gy = Math.round(goalPos.y);

  const visited = new Set([`${sx},${sy}`]);
  const queue = [[sx, sy]];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  while (queue.length > 0) {
    const [x, y] = queue.shift();
    if (x === gx && y === gy) return true;
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 1 || nx > w - 2 || ny < 2 || ny > h - 2) continue;
      const key = `${nx},${ny}`;
      if (blocked.has(key) || visited.has(key)) continue;
      visited.add(key);
      queue.push([nx, ny]);
    }
  }
  return false;
}

test("Dungeon floors have varied dimensions, compact hard arenas, mazes, and rune puzzles across 60 floors", () => {
  const floors = getAllFloorTemplates();
  assert.equal(floors.length, 60);

  const sizeSet = new Set();
  const typeSet = new Set();

  for (const fl of floors) {
    const run = buildFloorRunState(fl.floor);
    const { width, height } = run.layout;
    sizeSet.add(`${width}x${height}`);
    typeSet.add(run.difficultyType);
    assert.ok(width >= 16 && width <= 29, `Floor ${fl.floor} width out of bounds: ${width}`);
    assert.ok(height >= 11 && height <= 18, `Floor ${fl.floor} height out of bounds: ${height}`);
  }

  assert.ok(sizeSet.size >= 7, "Floors should use strongly varied dimensions across the dungeon");
  for (const requiredType of ["standard", "compact_hard", "maze", "puzzle", "boss_arena"]) {
    assert.ok(typeSet.has(requiredType), `Missing floor difficultyType '${requiredType}'`);
  }

  // Verify compact hard arenas are notably smaller than mazes/boss floors
  const f4 = buildFloorRunState("forest_entrance", 4);
  const f7 = buildFloorRunState("forest_entrance", 7);
  const f10 = buildFloorRunState("forest_entrance", 10);
  assert.ok(f4.layout.width < f7.layout.width && f4.layout.height < f7.layout.height);
  assert.ok(f10.layout.width >= 28 && f10.layout.height >= 18);
});

test("Maze floors (F3 & F7) remain fully navigable and Puzzle gates (F6 & F9) block until solved", () => {
  for (const floorNum of [3, 7]) {
    const run = buildFloorRunState("forest_entrance", floorNum);
    const { anchors } = run.layout;
    assert.equal(
      hasWalkablePath(run.layout, anchors.spawn, anchors.portal),
      true,
      `Maze floor ${floorNum} must have a walkable path from spawn to portal`
    );
    assert.equal(
      hasWalkablePath(run.layout, anchors.spawn, run.chest),
      true,
      `Maze floor ${floorNum} must have a walkable path from spawn to chest`
    );
  }

  for (const floorNum of [6, 9]) {
    const run = buildFloorRunState("forest_entrance", floorNum);
    const { anchors } = run.layout;
    assert.ok(run.puzzle && run.puzzle.nodes.length >= 2);
    assert.equal(
      hasWalkablePath(run.layout, anchors.spawn, anchors.portal, run.puzzle.gates),
      false,
      `Puzzle floor ${floorNum} closed rune gates must block path to portal before solving`
    );
    assert.equal(
      hasWalkablePath(run.layout, anchors.spawn, anchors.portal, []),
      true,
      `Puzzle floor ${floorNum} must open path to portal once rune gates unlock`
    );
  }
});

test("Server /api/dungeon/puzzle enforces 'all' plates (F6) and ordered 'sequence' runes (F9)", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/dungeon", dungeonRouter);

  const server = app.listen(0);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api/dungeon`;
  const uid = `test_puzzle_${Date.now()}`;

  try {
    dbState.dungeonUsers = dbState.dungeonUsers || {};
    dbState.dungeonUsers[uid] = {
      uid,
      name: "PuzzleHero",
      highestFloorByPhase: { forest_entrance: 9 },
      clearsByPhase: { forest_entrance: 0 },
      completedFloorsByPhase: { forest_entrance: [1, 2, 3, 4, 5, 6, 7, 8] },
      totalKills: 0,
      totalChests: 0,
      totalDeaths: 0,
      activeRun: buildFloorRunState("forest_entrance", 6),
      updatedAt: Date.now()
    };
    // Mark F6 enemies dead so only puzzle lock blocks chest & portal
    for (const e of dbState.dungeonUsers[uid].activeRun.enemies) e.hp = 0;
    dbState.dungeonUsers[uid].activeRun.cleared = true;

    // Locked chest & portal before F6 puzzle solved
    let res = await fetch(`${base}/open-chest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid })
    });
    assert.equal(res.status, 400);

    res = await fetch(`${base}/next-floor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: false })
    });
    assert.equal(res.status, 400);

    // Step on p1 -> partially active, not solved
    res = await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "p1" })
    });
    let data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.solvedNow, false);
    assert.equal(data.activeRun.puzzle.solved, false);

    // Step on p2 -> solves F6 puzzle and opens gates
    res = await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "p2" })
    });
    data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.solvedNow, true);
    assert.equal(data.activeRun.puzzle.solved, true);
    assert.ok(data.activeRun.puzzle.gates.every((g) => g.open === true));

    // Chest & next-floor now succeed
    res = await fetch(`${base}/open-chest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid })
    });
    assert.equal(res.status, 200);

    res = await fetch(`${base}/next-floor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: false })
    });
    data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.activeRun.floor, 7);

    // Test Floor 9 ordered sequence puzzle (I -> II -> III)
    dbState.dungeonUsers[uid].activeRun = buildFloorRunState("forest_entrance", 9);
    for (const e of dbState.dungeonUsers[uid].activeRun.enemies) e.hp = 0;
    dbState.dungeonUsers[uid].activeRun.cleared = true;

    // Out-of-order click (seq_2 before seq_1) resets puzzle
    res = await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "seq_2" })
    });
    data = await res.json();
    assert.equal(data.sequenceReset, true);
    assert.equal(data.activeRun.puzzle.stepOrder, 0);

    // Correct start seq_1 -> then wrong seq_3 -> resets everything
    await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "seq_1" })
    });
    res = await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "seq_3" })
    });
    data = await res.json();
    assert.equal(data.sequenceReset, true);
    assert.ok(data.activeRun.puzzle.nodes.every((n) => n.active === false));

    // Full valid sequence: seq_1 -> seq_2 -> seq_3
    await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "seq_1" })
    });
    await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "seq_2" })
    });
    res = await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "seq_3" })
    });
    data = await res.json();
    assert.equal(data.solvedNow, true);
    assert.equal(data.activeRun.puzzle.solved, true);
    assert.ok(data.activeRun.puzzle.gates.every((g) => g.open === true));

    // Mission progress for dungeon_puzzles recorded (2 puzzles solved: F6 + F9)
    assert.equal(dbState.missionsUsers?.[uid]?.stats?.dungeon_puzzles, 2);

    // Phase 2 (20 floors: 11-30) & Phase 3 (30 floors: 31-60) are unlocked and walkable
    const phaseChecks = [
      {
        phaseId: "crystal_caverns",
        expectedCount: 20,
        mazes: [13, 17, 23, 28],
        puzzles: [14, 19, 24, 29],
        secrets: [12, 20, 27]
      },
      {
        phaseId: "ember_ruins",
        expectedCount: 30,
        mazes: [33, 37, 43, 47, 51, 59],
        puzzles: [34, 36, 39, 44, 49, 54, 58],
        secrets: [35, 45, 55]
      }
    ];
    for (const cfg of phaseChecks) {
      const floors = getAllFloorTemplates(cfg.phaseId);
      assert.equal(floors.length, cfg.expectedCount, `${cfg.phaseId} should have ${cfg.expectedCount} floors`);
      for (const mazeFloor of cfg.mazes) {
        const mRun = buildFloorRunState(cfg.phaseId, mazeFloor);
        assert.equal(hasWalkablePath(mRun.layout, mRun.layout.anchors.spawn, mRun.layout.anchors.portal), true, `${cfg.phaseId} F${mazeFloor} portal path`);
        assert.equal(hasWalkablePath(mRun.layout, mRun.layout.anchors.spawn, mRun.chest), true, `${cfg.phaseId} F${mazeFloor} chest path`);
      }
      for (const puzFloor of cfg.puzzles) {
        const pRun = buildFloorRunState(cfg.phaseId, puzFloor);
        assert.ok(pRun.puzzle, `${cfg.phaseId} F${puzFloor} must have puzzle`);
        assert.equal(hasWalkablePath(pRun.layout, pRun.layout.anchors.spawn, pRun.layout.anchors.portal, pRun.puzzle.gates), false, `${cfg.phaseId} F${puzFloor} gate blocks before solved`);
        assert.equal(hasWalkablePath(pRun.layout, pRun.layout.anchors.spawn, pRun.layout.anchors.portal, []), true, `${cfg.phaseId} F${puzFloor} gate opens after solved`);
      }
      for (const secFloor of cfg.secrets) {
        const sRun = buildFloorRunState(cfg.phaseId, secFloor);
        assert.ok(sRun.secret, `${cfg.phaseId} F${secFloor} must have secret alcove`);
        const closedBlockers = [...(sRun.secret.enclosureWalls || []), sRun.secret.wall];
        assert.equal(hasWalkablePath(sRun.layout, sRun.layout.anchors.spawn, sRun.secret.chest, closedBlockers), false, `F${secFloor} secret chest blocked before breaking secret wall`);
        assert.equal(hasWalkablePath(sRun.layout, sRun.layout.anchors.spawn, sRun.secret.chest, sRun.secret.enclosureWalls || []), true, `F${secFloor} secret chest reachable after breaking secret wall`);
      }
    }

    // Test Phase 2 F14 'toggle' puzzle (c1=false, c2=true, c3=false; c1->c1,c2 | c3->c2,c3)
    dbState.dungeonUsers[uid].activeRun = buildFloorRunState("crystal_caverns", 14);
    for (const e of dbState.dungeonUsers[uid].activeRun.enemies) e.hp = 0;
    dbState.dungeonUsers[uid].activeRun.cleared = true;
    await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "c1" })
    });
    res = await fetch(`${base}/puzzle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, nodeId: "c3" })
    });
    data = await res.json();
    assert.equal(data.solvedNow, true);
    assert.equal(data.activeRun.puzzle.solved, true);
    assert.ok(data.activeRun.puzzle.gates.every((g) => g.open === true));

    // Test Phase 3 F36 'cycle' puzzle (el_1: 0->1, el_2: 2->0, el_3: 1->2)
    dbState.dungeonUsers[uid].activeRun = buildFloorRunState("ember_ruins", 36);
    for (const e of dbState.dungeonUsers[uid].activeRun.enemies) e.hp = 0;
    dbState.dungeonUsers[uid].activeRun.cleared = true;
    for (const nid of ["el_1", "el_2", "el_3"]) {
      res = await fetch(`${base}/puzzle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid, nodeId: nid })
      });
      data = await res.json();
    }
    assert.equal(data.solvedNow, true);
    assert.equal(data.activeRun.puzzle.solved, true);
    assert.ok(data.activeRun.puzzle.gates.every((g) => g.open === true));
  } finally {
    delete dbState.dungeonUsers?.[uid];
    delete dbState.missionsUsers?.[uid];
    server.close();
  }
});

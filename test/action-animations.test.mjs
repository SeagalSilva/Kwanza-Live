import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import {
  ACTION_DURATIONS,
  triggerPlayerAction,
  getActivePlayerAction,
  spawnPlantFx,
  spawnHarvestFx,
  spawnClearFx,
  spawnMineHitFx,
  spawnTreeChopFx,
  spawnPlayerAttackFx,
  spawnPuzzleNodeFx,
  spawnPuzzleResetFx,
  spawnPuzzleSolvedFx,
  spawnDungeonSpringFx,
  spawnDungeonChestFx,
  spawnDungeonPortalFx,
  drawActionEffects,
  clearActionEffects,
  getEffectCount
} from "../js/world/actionFx.js";
import { drawCharacter } from "../js/world/character.js";
import {
  drawDungeonPuzzleConduits,
  drawDungeonPuzzleSwitch,
  drawDungeonEnemy
} from "../js/world/dungeonSprites.js";
import { playMonsterSound, playPuzzleNode } from "../js/systems/audio.js";
import {
  CHAT_TTL_MS,
  SPEECH_BUBBLE_MS,
  normalizeChatText,
  purgeExpiredChatEntries,
  reconcileIncomingChatMessages
} from "../js/data/chatUtils.js";
import { dbState } from "../server/db.js";
import { createChatRouter, purgeOldChat } from "../server/routes/chat.js";

function createMockCtx() {
  const calls = [];
  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    save: () => calls.push("save"),
    restore: () => calls.push("restore"),
    translate: () => calls.push("translate"),
    rotate: () => calls.push("rotate"),
    scale: () => calls.push("scale"),
    beginPath: () => calls.push("beginPath"),
    closePath: () => calls.push("closePath"),
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    ellipse: () => calls.push("ellipse"),
    arc: () => calls.push("arc"),
    rect: () => {},
    roundRect: () => {},
    fillRect: () => calls.push("fillRect"),
    strokeRect: () => calls.push("strokeRect"),
    fill: () => calls.push("fill"),
    stroke: () => calls.push("stroke"),
    fillText: () => calls.push("fillText"),
    strokeText: () => calls.push("strokeText"),
    setLineDash: () => {},
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createLinearGradient: () => ({ addColorStop: () => {} })
  };
}

test("triggerPlayerAction and getActivePlayerAction track plant, harvest, mine, and chop durations and remote snapshots", () => {
  const me = { x: 10, y: 10, dir: "down" };
  const t0 = 10_000;

  triggerPlayerAction(me, "plant", { tx: 10, ty: 11, cropId: "corn" }, t0);
  const midPlant = getActivePlayerAction(me, t0 + Math.floor(ACTION_DURATIONS.plant / 2));
  assert.equal(midPlant.kind, "plant");
  assert.ok(midPlant.t > 0.3 && midPlant.t < 0.7);

  const donePlant = getActivePlayerAction(me, t0 + ACTION_DURATIONS.plant + 10);
  assert.equal(donePlant, null);
  assert.equal(me.action, null);

  triggerPlayerAction(me, "harvest", { tx: 10, ty: 11, cropId: "banana" }, t0);
  assert.equal(getActivePlayerAction(me, t0 + 100).kind, "harvest");

  triggerPlayerAction(me, "mine", { tx: 4, ty: 5, tier: "legendary", toolId: "tool_pickaxe_diamond" }, t0);
  const mineAct = getActivePlayerAction(me, t0 + 100);
  assert.equal(mineAct.kind, "mine");
  assert.equal(mineAct.toolId, "tool_pickaxe_diamond");

  triggerPlayerAction(me, "chop", { tx: 8, ty: 6, tier: "elder", toolId: "tool_axe_gold" }, t0);
  const chopAct = getActivePlayerAction(me, t0 + 100);
  assert.equal(chopAct.kind, "chop");
  assert.equal(chopAct.toolId, "tool_axe_gold");

  const remotePlayer = { d: "left", act: { k: "chop", at: t0, d: "left", tx: 8, ty: 6, tool: "tool_axe_iron" } };
  const remoteActive = getActivePlayerAction(remotePlayer, t0 + 120);
  assert.equal(remoteActive.kind, "chop");
  assert.equal(remoteActive.dir, "left");
  assert.equal(remoteActive.toolId, "tool_axe_iron");
  assert.equal(getActivePlayerAction(remotePlayer, t0 + 1000), null);
});

test("plant, harvest, clear, mining, and tree chop FX render cleanly and prune expired effects", () => {
  clearActionEffects();
  const t0 = 50_000;

  spawnPlantFx({ room: "world", tx: 12, ty: 13, cropId: "corn", fromX: 12.2, fromY: 13.8, nowMs: t0 });
  spawnHarvestFx({ room: "world", tx: 12, ty: 13, cropId: "pineapple", yieldQty: 4, toX: 12.2, toY: 13.8, nowMs: t0 });
  spawnClearFx({ room: "world", tx: 13, ty: 13, nowMs: t0 });
  assert.ok(getEffectCount("world") > 15);

  spawnMineHitFx({
    room: "mines",
    rock: { id: "r1", x: 8, y: 6, tier: "rare" },
    broken: false,
    tier: "rare",
    fromX: 7.2,
    fromY: 6.4,
    nowMs: t0
  });
  spawnMineHitFx({
    room: "mines",
    rock: { id: "r2", x: 9, y: 6, tier: "legendary" },
    broken: true,
    tier: "legendary",
    fromX: 8.2,
    fromY: 6.4,
    loot: { pp: 45, ores: { ore_diamond: 2 } },
    nowMs: t0
  });
  assert.ok(getEffectCount("mines") > 20);

  spawnTreeChopFx({
    room: "forest",
    tree: { id: "t1", x: 6, y: 7, tier: "pine" },
    felled: false,
    tier: "pine",
    fromX: 5.1,
    fromY: 7.2,
    nowMs: t0
  });
  spawnTreeChopFx({
    room: "forest",
    tree: { id: "t2", x: 9, y: 7, tier: "elder" },
    felled: true,
    tier: "elder",
    fromX: 8.1,
    fromY: 7.2,
    loot: { pp: 40, woods: { wood_elder: 2 } },
    nowMs: t0
  });
  assert.ok(getEffectCount("forest") > 20);

  const worldCtx = createMockCtx();
  drawActionEffects(worldCtx, "world", t0 + 180);
  assert.ok(worldCtx.calls.includes("fill"));
  assert.ok(worldCtx.calls.includes("fillText"));

  const minesCtx = createMockCtx();
  drawActionEffects(minesCtx, "mines", t0 + 120);
  assert.ok(minesCtx.calls.includes("rotate"));
  assert.ok(minesCtx.calls.includes("fillText"));

  const forestCtx = createMockCtx();
  drawActionEffects(forestCtx, "forest", t0 + 120);
  assert.ok(forestCtx.calls.includes("rotate"));
  assert.ok(forestCtx.calls.includes("fillText"));

  drawActionEffects(worldCtx, "world", t0 + 5000);
  drawActionEffects(minesCtx, "mines", t0 + 5000);
  drawActionEffects(forestCtx, "forest", t0 + 5000);
  assert.equal(getEffectCount("world"), 0);
  assert.equal(getEffectCount("mines"), 0);
  assert.equal(getEffectCount("forest"), 0);
});

test("drawCharacter renders plant, harvest, mine, chop, attack, fish, and holdTool poses across all facing directions", () => {
  const look = { skin: 1, hairColor: 2, hairStyle: 3, shirt: 4 };
  const dirs = ["down", "down-left", "left", "up-left", "up", "up-right", "right", "down-right"];
  const actions = [
    { kind: "plant", t: 0.45 },
    { kind: "harvest", t: 0.65 },
    { kind: "mine", t: 0.25, toolId: "tool_pickaxe_iron" },
    { kind: "mine", t: 0.52, toolId: "tool_pickaxe_diamond" },
    { kind: "chop", t: 0.30, toolId: "tool_axe_wood" },
    { kind: "chop", t: 0.52, toolId: "tool_axe_gold" },
    { kind: "chop", t: 0.85, toolId: "tool_axe_diamond" },
    { kind: "attack", t: 0.15, toolId: "tool_sword_iron" },
    { kind: "attack", t: 0.42, toolId: "tool_sword_diamond" },
    { kind: "attack", t: 0.52, toolId: null },
    { kind: "fish", t: 0.12, toolId: "tool_rod_wood" },
    { kind: "fish", t: 0.55, toolId: "tool_rod_diamond" },
    { kind: "fish", t: 0.72, toolId: null }
  ];

  for (const dir of dirs) {
    for (const action of actions) {
      const ctx = createMockCtx();
      drawCharacter(ctx, 160, 160, look, { dir, phase: 1.2, moving: false, action });
      assert.ok(ctx.calls.includes("fill"), `expected fills for ${action.kind} facing ${dir}`);
      if (action.kind === "mine" || action.kind === "chop" || action.kind === "attack" || action.kind === "fish") {
        assert.ok(ctx.calls.includes("rotate"), `expected tool rotation for ${action.kind} facing ${dir}`);
        assert.ok(ctx.calls.includes("stroke"), `expected tool stroke for ${action.kind} facing ${dir}`);
      }
    }
    for (const holdTool of ["sword", "pickaxe", "axe", "rod"]) {
      const ctx = createMockCtx();
      drawCharacter(ctx, 160, 160, look, {
        dir,
        phase: 2.1,
        moving: true,
        holdTool,
        equipped: {
          sword: "tool_sword_diamond",
          pickaxe: "tool_pickaxe_gold",
          axe: "tool_axe_diamond",
          rod: "tool_rod_diamond"
        }
      });
      assert.ok(ctx.calls.includes("rotate"), `expected held ${holdTool} rotation facing ${dir}`);
      assert.ok(ctx.calls.includes("fill"));
    }
  }
});

test("drawCharacter unarmed attack vs sword attack rendering behavior", () => {
  const look = { skin: 1, hairColor: 2, hairStyle: 3, shirt: 4 };
  const unarmedCtx = createMockCtx();
  // Player attacks without a sword
  drawCharacter(unarmedCtx, 160, 160, look, {
    dir: "down",
    phase: 1.0,
    moving: false,
    action: { kind: "attack", t: 0.45, toolId: null },
    equipped: {}
  });
  // Unarmed attack draws impact circle and speedlines without throwing
  assert.ok(unarmedCtx.calls.includes("arc"));
  assert.ok(unarmedCtx.calls.includes("stroke"));
  assert.ok(unarmedCtx.calls.includes("fill"));

  const armedCtx = createMockCtx();
  // Player attacks with an iron sword
  drawCharacter(armedCtx, 160, 160, look, {
    dir: "down",
    phase: 1.0,
    moving: false,
    action: { kind: "attack", t: 0.45, toolId: "tool_sword_iron" },
    equipped: { sword: "tool_sword_iron" },
    holdTool: "sword"
  });
  assert.ok(armedCtx.calls.includes("arc"));
  assert.ok(armedCtx.calls.includes("stroke"));
  assert.ok(armedCtx.calls.includes("rotate"));
});

test("chat message deduplication reconciles optimistic message by clientMsgId and window without duplicating", () => {
  const messages = [];
  const now = 1700000000000;
  const clientMsgId = "c_1700000000000_abc123";

  // 1. Optimistic push on client
  const localMsg = {
    id: clientMsgId,
    clientMsgId,
    uid: "user_1",
    name: "Tester",
    text: "Olá mundo!",
    time: now
  };
  messages.push(localMsg);
  assert.equal(messages.length, 1);

  // 2. Server response arrives with authoritative ID
  const serverMsg = {
    id: 42,
    clientMsgId,
    uid: "user_1",
    name: "Tester",
    text: "Olá mundo!",
    time: now + 50
  };

  const idx = messages.findIndex((m) => m.clientMsgId === clientMsgId || m.id === clientMsgId);
  assert.equal(idx, 0);
  messages[idx] = { ...serverMsg, clientMsgId };
  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, 42);

  // 3. Subsequent poll returns serverMsg: deduplication check must find it and not push again
  const existingIdx = messages.findIndex((x) =>
    x.id === serverMsg.id ||
    (serverMsg.clientMsgId && (x.clientMsgId === serverMsg.clientMsgId || x.id === serverMsg.clientMsgId)) ||
    (x.uid === serverMsg.uid && x.text === serverMsg.text && Math.abs(x.time - serverMsg.time) < 45000)
  );
  assert.equal(existingIdx, 0);
  assert.equal(messages.length, 1);
});

test("drawCharacter renders sitting, eating animation, and waiter trays/tools cleanly", () => {
  const look = { skin: 2, hairColor: 1, hairStyle: 2, shirt: 3 };
  for (const dir of ["left", "right", "down", "up"]) {
    const eatCtx = createMockCtx();
    drawCharacter(eatCtx, 120, 120, look, {
      dir,
      phase: 0.4,
      moving: false,
      sitting: true,
      action: { kind: "eat", t: 0.45, emoji: "🍲" }
    });
    assert.ok(eatCtx.calls.includes("fill"));
    assert.ok(eatCtx.calls.includes("stroke"));
  }

  for (const extra of [
    { waiterTray: "🍲" },
    { waiterTray: true },
    { waiterTool: "cleaning" },
    { waiterTool: "notes" },
    { waiterTool: "water" }
  ]) {
    const wCtx = createMockCtx();
    drawCharacter(wCtx, 140, 140, look, {
      dir: "down-right",
      phase: 1.8,
      moving: true,
      npcRole: "waiter",
      ...extra
    });
    assert.ok(wCtx.calls.includes("fill"));
  }
});

test("temporary session chat history ignores pre-join messages and expires after 5 minutes", () => {
  const joinedServerMs = 1_700_000_000_000;
  const nowMs = joinedServerMs + 1000;

  assert.equal(CHAT_TTL_MS, 5 * 60 * 1000);
  assert.equal(normalizeChatText("  Olá\n\tmundo   \r\n "), "Olá mundo");

  const rec = reconcileIncomingChatMessages(
    [],
    [
      { id: 1, uid: "u_old", name: "Old", text: "Antes de entrar", time: joinedServerMs - 10_000, expiresAt: joinedServerMs + CHAT_TTL_MS - 10_000 },
      { id: 2, uid: "u_new", name: "Nova", text: "Depois de entrar", time: joinedServerMs + 500, expiresAt: joinedServerMs + 500 + CHAT_TTL_MS }
    ],
    {
      sessionJoinedServerMs: joinedServerMs,
      nowMs,
      serverOffsetMs: 0,
      ttlMs: CHAT_TTL_MS
    }
  );
  assert.equal(rec.messages.length, 1);
  assert.equal(rec.messages[0].text, "Depois de entrar");
  assert.equal(rec.added.length, 1);

  const bubbles = new Map([
    ["u_active", { text: "Oi", at: nowMs, expiresAt: nowMs + SPEECH_BUBBLE_MS }],
    ["u_expired", { text: "Tchau", at: nowMs - 7000, expiresAt: nowMs - 1000 }]
  ]);

  const midPurge = purgeExpiredChatEntries(rec.messages, bubbles, nowMs + CHAT_TTL_MS - 2000);
  assert.equal(midPurge.messages.length, 1);
  assert.equal(midPurge.removedMessages, 0);
  assert.equal(bubbles.has("u_active"), false);
  assert.equal(bubbles.has("u_expired"), false);

  const latePurge = purgeExpiredChatEntries(midPurge.messages, bubbles, nowMs + CHAT_TTL_MS + 100);
  assert.equal(latePurge.messages.length, 0);
  assert.equal(latePurge.removedMessages, 1);
});

test("chat router handles join handshake, sinceId pagination without dropping same-ms messages, clientMsgId dedup, and TTL purge", async () => {
  const prevMsgs = dbState.chatMessages;
  const prevNextId = dbState.nextMsgId;
  dbState.chatMessages = [
    {
      id: 1,
      uid: "old_player",
      name: "Old",
      text: "Mensagem antiga antes do login",
      time: Date.now() - 30_000,
      expiresAt: Date.now() + CHAT_TTL_MS - 30_000
    }
  ];
  dbState.nextMsgId = 2;

  const app = express();
  app.use(express.json());
  app.use("/api/chat", createChatRouter({ resolveAuth: async (_req, rawUid) => ({ verified: true, uid: rawUid }) }));

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api/chat`;

    // 1. Join handshake hides historical messages before player entered
    const joinRes = await fetch(`${base}/messages?join=1`).then((r) => r.json());
    assert.equal(joinRes.messages.length, 0);
    assert.equal(joinRes.latestId, 1);
    assert.equal(joinRes.ttlMs, CHAT_TTL_MS);

    // 2. Send two messages + verify clientMsgId dedup
    const sendA = await fetch(`${base}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u1", name: "Ana", text: "Primeira", clientMsgId: "cm_1" })
    }).then((r) => r.json());
    const sendADup = await fetch(`${base}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u1", name: "Ana", text: "Primeira", clientMsgId: "cm_1" })
    }).then((r) => r.json());
    const sendB = await fetch(`${base}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u2", name: "Beto", text: "Segunda", clientMsgId: "cm_2" })
    }).then((r) => r.json());

    assert.equal(sendA.message.id, sendADup.message.id);
    assert.equal(sendB.message.id, sendA.message.id + 1);

    // 3. Poll using sinceId from join returns both new messages, omitting pre-join message
    const poll = await fetch(`${base}/messages?sinceId=${joinRes.latestId}`).then((r) => r.json());
    assert.equal(poll.messages.length, 2);
    assert.deepEqual(poll.messages.map((m) => m.text), ["Primeira", "Segunda"]);

    // 4. Purge past 5 minutes forgets & deletes expired messages
    const futureRemoved = purgeOldChat(Date.now() + CHAT_TTL_MS + 1000);
    assert.equal(futureRemoved, 3);
    assert.equal(dbState.chatMessages.length, 0);
  } finally {
    server.close();
    dbState.chatMessages = prevMsgs;
    dbState.nextMsgId = prevNextId;
  }
});

test("speech bubbles render on UI overlay layer above all world/room elements across Town and all 11 interior rooms", () => {
  const html = fs.readFileSync(path.resolve("index.html"), "utf8");
  const hudCss = fs.readFileSync(path.resolve("css/hud.css"), "utf8");
  const rendererSrc = fs.readFileSync(path.resolve("js/world/renderer.js"), "utf8");
  const casinoSrc = fs.readFileSync(path.resolve("js/world/casinoRoom.js"), "utf8");

  assert.match(html, /id="speech-bubble-layer"/);
  assert.match(html, /id="chat-history-btn"/);
  assert.match(html, /id="chat-history-notice"/);
  assert.match(hudCss, /\.speech-bubble-layer[\s\S]*pointer-events:\s*none[\s\S]*z-index:\s*90/);

  // Every room in ROOM_RENDERERS goes through drawAllPlayerChatBubbles + flushUiSpeechBubbles
  for (const roomKey of [
    "casino",
    "mines",
    "dungeon",
    "workstation",
    "forest",
    "blacksmith",
    "marketRoom",
    "gameMarket",
    "postOffice",
    "restaurant",
    "kitchen"
  ]) {
    assert.ok(rendererSrc.includes(`${roomKey}:`), `expected ${roomKey} in ROOM_RENDERERS`);
  }
  assert.match(rendererSrc, /roomFn[\s\S]*drawAllPlayerChatBubbles[\s\S]*flushUiSpeechBubbles/);
  assert.doesNotMatch(casinoSrc, /S\.chat\?\.bubbles/, "casinoRoom must rely on shared UI overlay bubble rendering");
});

test("dungeon attack styles, puzzle/spring/chest/portal FX, prominent rune switches, new monster sprites, and audio render cleanly", () => {
  clearActionEffects("dungeon");
  const t0 = 90_000;

  for (const style of ["slash", "cleave", "thrust", "spin"]) {
    spawnPlayerAttackFx({ room: "dungeon", fromX: 5, fromY: 6, targetX: 6.2, targetY: 5.5, style, hasSword: true, isCrit: style === "spin", nowMs: t0 });
  }
  for (const style of ["jab", "uppercut", "smash"]) {
    spawnPlayerAttackFx({ room: "dungeon", fromX: 5, fromY: 6, targetX: 6.2, targetY: 5.5, style, hasSword: false, isCrit: style === "smash", nowMs: t0 });
  }
  spawnPuzzleNodeFx({ room: "dungeon", x: 4, y: 9, mode: "toggle", active: true, linkedTargets: [{ x: 10, y: 8 }, { x: 10, y: 4 }], nowMs: t0 });
  spawnPuzzleResetFx({ room: "dungeon", nodes: [{ x: 5, y: 11 }, { x: 19, y: 11 }], nowMs: t0 });
  spawnPuzzleSolvedFx({ room: "dungeon", gates: [{ x: 10, y: 4 }, { x: 11, y: 4 }], nowMs: t0 });
  spawnDungeonSpringFx({ room: "dungeon", x: 3.5, y: 7.2, healed: 45, nowMs: t0 });
  spawnDungeonChestFx({ room: "dungeon", x: 14, y: 2.6, nowMs: t0 });
  spawnDungeonPortalFx({ room: "dungeon", x: 11, y: 2, nowMs: t0 });

  assert.ok(getEffectCount("dungeon") > 30);
  const dCtx = createMockCtx();
  drawActionEffects(dCtx, "dungeon", t0 + 140);
  assert.ok(dCtx.calls.includes("arc"));
  assert.ok(dCtx.calls.includes("fillRect"));
  assert.ok(dCtx.calls.includes("stroke"));

  // Character attack styles
  const look = { skin: 1, hairColor: 2, hairStyle: 3, shirt: 4 };
  for (const style of ["slash", "cleave", "thrust", "spin"]) {
    const ctx = createMockCtx();
    drawCharacter(ctx, 160, 160, look, {
      dir: "down-right",
      action: { kind: "attack", t: 0.44, toolId: "tool_sword_diamond", attackStyle: style },
      equipped: { sword: "tool_sword_diamond" },
      holdTool: "sword"
    });
    assert.ok(ctx.calls.includes("rotate"));
  }
  for (const style of ["jab", "uppercut", "smash"]) {
    const ctx = createMockCtx();
    drawCharacter(ctx, 160, 160, look, {
      dir: "right",
      action: { kind: "attack", t: 0.44, toolId: null, attackStyle: style },
      equipped: {}
    });
    assert.ok(ctx.calls.includes("arc"));
  }

  // Prominent puzzle conduits & switches
  const pCtx = createMockCtx();
  const samplePuzzle = {
    mode: "cycle",
    cycleIcons: ["🔥", "💎", "🌿"],
    solved: false,
    nodes: [
      { id: "n1", x: 5, y: 8, order: 1, state: 0, targetState: 1, active: false },
      { id: "n2", x: 11, y: 8, order: 2, state: 2, targetState: 2, active: true }
    ],
    gates: [{ x: 10, y: 4 }]
  };
  drawDungeonPuzzleConduits(pCtx, samplePuzzle, 1.5, 32);
  for (const n of samplePuzzle.nodes) {
    drawDungeonPuzzleSwitch(pCtx, (n.x + 0.5) * 32, (n.y + 0.5) * 32, n, 1.5, 32, samplePuzzle.mode, samplePuzzle);
  }
  assert.ok(pCtx.calls.includes("ellipse"));
  assert.ok(pCtx.calls.includes("fillText"));

  // New monster sprites render cleanly
  for (const kind of ["quartz_slime", "shadow_bat", "crystal_spider", "quartz_golem", "crystal_dragon", "magma_slime", "ember_imp", "ash_hound", "obsidian_knight", "obsidian_overlord"]) {
    const mCtx = createMockCtx();
    drawDungeonEnemy(mCtx, { kind, hp: 50, maxHp: 50, isBoss: kind.includes("dragon") || kind.includes("overlord") }, 120, 120, 1.2, { facing: 1 });
    assert.ok(mCtx.calls.includes("fill"), `expected fills for enemy ${kind}`);
  }

  // Sound helpers work safely in Node (no window)
  assert.doesNotThrow(() => {
    playMonsterSound("crystal_dragon", "aggro");
    playMonsterSound("magma_slime", "windup");
    playMonsterSound("obsidian_knight", "attack");
    playMonsterSound("shadow_bat", "defeat");
    playPuzzleNode("cycle", true, false, false, 1);
    playPuzzleNode("sequence", false, false, true);
    playPuzzleNode("toggle", true, true, false);
  });
});




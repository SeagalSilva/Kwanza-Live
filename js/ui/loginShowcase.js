// Interactive Login Showcase & Live 2D Game Trailer:
// Renders authentic 60fps scenes using the game's actual drawCharacter() & dungeonSprites() engines,
// featuring live Dungeon monster combat, skins, backpacks, tools/armor, and interactive world actions.
import { drawCharacter, CHAR_DIRS } from "../world/character.js";
import { drawDungeonEnemy, drawPlayerDungeonHpBar } from "../world/dungeonSprites.js";
import { on } from "../bus.js";
import { t } from "../i18n.js";

export const SHOWCASE_SCENES = [
  { id: "dungeon", titleKey: "login.showcase.sceneDungeon", captionKey: "login.showcase.capDungeon", icon: "⚔️" },
  { id: "farm", titleKey: "login.showcase.sceneFarm", captionKey: "login.showcase.capFarm", icon: "🌱" },
  { id: "gather", titleKey: "login.showcase.sceneGather", captionKey: "login.showcase.capGather", icon: "⛏️" },
  { id: "skins", titleKey: "login.showcase.sceneSkins", captionKey: "login.showcase.capSkins", icon: "🎭" }
];

export const SHOWCASE_SKINS = [
  {
    id: "farmer",
    nameKey: "login.showcase.skinFarmer",
    look: { skin: 2, hairColor: 1, hairStyle: 3, shirt: 3 },
    equipped: { backpack: "backpack_20" },
    npcRole: null,
    emotion: "happy"
  },
  {
    id: "miner",
    nameKey: "login.showcase.skinMiner",
    look: { skin: 1, hairColor: 0, hairStyle: 0, shirt: 2 },
    equipped: { pickaxe: "tool_pickaxe_gold", backpack: "backpack_30", armor: "tool_armor_iron" },
    npcRole: "miner",
    emotion: "craft"
  },
  {
    id: "knight",
    nameKey: "login.showcase.skinKnight",
    look: { skin: 3, hairColor: 3, hairStyle: 1, shirt: 0 },
    equipped: { sword: "tool_sword_diamond", armor: "tool_armor_diamond", backpack: "backpack_40" },
    npcRole: null,
    emotion: "excited"
  },
  {
    id: "angler",
    nameKey: "login.showcase.skinAngler",
    look: { skin: 0, hairColor: 4, hairStyle: 2, shirt: 2 },
    equipped: { rod: "tool_rod_diamond", backpack: "backpack_10" },
    npcRole: null,
    emotion: "love"
  },
  {
    id: "merchant",
    nameKey: "login.showcase.skinMerchant",
    look: { skin: 4, hairColor: 3, hairStyle: 1, shirt: 1 },
    equipped: { backpack: "backpack_40" },
    npcRole: null,
    emotion: "coins"
  },
  {
    id: "smith",
    nameKey: "login.showcase.skinSmith",
    look: { skin: 5, hairColor: 0, hairStyle: 0, shirt: 0 },
    equipped: { axe: "tool_axe_diamond", armor: "tool_armor_iron" },
    npcRole: "blacksmith",
    emotion: "chatty"
  }
];

export const SHOWCASE_ACTIONS = [
  { id: "attack", labelKey: "login.showcase.actAttack", sceneId: "dungeon", skinIdx: 2, toolKey: "tool_sword_diamond" },
  { id: "plant", labelKey: "login.showcase.actPlant", sceneId: "farm", skinIdx: 0, toolKey: null },
  { id: "harvest", labelKey: "login.showcase.actHarvest", sceneId: "farm", skinIdx: 0, toolKey: null },
  { id: "fish", labelKey: "login.showcase.actFish", sceneId: "farm", skinIdx: 3, toolKey: "tool_rod_diamond" },
  { id: "mine", labelKey: "login.showcase.actMine", sceneId: "gather", skinIdx: 1, toolKey: "tool_pickaxe_gold" },
  { id: "chop", labelKey: "login.showcase.actChop", sceneId: "gather", skinIdx: 5, toolKey: "tool_axe_diamond" },
  { id: "wave", labelKey: "login.showcase.actWave", sceneId: "skins", skinIdx: 4, toolKey: null }
];

const SCENE_DURATION_MS = 6800;

const DUNGEON_WAVES = [
  [
    { kind: "goblin_guard", maxHp: 90, isMiniBoss: false, isBoss: false },
    { kind: "forest_wolf", maxHp: 75, isMiniBoss: false, isBoss: false },
    { kind: "moss_slime", maxHp: 60, isMiniBoss: false, isBoss: false }
  ],
  [
    { kind: "elder_forest_guardian", maxHp: 155, isMiniBoss: false, isBoss: true },
    { kind: "goblin_shaman", maxHp: 85, isMiniBoss: true, isBoss: false },
    { kind: "canopy_spider", maxHp: 75, isMiniBoss: false, isBoss: false }
  ]
];

export function initLoginShowcase() {
  const canvas = document.getElementById("login-trailer-canvas");
  if (!canvas || typeof canvas.getContext !== "function") return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const tabsWrap = document.getElementById("login-showcase-tabs");
  const actionsWrap = document.getElementById("login-showcase-actions");
  const captionEl = document.getElementById("login-showcase-caption");
  const skinLabelEl = document.getElementById("login-showcase-skin-label");
  const progressBarEl = document.getElementById("login-showcase-progress");
  const nextSkinBtn = document.getElementById("showcase-skin-btn");
  const turnBtn = document.getElementById("showcase-turn-btn");
  const pauseBtn = document.getElementById("showcase-pause-btn");

  const prefersReduced = Boolean(
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  let sceneIndex = 0; // Starts directly on Dungeon Combat!
  let skinIndex = 2;  // Diamond Knight
  let dirIndex = 6;   // Facing right toward dungeon monsters
  let autoCycle = !prefersReduced;
  let sceneStartedAt = Date.now();
  let lastAutoSkinSwap = Date.now();
  let lastAutoDirSwap = Date.now();
  let lastAutoActionAt = 0;
  let activeAction = null;
  let particles = [];
  let floatTexts = [];
  let rafId = null;
  let destroyed = false;

  // Live Dungeon Battle simulation state
  let waveIdx = 0;
  let monsterHitCount = 0;
  let lastMonsterStrikeAt = Date.now();
  let playerHp = 160;
  let enemyLungeUntil = 0;
  let frontEnemy = { ...DUNGEON_WAVES[0][0], hp: DUNGEON_WAVES[0][0].maxHp, x: 1 };
  let flankTop = { ...DUNGEON_WAVES[0][1], hp: DUNGEON_WAVES[0][1].maxHp, x: 2 };
  let flankBot = { ...DUNGEON_WAVES[0][2], hp: DUNGEON_WAVES[0][2].maxHp, x: 3 };

  const resetDungeonWave = (nextWave = 0) => {
    waveIdx = nextWave % DUNGEON_WAVES.length;
    const tpl = DUNGEON_WAVES[waveIdx];
    frontEnemy = { ...tpl[0], hp: tpl[0].maxHp, x: 1 };
    flankTop = { ...tpl[1], hp: tpl[1].maxHp, x: 2 };
    flankBot = { ...tpl[2], hp: tpl[2].maxHp, x: 3 };
  };

  const spawnBurst = (x, y, colors, count = 8, upBias = 1.4, text = null, textColor = "#f5c518") => {
    const cap = prefersReduced ? Math.min(3, count) : count;
    for (let i = 0; i < cap; i++) {
      const ang = (Math.PI * 2 * i) / cap + Math.random() * 0.4;
      const spd = 0.7 + Math.random() * 1.9;
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - upBias,
        life: 0,
        maxLife: 0.7 + Math.random() * 0.45,
        r: 2 + Math.random() * 2.4,
        color: colors[i % colors.length]
      });
    }
    if (text) {
      floatTexts.push({ x, y: y - 18, text, color: textColor, life: 0, maxLife: 1.35 });
    }
    if (particles.length > 90) particles.splice(0, particles.length - 90);
    if (floatTexts.length > 10) floatTexts.splice(0, floatTexts.length - 10);
  };

  const triggerShowcaseAction = (kind, opts = {}) => {
    const spec = SHOWCASE_ACTIONS.find((a) => a.id === kind) || SHOWCASE_ACTIONS[0];
    const nowMs = Date.now();
    const durationMs = kind === "wave" ? 850 : kind === "fish" ? 1350 : kind === "attack" ? 540 : 660;
    activeAction = {
      kind,
      startedAt: nowMs,
      durationMs,
      toolId: spec.toolKey || opts.toolId || null,
      emoji: kind === "wave" ? "👋" : null
    };
    const cx = 280;
    const cy = 190;
    if (kind === "attack") {
      monsterHitCount += 1;
      const isCrit = monsterHitCount % 3 === 0;
      const dmg = isCrit ? 48 : 30;
      frontEnemy.hp = Math.max(0, frontEnemy.hp - dmg);
      spawnBurst(
        346,
        186,
        isCrit ? ["#ffd84d", "#80f3ff", "#ffffff"] : ["#80f3ff", "#ffffff", "#ff6b6b"],
        isCrit ? 14 : 10,
        1.5,
        isCrit ? `CRIT -${dmg}!` : `-${dmg} ⚔️`,
        isCrit ? "#ffd84d" : "#ffffff"
      );
      if (frontEnemy.hp <= 0) {
        playerHp = Math.min(160, playerHp + 22);
        spawnBurst(362, 165, ["#59d17a", "#f5c518", "#ffffff"], 16, 2.0, "+18 PP · +2 🌱", "#59d17a");
        resetDungeonWave(waveIdx + 1);
      }
    } else if (kind === "plant") {
      spawnBurst(cx + 46, cy + 16, ["#ffe066", "#59d17a", "#a8e05f"], 9, 1.3, "+🌱", "#a9f5be");
    } else if (kind === "harvest") {
      spawnBurst(cx - 24, cy - 6, ["#f5c518", "#59d17a", "#ffe680"], 11, 1.8, "+12 PP", "#59d17a");
    } else if (kind === "mine") {
      spawnBurst(172, 186, ["#ffd54f", "#80f3ff", "#ffffff"], 13, 1.9, "+1 💎", "#80f3ff");
    } else if (kind === "chop") {
      spawnBurst(406, 178, ["#d7a96d", "#8d582c", "#7ee068"], 11, 1.7, "+2 🪵", "#ffd59a");
    } else if (kind === "fish") {
      spawnBurst(76, 206, ["#81d4fa", "#ffffff", "#f5c518"], 10, 1.5, "+1 🐟", "#81d4fa");
    } else if (kind === "wave") {
      spawnBurst(cx, cy - 46, ["#f5c518", "#ff8a80", "#59d17a"], 8, 1.6, "+1 🥇 USDC", "#f5c518");
    }
  };

  const syncLabels = () => {
    const scene = SHOWCASE_SCENES[sceneIndex] || SHOWCASE_SCENES[0];
    const skin = SHOWCASE_SKINS[skinIndex] || SHOWCASE_SKINS[0];
    if (captionEl) captionEl.textContent = t(scene.captionKey);
    if (skinLabelEl) {
      skinLabelEl.textContent = `${t("login.showcase.skinPrefix")}: ${t(skin.nameKey)}`;
    }
    if (tabsWrap) {
      tabsWrap.querySelectorAll("[data-scene]").forEach((btn) => {
        const isActive = btn.dataset.scene === scene.id;
        btn.classList.toggle("on", isActive);
        btn.setAttribute("aria-selected", isActive ? "true" : "false");
        const lbl = btn.querySelector(".sc-tab-lbl");
        if (lbl) {
          const item = SHOWCASE_SCENES.find((s) => s.id === btn.dataset.scene);
          if (item) lbl.textContent = t(item.titleKey);
        }
      });
    }
    if (actionsWrap) {
      actionsWrap.querySelectorAll("[data-showcase-act]").forEach((btn) => {
        const item = SHOWCASE_ACTIONS.find((a) => a.id === btn.dataset.showcaseAct);
        if (item) btn.textContent = t(item.labelKey);
      });
    }
    if (nextSkinBtn) nextSkinBtn.textContent = t("login.showcase.changeSkin");
    if (turnBtn) turnBtn.textContent = t("login.showcase.turnBtn");
    if (pauseBtn) {
      pauseBtn.textContent = autoCycle ? t("login.showcase.pauseBtn") : t("login.showcase.playBtn");
      pauseBtn.setAttribute("aria-pressed", autoCycle ? "false" : "true");
    }
  };

  const selectScene = (idx, resetClock = true) => {
    sceneIndex = ((idx % SHOWCASE_SCENES.length) + SHOWCASE_SCENES.length) % SHOWCASE_SCENES.length;
    if (resetClock) sceneStartedAt = Date.now();
    lastAutoActionAt = 0;
    const sc = SHOWCASE_SCENES[sceneIndex].id;
    if (sc === "dungeon") {
      skinIndex = 2;
      dirIndex = 6; // right toward monster
      if (frontEnemy.hp <= 0) resetDungeonWave(0);
      triggerShowcaseAction("attack");
    } else if (sc === "farm") {
      skinIndex = 0;
      dirIndex = 7; // down-right
      triggerShowcaseAction("plant");
    } else if (sc === "gather") {
      skinIndex = 1;
      dirIndex = 2; // left toward ore
      triggerShowcaseAction("mine");
    } else {
      skinIndex = 4;
      dirIndex = 0; // down
      triggerShowcaseAction("wave");
    }
    syncLabels();
  };

  if (tabsWrap) {
    tabsWrap.onclick = (e) => {
      const btn = e.target.closest("[data-scene]");
      if (!btn) return;
      const idx = SHOWCASE_SCENES.findIndex((s) => s.id === btn.dataset.scene);
      if (idx >= 0) selectScene(idx, true);
    };
  }

  if (actionsWrap) {
    actionsWrap.onclick = (e) => {
      const btn = e.target.closest("[data-showcase-act]");
      if (!btn) return;
      const act = SHOWCASE_ACTIONS.find((a) => a.id === btn.dataset.showcaseAct);
      if (!act) return;
      const targetSceneIdx = SHOWCASE_SCENES.findIndex((s) => s.id === act.sceneId);
      if (targetSceneIdx >= 0 && targetSceneIdx !== sceneIndex) {
        sceneIndex = targetSceneIdx;
        sceneStartedAt = Date.now();
      }
      if (typeof act.skinIdx === "number") skinIndex = act.skinIdx;
      dirIndex = (act.id === "fish" || act.id === "mine") ? 2 : act.id === "wave" ? 0 : 6;
      triggerShowcaseAction(act.id);
      syncLabels();
    };
  }

  if (nextSkinBtn) {
    nextSkinBtn.onclick = () => {
      skinIndex = (skinIndex + 1) % SHOWCASE_SKINS.length;
      if (SHOWCASE_SCENES[sceneIndex].id === "dungeon") {
        dirIndex = 6;
        triggerShowcaseAction("attack");
      } else {
        triggerShowcaseAction("wave");
      }
      syncLabels();
    };
  }

  if (turnBtn) {
    turnBtn.onclick = () => {
      dirIndex = (dirIndex + 1) % CHAR_DIRS.length;
      syncLabels();
    };
  }

  if (pauseBtn) {
    pauseBtn.onclick = () => {
      autoCycle = !autoCycle;
      if (autoCycle) sceneStartedAt = Date.now();
      syncLabels();
    };
  }

  canvas.onclick = () => {
    const actionsForScene = {
      dungeon: ["attack"],
      farm: ["plant", "harvest", "fish"],
      gather: ["mine", "chop"],
      skins: ["wave"]
    };
    const list = actionsForScene[SHOWCASE_SCENES[sceneIndex].id] || ["wave"];
    const curKind = activeAction?.kind;
    const nextKind = list[(list.indexOf(curKind) + 1) % list.length];
    if (SHOWCASE_SCENES[sceneIndex].id === "skins") {
      skinIndex = (skinIndex + 1) % SHOWCASE_SKINS.length;
      dirIndex = (dirIndex + 1) % CHAR_DIRS.length;
    } else if (nextKind === "fish") {
      skinIndex = 3;
      dirIndex = 2;
    } else if (nextKind === "mine") {
      skinIndex = 1;
      dirIndex = 2;
    } else if (nextKind === "chop") {
      skinIndex = 5;
      dirIndex = 6;
    }
    triggerShowcaseAction(nextKind);
    syncLabels();
  };

  on("lang", syncLabels);

  const W = 560;
  const H = 300;

  function drawSceneBackdrop(scId, timeSec, nowMs) {
    if (scId === "dungeon") {
      // Ancient Mossy Dungeon Stone Arena
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "#101815");
      bg.addColorStop(0.35, "#192420");
      bg.addColorStop(1, "#212b26");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Dungeon stone blocks wall + checkerboard slab floor
      ctx.fillStyle = "#161f1b";
      ctx.fillRect(0, 0, W, 114);
      ctx.fillStyle = "#2b3832";
      ctx.fillRect(0, 110, W, 6);

      for (let gx = 0; gx < 14; gx++) {
        for (let gy = 3; gy < 8; gy++) {
          ctx.fillStyle = (gx + gy) % 2 === 0 ? "rgba(62, 78, 70, 0.36)" : "rgba(44, 56, 50, 0.36)";
          ctx.fillRect(gx * 42, gy * 38, 42, 38);
          ctx.strokeStyle = "rgba(10, 14, 12, 0.25)";
          ctx.lineWidth = 1;
          ctx.strokeRect(gx * 42, gy * 38, 42, 38);
        }
      }

      // Glowing emerald Dungeon Portal Arch at top center
      const aura = 0.65 + Math.sin(timeSec * 3.5) * 0.25;
      ctx.fillStyle = "#2b3630";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(242, 36, 76, 78, [38, 38, 0, 0]);
      else ctx.rect(242, 36, 76, 78);
      ctx.fill();
      ctx.fillStyle = "#08140d";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(252, 46, 56, 68, [28, 28, 0, 0]);
      else ctx.rect(252, 46, 56, 68);
      ctx.fill();
      const pGrad = ctx.createRadialGradient(280, 82, 4, 280, 82, 32);
      pGrad.addColorStop(0, `rgba(120, 255, 175, ${0.78 * aura})`);
      pGrad.addColorStop(1, "rgba(25, 95, 55, 0.08)");
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(280, 82, 30, 0, Math.PI * 2);
      ctx.fill();

      // Flickering Dungeon wall torches
      const flicker = 0.8 + Math.sin(timeSec * 10) * 0.18;
      for (const tx of [96, 194, 366, 464]) {
        ctx.fillStyle = `rgba(255, 168, 42, ${(0.24 * flicker).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(tx, 64, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#5c3a21";
        ctx.fillRect(tx - 3, 68, 6, 16);
        ctx.fillStyle = "#ffd54f";
        ctx.beginPath();
        ctx.arc(tx, 64, 5 * flicker, 0, Math.PI * 2);
        ctx.fill();
      }

      // Flanking stone dungeon pillars
      for (const px of [58, 480]) {
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        ctx.beginPath();
        ctx.ellipse(px + 12, 194, 18, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#46594c";
        ctx.fillRect(px, 118, 24, 74);
        ctx.fillStyle = "#2b3830";
        ctx.fillRect(px + 17, 118, 7, 74);
      }

      // Draw live Dungeon Monsters on the right side facing the hero!
      const lungeProgress = Math.max(0, (enemyLungeUntil - nowMs) / 260);
      const lungeX = lungeProgress > 0 ? -Math.sin(lungeProgress * Math.PI) * 26 : 0;
      const chargeRatio = Math.min(1, Math.max(0, (nowMs - lastMonsterStrikeAt) / 2600));

      const drawScaledMonster = (enemy, ex, ey, opts = {}) => {
        ctx.save();
        ctx.translate(ex, ey);
        ctx.scale(2.15, 2.15);
        drawDungeonEnemy(ctx, enemy, 0, 0, timeSec, { facing: -1, ...opts });
        ctx.restore();
      };

      drawScaledMonster(flankTop, 434, 156, { isFocused: false });
      drawScaledMonster(frontEnemy, 356, 198, {
        isFocused: true,
        lungeX,
        chargeRatio
      });
      drawScaledMonster(flankBot, 452, 224, { isFocused: false });
    } else if (scId === "farm") {
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, "#1b4332");
      sky.addColorStop(0.45, "#2d6a4f");
      sky.addColorStop(1, "#3b7a3e");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = "rgba(255, 240, 170, 0.08)";
      ctx.beginPath();
      ctx.arc(470, 56, 68, 0, Math.PI * 2);
      ctx.fill();

      // Ground tiles
      for (let gx = 0; gx < 14; gx++) {
        for (let gy = 3; gy < 8; gy++) {
          ctx.fillStyle = (gx + gy) % 2 === 0 ? "rgba(76, 153, 72, 0.45)" : "rgba(63, 134, 62, 0.45)";
          ctx.fillRect(gx * 42, gy * 38, 42, 38);
        }
      }

      // Town Pond water edge on left (supports live fishing showcase!)
      ctx.fillStyle = "#1d6fa5";
      ctx.beginPath();
      ctx.moveTo(0, 132);
      ctx.quadraticCurveTo(118, 158, 96, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(179, 229, 252, 0.45)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const w = 13 + Math.sin(timeSec * 3 + i) * 4;
        ctx.beginPath();
        ctx.ellipse(42 + (i % 2) * 18, 174 + i * 32, w, 4.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Small wooden fishing pier
      ctx.fillStyle = "#7c4a21";
      ctx.fillRect(88, 190, 36, 22);
      ctx.strokeStyle = "#3e220d";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(88, 190, 36, 22);

      // Wooden farm fence
      ctx.fillStyle = "#6c4223";
      ctx.fillRect(118, 114, 412, 6);
      for (let fx = 128; fx <= 518; fx += 58) {
        ctx.fillStyle = "#85522d";
        ctx.fillRect(fx, 98, 10, 28);
        ctx.fillStyle = "#4d2d17";
        ctx.fillRect(fx + 2, 98, 6, 4);
      }

      // 3 Tilled farm beds with crops
      const plots = [
        { x: 196, y: 196, stage: 2, icon: "🌽" },
        { x: 320, y: 210, stage: 1, icon: "🌱" },
        { x: 432, y: 194, stage: 2, icon: "🍍" }
      ];
      for (const p of plots) {
        ctx.fillStyle = "#5c3b21";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(p.x - 32, p.y - 16, 64, 34, 8);
        else ctx.rect(p.x - 32, p.y - 16, 64, 34);
        ctx.fill();
        ctx.strokeStyle = "#3a2311";
        ctx.lineWidth = 2;
        ctx.stroke();

        const sway = Math.sin(timeSec * 2.5 + p.x) * 2.2;
        ctx.font = `${p.stage === 2 ? 28 : 22}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(p.icon, p.x + sway, p.y - 6);
      }

      ctx.font = '26px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("🧺", 510, 194);
    } else if (scId === "gather") {
      // Mines & Forest split world
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, "#1d2733");
      bg.addColorStop(0.52, "#243442");
      bg.addColorStop(0.55, "#1d3d29");
      bg.addColorStop(1, "#2a5735");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      for (let gx = 0; gx < 7; gx++) {
        for (let gy = 3; gy < 8; gy++) {
          ctx.fillStyle = (gx + gy) % 2 === 0 ? "rgba(86, 102, 120, 0.34)" : "rgba(67, 81, 96, 0.34)";
          ctx.fillRect(gx * 42, gy * 38, 42, 38);
        }
      }
      for (let gx = 7; gx < 14; gx++) {
        for (let gy = 3; gy < 8; gy++) {
          ctx.fillStyle = (gx + gy) % 2 === 0 ? "rgba(58, 128, 66, 0.38)" : "rgba(45, 107, 54, 0.38)";
          ctx.fillRect(gx * 42, gy * 38, 42, 38);
        }
      }

      // Glowing Crystal & Gold Ore Boulder
      ctx.fillStyle = "#52606d";
      ctx.beginPath();
      ctx.ellipse(158, 198, 42, 26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#1f2933";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const glint = 0.55 + Math.sin(timeSec * 4) * 0.35;
      ctx.fillStyle = `rgba(245, 197, 24, ${glint})`;
      ctx.beginPath();
      ctx.moveTo(142, 190); ctx.lineTo(154, 178); ctx.lineTo(164, 192); ctx.closePath(); ctx.fill();
      ctx.fillStyle = `rgba(0, 229, 255, ${glint})`;
      ctx.beginPath();
      ctx.moveTo(168, 196); ctx.lineTo(180, 184); ctx.lineTo(186, 200); ctx.closePath(); ctx.fill();

      const trees = [{ x: 416, y: 174, r: 34, c: "#2e7d32" }, { x: 486, y: 196, r: 29, c: "#1b5e20" }];
      for (const tr of trees) {
        ctx.fillStyle = "#5d4037";
        ctx.fillRect(tr.x - 8, tr.y + 8, 16, 36);
        ctx.fillStyle = tr.c;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y - 6, tr.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#102a13";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else {
      // Plaza: Skins, Bazaar & Gold USDC Payouts
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "#15221c");
      bg.addColorStop(1, "#21362a");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      for (let gx = 0; gx < 14; gx++) {
        for (let gy = 3; gy < 8; gy++) {
          ctx.fillStyle = (gx + gy) % 2 === 0 ? "rgba(210, 180, 130, 0.14)" : "rgba(170, 140, 95, 0.14)";
          ctx.fillRect(gx * 42, gy * 38, 42, 38);
        }
      }

      const grad = ctx.createRadialGradient(280, 200, 10, 280, 200, 92);
      grad.addColorStop(0, "rgba(245, 197, 24, 0.34)");
      grad.addColorStop(1, "rgba(245, 197, 24, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(280, 206, 92, 36, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#5c3a21";
      ctx.beginPath();
      ctx.ellipse(280, 212, 48, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#f5c518";
      ctx.lineWidth = 2;
      ctx.stroke();

      const coinFloat = Math.sin(timeSec * 2.8) * 6;
      ctx.font = '24px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("🥉", 108, 160 + coinFloat);
      ctx.fillText("🥈", 156, 132 - coinFloat);
      ctx.fillText("🥇", 422, 138 + coinFloat);
      ctx.fillText("💵", 468, 166 - coinFloat);
    }
  }

  function renderFrame() {
    if (destroyed) return;
    const isLoginVisible = document.body?.dataset?.screen === "login";
    if (!isLoginVisible) {
      rafId = null;
      return;
    }

    const nowMs = Date.now();
    const timeSec = nowMs / 1000;
    const curSceneId = SHOWCASE_SCENES[sceneIndex].id;

    // Live enemy counterattack loop in Dungeon scene even when paused
    if (curSceneId === "dungeon" && nowMs - lastMonsterStrikeAt > 2600) {
      lastMonsterStrikeAt = nowMs;
      enemyLungeUntil = nowMs + 260;
      playerHp = playerHp <= 34 ? 160 : playerHp - 12;
      spawnBurst(236, 180, ["#ff5252", "#ffca28"], 7, 1.0, "-12 🛡️", "#ff8a80");
    }

    // Auto-cycle chapters & actions smoothly
    if (autoCycle) {
      const elapsedScene = nowMs - sceneStartedAt;
      if (elapsedScene >= SCENE_DURATION_MS) {
        selectScene(sceneIndex + 1, true);
      } else if (curSceneId === "dungeon") {
        if (nowMs - lastAutoActionAt > 1150) {
          lastAutoActionAt = nowMs;
          dirIndex = 6;
          triggerShowcaseAction("attack");
        }
      } else if (curSceneId === "skins") {
        if (nowMs - lastAutoSkinSwap > 1350) {
          lastAutoSkinSwap = nowMs;
          skinIndex = (skinIndex + 1) % SHOWCASE_SKINS.length;
          dirIndex = (dirIndex + 1) % CHAR_DIRS.length;
          syncLabels();
        }
      } else {
        if (nowMs - lastAutoDirSwap > 1600) {
          lastAutoDirSwap = nowMs;
          const dirs = [0, 7, 6, 2];
          dirIndex = dirs[(dirs.indexOf(dirIndex) + 1) % dirs.length];
        }
        if (nowMs - lastAutoActionAt > 1950) {
          lastAutoActionAt = nowMs;
          if (curSceneId === "farm") {
            const step = Math.floor(nowMs / 2000) % 3;
            if (step === 2) {
              skinIndex = 3;
              dirIndex = 2;
              triggerShowcaseAction("fish");
            } else {
              skinIndex = 0;
              dirIndex = 7;
              triggerShowcaseAction(step === 0 ? "plant" : "harvest");
            }
            syncLabels();
          } else if (curSceneId === "gather") {
            const isChop = Math.floor(nowMs / 2000) % 2 === 1;
            skinIndex = isChop ? 5 : 1;
            dirIndex = isChop ? 6 : 2;
            triggerShowcaseAction(isChop ? "chop" : "mine");
            syncLabels();
          }
        }
      }
      if (progressBarEl) {
        const frac = Math.min(1, Math.max(0, (nowMs - sceneStartedAt) / SCENE_DURATION_MS));
        progressBarEl.style.transform = `scaleX(${frac.toFixed(4)})`;
      }
    } else if (progressBarEl) {
      progressBarEl.style.transform = "scaleX(1)";
    }

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const scId = SHOWCASE_SCENES[sceneIndex].id;
    drawSceneBackdrop(scId, timeSec, nowMs);

    // Resolve active character action progress
    let charAction = null;
    if (activeAction) {
      const el = nowMs - activeAction.startedAt;
      if (el >= 0 && el < activeAction.durationMs) {
        charAction = {
          kind: activeAction.kind,
          t: el / activeAction.durationMs,
          toolId: activeAction.toolId,
          emoji: activeAction.emoji
        };
      } else {
        activeAction = null;
      }
    }

    const skin = SHOWCASE_SKINS[skinIndex] || SHOWCASE_SKINS[0];
    const dir = CHAR_DIRS[dirIndex] || "down";

    // Contextual character position & gripped item in each world scene
    let charX = 280;
    let charY = 204;
    let isMoving = false;
    if (scId === "dungeon") {
      const swingLunge = charAction?.kind === "attack" ? Math.sin(charAction.t * Math.PI) * 28 : 0;
      charX = 236 + swingLunge;
      charY = 204;
    } else if (scId === "farm") {
      if (charAction?.kind === "fish" || skin.id === "angler") {
        charX = 128;
        charY = 204;
      } else if (!charAction) {
        charX = 280 + Math.sin(timeSec * 1.4) * 34;
        isMoving = !prefersReduced;
      }
    } else if (scId === "gather") {
      if (charAction?.kind === "mine" || (!charAction && skin.id === "miner")) {
        charX = 212;
        charY = 204;
      } else if (charAction?.kind === "chop" || (!charAction && skin.id === "smith")) {
        charX = 368;
        charY = 204;
      } else if (!charAction) {
        charX = 280 + Math.cos(timeSec * 1.2) * 24;
        isMoving = !prefersReduced;
      }
    }

    // Soft character shadow + crisp 2.85x RPG character draw
    ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
    ctx.beginPath();
    ctx.ellipse(charX, charY + 4, 24, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    const sceneEquipped = scId === "dungeon"
      ? { sword: "tool_sword_diamond", armor: "tool_armor_diamond", ...skin.equipped }
      : skin.equipped;
    const sceneHoldTool = scId === "dungeon"
      ? "sword"
      : (scId === "farm" && skin.id === "angler")
        ? "rod"
        : (scId === "gather" && skin.id === "miner")
          ? "pickaxe"
          : (scId === "gather" && skin.id === "smith")
            ? "axe"
            : (sceneEquipped?.sword ? "sword" : sceneEquipped?.pickaxe ? "pickaxe" : sceneEquipped?.axe ? "axe" : sceneEquipped?.rod ? "rod" : null);

    drawCharacter(ctx, charX, charY, skin.look, {
      dir,
      phase: timeSec * 5.2,
      moving: isMoving,
      scale: 2.85,
      action: charAction,
      emotion: skin.emotion,
      npcRole: skin.npcRole,
      equipped: sceneEquipped,
      holdTool: sceneHoldTool
    });

    if (scId === "dungeon") {
      drawPlayerDungeonHpBar(ctx, charX, charY - 88, playerHp, 160);
    }

    // Update & draw particles
    const dt = 0.016;
    particles = particles.filter((p) => {
      p.life += dt;
      if (p.life >= p.maxLife) return false;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      return true;
    });
    ctx.globalAlpha = 1;

    // Floating gain / crit badges
    floatTexts = floatTexts.filter((ft) => {
      ft.life += dt;
      if (ft.life >= ft.maxLife) return false;
      ft.y -= 0.48;
      const alpha = ft.life > ft.maxLife * 0.7 ? (1 - ft.life / ft.maxLife) / 0.3 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = '800 13px system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
      ctx.textAlign = "center";
      ctx.strokeStyle = "rgba(10, 18, 14, 0.9)";
      ctx.lineWidth = 3;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
      return true;
    });

    ctx.restore();
    rafId = requestAnimationFrame(renderFrame);
  }

  const startLoop = () => {
    if (destroyed || rafId !== null) return;
    if (document.body?.dataset?.screen !== "login") return;
    rafId = requestAnimationFrame(renderFrame);
  };

  if (typeof MutationObserver === "function" && document.body) {
    const obs = new MutationObserver(() => {
      if (document.body?.dataset?.screen === "login") startLoop();
    });
    obs.observe(document.body, { attributes: true, attributeFilter: ["data-screen"] });
  }

  selectScene(0, true);
  startLoop();

  return {
    selectScene,
    triggerShowcaseAction,
    destroy() {
      destroyed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
  };
}

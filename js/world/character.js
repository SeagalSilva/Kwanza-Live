// Procedural 8-direction character & NPC renderer with sculpted chibi-RPG proportions,
// layered shading, expressive faces, role attire, and visible equipped gear.
import { SKINS, HAIRS, SHIRTS } from "../data/character.js";
import { TOOLS } from "../data/tools.js";
import { getBackpackSpec } from "../data/weight.js";

export const CHAR_DIRS = [
  "down",
  "down-left",
  "left",
  "up-left",
  "up",
  "up-right",
  "right",
  "down-right"
];

const DIAG = Math.SQRT1_2;

export const DIRV = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  "up-left": [-DIAG, -DIAG],
  "up-right": [DIAG, -DIAG],
  "down-left": [-DIAG, DIAG],
  "down-right": [DIAG, DIAG]
};

const DIR8_OCTANTS = [
  "right",
  "down-right",
  "down",
  "down-left",
  "left",
  "up-left",
  "up",
  "up-right"
];

export function vectorToDir8(dx, dy, fallback = "down") {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001)) {
    return fallback;
  }
  const angle = Math.atan2(dy, dx);
  const idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return DIR8_OCTANTS[idx] || fallback;
}

function shadeHex(hex, amt) {
  const m = String(hex || "").replace("#", "");
  if (m.length !== 6) return hex;
  const num = parseInt(m, 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((num >> 16) & 255) + amt);
  const g = clamp(((num >> 8) & 255) + amt);
  const b = clamp((num & 255) + amt);
  return `rgb(${r},${g},${b})`;
}

export function parseCharDir(dir) {
  const d = CHAR_DIRS.includes(dir) ? dir : "down";
  const isUp = d === "up" || d === "up-left" || d === "up-right";
  const isDown = !isUp && (d === "down" || d === "down-left" || d === "down-right");
  const isLeft = d === "left" || d === "up-left" || d === "down-left";
  const isRight = d === "right" || d === "up-right" || d === "down-right";
  const isDiag = (isUp || isDown) && (isLeft || isRight);
  const isPureSide = !isUp && !isDown && (isLeft || isRight);
  const hx = isLeft ? (isPureSide ? -1 : -DIAG) : isRight ? (isPureSide ? 1 : DIAG) : 0;
  return { d, isUp, isDown, isLeft, isRight, isDiag, isPureSide, hx };
}

function resolveToolMeta(id) {
  if (!id || typeof id !== "string") return null;
  const baseId = id.split("--")[0];
  return TOOLS[baseId] || null;
}

/**
 * Draw a character with its feet at (x, y).
 * opts: {
 *   dir: 8-way direction string,
 *   phase, moving, scale, action, emotion,
 *   npcRole: optional ('market'|'blacksmith'|'miner'|'dealer'|'post'|'ranger'|'gov'),
 *   equipped: optional { sword, armor, backpack, pickaxe, axe, rod },
 *   holdTool: optional ('sword'|'pickaxe'|'axe'|'rod' or explicit tool id to hold in hand at ready)
 * }
 */
export function drawCharacter(ctx, x, y, look = {}, opts = {}) {
  const {
    dir = "down",
    phase = 0,
    moving = false,
    scale = 1,
    action = null,
    emotion = null,
    npcRole = null,
    equipped = null,
    holdTool = null,
    sitting = false,
    waiterTray = null,
    waiterTool = null
  } = opts;

  const dInfo = parseCharDir(dir);
  const { isUp, isDown, isLeft, isRight, isDiag, isPureSide, hx } = dInfo;

  const emoKey = typeof emotion === "string" ? emotion : (emotion?.key || null);
  const eyeStyle = typeof emotion === "object" && emotion ? emotion.eyeStyle : null;

  const skin = SKINS[look.skin] ?? SKINS[0];
  const skinDark = shadeHex(skin, -26);
  const skinMidShadow = shadeHex(skin, -14);
  const skinLight = shadeHex(skin, 18);
  const hair = HAIRS[look.hairColor] ?? HAIRS[0];
  const hairDark = shadeHex(hair, -28);
  const hairLight = shadeHex(hair, 34);

  const resolvedRole = npcRole || look.npcRole || null;
  let shirt = SHIRTS[look.shirt] ?? SHIRTS[0];
  if (resolvedRole === "dealer") shirt = "#1c222b";
  else if (resolvedRole === "blacksmith") shirt = "#633224";
  else if (resolvedRole === "miner") shirt = "#355674";
  else if (resolvedRole === "ranger") shirt = "#2a6340";
  else if (resolvedRole === "waiter") shirt = "#f4f6f8";
  else if (resolvedRole === "chef") shirt = "#ffffff";
  const shirtDark = shadeHex(shirt, -30);
  const shirtLight = shadeHex(shirt, 26);
  const style = (look.hairStyle | 0);

  const walkSin = moving ? Math.sin(phase) : 0;
  const swing = moving ? walkSin * 3.0 : 0;
  const hairSway = moving ? Math.sin(phase * 0.9) * 0.7 : Math.sin(phase * 0.45) * 0.2;
  const actKind = action && action.kind ? action.kind : null;
  const actT = actKind ? Math.max(0, Math.min(1, Number(action.t) || 0)) : 0;

  let actionBob = 0;
  let leanX = 0;
  let bodyTilt = 0;
  const faceDirSign = isLeft ? -1 : isRight ? 1 : 0;

  if (actKind === "plant") {
    const crouch = Math.sin(actT * Math.PI);
    actionBob = -crouch * 2.8;
    leanX = faceDirSign * crouch * 2.2;
    bodyTilt = faceDirSign * crouch * 0.1;
  } else if (actKind === "harvest") {
    if (actT < 0.44) {
      const c = Math.sin((actT / 0.44) * Math.PI * 0.5);
      actionBob = -c * 2.6;
      leanX = faceDirSign * c * 1.8;
    } else {
      const lift = Math.sin(((actT - 0.44) / 0.56) * Math.PI);
      actionBob = lift * 3.4;
      leanX = -faceDirSign * lift * 0.8;
    }
  } else if (actKind === "mine" || actKind === "chop") {
    if (actT < 0.40) {
      const w = actT / 0.40;
      leanX = -faceDirSign * w * 2.0;
      bodyTilt = -faceDirSign * w * 0.14;
      actionBob = w * 1.2;
    } else if (actT < 0.68) {
      const p = (actT - 0.40) / 0.28;
      leanX = faceDirSign * p * 3.2;
      bodyTilt = faceDirSign * p * 0.18;
      actionBob = -Math.sin(p * Math.PI) * 2.2;
    } else {
      const r = 1 - (actT - 0.68) / 0.32;
      leanX = faceDirSign * r * 2.2;
      bodyTilt = faceDirSign * r * 0.1;
    }
  } else if (actKind === "attack") {
    const style = action?.attackStyle || "slash";
    const lunge = Math.sin(actT * Math.PI);
    if (style === "thrust") {
      const dart = actT < 0.25 ? -(actT / 0.25) * 1.8 : Math.sin(((actT - 0.25) / 0.75) * Math.PI) * 7.2;
      leanX = faceDirSign * dart;
      bodyTilt = faceDirSign * (dart > 0 ? 0.3 : -0.1);
      actionBob = -Math.max(0, dart) * 0.25;
    } else if (style === "spin") {
      leanX = Math.cos(actT * Math.PI * 2) * 2.4;
      bodyTilt = Math.sin(actT * Math.PI * 2) * 0.22;
      actionBob = -lunge * 2.6;
    } else if (style === "cleave" || style === "smash") {
      if (actT < 0.32) {
        const w = actT / 0.32;
        actionBob = w * 2.4;
        leanX = -faceDirSign * w * 2.2;
        bodyTilt = -faceDirSign * w * 0.16;
      } else {
        const s = Math.sin(((actT - 0.32) / 0.68) * Math.PI);
        actionBob = -s * 2.8;
        leanX = faceDirSign * s * 5.2;
        bodyTilt = faceDirSign * s * 0.28;
      }
    } else if (style === "uppercut") {
      const rise = Math.sin(actT * Math.PI);
      leanX = faceDirSign * rise * 3.8;
      bodyTilt = -faceDirSign * rise * 0.16;
      actionBob = rise * 3.8;
    } else {
      leanX = faceDirSign * lunge * 4.5;
      bodyTilt = faceDirSign * lunge * 0.25;
      actionBob = -lunge * 1.5;
    }
  } else if (actKind === "exhausted") {
    const droop = Math.sin(actT * Math.PI * 0.5);
    actionBob = droop * 4.2;
    bodyTilt = 0.22;
  } else if (actKind === "talk" || actKind === "emote") {
    const bounce = Math.abs(Math.sin(actT * Math.PI * 3));
    actionBob = -bounce * 2.4;
  } else if (actKind === "wave") {
    const armW = Math.sin(actT * Math.PI * 4);
    bodyTilt = armW * 0.08;
  } else if (actKind === "eat") {
    const bitePos = (actT * 5) % 1;
    const chewPhase = bitePos > 0.52 ? Math.sin(((bitePos - 0.52) / 0.48) * Math.PI * 3) : 0;
    const dip = bitePos < 0.35 ? Math.sin((bitePos / 0.35) * Math.PI) * 1.1 : 0;
    actionBob = chewPhase * 0.85 - dip;
    leanX = hx * (1.2 + (bitePos < 0.55 ? 0.9 : 0));
    bodyTilt = faceDirSign * (bitePos < 0.45 ? 0.08 : 0.02);
  }

  const emoBob = !actKind && (emoKey === "excited" || emoKey === "coins" || emoKey === "chatty")
    ? Math.abs(Math.sin(phase * 1.4)) * 0.85
    : 0;
  const walkBob = moving ? Math.abs(walkSin) * (isDiag ? 1.45 : isPureSide ? 1.5 : 1.65) : Math.sin(phase * 0.6) * 0.32;
  const sitDrop = sitting ? 2.6 : 0;
  if (sitting && !actKind) leanX += hx * 1.1;
  const bob = (sitting ? 0 : walkBob) + actionBob + emoBob - sitDrop;

  // Harmonized 8-direction proportions & perspective anchors
  const torsoW = isPureSide ? 11.2 : isDiag ? 13.0 : 14.6;
  const torsoCx = isPureSide ? hx * 0.45 : hx * 0.35;
  const headCx = isPureSide ? hx * 1.1 : hx * 0.85;
  const neckCx = (torsoCx + headCx) * 0.5;
  const chestCx = torsoCx + hx * 1.55;
  const headRx = isPureSide ? 7.05 : isDiag ? 7.35 : 7.65;
  const headRy = 8.0;
  const sx = headCx; // Alias for head/crown overlays

  // Exact 3D -> 2D depth sign for diagonal views:
  // down-right (-1 = left on screen is closer), down-left (+1), up-right (+1), up-left (-1)
  const nearSign = isDiag ? ((isDown ? -1 : 1) * (isRight ? 1 : -1)) : 1;
  const dirSign = isLeft ? -1 : 1;
  const outline = "rgba(18,13,11,0.86)";

  const bpSpec = getBackpackSpec(equipped?.backpack);
  const swordMeta = resolveToolMeta(equipped?.sword);
  const armorMeta = resolveToolMeta(equipped?.armor);
  const heldToolMeta = resolveToolMeta(equipped?.pickaxe || equipped?.axe || equipped?.rod);

  const explicitHoldSpec = resolveToolMeta(holdTool);
  const hasSword = !!(
    swordMeta ||
    (action?.toolId && resolveToolMeta(action.toolId)?.category === "sword") ||
    (explicitHoldSpec && explicitHoldSpec.category === "sword") ||
    (holdTool === "sword" && swordMeta)
  );

  const heldCategory = actKind === "attack"
    ? (hasSword ? "sword" : "unarmed")
    : actKind === "mine"
      ? "pickaxe"
      : actKind === "chop"
        ? "axe"
        : actKind === "fish"
          ? "rod"
          : (explicitHoldSpec?.category || ((holdTool === "sword" ? (hasSword ? "sword" : null) : (holdTool === "pickaxe" || holdTool === "axe" || holdTool === "rod" ? holdTool : null))));

  const resolveActiveItemSpec = () => {
    if (!heldCategory || heldCategory === "unarmed") return null;
    if (action?.toolId) {
      const fromAct = resolveToolMeta(action.toolId);
      if (fromAct) return fromAct;
    }
    if (explicitHoldSpec && explicitHoldSpec.category === heldCategory) {
      return explicitHoldSpec;
    }
    if (heldCategory === "sword") {
      return swordMeta || (hasSword ? { category: "sword", tier: "iron", bladeColor: "#c5d1db", bladeHi: "#ffffff" } : null);
    }
    if (heldCategory === "pickaxe") {
      return resolveToolMeta(equipped?.pickaxe) || { category: "pickaxe", tier: "iron", bladeColor: "#aebbc4", bladeHi: "#f2f7fa" };
    }
    if (heldCategory === "axe") {
      return resolveToolMeta(equipped?.axe) || { category: "axe", tier: "iron", bladeColor: "#b8c4cc", bladeHi: "#ffffff" };
    }
    if (heldCategory === "rod") {
      return resolveToolMeta(equipped?.rod) || { category: "rod", tier: "wood", bladeColor: "#a67c52", bladeHi: "#e6c89c" };
    }
    return null;
  };
  const activeItemSpec = resolveActiveItemSpec();

  const rrect = (rx, ry, w, h, r, fill, stroke = null, lw = 0.85) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    if (r && ctx.roundRect) ctx.roundRect(rx, ry, w, h, r);
    else ctx.rect(rx, ry, w, h);
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };

  const circle = (cx, cy, r, fill, stroke = null, lw = 0.85) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };

  const drawBackpackBody = (bxPack, byPack, w, h, showFrontDetail = true) => {
    if (!bpSpec) return;
    if (!showFrontDetail || isDiag || isPureSide) {
      rrect(bxPack + (isLeft ? w - 1.2 : -1.4), byPack + h * 0.42, 2.4, h * 0.42, 1.0, bpSpec.strapColor, outline, 0.55);
    }
    rrect(bxPack, byPack, w, h, 2.6, bpSpec.packColor, outline, 0.85);
    rrect(bxPack + 0.4, byPack + 0.3, w - 0.8, h * 0.42, 2.0, bpSpec.packHi, outline, 0.55);
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.fillRect(bxPack + 1.5, byPack + 1.1, Math.max(2, w - 3), 1.0);
    ctx.fillStyle = bpSpec.trimColor;
    ctx.fillRect(bxPack + 1.1, byPack + h * 0.44, Math.max(2, w - 2.2), 1.15);
    if (showFrontDetail) {
      rrect(bxPack + 1.5, byPack + h * 0.54, Math.max(2.6, w - 3.0), h * 0.38, 1.3, bpSpec.strapColor, outline, 0.5);
      rrect(bxPack + w * 0.5 - 1.3, byPack + h * 0.35, 2.6, 2.3, 0.6, bpSpec.trimColor, outline, 0.45);
      if (bpSpec.tier >= 3) {
        rrect(bxPack + 1.0, byPack - 2.4, w - 2.0, 2.6, 1.2, "#c8a165", outline, 0.55);
        ctx.fillStyle = "#5c3b1e";
        ctx.fillRect(bxPack + 2.5, byPack - 2.4, 1.1, 2.6);
        ctx.fillRect(bxPack + w - 3.6, byPack - 2.4, 1.1, 2.6);
      }
    }
  };

  const bx = torsoCx - torsoW / 2;

  const drawSwordOnHip = () => {
    if (!swordMeta || heldCategory === "sword") return;
    ctx.save();
    if (isUp) {
      const backHipX = isDiag ? torsoCx - hx * 3.8 : 3.6;
      ctx.translate(backHipX, -18.2);
      ctx.rotate(isLeft ? -0.62 : 0.62);
    } else if (isPureSide) {
      ctx.translate(torsoCx - hx * 1.4, -11.3);
      ctx.rotate(-hx * 0.86);
    } else if (isDiag) {
      const nearHipX = torsoCx + nearSign * (torsoW * 0.42);
      ctx.translate(nearHipX, -11.4);
      ctx.rotate(-nearSign * 0.72);
    } else {
      ctx.translate(torsoCx - 6.6, -11.5);
      ctx.rotate(0.62);
    }
    // Scabbard leather + brass chape tip
    rrect(-1.2, -1.5, 2.4, 12.2, 1.0, "#3a2213", outline, 0.65);
    ctx.fillStyle = swordMeta.bladeColor;
    ctx.fillRect(-1.0, 8.6, 2.0, 2.1);
    // Crossguard, wrapped grip & faceted pommel
    rrect(-3.1, -2.5, 6.2, 1.7, 0.65, "#f5c518", outline, 0.6);
    rrect(-0.85, -6.1, 1.7, 3.7, 0.7, "#64371b", outline, 0.55);
    circle(0, -6.6, 1.3, swordMeta.bladeHi, outline, 0.55);
    ctx.restore();
  };

  const drawUtilityToolAtBelt = () => {
    if (!heldToolMeta || heldCategory === heldToolMeta.category) return;
    ctx.save();
    if (isPureSide) {
      ctx.translate(torsoCx + hx * 2.5, -11.4);
      ctx.rotate(hx * 0.28);
    } else if (isDiag) {
      const beltSide = -nearSign;
      ctx.translate(torsoCx + beltSide * (torsoW * 0.4), -11.4);
      ctx.rotate(beltSide * 0.25);
    } else {
      ctx.translate(torsoCx + 6.4, -11.5);
      ctx.rotate(0.25);
    }
    rrect(-0.85, -1.6, 1.7, 7.0, 0.65, "#784520", outline, 0.5);
    if (heldToolMeta.category === "pickaxe") {
      rrect(-2.8, -2.5, 5.6, 1.65, 0.6, heldToolMeta.bladeColor, outline, 0.5);
    } else if (heldToolMeta.category === "axe") {
      rrect(-0.4, -2.9, 3.4, 2.8, 0.7, heldToolMeta.bladeColor, outline, 0.5);
    } else {
      circle(0, -2.2, 1.5, heldToolMeta.bladeColor, outline, 0.5);
    }
    ctx.restore();
  };

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft two-tier ambient ground shadow
  ctx.fillStyle = "rgba(0,0,0,0.20)";
  ctx.beginPath(); ctx.ellipse(0, 0.7, isPureSide ? 9.2 : isDiag ? 9.8 : 10.6, 4.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath(); ctx.ellipse(0, 0.2, isPureSide ? 5.8 : isDiag ? 6.2 : 6.6, 2.25, 0, 0, Math.PI * 2); ctx.fill();

  ctx.translate(leanX, -bob);
  if (bodyTilt) ctx.rotate(bodyTilt);

  // Flowing back hair layer (style 1 afro volume / style 2 long locks), shifted naturally behind turned head
  const backHairShift = (isPureSide || isDiag) ? -hx * 1.15 : 0;
  if (style === 1) {
    const afroRx = isPureSide ? 9.6 : isDiag ? 10.2 : 10.8;
    circle(headCx + backHairShift, -30.2, afroRx, hairDark, outline, 0.9);
    circle(headCx + backHairShift - 3.9, -33.9, 4.3, hair);
    circle(headCx + backHairShift + 3.9, -33.9, 4.3, hair);
    circle(headCx + backHairShift, -35.8, 4.5, hairLight);
  } else if (style === 2) {
    const longW = isPureSide ? 13.2 : isDiag ? 15.2 : 17.6;
    const longX = headCx + backHairShift - longW / 2;
    rrect(longX + hairSway * 0.5, -31.8, longW, 19.0, 5.6, hairDark, outline, 0.9);
    ctx.fillStyle = hair;
    ctx.fillRect(longX + 1.6 + hairSway * 0.4, -28.5, longW - 3.2, 13.4);
    ctx.fillStyle = hairLight;
    ctx.globalAlpha = 0.25;
    ctx.fillRect(longX + longW * 0.26 + hairSway * 0.4, -26.5, 2.1, 10.0);
    ctx.globalAlpha = 1;
  }

  // Backpack peeking behind torso when facing down / diag-down / pure-side
  if (bpSpec && !isUp) {
    if (isPureSide) {
      const packX = isRight ? bx - 5.2 : bx + torsoW - 2.4;
      drawBackpackBody(packX, -22.2, 7.4, 11.4, false);
    } else if (isDown && isDiag) {
      const packW = 8.4;
      const packX = isRight ? bx - 2.4 : bx + torsoW - packW + 2.4;
      drawBackpackBody(packX, -22.4, packW, 11.0, false);
    } else if (isDown) {
      drawBackpackBody(torsoCx - 8.4, -22.4, 16.8, 10.8, false);
    }
  }

  // Sculpted trousers, knee shading, rolled cuffs & dual-tone boots
  const pantMain = resolvedRole === "dealer"
    ? "#181c24"
    : resolvedRole === "miner"
      ? "#3d424b"
      : resolvedRole === "ranger"
        ? "#2c4637"
        : resolvedRole === "waiter"
          ? "#181a1f"
          : "#2b4269";
  const pantDark = shadeHex(pantMain, -24);
  const bootLeather = resolvedRole === "dealer" ? "#1e1a18" : "#51301c";
  const bootHi = resolvedRole === "dealer" ? "#3c3532" : "#7d4f30";

  const drawLeg = (hipX, strideX, strideY, legW, legH, isFront, legRot = 0) => {
    ctx.save();
    ctx.translate(hipX + legW * 0.5 + strideX, -10.8 + strideY);
    if (legRot) ctx.rotate(legRot);
    const lx = -legW * 0.5;
    const pantCol = isFront ? pantMain : pantDark;
    rrect(lx, 0, legW, legH, 1.55, pantCol, outline, 0.8);
    if (isFront) {
      ctx.fillStyle = "rgba(255,255,255,0.13)";
      ctx.fillRect(lx + 0.8, 1.4, 1.1, Math.max(2, legH - 4.8));
      ctx.fillStyle = "rgba(0,0,0,0.14)";
      ctx.fillRect(lx + 0.45, 4.6, legW - 0.9, 1.0);
    }
    const by = legH - 3.8;
    if (armorMeta && isFront) {
      rrect(lx + 0.25, by - 2.3, legW - 0.5, 2.5, 0.8, armorMeta.bladeColor, outline, 0.55);
    }
    rrect(lx - 0.45, by, legW + 0.9, 4.0, 1.35, bootLeather, outline, 0.8);
    ctx.fillStyle = bootHi;
    ctx.fillRect(lx - 0.05, by + 0.45, legW + 0.1, 1.15);
    ctx.fillStyle = "#16100d";
    ctx.fillRect(lx - 0.25, by + 2.8, legW + 0.5, 1.15);
    ctx.restore();
  };

  if (sitting) {
    const legW = 4.1;
    if (isPureSide) {
      const thighDir = isRight ? 1 : -1;
      const drawSeatedSideLeg = (ox, oy, isFront) => {
        const pantCol = isFront ? pantMain : pantDark;
        const hipX = torsoCx + ox;
        const hipY = -10.5 + oy;
        const kneeX = hipX + thighDir * 4.8;
        // Horizontal thigh extending toward table
        const tx = Math.min(hipX, kneeX) - 1.2;
        rrect(tx, hipY - 0.6, 7.2, 4.0, 1.5, pantCol, outline, 0.75);
        // Vertical shin dropping from knee
        const shinX = kneeX - 1.6;
        rrect(shinX, hipY + 1.2, 3.8, 6.2, 1.3, pantCol, outline, 0.75);
        if (isFront) {
          ctx.fillStyle = "rgba(255,255,255,0.14)";
          ctx.fillRect(tx + 1.2, hipY, 4.4, 1.0);
        }
        // Seated boot resting cleanly forward
        const bootX = thighDir > 0 ? shinX - 0.3 : shinX - 1.4;
        rrect(bootX, hipY + 5.8, 5.4, 3.4, 1.2, bootLeather, outline, 0.75);
        ctx.fillStyle = bootHi;
        ctx.fillRect(bootX + 0.5, hipY + 6.2, 4.2, 1.0);
      };
      drawSeatedSideLeg(-thighDir * 0.6, -0.5, false);
      drawSeatedSideLeg(thighDir * 0.6, 0.35, true);
    } else {
      // Front / back / diagonal tucked seated posture
      const kSpread = isDiag ? 2.4 : 2.8;
      drawLeg(torsoCx - kSpread - legW * 0.5, hx * 0.6, 0.6, legW, 6.8, true, hx * 0.14);
      drawLeg(torsoCx + kSpread - legW * 0.5, hx * 0.6, 0.6, legW, 6.8, true, hx * 0.14);
    }
  } else if (isPureSide) {
    const legW = 4.2;
    const renderSideLeg = (w, hipOffsetX, baseY, isFront) => {
      const sxStride = hx * 2.35 * w;
      const lift = Math.max(0, w) * 1.35;
      const legRot = -hx * w * 0.21;
      drawLeg(torsoCx - legW * 0.5 + hipOffsetX, sxStride, baseY - lift, legW, 10.6, isFront, legRot);
    };
    renderSideLeg(-walkSin, -hx * 0.35, -0.5, false);
    renderSideLeg(walkSin, hx * 0.35, 0.25, true);
  } else if (isDiag) {
    const legW = 4.2;
    const renderDiagLeg = (w, hipOffsetX, baseY, isFront) => {
      const sxStride = hx * 2.15 * w;
      const lift = Math.max(0, w) * 1.45;
      const depthShift = (isDown ? 0.55 : -0.55) * w;
      const syStride = baseY + depthShift - lift;
      const legRot = -hx * w * 0.19;
      drawLeg(torsoCx - legW * 0.5 + hipOffsetX, sxStride, syStride, legW, 10.6, isFront, legRot);
    };
    // Far leg drawn first, near leg second
    renderDiagLeg(-walkSin, -nearSign * 2.05, -0.45, false);
    renderDiagLeg(walkSin, nearSign * 2.05, 0.25, true);
  } else {
    const legW = 4.5;
    const liftL = Math.max(0, swing);
    const liftR = Math.max(0, -swing);
    drawLeg(torsoCx - 5.1, 0, -liftL * 0.45, legW, 10.6 - liftL * 0.55, true, 0);
    drawLeg(torsoCx + 0.6, 0, -liftR * 0.45, legW, 10.6 - liftR * 0.55, true, 0);
  }

  // Arms rotation + hand-grip tracking (synchronizes shoulder, forearm, and held item grip)
  let frontArmRot = 0;
  let backArmRot = 0;
  let armRaiseY = 0;
  let toolAngle = 0;
  let twoHandedGrip = false;
  const sgn = dirSign;
  const diagPitch = isDiag ? (isDown ? 0.22 : -0.22) : 0;

  if (actKind === "plant") {
    const p = Math.sin(actT * Math.PI);
    frontArmRot = (isLeft ? 0.85 : -0.85) * p;
    backArmRot = (isLeft ? 0.55 : -0.55) * p;
    armRaiseY = p * 2.2;
  } else if (actKind === "harvest") {
    const reach = actT < 0.45 ? actT / 0.45 : Math.max(0, 1 - (actT - 0.45) / 0.35);
    const lift = actT >= 0.45 ? Math.sin(((actT - 0.45) / 0.55) * Math.PI) : 0;
    frontArmRot = (isLeft ? 0.75 : -0.75) * reach - lift * 0.4;
    backArmRot = -frontArmRot * 0.6;
    armRaiseY = reach * 2.2 - lift * 4.5;
  } else if (actKind === "mine" || actKind === "chop") {
    twoHandedGrip = true;
    if (actT < 0.36) {
      const u = actT / 0.36;
      const coil = 1 - (1 - u) * (1 - u);
      frontArmRot = -sgn * (0.35 + coil * 1.55);
      toolAngle = -sgn * (0.45 + coil * 1.55);
      armRaiseY = -coil * 3.4;
    } else if (actT < 0.64) {
      const u = (actT - 0.36) / 0.28;
      const slam = u * u * (3 - 2 * u);
      frontArmRot = sgn * (-1.9 + slam * 2.85);
      toolAngle = sgn * (-2.0 + slam * 3.15 + diagPitch);
      armRaiseY = -3.4 + slam * 4.7;
    } else {
      const r = (actT - 0.64) / 0.36;
      const recoil = r < 0.28 ? Math.sin((r / 0.28) * Math.PI) * 0.16 : 0;
      const easeOut = r * (2 - r);
      frontArmRot = sgn * (0.95 * (1 - easeOut) - 0.26 * easeOut) - sgn * recoil;
      toolAngle = sgn * ((1.15 + diagPitch) * (1 - easeOut) + 0.52 * easeOut) - sgn * recoil * 0.9;
      armRaiseY = 1.3 * (1 - easeOut) - 0.4 * easeOut;
    }
  } else if (actKind === "attack") {
    const atkStyle = action?.attackStyle || (heldCategory === "sword" ? "slash" : "jab");
    if (heldCategory === "sword") {
      if (atkStyle === "cleave") {
        twoHandedGrip = true;
        if (actT < 0.30) {
          const u = actT / 0.30;
          const coil = 1 - (1 - u) * (1 - u);
          frontArmRot = -sgn * (0.45 + coil * 1.75);
          toolAngle = -sgn * (0.55 + coil * 1.85);
          armRaiseY = -coil * 4.6;
        } else if (actT < 0.62) {
          const u = (actT - 0.30) / 0.32;
          const slam = u * u * (3 - 2 * u);
          frontArmRot = sgn * (-2.2 + slam * 3.5);
          toolAngle = sgn * (-2.4 + slam * 3.95 + diagPitch);
          armRaiseY = -4.6 + slam * 6.2;
        } else {
          const r = (actT - 0.62) / 0.38;
          const easeOut = r * (2 - r);
          frontArmRot = sgn * (1.3 * (1 - easeOut) - 0.25 * easeOut);
          toolAngle = sgn * ((1.55 + diagPitch) * (1 - easeOut) + 0.5 * easeOut);
          armRaiseY = 1.6 * (1 - easeOut);
        }
      } else if (atkStyle === "thrust") {
        if (actT < 0.22) {
          const u = actT / 0.22;
          frontArmRot = -sgn * u * 0.65;
          toolAngle = sgn * (Math.PI * 0.42);
          backArmRot = sgn * u * 0.45;
          armRaiseY = 0.6;
        } else if (actT < 0.64) {
          const u = (actT - 0.22) / 0.42;
          const jab = Math.sin(u * Math.PI);
          frontArmRot = sgn * (0.75 + jab * 0.55);
          toolAngle = sgn * (Math.PI * 0.48 + diagPitch * 0.5);
          backArmRot = -sgn * jab * 0.65;
          armRaiseY = -0.8 * jab;
        } else {
          const r = (actT - 0.64) / 0.36;
          frontArmRot = sgn * 0.75 * (1 - r);
          toolAngle = sgn * (Math.PI * 0.48 * (1 - r));
          backArmRot = 0;
          armRaiseY = 0;
        }
      } else if (atkStyle === "spin") {
        const spin = actT * Math.PI * 2 * sgn;
        frontArmRot = Math.sin(spin) * 1.45;
        backArmRot = -Math.sin(spin) * 1.1;
        toolAngle = spin + sgn * 0.85;
        armRaiseY = -Math.sin(actT * Math.PI) * 1.8;
      } else {
        if (actT < 0.22) {
          const u = actT / 0.22;
          const ease = 1 - (1 - u) * (1 - u);
          frontArmRot = -sgn * (0.38 + ease * 1.12);
          toolAngle = -sgn * (0.55 + ease * 1.15);
          backArmRot = sgn * ease * 0.4;
          armRaiseY = -ease * 2.2;
        } else if (actT < 0.62) {
          const u = (actT - 0.22) / 0.40;
          const slash = 1 - Math.pow(1 - u, 3);
          frontArmRot = sgn * (-1.5 + slash * 2.65);
          toolAngle = sgn * (-1.7 + slash * 3.05 + diagPitch);
          backArmRot = -sgn * Math.sin(u * Math.PI) * 0.65;
          armRaiseY = -2.2 + slash * 2.8;
        } else {
          const r = (actT - 0.62) / 0.38;
          const easeOut = r * (2 - r);
          frontArmRot = sgn * (1.15 * (1 - easeOut) - 0.32 * easeOut);
          toolAngle = sgn * ((1.35 + diagPitch) * (1 - easeOut) + 0.48 * easeOut);
          backArmRot = -sgn * 0.2 * (1 - easeOut);
          armRaiseY = 0.6 * (1 - easeOut) - 0.5 * easeOut;
        }
      }
    } else {
      // Unarmed punch & brawl combo (jab / uppercut / smash)
      if (atkStyle === "uppercut") {
        if (actT < 0.24) {
          const u = actT / 0.24;
          frontArmRot = sgn * (0.5 + u * 0.55);
          toolAngle = sgn * 0.35;
          backArmRot = -sgn * 0.35;
          armRaiseY = u * 2.4;
        } else if (actT < 0.66) {
          const u = (actT - 0.24) / 0.42;
          const arc = 1 - Math.pow(1 - u, 3);
          frontArmRot = sgn * (1.05 - arc * 3.1);
          toolAngle = -sgn * arc * 1.3;
          backArmRot = sgn * 0.45;
          armRaiseY = 2.4 - arc * 6.8;
        } else {
          const r = (actT - 0.66) / 0.34;
          frontArmRot = -sgn * 2.05 * (1 - r);
          toolAngle = -sgn * 1.3 * (1 - r);
          armRaiseY = -4.4 * (1 - r);
        }
      } else if (atkStyle === "smash") {
        if (actT < 0.32) {
          const u = actT / 0.32;
          frontArmRot = -sgn * (0.4 + u * 1.6);
          backArmRot = sgn * (0.3 + u * 1.5);
          toolAngle = -sgn * u * 1.2;
          armRaiseY = -u * 4.5;
        } else if (actT < 0.64) {
          const u = (actT - 0.32) / 0.32;
          const slam = u * u * (3 - 2 * u);
          frontArmRot = sgn * (-2.0 + slam * 3.1);
          backArmRot = -sgn * (-1.8 + slam * 2.8);
          toolAngle = sgn * slam * 0.9;
          armRaiseY = -4.5 + slam * 6.5;
        } else {
          const r = (actT - 0.64) / 0.36;
          frontArmRot = sgn * 1.1 * (1 - r);
          backArmRot = -sgn * 1.0 * (1 - r);
          armRaiseY = 2.0 * (1 - r);
        }
      } else {
        if (actT < 0.22) {
          const u = actT / 0.22;
          const ease = 1 - (1 - u) * (1 - u);
          frontArmRot = sgn * (0.35 + ease * 0.65);
          toolAngle = sgn * (0.2 + ease * 0.4);
          backArmRot = -sgn * (0.25 + ease * 0.45);
          armRaiseY = -ease * 1.5;
        } else if (actT < 0.62) {
          const u = (actT - 0.22) / 0.40;
          const snap = 1 - Math.pow(1 - u, 3);
          frontArmRot = -sgn * (0.85 + snap * 1.45);
          toolAngle = -sgn * (0.6 + snap * 0.9);
          backArmRot = -sgn * 0.6 + Math.sin(u * Math.PI) * 0.25;
          armRaiseY = -1.5 - snap * 2.5;
        } else {
          const r = (actT - 0.62) / 0.38;
          const easeOut = r * (2 - r);
          frontArmRot = -sgn * (2.3 * (1 - easeOut) - 0.3 * easeOut);
          toolAngle = -sgn * (1.5 * (1 - easeOut) - 0.2 * easeOut);
          backArmRot = -sgn * (0.35 * (1 - easeOut) - 0.1 * easeOut);
          armRaiseY = -4.0 * (1 - easeOut);
        }
      }
    }
  } else if (actKind === "fish") {
    if (actT < 0.18) {
      const u = actT / 0.18;
      const ease = 1 - (1 - u) * (1 - u);
      frontArmRot = -sgn * (0.3 + ease * 0.95);
      toolAngle = -sgn * (0.28 + ease * 0.95);
      armRaiseY = -ease * 2.4;
    } else if (actT < 0.36) {
      const u = (actT - 0.18) / 0.18;
      const snap = 1 - (1 - u) * (1 - u);
      frontArmRot = sgn * (-1.25 + snap * 1.95);
      toolAngle = sgn * (-1.23 + snap * 2.02);
      armRaiseY = -2.4 + snap * 1.4;
    } else {
      const u = (actT - 0.36) / 0.64;
      const tug = Math.sin(u * Math.PI * 5) * 0.08;
      frontArmRot = sgn * (0.7 + tug);
      toolAngle = sgn * (0.79 + tug * 1.25);
      armRaiseY = -1.0 + tug * 1.6;
    }
    backArmRot = moving ? -sgn * 0.2 : sgn * 0.15;
  } else if (actKind === "cook") {
    const stir = Math.sin(actT * Math.PI * 6);
    frontArmRot = -sgn * (0.85 + stir * 0.35);
    backArmRot = sgn * (0.45 - stir * 0.25);
    toolAngle = -sgn * (0.65 + stir * 0.3);
    armRaiseY = -1.6 + Math.abs(stir) * 1.1;
  } else if (actKind === "eat") {
    const bitePos = (actT * 5) % 1;
    const fDir = isLeft ? -1 : 1;
    // Bite cycle: 0..0.32 reach plate, 0.32..0.58 lift bite to mouth, 0.58..1.0 chew/rest
    let liftAngle;
    let raiseDelta;
    if (bitePos < 0.32) {
      const k = Math.sin((bitePos / 0.32) * Math.PI * 0.5);
      liftAngle = 1.45 - k * 0.42; // extend toward table plate
      raiseDelta = -1.2 + k * 0.8;
    } else if (bitePos < 0.58) {
      const k = (bitePos - 0.32) / 0.26;
      const smooth = k * k * (3 - 2 * k);
      liftAngle = 1.03 + smooth * 1.32; // sweep fork up to mouth
      raiseDelta = -0.4 - smooth * 2.8;
    } else {
      const k = (bitePos - 0.58) / 0.42;
      liftAngle = 2.35 - Math.sin(k * Math.PI * 0.5) * 0.9;
      raiseDelta = -3.2 + Math.sin(k * Math.PI * 0.5) * 2.0;
    }
    frontArmRot = -fDir * liftAngle;
    armRaiseY = raiseDelta;
    backArmRot = -fDir * (0.95 + Math.sin(bitePos * Math.PI * 2) * 0.1);
    toolAngle = -fDir * (liftAngle - 0.35);
  } else if (waiterTray) {
    frontArmRot = -(isLeft ? -1 : 1) * 1.35;
    armRaiseY = -2.4;
    backArmRot = moving ? -sgn * 0.2 : 0.1;
  } else if (waiterTool === "cleaning") {
    const fDir = isLeft ? -1 : 1;
    const wipe = Math.sin(phase * 4.5);
    frontArmRot = -fDir * (1.05 + wipe * 0.38);
    armRaiseY = -1.4 + Math.cos(phase * 4.5) * 0.65;
    backArmRot = fDir * 0.18;
  } else if (waiterTool === "notes") {
    const fDir = isLeft ? -1 : 1;
    const scribble = Math.sin(phase * 3.8) * 0.18;
    frontArmRot = -fDir * 1.38;
    armRaiseY = -2.6 + scribble;
    backArmRot = -fDir * (1.05 + scribble);
  } else if (waiterTool === "water") {
    frontArmRot = sgn * 0.18;
    armRaiseY = 2.2;
    backArmRot = moving ? -sgn * 0.3 : 0.1;
  } else if (sitting && !actKind) {
    // Relaxed hands resting near table edge while waiting for meal
    const fDir = isLeft ? -1 : 1;
    frontArmRot = -fDir * 0.85;
    backArmRot = -fDir * 0.72;
    armRaiseY = -0.8 + Math.sin(phase * 0.9) * 0.25;
  } else if (actKind === "wave") {
    const waveOsc = Math.sin(actT * Math.PI * 5);
    frontArmRot = -2.45 + waveOsc * 0.45;
    armRaiseY = -4.2;
  } else if (actKind === "exhausted") {
    frontArmRot = 0.25;
    backArmRot = -0.25;
    armRaiseY = 3.0;
  } else if (actKind === "talk" || actKind === "emote") {
    const g = Math.sin(actT * Math.PI * 4);
    frontArmRot = g * 0.35;
    backArmRot = -g * 0.28;
    armRaiseY = -1.2;
  } else if (heldCategory) {
    // Combat / mining / chopping / fishing ready stance (idle or walking while gripping item)
    const walkSwing = moving ? walkSin * 0.14 : Math.sin(phase * 0.7) * 0.04;
    if (heldCategory === "sword") {
      frontArmRot = -sgn * 0.34 + walkSwing;
      toolAngle = sgn * 0.56 + walkSwing * 0.75 + diagPitch * 0.4;
      backArmRot = moving ? -hx * walkSin * 0.36 : sgn * 0.18;
      armRaiseY = -0.6;
    } else if (heldCategory === "rod") {
      frontArmRot = -sgn * 0.38 + walkSwing * 0.65;
      toolAngle = sgn * 0.62 + walkSwing * 0.5;
      backArmRot = moving ? -hx * walkSin * 0.34 : 0.12;
      armRaiseY = -0.8;
    } else {
      frontArmRot = -sgn * 0.28 + walkSwing;
      toolAngle = sgn * 0.52 + walkSwing * 0.75 + diagPitch * 0.35;
      backArmRot = moving ? -hx * walkSin * 0.36 : sgn * 0.14;
      armRaiseY = -0.5;
    }
  } else if (moving) {
    if (isPureSide) {
      frontArmRot = hx * walkSin * 0.46;
      backArmRot = -hx * walkSin * 0.46;
      armRaiseY = -Math.abs(walkSin) * 0.4;
    } else if (isDiag) {
      frontArmRot = hx * walkSin * 0.44;
      backArmRot = -hx * walkSin * 0.44;
      armRaiseY = -Math.abs(walkSin) * 0.35;
    } else {
      frontArmRot = -walkSin * 0.11;
      backArmRot = walkSin * 0.11;
    }
  }

  const armW = (isDiag || isPureSide) ? 3.4 : 3.6;
  const frontWalkShiftY = (!actKind && !isPureSide && !isDiag && moving) ? -walkSin * 1.4 : 0;
  const backWalkShiftY = (!actKind && !isPureSide && !isDiag && moving) ? walkSin * 1.4 : 0;
  const diagFarArmX = torsoCx - nearSign * (torsoW * 0.5 + 0.25) - armW * 0.5;
  const diagNearArmX = torsoCx + nearSign * (torsoW * 0.5 - 0.35) - armW * 0.5;

  const backAx = isPureSide
    ? torsoCx - armW * 0.5 - hx * 0.5
    : isDiag
      ? diagFarArmX
      : torsoCx - torsoW * 0.5 - 2.3;
  const backYShift = isPureSide ? armRaiseY * 0.5 : backWalkShiftY + armRaiseY;

  const frontAx = isPureSide
    ? torsoCx - armW * 0.5 + hx * 0.75
    : isDiag
      ? diagNearArmX
      : torsoCx + torsoW * 0.5 - 1.3;
  const frontYShift = frontWalkShiftY + armRaiseY;

  const getHandPos = (ax, yShift, rot) => {
    const halfW = armW * 0.5;
    const shX = ax + halfW;
    const shY = -20.8 + yShift;
    const reach = 6.1;
    return {
      shX,
      shY,
      x: shX - Math.sin(rot) * reach,
      y: shY + Math.cos(rot) * reach
    };
  };

  const frontHand = getHandPos(frontAx, frontYShift, frontArmRot);
  if (twoHandedGrip) {
    const backShX = backAx + armW * 0.5;
    const backShY = -20.8 + backYShift;
    const grip2X = frontHand.x + Math.sin(toolAngle) * 3.4;
    const grip2Y = frontHand.y - Math.cos(toolAngle) * 3.4;
    backArmRot = Math.atan2(-(grip2X - backShX), grip2Y - backShY);
  }

  const drawArm = (ax, yShift, rot = 0, armored = false) => {
    const halfW = armW * 0.5;
    ctx.save();
    ctx.translate(ax + halfW, -20.8 + yShift);
    if (rot) ctx.rotate(rot);
    const sleeveCol = armorMeta && armored ? armorMeta.bladeColor : shirtDark;
    rrect(-halfW, -1.1, armW, 6.2, 1.65, sleeveCol, outline, 0.8);
    if (armorMeta) {
      rrect(-halfW - 0.5, -1.9, armW + 1.0, 2.9, 1.4, armorMeta.bladeHi, outline, 0.65);
    } else if (resolvedRole === "dealer") {
      ctx.fillStyle = "#f2f5f7";
      ctx.fillRect(-halfW + 0.3, 3.6, armW - 0.6, 1.2);
    } else {
      ctx.fillStyle = shirtLight;
      ctx.fillRect(-halfW + 0.3, 3.4, armW - 0.6, 1.1);
    }
    circle(0, 6.1, 1.7, skin, outline, 0.75);
    circle(-0.28, 5.7, 0.52, skinLight);
    ctx.restore();
  };

  if (isPureSide) {
    drawArm(backAx, backYShift, backArmRot, false);
  } else if (isDiag) {
    drawArm(backAx, backYShift, backArmRot, false);
  } else {
    drawArm(backAx, backYShift, backArmRot, true);
    drawArm(frontAx, frontYShift, frontArmRot, true);
  }

  // Sculpted Torso / Tunic with shoulder yoke & layered hemline
  rrect(bx, -22.5, torsoW, 13.0, 3.6, shirt, outline, 0.9);

  // Volumetric cylinder torso shading + upper yoke sheen
  ctx.fillStyle = shirtDark;
  ctx.fillRect(bx + (isLeft ? 0.7 : torsoW - 3.1), -21.2, 2.4, 9.6);
  ctx.fillStyle = shirtLight;
  ctx.globalAlpha = 0.30;
  ctx.fillRect(bx + (isLeft ? torsoW * 0.35 : 1.9), -21.4, Math.min(4.6, torsoW * 0.34), 7.6);
  ctx.fillRect(bx + 1.4, -22.1, torsoW - 2.8, 1.5);
  ctx.globalAlpha = 1;

  // NPC Role attire overlays
  if (!armorMeta && resolvedRole) {
    if (resolvedRole === "blacksmith") {
      rrect(bx + 1.6, -20.5, torsoW - 3.2, 10.8, 1.9, "#52301a", outline, 0.65);
      rrect(bx + 2.8, -16.6, torsoW - 5.6, 3.6, 0.9, "#3d2211", outline, 0.45);
      circle(bx + 2.6, -19.4, 0.65, "#f5c518");
      circle(bx + torsoW - 2.6, -19.4, 0.65, "#f5c518");
      ctx.strokeStyle = "#8a5a36";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(bx + 2.2, -22.0); ctx.lineTo(bx + 3.0, -20.0);
      ctx.moveTo(bx + torsoW - 2.2, -22.0); ctx.lineTo(bx + torsoW - 3.0, -20.0);
      ctx.stroke();
    } else if (resolvedRole === "market" || resolvedRole === "merchant") {
      if (!isUp) {
        rrect(bx + 0.8, -22.0, torsoW * 0.32, 10.4, 1.3, "#7a1f2f", outline, 0.5);
        rrect(bx + torsoW - 0.8 - torsoW * 0.32, -22.0, torsoW * 0.32, 10.4, 1.3, "#7a1f2f", outline, 0.5);
        circle(chestCx, -17.8, 0.9, "#f5c518");
        circle(chestCx, -14.8, 0.9, "#f5c518");
      }
    } else if (resolvedRole === "dealer") {
      if (!isUp) {
        ctx.fillStyle = "#f2f5f7";
        ctx.beginPath();
        ctx.moveTo(chestCx - 2.5, -22.2);
        ctx.lineTo(chestCx, -15.6);
        ctx.lineTo(chestCx + 2.5, -22.2);
        ctx.closePath();
        ctx.fill();
        rrect(chestCx - 1.9, -21.6, 3.8, 1.65, 0.6, "#cc092f", outline, 0.45);
        ctx.fillStyle = "#f5c518";
        ctx.fillRect(bx + torsoW * 0.64, -18.2, 2.1, 1.1);
      }
    } else if (resolvedRole === "miner") {
      ctx.fillStyle = "#b88a44";
      ctx.fillRect(bx + 2.1, -22.2, 1.75, 10.8);
      ctx.fillRect(bx + torsoW - 3.85, -22.2, 1.75, 10.8);
      circle(bx + 3.0, -13.6, 0.68, "#f5c518");
      circle(bx + torsoW - 3.0, -13.6, 0.68, "#f5c518");
    } else if (resolvedRole === "post" || resolvedRole === "gov") {
      if (!isUp) {
        rrect(bx + 1.4, -21.6, torsoW - 2.8, 9.8, 1.6, "#243b5e", outline, 0.55);
        circle(chestCx + 2.2, -18.5, 1.1, "#f5c518");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(chestCx - 0.45, -21.5, 0.9, 6.2);
      }
    } else if (resolvedRole === "ranger") {
      ctx.strokeStyle = "#5c3b1e";
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(bx + 1.2, -21.8);
      ctx.lineTo(bx + torsoW - 1.2, -12.2);
      ctx.stroke();
      rrect(chestCx - 2.1, -22.4, 4.2, 1.8, 0.7, "#824b26", outline, 0.45);
    } else if (resolvedRole === "waiter") {
      if (!isUp) {
        // Black bow tie and vest buttons
        rrect(chestCx - 2.2, -21.8, 4.4, 2.1, 0.6, "#1a1210", outline, 0.5);
        circle(chestCx, -20.8, 0.7, "#8b0000");
        circle(chestCx, -17.5, 0.65, "#1a1210");
        circle(chestCx, -14.5, 0.65, "#1a1210");
      }
    }
  }

  // Visible Equipped Chest Armor OR Crisp Tunic Placket + Collar
  if (armorMeta) {
    rrect(bx + 0.4, -22.3, torsoW - 0.8, 11.0, 2.8, armorMeta.bladeColor, outline, 0.8);
    ctx.fillStyle = armorMeta.bladeHi;
    ctx.globalAlpha = 0.52;
    ctx.fillRect(bx + 2.1, -21.3, torsoW - 4.2, 2.3);
    ctx.globalAlpha = 1;
    if (!isUp) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.moveTo(chestCx, -21.3); ctx.lineTo(chestCx, -13.0);
      ctx.moveTo(bx + 2.2, -20.2); ctx.lineTo(chestCx, -17.8); ctx.lineTo(bx + torsoW - 2.2, -20.2);
      ctx.stroke();
      circle(chestCx, -17.5, 1.75, armorMeta.tier === "diamond" ? "#00e5ff" : "#fff7b2", outline, 0.55);
      circle(chestCx - 0.42, -18.0, 0.52, "#ffffff");
    }
  } else if (!isUp && resolvedRole !== "dealer") {
    ctx.fillStyle = "rgba(255,255,255,0.40)";
    ctx.beginPath();
    ctx.moveTo(chestCx - 3.0, -22.3);
    ctx.lineTo(chestCx, -19.0);
    ctx.lineTo(chestCx + 3.0, -22.3);
    ctx.closePath();
    ctx.fill();
    if (!resolvedRole) {
      ctx.fillStyle = shirtDark;
      ctx.fillRect(chestCx - 0.45, -19.0, 0.9, 6.2);
      circle(chestCx, -16.8, 0.45, "rgba(255,255,255,0.65)");
      circle(chestCx, -14.4, 0.45, "rgba(255,255,255,0.65)");
    }
  }

  // Visible Backpack Shoulder Straps from front / 3-4 front / side
  if (bpSpec && !isUp) {
    ctx.strokeStyle = bpSpec.strapColor;
    ctx.lineWidth = 2.0;
    if (isPureSide) {
      const strapX = isRight ? bx + 1.8 : bx + torsoW - 1.8;
      ctx.beginPath();
      ctx.moveTo(strapX, -22.0);
      ctx.quadraticCurveTo(strapX + hx * 2.2, -17.0, strapX, -12.0);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(bx + 2.4, -22.1); ctx.lineTo(bx + 2.8, -12.1);
      ctx.moveTo(bx + torsoW - 2.4, -22.1); ctx.lineTo(bx + torsoW - 2.8, -12.1);
      ctx.stroke();
      ctx.fillStyle = bpSpec.trimColor;
      ctx.fillRect(bx + 1.8, -16.8, 1.9, 1.35);
      ctx.fillRect(bx + torsoW - 3.7, -16.8, 1.9, 1.35);
    }
  }

  // Leather belt, brass buckle & subtle tunic hem fold
  rrect(bx + 0.15, -12.0, torsoW - 0.3, 2.35, 0.85, "#3e2716", outline, 0.65);
  if (!isUp) {
    rrect(chestCx - 1.6, -12.15, 3.2, 2.5, 0.65, "#f5c518", "#5c3b09", 0.55);
    ctx.fillStyle = "#5c3b09";
    ctx.fillRect(chestCx - 0.45, -11.4, 0.9, 1.0);
  }

  if (!isUp) {
    drawSwordOnHip();
    drawUtilityToolAtBelt();
  }

  if (bpSpec && isUp) {
    const packW = isDiag ? 10.2 : 12.6;
    const packX = torsoCx - packW / 2 - hx * 1.4;
    drawBackpackBody(packX, -22.3, packW, 12.2, true);
  }

  if (isUp) {
    drawSwordOnHip();
    drawUtilityToolAtBelt();
  }

  // Near-camera arm rendered cleanly over torso in side and all 4 diagonal views
  if (isPureSide || isDiag) {
    drawArm(frontAx, frontYShift, frontArmRot, true);
  }

  // Neck + under-chin shadow
  rrect(neckCx - 2.0, -24.1, 4.0, 2.8, 1, skinDark);

  // Ears with inner lobe shading (3/4 & side only draw the trailing/back-side ear!)
  if (isDiag && !isUp) {
    const earX = headCx - dirSign * (headRx - 0.25);
    circle(earX, -27.2, 1.95, skinDark, outline, 0.7);
    circle(earX + dirSign * 0.15, -27.2, 0.88, skinMidShadow);
  } else if (!isPureSide && !isDiag) {
    circle(headCx - 7.35, -27.2, 2.0, skinDark, outline, 0.7);
    circle(headCx - 7.2, -27.2, 0.9, skinMidShadow);
    circle(headCx + 7.35, -27.2, 2.0, skinDark, outline, 0.7);
    circle(headCx + 7.2, -27.2, 0.9, skinMidShadow);
  } else if (isDiag && isUp) {
    // Trailing ear peek on 3/4 back view
    const earX = headCx - dirSign * (headRx - 0.35);
    circle(earX, -27.2, 1.85, skinDark, outline, 0.7);
  }

  // Sculpted RPG Head silhouette (progressively narrows in 3/4 & side profile)
  ctx.fillStyle = skin;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.ellipse(headCx, -28.2, headRx, headRy, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Warm forehead highlight
  ctx.fillStyle = skinLight;
  ctx.globalAlpha = 0.28;
  ctx.beginPath(); ctx.ellipse(headCx - 1.2 + hx * 0.8, -31.1, 3.9, 2.15, -0.2, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;

  if (isPureSide) {
    circle(headCx - dirSign * 2.2, -27.2, 1.85, skinDark, outline, 0.65);
    circle(headCx - dirSign * 2.0, -27.2, 0.82, skinMidShadow);
  }

  // Hair / Cap / Headwear
  if (isUp) {
    if (style !== 3) {
      ctx.fillStyle = hair;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(headCx, -28.8, headRx + 0.7, 8.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = hairDark;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(headCx - hx * 1.1, -24.5, 4.9, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      ctx.strokeStyle = hairLight;
      ctx.lineWidth = 1.05;
      ctx.beginPath(); ctx.arc(headCx - hx * 0.8, -29.8, 5.2, Math.PI * 1.18, Math.PI * 1.82); ctx.stroke();
    } else {
      // Rear/3-4 cap dome with forward brim peek on diagonals
      if (isDiag) {
        const visorX = isRight ? headCx + 2.0 : headCx - 8.6;
        rrect(visorX, -30.5, 6.6, 2.35, 1.0, shirtDark, outline, 0.75);
      }
      ctx.fillStyle = shirt;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(headCx, -28.8, headRx + 0.75, 8.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      rrect(headCx - hx * 1.8 - 2.2, -23.6, 4.4, 1.85, 0.8, "#f5c518", "#5c3b09", 0.45);
    }
  } else {
    // Facial features for front, diagonal-down, and pure side views
    if (isDown) {
      const lookShift = hx * 2.25;
      const nearCheekX = headCx + lookShift - dirSign * 3.85;
      const farCheekX = headCx + lookShift + dirSign * (isDiag ? 3.05 : 4.1);
      ctx.fillStyle = emoKey === "love" ? "rgba(244,114,182,0.46)" : "rgba(232,102,94,0.28)";
      ctx.beginPath(); ctx.ellipse(nearCheekX, -25.3, 1.75, 0.98, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(farCheekX, -25.3, isDiag ? 1.4 : 1.75, 0.95, 0, 0, Math.PI * 2); ctx.fill();

      const resolvedEyeStyle = eyeStyle
        || (emoKey === "happy" || emoKey === "love" || emoKey === "chatty" ? "happy"
        : emoKey === "chill" ? "chill"
        : emoKey === "excited" || emoKey === "coins" ? "sparkle"
        : emoKey === "craft" || emoKey === "alert" ? "focused"
        : "default");

      const leftEx = headCx + lookShift - (isDiag && isLeft ? 1.95 : 2.65);
      const rightEx = headCx + lookShift + (isDiag && isRight ? 1.95 : 2.65);
      const eyesSpec = [
        { ex: leftEx, rx: isDiag && isLeft ? 1.18 : 1.45, far: isDiag && isLeft },
        { ex: rightEx, rx: isDiag && isRight ? 1.18 : 1.45, far: isDiag && isRight }
      ];

      if (resolvedEyeStyle === "happy") {
        ctx.strokeStyle = "#1c1614";
        ctx.lineWidth = 1.2;
        for (const eye of eyesSpec) {
          ctx.beginPath();
          ctx.arc(eye.ex, -26.7, eye.far ? 1.3 : 1.5, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
        }
      } else if (resolvedEyeStyle === "chill") {
        ctx.strokeStyle = "#1c1614";
        ctx.lineWidth = 1.1;
        for (const eye of eyesSpec) {
          ctx.beginPath();
          ctx.arc(eye.ex, -27.5, eye.far ? 1.25 : 1.45, Math.PI * 0.12, Math.PI * 0.88);
          ctx.stroke();
        }
      } else {
        for (const eye of eyesSpec) {
          const ex = eye.ex;
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.ellipse(ex, -27.3, eye.rx, resolvedEyeStyle === "wide" ? 2.0 : 1.78, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#1a1412";
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.arc(ex, -27.3, eye.rx + 0.05, Math.PI * 1.08, Math.PI * 1.92);
          ctx.stroke();
          circle(ex + hx * 0.35, -27.2, eye.far ? 0.96 : 1.08, "#181822");
          circle(ex - 0.3 + hx * 0.25, -27.78, resolvedEyeStyle === "sparkle" ? 0.56 : 0.4, resolvedEyeStyle === "sparkle" ? "#ffe066" : "#ffffff");
          circle(ex + 0.32 + hx * 0.25, -26.65, 0.23, "rgba(255,255,255,0.7)");
        }
      }

      // Expressive eyebrows
      ctx.strokeStyle = hairDark;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (resolvedEyeStyle === "focused") {
        ctx.moveTo(leftEx - 1.25, -30.0); ctx.lineTo(leftEx + 1.1, -29.25);
        ctx.moveTo(rightEx - 1.1, -29.25); ctx.lineTo(rightEx + 1.25, -30.0);
      } else if (resolvedEyeStyle === "happy" || resolvedEyeStyle === "sparkle") {
        ctx.moveTo(leftEx - 1.25, -30.15); ctx.lineTo(leftEx + 1.1, -30.45);
        ctx.moveTo(rightEx - 1.1, -30.45); ctx.lineTo(rightEx + 1.25, -30.15);
      } else {
        ctx.moveTo(leftEx - 1.25, -29.55); ctx.lineTo(leftEx + 1.1, -29.75);
        ctx.moveTo(rightEx - 1.1, -29.75); ctx.lineTo(rightEx + 1.25, -29.55);
      }
      ctx.stroke();

      // Subtle 3/4 nose contour
      circle(headCx + lookShift * 1.16, -26.0, 0.52, skinDark);

      // Friendly smile / grin
      const mouthX = headCx + lookShift * 0.92;
      const mouthR = isDiag ? 1.55 : 1.8;
      ctx.strokeStyle = "rgba(45,20,16,0.78)";
      ctx.lineWidth = 0.9;
      if (emoKey === "excited" || emoKey === "coins" || emoKey === "chatty") {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(mouthX, -24.9, mouthR + 0.25, 0.08 * Math.PI, 0.92 * Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (emoKey === "craft" || emoKey === "alert") {
        ctx.beginPath();
        ctx.moveTo(mouthX - 1.3, -24.5);
        ctx.quadraticCurveTo(mouthX + 0.35, -24.1, mouthX + 1.5, -24.9);
        ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(mouthX, -24.9, mouthR, 0.18 * Math.PI, 0.82 * Math.PI); ctx.stroke();
      }
    } else if (isPureSide) {
      const ex = headCx + dirSign * 3.35;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.ellipse(ex, -27.3, 1.22, 1.68, 0, 0, Math.PI * 2); ctx.fill();
      circle(ex + dirSign * 0.25, -27.2, 0.96, "#181822");
      circle(ex + (isLeft ? -0.45 : 0.05), -27.75, emoKey === "excited" || emoKey === "coins" ? 0.5 : 0.38, emoKey === "excited" || emoKey === "coins" ? "#ffe066" : "#ffffff");
      circle(headCx + dirSign * 6.8, -25.8, 0.72, skin);
    }

    // Front hair / sculpted bangs / cap
    if (style === 3) {
      ctx.fillStyle = hair;
      if (!isRight || (!isPureSide && !isDiag)) ctx.fillRect(headCx - headRx + 1.0, -30.6, 2.2, 3.2);
      if (!isLeft || (!isPureSide && !isDiag)) ctx.fillRect(headCx + headRx - 3.2, -30.6, 2.2, 3.2);
      ctx.fillStyle = shirt;
      ctx.beginPath();
      ctx.ellipse(headCx, -29.4, headRx + 0.65, 8.0, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = outline; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.strokeStyle = shirtDark;
      ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(headCx + hx * 1.1, -37.2); ctx.lineTo(headCx + hx * 1.1, -30.5); ctx.stroke();
      circle(headCx + hx * 1.5, -33.3, 1.5, "#f5c518", "#5c3b09", 0.5);
      // Forward-pointing visor brim without sticking out behind neck
      if (isPureSide || isDiag) {
        const brimW = isPureSide ? 13.8 : 15.6;
        const brimX = isRight ? headCx - headRx + 1.1 : headCx + headRx - 1.1 - brimW;
        rrect(brimX, -30.5, brimW, 2.6, 1.25, shirtDark, outline, 0.8);
      } else {
        rrect(headCx - 8.9, -30.5, 17.8, 2.65, 1.25, shirtDark, outline, 0.8);
      }
    } else {
      // Temple locks only on the trailing side in diagonal/side views so the forward cheek stays clear
      if (style === 0 || style === 2) {
        ctx.fillStyle = hairDark;
        if (isPureSide) {
          const lockX = isRight ? headCx - headRx + 0.6 : headCx + headRx - 2.6;
          rrect(lockX, -30.2, 2.0, style === 2 ? 7.2 : 3.8, 0.9, hairDark);
        } else if (isDiag) {
          const lockX = isRight ? headCx - headRx - 0.1 : headCx + headRx - 1.9;
          rrect(lockX, -30.2, 2.0, style === 2 ? 7.2 : 3.8, 0.9, hairDark);
        } else {
          rrect(headCx - 7.7, -30.2, 2.0, style === 2 ? 7.2 : 3.8, 0.9, hairDark);
          rrect(headCx + 5.7, -30.2, 2.0, style === 2 ? 7.2 : 3.8, 0.9, hairDark);
        }
      }

      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.ellipse(headCx, -29.0, headRx + 0.6, 8.2, 0, Math.PI * 0.95, Math.PI * 2.05);
      ctx.lineTo(headCx + headRx - 1.2, -29.0);
      ctx.quadraticCurveTo(headCx + 2.5 + hx, -32.2, headCx + hx * 0.6, -29.1);
      ctx.quadraticCurveTo(headCx - 2.5 + hx, -32.2, headCx - headRx + 1.2, -29.0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = outline; ctx.lineWidth = 0.85; ctx.stroke();

      ctx.strokeStyle = hairLight;
      ctx.lineWidth = 1.1;
      ctx.globalAlpha = 0.58;
      ctx.beginPath();
      ctx.arc(headCx - 0.4, -30.3, 4.9, Math.PI * 1.16, Math.PI * 1.74);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // NPC Miner hard-hat with glowing brass headlamp
  if (resolvedRole === "miner") {
    ctx.fillStyle = "#f5c518";
    ctx.beginPath(); ctx.ellipse(headCx, -30.3, headRx + 0.95, 8.4, 0, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = outline; ctx.lineWidth = 0.9; ctx.stroke();
    if (isPureSide || isDiag) {
      const brimW = isPureSide ? 14.8 : 16.4;
      const brimX = isRight ? headCx - headRx + 0.4 : headCx + headRx - 0.4 - brimW;
      rrect(brimX, -30.9, brimW, 2.35, 1.0, "#d49f08", outline, 0.75);
    } else {
      rrect(headCx - 9.3, -30.9, 18.6, 2.35, 1.0, "#d49f08", outline, 0.75);
    }
    if (!isUp) {
      circle(headCx + hx * 2.5, -33.8, 2.05, "#fff8b8", "#755200", 0.7);
    }
  }

  // Chef puffy white toque hat
  if (resolvedRole === "chef") {
    rrect(headCx - 7.6, -34.0, 15.2, 4.2, 1.5, "#eef4f8", outline, 0.8);
    circle(headCx - 3.6, -37.2, 4.3, "#ffffff", outline, 0.8);
    circle(headCx + 3.6, -37.2, 4.3, "#ffffff", outline, 0.8);
    circle(headCx, -38.8, 4.9, "#ffffff", outline, 0.8);
    circle(headCx, -38.4, 3.8, "#ffffff");
  }

  // Hand-gripped weapon / tool / rod rendering (handle anchored directly inside frontHand)
  const drawGripFist = (lx, ly, r = 1.9) => {
    circle(lx, ly, r, skin, outline, 0.75);
    circle(lx - 0.32 * sgn, ly - 0.32, r * 0.38, skinLight);
    ctx.strokeStyle = skinDark;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(lx - r * 0.42, ly - 0.48); ctx.lineTo(lx + r * 0.42, ly - 0.48);
    ctx.moveTo(lx - r * 0.42, ly + 0.52); ctx.lineTo(lx + r * 0.42, ly + 0.52);
    ctx.stroke();
  };

  if (heldCategory === "pickaxe" || heldCategory === "axe") {
    const headCol = activeItemSpec?.bladeColor || (heldCategory === "axe" ? "#b8c4cc" : "#aebbc4");
    const headHi = activeItemSpec?.bladeHi || "#ffffff";
    const isMine = heldCategory === "pickaxe";

    if (actKind && actT >= 0.34 && actT <= 0.68) {
      const arcAlpha = Math.sin(((actT - 0.34) / 0.34) * Math.PI) * 0.76;
      ctx.save();
      ctx.globalAlpha = arcAlpha;
      ctx.strokeStyle = isMine ? "#fff5b8" : "#d9ffd1";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      if (isLeft) ctx.arc(frontHand.x, frontHand.y, 18.5, Math.PI * 0.84, Math.PI * 1.48);
      else ctx.arc(frontHand.x, frontHand.y, 18.5, -Math.PI * 0.48, Math.PI * 0.16);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = headHi;
      ctx.beginPath();
      if (isLeft) ctx.arc(frontHand.x, frontHand.y, 15.5, Math.PI * 0.9, Math.PI * 1.42);
      else ctx.arc(frontHand.x, frontHand.y, 15.5, -Math.PI * 0.42, Math.PI * 0.1);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(frontHand.x, frontHand.y);
    ctx.rotate(toolAngle);
    // Butt cap & full shaft centered through the hands at y = 0 and y = -3.4
    rrect(-1.45, 1.9, 2.9, 1.5, 0.7, "#4d2b12", outline, 0.6);
    rrect(-1.25, -16.8, 2.5, 19.2, 1.0, "#7c4a21", outline, 0.7);
    rrect(-1.4, -4.6, 2.8, 6.2, 0.85, "#422714", outline, 0.55);

    if (isMine) {
      // Twin-faceted pickaxe head + edge gleam
      ctx.fillStyle = headCol;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-8.5 * sgn, -13.4);
      ctx.quadraticCurveTo(0, -19.2, 10.2 * sgn, -11.6);
      ctx.lineTo(8.0 * sgn, -9.8);
      ctx.quadraticCurveTo(0, -15.0, -6.5 * sgn, -11.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      rrect(-1.6, -16.4, 3.2, 3.2, 0.8, "#5a3c24", outline, 0.55);
      ctx.fillStyle = headHi;
      ctx.beginPath();
      ctx.arc(8.6 * sgn, -11.5, 1.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Heavy bearded axe head + rear hammer poll + razor edge
      rrect(-3.0 * sgn - (sgn > 0 ? 0 : -1.2), -15.4, 2.4, 3.6, 0.7, headCol, outline, 0.65);
      ctx.fillStyle = headCol;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-1.1 * sgn, -16.2);
      ctx.lineTo(8.2 * sgn, -18.4);
      ctx.quadraticCurveTo(10.6 * sgn, -13.6, 7.4 * sgn, -8.4);
      ctx.lineTo(-1.1 * sgn, -11.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = headHi;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(7.4 * sgn, -17.6);
      ctx.quadraticCurveTo(9.5 * sgn, -13.6, 6.9 * sgn, -9.2);
      ctx.stroke();
    }

    // Gripping hands wrapped directly over the shaft!
    if (twoHandedGrip) drawGripFist(0, -3.4, 1.65);
    drawGripFist(0, 0, 1.9);
    ctx.restore();
  } else if (heldCategory === "sword") {
    const bladeCol = activeItemSpec?.bladeColor || "#c5d1db";
    const bladeHi = activeItemSpec?.bladeHi || "#ffffff";

    if (actKind === "attack" && actT >= 0.20 && actT <= 0.68) {
      const atkStyle = action?.attackStyle || "slash";
      const slashAlpha = Math.sin(((actT - 0.20) / 0.48) * Math.PI);
      ctx.save();
      ctx.globalAlpha = slashAlpha * 0.84;
      ctx.strokeStyle = bladeHi;
      ctx.lineWidth = atkStyle === "cleave" ? 3.8 : 2.9;
      ctx.beginPath();
      if (atkStyle === "spin") {
        ctx.arc(0, -10, 23.5, 0, Math.PI * 1.85);
      } else if (atkStyle === "thrust") {
        ctx.arc(frontHand.x + 8 * dirSign, frontHand.y, 14, -Math.PI * 0.35, Math.PI * 0.35);
      } else if (atkStyle === "cleave") {
        if (isLeft) ctx.arc(frontHand.x, frontHand.y - 4, 24, Math.PI * 0.55, Math.PI * 1.65);
        else ctx.arc(frontHand.x, frontHand.y - 4, 24, -Math.PI * 0.65, Math.PI * 0.45);
      } else if (isLeft) {
        ctx.arc(frontHand.x, frontHand.y, 20.5, Math.PI * 0.72, Math.PI * 1.48);
      } else {
        ctx.arc(frontHand.x, frontHand.y, 20.5, -Math.PI * 0.48, Math.PI * 0.28);
      }
      ctx.stroke();

      ctx.globalAlpha = slashAlpha * 0.5;
      ctx.strokeStyle = bladeCol;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      if (atkStyle === "spin") {
        ctx.arc(0, -10, 19.5, 0.3, Math.PI * 1.75);
      } else if (atkStyle === "thrust") {
        ctx.moveTo(frontHand.x, frontHand.y);
        ctx.lineTo(frontHand.x + 24 * dirSign, frontHand.y - 2);
      } else if (isLeft) {
        ctx.arc(frontHand.x, frontHand.y, 17.5, Math.PI * 0.78, Math.PI * 1.42);
      } else {
        ctx.arc(frontHand.x, frontHand.y, 17.5, -Math.PI * 0.42, Math.PI * 0.22);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(frontHand.x, frontHand.y);
    ctx.rotate(toolAngle);
    // Pommel, wrapped grip centered at (0, 0), ornate crossguard, beveled RPG blade
    rrect(-1.15, -3.4, 2.3, 6.2, 0.8, "#5c3a21", outline, 0.65);
    circle(0, 3.3, 1.4, bladeHi, outline, 0.6);
    rrect(-3.8, -4.6, 7.6, 2.1, 0.75, "#f5c518", outline, 0.65);
    ctx.fillStyle = bladeCol;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-1.95, -4.6);
    ctx.lineTo(-1.5, -19.2);
    ctx.lineTo(0, -23.4);
    ctx.lineTo(1.5, -19.2);
    ctx.lineTo(1.95, -4.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = bladeHi;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(0, -5.8);
    ctx.lineTo(0, -20.5);
    ctx.stroke();
    // Gripping fingers & thumb knuckle over leather hilt
    drawGripFist(0, 0, 1.9);
    ctx.restore();
  } else if (actKind === "attack" && heldCategory === "unarmed") {
    if (actT >= 0.18 && actT <= 0.68) {
      const atkStyle = action?.attackStyle || "jab";
      const punchAlpha = Math.sin(((actT - 0.18) / 0.50) * Math.PI);
      ctx.save();
      ctx.globalAlpha = punchAlpha * 0.9;
      ctx.strokeStyle = atkStyle === "smash" ? "#fca5a5" : "#ffe599";
      ctx.lineWidth = atkStyle === "smash" ? 3.2 : 2.4;
      ctx.beginPath();
      const punchReach = atkStyle === "uppercut" ? 6 * dirSign : 8 * dirSign;
      const punchY = atkStyle === "uppercut" ? frontHand.y - 7 : atkStyle === "smash" ? frontHand.y + 4 : frontHand.y;
      ctx.arc(frontHand.x + punchReach, punchY, (atkStyle === "smash" ? 12 : 8.5) + (1 - punchAlpha) * 4.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      if (atkStyle === "uppercut") {
        ctx.moveTo(frontHand.x, frontHand.y + 6);
        ctx.lineTo(frontHand.x + 6 * dirSign, frontHand.y - 12);
        ctx.moveTo(frontHand.x + 4 * dirSign, frontHand.y + 4);
        ctx.lineTo(frontHand.x + 10 * dirSign, frontHand.y - 10);
      } else {
        ctx.moveTo(frontHand.x - 3 * dirSign, frontHand.y - 4);
        ctx.lineTo(frontHand.x + 13 * dirSign, frontHand.y - 2);
        ctx.moveTo(frontHand.x - 3 * dirSign, frontHand.y + 4);
        ctx.lineTo(frontHand.x + 13 * dirSign, frontHand.y + 2);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(frontHand.x, frontHand.y);
    ctx.rotate(toolAngle);
    drawGripFist(0, 0, 2.6);
    circle(dirSign * 1.8, -0.6, 1.1, "#ffffff", null, 0);
    ctx.restore();
  } else if (actKind === "eat") {
    const bitePos = (actT * 5) % 1;
    const fDir = isLeft ? -1 : 1;
    const backHand = getHandPos(backAx, backYShift, backArmRot);
    // Subtle knife held in back hand near table
    ctx.save();
    ctx.translate(backHand.x, backHand.y);
    ctx.rotate(-fDir * 0.75);
    rrect(-0.5, -5.2, 1.0, 5.2, 0.35, "#cfd8dc", outline, 0.45);
    drawGripFist(0, 0, 1.5);
    ctx.restore();

    // Main fork with 3 tines + delicious morsel lifted to mouth during scoop/lift beat
    ctx.save();
    ctx.translate(frontHand.x, frontHand.y);
    ctx.rotate(toolAngle);
    rrect(-0.55, -7.2, 1.1, 7.2, 0.35, "#b0bec5", outline, 0.45);
    rrect(-1.4, -9.5, 2.8, 2.4, 0.5, "#eceff1", outline, 0.45);
    ctx.fillStyle = "#455a64";
    ctx.fillRect(-0.8, -9.4, 0.45, 1.3);
    ctx.fillRect(0.35, -9.4, 0.45, 1.3);
    if (bitePos >= 0.22 && bitePos <= 0.62) {
      circle(0, -9.9, 1.8, "#f5b041", "#935116", 0.5);
      circle(-0.4, -10.3, 0.6, "#fdebd0");
    }
    drawGripFist(0, 0, 1.8);
    ctx.restore();
  } else if (heldCategory === "rod") {
    const rodCol = activeItemSpec?.bladeColor || "#9c6b3f";
    const rodHi = activeItemSpec?.bladeHi || "#e6c89c";
    const rodLen = 25.0;
    const flexAmt = actKind === "fish"
      ? (actT < 0.18
        ? -sgn * 2.2 * (actT / 0.18)
        : actT < 0.36
          ? sgn * 3.0 * ((actT - 0.18) / 0.18)
          : sgn * (4.4 + Math.sin(((actT - 0.36) / 0.64) * Math.PI * 5) * 1.4))
      : sgn * 1.6;
    const tipLocalX = flexAmt;
    const tipLocalY = -rodLen;

    const cosA = Math.cos(toolAngle);
    const sinA = Math.sin(toolAngle);
    const tipX = frontHand.x + tipLocalX * cosA - tipLocalY * sinA;
    const tipY = frontHand.y + tipLocalX * sinA + tipLocalY * cosA;

    ctx.save();
    ctx.translate(frontHand.x, frontHand.y);
    ctx.rotate(toolAngle);
    // Cork rod grip centered at (0, 0) + butt cap + reel spool
    rrect(-1.45, -2.6, 2.9, 5.5, 1.0, "#cfa36b", outline, 0.65);
    rrect(-1.55, 2.5, 3.1, 1.2, 0.5, "#3e2716", outline, 0.55);
    circle(1.95 * sgn, -3.7, 1.65, "#cfd8dc", outline, 0.6);
    circle(1.95 * sgn, -3.7, 0.68, "#f5c518");

    // Tapered flexible rod blank curving toward tipLocal
    ctx.strokeStyle = outline;
    ctx.lineWidth = 3.0;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(0, -2.5);
    ctx.quadraticCurveTo(flexAmt * 0.25, -rodLen * 0.55, tipLocalX, tipLocalY);
    ctx.stroke();

    ctx.strokeStyle = rodCol;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(0, -2.5);
    ctx.quadraticCurveTo(flexAmt * 0.25, -rodLen * 0.55, tipLocalX, tipLocalY);
    ctx.stroke();

    ctx.strokeStyle = rodHi;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(0, -3.5);
    ctx.quadraticCurveTo(flexAmt * 0.25, -rodLen * 0.55, tipLocalX, tipLocalY);
    ctx.stroke();

    // Guide eyelets & glowing tip eyelet
    circle(flexAmt * 0.14, -10.5, 0.75, "#eceff1", outline, 0.45);
    circle(flexAmt * 0.42, -17.5, 0.65, "#eceff1", outline, 0.45);
    circle(tipLocalX, tipLocalY, 0.95, "#fff59d", outline, 0.45);

    // Gripping hand over the cork handle
    drawGripFist(0, 0, 1.9);
    ctx.restore();

    // Fishing line + red/white bobber + concentric water ripples
    if (actKind === "fish") {
      if (actT >= 0.22) {
        const castSpread = actT < 0.36 ? (actT - 0.22) / 0.14 : 1;
        const biteDip = actT >= 0.36 ? Math.sin(((actT - 0.36) / 0.64) * Math.PI * 5) * 1.6 : 0;
        const lineDx = (isLeft ? -14 : isRight ? 14 : (isUp ? 0 : 7)) * castSpread;
        const lineDy = (isUp ? -11 : 13) * castSpread;
        const bobX = tipX + lineDx;
        const bobY = frontHand.y + lineDy + biteDip;

        ctx.save();
        ctx.strokeStyle = "rgba(225, 245, 254, 0.9)";
        ctx.lineWidth = 0.95;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.quadraticCurveTo((tipX + bobX) * 0.5, (tipY + bobY) * 0.5 + 4, bobX, bobY);
        ctx.stroke();

        // Water ripples when float hits surface
        if (actT >= 0.34) {
          const rProg = ((actT - 0.34) * 2.2) % 1;
          ctx.strokeStyle = `rgba(179, 229, 252, ${(1 - rProg) * 0.8})`;
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.ellipse(bobX, bobY + 1.2, 2.5 + rProg * 7.5, 1.1 + rProg * 3.2, 0, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Red-and-white cork bobber float
        circle(bobX, bobY, 2.2, "#ffffff", outline, 0.65);
        ctx.fillStyle = "#ff5252";
        ctx.beginPath();
        ctx.arc(bobX, bobY, 2.0, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      // Idle carried rod: gentle hanging line + red bobber
      const restBobX = tipX + sgn * 1.5;
      const restBobY = tipY + 11.5;
      ctx.save();
      ctx.strokeStyle = "rgba(225, 245, 254, 0.78)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(restBobX, restBobY);
      ctx.stroke();
      circle(restBobX, restBobY, 1.75, "#ff5252", "#ffffff", 0.6);
      ctx.restore();
    }
  } else if (actKind === "plant" && actT < 0.75) {
    const pSgn = isLeft ? -1 : isRight ? 1 : 0.4;
    const drop = Math.sin((actT / 0.75) * Math.PI);
    const hxPos = torsoCx + pSgn * (5 + drop * 3);
    const hyPos = -14 + drop * 6;
    ctx.fillStyle = "#ffe066";
    ctx.beginPath(); ctx.arc(hxPos, hyPos, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#95ed7b";
    ctx.beginPath(); ctx.arc(hxPos + pSgn * 2.2, hyPos + 2.5, 1.3, 0, Math.PI * 2); ctx.fill();
  } else if (actKind === "harvest" && actT >= 0.35) {
    const lift = Math.sin(((actT - 0.35) / 0.65) * Math.PI);
    const bxPos = sx * 2.2;
    const byPos = -18 - lift * 6;
    ctx.save();
    ctx.globalAlpha = Math.min(1, lift * 1.4);
    ctx.fillStyle = "#5ad64f";
    ctx.beginPath(); ctx.ellipse(bxPos - 2, byPos, 4.2, 2.4, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffe066";
    ctx.beginPath(); ctx.ellipse(bxPos + 2, byPos - 1, 3.6, 2.2, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else if (actKind === "exhausted") {
    const dropY = -33 + (actT * 10) % 8;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#4fc3f7";
    ctx.beginPath();
    ctx.moveTo(sx + 7.5, dropY - 3);
    ctx.quadraticCurveTo(sx + 10, dropY + 1, sx + 7.5, dropY + 2.5);
    ctx.quadraticCurveTo(sx + 5, dropY + 1, sx + 7.5, dropY - 3);
    ctx.fill();
    ctx.restore();
  } else if (actKind === "wave" || actKind === "emote" || actKind === "talk") {
    const badgeEmoji = action?.emoji || (actKind === "wave" ? "👋" : actKind === "talk" ? "💬" : "✨");
    const floatY = -43 - Math.sin(actT * Math.PI) * 5;
    ctx.save();
    ctx.globalAlpha = actT > 0.8 ? (1 - actT) / 0.2 : 1;
    ctx.font = '12px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeEmoji, sx, floatY);
    ctx.restore();
  }

  if (waiterTray) {
    ctx.save();
    ctx.translate(frontHand.x + 3 * dirSign, frontHand.y - 3);
    ctx.fillStyle = "#cfd8dc";
    ctx.beginPath();
    ctx.ellipse(0, 0, 10.5, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#90a4ae";
    ctx.lineWidth = 1;
    ctx.stroke();
    if (typeof waiterTray === "string") {
      ctx.font = '14px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(waiterTray, 0, -6);
    } else {
      ctx.fillStyle = "#eceff1";
      ctx.beginPath();
      ctx.arc(0, -2.5, 5.5, Math.PI, 0);
      ctx.fill();
      circle(0, -8.5, 1.1, "#cfd8dc");
    }
    ctx.restore();
  } else if (waiterTool === "cleaning") {
    ctx.save();
    ctx.translate(frontHand.x + 3 * dirSign, frontHand.y);
    rrect(-2.8, -2.8, 5.6, 5.6, 1.2, "#fff176", "#fbc02d", 0.6);
    ctx.restore();
  } else if (waiterTool === "notes") {
    ctx.save();
    ctx.translate(frontHand.x + 2 * dirSign, frontHand.y - 2);
    rrect(-2.8, -4.8, 5.6, 7.8, 0.8, "#5c3a21", outline, 0.5);
    rrect(-2.0, -4.0, 4.0, 6.0, 0.4, "#fffde7");
    ctx.strokeStyle = "#fbc02d";
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(1.8, -4.0);
    ctx.lineTo(3.2, -6.5);
    ctx.stroke();
    ctx.restore();
  } else if (waiterTool === "water") {
    ctx.save();
    ctx.translate(frontHand.x + 3 * dirSign, frontHand.y + 3);
    rrect(-3.6, 0, 7.2, 7.8, 1.0, "#795548", outline, 0.6);
    ctx.fillStyle = "#42a5f5";
    ctx.fillRect(-2.6, 0.8, 5.2, 2.0);
    ctx.fillStyle = "#90a4ae";
    ctx.fillRect(-3.4, 2.2, 6.8, 0.8);
    ctx.fillRect(-3.4, 5.2, 6.8, 0.8);
    ctx.restore();
  }

  ctx.restore();
}

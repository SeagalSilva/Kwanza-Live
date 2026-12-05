// Procedural character drawing, used by the world, the HUD portrait and the creator.
import { SKINS, HAIRS, SHIRTS } from "../data/character.js";
import { TOOLS } from "../data/tools.js";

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

/**
 * Draw a character with its feet at (x, y).
 * opts: { dir: 'down'|'up'|'left'|'right', phase, moving, scale, action, emotion }
 */
export function drawCharacter(ctx, x, y, look, opts = {}) {
  const { dir = "down", phase = 0, moving = false, scale = 1, action = null, emotion = null } = opts;
  const emoKey = typeof emotion === "string" ? emotion : (emotion?.key || null);
  const eyeStyle = typeof emotion === "object" && emotion ? emotion.eyeStyle : null;
  const skin = SKINS[look.skin] ?? SKINS[0];
  const skinDark = shadeHex(skin, -24);
  const skinLight = shadeHex(skin, 14);
  const hair = HAIRS[look.hairColor] ?? HAIRS[0];
  const hairDark = shadeHex(hair, -22);
  const hairLight = shadeHex(hair, 28);
  const shirt = SHIRTS[look.shirt] ?? SHIRTS[0];
  const shirtDark = shadeHex(shirt, -26);
  const shirtLight = shadeHex(shirt, 22);
  const style = look.hairStyle | 0;

  const swing = moving ? Math.sin(phase) * 2.8 : 0;
  const armSwing = moving ? Math.sin(phase) * 2.2 : 0;
  const actKind = action && action.kind ? action.kind : null;
  const actT = actKind ? Math.max(0, Math.min(1, Number(action.t) || 0)) : 0;

  let actionBob = 0;
  let leanX = 0;
  let bodyTilt = 0;
  const faceDirSign = dir === "left" ? -1 : dir === "right" ? 1 : 0;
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
    const lunge = Math.sin(actT * Math.PI);
    leanX = faceDirSign * lunge * 4.5;
    bodyTilt = faceDirSign * lunge * 0.25;
    actionBob = -lunge * 1.5;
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
  }

  const emoBob = !actKind && (emoKey === "excited" || emoKey === "coins" || emoKey === "chatty")
    ? Math.abs(Math.sin(phase * 1.4)) * 0.85
    : 0;
  const bob = (moving ? Math.abs(Math.sin(phase)) * 1.6 : Math.sin(phase * 0.6) * 0.35) + actionBob + emoBob;
  const side = dir === "left" || dir === "right";
  const sx = dir === "left" ? -1.4 : dir === "right" ? 1.4 : 0;
  const outline = "rgba(18,14,12,0.78)";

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

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Ground contact shadow
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath(); ctx.ellipse(0, 0.5, 9.8, 3.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.24)";
  ctx.beginPath(); ctx.ellipse(0, 0.2, 6.2, 2.2, 0, 0, Math.PI * 2); ctx.fill();

  ctx.translate(leanX, -bob);
  if (bodyTilt) ctx.rotate(bodyTilt);

  // Back hair layer (afro / long)
  if (style === 1) {
    circle(sx, -29.8, 10.6, hairDark, outline, 0.9);
    circle(sx - 4.2, -33.5, 4.4, hair);
    circle(sx + 4.2, -33.5, 4.4, hair);
    circle(sx, -35.2, 4.5, hair);
  } else if (style === 2) {
    rrect(sx - 8.6, -31.5, 17.2, 18.2, 5.5, hairDark, outline, 0.9);
    ctx.fillStyle = hair;
    ctx.fillRect(sx - 6.8, -28, 13.6, 12.5);
  }

  // Legs + Boots
  const drawLeg = (lx, h, isFront) => {
    const pantCol = isFront ? "#2d4368" : "#223452";
    rrect(lx, -10.5, 4.3, h, 1.5, pantCol, outline, 0.8);
    // Boot + sole highlight
    const by = -10.5 + h - 3.2;
    rrect(lx - 0.5, by, 5.2, 3.4, 1.3, "#3b2416", outline, 0.8);
    ctx.fillStyle = "#19120e";
    ctx.fillRect(lx - 0.2, by + 2.3, 4.6, 1.0);
  };
  if (side) {
    drawLeg(-2.3 + swing * 0.55, 10.2, false);
    drawLeg(-2.0 - swing * 0.55, 10.2, true);
  } else {
    drawLeg(-5.2, 10.2 - Math.max(0, swing), true);
    drawLeg(0.9, 10.2 - Math.max(0, -swing), true);
  }

  // Arms helper
  let frontArmRot = 0;
  let backArmRot = 0;
  let armRaiseY = 0;
  if (actKind === "plant") {
    const p = Math.sin(actT * Math.PI);
    frontArmRot = (dir === "left" ? 0.85 : -0.85) * p;
    backArmRot = (dir === "left" ? 0.55 : -0.55) * p;
    armRaiseY = p * 2.2;
  } else if (actKind === "harvest") {
    const reach = actT < 0.45 ? actT / 0.45 : Math.max(0, 1 - (actT - 0.45) / 0.35);
    const lift = actT >= 0.45 ? Math.sin(((actT - 0.45) / 0.55) * Math.PI) : 0;
    frontArmRot = (dir === "left" ? 0.75 : -0.75) * reach - lift * 0.4;
    backArmRot = -frontArmRot * 0.6;
    armRaiseY = reach * 2.2 - lift * 4.5;
  } else if (actKind === "mine" || actKind === "chop") {
    const sgn = dir === "left" ? -1 : 1;
    if (actT < 0.40) {
      const w = actT / 0.40;
      frontArmRot = -sgn * w * 1.45;
      backArmRot = -sgn * w * 1.1;
      armRaiseY = -w * 3.2;
    } else if (actT < 0.68) {
      const p = (actT - 0.40) / 0.28;
      frontArmRot = sgn * (-1.45 + p * 2.25);
      backArmRot = sgn * (-1.1 + p * 1.65);
      armRaiseY = -3.2 + p * 4.4;
    } else {
      const rec = 1 - (actT - 0.68) / 0.32;
      frontArmRot = sgn * 0.8 * rec;
      backArmRot = sgn * 0.55 * rec;
      armRaiseY = 1.2 * rec;
    }
  } else if (actKind === "attack") {
    const sgn = dir === "left" ? -1 : 1;
    const sw = Math.sin(actT * Math.PI);
    frontArmRot = sgn * (-1.3 + sw * 2.5);
    backArmRot = -sgn * sw * 0.6;
    armRaiseY = -sw * 2.4;
  } else if (actKind === "fish") {
    const sgn = dir === "left" ? -1 : 1;
    const cast = actT < 0.35 ? actT / 0.35 : 1 - (actT - 0.35) * 0.18;
    frontArmRot = sgn * (-0.9 + cast * 1.35);
    armRaiseY = -cast * 2.0;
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
  }

  const drawArm = (ax, yShift, rot = 0) => {
    ctx.save();
    ctx.translate(ax + 1.7, -20.5 + yShift);
    if (rot) ctx.rotate(rot);
    rrect(-1.7, -1.0, 3.4, 6.2, 1.6, shirtDark, outline, 0.8);
    rrect(-1.6, 4.3, 3.2, 3.2, 1.4, skin, outline, 0.75);
    ctx.restore();
  };

  // Back arm when facing sideways
  if (side) {
    drawArm(-1.7 - sx * 0.8, -armSwing * 0.6 + armRaiseY * 0.6, backArmRot);
  } else {
    drawArm(-9.6, armSwing * 0.7 + armRaiseY, backArmRot);
    drawArm(6.2, -armSwing * 0.7 + armRaiseY, frontArmRot);
  }

  // Torso / Jacket / Shirt
  const bx = -7 + sx * 0.35;
  rrect(bx, -22.2, 14, 12.6, 3.4, shirt, outline, 0.9);
  // Side shadow & chest highlight
  ctx.fillStyle = shirtDark;
  ctx.fillRect(bx + (dir === "left" ? 0.8 : 10.2), -21.2, 3, 9.2);
  ctx.fillStyle = shirtLight;
  ctx.globalAlpha = 0.28;
  ctx.fillRect(bx + 2.2, -21, 5.2, 7);
  ctx.globalAlpha = 1;

  // Shirt neckline / collar
  if (dir !== "up") {
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    ctx.beginPath();
    ctx.moveTo(sx - 3.2, -22.1);
    ctx.lineTo(sx, -19.2);
    ctx.lineTo(sx + 3.2, -22.1);
    ctx.closePath();
    ctx.fill();
  }

  // Leather belt & brass buckle
  rrect(bx + 0.2, -11.9, 13.6, 2.3, 0.8, "#3e2716", outline, 0.65);
  if (dir !== "up") {
    rrect(sx - 1.6, -12.0, 3.2, 2.4, 0.6, "#f5c518", "#5c3b09", 0.55);
  }

  // Neck
  rrect(sx - 2.1, -23.6, 4.2, 2.4, 1, skinDark);

  // Front arm in side view
  if (side) {
    drawArm(-1.6 + sx * 1.15, armSwing * 0.8 + armRaiseY, frontArmRot);
  }

  // Ears
  if (!side) {
    circle(sx - 7.3, -27.2, 2.0, skinDark, outline, 0.7);
    circle(sx + 7.3, -27.2, 2.0, skinDark, outline, 0.7);
  }

  // Head
  circle(sx, -28.0, 7.8, skin, outline, 0.95);
  // Subtle forehead/cheek glow & chin shade
  ctx.fillStyle = skinLight;
  ctx.globalAlpha = 0.28;
  ctx.beginPath(); ctx.ellipse(sx - 1.4, -30.5, 4.2, 2.4, -0.2, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;

  if (side) {
    circle(sx + (dir === "left" ? 2.4 : -2.4), -27.2, 1.9, skinDark, outline, 0.65);
  }

  // Hair / Cap (top & back views)
  if (dir === "up") {
    if (style !== 3) {
      circle(sx, -28.6, 8.2, hair, outline, 0.9);
      ctx.strokeStyle = hairLight;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(sx, -29.5, 5.6, Math.PI * 1.2, Math.PI * 1.8); ctx.stroke();
    } else {
      circle(sx, -28.6, 8.2, shirt, outline, 0.9);
      rrect(sx - 2.2, -23.5, 4.4, 1.8, 0.8, "#f5c518");
    }
  } else {
    // Face features first so bangs frame the forehead nicely
    if (dir === "down") {
      // Soft cheek blush (stronger on happy/love/excited)
      ctx.fillStyle = emoKey === "love" ? "rgba(244,114,182,0.44)" : "rgba(232,102,94,0.28)";
      ctx.beginPath(); ctx.ellipse(sx - 4.4, -25.4, 1.9, 1.05, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(sx + 4.4, -25.4, 1.9, 1.05, 0, 0, Math.PI * 2); ctx.fill();

      const resolvedEyeStyle = eyeStyle
        || (emoKey === "happy" || emoKey === "love" || emoKey === "chatty" ? "happy"
        : emoKey === "chill" ? "chill"
        : emoKey === "excited" || emoKey === "coins" ? "sparkle"
        : emoKey === "craft" || emoKey === "alert" ? "focused"
        : "default");

      if (resolvedEyeStyle === "happy") {
        ctx.strokeStyle = "#1c1614";
        ctx.lineWidth = 1.15;
        for (const ex of [sx - 2.7, sx + 2.7]) {
          ctx.beginPath();
          ctx.arc(ex, -26.7, 1.5, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke();
        }
      } else if (resolvedEyeStyle === "chill") {
        ctx.strokeStyle = "#1c1614";
        ctx.lineWidth = 1.05;
        for (const ex of [sx - 2.7, sx + 2.7]) {
          ctx.beginPath();
          ctx.arc(ex, -27.5, 1.45, Math.PI * 0.12, Math.PI * 0.88);
          ctx.stroke();
        }
      } else {
        for (const ex of [sx - 2.7, sx + 2.7]) {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath(); ctx.ellipse(ex, -27.3, 1.45, resolvedEyeStyle === "wide" ? 1.95 : 1.75, 0, 0, Math.PI * 2); ctx.fill();
          circle(ex, -27.2, 1.08, "#16161b");
          circle(ex - 0.35, -27.7, resolvedEyeStyle === "sparkle" ? 0.56 : 0.42, resolvedEyeStyle === "sparkle" ? "#ffe066" : "#ffffff");
        }
      }

      // Eyebrows (expressive tilt based on emotion)
      ctx.strokeStyle = hairDark;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      if (resolvedEyeStyle === "focused") {
        ctx.moveTo(sx - 4.1, -29.9); ctx.lineTo(sx - 1.5, -29.2);
        ctx.moveTo(sx + 1.5, -29.2); ctx.lineTo(sx + 4.1, -29.9);
      } else if (resolvedEyeStyle === "happy" || resolvedEyeStyle === "sparkle") {
        ctx.moveTo(sx - 4.0, -30.1); ctx.lineTo(sx - 1.5, -30.4);
        ctx.moveTo(sx + 1.5, -30.4); ctx.lineTo(sx + 4.0, -30.1);
      } else {
        ctx.moveTo(sx - 4.0, -29.5); ctx.lineTo(sx - 1.5, -29.7);
        ctx.moveTo(sx + 1.5, -29.7); ctx.lineTo(sx + 4.0, -29.5);
      }
      ctx.stroke();

      // Friendly smile / grin
      ctx.strokeStyle = "rgba(45,20,16,0.74)";
      ctx.lineWidth = 0.9;
      if (emoKey === "excited" || emoKey === "coins" || emoKey === "chatty") {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(sx, -25.1, 2.2, 0.08 * Math.PI, 0.92 * Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (emoKey === "craft" || emoKey === "alert") {
        ctx.beginPath();
        ctx.moveTo(sx - 1.5, -24.7);
        ctx.quadraticCurveTo(sx + 0.4, -24.3, sx + 1.8, -25.1);
        ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(sx, -25.1, 1.9, 0.18 * Math.PI, 0.82 * Math.PI); ctx.stroke();
      }
    } else if (side) {
      const ex = sx + (dir === "left" ? -3.4 : 3.4);
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.ellipse(ex, -27.3, 1.2, 1.65, 0, 0, Math.PI * 2); ctx.fill();
      circle(ex + (dir === "left" ? -0.25 : 0.25), -27.2, 0.95, "#16161b");
      circle(ex + (dir === "left" ? -0.45 : 0.05), -27.7, emoKey === "excited" || emoKey === "coins" ? 0.48 : 0.36, emoKey === "excited" || emoKey === "coins" ? "#ffe066" : "#ffffff");
    }

    // Front hair / bangs / cap
    if (style === 3) {
      // Hair tufts under cap
      ctx.fillStyle = hair;
      ctx.fillRect(sx - 6.5, -30.5, 2.2, 3.2);
      ctx.fillRect(sx + 4.3, -30.5, 2.2, 3.2);

      // Cap crown
      ctx.fillStyle = shirt;
      ctx.beginPath(); ctx.arc(sx, -29.2, 8.2, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = outline; ctx.lineWidth = 0.9; ctx.stroke();

      // Gold cap emblem
      circle(sx + sx * 0.5, -33.2, 1.5, "#f5c518", "#5c3b09", 0.5);

      // Visor brim
      const brimOffset = dir === "left" ? -2.4 : dir === "right" ? 2.4 : 0;
      rrect(sx - 8.8 + brimOffset, -30.4, 17.6, 2.6, 1.2, shirtDark, outline, 0.8);
    } else {
      ctx.fillStyle = hair;
      ctx.beginPath();
      ctx.arc(sx, -28.8, 8.2, Math.PI * 0.96, Math.PI * 2.04);
      // Layered bangs curve
      ctx.lineTo(sx + 6.0, -29.0);
      ctx.quadraticCurveTo(sx + 2.5, -31.8, sx, -29.2);
      ctx.quadraticCurveTo(sx - 2.5, -31.8, sx - 6.2, -29.0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = outline; ctx.lineWidth = 0.85; ctx.stroke();

      // Glossy hair highlight arc
      ctx.strokeStyle = hairLight;
      ctx.lineWidth = 1.0;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(sx - 0.5, -30.0, 5.2, Math.PI * 1.18, Math.PI * 1.72);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // Active tool / prop overlay for plant, harvest, mine, and chop animations
  if (actKind === "mine" || actKind === "chop") {
    const sgn = dir === "left" ? -1 : 1;
    const toolSpec = action?.toolId ? TOOLS[action.toolId] : null;
    const headCol = toolSpec?.bladeColor || (actKind === "chop" ? "#b0bec5" : "#cfd8dc");
    const headHi = toolSpec?.bladeHi || "#ffffff";

    let toolAngle;
    if (actT < 0.40) {
      const w = actT / 0.40;
      toolAngle = -sgn * (0.45 + w * 1.45);
    } else if (actT < 0.68) {
      const p = (actT - 0.40) / 0.28;
      toolAngle = sgn * (-1.9 + p * 2.95);
    } else {
      const r = 1 - (actT - 0.68) / 0.32;
      toolAngle = sgn * (1.05 * r - 0.35 * (1 - r));
    }

    const pivotX = dir === "left" ? -6.5 : dir === "right" ? 6.5 : 6.2;
    const pivotY = dir === "up" ? -21 : -17 + armRaiseY * 0.6;

    // Motion slash arc during rapid downswing
    if (actT >= 0.38 && actT <= 0.68) {
      const arcAlpha = Math.sin(((actT - 0.38) / 0.30) * Math.PI) * 0.72;
      ctx.save();
      ctx.globalAlpha = arcAlpha;
      ctx.strokeStyle = actKind === "chop" ? "#e6ffe0" : "#fff5c0";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (dir === "left") ctx.arc(pivotX, pivotY, 17, Math.PI * 0.85, Math.PI * 1.45);
      else ctx.arc(pivotX, pivotY, 17, -Math.PI * 0.45, Math.PI * 0.15);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(toolAngle);
    // Wooden handle shaft
    rrect(-1.3, -15.5, 2.6, 16.5, 1, "#7c4a21", outline, 0.7);

    if (actKind === "mine") {
      // Curved pickaxe head styled by equipped tier
      ctx.fillStyle = headCol;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-8 * sgn, -13);
      ctx.quadraticCurveTo(0, -18.5, 9.5 * sgn, -11.5);
      ctx.lineTo(7.5 * sgn, -9.8);
      ctx.quadraticCurveTo(0, -14.8, -6.2 * sgn, -11.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = headHi;
      ctx.beginPath();
      ctx.arc(8.2 * sgn, -11.4, 1.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Heavy 2.5D Woodcutter's Axe blade styled by equipped tier
      ctx.fillStyle = headCol;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-1.2 * sgn, -15.2);
      ctx.lineTo(7.5 * sgn, -17.5);
      ctx.quadraticCurveTo(9.8 * sgn, -13.2, 6.8 * sgn, -8.5);
      ctx.lineTo(-1.2 * sgn, -10.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Gleaming sharp bevel edge
      ctx.strokeStyle = headHi;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(6.8 * sgn, -16.8);
      ctx.quadraticCurveTo(8.8 * sgn, -13.2, 6.4 * sgn, -9.2);
      ctx.stroke();
    }
    ctx.restore();
  } else if (actKind === "plant" && actT < 0.75) {
    const sgn = dir === "left" ? -1 : dir === "right" ? 1 : 0.4;
    const drop = Math.sin((actT / 0.75) * Math.PI);
    const hx = sgn * (5 + drop * 3);
    const hy = -14 + drop * 6;
    ctx.fillStyle = "#ffe066";
    ctx.beginPath(); ctx.arc(hx, hy, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#95ed7b";
    ctx.beginPath(); ctx.arc(hx + sgn * 2.2, hy + 2.5, 1.3, 0, Math.PI * 2); ctx.fill();
  } else if (actKind === "harvest" && actT >= 0.35) {
    const lift = Math.sin(((actT - 0.35) / 0.65) * Math.PI);
    const bx = sx * 2.5;
    const by = -18 - lift * 6;
    ctx.save();
    ctx.globalAlpha = Math.min(1, lift * 1.4);
    ctx.fillStyle = "#5ad64f";
    ctx.beginPath(); ctx.ellipse(bx - 2, by, 4.2, 2.4, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffe066";
    ctx.beginPath(); ctx.ellipse(bx + 2, by - 1, 3.6, 2.2, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else if (actKind === "attack") {
    const sgn = dir === "left" ? -1 : 1;
    const toolSpec = action?.toolId ? TOOLS[action.toolId.split("--")[0]] : null;
    const bladeCol = toolSpec?.bladeColor || "#dce6ed";
    const bladeHi = toolSpec?.bladeHi || "#ffffff";
    const pivotX = dir === "left" ? -6.8 : dir === "right" ? 6.8 : 6.4;
    const pivotY = dir === "up" ? -20 : -16;
    const swAngle = sgn * (-1.35 + actT * 2.75);

    if (actT >= 0.2 && actT <= 0.8) {
      ctx.save();
      ctx.globalAlpha = Math.sin(((actT - 0.2) / 0.6) * Math.PI) * 0.78;
      ctx.strokeStyle = bladeHi;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      if (dir === "left") ctx.arc(pivotX, pivotY, 19, Math.PI * 0.75, Math.PI * 1.45);
      else ctx.arc(pivotX, pivotY, 19, -Math.PI * 0.45, Math.PI * 0.25);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(swAngle);
    rrect(-1.1, -3.5, 2.2, 5.5, 0.8, "#5c3a21", outline, 0.6);
    rrect(-3.6, -4.4, 7.2, 2.0, 0.7, "#f5c518", outline, 0.6);
    ctx.fillStyle = bladeCol;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(-1.8, -4.4);
    ctx.lineTo(-1.4, -18.5);
    ctx.lineTo(0, -22.2);
    ctx.lineTo(1.4, -18.5);
    ctx.lineTo(1.8, -4.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = bladeHi;
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(0, -5.5); ctx.lineTo(0, -19.5); ctx.stroke();
    ctx.restore();
  } else if (actKind === "fish") {
    const sgn = dir === "left" ? -1 : 1;
    const rodBaseId = action?.toolId ? action.toolId.split("--")[0] : "";
    const toolSpec = rodBaseId ? TOOLS[rodBaseId] : null;
    const rodCol = toolSpec?.bladeColor || "#8d582c";
    const pivotX = dir === "left" ? -6.5 : dir === "right" ? 6.5 : 5.8;
    const pivotY = dir === "up" ? -19 : -15.5;
    const castAng = actT < 0.35 ? sgn * (-0.9 + (actT / 0.35) * 1.55) : sgn * (0.65 + Math.sin(actT * Math.PI * 3) * 0.08);
    const tipDist = 23;
    const tipX = pivotX + Math.sin(castAng) * tipDist;
    const tipY = pivotY - Math.cos(castAng) * tipDist;

    ctx.save();
    ctx.translate(pivotX, pivotY);
    ctx.rotate(castAng);
    rrect(-1.2, -tipDist, 2.4, tipDist + 1, 1, rodCol, outline, 0.65);
    ctx.restore();

    const lineDx = dir === "left" ? -14 : dir === "right" ? 14 : (dir === "up" ? 0 : 8);
    const lineDy = dir === "up" ? -10 : 12;
    const bobX = tipX + lineDx;
    const bobY = pivotY + lineDy;
    ctx.save();
    ctx.strokeStyle = "rgba(225, 245, 254, 0.85)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.quadraticCurveTo((tipX + bobX) / 2, tipY + 6, bobX, bobY);
    ctx.stroke();
    circle(bobX, bobY, 2.0, "#ff5252", "#ffffff", 0.7);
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

  ctx.restore();
}


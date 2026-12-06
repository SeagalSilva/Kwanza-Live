// Shared canvas renderer & proximity hit-testing for multiplayer ground item drops.
import { S } from "../state.js";
import { itemEmoji } from "../data/items.js";

const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

export function getDropsInRoom(room = S.room || "world", cityId = S.currentCity || "kwanza_central", nowMs = Date.now()) {
  const list = [];
  for (const drop of Object.values(S.groundDrops || {})) {
    if (!drop || !drop.id) continue;
    if ((drop.expiresAt || 0) <= nowMs) continue;
    if ((drop.room || "world") !== room) continue;
    if (room === "world" || room === "mines" || room === "forest") {
      if ((drop.cityId || "kwanza_central") !== cityId) continue;
    }
    list.push(drop);
  }
  return list;
}

export function findNearbyGroundDrop(px, py, room = S.room || "world", maxDist = 1.35, nowMs = Date.now()) {
  const drops = getDropsInRoom(room, S.currentCity || "kwanza_central", nowMs);
  let best = null;
  let bestDist = Infinity;
  for (const drop of drops) {
    const d = Math.hypot(px - drop.x, py - drop.y);
    if (d <= maxDist && d < bestDist) {
      bestDist = d;
      best = drop;
    }
  }
  return best;
}

export function findGroundDropAtPoint(wx, wy, room = S.room || "world", hitRadius = 0.72, nowMs = Date.now()) {
  return findNearbyGroundDrop(wx, wy, room, hitRadius, nowMs);
}

export function drawGroundDrops(ctx, room = "world", tilePx = 32, nowMs = Date.now(), focusedDropId = null) {
  const drops = getDropsInRoom(room, S.currentCity || "kwanza_central", nowMs);
  if (!drops.length) return;

  for (let i = 0; i < drops.length; i++) {
    const drop = drops[i];
    const cx = drop.x * tilePx;
    const cy = drop.y * tilePx;
    const bob = Math.sin(nowMs * 0.0045 + i * 1.4) * 2.2;
    const isMine = String(drop.ownerUid) === String(S.uid);
    const isProtected = nowMs < (Number(drop.protectedUntil) || 0);
    const protRem = isProtected ? Math.max(1, Math.ceil((drop.protectedUntil - nowMs) / 1000)) : 0;
    const isFocused = focusedDropId && focusedDropId === drop.id;
    const ringColor = isFocused
      ? "#ffe066"
      : isProtected
        ? (isMine ? "#59d17a" : "#ff8e47")
        : "#60a5fa";

    ctx.save();

    // Ground aura & contact shadow
    ctx.fillStyle = "rgba(0,0,0,0.34)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 11, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ringColor;
    ctx.lineWidth = isFocused ? 2.1 : 1.3;
    ctx.globalAlpha = isFocused ? 0.95 : 0.72;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3.5, 13, 5.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Small leather bundle / sack backing
    const boxY = cy - 7 + bob;
    ctx.fillStyle = "rgba(24, 19, 15, 0.88)";
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(cx - 10, boxY - 10, 20, 20, 6);
    else ctx.rect(cx - 10, boxY - 10, 20, 20);
    ctx.fill();
    ctx.stroke();

    // Item icon emoji
    ctx.font = `13px ${EMOJI_FONT}, ${UI_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(itemEmoji(drop.itemId), cx, boxY + 0.5);

    // Stack quantity badge
    if ((Number(drop.qty) || 1) > 1) {
      const qTxt = `×${drop.qty}`;
      ctx.font = `700 9px ${UI_FONT}`;
      const qw = Math.max(14, ctx.measureText(qTxt).width + 6);
      ctx.fillStyle = "#101814";
      ctx.strokeStyle = "#f5c518";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cx + 4, boxY + 3, qw, 11, 3.5);
      else ctx.rect(cx + 4, boxY + 3, qw, 11);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffe680";
      ctx.fillText(qTxt, cx + 4 + qw / 2, boxY + 8.6);
    }

    // 1-minute theft protection countdown tag
    if (isProtected) {
      const lockTxt = `🔒 ${protRem}s`;
      ctx.font = `700 9px ${UI_FONT}`;
      const lw = ctx.measureText(lockTxt).width + 8;
      ctx.fillStyle = "rgba(14, 18, 22, 0.88)";
      ctx.strokeStyle = isMine ? "#59d17a" : "#ff8e47";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(cx - lw / 2, boxY - 24, lw, 12, 4);
      else ctx.rect(cx - lw / 2, boxY - 24, lw, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isMine ? "#9ef7b0" : "#ffbe76";
      ctx.fillText(lockTxt, cx, boxY - 17.8);
    }

    ctx.restore();
  }
}

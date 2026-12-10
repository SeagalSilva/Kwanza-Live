// Walkable interior room for the Post Office ("Correios").
// Features postal clerk NPC, mailboxes, parcel desk, and gift-mailing station.
import { TILE } from "../config.js";
import { S, getLocalEquippedGear } from "../state.js";
import { t } from "../i18n.js";
import { playEnterBuilding } from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { getActivePlayerAction, drawActionEffects } from "./actionFx.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { checkAndTriggerRoomTutorial } from "../ui/modals/roomTutorial.js";

export const POSTOFFICE_W = 18;
export const POSTOFFICE_H = 14;
export const POSTOFFICE_SPAWN = { x: 9, y: 10.5 };
export const POSTOFFICE_EXIT = { x: 9, y: 12.9 };

export const POSTOFFICE_NPC = {
  id: "npc_postmaster",
  nameKey: "mail.npcName",
  x: 9.0,
  y: 4.2,
  approach: { x: 9.0, y: 6.2 },
  dir: "down",
  look: { skin: 1, hairColor: 2, hairStyle: 1, shirt: 1 },
  emotions: ["love", "happy", "chatty"],
  lines: ["mail.npcBubble1", "mail.npcBubble2", "mail.npcBubble3"]
};

const NPC_CYCLE_MS = 20000;
const NPC_SHOW_MS = 5500;

function getNpcBubble(nowMs) {
  const cycleIdx = Math.floor(nowMs / NPC_CYCLE_MS);
  const inCycle = nowMs % NPC_CYCLE_MS;
  if (inCycle > NPC_SHOW_MS) return null;
  const remaining = NPC_SHOW_MS - inCycle;
  const alpha = inCycle < 350 ? inCycle / 350 : (remaining < 900 ? remaining / 900 : 1);
  return {
    text: t(POSTOFFICE_NPC.lines[cycleIdx % POSTOFFICE_NPC.lines.length]),
    alpha
  };
}

export function isPostOfficeBlocked(tx, ty) {
  if (tx < 1 || ty < 2 || tx >= POSTOFFICE_W - 1 || ty >= POSTOFFICE_H - 1) {
    if (ty === POSTOFFICE_H - 1 && (tx === 8 || tx === 9 || tx === 10)) return false;
    return true;
  }
  // Counter desk in front of NPC
  if (ty === 5 && tx >= 6 && tx <= 12) return true;
  // Mailbox rows along back and sides
  if (ty === 2 && (tx >= 2 && tx <= 6 || tx >= 12 && tx <= 15)) return true;
  return false;
}

export function enterPostOfficeRoom(me, exitEditFn) {
  if (exitEditFn) exitEditFn();
  S.room = "postOffice";
  me.x = POSTOFFICE_SPAWN.x;
  me.y = POSTOFFICE_SPAWN.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  if (typeof document !== "undefined") toast(t("mail.welcomeRoom"), "good", 4500);
  checkAndTriggerRoomTutorial("postOffice");
}

export function exitPostOfficeRoom(me, exitBuilding) {
  S.room = "world";
  if (exitBuilding) {
    me.x = exitBuilding.front.x;
    me.y = exitBuilding.front.y + 0.6;
    me.dir = "down";
  }
  me.target = null;
  me.pending = null;
}

export function computePostOfficeFocus(me, openPostOfficeModalFn) {
  if (
    Math.hypot(me.x - POSTOFFICE_NPC.approach.x, me.y - POSTOFFICE_NPC.approach.y) < 1.85 ||
    Math.hypot(me.x - POSTOFFICE_NPC.x, me.y - POSTOFFICE_NPC.y) < 2.2
  ) {
    return { kind: "postNpc" };
  }
  if (Math.hypot(me.x - POSTOFFICE_EXIT.x, me.y - POSTOFFICE_EXIT.y) < 1.8) {
    return { kind: "exit" };
  }
  return null;
}

export function focusLabelPostOffice(f) {
  if (!f) return null;
  if (f.kind === "exit") return t("cas.exitRoom");
  if (f.kind === "postNpc") return `📬 ${t("mail.openModal")}`;
  return null;
}

export function performPostOfficeAction(f, handleLeave, openPostOfficeModalFn) {
  if (!f) return;
  if (f.kind === "exit") {
    handleLeave();
    return;
  }
  if (f.kind === "postNpc") {
    playEnterBuilding();
    if (typeof openPostOfficeModalFn === "function") openPostOfficeModalFn();
  }
}

export function handlePostOfficeTap(wx, wy, me) {
  if (wy >= POSTOFFICE_H - 1.8 && wx >= 7.2 && wx <= 10.8) {
    me.target = { x: POSTOFFICE_EXIT.x, y: POSTOFFICE_EXIT.y - 0.3 };
    me.pending = { kind: "exit" };
    return;
  }
  if (wx >= 7.5 && wx <= 10.5 && wy >= 2.0 && wy <= 6.2) {
    me.target = { x: POSTOFFICE_NPC.approach.x, y: POSTOFFICE_NPC.approach.y };
    me.pending = { kind: "postNpc" };
    return;
  }
  me.target = { x: wx, y: wy };
  me.pending = null;
}

export function tickPostOfficePending(me, handleLeave, openPostOfficeModalFn) {
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit") {
    if (Math.hypot(me.x - POSTOFFICE_EXIT.x, me.y - POSTOFFICE_EXIT.y) <= 1.2) {
      me.pending = null; me.target = null; handleLeave();
    }
    return;
  }
  if (p.kind === "postNpc") {
    if (Math.hypot(me.x - POSTOFFICE_NPC.approach.x, me.y - POSTOFFICE_NPC.approach.y) <= 1.05) {
      me.pending = null; me.target = null; me.dir = "up";
      performPostOfficeAction(p, handleLeave, openPostOfficeModalFn);
    }
  }
}

const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

function drawEmoji(ctx, ch, x, y, size) {
  ctx.font = `${size}px ${EMOJI}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ch, x, y);
}

function drawBadge(ctx, text, cx, y, bg, fg, border) {
  ctx.save();
  ctx.font = `700 11px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 14;
  const h = 20;
  ctx.fillStyle = bg;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(cx - w / 2, y - h / 2, w, h, 8);
  else ctx.rect(cx - w / 2, y - h / 2, w, h);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.fillText(text, cx, y + 0.5);
  ctx.restore();
}

export function renderPostOfficeRoom(ctx, view, g, { sanitizeLook, drawSpeechBubble }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom;
  const worldW = POSTOFFICE_W * TILE, worldH = POSTOFFICE_H * TILE;

  let cx = g.me.x * TILE - vw / 2, cy = g.me.y * TILE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx; view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#15181c";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  const time = g.time || 0;

  // Floor and walls
  for (let ty = 0; ty < POSTOFFICE_H; ty++) {
    for (let tx = 0; tx < POSTOFFICE_W; tx++) {
      const x = tx * TILE, y = ty * TILE;
      const isDoor = ty === POSTOFFICE_H - 1 && (tx === 8 || tx === 9 || tx === 10);
      const isWall = tx === 0 || POSTOFFICE_W - 1 === tx || ty === 0 || ty === 1 || (ty === POSTOFFICE_H - 1 && !isDoor);

      if (isWall) {
        ctx.fillStyle = ty <= 1 ? "#2b3440" : "#1f2730";
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = "rgba(0,0,0,0.2)";
        ctx.fillRect(x, y + TILE * 0.48, TILE, 1.5);
        ctx.fillRect(x + TILE * 0.5, y, 1.5, TILE * 0.48);
      } else if (isDoor) {
        ctx.fillStyle = "#6e4f35";
        ctx.fillRect(x, y, TILE, TILE);
      } else {
        ctx.fillStyle = (tx + ty) % 2 ? "#e8e1d5" : "#ded6c8";
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = "rgba(0,0,0,0.06)";
        ctx.fillRect(x, y + TILE - 1, TILE, 1);
      }
    }
  }

  // Postal service counter desk
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(6.2 * TILE + 4, 5.4 * TILE, 6 * TILE, 12);
  ctx.fillStyle = "#734828";
  ctx.fillRect(6 * TILE, 5 * TILE, 6 * TILE, TILE * 0.9);
  ctx.fillStyle = "#965e35";
  ctx.fillRect(5.8 * TILE, 4.8 * TILE, 6.4 * TILE, 12);
  ctx.strokeStyle = "#402613";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(5.8 * TILE, 4.8 * TILE, 6.4 * TILE, TILE * 0.9 + 12);

  // Exit mat & NPC interactive mat
  ctx.fillStyle = "rgba(89, 209, 122, 0.16)";
  ctx.fillRect((POSTOFFICE_NPC.approach.x - 0.9) * TILE, (POSTOFFICE_NPC.approach.y - 0.5) * TILE, 1.8 * TILE, TILE);
  ctx.fillStyle = "rgba(245,197,24,0.22)";
  ctx.fillRect(7.8 * TILE, (POSTOFFICE_H - 1.15) * TILE, 2.4 * TILE, TILE * 0.9);
  drawBadge(ctx, `🚪 ${t("cas.exitRoom")}`, 9 * TILE, (POSTOFFICE_H - 0.55) * TILE, "rgba(14,23,18,0.88)", "#f5c518", "#f5c518");

  const entities = [];

  // Mailbox rows along back walls
  for (const mx of [2, 3, 4, 5, 12, 13, 14, 15]) {
    entities.push({
      y: 2.8 * TILE,
      draw: () => {
        ctx.fillStyle = "#b0bec5";
        ctx.fillRect(mx * TILE + 4, 2 * TILE + 8, TILE - 8, TILE * 0.8);
        ctx.strokeStyle = "#546e7a";
        ctx.lineWidth = 1;
        ctx.strokeRect(mx * TILE + 4, 2 * TILE + 8, TILE - 8, TILE * 0.8);
        drawEmoji(ctx, "📭", mx * TILE + TILE / 2, 2 * TILE + TILE * 0.5, 14);
      }
    });
  }

  // NPC
  const nowMs = Date.now();
  const postEmotion = getNpcEmotion(POSTOFFICE_NPC, nowMs);
  entities.push({
    y: POSTOFFICE_NPC.y * TILE,
    draw: () => drawCharacter(ctx, POSTOFFICE_NPC.x * TILE, POSTOFFICE_NPC.y * TILE, POSTOFFICE_NPC.look, {
      dir: POSTOFFICE_NPC.dir, phase: (time || nowMs / 1000) * 0.7, moving: false, emotion: postEmotion, npcRole: "post"
    })
  });

  // Other players & me
  const look = sanitizeLook(S.profile?.look);
  const actNowMs = Date.now();
  for (const o of g.others) {
    if ((o.p.room || "world") !== "postOffice") continue;
    entities.push({
      y: o.p.dy * TILE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE, o.p.dy * TILE, o.p.look, {
        dir: o.p.d || "down", phase: o.p.phase, moving: !!o.p.m, action: getActivePlayerAction(o.p, actNowMs), equipped: o.p.eq
      })
    });
  }
  entities.push({
    y: g.me.y * TILE,
    draw: () => drawCharacter(ctx, g.me.x * TILE, g.me.y * TILE, look, {
      dir: g.me.dir, phase: g.me.phase, moving: g.me.moving, action: getActivePlayerAction(g.me, actNowMs), equipped: getLocalEquippedGear()
    })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawGroundDrops(ctx, "postOffice", TILE, actNowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);
  drawActionEffects(ctx, "postOffice", actNowMs);

  // NPC badge, emotion & speech bubble
  drawNpcEmotionBadge(ctx, postEmotion, POSTOFFICE_NPC.x * TILE, POSTOFFICE_NPC.y * TILE, nowMs, {
    dir: POSTOFFICE_NPC.dir,
    seed: 1.2
  });
  drawBadge(
    ctx,
    t(POSTOFFICE_NPC.nameKey),
    POSTOFFICE_NPC.x * TILE,
    POSTOFFICE_NPC.y * TILE - 54,
    "rgba(18,14,12,0.88)",
    "#ffffff",
    "#f5c518"
  );
  const bubble = getNpcBubble(nowMs);
  if (bubble && drawSpeechBubble) {
    drawSpeechBubble(ctx, bubble.text, POSTOFFICE_NPC.x * TILE, POSTOFFICE_NPC.y * TILE - 66, bubble.alpha);
  }
}

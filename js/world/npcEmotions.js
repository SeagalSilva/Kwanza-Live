// Shared visual emotion definitions & canvas renderer for all interior NPCs.
const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

export const NPC_EMOTION_DEFS = {
  happy:   { emoji: "😊", color: "#59d17a", bg: "rgba(18, 42, 26, 0.92)", eyeStyle: "happy" },
  excited: { emoji: "🤩", color: "#f5c518", bg: "rgba(48, 34, 10, 0.92)", eyeStyle: "sparkle" },
  coins:   { emoji: "🤑", color: "#f5c518", bg: "rgba(44, 32, 12, 0.92)", eyeStyle: "sparkle" },
  craft:   { emoji: "😤", color: "#ff7a29", bg: "rgba(46, 24, 12, 0.92)", eyeStyle: "focused" },
  alert:   { emoji: "🧐", color: "#60a5fa", bg: "rgba(18, 30, 48, 0.92)", eyeStyle: "focused" },
  chatty:  { emoji: "😄", color: "#a78bfa", bg: "rgba(32, 22, 48, 0.92)", eyeStyle: "happy" },
  love:    { emoji: "🥰", color: "#f472b6", bg: "rgba(48, 18, 34, 0.92)", eyeStyle: "happy" },
  idea:    { emoji: "💡", color: "#fbbf24", bg: "rgba(46, 36, 12, 0.92)", eyeStyle: "wide" },
  chill:   { emoji: "😌", color: "#34d399", bg: "rgba(14, 38, 30, 0.92)", eyeStyle: "chill" }
};

const EMOTION_CYCLE_MS = 7500;

export function getNpcEmotion(npc, nowMs = Date.now()) {
  const pool = Array.isArray(npc?.emotions) && npc.emotions.length > 0
    ? npc.emotions
    : [npc?.emotion || "happy"];
  const shift = Number(npc?.offsetMs) || 0;
  const idx = Math.floor((nowMs + shift) / EMOTION_CYCLE_MS) % pool.length;
  const key = pool[idx] || "happy";
  const def = NPC_EMOTION_DEFS[key] || NPC_EMOTION_DEFS.happy;
  return {
    key,
    ...def
  };
}

/**
 * Draws a floating expressive emotion thought-bubble beside an NPC's head.
 * Coordinates (x, y) should be the NPC's feet position in canvas world pixels.
 */
export function drawNpcEmotionBadge(ctx, emotion, x, y, nowMs = Date.now(), opts = {}) {
  if (!emotion) return;
  const dir = opts.dir || "down";
  const seed = Number(opts.seed) || 0;
  const sideOffset = dir === "right" ? -18 : 18;
  const floatY = Math.sin(nowMs * 0.0042 + seed) * 2.1;
  const cx = x + sideOffset;
  const cy = y - 31 + floatY;
  const tailDir = sideOffset > 0 ? -1 : 1;

  ctx.save();

  // Tiny thought dots connecting head to mood bubble
  ctx.fillStyle = emotion.bg;
  ctx.strokeStyle = emotion.color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx + tailDir * 8.5, cy + 7.5, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx + tailDir * 12, cy + 10.5, 1.2, 0, Math.PI * 2);
  ctx.fill();

  // Outer pulse halo
  const pulse = 0.28 + Math.sin(nowMs * 0.005 + seed) * 0.14;
  ctx.fillStyle = emotion.color;
  ctx.globalAlpha = pulse;
  ctx.beginPath();
  ctx.arc(cx, cy, 11.2, 0, Math.PI * 2);
  ctx.fill();

  // Main emotion pill
  ctx.globalAlpha = 1;
  ctx.fillStyle = emotion.bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 9.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = emotion.color;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Expressive emoji
  ctx.font = `11px ${EMOJI_FONT}, ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emotion.emoji, cx, cy + 0.6);

  ctx.restore();
}

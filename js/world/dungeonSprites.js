// Procedural 2D vector sprites for Dungeon enemies, Bosses, Player HP bar, Death Loot Bags, Obstacles, and Attack Telegraphs.

const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";

function normalizeAngleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Pure hit check matching the exact single ground telegraph shape drawn by drawEnemyAttackTelegraph
export function isPointInAttackArea(px, py, ex, ey, angle, enemy, playerFootRadius = 0.24) {
  if (!enemy) return false;
  const shape = enemy.attackShape || "circle";
  const dx = px - ex;
  const dy = py - ey;
  const dist = Math.hypot(dx, dy);

  if (shape === "circle") {
    const r = (Number(enemy.attackRadius) || Number(enemy.attackRange) || 1.65) + playerFootRadius;
    return dist <= r;
  }

  if (shape === "cone") {
    const len = (Number(enemy.attackLength) || Number(enemy.attackRange) || 2.0) + playerFootRadius;
    if (dist > len) return false;
    if (dist <= 0.45) return true;
    const halfArc = (((Number(enemy.attackArcDeg) || 75) * Math.PI) / 180) * 0.5 + 0.12;
    const pAngle = Math.atan2(dy, dx);
    return Math.abs(normalizeAngleDiff(pAngle, angle)) <= halfArc;
  }

  if (shape === "line") {
    const len = (Number(enemy.attackLength) || Number(enemy.attackRange) || 2.3) + playerFootRadius;
    const halfW = ((Number(enemy.attackWidth) || 1.1) * 0.5) + playerFootRadius;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const forward = dx * cos + dy * sin;
    const perp = Math.abs(-dx * sin + dy * cos);
    return forward >= -0.25 && forward <= len && perp <= halfW;
  }

  return dist <= ((Number(enemy.attackRange) || 1.65) + playerFootRadius);
}

// Single unified ground indicator showing attack area, direction, and windup fill
export function drawEnemyAttackTelegraph(ctx, enemy, cx, cy, angle, progress, tileSize) {
  if (!enemy || progress <= 0) return;
  const p = Math.max(0.02, Math.min(1, progress));
  const shape = enemy.attackShape || "circle";
  const fillAlpha = (0.14 + p * 0.12).toFixed(2);
  const chargeAlpha = (0.28 + p * 0.42).toFixed(2);
  const borderAlpha = (0.55 + p * 0.4).toFixed(2);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  if (shape === "cone") {
    const r = (Number(enemy.attackLength) || Number(enemy.attackRange) || 2.0) * tileSize;
    const halfArc = (((Number(enemy.attackArcDeg) || 75) * Math.PI) / 180) * 0.5;

    // Full attack area footprint
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, -halfArc, halfArc);
    ctx.closePath();
    ctx.fillStyle = `rgba(231, 76, 60, ${fillAlpha})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 118, 92, ${borderAlpha})`;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Expanding charge fill inside the same cone
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r * p, -halfArc, halfArc);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 72, 56, ${chargeAlpha})`;
    ctx.fill();

    // Attack direction arrowhead at tip
    const tipX = Math.max(12, r - 6);
    ctx.fillStyle = `rgba(255, 224, 130, ${borderAlpha})`;
    ctx.beginPath();
    ctx.moveTo(tipX + 6, 0);
    ctx.lineTo(tipX - 6, -6);
    ctx.lineTo(tipX - 3, 0);
    ctx.lineTo(tipX - 6, 6);
    ctx.closePath();
    ctx.fill();
  } else if (shape === "line") {
    const len = (Number(enemy.attackLength) || Number(enemy.attackRange) || 2.3) * tileSize;
    const halfW = ((Number(enemy.attackWidth) || 1.1) * 0.5) * tileSize;

    // Full rectangular attack lane
    ctx.fillStyle = `rgba(231, 76, 60, ${fillAlpha})`;
    ctx.strokeStyle = `rgba(255, 118, 92, ${borderAlpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, -halfW, len, halfW * 2, 6);
    else ctx.rect(0, -halfW, len, halfW * 2);
    ctx.fill();
    ctx.stroke();

    // Advancing charge fill toward tip
    ctx.fillStyle = `rgba(255, 72, 56, ${chargeAlpha})`;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, -halfW, Math.max(4, len * p), halfW * 2, 6);
    else ctx.rect(0, -halfW, Math.max(4, len * p), halfW * 2);
    ctx.fill();

    // Directional chevron arrow
    const tipX = Math.max(12, len - 6);
    ctx.fillStyle = `rgba(255, 224, 130, ${borderAlpha})`;
    ctx.beginPath();
    ctx.moveTo(tipX + 6, 0);
    ctx.lineTo(tipX - 7, -7);
    ctx.lineTo(tipX - 3, 0);
    ctx.lineTo(tipX - 7, 7);
    ctx.closePath();
    ctx.fill();
  } else {
    // Circle AoE with directional pointer
    const r = (Number(enemy.attackRadius) || Number(enemy.attackRange) || 1.65) * tileSize;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(231, 76, 60, ${fillAlpha})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 118, 92, ${borderAlpha})`;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * p, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 72, 56, ${chargeAlpha})`;
    ctx.fill();

    // Attack direction indicator inside the circle
    const tipX = Math.max(12, r - 6);
    ctx.fillStyle = `rgba(255, 224, 130, ${borderAlpha})`;
    ctx.beginPath();
    ctx.moveTo(tipX + 5, 0);
    ctx.lineTo(tipX - 6, -5.5);
    ctx.lineTo(tipX - 3, 0);
    ctx.lineTo(tipX - 6, 5.5);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

export function drawDungeonObstacle(ctx, x, y, kind, palette = {}, tileSize = 32) {
  const accent = palette.accent || "#59d17a";
  const moss = palette.moss || "#2e7d32";
  ctx.save();

  // Cast shadow
  ctx.fillStyle = "rgba(0,0,0,0.34)";
  ctx.beginPath();
  ctx.ellipse(x + tileSize * 0.56, y + tileSize * 0.84, tileSize * 0.42, tileSize * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  if (kind === "log") {
    ctx.fillStyle = "#5d4037";
    ctx.strokeStyle = "#261712";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x + 3, y + 9, tileSize - 6, tileSize - 15, 6);
    else ctx.rect(x + 3, y + 9, tileSize - 6, tileSize - 15);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#8d6e63";
    ctx.beginPath();
    ctx.arc(x + tileSize - 7, y + 17, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = moss;
    ctx.fillRect(x + 8, y + 9, 10, 4);
  } else if (kind === "boulder") {
    ctx.fillStyle = "#546369";
    ctx.strokeStyle = "#222b2e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + tileSize - 6);
    ctx.lineTo(x + 7, y + 8);
    ctx.lineTo(x + tileSize * 0.55, y + 4);
    ctx.lineTo(x + tileSize - 4, y + 12);
    ctx.lineTo(x + tileSize - 5, y + tileSize - 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.beginPath();
    ctx.moveTo(x + 9, y + 10);
    ctx.lineTo(x + tileSize * 0.54, y + 6);
    ctx.lineTo(x + tileSize * 0.65, y + 13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = moss;
    ctx.fillRect(x + 8, y + 19, 8, 4);
  } else if (kind === "web_totem") {
    ctx.fillStyle = "#413352";
    ctx.fillRect(x + 7, y + 5, tileSize - 14, tileSize - 9);
    ctx.fillStyle = "#291f36";
    ctx.fillRect(x + tileSize - 11, y + 5, 4, tileSize - 9);
    ctx.strokeStyle = "rgba(240, 225, 255, 0.72)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x + 5, y + 5); ctx.lineTo(x + tileSize - 5, y + 18);
    ctx.moveTo(x + tileSize - 5, y + 5); ctx.lineTo(x + 5, y + 18);
    ctx.stroke();
    ctx.fillStyle = "#e056fd";
    ctx.beginPath();
    ctx.arc(x + tileSize / 2, y + 12, 3, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "corrupted_stump") {
    ctx.fillStyle = "#3e2723";
    ctx.strokeStyle = "#180d0a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + tileSize - 5);
    ctx.lineTo(x + 8, y + 7);
    ctx.lineTo(x + tileSize - 8, y + 7);
    ctx.lineTo(x + tileSize - 4, y + tileSize - 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ff7043";
    ctx.beginPath();
    ctx.ellipse(x + tileSize / 2, y + 8, 7, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "altar_stone" || kind === "emerald_obelisk") {
    const isObelisk = kind === "emerald_obelisk";
    ctx.fillStyle = isObelisk ? "#3b4d42" : "#445c59";
    ctx.fillRect(x + 5, y + tileSize - 8, tileSize - 10, 5);
    ctx.fillStyle = isObelisk ? "#557060" : "#567572";
    ctx.beginPath();
    ctx.moveTo(x + 7, y + tileSize - 8);
    ctx.lineTo(x + (isObelisk ? 10 : 7), y + 3);
    ctx.lineTo(x + tileSize - (isObelisk ? 10 : 7), y + 3);
    ctx.lineTo(x + tileSize - 7, y + tileSize - 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(x + tileSize / 2 - 2, y + 9, 4, 11);
  } else if (kind === "maze_wall") {
    ctx.fillStyle = palette.wallB || "#253028";
    ctx.fillRect(x + 1, y + 6, tileSize - 2, tileSize - 6);
    ctx.fillStyle = palette.wallA || "#3a493e";
    ctx.fillRect(x + 1, y + 2, tileSize - 2, tileSize - 10);
    ctx.fillStyle = palette.wallTop || "#5a6e60";
    ctx.fillRect(x + 2, y + 1, tileSize - 4, 7);
    ctx.fillStyle = moss;
    ctx.fillRect(x + 4, y + 2, 10, 4);
    ctx.fillRect(x + tileSize - 12, y + 4, 6, 3);
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 1.5, y + 1.5, tileSize - 3, tileSize - 3);
  } else if (kind === "crystal_pillar" || kind === "quartz_cluster") {
    const isCluster = kind === "quartz_cluster";
    ctx.fillStyle = "#1d3557";
    ctx.fillRect(x + 6, y + tileSize - 8, tileSize - 12, 5);
    ctx.fillStyle = isCluster ? "#38bdf8" : "#818cf8";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 7, y + tileSize - 7);
    ctx.lineTo(x + 9, y + 6);
    ctx.lineTo(x + tileSize * 0.5, y + 1);
    ctx.lineTo(x + tileSize - 9, y + 7);
    ctx.lineTo(x + tileSize - 7, y + tileSize - 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#bae6fd";
    ctx.beginPath();
    ctx.moveTo(x + 11, y + tileSize - 9);
    ctx.lineTo(x + tileSize * 0.5, y + 3);
    ctx.lineTo(x + tileSize * 0.56, y + tileSize - 9);
    ctx.closePath();
    ctx.fill();
    if (isCluster) {
      ctx.fillStyle = "#c084fc";
      ctx.beginPath();
      ctx.moveTo(x + 4, y + tileSize - 6);
      ctx.lineTo(x + 6, y + 13);
      ctx.lineTo(x + 12, y + tileSize - 6);
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === "obsidian_pillar" || kind === "lava_brazier") {
    if (kind === "lava_brazier") {
      ctx.fillStyle = "#2b2124";
      ctx.fillRect(x + 6, y + 12, tileSize - 12, tileSize - 16);
      ctx.fillStyle = "#4a383c";
      ctx.beginPath();
      ctx.ellipse(x + tileSize / 2, y + 12, 11, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ff6b2b";
      ctx.beginPath();
      ctx.ellipse(x + tileSize / 2, y + 11, 8, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.moveTo(x + tileSize / 2 - 4, y + 11);
      ctx.lineTo(x + tileSize / 2, y + 2);
      ctx.lineTo(x + tileSize / 2 + 4, y + 11);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = "#1c1917";
      ctx.fillRect(x + 6, y + tileSize - 8, tileSize - 12, 5);
      ctx.fillStyle = "#292524";
      ctx.strokeStyle = "#0c0a09";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x + 7, y + tileSize - 7);
      ctx.lineTo(x + 9, y + 3);
      ctx.lineTo(x + tileSize - 9, y + 3);
      ctx.lineTo(x + tileSize - 7, y + tileSize - 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#fb7185";
      ctx.fillRect(x + tileSize / 2 - 1.5, y + 7, 3, 13);
    }
  } else {
    // Classic "pillar" or "ruin_pillar"
    ctx.fillStyle = "#3a483e";
    ctx.fillRect(x + 5, y + tileSize - 9, tileSize - 10, 6);
    ctx.fillStyle = "#5c7062";
    ctx.fillRect(x + 7, y + 6, tileSize - 18, tileSize - 14);
    ctx.fillStyle = "#36453b";
    ctx.fillRect(x + tileSize - 11, y + 4, 5, tileSize - 12);
    ctx.fillStyle = "#778c7e";
    ctx.fillRect(x + 6, y + 1, tileSize - 12, 6);
    ctx.fillStyle = moss;
    ctx.fillRect(x + 7, y + 1, 11, 5);
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x + 12, y + 11, 2, 10);
    ctx.globalAlpha = 1;
  }

  ctx.restore();
}

// Draws glowing arcane conduit lines connecting puzzle nodes to coupled nodes and locked gates
export function drawDungeonPuzzleConduits(ctx, puzzle, time, tileSize = 32) {
  if (!puzzle || !Array.isArray(puzzle.nodes)) return;
  const gates = puzzle.gates || [];
  const midGate = gates.length > 0 ? gates[Math.floor(gates.length / 2)] : null;
  const gx = midGate ? (midGate.x + 0.5) * tileSize : null;
  const gy = midGate ? (midGate.y + 0.5) * tileSize : null;
  const flow = 0.5 + Math.sin(time * 4.5) * 0.25;

  ctx.save();
  ctx.lineCap = "round";

  // Linked toggle pairs
  if (puzzle.mode === "toggle") {
    const byId = new Map(puzzle.nodes.map((n) => [n.id, n]));
    for (const node of puzzle.nodes) {
      if (!Array.isArray(node.toggles)) continue;
      for (const tid of node.toggles) {
        if (tid === node.id) continue;
        const target = byId.get(tid);
        if (!target) continue;
        ctx.strokeStyle = node.active ? "rgba(89, 209, 122, 0.34)" : "rgba(56, 189, 248, 0.26)";
        ctx.lineWidth = 2.2;
        if (ctx.setLineDash) ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo((node.x + 0.5) * tileSize, (node.y + 0.5) * tileSize);
        ctx.lineTo((target.x + 0.5) * tileSize, (target.y + 0.5) * tileSize);
        ctx.stroke();
      }
    }
  }

  // Conduits toward gate center
  if (gx !== null && gy !== null && !puzzle.solved) {
    if (ctx.setLineDash) ctx.setLineDash([6, 6]);
    for (const node of puzzle.nodes) {
      const nx = (node.x + 0.5) * tileSize;
      const ny = (node.y + 0.5) * tileSize;
      ctx.strokeStyle = node.active
        ? `rgba(89, 209, 122, ${(0.45 * flow + 0.15).toFixed(2)})`
        : `rgba(245, 197, 24, ${(0.24 * flow + 0.08).toFixed(2)})`;
      ctx.lineWidth = node.active ? 2.4 : 1.6;
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(gx, gy);
      ctx.stroke();
    }
  }

  if (ctx.setLineDash) ctx.setLineDash([]);
  ctx.restore();
}

export function drawDungeonPuzzleSwitch(ctx, cx, cy, node, time, tileSize = 32, modeOrSeq = false, puzzleMeta = null) {
  const mode = typeof modeOrSeq === "string"
    ? modeOrSeq
    : modeOrSeq
      ? "sequence"
      : (puzzleMeta?.mode || "all");
  const isSequence = mode === "sequence";
  const isCycle = mode === "cycle";
  const isToggle = mode === "toggle";
  const active = !!node.active;
  const orderNum = Number(node.order) || 1;
  const pulse = 0.72 + Math.sin(time * 4.8 + orderNum) * 0.28;

  const CYCLE_COLORS = ["#fb7185", "#38bdf8", "#4ade80"];
  const cycleIdx = Math.max(0, Number(node.state) || 0);
  const targetIdx = Math.max(0, Number(node.targetState) || 0);
  const icons = puzzleMeta?.cycleIcons || ["🔥", "💎", "🌿"];

  const primaryCol = active
    ? "#2ecc71"
    : isCycle
      ? CYCLE_COLORS[cycleIdx % CYCLE_COLORS.length]
      : isToggle
        ? "#38bdf8"
        : "#f5c518";
  const glowRgba = active
    ? `rgba(46, 204, 113, ${(0.34 * pulse).toFixed(2)})`
    : isToggle
      ? `rgba(56, 189, 248, ${(0.32 * pulse).toFixed(2)})`
      : isCycle
        ? `rgba(251, 191, 36, ${(0.3 * pulse).toFixed(2)})`
        : `rgba(245, 197, 24, ${(0.34 * pulse).toFixed(2)})`;

  ctx.save();

  // Large prominent floor rune beacon ring so the activity zone is clearly visible from afar
  ctx.fillStyle = glowRgba;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, tileSize * 0.72, tileSize * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy + 2);
  ctx.strokeStyle = active ? "rgba(110, 255, 175, 0.85)" : `${primaryCol}cc`;
  ctx.lineWidth = 1.8;
  if (ctx.setLineDash) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.ellipse(0, 0, tileSize * 0.66, tileSize * 0.46, time * (active ? 0.6 : 1.1) % (Math.PI * 2), 0, Math.PI * 2);
  ctx.stroke();
  if (ctx.setLineDash) ctx.setLineDash([]);
  ctx.restore();

  // Stone socket base
  ctx.fillStyle = "#1e293b";
  ctx.strokeStyle = active ? "#59d17a" : primaryCol;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(cx - 14, cy - 11, 28, 22, 6);
  else ctx.rect(cx - 14, cy - 11, 28, 22);
  ctx.fill();
  ctx.stroke();

  // Inner glowing crystal/rune core
  ctx.fillStyle = active ? "#22c55e" : isCycle ? primaryCol : "#334155";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(cx - 10, cy - 8, 20, 15, 4);
  else ctx.rect(cx - 10, cy - 8, 20, 15);
  ctx.fill();

  const ROMANS = ["I", "II", "III", "IV", "V"];
  const badgeText = isSequence
    ? (ROMANS[orderNum - 1] || String(orderNum))
    : isCycle
      ? (icons[cycleIdx % icons.length] || "◆")
      : isToggle
        ? (active ? "✦" : "◈")
        : "◆";

  ctx.font = `800 11px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(badgeText, cx, cy);

  // Floating activity indicator & target emblem above inactive/unaligned nodes
  if (!active) {
    const bobY = cy - 22 + Math.sin(time * 5.2 + orderNum) * 3;
    ctx.fillStyle = primaryCol;
    ctx.beginPath();
    ctx.moveTo(cx, bobY + 6);
    ctx.lineTo(cx - 5, bobY - 1);
    ctx.lineTo(cx + 5, bobY - 1);
    ctx.closePath();
    ctx.fill();

    if (isCycle) {
      const targetSym = icons[targetIdx % icons.length] || "💎";
      ctx.font = `700 10px ${UI_FONT}`;
      ctx.fillStyle = "rgba(10, 16, 24, 0.85)";
      ctx.fillRect(cx - 16, bobY - 17, 32, 13);
      ctx.fillStyle = "#fde047";
      ctx.fillText(`→${targetSym}`, cx, bobY - 10);
    }
  } else {
    ctx.font = `800 9px ${UI_FONT}`;
    ctx.fillStyle = "#86efac";
    ctx.fillText("✓", cx + 11, cy - 11);
  }

  ctx.restore();
}

export function drawDungeonRuneGate(ctx, x, y, open, time, tileSize = 32) {
  ctx.save();
  if (open) {
    ctx.fillStyle = "rgba(89, 209, 122, 0.18)";
    ctx.fillRect(x + 2, y + 6, tileSize - 4, tileSize - 10);
    ctx.strokeStyle = "rgba(89, 209, 122, 0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 3, y + 7, tileSize - 6, tileSize - 12);
    ctx.restore();
    return;
  }

  const pulse = 0.6 + Math.sin(time * 4) * 0.3;
  ctx.fillStyle = "#37474f";
  ctx.fillRect(x + 1, y + 2, tileSize - 2, tileSize - 4);
  ctx.fillStyle = "#263238";
  ctx.fillRect(x + 4, y + 6, tileSize - 8, tileSize - 10);

  // Iron rune bars
  ctx.fillStyle = "#78909c";
  ctx.fillRect(x + 6, y + 3, 3, tileSize - 6);
  ctx.fillRect(x + tileSize / 2 - 1.5, y + 3, 3, tileSize - 6);
  ctx.fillRect(x + tileSize - 9, y + 3, 3, tileSize - 6);

  // Glowing lock seal
  ctx.fillStyle = `rgba(255, 82, 82, ${pulse})`;
  ctx.beginPath();
  ctx.arc(x + tileSize / 2, y + tileSize / 2, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawPlayerDungeonHpBar(ctx, cx, topY, hp, maxHp) {
  const safeMax = Math.max(1, Number(maxHp) || 120);
  const safeHp = Math.max(0, Math.min(safeMax, Number(hp) || 0));
  const ratio = safeHp / safeMax;

  const w = 52;
  const h = 8;
  const x = cx - w / 2;
  const y = topY;

  ctx.save();
  ctx.fillStyle = "rgba(8, 16, 12, 0.88)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - 1, y - 1, w + 2, h + 2, 4);
  else ctx.rect(x - 1, y - 1, w + 2, h + 2);
  ctx.fill();

  const barColor = ratio > 0.5 ? "#2ecc71" : ratio > 0.25 ? "#f39c12" : "#e74c3c";
  if (safeHp > 0) {
    ctx.fillStyle = barColor;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, Math.max(4, w * ratio), h, 3);
    else ctx.rect(x, y, Math.max(4, w * ratio), h);
    ctx.fill();
  }

  ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
  ctx.fillRect(x + 1, y + 1, Math.max(0, w * ratio - 2), 2);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - 1, y - 1, w + 2, h + 2, 4);
  else ctx.rect(x - 1, y - 1, w + 2, h + 2);
  ctx.stroke();

  ctx.font = `800 9.5px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.85)";
  ctx.fillText(`❤️ ${safeHp}/${safeMax}`, cx + 0.8, y - 6.2);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`❤️ ${safeHp}/${safeMax}`, cx, y - 7);
  ctx.restore();
}

export function drawDungeonDropBag(ctx, drop, cx, cy, time, isMine) {
  const pulse = 0.6 + Math.sin(time * 4.5) * 0.35;
  ctx.save();

  ctx.fillStyle = isMine
    ? `rgba(217, 83, 79, ${0.28 * pulse})`
    : `rgba(245, 197, 24, ${0.34 * pulse})`;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 8, 18, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath();
  ctx.ellipse(cx, cy + 7, 13, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isMine ? "#6b3838" : "#8b5a2b";
  ctx.strokeStyle = isMine ? "#ff8e8b" : "#f5c518";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(cx, cy + 1, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#c89d54";
  ctx.fillRect(cx - 5, cy - 10, 10, 4);
  ctx.fillStyle = "#5c3a1d";
  ctx.beginPath();
  ctx.moveTo(cx - 6, cy - 10);
  ctx.lineTo(cx - 8, cy - 15);
  ctx.lineTo(cx + 8, cy - 15);
  ctx.lineTo(cx + 6, cy - 10);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(cx, cy + 1, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1b1500";
  ctx.fillRect(cx - 2.2, cy, 1.4, 1.4);
  ctx.fillRect(cx + 0.8, cy, 1.4, 1.4);

  ctx.restore();
}

export function drawDungeonEnemy(ctx, enemy, cx, cy, time, opts = {}) {
  const { isFocused = false, lungeX = 0, lungeY = 0, facing = 1 } = opts;
  const isBoss = !!enemy.isBoss;
  const isMiniBoss = !!enemy.isMiniBoss;
  const scale = isBoss ? 1.48 : isMiniBoss ? 1.24 : 1.0;

  const px = cx + lungeX;
  const py = cy + lungeY;
  const bob = Math.sin(time * 4.2 + (enemy.x || 0) * 1.7) * 1.8;

  ctx.save();

  // Target lock highlight
  if (isFocused) {
    ctx.strokeStyle = "#f5c518";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 11 * scale, 18 * scale, 8 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Boss rune circle
  if (isBoss) {
    ctx.fillStyle = `rgba(245, 197, 24, ${0.14 + Math.sin(time * 3) * 0.06})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 10, 28, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(89, 209, 122, 0.6)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Drop shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
  ctx.beginPath();
  ctx.ellipse(px, cy + 11 * scale, 13 * scale, 5.2 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(px, py + bob);
  ctx.scale(scale * facing, scale);

  const kind = enemy.kind || "moss_slime";

  if (kind === "moss_slime" || kind === "quartz_slime" || kind === "magma_slime") {
    drawSlime(ctx, time, kind === "quartz_slime" ? "quartz" : kind === "magma_slime" ? "magma" : "moss");
  } else if (kind === "wild_boar") {
    drawBoar(ctx);
  } else if (kind === "shadow_bat") {
    drawBat(ctx, time);
  } else if (kind === "canopy_spider" || kind === "spider_queen" || kind === "crystal_spider") {
    drawSpider(ctx, time, kind === "spider_queen", kind === "crystal_spider");
  } else if (kind === "forest_wolf" || kind === "alpha_wolf" || kind === "cave_stalker" || kind === "ash_hound") {
    drawWolf(ctx, time, kind === "alpha_wolf", kind);
  } else if (kind === "goblin_scout" || kind === "goblin_guard" || kind === "goblin_shaman") {
    drawGoblin(ctx, kind);
  } else if (kind === "ember_imp") {
    drawImp(ctx, time);
  } else if (kind === "forest_wisp" || kind === "prism_elemental" || kind === "lava_elemental") {
    drawWisp(ctx, time, kind);
  } else if (kind === "quartz_golem" || kind === "crystal_sentinel" || kind === "inferno_golem") {
    drawGolem(ctx, time, kind);
  } else if (kind === "obsidian_knight") {
    drawObsidianKnight(ctx);
  } else if (kind === "crystal_dragon") {
    drawCrystalDragon(ctx, time);
  } else if (kind === "obsidian_overlord") {
    drawObsidianOverlord(ctx, time);
  } else if (kind === "elder_forest_guardian") {
    drawElderBoss(ctx, time);
  } else {
    drawTreant(ctx, kind === "dark_treant");
  }

  ctx.restore();

  // Enemy HP Bar above sprite
  const barW = isBoss ? 48 : 32;
  const barH = isBoss ? 6 : 5;
  const bx = px - barW / 2;
  const by = py - (isBoss ? 34 : 23) + bob;
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.78)";
  ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
  const ratio = Math.max(0, Math.min(1, enemy.hp / Math.max(1, enemy.maxHp)));
  ctx.fillStyle = isBoss ? "#f5c518" : "#e74c3c";
  ctx.fillRect(bx, by, Math.max(2, barW * ratio), barH);
  ctx.restore();
}

function drawSlime(ctx, time, variant = "moss") {
  const squish = 1 + Math.sin(time * 5) * 0.06;
  ctx.save();
  ctx.scale(squish, 2 - squish);
  const grad = ctx.createRadialGradient(-3, -4, 2, 0, 2, 14);
  if (variant === "quartz") {
    grad.addColorStop(0, "#bae6fd");
    grad.addColorStop(1, "#0284c7");
  } else if (variant === "magma") {
    grad.addColorStop(0, "#fde047");
    grad.addColorStop(1, "#dc2626");
  } else {
    grad.addColorStop(0, "#7cf59b");
    grad.addColorStop(1, "#1e7a3b");
  }
  ctx.fillStyle = grad;
  ctx.strokeStyle = variant === "quartz" ? "#0c4a6e" : variant === "magma" ? "#450a0a" : "#0b2e16";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-12, 8);
  ctx.quadraticCurveTo(-13, -10, 0, -11);
  ctx.quadraticCurveTo(13, -10, 12, 8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = variant === "quartz" ? "#38bdf8" : variant === "magma" ? "#fb923c" : "#59d17a";
  ctx.beginPath();
  if (variant === "quartz") {
    ctx.moveTo(-4, -10); ctx.lineTo(0, -17); ctx.lineTo(4, -10);
  } else {
    ctx.ellipse(2, -13, 5, 2.5, -0.4, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.fillStyle = variant === "magma" ? "#fef08a" : "#ff4d4d";
  ctx.fillRect(-6, -2, 3.5, 3);
  ctx.fillRect(2.5, -2, 3.5, 3);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-5, -1.5, 1.2, 1.2);
  ctx.fillRect(3.5, -1.5, 1.2, 1.2);
  ctx.restore();
}

function drawBoar(ctx) {
  ctx.fillStyle = "#3b2316";
  ctx.fillRect(-9, 5, 4, 6);
  ctx.fillRect(4, 5, 4, 6);

  ctx.fillStyle = "#6e4228";
  ctx.strokeStyle = "#24130a";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, 1, 13, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#3a2114";
  ctx.beginPath();
  ctx.ellipse(-2, -6, 8, 3.5, -0.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#d99b82";
  ctx.beginPath();
  ctx.ellipse(11, 2, 4.5, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fff9e6";
  ctx.beginPath();
  ctx.moveTo(9, 4);
  ctx.quadraticCurveTo(16, 4, 15, -2);
  ctx.lineTo(12.5, 1);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ff3b3b";
  ctx.beginPath();
  ctx.arc(6, -2, 2, 0, Math.PI * 2);
  ctx.fill();
}

function drawBat(ctx, time) {
  const flap = Math.sin(time * 14) * 5;
  ctx.fillStyle = "#312e81";
  ctx.strokeStyle = "#0f0d26";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-3, -2);
  ctx.quadraticCurveTo(-12, -11 + flap, -16, -2 + flap);
  ctx.lineTo(-10, 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(3, -2);
  ctx.quadraticCurveTo(12, -11 + flap, 16, -2 + flap);
  ctx.lineTo(10, 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#4338ca";
  ctx.beginPath();
  ctx.ellipse(0, -1, 6, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-4, -6); ctx.lineTo(-6, -12); ctx.lineTo(-1, -7);
  ctx.moveTo(4, -6); ctx.lineTo(6, -12); ctx.lineTo(1, -7);
  ctx.fill();

  ctx.fillStyle = "#f472b6";
  ctx.fillRect(-3.2, -3, 2, 2);
  ctx.fillRect(1.2, -3, 2, 2);
}

function drawSpider(ctx, time, isQueen, isCrystal = false) {
  ctx.strokeStyle = isQueen ? "#2d1338" : isCrystal ? "#0e7490" : "#181a1c";
  ctx.lineWidth = 2.2;
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 4; i++) {
      const wiggle = Math.sin(time * 9 + i * 1.3 + side) * 1.8;
      const startY = -3 + i * 2.5;
      const kneeX = side * (11 + (i % 2) * 2);
      const kneeY = startY - 5 + wiggle * 0.4;
      const footX = side * (15 + (i % 2) * 2);
      const footY = startY + 5 + wiggle;
      ctx.beginPath();
      ctx.moveTo(side * 4, startY);
      ctx.lineTo(kneeX, kneeY);
      ctx.lineTo(footX, footY);
      ctx.stroke();
    }
  }

  ctx.fillStyle = isQueen ? "#4a1c5c" : isCrystal ? "#155e75" : "#272b30";
  ctx.strokeStyle = "#0e0f12";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(0, -3, 9, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isQueen ? "#e056fd" : isCrystal ? "#67e8f9" : "#c0392b";
  ctx.beginPath();
  ctx.arc(0, -4, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isQueen ? "#381447" : isCrystal ? "#083344" : "#1d2024";
  ctx.beginPath();
  ctx.arc(0, 5, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isCrystal ? "#38bdf8" : "#ff2e4c";
  for (const ex of [-3, -1, 1, 3]) {
    ctx.beginPath();
    ctx.arc(ex, 6.5, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWolf(ctx, time, isAlpha, kind = "forest_wolf") {
  const isAsh = kind === "ash_hound";
  const isCave = kind === "cave_stalker";
  const wag = Math.sin(time * 8) * 2;
  ctx.strokeStyle = isAsh ? "#f97316" : isCave ? "#818cf8" : isAlpha ? "#b8860b" : "#5a6670";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-10, 2);
  ctx.quadraticCurveTo(-16, -2 + wag, -14, -6 + wag);
  ctx.stroke();

  ctx.fillStyle = isAsh ? "#431407" : isCave ? "#312e81" : isAlpha ? "#464d57" : "#687480";
  ctx.strokeStyle = "#1a2026";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(-1, 3, 11, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isAsh ? "#7c2d12" : isCave ? "#4338ca" : isAlpha ? "#373e47" : "#596570";
  ctx.beginPath();
  ctx.arc(7, -3, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isAsh ? "#fb923c" : isCave ? "#a5b4fc" : isAlpha ? "#f5c518" : "#49535c";
  ctx.beginPath();
  ctx.moveTo(3, -8); ctx.lineTo(5, -15); ctx.lineTo(8, -8);
  ctx.moveTo(8, -8); ctx.lineTo(11, -15); ctx.lineTo(12, -7);
  ctx.fill();

  ctx.fillStyle = isAsh ? "#9a3412" : "#8a96a3";
  ctx.beginPath();
  ctx.ellipse(12, -1, 4.5, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(12, 1, 1.5, 2.5);

  ctx.fillStyle = isAsh ? "#fef08a" : isAlpha ? "#ff3838" : "#ffd32a";
  ctx.beginPath();
  ctx.arc(9, -4, 1.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawGoblin(ctx, kind) {
  const isShaman = kind === "goblin_shaman";
  const isGuard = kind === "goblin_guard";

  ctx.fillStyle = isShaman ? "#5b2c6f" : "#6d4c3d";
  ctx.strokeStyle = "#1b1410";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(-7, -1, 14, 12, 4) : ctx.rect(-7, -1, 14, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#4fa34d";
  ctx.beginPath();
  ctx.moveTo(-6, -7); ctx.lineTo(-14, -10); ctx.lineTo(-6, -4);
  ctx.moveTo(6, -7); ctx.lineTo(14, -10); ctx.lineTo(6, -4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#5bbd58";
  ctx.beginPath();
  ctx.arc(0, -6, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#ffe600";
  ctx.fillRect(-4, -8, 2.8, 2.5);
  ctx.fillRect(1.2, -8, 2.8, 2.5);

  if (isGuard) {
    ctx.fillStyle = "#795548";
    ctx.strokeStyle = "#d4ac0d";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(-9, 3, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.strokeStyle = "#8d6e63";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(9, 10);
  ctx.lineTo(11, -13);
  ctx.stroke();

  if (isShaman) {
    ctx.fillStyle = "#59d17a";
    ctx.beginPath();
    ctx.arc(11, -14, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "#cfd8dc";
    ctx.beginPath();
    ctx.moveTo(9, -12); ctx.lineTo(11.5, -18); ctx.lineTo(13, -12);
    ctx.closePath();
    ctx.fill();
  }
}

function drawImp(ctx, time) {
  ctx.fillStyle = "#991b1b";
  ctx.strokeStyle = "#290707";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-6, -1, 12, 11, 4);
  else ctx.rect(-6, -1, 12, 11);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.arc(0, -6, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fde047";
  ctx.beginPath();
  ctx.moveTo(-4, -11); ctx.lineTo(-8, -17); ctx.lineTo(-1, -12);
  ctx.moveTo(4, -11); ctx.lineTo(8, -17); ctx.lineTo(1, -12);
  ctx.fill();

  ctx.fillStyle = "#fef08a";
  ctx.fillRect(-3.8, -8, 2.5, 2.3);
  ctx.fillRect(1.3, -8, 2.5, 2.3);

  ctx.strokeStyle = "#f97316";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(8, 8);
  ctx.lineTo(10, -14 + Math.sin(time * 8) * 1.5);
  ctx.stroke();
  ctx.fillStyle = "#fde047";
  ctx.beginPath();
  ctx.arc(10, -15, 2.8, 0, Math.PI * 2);
  ctx.fill();
}

function drawWisp(ctx, time, kind = "forest_wisp") {
  const isPrism = kind === "prism_elemental";
  const isLava = kind === "lava_elemental";
  const glow = 0.75 + Math.sin(time * 6) * 0.25;
  ctx.fillStyle = isPrism
    ? `rgba(103, 232, 249, ${0.32 * glow})`
    : isLava
      ? `rgba(251, 146, 60, ${0.32 * glow})`
      : `rgba(46, 213, 115, ${0.28 * glow})`;
  ctx.beginPath();
  ctx.arc(0, -3, 14, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isPrism ? "#38bdf8" : isLava ? "#ea580c" : "#1abc9c";
  ctx.beginPath();
  ctx.moveTo(-7, 0);
  ctx.quadraticCurveTo(0, 14 + Math.sin(time * 7) * 3, 7, 0);
  ctx.arc(0, -3, 8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isPrism ? "#e0f2fe" : isLava ? "#fef08a" : "#e8f8f5";
  ctx.beginPath();
  ctx.ellipse(0, -3, 6, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isLava ? "#7c2d12" : "#0b241d";
  ctx.fillRect(-3.5, -5, 2.3, 3);
  ctx.fillRect(1.2, -5, 2.3, 3);
}

function drawGolem(ctx, time, kind) {
  const isInferno = kind === "inferno_golem";
  const isSentinel = kind === "crystal_sentinel";
  ctx.fillStyle = isInferno ? "#44403c" : "#475569";
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-12, -8, 24, 19, 5);
  else ctx.rect(-12, -8, 24, 19);
  ctx.fill();
  ctx.stroke();

  const coreCol = isInferno ? "#fb923c" : isSentinel ? "#c084fc" : "#38bdf8";
  ctx.fillStyle = coreCol;
  ctx.beginPath();
  ctx.arc(0, 1, 4.5 + Math.sin(time * 5) * 0.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isInferno ? "#292524" : "#334155";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-7, -16, 14, 9, 3);
  else ctx.rect(-7, -16, 14, 9);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isInferno ? "#fde047" : "#67e8f9";
  ctx.fillRect(-4, -13, 2.8, 2.2);
  ctx.fillRect(1.2, -13, 2.8, 2.2);
}

function drawObsidianKnight(ctx) {
  ctx.fillStyle = "#1c1917";
  ctx.strokeStyle = "#09090b";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-9, -4, 18, 15, 4);
  else ctx.rect(-9, -4, 18, 15);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#292524";
  ctx.beginPath();
  ctx.arc(0, -9, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#ef4444";
  ctx.beginPath();
  ctx.moveTo(-2, -15); ctx.lineTo(0, -22); ctx.lineTo(5, -14);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#fb923c";
  ctx.fillRect(-4, -10, 8, 2);

  ctx.strokeStyle = "#f43f5e";
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(10, 8);
  ctx.lineTo(14, -15);
  ctx.stroke();
}

function drawTreant(ctx, isDark) {
  ctx.fillStyle = isDark ? "#3b2621" : "#5d4037";
  ctx.strokeStyle = "#1a110e";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-9, 10);
  ctx.lineTo(-6, -6);
  ctx.lineTo(6, -6);
  ctx.lineTo(9, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDark ? "#1e5631" : "#2e7d32";
  for (const [cx, cy, r] of [[-8, -6, 6.5], [8, -6, 6.5], [0, -10, 10]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = isDark ? "#ff5252" : "#ffca28";
  ctx.fillRect(-4, -3, 2.5, 2.5);
  ctx.fillRect(1.5, -3, 2.5, 2.5);
}

function drawElderBoss(ctx, time) {
  ctx.fillStyle = "#3e2723";
  ctx.strokeStyle = "#120a07";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-12, 11);
  ctx.lineTo(-9, -8);
  ctx.lineTo(9, -8);
  ctx.lineTo(12, 11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const pulse = 0.7 + Math.sin(time * 4.5) * 0.3;
  ctx.fillStyle = `rgba(89, 209, 122, ${pulse})`;
  ctx.beginPath();
  ctx.arc(0, 2, 4.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1b5e20";
  for (const [cx, cy, r] of [[-10, -7, 7], [10, -7, 7], [0, -12, 11]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.strokeStyle = "#d7ccc8";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-6, -15); ctx.lineTo(-14, -22); ctx.lineTo(-12, -26);
  ctx.moveTo(6, -15); ctx.lineTo(14, -22); ctx.lineTo(12, -26);
  ctx.stroke();

  ctx.fillStyle = "#f5c518";
  ctx.beginPath();
  ctx.moveTo(-5, -18);
  ctx.lineTo(-6, -24);
  ctx.lineTo(-2, -20);
  ctx.lineTo(0, -25);
  ctx.lineTo(2, -20);
  ctx.lineTo(6, -24);
  ctx.lineTo(5, -18);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#ff1744";
  ctx.fillRect(-5, -6, 3.2, 2.8);
  ctx.fillRect(1.8, -6, 3.2, 2.8);
}

function drawCrystalDragon(ctx, time) {
  const wingBeat = Math.sin(time * 7) * 4;
  ctx.fillStyle = "#0284c7";
  ctx.strokeStyle = "#082f49";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-6, -4);
  ctx.lineTo(-20, -14 + wingBeat);
  ctx.lineTo(-15, 4 + wingBeat * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(6, -4);
  ctx.lineTo(20, -14 + wingBeat);
  ctx.lineTo(15, 4 + wingBeat * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0ea5e9";
  ctx.beginPath();
  ctx.ellipse(0, 1, 11, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.beginPath();
  ctx.arc(0, -10, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#e0f2fe";
  ctx.beginPath();
  ctx.moveTo(-5, -15); ctx.lineTo(-8, -24); ctx.lineTo(-1, -17);
  ctx.moveTo(0, -16); ctx.lineTo(0, -26); ctx.lineTo(3, -16);
  ctx.moveTo(5, -15); ctx.lineTo(8, -24); ctx.lineTo(2, -17);
  ctx.fill();

  ctx.fillStyle = "#67e8f9";
  ctx.beginPath();
  ctx.arc(0, 1, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#fde047";
  ctx.fillRect(-4, -12, 2.8, 2.4);
  ctx.fillRect(1.2, -12, 2.8, 2.4);
}

function drawObsidianOverlord(ctx, time) {
  const aura = 0.65 + Math.sin(time * 5) * 0.25;
  ctx.strokeStyle = `rgba(251, 146, 60, ${aura})`;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, -2, 17, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "#1c1917";
  ctx.strokeStyle = "#09090b";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-13, 12);
  ctx.lineTo(-10, -8);
  ctx.lineTo(10, -8);
  ctx.lineTo(13, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f97316";
  ctx.beginPath();
  ctx.arc(0, 2, 4.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#292524";
  ctx.beginPath();
  ctx.arc(0, -12, 8.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fbbf24";
  ctx.beginPath();
  ctx.moveTo(-6, -16); ctx.lineTo(-13, -25); ctx.lineTo(-2, -19);
  ctx.moveTo(6, -16); ctx.lineTo(13, -25); ctx.lineTo(2, -19);
  ctx.fill();

  ctx.strokeStyle = "#fb7185";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(12, 9);
  ctx.lineTo(17, -20);
  ctx.stroke();

  ctx.fillStyle = "#fde047";
  ctx.fillRect(-4.5, -13, 3.2, 2.4);
  ctx.fillRect(1.3, -13, 3.2, 2.4);
}

/** Draw cracked stone wall with subtle glowing rune seam (closed) or arched doorway (opened). */
export function drawDungeonSecretWall(ctx, x, y, opened, time, palette = {}, tileSize = 32) {
  ctx.save();
  if (opened) {
    // Glowing archway threshold on floor
    ctx.fillStyle = "rgba(103, 232, 249, 0.18)";
    ctx.fillRect(x + 2, y + 4, tileSize - 4, tileSize - 6);
    ctx.fillStyle = palette.wallA || "#38473c";
    ctx.fillRect(x + 1, y + 2, 5, tileSize - 2);
    ctx.fillRect(x + tileSize - 6, y + 2, 5, tileSize - 2);
    ctx.fillStyle = "#67e8f9";
    ctx.globalAlpha = 0.65 + Math.sin(time * 4) * 0.25;
    ctx.fillRect(x + 2, y + 8, 2, 8);
    ctx.fillRect(x + tileSize - 4, y + 8, 2, 8);
    ctx.restore();
    return;
  }

  // Closed cracked wall
  ctx.fillStyle = palette.wallB || "#253028";
  ctx.fillRect(x + 1, y + 6, tileSize - 2, tileSize - 6);
  ctx.fillStyle = palette.wallA || "#38473c";
  ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 9);
  ctx.fillStyle = palette.wallTop || "#4d5e52";
  ctx.fillRect(x + 2, y + 1, tileSize - 4, 4);

  // Faintly shimmering crack & secret rune
  const glow = 0.45 + Math.sin(time * 3.5) * 0.28;
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x + 9, y + 6);
  ctx.lineTo(x + 16, y + 14);
  ctx.lineTo(x + 12, y + 22);
  ctx.lineTo(x + 21, y + 28);
  ctx.stroke();

  ctx.strokeStyle = `rgba(103, 232, 249, ${glow.toFixed(2)})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x + 9, y + 6);
  ctx.lineTo(x + 16, y + 14);
  ctx.lineTo(x + 12, y + 22);
  ctx.lineTo(x + 21, y + 28);
  ctx.stroke();

  ctx.fillStyle = `rgba(253, 224, 71, ${(glow * 0.9).toFixed(2)})`;
  ctx.beginPath();
  ctx.arc(x + 16, y + 14, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Draw silver/obsidian secret alcove chest (with special Floor 20 Silver Vault aura). */
export function draw3DSecretChest(ctx, rx, ry, opened, isSilverVault, nowSec, tileSize = 32) {
  const cx = rx + tileSize / 2;
  const cy = ry + tileSize / 2 + 2;
  ctx.save();

  if (!opened) {
    const glow = 0.28 + Math.sin(nowSec * 5) * 0.16;
    ctx.fillStyle = isSilverVault
      ? `rgba(226, 232, 240, ${glow})`
      : `rgba(56, 189, 248, ${glow})`;
    ctx.beginPath();
    ctx.arc(cx, cy - 2, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "rgba(0,0,0,0.38)";
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 10, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  const bodyCol = isSilverVault ? "#475569" : "#312e81";
  const sideCol = isSilverVault ? "#334155" : "#1e1b4b";
  const trim = isSilverVault ? "#e2e8f0" : "#67e8f9";

  ctx.fillStyle = bodyCol;
  ctx.fillRect(cx - 12, cy - 2, 20, 12);
  ctx.fillStyle = sideCol;
  ctx.fillRect(cx + 8, cy - 4, 5, 12);
  ctx.fillStyle = trim;
  ctx.fillRect(cx - 12, cy - 2, 20, 2.5);
  ctx.fillRect(cx - 8, cy - 2, 3, 12);
  ctx.fillRect(cx + 3, cy - 2, 3, 12);

  if (opened) {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(cx - 10, cy - 5, 16, 4);
    ctx.fillStyle = sideCol;
    ctx.fillRect(cx - 12, cy - 13, 21, 7);
    ctx.fillStyle = trim;
    ctx.fillRect(cx - 12, cy - 13, 21, 2);
  } else {
    ctx.fillStyle = isSilverVault ? "#64748b" : "#4338ca";
    ctx.fillRect(cx - 12, cy - 9, 20, 7);
    ctx.fillStyle = sideCol;
    ctx.fillRect(cx + 8, cy - 11, 5, 7);
    ctx.fillStyle = isSilverVault ? "#fde047" : "#67e8f9";
    ctx.fillRect(cx - 3, cy - 4, 4, 5);
  }
  ctx.restore();
}

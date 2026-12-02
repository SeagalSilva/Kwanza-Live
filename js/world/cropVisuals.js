// Rich 5-phase botanical crop artwork & organic animations per crop species.
import { TILE } from "../config.js";
import { colorFromString } from "../utils.js";

function drawSoilMound(ctx, cx, baseY, { cropId, phase, stage }) {
  const isDry = stage === "withered";
  const moundW = phase >= 4 || stage === "ripe" ? 13 : 9 + phase * 0.8;
  const moundH = phase >= 4 || stage === "ripe" ? 4.6 : 3.2 + phase * 0.3;

  // Soft drop shadow on tilled soil
  ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
  ctx.beginPath();
  ctx.ellipse(cx + 0.8, baseY + 1.4, moundW + 1.2, moundH + 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Base loam mound
  ctx.fillStyle = isDry ? "#574636" : "#4b2f18";
  ctx.beginPath();
  ctx.ellipse(cx, baseY, moundW, moundH, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm upper soil highlight
  ctx.fillStyle = isDry ? "#6e5a47" : "#704927";
  ctx.beginPath();
  ctx.ellipse(cx - 1, baseY - 0.8, moundW * 0.72, moundH * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();

  // Root/underground crop mound cracks when ready (cassava / peanut)
  if (stage === "ripe" && (cropId === "cassava" || cropId === "peanut")) {
    ctx.strokeStyle = "#2b190b";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 5, baseY - 1);
    ctx.lineTo(cx - 2, baseY + 1.5);
    ctx.moveTo(cx + 4, baseY - 1.2);
    ctx.lineTo(cx + 6, baseY + 1.2);
    ctx.stroke();
  }
}

function drawLeaf(ctx, x, y, len, wid, angle, fill, vein = null) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.48, -wid, len, 0);
  ctx.quadraticCurveTo(len * 0.48, wid, 0, 0);
  ctx.fill();
  if (vein) {
    ctx.strokeStyle = vein;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(1, 0);
    ctx.lineTo(len * 0.82, 0);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSparkle(ctx, x, y, r, color = "#ffe680", alpha = 1) {
  if (alpha <= 0.05) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.fill();
  ctx.restore();
}

function drawCorn(ctx, phase, flutter) {
  // Phase 1: Tiny pale-green coleoptile spear peeking from soil
  if (phase === 1) {
    ctx.fillStyle = "#8ce06c";
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.quadraticCurveTo(-1, -7, 1, -8);
    ctx.quadraticCurveTo(2.4, -4, 2, 0);
    ctx.fill();
    drawLeaf(ctx, 0, -3, 4.5, 1.5, -0.7 + flutter * 0.3, "#6bc94e");
    return;
  }

  // Phase 2: Short young stalk with 2 arching ribbon leaves
  if (phase === 2) {
    ctx.strokeStyle = "#4fa83b";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -11); ctx.stroke();
    drawLeaf(ctx, 0, -5, 8, 2.2, -2.55 - flutter * 0.4, "#6dd651", "#a3ed8a");
    drawLeaf(ctx, 0, -7, 8.5, 2.2, -0.55 + flutter * 0.4, "#58be41", "#8ce072");
    return;
  }

  // Phase 3: Tall segmented corn stalk with 4 broad arching leaves
  const h = phase === 3 ? 17 : phase === 4 ? 22 : 24;
  ctx.strokeStyle = "#419432";
  ctx.lineWidth = 2.8;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -h); ctx.stroke();
  ctx.strokeStyle = "#76d15a";
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-0.5, -1); ctx.lineTo(-0.5, -h + 2); ctx.stroke();

  drawLeaf(ctx, 0, -6, 11, 2.6, -2.5 - flutter * 0.35, "#4eb53b", "#8ee270");
  drawLeaf(ctx, 0, -8, 11, 2.6, -0.6 + flutter * 0.35, "#5dc946", "#9be880");
  drawLeaf(ctx, 0, -13, 10, 2.3, -2.65 - flutter * 0.45, "#67d34e", "#a5ee8b");
  drawLeaf(ctx, 0, -15, 10, 2.3, -0.45 + flutter * 0.45, "#52bd3f", "#8ce072");

  // Phase 4: Top golden tassel plume + young green ears
  if (phase >= 4) {
    const tasselColor = phase === 5 ? "#f0c850" : "#d8bc6a";
    ctx.strokeStyle = tasselColor;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -h); ctx.lineTo(0, -h - 4.5);
    ctx.moveTo(0, -h - 1); ctx.lineTo(-3.5, -h - 4);
    ctx.moveTo(0, -h - 1); ctx.lineTo(3.5, -h - 4);
    ctx.stroke();

    if (phase === 4) {
      drawLeaf(ctx, -1, -11, 5.5, 2, -2.1, "#74dd58");
      drawLeaf(ctx, 1, -13, 5.5, 2, -1.0, "#74dd58");
    }
  }

  // Phase 5: Two plump golden corn cobs in open husks
  if (phase >= 5) {
    const drawCob = (ox, oy, ang) => {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      ctx.fillStyle = "#f5c518";
      ctx.beginPath();
      ctx.ellipse(0, -4, 2.7, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffe680";
      ctx.fillRect(-1.2, -7.2, 1.2, 5.2);
      // Husk leaves cradling the cob
      drawLeaf(ctx, -1, 0, 6.5, 1.8, -2.0, "#59c443");
      drawLeaf(ctx, 1, 0, 6.5, 1.8, -1.1, "#44a832");
      ctx.restore();
    };
    drawCob(-2.4, -10, -0.45 - flutter * 0.2);
    drawCob(2.6, -13, 0.42 + flutter * 0.2);
  }
}

function drawBeans(ctx, phase, flutter) {
  if (phase === 1) {
    // Curved emerging bean hook + split cotyledons
    ctx.strokeStyle = "#7ed957";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-2, -6, 1.5, -6.5);
    ctx.stroke();
    ctx.fillStyle = "#a5e86f";
    ctx.beginPath(); ctx.ellipse(1.8, -6.2, 2.2, 1.4, 0.3, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (phase === 2) {
    ctx.strokeStyle = "#4b9e38";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -8); ctx.stroke();
    drawLeaf(ctx, 0, -5, 6.5, 2.6, -2.4 - flutter * 0.3, "#64cf4e");
    drawLeaf(ctx, 0, -5, 6.5, 2.6, -0.7 + flutter * 0.3, "#58be44");
    drawLeaf(ctx, 0, -8, 5.5, 2.4, -1.57, "#7be062");
    return;
  }

  // Phase 3-5: Dense leafy bean bush
  const r = phase === 3 ? 7 : 8.8;
  ctx.fillStyle = "#2d7827";
  ctx.beginPath(); ctx.arc(-4.5, -7, r * 0.72, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(4.5, -7, r * 0.72, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#43a338";
  ctx.beginPath(); ctx.arc(0, -10, r * 0.82, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#62cc4d";
  ctx.beginPath(); ctx.arc(-2.5, -11.5, r * 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(3.5, -9.5, r * 0.45, 0, Math.PI * 2); ctx.fill();

  // Climbing tendril
  ctx.strokeStyle = "#7ee365";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -13);
  ctx.bezierCurveTo(-3, -18, 4, -19, 1 + flutter * 3, -22);
  ctx.stroke();

  // Phase 4: Delicate white & lilac bean blossoms
  if (phase === 4) {
    const blossoms = [[-4.5, -10], [4, -12], [0.5, -7], [-1.5, -15]];
    for (const [bx, by] of blossoms) {
      ctx.fillStyle = "#fff5fb";
      ctx.beginPath(); ctx.arc(bx, by, 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#d99be8";
      ctx.beginPath(); ctx.arc(bx, by, 0.9, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Phase 5: Plump hanging burgundy/terracotta & cream bean pods
  if (phase >= 5) {
    const pods = [[-5.5, -8, 0.2], [-1, -11, -0.1], [4.5, -9, -0.25], [1.5, -5.5, 0.15]];
    for (const [px, py, rot] of pods) {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot + flutter * 0.25);
      ctx.fillStyle = "#8f2d2d";
      ctx.beginPath();
      ctx.ellipse(0, 2.5, 1.8, 4.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#d66549";
      ctx.beginPath();
      ctx.ellipse(-0.4, 2, 0.7, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

function drawPeanut(ctx, phase, flutter) {
  if (phase === 1) {
    drawLeaf(ctx, 0, -2, 4.5, 2, -2.2 - flutter * 0.3, "#7cd959");
    drawLeaf(ctx, 0, -2, 4.5, 2, -0.9 + flutter * 0.3, "#66c445");
    return;
  }

  if (phase === 2) {
    drawLeaf(ctx, 0, -3, 6.2, 2.5, -2.5, "#67cc49");
    drawLeaf(ctx, 0, -3, 6.2, 2.5, -0.6, "#5bbd3f");
    drawLeaf(ctx, 0, -5, 5.5, 2.3, -1.9, "#7ee05f");
    drawLeaf(ctx, 0, -5, 5.5, 2.3, -1.2, "#7ee05f");
    return;
  }

  // Phase 3-5: Low, lush spreading peanut clover foliage
  const spread = phase === 3 ? 8.5 : 10.5;
  for (let i = 0; i < 6; i++) {
    const ang = -Math.PI + (i / 5) * Math.PI;
    const shade = i % 2 ? "#4db33b" : "#64cf4e";
    drawLeaf(ctx, 0, -3.5, spread, 2.9, ang + flutter * 0.25, shade, "#97eb82");
  }
  drawLeaf(ctx, 0, -6, 7.5, 2.6, -2.2 - flutter * 0.3, "#7ae362");
  drawLeaf(ctx, 0, -6, 7.5, 2.6, -0.9 + flutter * 0.3, "#7ae362");

  // Phase 4: Bright sunny yellow peanut flowers
  if (phase === 4) {
    const blooms = [[-5.5, -8], [0, -10.5], [5.5, -7.5], [-2, -5.5]];
    for (const [fx, fy] of blooms) {
      ctx.fillStyle = "#ffdf33";
      ctx.beginPath(); ctx.arc(fx, fy, 2.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ff9900";
      ctx.beginPath(); ctx.arc(fx, fy, 0.8, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Phase 5: Peanuts emerging in golden soil mound beneath warm golden-green canopy
  if (phase >= 5) {
    const nuts = [[-5.5, 0.5, -0.35], [0, 1.2, 0.15], [5.5, 0.4, 0.3]];
    for (const [nx, ny, rot] of nuts) {
      ctx.save();
      ctx.translate(nx, ny);
      ctx.rotate(rot);
      ctx.fillStyle = "#d9a25f";
      ctx.beginPath(); ctx.ellipse(-1.4, 0, 2.1, 1.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(1.4, 0, 2.1, 1.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f2c685";
      ctx.beginPath(); ctx.ellipse(-1.4, -0.4, 1.1, 0.7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(1.4, -0.4, 1.1, 0.7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
}

function drawCassava(ctx, phase, flutter) {
  if (phase === 1) {
    // Woody cassava stake cutting with crimson-tipped shoot
    ctx.strokeStyle = "#8a623e";
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(1, -7); ctx.stroke();
    ctx.fillStyle = "#d95f66";
    ctx.beginPath(); ctx.arc(1.2, -7.5, 1.8, 0, Math.PI * 2); ctx.fill();
    drawLeaf(ctx, 1, -6.5, 4, 1.3, -1.1 + flutter * 0.3, "#6cd453");
    return;
  }

  // Palmate star-leaf helper
  const drawPalmate = (px, py, size, rotBase) => {
    const count = 5;
    for (let i = 0; i < count; i++) {
      const a = rotBase - 1.2 + (i / (count - 1)) * 2.4;
      drawLeaf(ctx, px, py, size, 1.4, a, i % 2 ? "#4cb53e" : "#5ecc4e", "#95ea83");
    }
  };

  if (phase === 2) {
    ctx.strokeStyle = "#825d3b";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -11); ctx.stroke();
    drawPalmate(0, -10.5, 6.2, -1.57 + flutter * 0.3);
    return;
  }

  // Phase 3-5: Branching woody stems with dense radiating palmate leaves
  const h = phase === 3 ? 16 : 20;
  ctx.strokeStyle = "#7a5636";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(-4, -h * 0.78);
  ctx.moveTo(0, -3); ctx.lineTo(4.5, -h * 0.85);
  ctx.moveTo(0, -5); ctx.lineTo(0, -h);
  ctx.stroke();

  const leafSz = phase === 3 ? 7 : 8.5;
  drawPalmate(-4.5, -h * 0.78, leafSz * 0.9, -1.85 - flutter * 0.35);
  drawPalmate(4.8, -h * 0.85, leafSz * 0.9, -1.3 + flutter * 0.35);
  drawPalmate(0, -h, leafSz, -1.57 + flutter * 0.25);

  if (phase >= 4) {
    // Upper tier leaves
    drawPalmate(-2, -h + 3, leafSz * 0.78, -1.65 - flutter * 0.4);
  }

  // Phase 5: Plump brown cassava tubers bursting out of soil mound
  if (phase >= 5) {
    const drawTuber = (tx0, ty0, ang) => {
      ctx.save();
      ctx.translate(tx0, ty0);
      ctx.rotate(ang);
      ctx.fillStyle = "#8c5332";
      ctx.beginPath(); ctx.ellipse(0, 0, 4.4, 2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f2dec0";
      ctx.beginPath(); ctx.ellipse(2.6, 0, 1.5, 1.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    drawTuber(-5, 0.8, 0.35);
    drawTuber(5, 0.6, -0.35);
    drawTuber(0.2, 2.0, 0.08);
  }
}

function drawBanana(ctx, phase, flutter) {
  if (phase === 1) {
    // Stout conical sword-sucker shoot
    ctx.fillStyle = "#5fc242";
    ctx.beginPath();
    ctx.moveTo(-2.8, 0);
    ctx.quadraticCurveTo(-1.8, -8, 0.5, -10);
    ctx.quadraticCurveTo(2.8, -6, 2.8, 0);
    ctx.fill();
    ctx.fillStyle = "#95ea72";
    ctx.beginPath(); ctx.ellipse(0.2, -5.5, 0.9, 3.2, 0.1, 0, Math.PI * 2); ctx.fill();
    return;
  }

  if (phase === 2) {
    ctx.fillStyle = "#56b53c";
    ctx.fillRect(-2, -11, 4, 11);
    drawLeaf(ctx, -1, -9, 9.5, 3.4, -2.45 - flutter * 0.3, "#64cf4c", "#a3ed8a");
    drawLeaf(ctx, 1, -10, 9.5, 3.4, -0.65 + flutter * 0.3, "#54bd3e", "#90df76");
    return;
  }

  // Phase 3-5: Thick green banana pseudostem + wide tropical paddle canopy
  const h = phase === 3 ? 17 : 21;
  ctx.fillStyle = "#4ea638";
  ctx.beginPath();
  ctx.moveTo(-3.2, 0);
  ctx.lineTo(-2.1, -h);
  ctx.lineTo(2.1, -h);
  ctx.lineTo(3.2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#76d158";
  ctx.fillRect(-1.2, -h + 2, 1.5, h - 3);

  const lLen = phase === 3 ? 11.5 : 13.5;
  drawLeaf(ctx, -1, -h + 2, lLen, 4, -2.65 - flutter * 0.3, "#49b23b", "#8fe072");
  drawLeaf(ctx, 1, -h + 2, lLen, 4, -0.48 + flutter * 0.3, "#4eb93f", "#96e679");
  drawLeaf(ctx, -1, -h, lLen * 0.9, 3.6, -2.15 - flutter * 0.4, "#67d44e", "#abef92");
  drawLeaf(ctx, 1, -h, lLen * 0.9, 3.6, -0.98 + flutter * 0.4, "#5dc745", "#9ee984");

  // Phase 4: Deep magenta banana flower bell ("coração da bananeira")
  if (phase >= 4) {
    ctx.strokeStyle = "#62bd46";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(1.5, -h + 2);
    ctx.quadraticCurveTo(7.5, -h + 2, 7.5, -h + 10);
    ctx.stroke();

    if (phase === 4) {
      ctx.fillStyle = "#9c2853";
      ctx.beginPath();
      ctx.ellipse(7.5, -h + 12, 2.3, 3.6, 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#cf4877";
      ctx.beginPath();
      ctx.ellipse(7, -h + 11.3, 1, 2.2, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Phase 5: Bright curved golden bunch of bananas hanging!
  if (phase >= 5) {
    for (let i = 0; i < 4; i++) {
      const bx = 5.5 + (i % 2) * 2.3;
      const by = -h + 7 + i * 2.2;
      ctx.strokeStyle = "#f5c518";
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + 3.2, by + 1.5, bx + 1.2, by + 4.4);
      ctx.stroke();
      ctx.strokeStyle = "#ffe880";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(bx + 0.4, by + 0.5);
      ctx.quadraticCurveTo(bx + 2.2, by + 1.5, bx + 1.3, by + 3.4);
      ctx.stroke();
    }
    // Small remaining purple tip below bunch
    ctx.fillStyle = "#8c2249";
    ctx.beginPath(); ctx.ellipse(7.5, -h + 17.5, 1.5, 2.3, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function drawPineapple(ctx, phase, flutter) {
  const spikes = (cx0, cy0, count, len, spread, color, hi) => {
    for (let i = 0; i < count; i++) {
      const ratio = count === 1 ? 0.5 : i / (count - 1);
      const ang = -Math.PI / 2 + (ratio - 0.5) * spread + flutter * (ratio - 0.5) * 0.4;
      ctx.fillStyle = i % 2 ? color : hi;
      ctx.beginPath();
      ctx.moveTo(cx0 - 1.5, cy0);
      ctx.lineTo(cx0 + Math.cos(ang) * len, cy0 + Math.sin(ang) * len);
      ctx.lineTo(cx0 + 1.5, cy0);
      ctx.closePath();
      ctx.fill();
    }
  };

  if (phase === 1) {
    spikes(0, -1, 3, 7, 1.0, "#389c52", "#58c472");
    return;
  }
  if (phase === 2) {
    spikes(0, -1, 5, 10.5, 1.7, "#31914b", "#56c770");
    return;
  }

  // Phase 3-5: Wide spiky bromeliad rosette
  spikes(0, -1.5, 7, phase === 3 ? 13 : 14.5, 2.35, "#2d8746", "#4db869");
  spikes(0, -3.5, 5, 10.5, 1.5, "#3fa65b", "#6bd982");

  // Phase 4: Central floral bract cone emerging
  if (phase === 4) {
    ctx.fillStyle = "#b84068";
    ctx.beginPath();
    ctx.ellipse(0, -7.5, 3.4, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();
    spikes(0, -11, 3, 5.5, 0.9, "#48b865", "#72e38b");
  }

  // Phase 5: Big diamond-patterned golden pineapple with proud emerald crown
  if (phase >= 5) {
    ctx.fillStyle = "#d98c14";
    ctx.beginPath();
    ctx.ellipse(0, -9.5, 5.6, 7.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f5bc2c";
    ctx.beginPath();
    ctx.ellipse(-0.8, -10.2, 4.1, 5.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Diamond criss-cross texture lines
    ctx.strokeStyle = "#9c5908";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-4, -12); ctx.lineTo(3, -5);
    ctx.moveTo(-3, -6); ctx.lineTo(4, -13);
    ctx.moveTo(-4, -8); ctx.lineTo(3, -14);
    ctx.moveTo(-2, -14); ctx.lineTo(4, -8);
    ctx.stroke();

    // Crown leaves on top
    spikes(0, -16, 5, 7.5, 1.25, "#2b8a42", "#57cc6f");
  }
}

function drawWithered(ctx, flutter) {
  ctx.strokeStyle = "#6e563f";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-2, -6, -6.5 + flutter * 2, -4);
  ctx.moveTo(0, -1);
  ctx.quadraticCurveTo(3, -7, 6 + flutter * 2, -3.5);
  ctx.stroke();

  drawLeaf(ctx, -5, -5, 4.5, 1.5, 2.4, "#8a6d4b");
  drawLeaf(ctx, 4.5, -4.5, 4.5, 1.5, 0.7, "#755b3c");
}

function drawPhaseBar(ctx, x, y, st) {
  const maxPhases = Math.max(2, st.maxPhases || 5);
  const segs = maxPhases - 1; // 4 growth segments leading up to ripe phase 5
  const barX = x + 4;
  const barY = y + TILE - 5.5;
  const barW = TILE - 8;
  const barH = 3.2;

  ctx.fillStyle = "rgba(8, 14, 10, 0.7)";
  ctx.fillRect(barX, barY, barW, barH);

  const fillW = Math.max(1.5, (barW - 1) * Math.min(1, st.progress || 0));
  ctx.fillStyle = st.phase >= 4 ? "#a8eb5e" : "#59d17a";
  ctx.fillRect(barX + 0.5, barY + 0.5, fillW, barH - 1);

  // Segment dividers marking phases 1..4
  ctx.fillStyle = "rgba(8, 14, 10, 0.65)";
  for (let i = 1; i < segs; i++) {
    const dx = barX + (barW * i) / segs;
    ctx.fillRect(dx - 0.5, barY, 1, barH);
  }
}

export function drawCropVisual(ctx, { tx, ty, tile, state, scope, time, isMine }) {
  if (!tile || !state || state.stage === "empty") return;

  const x = tx * TILE;
  const y = ty * TILE;
  const cx = x + TILE / 2;
  const baseY = y + TILE - 7.5;
  const seed = tx * 1.37 + ty * 2.19;

  // Ripe owner highlight glow on tile border
  if (state.stage === "ripe" && isMine) {
    const pulseAlpha = 0.45 + Math.sin(time * 4.5 + seed) * 0.25;
    ctx.strokeStyle = `rgba(245, 197, 24, ${pulseAlpha.toFixed(2)})`;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(x + 2, y + 2, TILE - 4, TILE - 4);
  }

  // Soil mound anchored to ground
  drawSoilMound(ctx, cx, baseY, {
    cropId: tile.crop,
    phase: state.phase || 1,
    stage: state.stage
  });

  // Gentle wind sway & organic phase breathing
  const phase = state.stage === "ripe" ? (state.maxPhases || 5) : (state.phase || 1);
  const swayAmp = state.stage === "withered" ? 0.025 : 0.03 + phase * 0.022;
  const sway = Math.sin(time * (1.7 + phase * 0.22) + seed) * swayAmp;
  const flutter = Math.sin(time * 4.3 + seed * 1.4) * 0.25;

  // Elastic spring pop when entering a new phase
  const pp = Number(state.phaseProgress) || 0;
  const pop = state.stage === "growing" && pp < 0.12
    ? 1 + Math.sin((pp / 0.12) * Math.PI) * 0.18
    : 1;
  const breath = state.stage === "withered"
    ? 1
    : 1 + Math.sin(time * 2.5 + seed) * (state.stage === "ripe" ? 0.045 : 0.025);

  ctx.save();
  ctx.translate(cx, baseY);
  ctx.rotate(sway);
  ctx.scale(pop, pop * breath);

  if (state.stage === "withered") {
    drawWithered(ctx, flutter);
  } else {
    switch (tile.crop) {
      case "corn":
        drawCorn(ctx, phase, flutter);
        break;
      case "beans":
        drawBeans(ctx, phase, flutter);
        break;
      case "peanut":
        drawPeanut(ctx, phase, flutter);
        break;
      case "cassava":
        drawCassava(ctx, phase, flutter);
        break;
      case "banana":
        drawBanana(ctx, phase, flutter);
        break;
      case "pineapple":
        drawPineapple(ctx, phase, flutter);
        break;
      default:
        drawBeans(ctx, phase, flutter);
        break;
    }
  }
  ctx.restore();

  // Ambient sparkles & pollen particles
  if (state.stage === "growing" && phase === 4) {
    const drift = ((time * 0.6 + seed) % 1);
    const px = cx + Math.sin(time * 3 + seed) * 6;
    const py = baseY - 8 - drift * 12;
    drawSparkle(ctx, px, py, 1.8, "#fff4a3", Math.sin(drift * Math.PI) * 0.75);
  } else if (state.stage === "ripe") {
    const s1 = (Math.sin(time * 3.8 + seed) + 1) * 0.5;
    const s2 = (Math.sin(time * 4.4 + seed + 2.1) + 1) * 0.5;
    drawSparkle(ctx, cx - 8, baseY - 17 + Math.sin(time * 2.5 + seed) * 2, 2.4, "#ffe97a", 0.35 + s1 * 0.65);
    if (isMine) {
      drawSparkle(ctx, cx + 8.5, baseY - 21 + Math.cos(time * 2.8 + seed) * 2, 2.8, "#ffffff", 0.35 + s2 * 0.65);
    }
  }

  // Segmented 5-phase progress bar while growing
  if (state.stage === "growing") {
    drawPhaseBar(ctx, x, y, state);
  }

  // Owner marker dot on public farm
  if (scope === "public" && tile.by) {
    ctx.fillStyle = isMine ? "#f5c518" : colorFromString(tile.by);
    ctx.beginPath();
    ctx.arc(x + 5, y + 5, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

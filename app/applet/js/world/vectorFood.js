// Vector drawing library for kitchen dishes, pots, pans, bottles, jars, and room decorations.
import { TILE } from "../config.js";

export function drawVectorDish(ctx, x, y, size = 16, foodId = "dish_funge_beans") {
  ctx.save();
  // Plate shadow
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.beginPath();
  ctx.ellipse(x, y + size * 0.22, size * 0.48, size * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Porcelain Plate outer rim
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.ellipse(x, y, size * 0.46, size * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#d4ded4";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Plate inner bowl
  ctx.fillStyle = "#f2f5f2";
  ctx.beginPath();
  ctx.ellipse(x, y - 0.5, size * 0.36, size * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  const idStr = String(foodId || "dish_funge_beans");
  if (idStr.includes("grilled") || idStr.includes("bread") || idStr === "bread") {
    // Golden corn/bread
    ctx.fillStyle = "#f5c518";
    ctx.beginPath();
    ctx.ellipse(x, y - 1, size * 0.26, size * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d49a12";
    ctx.fillRect(x - size * 0.12, y - 2, size * 0.24, 2);
  } else if (idStr.includes("sardine") || idStr.includes("fish") || idStr.includes("salmon") || idStr.includes("tuna")) {
    // Fish filet
    ctx.fillStyle = "#5c93a8";
    ctx.beginPath();
    ctx.ellipse(x, y - 1, size * 0.28, size * 0.13, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffd54f";
    ctx.fillRect(x - 2, y - 3, 3.5, 2.5); // lemon
  } else if (idStr.includes("omelet") || idStr.includes("egg")) {
    // Omelet
    ctx.fillStyle = "#ffd54f";
    ctx.beginPath();
    ctx.ellipse(x, y - 1, size * 0.28, size * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f57c00";
    ctx.beginPath();
    ctx.arc(x - 2, y - 1, size * 0.09, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Rich stew / soup / funge / caldeirada
    ctx.fillStyle = "#c0392b"; // rich stew broth
    ctx.beginPath();
    ctx.ellipse(x, y - 1, size * 0.3, size * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    // Veg/meat chunks & herbs
    ctx.fillStyle = "#27ae60";
    ctx.beginPath();
    ctx.arc(x - size * 0.08, y - 2, 2.2, 0, Math.PI * 2);
    ctx.arc(x + size * 0.1, y + 1, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d35400";
    ctx.fillRect(x - 2, y - 3, 3, 2.5);
  }

  // Steam wisp
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(x - 2.5, y - size * 0.38);
  ctx.quadraticCurveTo(x - 5, y - size * 0.65, x - 1, y - size * 0.85);
  ctx.moveTo(x + 2.5, y - size * 0.42);
  ctx.quadraticCurveTo(x + 5, y - size * 0.75, x + 1, y - size * 0.9);
  ctx.stroke();

  ctx.restore();
}

export function drawVectorPot(ctx, x, y, size = 20, activeFire = true) {
  ctx.save();
  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.ellipse(x, y + size * 0.4, size * 0.5, size * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();

  if (activeFire) {
    // Flickering fire glow underneath
    ctx.fillStyle = "rgba(255, 120, 20, 0.45)";
    ctx.beginPath();
    ctx.arc(x, y + size * 0.3, size * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pot body (metallic copper/steel)
  const grad = ctx.createLinearGradient(x - size * 0.4, y, x + size * 0.4, y);
  grad.addColorStop(0, "#b8623b");
  grad.addColorStop(0.5, "#e08d5d");
  grad.addColorStop(1, "#9e4e2a");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x - size * 0.38, y - size * 0.15, size * 0.76, size * 0.55, [2, 2, 8, 8]) : ctx.rect(x - size * 0.38, y - size * 0.15, size * 0.76, size * 0.55);
  ctx.fill();
  ctx.strokeStyle = "#522612";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Handles
  ctx.strokeStyle = "#70351a";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x - size * 0.45, y + size * 0.05, size * 0.12, Math.PI * 0.5, Math.PI * 1.5);
  ctx.arc(x + size * 0.45, y + size * 0.05, size * 0.12, Math.PI * 1.5, Math.PI * 0.5);
  ctx.stroke();

  // Lid
  ctx.fillStyle = "#c7a882";
  ctx.beginPath();
  ctx.ellipse(x, y - size * 0.15, size * 0.4, size * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#5c4028";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Lid knob
  ctx.fillStyle = "#5c4028";
  ctx.beginPath();
  ctx.arc(x, y - size * 0.3, size * 0.08, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawVectorPan(ctx, x, y, size = 20) {
  ctx.save();
  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.beginPath();
  ctx.ellipse(x, y + size * 0.25, size * 0.45, size * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Long handle
  ctx.strokeStyle = "#2c3e50";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - size * 0.8, y - size * 0.4);
  ctx.stroke();

  // Pan bowl
  ctx.fillStyle = "#34495e";
  ctx.beginPath();
  ctx.ellipse(x, y, size * 0.42, size * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#1a252f";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Food inside pan (e.g., frying egg/steak)
  ctx.fillStyle = "#f1c40f";
  ctx.beginPath();
  ctx.ellipse(x + 2, y - 1, size * 0.22, size * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#e67e22";
  ctx.beginPath();
  ctx.arc(x + 1, y - 1, size * 0.07, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawVectorBottle(ctx, x, y, w = 9, h = 26, color = "#27ae60") {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.2)";
  ctx.fillRect(x - w / 2 + 2, y + h - 4, w - 2, 5);

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x - w / 2, y + 6, w, h - 8, 3) : ctx.rect(x - w / 2, y + 6, w, h - 8);
  ctx.fill();

  // Neck & Cork
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 4, y + 1, w / 2, 6);
  ctx.fillStyle = "#d35400";
  ctx.fillRect(x - w / 4, y - 2, w / 2, 4);

  // Glass reflection highlight
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.fillRect(x - w / 2 + 1.5, y + 8, 2, h - 12);
  ctx.restore();
}

export function drawVectorJar(ctx, x, y, w = 12, h = 16, contentsColor = "#e67e22") {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.2)";
  ctx.fillRect(x - w / 2 + 1, y + h - 3, w - 2, 4);

  // Glass body
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x - w / 2, y + 4, w, h - 5, 3) : ctx.rect(x - w / 2, y + 4, w, h - 5);
  ctx.fill();

  // Contents
  ctx.fillStyle = contentsColor;
  ctx.fillRect(x - w / 2 + 1, y + 7, w - 2, h - 9);

  // Lid / Cork
  ctx.fillStyle = "#8d6e63";
  ctx.fillRect(x - w / 3, y + 1, (w * 2) / 3, 4);
  ctx.restore();
}

export function drawVectorCandle(ctx, x, y) {
  ctx.save();
  // Wax body
  ctx.fillStyle = "#fdfbf7";
  ctx.fillRect(x - 3.5, y - 10, 7, 14);
  ctx.strokeStyle = "#e0dcd0";
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 3.5, y - 10, 7, 14);

  // Wick
  ctx.strokeStyle = "#333";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x, y - 13);
  ctx.stroke();

  // Flame
  ctx.fillStyle = "rgba(255, 165, 0, 0.85)";
  ctx.beginPath();
  ctx.ellipse(x, y - 17, 3.5, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffeb3b";
  ctx.beginPath();
  ctx.ellipse(x, y - 16, 1.8, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

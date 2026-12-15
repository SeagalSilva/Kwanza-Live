// Procedural Web Audio API sound effects (no external audio files required).
const STORAGE_KEY = "kwanza_muted";

let ctx = null;
let muted = false;
let unlocked = false;

try {
  muted = localStorage.getItem(STORAGE_KEY) === "1";
} catch (_) {
  muted = false;
}

function getCtx() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

export function initAudio() {
  if (unlocked || typeof window === "undefined") return;
  unlocked = true;
  const unlock = () => {
    const c = getCtx();
    if (c && c.state === "suspended") c.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

export const isMuted = () => muted;

export function setMuted(v) {
  muted = !!v;
  try {
    localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
  } catch (_) {}
}

export function toggleMute() {
  setMuted(!muted);
  return muted;
}

function tone(freqStart, freqEnd, durationSec, { type = "sine", gain = 0.14, delay = 0 } = {}) {
  if (muted) return;
  const c = getCtx();
  if (!c) return;

  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const g = c.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
  if (freqEnd && freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + durationSec);
  }

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.015, durationSec * 0.25));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);

  osc.connect(g);
  g.connect(c.destination);

  osc.start(t0);
  osc.stop(t0 + durationSec + 0.02);
}

/** Earthy pop sound when planting a seed. */
export function playPlant() {
  tone(170, 290, 0.08, { type: "triangle", gain: 0.15, delay: 0 });
  tone(320, 460, 0.07, { type: "sine", gain: 0.11, delay: 0.045 });
}

/** Bright joyful chime when harvesting crops or animal produce. */
export function playHarvest() {
  tone(523.25, 523.25, 0.09, { type: "triangle", gain: 0.14, delay: 0 });     // C5
  tone(659.25, 659.25, 0.09, { type: "triangle", gain: 0.14, delay: 0.065 }); // E5
  tone(783.99, 783.99, 0.14, { type: "sine", gain: 0.15, delay: 0.13 });      // G5
  tone(1046.5, 1046.5, 0.22, { type: "sine", gain: 0.14, delay: 0.195 });     // C6
}

/** Warm wooden door / entrance chord when entering a building. */
export function playEnterBuilding() {
  tone(220, 180, 0.07, { type: "triangle", gain: 0.13, delay: 0 });
  tone(329.63, 392.0, 0.14, { type: "sine", gain: 0.12, delay: 0.05 });
  tone(493.88, 523.25, 0.18, { type: "sine", gain: 0.1, delay: 0.1 });
}

/** Classic crisp coin clink when receiving bronze/silver/gold coins. */
export function playCoin() {
  tone(987.77, 987.77, 0.075, { type: "sine", gain: 0.16, delay: 0 });     // B5
  tone(1318.51, 1318.51, 0.24, { type: "sine", gain: 0.18, delay: 0.07 }); // E6
  tone(1975.53, 1975.53, 0.16, { type: "triangle", gain: 0.05, delay: 0.07 });
}

/** Sparkling rising arpeggio when receiving Pool Points (PP). */
export function playPoolPoints() {
  tone(587.33, 587.33, 0.08, { type: "sine", gain: 0.12, delay: 0 });     // D5
  tone(739.99, 739.99, 0.08, { type: "sine", gain: 0.12, delay: 0.055 }); // F#5
  tone(880.0, 880.0, 0.1, { type: "sine", gain: 0.13, delay: 0.11 });     // A5
  tone(1174.66, 1174.66, 0.2, { type: "sine", gain: 0.14, delay: 0.165 }); // D6
}

/** Mechanical slot lever pull & reel spin launch. */
export function playSlotLever() {
  tone(140, 260, 0.07, { type: "sawtooth", gain: 0.08, delay: 0 });
  tone(280, 420, 0.09, { type: "triangle", gain: 0.1, delay: 0.05 });
}

/** Tactile reel lock thud as each slot column stops left-to-right. */
export function playReelStop(colIndex = 0) {
  const base = 175 + colIndex * 32;
  tone(base, base * 0.65, 0.065, { type: "triangle", gain: 0.14, delay: 0 });
  tone(base * 2.2, base * 1.9, 0.04, { type: "sine", gain: 0.06, delay: 0.01 });
}

/** Crisp wooden/brass peg clack as roulette slices pass the top clapper. */
export function playRouletteTick() {
  tone(720, 420, 0.025, { type: "triangle", gain: 0.075, delay: 0 });
}

/** Bright casino roulette win bell chord. */
export function playRouletteWin() {
  tone(659.25, 659.25, 0.1, { type: "triangle", gain: 0.13, delay: 0 });
  tone(783.99, 783.99, 0.1, { type: "triangle", gain: 0.13, delay: 0.06 });
  tone(987.77, 987.77, 0.14, { type: "sine", gain: 0.15, delay: 0.12 });
  tone(1318.51, 1318.51, 0.26, { type: "sine", gain: 0.14, delay: 0.19 });
}

/** Soft low brass descent when a casino round ends with no win. */
export function playCasinoLoss() {
  tone(220, 185, 0.11, { type: "triangle", gain: 0.09, delay: 0 });
  tone(165, 130, 0.18, { type: "triangle", gain: 0.08, delay: 0.1 });
}

/** Magical shimmering fanfare when Bonus (🎁 or bonus roulette) triggers. */
export function playBonusTrigger() {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
  notes.forEach((f, i) => {
    tone(f, f * 1.01, 0.14, { type: "triangle", gain: 0.13, delay: i * 0.065 });
  });
}

/** Crystalline sapphire sweep when Scatter (💠) triggers. */
export function playScatterTrigger() {
  const notes = [587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0];
  notes.forEach((f, i) => {
    tone(f, f * 1.02, 0.16, { type: "sine", gain: 0.13, delay: i * 0.055 });
  });
}

/** Epic Jackpot fanfare for +10x and larger prizes. */
export function playMegaWin() {
  const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0];
  chord.forEach((f, i) => {
    tone(f, f, 0.24, { type: i % 2 ? "sine" : "triangle", gain: 0.14, delay: i * 0.055 });
  });
  tone(1046.5, 1046.5, 0.45, { type: "sine", gain: 0.14, delay: 0.42 });
  tone(1567.98, 1567.98, 0.45, { type: "triangle", gain: 0.11, delay: 0.45 });
}

/** Metallic pickaxe hit sound. */
export function playMineHit() {
  tone(880, 520, 0.05, { type: "square", gain: 0.12 });
  tone(1760, 1046, 0.04, { type: "triangle", gain: 0.1, delay: 0.02 });
}

/** Deep stone cracking / rock break sound. */
export function playRockBreak() {
  tone(140, 70, 0.16, { type: "sawtooth", gain: 0.16 });
  tone(90, 40, 0.2, { type: "triangle", gain: 0.14, delay: 0.04 });
}

/** Heavy stone thud when a respawned rock drops from the mine ceiling. */
export function playRockLand() {
  tone(110, 42, 0.14, { type: "triangle", gain: 0.11, delay: 0 });
  tone(78, 36, 0.12, { type: "sine", gain: 0.09, delay: 0.03 });
}

/** Sparkling chime when discovering precious gems and ores. */
export function playPreciousGem() {
  tone(783.99, 783.99, 0.08, { type: "sine", gain: 0.15, delay: 0 });
  tone(1174.66, 1174.66, 0.1, { type: "triangle", gain: 0.15, delay: 0.06 });
  tone(1567.98, 1567.98, 0.22, { type: "sine", gain: 0.16, delay: 0.13 });
}

/** Crisp sword slash / critical strike sound inside Dungeon. */
export function playSwordHit(isCrit = false) {
  tone(isCrit ? 620 : 440, 140, 0.09, { type: "sawtooth", gain: isCrit ? 0.15 : 0.11, delay: 0 });
  if (isCrit) {
    tone(1046.5, 1318.5, 0.11, { type: "triangle", gain: 0.14, delay: 0.03 });
  }
}

/** Low impact punch / martial combat sound when fighting without a sword. */
export function playPunchHit(isCrit = false) {
  tone(isCrit ? 260 : 180, 80, 0.08, { type: "triangle", gain: isCrit ? 0.16 : 0.12, delay: 0 });
  if (isCrit) {
    tone(520, 260, 0.09, { type: "sawtooth", gain: 0.11, delay: 0.02 });
  }
}

/** Low impact thud when monster counterattacks the player. */
export function playPlayerHit() {
  tone(160, 85, 0.1, { type: "triangle", gain: 0.13, delay: 0 });
}

/** Monster defeated burst. */
export function playEnemyDefeat() {
  tone(330, 220, 0.08, { type: "sawtooth", gain: 0.1, delay: 0 });
  tone(523.25, 659.25, 0.14, { type: "triangle", gain: 0.13, delay: 0.05 });
}

/** Refreshing Forest Spring healing chime. */
export function playDungeonHeal() {
  tone(440, 587.33, 0.12, { type: "sine", gain: 0.13, delay: 0 });
  tone(587.33, 880, 0.18, { type: "sine", gain: 0.13, delay: 0.08 });
}

/** Treasure chest opened sparkle inside Dungeon. */
export function playDungeonChest() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => {
    tone(f, f * 1.01, 0.14, { type: "triangle", gain: 0.14, delay: i * 0.055 });
  });
}

/** Victory fanfare upon clearing Boss Floor 10 / Phase 1. */
export function playDungeonVictory() {
  const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
  chord.forEach((f, i) => {
    tone(f, f, 0.22, { type: i % 2 ? "sine" : "triangle", gain: 0.14, delay: i * 0.065 });
  });
}

/** Crisp wooden chop sound when cutting trees in the Forest. */
export function playAxeHit() {
  tone(260, 115, 0.075, { type: "triangle", gain: 0.16, delay: 0 });
  tone(520, 290, 0.045, { type: "square", gain: 0.06, delay: 0.01 });
}

/** Creak + heavy timber thud + leafy rustle when a tree falls in the Forest. */
export function playTreeFall() {
  tone(340, 170, 0.14, { type: "sawtooth", gain: 0.09, delay: 0 });
  tone(120, 48, 0.22, { type: "triangle", gain: 0.18, delay: 0.11 });
  tone(90, 42, 0.18, { type: "sine", gain: 0.12, delay: 0.14 });
}

/** Metallic hammer-on-anvil ring when forging or upgrading a tool at the Blacksmith. */
export function playAnvilForge() {
  tone(1046.5, 880, 0.16, { type: "triangle", gain: 0.17, delay: 0 });
  tone(2093.0, 1760, 0.18, { type: "sine", gain: 0.12, delay: 0.01 });
  tone(1318.5, 1174.7, 0.16, { type: "triangle", gain: 0.15, delay: 0.14 });
}

/** Gentle water splash when casting the fishing line. */
export function playWaterSplash() {
  tone(320, 160, 0.11, { type: "sine", gain: 0.12, delay: 0 });
  tone(480, 260, 0.09, { type: "triangle", gain: 0.09, delay: 0.04 });
}

/** Cheerful arpeggio when reeling in a caught fish. */
export function playFishCatch() {
  tone(523.25, 659.25, 0.09, { type: "triangle", gain: 0.13, delay: 0 });
  tone(783.99, 1046.5, 0.14, { type: "sine", gain: 0.14, delay: 0.06 });
}

function getMonsterFamily(kind = "") {
  const k = String(kind).toLowerCase();
  if (k.includes("dragon") || k.includes("overlord") || k.includes("elder") || k.includes("sentinel") || k.includes("queen")) {
    return "boss";
  }
  if (k.includes("slime")) return "slime";
  if (k.includes("bat")) return "bat";
  if (k.includes("spider")) return "spider";
  if (k.includes("wolf") || k.includes("hound") || k.includes("stalker")) return "wolf";
  if (k.includes("boar")) return "boar";
  if (k.includes("goblin") || k.includes("imp")) return "goblin";
  if (k.includes("wisp") || k.includes("elemental")) return "elemental";
  if (k.includes("treant") || k.includes("golem") || k.includes("knight")) return "heavy";
  return "goblin";
}

/** Procedural monster vocalization & attack sound by monster species and combat event. */
export function playMonsterSound(kind, eventType = "aggro") {
  const fam = getMonsterFamily(kind);

  if (eventType === "defeat") {
    if (fam === "slime") {
      tone(310, 95, 0.18, { type: "sine", gain: 0.12, delay: 0 });
      tone(220, 75, 0.14, { type: "triangle", gain: 0.09, delay: 0.05 });
    } else if (fam === "bat" || fam === "spider") {
      tone(760, 220, 0.14, { type: "sawtooth", gain: 0.09, delay: 0 });
      tone(440, 150, 0.12, { type: "triangle", gain: 0.08, delay: 0.05 });
    } else if (fam === "elemental") {
      tone(680, 290, 0.18, { type: "sine", gain: 0.11, delay: 0 });
      tone(920, 410, 0.18, { type: "triangle", gain: 0.08, delay: 0.04 });
    } else if (fam === "boss" || fam === "heavy") {
      tone(150, 48, 0.28, { type: "sawtooth", gain: 0.13, delay: 0 });
      tone(100, 40, 0.26, { type: "triangle", gain: 0.12, delay: 0.06 });
    } else {
      tone(280, 110, 0.16, { type: "sawtooth", gain: 0.11, delay: 0 });
      tone(190, 85, 0.14, { type: "triangle", gain: 0.09, delay: 0.05 });
    }
    return;
  }

  if (eventType === "windup") {
    if (fam === "elemental") {
      tone(340, 740, 0.14, { type: "sine", gain: 0.09, delay: 0 });
    } else if (fam === "bat" || fam === "spider") {
      tone(460, 820, 0.12, { type: "triangle", gain: 0.08, delay: 0 });
    } else if (fam === "boss" || fam === "heavy") {
      tone(95, 165, 0.18, { type: "sawtooth", gain: 0.1, delay: 0 });
    } else {
      tone(190, 320, 0.12, { type: "triangle", gain: 0.09, delay: 0 });
    }
    return;
  }

  if (eventType === "attack") {
    if (fam === "slime") {
      tone(240, 115, 0.12, { type: "sine", gain: 0.13, delay: 0 });
    } else if (fam === "bat" || fam === "spider") {
      tone(680, 310, 0.09, { type: "sawtooth", gain: 0.1, delay: 0 });
      tone(520, 240, 0.08, { type: "square", gain: 0.06, delay: 0.03 });
    } else if (fam === "elemental") {
      tone(540, 260, 0.12, { type: "triangle", gain: 0.11, delay: 0 });
      tone(880, 520, 0.1, { type: "sine", gain: 0.08, delay: 0.02 });
    } else if (fam === "boss") {
      tone(135, 58, 0.22, { type: "sawtooth", gain: 0.15, delay: 0 });
      tone(210, 90, 0.18, { type: "triangle", gain: 0.12, delay: 0.03 });
    } else if (fam === "heavy") {
      tone(120, 52, 0.18, { type: "triangle", gain: 0.15, delay: 0 });
    } else {
      tone(250, 120, 0.11, { type: "sawtooth", gain: 0.11, delay: 0 });
    }
    return;
  }

  // Default: "aggro"
  if (fam === "slime") {
    tone(190, 290, 0.1, { type: "sine", gain: 0.09, delay: 0 });
    tone(240, 170, 0.09, { type: "sine", gain: 0.08, delay: 0.07 });
  } else if (fam === "bat") {
    tone(920, 1280, 0.06, { type: "triangle", gain: 0.08, delay: 0 });
    tone(1140, 740, 0.08, { type: "triangle", gain: 0.08, delay: 0.055 });
  } else if (fam === "spider") {
    tone(520, 380, 0.045, { type: "square", gain: 0.06, delay: 0 });
    tone(610, 420, 0.045, { type: "square", gain: 0.06, delay: 0.05 });
  } else if (fam === "wolf" || fam === "boar") {
    tone(185, 110, 0.13, { type: "sawtooth", gain: 0.1, delay: 0 });
    tone(220, 130, 0.1, { type: "triangle", gain: 0.08, delay: 0.07 });
  } else if (fam === "goblin") {
    tone(360, 520, 0.065, { type: "sawtooth", gain: 0.08, delay: 0 });
    tone(480, 320, 0.08, { type: "triangle", gain: 0.08, delay: 0.06 });
  } else if (fam === "elemental") {
    tone(440, 660, 0.14, { type: "sine", gain: 0.09, delay: 0 });
    tone(660, 880, 0.12, { type: "triangle", gain: 0.07, delay: 0.06 });
  } else if (fam === "boss") {
    tone(110, 78, 0.24, { type: "sawtooth", gain: 0.13, delay: 0 });
    tone(165, 118, 0.22, { type: "triangle", gain: 0.11, delay: 0.04 });
  } else {
    tone(130, 88, 0.16, { type: "triangle", gain: 0.11, delay: 0 });
  }
}

/** Tactile arcane audio for puzzle switches, linked toggles, elemental cycles, resets, and unlocks. */
export function playPuzzleNode(mode = "all", active = true, solved = false, reset = false, stepHint = 0) {
  if (reset) {
    tone(280, 135, 0.14, { type: "sawtooth", gain: 0.12, delay: 0 });
    tone(210, 95, 0.18, { type: "triangle", gain: 0.11, delay: 0.08 });
    return;
  }
  if (solved) {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      tone(f, f * 1.01, 0.16, { type: i % 2 ? "sine" : "triangle", gain: 0.13, delay: i * 0.055 });
    });
    return;
  }
  if (mode === "cycle") {
    const pitch = 440 + (Number(stepHint) % 4) * 110;
    tone(pitch, pitch * 1.25, 0.1, { type: "triangle", gain: 0.12, delay: 0 });
    if (active) {
      tone(880, 1174.66, 0.14, { type: "sine", gain: 0.12, delay: 0.06 });
    }
    return;
  }
  if (mode === "toggle") {
    tone(active ? 523.25 : 440, active ? 659.25 : 349.23, 0.11, { type: "triangle", gain: 0.12, delay: 0 });
    tone(active ? 783.99 : 523.25, active ? 987.77 : 392.0, 0.12, { type: "sine", gain: 0.1, delay: 0.05 });
    return;
  }
  const base = 523.25 + (Math.max(0, Number(stepHint) || 0) * 65);
  tone(base, base * 1.15, 0.11, { type: "sine", gain: 0.13, delay: 0 });
  tone(base * 1.5, base * 1.5, 0.14, { type: "triangle", gain: 0.1, delay: 0.055 });
}

/** Mystical stone slide + chime when uncovering a secret dungeon passage. */
export function playSecretPassage() {
  tone(160, 82, 0.24, { type: "triangle", gain: 0.14, delay: 0 });
  tone(392.0, 523.25, 0.16, { type: "sine", gain: 0.11, delay: 0.06 });
  tone(587.33, 783.99, 0.18, { type: "sine", gain: 0.12, delay: 0.14 });
  tone(1046.5, 1174.66, 0.22, { type: "triangle", gain: 0.1, delay: 0.22 });
}


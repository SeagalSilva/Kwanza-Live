// Multi-phase Dungeon definitions & floor generators.
// Extensible: append new phases to DUNGEON_PHASES as new themes open.
// Features varied floor dimensions, compact hard arenas, multi-corridor mazes, and interactive rune puzzles.
import { makeToolVariantId } from "../js/data/tools.js";

export const CROP_IDS = ["corn", "beans", "peanut", "cassava", "banana", "pineapple"];
export const SEED_MAP = {
  corn: "seed_corn",
  beans: "seed_beans",
  peanut: "seed_peanut",
  cassava: "seed_cassava",
  banana: "seed_banana",
  pineapple: "seed_pineapple"
};

export const TOTAL_DUNGEON_FLOORS = 60;

export const DUNGEON_PHASES = [
  {
    id: "forest_entrance",
    number: 1,
    namePt: "A entrada da Dungeon",
    nameEn: "The Dungeon Entrance",
    theme: "forest",
    themeLabelPt: "Floresta",
    themeLabelEn: "Forest",
    descPt: "Marco Inicial (Andares 1–10): clareiras ancestrais, slimes, lobos, puzzles de runas e o Guardião Ancião no 10º andar.",
    descEn: "Milestone 1 (Floors 1–10): ancient woodland clearings, slimes, wolves, rune puzzles, and the Elder Guardian on Floor 10.",
    startFloor: 1,
    endFloor: 10,
    totalFloors: 10,
    nextPhaseId: "crystal_caverns",
    unlockedByDefault: true,
    comingSoon: false
  },
  {
    id: "crystal_caverns",
    number: 2,
    namePt: "Cavernas Cristalinas",
    nameEn: "Crystal Caverns",
    theme: "cave",
    themeLabelPt: "Cristal",
    themeLabelEn: "Crystal",
    descPt: "Marco Intermediário (Andares 11–30): galerias de quartzo, passagens secretas com prata no 20º andar e o Dragão de Cristal no 30º.",
    descEn: "Milestone 2 (Floors 11–30): quartz galleries, secret silver chambers on Floor 20, linked puzzles, and the Crystal Dragon on Floor 30.",
    startFloor: 11,
    endFloor: 30,
    totalFloors: 20,
    nextPhaseId: "ember_ruins",
    unlockedByDefault: false,
    comingSoon: false
  },
  {
    id: "ember_ruins",
    number: 3,
    namePt: "Ruínas de Brasa",
    nameEn: "Ember Ruins",
    theme: "volcano",
    themeLabelPt: "Vulcão",
    themeLabelEn: "Volcano",
    descPt: "Marco Final (Andares 31–60): templos vulcânicos com selos elementais, cavaleiros de obsidiana e o Senhor da Obsidiana no 60º andar.",
    descEn: "Final Milestone (Floors 31–60): volcanic temples with elemental seals, obsidian knights, and the Obsidian Overlord on Floor 60.",
    startFloor: 31,
    endFloor: 60,
    totalFloors: 30,
    nextPhaseId: null,
    unlockedByDefault: false,
    comingSoon: false
  }
];

export const MONSTER_SPECS = {
  moss_slime: {
    visionRange: 4.8,
    attackRange: 1.45,
    atkCooldownMs: 2200,
    windupMs: 650,
    attackShape: "circle",
    attackRadius: 1.45
  },
  wild_boar: {
    visionRange: 6.5,
    attackRange: 2.1,
    atkCooldownMs: 2000,
    windupMs: 750,
    attackShape: "line",
    attackLength: 2.4,
    attackWidth: 1.2
  },
  canopy_spider: {
    visionRange: 6.0,
    attackRange: 1.65,
    atkCooldownMs: 1850,
    windupMs: 600,
    attackShape: "cone",
    attackLength: 1.85,
    attackArcDeg: 70
  },
  forest_wolf: {
    visionRange: 7.8,
    attackRange: 1.75,
    atkCooldownMs: 1750,
    windupMs: 560,
    attackShape: "cone",
    attackLength: 1.95,
    attackArcDeg: 65
  },
  alpha_wolf: {
    visionRange: 8.6,
    attackRange: 2.0,
    atkCooldownMs: 1650,
    windupMs: 620,
    attackShape: "cone",
    attackLength: 2.2,
    attackArcDeg: 80
  },
  spider_queen: {
    visionRange: 8.5,
    attackRange: 2.35,
    atkCooldownMs: 1750,
    windupMs: 800,
    attackShape: "cone",
    attackLength: 2.6,
    attackArcDeg: 95
  },
  goblin_scout: {
    visionRange: 7.2,
    attackRange: 1.85,
    atkCooldownMs: 1750,
    windupMs: 620,
    attackShape: "line",
    attackLength: 2.15,
    attackWidth: 0.95
  },
  goblin_guard: {
    visionRange: 6.4,
    attackRange: 1.75,
    atkCooldownMs: 1850,
    windupMs: 680,
    attackShape: "cone",
    attackLength: 1.95,
    attackArcDeg: 100
  },
  forest_wisp: {
    visionRange: 8.2,
    attackRange: 2.6,
    atkCooldownMs: 1800,
    windupMs: 750,
    attackShape: "line",
    attackLength: 2.85,
    attackWidth: 1.05
  },
  young_treant: {
    visionRange: 5.6,
    attackRange: 1.85,
    atkCooldownMs: 2050,
    windupMs: 800,
    attackShape: "circle",
    attackRadius: 1.9
  },
  treant_sentinel: {
    visionRange: 5.8,
    attackRange: 1.9,
    atkCooldownMs: 1950,
    windupMs: 800,
    attackShape: "circle",
    attackRadius: 1.95
  },
  dark_treant: {
    visionRange: 6.4,
    attackRange: 2.05,
    atkCooldownMs: 1900,
    windupMs: 820,
    attackShape: "circle",
    attackRadius: 2.1
  },
  goblin_shaman: {
    visionRange: 8.4,
    attackRange: 2.8,
    atkCooldownMs: 1750,
    windupMs: 780,
    attackShape: "line",
    attackLength: 3.05,
    attackWidth: 1.15
  },
  elder_forest_guardian: {
    visionRange: 9.5,
    attackRange: 2.75,
    atkCooldownMs: 1700,
    windupMs: 900,
    attackShape: "cone",
    attackLength: 3.0,
    attackArcDeg: 115
  },
  // Phase 2: Crystal Caverns monsters
  quartz_slime: {
    visionRange: 5.4,
    attackRange: 1.55,
    atkCooldownMs: 2050,
    windupMs: 620,
    attackShape: "circle",
    attackRadius: 1.55
  },
  shadow_bat: {
    visionRange: 7.6,
    attackRange: 1.9,
    atkCooldownMs: 1650,
    windupMs: 540,
    attackShape: "cone",
    attackLength: 2.1,
    attackArcDeg: 75
  },
  crystal_spider: {
    visionRange: 6.8,
    attackRange: 1.8,
    atkCooldownMs: 1750,
    windupMs: 600,
    attackShape: "cone",
    attackLength: 2.05,
    attackArcDeg: 80
  },
  cave_stalker: {
    visionRange: 8.2,
    attackRange: 1.95,
    atkCooldownMs: 1680,
    windupMs: 580,
    attackShape: "cone",
    attackLength: 2.15,
    attackArcDeg: 70
  },
  quartz_golem: {
    visionRange: 6.0,
    attackRange: 2.05,
    atkCooldownMs: 2100,
    windupMs: 820,
    attackShape: "circle",
    attackRadius: 2.1
  },
  prism_elemental: {
    visionRange: 8.6,
    attackRange: 2.9,
    atkCooldownMs: 1750,
    windupMs: 740,
    attackShape: "line",
    attackLength: 3.15,
    attackWidth: 1.15
  },
  crystal_sentinel: {
    visionRange: 8.6,
    attackRange: 2.45,
    atkCooldownMs: 1800,
    windupMs: 840,
    attackShape: "circle",
    attackRadius: 2.45
  },
  crystal_dragon: {
    visionRange: 10.0,
    attackRange: 3.1,
    atkCooldownMs: 1650,
    windupMs: 880,
    attackShape: "cone",
    attackLength: 3.35,
    attackArcDeg: 120
  },
  // Phase 3: Ember Ruins monsters
  magma_slime: {
    visionRange: 5.8,
    attackRange: 1.65,
    atkCooldownMs: 1950,
    windupMs: 600,
    attackShape: "circle",
    attackRadius: 1.65
  },
  ember_imp: {
    visionRange: 7.8,
    attackRange: 2.45,
    atkCooldownMs: 1620,
    windupMs: 580,
    attackShape: "line",
    attackLength: 2.75,
    attackWidth: 1.0
  },
  ash_hound: {
    visionRange: 8.5,
    attackRange: 1.95,
    atkCooldownMs: 1580,
    windupMs: 540,
    attackShape: "cone",
    attackLength: 2.15,
    attackArcDeg: 75
  },
  lava_elemental: {
    visionRange: 8.8,
    attackRange: 3.0,
    atkCooldownMs: 1700,
    windupMs: 740,
    attackShape: "line",
    attackLength: 3.25,
    attackWidth: 1.25
  },
  obsidian_knight: {
    visionRange: 7.4,
    attackRange: 2.15,
    atkCooldownMs: 1750,
    windupMs: 720,
    attackShape: "cone",
    attackLength: 2.35,
    attackArcDeg: 105
  },
  inferno_golem: {
    visionRange: 8.4,
    attackRange: 2.5,
    atkCooldownMs: 1850,
    windupMs: 860,
    attackShape: "circle",
    attackRadius: 2.5
  },
  obsidian_overlord: {
    visionRange: 10.5,
    attackRange: 3.15,
    atkCooldownMs: 1600,
    windupMs: 900,
    attackShape: "cone",
    attackLength: 3.45,
    attackArcDeg: 125
  }
};

export function getMonsterSpec(kind) {
  return MONSTER_SPECS[kind] || {
    visionRange: 6.2,
    attackRange: 1.65,
    atkCooldownMs: 1900,
    windupMs: 680,
    attackShape: "circle",
    attackRadius: 1.65
  };
}

// Helper to expand horizontal wall runs concisely
function wallRow(y, xStart, xEnd, kind = "maze_wall") {
  const arr = [];
  for (let x = xStart; x <= xEnd; x++) arr.push({ x, y, kind });
  return arr;
}

function wallCol(x, yStart, yEnd, kind = "maze_wall") {
  const arr = [];
  for (let y = yStart; y <= yEnd; y++) arr.push({ x, y, kind });
  return arr;
}

function computeDefaultAnchors(width, height) {
  const cx = Math.floor(width / 2);
  return {
    spawn: { x: cx, y: height - 2.6 },
    returnSpawn: { x: cx, y: 3.1 },
    exit: { x: cx, y: height - 1.1 },
    portal: { x: cx, y: 2.0 },
    spring: { x: 2.8, y: Math.round(height * 0.5) + 0.2 },
    shortcut: { x: width - 3.2, y: Math.round(height * 0.5) + 0.2 }
  };
}

const FOREST_FLOORS = [
  // FLOOR 1: 20x12 Standard entry floor
  {
    floor: 1,
    namePt: "Trilho das Folhas",
    nameEn: "Leafy Trail",
    difficultyType: "standard",
    chest: { x: 13, y: 3.4 },
    layout: {
      width: 20,
      height: 12,
      difficultyType: "standard",
      theme: "leaf_trail",
      pathStyle: "straight",
      anchors: computeDefaultAnchors(20, 12),
      palette: {
        groundA: "#22462b",
        groundB: "#1e3f27",
        pathA: "#515e52",
        pathB: "#475348",
        borderBg: "#102417",
        canopyA: "#1a4227",
        canopyB: "#255b35",
        canopyHi: "#37854d",
        wallTop: "#4f6254",
        wallA: "#39493d",
        wallB: "#263229",
        moss: "#2e7d32",
        torchColor: "#ffca28",
        accent: "#59d17a",
        particleColor: "rgba(182, 255, 130,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "pillar" },
        { x: 14, y: 4, kind: "pillar" },
        { x: 5, y: 8, kind: "log" },
        { x: 14, y: 8, kind: "log" }
      ],
      decorations: [
        { x: 7, y: 5, kind: "flower" },
        { x: 12, y: 8, kind: "flower" },
        { x: 3, y: 3, kind: "fern" },
        { x: 16, y: 9, kind: "fern" }
      ]
    },
    enemies: [
      { kind: "moss_slime", namePt: "Slime Musgoso", nameEn: "Moss Slime", hp: 24, atk: 8, speed: 1.45, x: 7, y: 6.5 },
      { kind: "moss_slime", namePt: "Slime Musgoso", nameEn: "Moss Slime", hp: 24, atk: 8, speed: 1.45, x: 13, y: 6.5 }
    ]
  },

  // FLOOR 2: 24x14 Larger plaza clearing
  {
    floor: 2,
    namePt: "Clareira Úmida",
    nameEn: "Damp Clearing",
    difficultyType: "standard",
    chest: { x: 8, y: 3.4 },
    layout: {
      width: 24,
      height: 14,
      difficultyType: "standard",
      theme: "mist_clearing",
      pathStyle: "plaza",
      anchors: computeDefaultAnchors(24, 14),
      palette: {
        groundA: "#1b453b",
        groundB: "#173d34",
        pathA: "#455956",
        pathB: "#3b4e4b",
        borderBg: "#0d231e",
        canopyA: "#143c33",
        canopyB: "#1c5448",
        canopyHi: "#2b7a69",
        wallTop: "#47605c",
        wallA: "#324744",
        wallB: "#20302e",
        moss: "#1f7a68",
        torchColor: "#7df9d6",
        accent: "#4de3c1",
        particleColor: "rgba(125, 249, 214,"
      },
      obstacles: [
        { x: 6, y: 4, kind: "boulder" },
        { x: 17, y: 4, kind: "boulder" },
        { x: 5, y: 9, kind: "pillar" },
        { x: 18, y: 9, kind: "pillar" },
        { x: 9, y: 9, kind: "log" }
      ],
      decorations: [
        { x: 7, y: 6, kind: "mushroom" },
        { x: 16, y: 6, kind: "mushroom" },
        { x: 14, y: 10, kind: "fern" },
        { x: 4, y: 10, kind: "mushroom" }
      ]
    },
    enemies: [
      { kind: "moss_slime", namePt: "Slime Musgoso", nameEn: "Moss Slime", hp: 26, atk: 9, speed: 1.5, x: 7, y: 8 },
      { kind: "moss_slime", namePt: "Slime Musgoso", nameEn: "Moss Slime", hp: 26, atk: 9, speed: 1.5, x: 16, y: 8 },
      { kind: "wild_boar", namePt: "Javali Silvestre", nameEn: "Wild Boar", hp: 34, atk: 11, speed: 1.9, x: 12, y: 6 }
    ]
  },

  // FLOOR 3: 26x16 Multi-corridor Maze (Labirinto)
  {
    floor: 3,
    namePt: "Labirinto das Raízes",
    nameEn: "Root Labyrinth",
    difficultyType: "maze",
    chest: { x: 21, y: 3.4 },
    layout: {
      width: 26,
      height: 16,
      difficultyType: "maze",
      theme: "ancient_roots",
      pathStyle: "twin",
      anchors: {
        ...computeDefaultAnchors(26, 16),
        spring: { x: 2.5, y: 12.2 }
      },
      palette: {
        groundA: "#2d3c20",
        groundB: "#27351c",
        pathA: "#615342",
        pathB: "#544738",
        borderBg: "#181d10",
        canopyA: "#293918",
        canopyB: "#3a4f22",
        canopyHi: "#516e30",
        wallTop: "#5c5344",
        wallA: "#453e32",
        wallB: "#2e2920",
        moss: "#4c7a2c",
        torchColor: "#ffb74d",
        accent: "#9ccc65",
        particleColor: "rgba(210, 235, 120,"
      },
      obstacles: [
        ...wallRow(11, 4, 10, "maze_wall"),
        ...wallRow(11, 15, 22, "maze_wall"),
        ...wallCol(10, 8, 10, "maze_wall"),
        ...wallCol(15, 8, 10, "maze_wall"),
        ...wallRow(7, 2, 7, "maze_wall"),
        ...wallRow(7, 18, 23, "maze_wall"),
        ...wallRow(4, 6, 11, "maze_wall"),
        ...wallRow(4, 14, 19, "maze_wall"),
        { x: 4, y: 3, kind: "corrupted_stump" },
        { x: 22, y: 13, kind: "corrupted_stump" }
      ],
      decorations: [
        { x: 12, y: 9, kind: "fern" },
        { x: 13, y: 5, kind: "mushroom" },
        { x: 4, y: 9, kind: "crack" },
        { x: 21, y: 5, kind: "fern" }
      ]
    },
    enemies: [
      { kind: "wild_boar", namePt: "Javali Silvestre", nameEn: "Wild Boar", hp: 36, atk: 11, speed: 1.95, x: 5, y: 9 },
      { kind: "wild_boar", namePt: "Javali Silvestre", nameEn: "Wild Boar", hp: 36, atk: 11, speed: 1.95, x: 20, y: 9 },
      { kind: "canopy_spider", namePt: "Aranha da Copa", nameEn: "Canopy Spider", hp: 38, atk: 12, speed: 2.05, x: 12.5, y: 5.5 },
      { kind: "canopy_spider", namePt: "Aranha da Copa", nameEn: "Canopy Spider", hp: 38, atk: 12, speed: 2.05, x: 20, y: 5 }
    ]
  },

  // FLOOR 4: 16x11 Smaller Hard Compact Arena
  {
    floor: 4,
    namePt: "Covil dos Lobos (Compacto)",
    nameEn: "Wolf Den (Compact)",
    difficultyType: "compact_hard",
    chest: { x: 11.5, y: 3.2 },
    layout: {
      width: 16,
      height: 11,
      difficultyType: "compact_hard",
      theme: "wolf_woods",
      pathStyle: "zig",
      anchors: computeDefaultAnchors(16, 11),
      palette: {
        groundA: "#22343b",
        groundB: "#1d2d33",
        pathA: "#4d5661",
        pathB: "#424a54",
        borderBg: "#111a20",
        canopyA: "#192d36",
        canopyB: "#23404d",
        canopyHi: "#325b6e",
        wallTop: "#545d69",
        wallA: "#3d444d",
        wallB: "#282d33",
        moss: "#2f6b64",
        torchColor: "#ffd54f",
        accent: "#80cbc4",
        particleColor: "rgba(160, 225, 240,"
      },
      obstacles: [
        { x: 4, y: 3, kind: "boulder" },
        { x: 12, y: 3, kind: "boulder" },
        { x: 5, y: 7, kind: "pillar" },
        { x: 10, y: 7, kind: "pillar" }
      ],
      decorations: [
        { x: 6, y: 4, kind: "crack" },
        { x: 10, y: 5, kind: "fern" },
        { x: 3, y: 6, kind: "flower" },
        { x: 12, y: 8, kind: "crack" }
      ]
    },
    enemies: [
      { kind: "forest_wolf", namePt: "Lobo da Floresta", nameEn: "Forest Wolf", hp: 46, atk: 14, speed: 2.2, x: 4.5, y: 5.5 },
      { kind: "forest_wolf", namePt: "Lobo da Floresta", nameEn: "Forest Wolf", hp: 46, atk: 14, speed: 2.2, x: 11.5, y: 5.5 },
      { kind: "alpha_wolf", namePt: "Lobo Alfa", nameEn: "Alpha Wolf", hp: 58, atk: 15, speed: 2.3, x: 8, y: 4.2 }
    ]
  },

  // FLOOR 5: 24x15 Mini-Boss Arena + Secret Bonus Alcove + Downward 5-Floor Shortcut
  {
    floor: 5,
    namePt: "Teia Sombria (Mini-Chefe)",
    nameEn: "Shadow Web (Mini-Boss)",
    difficultyType: "boss_arena",
    chest: { x: 15.5, y: 3.4 },
    secret: {
      wall: { x: 19, y: 3 },
      chest: { x: 21, y: 3 },
      roomTiles: [
        { x: 20, y: 2 }, { x: 21, y: 2 }, { x: 22, y: 2 },
        { x: 20, y: 3 }, { x: 21, y: 3 }, { x: 22, y: 3 },
        { x: 20, y: 4 }, { x: 21, y: 4 }, { x: 22, y: 4 }
      ],
      isFloor20Silver: false
    },
    layout: {
      width: 24,
      height: 15,
      difficultyType: "boss_arena",
      theme: "shadow_web",
      pathStyle: "diamond",
      anchors: computeDefaultAnchors(24, 15),
      palette: {
        groundA: "#2a233b",
        groundB: "#241e33",
        pathA: "#504661",
        pathB: "#443b54",
        borderBg: "#14101f",
        canopyA: "#241b38",
        canopyB: "#33264f",
        canopyHi: "#4c3875",
        wallTop: "#5a506e",
        wallA: "#423a52",
        wallB: "#2b2636",
        moss: "#6a3d8f",
        torchColor: "#e056fd",
        accent: "#d980fa",
        particleColor: "rgba(224, 130, 255,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "web_totem" },
        { x: 17, y: 4, kind: "web_totem" },
        { x: 6, y: 10, kind: "web_totem" },
        { x: 17, y: 10, kind: "web_totem" },
        { x: 8, y: 7, kind: "boulder" },
        { x: 15, y: 7, kind: "boulder" },
        { x: 19, y: 2, kind: "maze_wall" },
        { x: 19, y: 4, kind: "maze_wall" },
        { x: 19, y: 5, kind: "maze_wall" },
        { x: 20, y: 5, kind: "maze_wall" },
        { x: 21, y: 5, kind: "maze_wall" },
        { x: 22, y: 5, kind: "maze_wall" }
      ],
      decorations: [
        { x: 4, y: 5, kind: "web" },
        { x: 18, y: 6, kind: "web" },
        { x: 10, y: 10, kind: "web" },
        { x: 13, y: 4, kind: "web" }
      ]
    },
    enemies: [
      { kind: "canopy_spider", namePt: "Aranha da Copa", nameEn: "Canopy Spider", hp: 42, atk: 12, speed: 2.05, x: 7, y: 9 },
      { kind: "canopy_spider", namePt: "Aranha da Copa", nameEn: "Canopy Spider", hp: 42, atk: 12, speed: 2.05, x: 16, y: 9 },
      { kind: "spider_queen", namePt: "Aranha Rainha", nameEn: "Spider Queen", hp: 86, atk: 16, speed: 1.95, x: 11.5, y: 5.5, isMiniBoss: true }
    ]
  },

  // FLOOR 6: 22x14 Interactive Rune Plates Puzzle
  {
    floor: 6,
    namePt: "Portão das Runas (Puzzle)",
    nameEn: "Rune Gate (Puzzle)",
    difficultyType: "puzzle",
    chest: { x: 7.5, y: 2.6 },
    puzzle: {
      mode: "all", // Activate both West & East Rune Plates to unlock the Northern Stone Gate
      hintPt: "Pise ou ative as 2 Placas Rúnicas (Oeste e Leste) para abrir o Portão Norte!",
      hintEn: "Step on or activate both Rune Plates (West & East) to unlock the North Gate!",
      nodes: [
        { id: "p1", order: 1, x: 4, y: 8.5, labelPt: "Runa Oeste", labelEn: "West Rune" },
        { id: "p2", order: 2, x: 17, y: 8.5, labelPt: "Runa Leste", labelEn: "East Rune" }
      ],
      gates: [
        { x: 9, y: 4 },
        { x: 10, y: 4 },
        { x: 11, y: 4 },
        { x: 12, y: 4 }
      ]
    },
    layout: {
      width: 22,
      height: 14,
      difficultyType: "puzzle",
      theme: "verdant_ruins",
      pathStyle: "ruin_cross",
      anchors: computeDefaultAnchors(22, 14),
      palette: {
        groundA: "#2b422e",
        groundB: "#253a28",
        pathA: "#686d60",
        pathB: "#5a5f53",
        borderBg: "#132116",
        canopyA: "#1e4023",
        canopyB: "#2b5932",
        canopyHi: "#3f7d48",
        wallTop: "#6d7568",
        wallA: "#50574c",
        wallB: "#363b33",
        moss: "#3d8c40",
        torchColor: "#ffca28",
        accent: "#81c784",
        particleColor: "rgba(175, 240, 150,"
      },
      obstacles: [
        // Stone wall separating Northern Sanctuary, leaving 4-tile Gate opening at x=9..12
        ...wallRow(4, 1, 8, "maze_wall"),
        ...wallRow(4, 13, 20, "maze_wall"),
        { x: 6, y: 9, kind: "ruin_pillar" },
        { x: 15, y: 9, kind: "ruin_pillar" }
      ],
      decorations: [
        { x: 6, y: 6, kind: "crack" },
        { x: 15, y: 6, kind: "crack" },
        { x: 8, y: 10, kind: "flower" },
        { x: 13, y: 10, kind: "fern" }
      ]
    },
    enemies: [
      { kind: "forest_wolf", namePt: "Lobo da Floresta", nameEn: "Forest Wolf", hp: 46, atk: 13, speed: 2.1, x: 5.5, y: 6.5 },
      { kind: "goblin_scout", namePt: "Goblin Batedor", nameEn: "Goblin Scout", hp: 50, atk: 14, speed: 2.0, x: 11, y: 7 },
      { kind: "goblin_scout", namePt: "Goblin Batedor", nameEn: "Goblin Scout", hp: 50, atk: 14, speed: 2.0, x: 16.5, y: 6.5 }
    ]
  },

  // FLOOR 7: 28x17 Grand Winding Maze
  {
    floor: 7,
    namePt: "Labirinto do Altar Musgoso",
    nameEn: "Moss Altar Labyrinth",
    difficultyType: "maze",
    chest: { x: 23, y: 3.4 },
    layout: {
      width: 28,
      height: 17,
      difficultyType: "maze",
      theme: "moss_altar",
      pathStyle: "altar_ring",
      anchors: {
        ...computeDefaultAnchors(28, 17),
        spring: { x: 2.5, y: 13.0 }
      },
      palette: {
        groundA: "#163f3b",
        groundB: "#123632",
        pathA: "#3e5e5b",
        pathB: "#34504d",
        borderBg: "#0a1f1d",
        canopyA: "#113834",
        canopyB: "#19524c",
        canopyHi: "#287a71",
        wallTop: "#496b67",
        wallA: "#334f4c",
        wallB: "#203331",
        moss: "#26a69a",
        torchColor: "#64ffda",
        accent: "#64ffda",
        particleColor: "rgba(100, 255, 218,"
      },
      obstacles: [
        ...wallRow(12, 4, 11, "maze_wall"),
        ...wallRow(12, 16, 24, "maze_wall"),
        ...wallCol(8, 8, 11, "maze_wall"),
        ...wallCol(19, 8, 11, "maze_wall"),
        ...wallRow(8, 1, 5, "maze_wall"),
        ...wallRow(8, 11, 16, "maze_wall"),
        ...wallRow(8, 22, 26, "maze_wall"),
        ...wallRow(5, 5, 12, "maze_wall"),
        ...wallRow(5, 16, 23, "maze_wall"),
        { x: 4, y: 3, kind: "altar_stone" },
        { x: 14, y: 10, kind: "altar_stone" }
      ],
      decorations: [
        { x: 10, y: 6, kind: "rune" },
        { x: 17, y: 6, kind: "rune" },
        { x: 10, y: 10, kind: "rune" },
        { x: 17, y: 10, kind: "rune" }
      ]
    },
    enemies: [
      { kind: "goblin_guard", namePt: "Goblin Guardião", nameEn: "Goblin Guard", hp: 60, atk: 15, speed: 1.85, x: 5.5, y: 10 },
      { kind: "goblin_guard", namePt: "Goblin Guardião", nameEn: "Goblin Guard", hp: 60, atk: 15, speed: 1.85, x: 22, y: 10 },
      { kind: "forest_wisp", namePt: "Espectro da Mata", nameEn: "Forest Wisp", hp: 56, atk: 16, speed: 2.2, x: 13.5, y: 6.5 },
      { kind: "forest_wisp", namePt: "Espectro da Mata", nameEn: "Forest Wisp", hp: 56, atk: 16, speed: 2.2, x: 22, y: 3.8 }
    ]
  },

  // FLOOR 8: 17x12 Hard Claustrophobic Gauntlet
  {
    floor: 8,
    namePt: "Câmara dos Troncos (Difícil)",
    nameEn: "Corrupted Chamber (Hard)",
    difficultyType: "compact_hard",
    chest: { x: 12.5, y: 3.2 },
    layout: {
      width: 17,
      height: 12,
      difficultyType: "compact_hard",
      theme: "corrupted_trunks",
      pathStyle: "split_bridge",
      anchors: computeDefaultAnchors(17, 12),
      palette: {
        groundA: "#362a24",
        groundB: "#2e231e",
        pathA: "#5e4c42",
        pathB: "#504037",
        borderBg: "#1b120e",
        canopyA: "#33211a",
        canopyB: "#472e24",
        canopyHi: "#664334",
        wallTop: "#635147",
        wallA: "#4a3b33",
        wallB: "#302621",
        moss: "#bf360c",
        torchColor: "#ff7043",
        accent: "#ff8a65",
        particleColor: "rgba(255, 160, 100,"
      },
      obstacles: [
        { x: 4, y: 3, kind: "corrupted_stump" },
        { x: 13, y: 3, kind: "corrupted_stump" },
        { x: 6, y: 6, kind: "log" },
        { x: 10, y: 6, kind: "log" },
        { x: 4, y: 8, kind: "corrupted_stump" },
        { x: 13, y: 8, kind: "corrupted_stump" }
      ],
      decorations: [
        { x: 5, y: 5, kind: "ember_moss" },
        { x: 11, y: 5, kind: "ember_moss" },
        { x: 7, y: 8, kind: "mushroom" },
        { x: 10, y: 8, kind: "ember_moss" }
      ]
    },
    enemies: [
      { kind: "goblin_guard", namePt: "Goblin Guardião", nameEn: "Goblin Guard", hp: 64, atk: 16, speed: 1.9, x: 4.5, y: 6.5 },
      { kind: "young_treant", namePt: "Ente Jovem", nameEn: "Young Treant", hp: 78, atk: 17, speed: 1.7, x: 8.5, y: 4.5 },
      { kind: "goblin_guard", namePt: "Goblin Guardião", nameEn: "Goblin Guard", hp: 64, atk: 16, speed: 1.9, x: 12.5, y: 6.5 }
    ]
  },

  // FLOOR 9: 25x16 Ordered 3-Rune Sequence Puzzle
  {
    floor: 9,
    namePt: "Santuário da Sequência (Puzzle)",
    nameEn: "Sequence Sanctuary (Puzzle)",
    difficultyType: "puzzle",
    chest: { x: 16.5, y: 2.6 },
    puzzle: {
      mode: "sequence", // Must activate I -> II -> III in order!
      hintPt: "Ative as Runas na ordem exata (I → II → III) para abrir o Portão do Santuário!",
      hintEn: "Activate the Runes in exact order (I → II → III) to open the Sanctuary Gate!",
      nodes: [
        { id: "seq_1", order: 1, x: 5, y: 11.5, labelPt: "Runa I", labelEn: "Rune I" },
        { id: "seq_2", order: 2, x: 19, y: 11.5, labelPt: "Runa II", labelEn: "Rune II" },
        { id: "seq_3", order: 3, x: 12, y: 7.5, labelPt: "Runa III", labelEn: "Rune III" }
      ],
      gates: [
        { x: 10, y: 4 },
        { x: 11, y: 4 },
        { x: 12, y: 4 },
        { x: 13, y: 4 },
        { x: 14, y: 4 }
      ]
    },
    layout: {
      width: 25,
      height: 16,
      difficultyType: "puzzle",
      theme: "sanctuary_guard",
      pathStyle: "sanctuary_hall",
      anchors: computeDefaultAnchors(25, 16),
      palette: {
        groundA: "#1e2e2a",
        groundB: "#192623",
        pathA: "#525866",
        pathB: "#454b57",
        borderBg: "#0d1614",
        canopyA: "#172924",
        canopyB: "#203b33",
        canopyHi: "#2f574b",
        wallTop: "#5b6270",
        wallA: "#414752",
        wallB: "#2a2e36",
        moss: "#2e7d32",
        torchColor: "#ff5252",
        accent: "#ff8a80",
        particleColor: "rgba(255, 138, 128,"
      },
      obstacles: [
        ...wallRow(4, 1, 9, "maze_wall"),
        ...wallRow(4, 15, 23, "maze_wall"),
        { x: 4, y: 8, kind: "emerald_obelisk" },
        { x: 20, y: 8, kind: "emerald_obelisk" },
        { x: 9, y: 10, kind: "ruin_pillar" },
        { x: 15, y: 10, kind: "ruin_pillar" }
      ],
      decorations: [
        { x: 7, y: 6, kind: "rune" },
        { x: 17, y: 6, kind: "rune" },
        { x: 7, y: 12, kind: "crack" },
        { x: 17, y: 12, kind: "crack" }
      ]
    },
    enemies: [
      { kind: "dark_treant", namePt: "Ente Sombrio", nameEn: "Dark Treant", hp: 82, atk: 17, speed: 1.65, x: 7, y: 8.5 },
      { kind: "goblin_shaman", namePt: "Xamã Goblin", nameEn: "Goblin Shaman", hp: 68, atk: 18, speed: 1.95, x: 12, y: 6 },
      { kind: "dark_treant", namePt: "Ente Sombrio", nameEn: "Dark Treant", hp: 82, atk: 17, speed: 1.65, x: 17, y: 8.5 }
    ]
  },

  // FLOOR 10: 28x18 Grand Elder Boss Chamber
  {
    floor: 10,
    namePt: "Coração da Floresta (Chefe)",
    nameEn: "Heart of the Forest (Boss)",
    difficultyType: "boss_arena",
    chest: { x: 18.5, y: 3.4 },
    layout: {
      width: 28,
      height: 18,
      difficultyType: "boss_arena",
      theme: "elder_heart",
      pathStyle: "royal_carpet",
      anchors: computeDefaultAnchors(28, 18),
      palette: {
        groundA: "#163321",
        groundB: "#122b1c",
        pathA: "#5a6953",
        pathB: "#4c5946",
        borderBg: "#09170e",
        canopyA: "#13331e",
        canopyB: "#1c4d2d",
        canopyHi: "#2e7a48",
        wallTop: "#6e7a5a",
        wallA: "#4d573e",
        wallB: "#313827",
        moss: "#f5c518",
        torchColor: "#f5c518",
        accent: "#f5c518",
        particleColor: "rgba(245, 215, 90,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "emerald_obelisk" },
        { x: 22, y: 4, kind: "emerald_obelisk" },
        { x: 5, y: 12, kind: "emerald_obelisk" },
        { x: 22, y: 12, kind: "emerald_obelisk" },
        { x: 10, y: 10, kind: "altar_stone" },
        { x: 17, y: 10, kind: "altar_stone" }
      ],
      decorations: [
        { x: 11, y: 5, kind: "rune" },
        { x: 16, y: 5, kind: "rune" },
        { x: 7, y: 6, kind: "crystal_sprout" },
        { x: 20, y: 6, kind: "crystal_sprout" }
      ]
    },
    enemies: [
      { kind: "treant_sentinel", namePt: "Sentinela Ente", nameEn: "Treant Sentinel", hp: 64, atk: 14, speed: 1.65, x: 8, y: 9 },
      { kind: "elder_forest_guardian", namePt: "Guardião Ancião da Floresta", nameEn: "Elder Forest Guardian", hp: 165, atk: 20, speed: 1.75, x: 14, y: 6, isBoss: true },
      { kind: "treant_sentinel", namePt: "Sentinela Ente", nameEn: "Treant Sentinel", hp: 64, atk: 14, speed: 1.65, x: 19.5, y: 9 }
    ]
  }
];

const CRYSTAL_BASE = [
  // FLOOR 1: 20x12 Crystal Grotto
  {
    floor: 1,
    namePt: "Gruta de Quartzo",
    nameEn: "Quartz Grotto",
    difficultyType: "standard",
    chest: { x: 13.5, y: 3.4 },
    layout: {
      width: 20,
      height: 12,
      difficultyType: "standard",
      theme: "quartz_grotto",
      pathStyle: "straight",
      anchors: computeDefaultAnchors(20, 12),
      palette: {
        groundA: "#16293d",
        groundB: "#122334",
        pathA: "#3c546b",
        pathB: "#33485c",
        borderBg: "#09131f",
        canopyA: "#152a45",
        canopyB: "#1e3d63",
        canopyHi: "#35669c",
        wallTop: "#527191",
        wallA: "#374f69",
        wallB: "#223245",
        moss: "#38bdf8",
        torchColor: "#5eead4",
        accent: "#67e8f9",
        particleColor: "rgba(103, 232, 249,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "crystal_pillar" },
        { x: 14, y: 4, kind: "crystal_pillar" },
        { x: 5, y: 8, kind: "quartz_cluster" },
        { x: 14, y: 8, kind: "quartz_cluster" }
      ],
      decorations: [
        { x: 7, y: 5, kind: "crystal_cluster" },
        { x: 12, y: 8, kind: "crystal_cluster" },
        { x: 3, y: 3, kind: "rune" },
        { x: 16, y: 9, kind: "crystal_cluster" }
      ]
    },
    enemies: [
      { kind: "quartz_slime", namePt: "Slime de Quartzo", nameEn: "Quartz Slime", hp: 36, atk: 12, speed: 1.55, x: 7, y: 6.5 },
      { kind: "quartz_slime", namePt: "Slime de Quartzo", nameEn: "Quartz Slime", hp: 36, atk: 12, speed: 1.55, x: 13, y: 6.5 }
    ]
  },

  // FLOOR 2: 23x14 Echo Gallery
  {
    floor: 2,
    namePt: "Galeria dos Ecos",
    nameEn: "Echo Gallery",
    difficultyType: "standard",
    chest: { x: 7.5, y: 3.4 },
    layout: {
      width: 23,
      height: 14,
      difficultyType: "standard",
      theme: "echo_gallery",
      pathStyle: "plaza",
      anchors: computeDefaultAnchors(23, 14),
      palette: {
        groundA: "#1b2442",
        groundB: "#171f38",
        pathA: "#454c73",
        pathB: "#3a4063",
        borderBg: "#0b0f1f",
        canopyA: "#1d2247",
        canopyB: "#2a3166",
        canopyHi: "#444fa1",
        wallTop: "#5c6294",
        wallA: "#3e436b",
        wallB: "#262a47",
        moss: "#818cf8",
        torchColor: "#a5b4fc",
        accent: "#a78bfa",
        particleColor: "rgba(167, 139, 250,"
      },
      obstacles: [
        { x: 6, y: 4, kind: "quartz_cluster" },
        { x: 16, y: 4, kind: "quartz_cluster" },
        { x: 5, y: 9, kind: "crystal_pillar" },
        { x: 17, y: 9, kind: "crystal_pillar" }
      ],
      decorations: [
        { x: 7, y: 6, kind: "crystal_cluster" },
        { x: 15, y: 6, kind: "crystal_cluster" },
        { x: 13, y: 10, kind: "rune" }
      ]
    },
    enemies: [
      { kind: "quartz_slime", namePt: "Slime de Quartzo", nameEn: "Quartz Slime", hp: 40, atk: 13, speed: 1.6, x: 6.5, y: 7.5 },
      { kind: "shadow_bat", namePt: "Morcego Sombrio", nameEn: "Shadow Bat", hp: 42, atk: 14, speed: 2.25, x: 11.5, y: 5.8 },
      { kind: "shadow_bat", namePt: "Morcego Sombrio", nameEn: "Shadow Bat", hp: 42, atk: 14, speed: 2.25, x: 16.5, y: 7.5 }
    ]
  },

  // FLOOR 3: 26x16 Quartz Labyrinth
  {
    floor: 3,
    namePt: "Labirinto de Ametista",
    nameEn: "Amethyst Labyrinth",
    difficultyType: "maze",
    chest: { x: 21, y: 3.4 },
    layout: {
      width: 26,
      height: 16,
      difficultyType: "maze",
      theme: "amethyst_maze",
      pathStyle: "twin",
      anchors: {
        ...computeDefaultAnchors(26, 16),
        spring: { x: 2.5, y: 12.2 }
      },
      palette: {
        groundA: "#221a3b",
        groundB: "#1c1530",
        pathA: "#4b416b",
        pathB: "#40375c",
        borderBg: "#100b1f",
        canopyA: "#261a45",
        canopyB: "#362561",
        canopyHi: "#513891",
        wallTop: "#64568a",
        wallA: "#463c63",
        wallB: "#2b243d",
        moss: "#c084fc",
        torchColor: "#e879f9",
        accent: "#d8b4fe",
        particleColor: "rgba(216, 180, 254,"
      },
      obstacles: [
        ...wallRow(11, 4, 10, "maze_wall"),
        ...wallRow(11, 15, 22, "maze_wall"),
        ...wallCol(10, 8, 10, "maze_wall"),
        ...wallCol(15, 8, 10, "maze_wall"),
        ...wallRow(8, 11, 15, "maze_wall"),
        ...wallRow(7, 2, 7, "maze_wall"),
        ...wallRow(7, 18, 23, "maze_wall"),
        ...wallRow(4, 6, 11, "maze_wall"),
        ...wallRow(4, 14, 19, "maze_wall"),
        { x: 4, y: 3, kind: "crystal_pillar" },
        { x: 22, y: 13, kind: "quartz_cluster" }
      ],
      decorations: [
        { x: 12, y: 9, kind: "crystal_cluster" },
        { x: 13, y: 5, kind: "rune" },
        { x: 4, y: 9, kind: "crack" },
        { x: 21, y: 5, kind: "crystal_cluster" }
      ]
    },
    enemies: [
      { kind: "shadow_bat", namePt: "Morcego Sombrio", nameEn: "Shadow Bat", hp: 46, atk: 14, speed: 2.25, x: 5.5, y: 9.2 },
      { kind: "crystal_spider", namePt: "Aranha Cristalina", nameEn: "Crystal Spider", hp: 52, atk: 15, speed: 2.05, x: 19.5, y: 9.2 },
      { kind: "cave_stalker", namePt: "Predador da Caverna", nameEn: "Cave Stalker", hp: 56, atk: 16, speed: 2.2, x: 12.5, y: 5.5 },
      { kind: "crystal_spider", namePt: "Aranha Cristalina", nameEn: "Crystal Spider", hp: 52, atk: 15, speed: 2.05, x: 20, y: 5.2 }
    ]
  },

  // FLOOR 4: 21x14 Resonant Crystals Puzzle (Toggle Mode!)
  {
    floor: 4,
    namePt: "Cristais Ressonantes (Puzzle)",
    nameEn: "Resonant Crystals (Puzzle)",
    difficultyType: "puzzle",
    chest: { x: 14, y: 2.6 },
    puzzle: {
      mode: "toggle",
      hintPt: "Ative os Cristais Ressonantes: cada cristal alterna a si e aos ligados até todos ficarem verdes!",
      hintEn: "Activate Resonant Crystals: each crystal flips itself and linked ones until all glow green!",
      nodes: [
        { id: "c1", order: 1, x: 4, y: 9.5, initialActive: false, toggles: ["c1", "c2"], labelPt: "Cristal Oeste", labelEn: "West Crystal" },
        { id: "c2", order: 2, x: 10, y: 8.0, initialActive: true, toggles: ["c1", "c2", "c3"], labelPt: "Cristal Central", labelEn: "Center Crystal" },
        { id: "c3", order: 3, x: 16, y: 9.5, initialActive: false, toggles: ["c2", "c3"], labelPt: "Cristal Leste", labelEn: "East Crystal" }
      ],
      gates: [
        { x: 8, y: 4 },
        { x: 9, y: 4 },
        { x: 10, y: 4 },
        { x: 11, y: 4 },
        { x: 12, y: 4 }
      ]
    },
    layout: {
      width: 21,
      height: 14,
      difficultyType: "puzzle",
      theme: "resonant_crystals",
      pathStyle: "ruin_cross",
      anchors: computeDefaultAnchors(21, 14),
      palette: {
        groundA: "#162d3d",
        groundB: "#122634",
        pathA: "#3d5e70",
        pathB: "#334f5e",
        borderBg: "#0a1721",
        canopyA: "#133042",
        canopyB: "#1b445e",
        canopyHi: "#2c6c94",
        wallTop: "#4f758a",
        wallA: "#365261",
        wallB: "#21333d",
        moss: "#22d3ee",
        torchColor: "#67e8f9",
        accent: "#22d3ee",
        particleColor: "rgba(34, 211, 238,"
      },
      obstacles: [
        ...wallRow(4, 1, 7, "maze_wall"),
        ...wallRow(4, 13, 19, "maze_wall"),
        { x: 7, y: 6, kind: "crystal_pillar" },
        { x: 13, y: 6, kind: "crystal_pillar" }
      ],
      decorations: [
        { x: 7, y: 9, kind: "rune" },
        { x: 13, y: 9, kind: "rune" },
        { x: 5, y: 6, kind: "crystal_cluster" },
        { x: 15, y: 6, kind: "crystal_cluster" }
      ]
    },
    enemies: [
      { kind: "crystal_spider", namePt: "Aranha Cristalina", nameEn: "Crystal Spider", hp: 52, atk: 15, speed: 2.05, x: 5.5, y: 6.2 },
      { kind: "prism_elemental", namePt: "Elemental Prismático", nameEn: "Prism Elemental", hp: 58, atk: 16, speed: 2.0, x: 10.5, y: 6.2 },
      { kind: "crystal_spider", namePt: "Aranha Cristalina", nameEn: "Crystal Spider", hp: 52, atk: 15, speed: 2.05, x: 15.5, y: 6.2 }
    ]
  },

  // FLOOR 5: 24x15 Mini-Boss + Downward Shortcut
  {
    floor: 5,
    namePt: "Câmara do Sentinela (Mini-Chefe)",
    nameEn: "Sentinel Vault (Mini-Boss)",
    difficultyType: "boss_arena",
    chest: { x: 16, y: 3.4 },
    layout: {
      width: 24,
      height: 15,
      difficultyType: "boss_arena",
      theme: "crystal_vault",
      pathStyle: "diamond",
      anchors: computeDefaultAnchors(24, 15),
      palette: {
        groundA: "#1b2945",
        groundB: "#162138",
        pathA: "#425478",
        pathB: "#364563",
        borderBg: "#0a1121",
        canopyA: "#182545",
        canopyB: "#243766",
        canopyHi: "#37559e",
        wallTop: "#5a6d94",
        wallA: "#3d4c69",
        wallB: "#252f42",
        moss: "#60a5fa",
        torchColor: "#93c5fd",
        accent: "#60a5fa",
        particleColor: "rgba(96, 165, 250,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "crystal_pillar" },
        { x: 18, y: 4, kind: "crystal_pillar" },
        { x: 6, y: 10, kind: "quartz_cluster" },
        { x: 17, y: 10, kind: "quartz_cluster" },
        { x: 8, y: 7, kind: "boulder" },
        { x: 15, y: 7, kind: "boulder" }
      ],
      decorations: [
        { x: 4, y: 5, kind: "crystal_cluster" },
        { x: 19, y: 5, kind: "crystal_cluster" },
        { x: 10, y: 10, kind: "rune" },
        { x: 13, y: 4, kind: "rune" }
      ]
    },
    enemies: [
      { kind: "shadow_bat", namePt: "Morcego Sombrio", nameEn: "Shadow Bat", hp: 50, atk: 15, speed: 2.3, x: 7, y: 9 },
      { kind: "shadow_bat", namePt: "Morcego Sombrio", nameEn: "Shadow Bat", hp: 50, atk: 15, speed: 2.3, x: 16, y: 9 },
      { kind: "crystal_sentinel", namePt: "Sentinela de Cristal", nameEn: "Crystal Sentinel", hp: 112, atk: 19, speed: 1.85, x: 11.5, y: 5.5, isMiniBoss: true }
    ]
  },

  // FLOOR 6: 16x11 Compact Hard Pocket
  {
    floor: 6,
    namePt: "Fenda Estreita (Difícil)",
    nameEn: "Narrow Rift (Hard)",
    difficultyType: "compact_hard",
    chest: { x: 11.5, y: 3.2 },
    layout: {
      width: 16,
      height: 11,
      difficultyType: "compact_hard",
      theme: "prism_pocket",
      pathStyle: "zig",
      anchors: computeDefaultAnchors(16, 11),
      palette: {
        groundA: "#162f33",
        groundB: "#12272b",
        pathA: "#375e63",
        pathB: "#2e4f54",
        borderBg: "#0a171a",
        canopyA: "#132f33",
        canopyB: "#1c464d",
        canopyHi: "#2d717d",
        wallTop: "#49747a",
        wallA: "#325257",
        wallB: "#1e3336",
        moss: "#2dd4bf",
        torchColor: "#5eead4",
        accent: "#5eead4",
        particleColor: "rgba(94, 234, 212,"
      },
      obstacles: [
        { x: 4, y: 3, kind: "quartz_cluster" },
        { x: 12, y: 3, kind: "quartz_cluster" },
        { x: 5, y: 7, kind: "crystal_pillar" },
        { x: 10, y: 7, kind: "crystal_pillar" }
      ],
      decorations: [
        { x: 6, y: 4, kind: "crack" },
        { x: 10, y: 5, kind: "crystal_cluster" }
      ]
    },
    enemies: [
      { kind: "cave_stalker", namePt: "Predador da Caverna", nameEn: "Cave Stalker", hp: 62, atk: 17, speed: 2.25, x: 4.5, y: 5.5 },
      { kind: "cave_stalker", namePt: "Predador da Caverna", nameEn: "Cave Stalker", hp: 62, atk: 17, speed: 2.25, x: 11.5, y: 5.5 },
      { kind: "quartz_golem", namePt: "Golem de Quartzo", nameEn: "Quartz Golem", hp: 82, atk: 19, speed: 1.65, x: 8, y: 4.2 }
    ]
  },

  // FLOOR 7: 27x17 Deep Geode Maze
  {
    floor: 7,
    namePt: "Labirinto da Geode Profunda",
    nameEn: "Deep Geode Labyrinth",
    difficultyType: "maze",
    chest: { x: 23, y: 3.4 },
    layout: {
      width: 27,
      height: 17,
      difficultyType: "maze",
      theme: "geode_maze",
      pathStyle: "altar_ring",
      anchors: {
        ...computeDefaultAnchors(27, 17),
        spring: { x: 2.5, y: 13.0 }
      },
      palette: {
        groundA: "#1d1a3d",
        groundB: "#171430",
        pathA: "#454070",
        pathB: "#39355e",
        borderBg: "#0b091c",
        canopyA: "#1e1a45",
        canopyB: "#2b2561",
        canopyHi: "#443a99",
        wallTop: "#5c558c",
        wallA: "#403b63",
        wallB: "#28243d",
        moss: "#a855f7",
        torchColor: "#f0abfc",
        accent: "#c084fc",
        particleColor: "rgba(192, 132, 252,"
      },
      obstacles: [
        ...wallRow(12, 4, 10, "maze_wall"),
        ...wallRow(12, 16, 23, "maze_wall"),
        ...wallCol(10, 9, 11, "maze_wall"),
        ...wallCol(16, 9, 11, "maze_wall"),
        ...wallRow(8, 11, 15, "maze_wall"),
        ...wallRow(7, 2, 7, "maze_wall"),
        ...wallRow(7, 19, 24, "maze_wall"),
        ...wallRow(5, 5, 11, "maze_wall"),
        ...wallRow(5, 15, 21, "maze_wall"),
        { x: 4, y: 3, kind: "crystal_pillar" },
        { x: 13, y: 10, kind: "quartz_cluster" }
      ],
      decorations: [
        { x: 9, y: 6, kind: "rune" },
        { x: 17, y: 6, kind: "rune" },
        { x: 10, y: 10, kind: "crystal_cluster" },
        { x: 16, y: 10, kind: "crystal_cluster" }
      ]
    },
    enemies: [
      { kind: "quartz_golem", namePt: "Golem de Quartzo", nameEn: "Quartz Golem", hp: 86, atk: 19, speed: 1.65, x: 5.5, y: 10 },
      { kind: "quartz_golem", namePt: "Golem de Quartzo", nameEn: "Quartz Golem", hp: 86, atk: 19, speed: 1.65, x: 21.5, y: 10 },
      { kind: "prism_elemental", namePt: "Elemental Prismático", nameEn: "Prism Elemental", hp: 74, atk: 18, speed: 2.15, x: 13.5, y: 6.5 },
      { kind: "prism_elemental", namePt: "Elemental Prismático", nameEn: "Prism Elemental", hp: 74, atk: 18, speed: 2.15, x: 22, y: 3.8 }
    ]
  },

  // FLOOR 8: 18x12 Prism Gauntlet (Compact Hard)
  {
    floor: 8,
    namePt: "Arena do Prisma (Difícil)",
    nameEn: "Prism Gauntlet (Hard)",
    difficultyType: "compact_hard",
    chest: { x: 13.5, y: 3.2 },
    layout: {
      width: 18,
      height: 12,
      difficultyType: "compact_hard",
      theme: "prism_gauntlet",
      pathStyle: "split_bridge",
      anchors: computeDefaultAnchors(18, 12),
      palette: {
        groundA: "#162936",
        groundB: "#11212b",
        pathA: "#3c586b",
        pathB: "#314857",
        borderBg: "#09131a",
        canopyA: "#152b38",
        canopyB: "#1f3e52",
        canopyHi: "#326485",
        wallTop: "#506d80",
        wallA: "#384c59",
        wallB: "#222f38",
        moss: "#38bdf8",
        torchColor: "#bae6fd",
        accent: "#38bdf8",
        particleColor: "rgba(56, 189, 248,"
      },
      obstacles: [
        { x: 4, y: 3, kind: "crystal_pillar" },
        { x: 13, y: 3, kind: "crystal_pillar" },
        { x: 6, y: 6, kind: "quartz_cluster" },
        { x: 11, y: 6, kind: "quartz_cluster" },
        { x: 4, y: 8, kind: "boulder" },
        { x: 13, y: 8, kind: "boulder" }
      ],
      decorations: [
        { x: 5, y: 5, kind: "crystal_cluster" },
        { x: 12, y: 5, kind: "crystal_cluster" },
        { x: 8, y: 8, kind: "rune" }
      ]
    },
    enemies: [
      { kind: "quartz_golem", namePt: "Golem de Quartzo", nameEn: "Quartz Golem", hp: 92, atk: 20, speed: 1.7, x: 4.5, y: 6.5 },
      { kind: "prism_elemental", namePt: "Elemental Prismático", nameEn: "Prism Elemental", hp: 78, atk: 19, speed: 2.1, x: 9, y: 4.5 },
      { kind: "quartz_golem", namePt: "Golem de Quartzo", nameEn: "Quartz Golem", hp: 92, atk: 20, speed: 1.7, x: 13.5, y: 6.5 }
    ]
  },

  // FLOOR 9: 25x16 4-Rune Ordered Sequence Puzzle
  {
    floor: 9,
    namePt: "Santuário de Safira (Puzzle)",
    nameEn: "Sapphire Sanctuary (Puzzle)",
    difficultyType: "puzzle",
    chest: { x: 16.5, y: 2.6 },
    puzzle: {
      mode: "sequence",
      hintPt: "Ative os 4 Selos de Safira na ordem exata (I → II → III → IV)!",
      hintEn: "Activate the 4 Sapphire Seals in exact order (I → II → III → IV)!",
      nodes: [
        { id: "seq_1", order: 1, x: 5, y: 11.5, labelPt: "Runa I", labelEn: "Rune I" },
        { id: "seq_2", order: 2, x: 19, y: 11.5, labelPt: "Runa II", labelEn: "Rune II" },
        { id: "seq_3", order: 3, x: 7, y: 7.5, labelPt: "Runa III", labelEn: "Rune III" },
        { id: "seq_4", order: 4, x: 17, y: 7.5, labelPt: "Runa IV", labelEn: "Rune IV" }
      ],
      gates: [
        { x: 10, y: 4 },
        { x: 11, y: 4 },
        { x: 12, y: 4 },
        { x: 13, y: 4 },
        { x: 14, y: 4 }
      ]
    },
    layout: {
      width: 25,
      height: 16,
      difficultyType: "puzzle",
      theme: "sapphire_sanctuary",
      pathStyle: "sanctuary_hall",
      anchors: computeDefaultAnchors(25, 16),
      palette: {
        groundA: "#16213e",
        groundB: "#111a33",
        pathA: "#3d4c73",
        pathB: "#313e5e",
        borderBg: "#090f21",
        canopyA: "#131e40",
        canopyB: "#1b2b5c",
        canopyHi: "#2c4696",
        wallTop: "#4f5f8c",
        wallA: "#364263",
        wallB: "#21283d",
        moss: "#38bdf8",
        torchColor: "#7dd3fc",
        accent: "#38bdf8",
        particleColor: "rgba(125, 211, 252,"
      },
      obstacles: [
        ...wallRow(4, 1, 9, "maze_wall"),
        ...wallRow(4, 15, 23, "maze_wall"),
        { x: 4, y: 8, kind: "crystal_pillar" },
        { x: 20, y: 8, kind: "crystal_pillar" },
        { x: 9, y: 10, kind: "quartz_cluster" },
        { x: 15, y: 10, kind: "quartz_cluster" }
      ],
      decorations: [
        { x: 10, y: 6, kind: "rune" },
        { x: 14, y: 6, kind: "rune" },
        { x: 7, y: 12, kind: "crystal_cluster" },
        { x: 17, y: 12, kind: "crystal_cluster" }
      ]
    },
    enemies: [
      { kind: "quartz_golem", namePt: "Golem de Quartzo", nameEn: "Quartz Golem", hp: 98, atk: 20, speed: 1.7, x: 7, y: 9.0 },
      { kind: "prism_elemental", namePt: "Elemental Prismático", nameEn: "Prism Elemental", hp: 82, atk: 20, speed: 2.1, x: 12, y: 6.0 },
      { kind: "quartz_golem", namePt: "Golem de Quartzo", nameEn: "Quartz Golem", hp: 98, atk: 20, speed: 1.7, x: 17, y: 9.0 }
    ]
  },

  // FLOOR 10: 28x18 Crystal Dragon Boss Chamber
  {
    floor: 10,
    namePt: "Trono do Dragão de Cristal (Chefe)",
    nameEn: "Crystal Dragon Throne (Boss)",
    difficultyType: "boss_arena",
    chest: { x: 18.5, y: 3.4 },
    layout: {
      width: 28,
      height: 18,
      difficultyType: "boss_arena",
      theme: "crystal_throne",
      pathStyle: "boss_ring",
      anchors: computeDefaultAnchors(28, 18),
      palette: {
        groundA: "#14223d",
        groundB: "#101b30",
        pathA: "#3c5078",
        pathB: "#314263",
        borderBg: "#080e1c",
        canopyA: "#122140",
        canopyB: "#1a305c",
        canopyHi: "#2b4f99",
        wallTop: "#556c96",
        wallA: "#394a69",
        wallB: "#222c40",
        moss: "#67e8f9",
        torchColor: "#67e8f9",
        accent: "#67e8f9",
        particleColor: "rgba(103, 232, 249,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "crystal_pillar" },
        { x: 22, y: 4, kind: "crystal_pillar" },
        { x: 5, y: 12, kind: "crystal_pillar" },
        { x: 22, y: 12, kind: "crystal_pillar" },
        { x: 10, y: 10, kind: "quartz_cluster" },
        { x: 17, y: 10, kind: "quartz_cluster" }
      ],
      decorations: [
        { x: 11, y: 5, kind: "rune" },
        { x: 16, y: 5, kind: "rune" },
        { x: 7, y: 6, kind: "crystal_cluster" },
        { x: 20, y: 6, kind: "crystal_cluster" }
      ]
    },
    enemies: [
      { kind: "crystal_spider", namePt: "Aranha Cristalina", nameEn: "Crystal Spider", hp: 72, atk: 17, speed: 2.05, x: 8, y: 9 },
      { kind: "crystal_dragon", namePt: "Dragão de Cristal", nameEn: "Crystal Dragon", hp: 220, atk: 24, speed: 1.85, x: 14, y: 6, isBoss: true },
      { kind: "crystal_spider", namePt: "Aranha Cristalina", nameEn: "Crystal Spider", hp: 72, atk: 17, speed: 2.05, x: 19.5, y: 9 }
    ]
  }
];

const EMBER_BASE = [
  // FLOOR 1: 20x12 Ash Gate
  {
    floor: 1,
    namePt: "Portão das Cinzas",
    nameEn: "Ash Gate",
    difficultyType: "standard",
    chest: { x: 13.5, y: 3.4 },
    layout: {
      width: 20,
      height: 12,
      difficultyType: "standard",
      theme: "ash_gate",
      pathStyle: "straight",
      anchors: computeDefaultAnchors(20, 12),
      palette: {
        groundA: "#331e19",
        groundB: "#2b1915",
        pathA: "#5c4138",
        pathB: "#4d362e",
        borderBg: "#1a0c09",
        canopyA: "#381813",
        canopyB: "#52231b",
        canopyHi: "#80362a",
        wallTop: "#754f44",
        wallA: "#52362e",
        wallB: "#33201b",
        moss: "#f97316",
        torchColor: "#fb923c",
        accent: "#fb923c",
        particleColor: "rgba(251, 146, 60,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "obsidian_pillar" },
        { x: 14, y: 4, kind: "obsidian_pillar" },
        { x: 5, y: 8, kind: "lava_brazier" },
        { x: 14, y: 8, kind: "lava_brazier" }
      ],
      decorations: [
        { x: 7, y: 5, kind: "lava_crack" },
        { x: 12, y: 8, kind: "lava_crack" },
        { x: 3, y: 3, kind: "ember_moss" },
        { x: 16, y: 9, kind: "ember_moss" }
      ]
    },
    enemies: [
      { kind: "magma_slime", namePt: "Slime de Magma", nameEn: "Magma Slime", hp: 48, atk: 15, speed: 1.65, x: 7, y: 6.5 },
      { kind: "magma_slime", namePt: "Slime de Magma", nameEn: "Magma Slime", hp: 48, atk: 15, speed: 1.65, x: 13, y: 6.5 }
    ]
  },

  // FLOOR 2: 24x14 Cinder Courtyard
  {
    floor: 2,
    namePt: "Pátio das Brasas",
    nameEn: "Cinder Courtyard",
    difficultyType: "standard",
    chest: { x: 8, y: 3.4 },
    layout: {
      width: 24,
      height: 14,
      difficultyType: "standard",
      theme: "cinder_courtyard",
      pathStyle: "plaza",
      anchors: computeDefaultAnchors(24, 14),
      palette: {
        groundA: "#3b1c1c",
        groundB: "#311717",
        pathA: "#633f3f",
        pathB: "#543434",
        borderBg: "#1c0a0a",
        canopyA: "#3d1616",
        canopyB: "#5c2020",
        canopyHi: "#8f3232",
        wallTop: "#7d5151",
        wallA: "#593737",
        wallB: "#382121",
        moss: "#ef4444",
        torchColor: "#f87171",
        accent: "#fb7185",
        particleColor: "rgba(248, 113, 113,"
      },
      obstacles: [
        { x: 6, y: 4, kind: "lava_brazier" },
        { x: 17, y: 4, kind: "lava_brazier" },
        { x: 5, y: 9, kind: "obsidian_pillar" },
        { x: 18, y: 9, kind: "obsidian_pillar" }
      ],
      decorations: [
        { x: 7, y: 6, kind: "lava_crack" },
        { x: 16, y: 6, kind: "lava_crack" },
        { x: 14, y: 10, kind: "ember_moss" }
      ]
    },
    enemies: [
      { kind: "magma_slime", namePt: "Slime de Magma", nameEn: "Magma Slime", hp: 54, atk: 16, speed: 1.7, x: 7, y: 8 },
      { kind: "ember_imp", namePt: "Diabrete de Brasa", nameEn: "Ember Imp", hp: 58, atk: 17, speed: 2.25, x: 12, y: 6 },
      { kind: "ember_imp", namePt: "Diabrete de Brasa", nameEn: "Ember Imp", hp: 58, atk: 17, speed: 2.25, x: 16, y: 8 }
    ]
  },

  // FLOOR 3: 26x16 Basalt Labyrinth
  {
    floor: 3,
    namePt: "Labirinto de Basalto",
    nameEn: "Basalt Labyrinth",
    difficultyType: "maze",
    chest: { x: 21, y: 3.4 },
    layout: {
      width: 26,
      height: 16,
      difficultyType: "maze",
      theme: "basalt_maze",
      pathStyle: "twin",
      anchors: {
        ...computeDefaultAnchors(26, 16),
        spring: { x: 2.5, y: 12.2 }
      },
      palette: {
        groundA: "#2b1d19",
        groundB: "#241814",
        pathA: "#54413b",
        pathB: "#473731",
        borderBg: "#140c0a",
        canopyA: "#301b15",
        canopyB: "#47281e",
        canopyHi: "#703e2f",
        wallTop: "#6e564e",
        wallA: "#4d3b36",
        wallB: "#302421",
        moss: "#f59e0b",
        torchColor: "#fbbf24",
        accent: "#fb923c",
        particleColor: "rgba(251, 191, 36,"
      },
      obstacles: [
        ...wallRow(11, 4, 10, "maze_wall"),
        ...wallRow(11, 15, 22, "maze_wall"),
        ...wallCol(10, 8, 10, "maze_wall"),
        ...wallCol(15, 8, 10, "maze_wall"),
        ...wallRow(8, 11, 15, "maze_wall"),
        ...wallRow(7, 2, 7, "maze_wall"),
        ...wallRow(7, 18, 23, "maze_wall"),
        ...wallRow(4, 6, 11, "maze_wall"),
        ...wallRow(4, 14, 19, "maze_wall"),
        { x: 4, y: 3, kind: "lava_brazier" },
        { x: 22, y: 13, kind: "obsidian_pillar" }
      ],
      decorations: [
        { x: 12, y: 9, kind: "lava_crack" },
        { x: 13, y: 5, kind: "rune" },
        { x: 4, y: 9, kind: "ember_moss" },
        { x: 21, y: 5, kind: "lava_crack" }
      ]
    },
    enemies: [
      { kind: "ash_hound", namePt: "Cão das Cinzas", nameEn: "Ash Hound", hp: 64, atk: 18, speed: 2.35, x: 5.5, y: 9 },
      { kind: "ash_hound", namePt: "Cão das Cinzas", nameEn: "Ash Hound", hp: 64, atk: 18, speed: 2.35, x: 20, y: 9 },
      { kind: "ember_imp", namePt: "Diabrete de Brasa", nameEn: "Ember Imp", hp: 62, atk: 18, speed: 2.25, x: 12.5, y: 5.5 },
      { kind: "ember_imp", namePt: "Diabrete de Brasa", nameEn: "Ember Imp", hp: 62, atk: 18, speed: 2.25, x: 20, y: 5 }
    ]
  },

  // FLOOR 4: 22x14 4-Brazier Ring Toggle Puzzle
  {
    floor: 4,
    namePt: "Braseiros em Cadeia (Puzzle)",
    nameEn: "Linked Braziers (Puzzle)",
    difficultyType: "puzzle",
    chest: { x: 15, y: 2.6 },
    puzzle: {
      mode: "toggle",
      hintPt: "Acenda os 4 Braseiros em Anel! Cada braseiro alterna a si e ao próximo no anel.",
      hintEn: "Ignite all 4 Ring Braziers! Each brazier flips itself and its clockwise neighbor.",
      nodes: [
        { id: "b1", order: 1, x: 5, y: 10.5, initialActive: true, toggles: ["b1", "b2"], labelPt: "Braseiro I", labelEn: "Brazier I" },
        { id: "b2", order: 2, x: 16, y: 10.5, initialActive: false, toggles: ["b2", "b3"], labelPt: "Braseiro II", labelEn: "Brazier II" },
        { id: "b3", order: 3, x: 16, y: 6.5, initialActive: true, toggles: ["b3", "b4"], labelPt: "Braseiro III", labelEn: "Brazier III" },
        { id: "b4", order: 4, x: 5, y: 6.5, initialActive: false, toggles: ["b4", "b1"], labelPt: "Braseiro IV", labelEn: "Brazier IV" }
      ],
      gates: [
        { x: 9, y: 4 },
        { x: 10, y: 4 },
        { x: 11, y: 4 },
        { x: 12, y: 4 }
      ]
    },
    layout: {
      width: 22,
      height: 14,
      difficultyType: "puzzle",
      theme: "brazier_ritual",
      pathStyle: "ruin_cross",
      anchors: computeDefaultAnchors(22, 14),
      palette: {
        groundA: "#331c18",
        groundB: "#291613",
        pathA: "#5e4038",
        pathB: "#4f352e",
        borderBg: "#170a08",
        canopyA: "#361813",
        canopyB: "#4f231b",
        canopyHi: "#7d372a",
        wallTop: "#754f47",
        wallA: "#523630",
        wallB: "#33201c",
        moss: "#fb923c",
        torchColor: "#f97316",
        accent: "#fdba74",
        particleColor: "rgba(253, 186, 116,"
      },
      obstacles: [
        ...wallRow(4, 1, 8, "maze_wall"),
        ...wallRow(4, 13, 20, "maze_wall"),
        { x: 8, y: 8, kind: "obsidian_pillar" },
        { x: 13, y: 8, kind: "obsidian_pillar" }
      ],
      decorations: [
        { x: 10, y: 7, kind: "rune" },
        { x: 11, y: 10, kind: "lava_crack" },
        { x: 7, y: 10, kind: "ember_moss" },
        { x: 14, y: 7, kind: "ember_moss" }
      ]
    },
    enemies: [
      { kind: "ash_hound", namePt: "Cão das Cinzas", nameEn: "Ash Hound", hp: 68, atk: 18, speed: 2.3, x: 7, y: 8.5 },
      { kind: "lava_elemental", namePt: "Elemental de Lava", nameEn: "Lava Elemental", hp: 74, atk: 19, speed: 2.05, x: 11, y: 6.2 },
      { kind: "ash_hound", namePt: "Cão das Cinzas", nameEn: "Ash Hound", hp: 68, atk: 18, speed: 2.3, x: 14.5, y: 8.5 }
    ]
  },

  // FLOOR 5: 24x15 Mini-Boss + Downward Shortcut
  {
    floor: 5,
    namePt: "Forja do Inferno (Mini-Chefe)",
    nameEn: "Inferno Foundry (Mini-Boss)",
    difficultyType: "boss_arena",
    chest: { x: 16, y: 3.4 },
    layout: {
      width: 24,
      height: 15,
      difficultyType: "boss_arena",
      theme: "foundry_core",
      pathStyle: "diamond",
      anchors: computeDefaultAnchors(24, 15),
      palette: {
        groundA: "#36181b",
        groundB: "#2b1316",
        pathA: "#613a3f",
        pathB: "#523035",
        borderBg: "#1a080a",
        canopyA: "#3b1418",
        canopyB: "#571e24",
        canopyHi: "#872f38",
        wallTop: "#7a4d52",
        wallA: "#573539",
        wallB: "#361f22",
        moss: "#f43f5e",
        torchColor: "#fb7185",
        accent: "#fb7185",
        particleColor: "rgba(251, 113, 133,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "obsidian_pillar" },
        { x: 18, y: 4, kind: "obsidian_pillar" },
        { x: 6, y: 10, kind: "lava_brazier" },
        { x: 17, y: 10, kind: "lava_brazier" },
        { x: 8, y: 7, kind: "boulder" },
        { x: 15, y: 7, kind: "boulder" }
      ],
      decorations: [
        { x: 4, y: 5, kind: "lava_crack" },
        { x: 19, y: 5, kind: "lava_crack" },
        { x: 10, y: 10, kind: "ember_moss" },
        { x: 13, y: 4, kind: "rune" }
      ]
    },
    enemies: [
      { kind: "ember_imp", namePt: "Diabrete de Brasa", nameEn: "Ember Imp", hp: 66, atk: 18, speed: 2.3, x: 7, y: 9 },
      { kind: "ember_imp", namePt: "Diabrete de Brasa", nameEn: "Ember Imp", hp: 66, atk: 18, speed: 2.3, x: 16, y: 9 },
      { kind: "inferno_golem", namePt: "Golem Infernal", nameEn: "Inferno Golem", hp: 135, atk: 22, speed: 1.8, x: 11.5, y: 5.5, isMiniBoss: true }
    ]
  },

  // FLOOR 6: 22x14 Elemental Cycle Sync Puzzle (Cycle Mode!)
  {
    floor: 6,
    namePt: "Selos Elementais (Puzzle)",
    nameEn: "Elemental Seals (Puzzle)",
    difficultyType: "puzzle",
    chest: { x: 7.5, y: 2.6 },
    puzzle: {
      mode: "cycle",
      cycleCount: 3,
      cycleIcons: ["🔥", "💎", "🌿"],
      cycleLabelsPt: ["Brasa", "Cristal", "Raiz"],
      cycleLabelsEn: ["Ember", "Crystal", "Root"],
      hintPt: "Gire cada Selo Elemental até coincidir com o símbolo alvo indicado (🔥 / 💎 / 🌿)!",
      hintEn: "Cycle each Elemental Seal until it matches its shown target emblem (🔥 / 💎 / 🌿)!",
      nodes: [
        { id: "el_1", order: 1, x: 5, y: 8.5, state: 0, targetState: 1, initialActive: false, labelPt: "Selo Oeste", labelEn: "West Seal" },
        { id: "el_2", order: 2, x: 11, y: 9.5, state: 2, targetState: 0, initialActive: false, labelPt: "Selo Central", labelEn: "Center Seal" },
        { id: "el_3", order: 3, x: 16, y: 8.5, state: 1, targetState: 2, initialActive: false, labelPt: "Selo Leste", labelEn: "East Seal" }
      ],
      gates: [
        { x: 9, y: 4 },
        { x: 10, y: 4 },
        { x: 11, y: 4 },
        { x: 12, y: 4 }
      ]
    },
    layout: {
      width: 22,
      height: 14,
      difficultyType: "puzzle",
      theme: "elemental_seals",
      pathStyle: "sanctuary_hall",
      anchors: computeDefaultAnchors(22, 14),
      palette: {
        groundA: "#2e1f2d",
        groundB: "#261925",
        pathA: "#584457",
        pathB: "#4a3949",
        borderBg: "#140b14",
        canopyA: "#301d2f",
        canopyB: "#472b45",
        canopyHi: "#70446e",
        wallTop: "#70596f",
        wallA: "#4f3e4e",
        wallB: "#332632",
        moss: "#f59e0b",
        torchColor: "#fbbf24",
        accent: "#fbbf24",
        particleColor: "rgba(251, 191, 36,"
      },
      obstacles: [
        ...wallRow(4, 1, 8, "maze_wall"),
        ...wallRow(4, 13, 20, "maze_wall"),
        { x: 8, y: 6, kind: "obsidian_pillar" },
        { x: 13, y: 6, kind: "obsidian_pillar" }
      ],
      decorations: [
        { x: 7, y: 10, kind: "rune" },
        { x: 14, y: 10, kind: "rune" },
        { x: 9, y: 7, kind: "lava_crack" },
        { x: 12, y: 7, kind: "lava_crack" }
      ]
    },
    enemies: [
      { kind: "lava_elemental", namePt: "Elemental de Lava", nameEn: "Lava Elemental", hp: 78, atk: 20, speed: 2.05, x: 6, y: 6 },
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 96, atk: 21, speed: 1.85, x: 11, y: 6.8 },
      { kind: "lava_elemental", namePt: "Elemental de Lava", nameEn: "Lava Elemental", hp: 78, atk: 20, speed: 2.05, x: 16, y: 6 }
    ]
  },

  // FLOOR 7: 28x17 Magma Catacombs Maze
  {
    floor: 7,
    namePt: "Catacumbas do Magma",
    nameEn: "Magma Catacombs",
    difficultyType: "maze",
    chest: { x: 23, y: 3.4 },
    layout: {
      width: 28,
      height: 17,
      difficultyType: "maze",
      theme: "magma_catacombs",
      pathStyle: "altar_ring",
      anchors: {
        ...computeDefaultAnchors(28, 17),
        spring: { x: 2.5, y: 13.0 }
      },
      palette: {
        groundA: "#2b1918",
        groundB: "#241413",
        pathA: "#543b39",
        pathB: "#47312f",
        borderBg: "#140908",
        canopyA: "#2e1614",
        canopyB: "#45211e",
        canopyHi: "#6e3530",
        wallTop: "#6e514f",
        wallA: "#4d3836",
        wallB: "#302221",
        moss: "#fb7185",
        torchColor: "#fb923c",
        accent: "#fb7185",
        particleColor: "rgba(251, 113, 133,"
      },
      obstacles: [
        ...wallRow(12, 4, 11, "maze_wall"),
        ...wallRow(12, 16, 24, "maze_wall"),
        ...wallCol(8, 8, 11, "maze_wall"),
        ...wallCol(19, 8, 11, "maze_wall"),
        ...wallRow(8, 11, 16, "maze_wall"),
        ...wallRow(8, 1, 5, "maze_wall"),
        ...wallRow(8, 22, 26, "maze_wall"),
        ...wallRow(5, 5, 12, "maze_wall"),
        ...wallRow(5, 16, 23, "maze_wall"),
        { x: 4, y: 3, kind: "lava_brazier" },
        { x: 14, y: 10, kind: "obsidian_pillar" }
      ],
      decorations: [
        { x: 10, y: 6, kind: "lava_crack" },
        { x: 17, y: 6, kind: "lava_crack" },
        { x: 10, y: 10, kind: "rune" },
        { x: 17, y: 10, kind: "rune" }
      ]
    },
    enemies: [
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 104, atk: 21, speed: 1.9, x: 5.5, y: 10 },
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 104, atk: 21, speed: 1.9, x: 22, y: 10 },
      { kind: "lava_elemental", namePt: "Elemental de Lava", nameEn: "Lava Elemental", hp: 86, atk: 21, speed: 2.15, x: 13.5, y: 6.5 },
      { kind: "ash_hound", namePt: "Cão das Cinzas", nameEn: "Ash Hound", hp: 78, atk: 20, speed: 2.35, x: 22, y: 3.8 }
    ]
  },

  // FLOOR 8: 17x12 Obsidian Gauntlet (Compact Hard)
  {
    floor: 8,
    namePt: "Arena de Obsidiana (Difícil)",
    nameEn: "Obsidian Arena (Hard)",
    difficultyType: "compact_hard",
    chest: { x: 12.5, y: 3.2 },
    layout: {
      width: 17,
      height: 12,
      difficultyType: "compact_hard",
      theme: "obsidian_arena",
      pathStyle: "split_bridge",
      anchors: computeDefaultAnchors(17, 12),
      palette: {
        groundA: "#241b21",
        groundB: "#1e161b",
        pathA: "#4c3e47",
        pathB: "#40343c",
        borderBg: "#120c10",
        canopyA: "#291b24",
        canopyB: "#3d2835",
        canopyHi: "#613f54",
        wallTop: "#63515c",
        wallA: "#453840",
        wallB: "#2b2228",
        moss: "#f43f5e",
        torchColor: "#fb7185",
        accent: "#fb7185",
        particleColor: "rgba(244, 63, 94,"
      },
      obstacles: [
        { x: 4, y: 3, kind: "obsidian_pillar" },
        { x: 13, y: 3, kind: "obsidian_pillar" },
        { x: 6, y: 6, kind: "lava_brazier" },
        { x: 10, y: 6, kind: "lava_brazier" },
        { x: 4, y: 8, kind: "boulder" },
        { x: 13, y: 8, kind: "boulder" }
      ],
      decorations: [
        { x: 5, y: 5, kind: "ember_moss" },
        { x: 11, y: 5, kind: "ember_moss" },
        { x: 8, y: 8, kind: "lava_crack" }
      ]
    },
    enemies: [
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 108, atk: 22, speed: 1.9, x: 4.5, y: 6.5 },
      { kind: "lava_elemental", namePt: "Elemental de Lava", nameEn: "Lava Elemental", hp: 92, atk: 21, speed: 2.1, x: 8.5, y: 4.5 },
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 108, atk: 22, speed: 1.9, x: 12.5, y: 6.5 }
    ]
  },

  // FLOOR 9: 26x16 Ancient 4-Rune Seal Sequence Puzzle
  {
    floor: 9,
    namePt: "Altar do Senhor Ígneo (Puzzle)",
    nameEn: "Firelord Altar (Puzzle)",
    difficultyType: "puzzle",
    chest: { x: 17, y: 2.6 },
    puzzle: {
      mode: "sequence",
      hintPt: "Ative os 4 Selos da Brasa na ordem exata (I → II → III → IV)!",
      hintEn: "Activate the 4 Ember Seals in exact order (I → II → III → IV)!",
      nodes: [
        { id: "seq_1", order: 1, x: 5, y: 11.5, labelPt: "Selo I", labelEn: "Seal I" },
        { id: "seq_2", order: 2, x: 20, y: 11.5, labelPt: "Selo II", labelEn: "Seal II" },
        { id: "seq_3", order: 3, x: 7, y: 7.2, labelPt: "Selo III", labelEn: "Seal III" },
        { id: "seq_4", order: 4, x: 18, y: 7.2, labelPt: "Selo IV", labelEn: "Seal IV" }
      ],
      gates: [
        { x: 10, y: 4 },
        { x: 11, y: 4 },
        { x: 12, y: 4 },
        { x: 13, y: 4 },
        { x: 14, y: 4 },
        { x: 15, y: 4 }
      ]
    },
    layout: {
      width: 26,
      height: 16,
      difficultyType: "puzzle",
      theme: "firelord_altar",
      pathStyle: "sanctuary_hall",
      anchors: computeDefaultAnchors(26, 16),
      palette: {
        groundA: "#2b1718",
        groundB: "#241314",
        pathA: "#54383b",
        pathB: "#472f31",
        borderBg: "#14090a",
        canopyA: "#301517",
        canopyB: "#472022",
        canopyHi: "#703235",
        wallTop: "#704f52",
        wallA: "#4f3739",
        wallB: "#332224",
        moss: "#f97316",
        torchColor: "#fb923c",
        accent: "#fb923c",
        particleColor: "rgba(251, 146, 60,"
      },
      obstacles: [
        ...wallRow(4, 1, 9, "maze_wall"),
        ...wallRow(4, 16, 24, "maze_wall"),
        { x: 4, y: 8, kind: "obsidian_pillar" },
        { x: 21, y: 8, kind: "obsidian_pillar" },
        { x: 10, y: 10, kind: "lava_brazier" },
        { x: 16, y: 10, kind: "lava_brazier" }
      ],
      decorations: [
        { x: 11, y: 6, kind: "rune" },
        { x: 15, y: 6, kind: "rune" },
        { x: 7, y: 12, kind: "lava_crack" },
        { x: 18, y: 12, kind: "lava_crack" }
      ]
    },
    enemies: [
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 114, atk: 22, speed: 1.9, x: 7, y: 9.0 },
      { kind: "lava_elemental", namePt: "Elemental de Lava", nameEn: "Lava Elemental", hp: 96, atk: 22, speed: 2.15, x: 13, y: 6.0 },
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 114, atk: 22, speed: 1.9, x: 18.5, y: 9.0 }
    ]
  },

  // FLOOR 10: 28x18 Obsidian Overlord Boss Chamber
  {
    floor: 10,
    namePt: "Trono da Obsidiana (Chefe)",
    nameEn: "Obsidian Throne (Boss)",
    difficultyType: "boss_arena",
    chest: { x: 18.5, y: 3.4 },
    layout: {
      width: 28,
      height: 18,
      difficultyType: "boss_arena",
      theme: "volcano_throne",
      pathStyle: "royal_carpet",
      anchors: computeDefaultAnchors(28, 18),
      palette: {
        groundA: "#291215",
        groundB: "#210e10",
        pathA: "#542e33",
        pathB: "#47272b",
        borderBg: "#120607",
        canopyA: "#2b1013",
        canopyB: "#42181d",
        canopyHi: "#6e2830",
        wallTop: "#6e474b",
        wallA: "#4d3033",
        wallB: "#301d1f",
        moss: "#f5c518",
        torchColor: "#ff5722",
        accent: "#fb923c",
        particleColor: "rgba(255, 110, 64,"
      },
      obstacles: [
        { x: 5, y: 4, kind: "obsidian_pillar" },
        { x: 22, y: 4, kind: "obsidian_pillar" },
        { x: 5, y: 12, kind: "obsidian_pillar" },
        { x: 22, y: 12, kind: "obsidian_pillar" },
        { x: 10, y: 10, kind: "lava_brazier" },
        { x: 17, y: 10, kind: "lava_brazier" }
      ],
      decorations: [
        { x: 11, y: 5, kind: "rune" },
        { x: 16, y: 5, kind: "rune" },
        { x: 7, y: 6, kind: "lava_crack" },
        { x: 20, y: 6, kind: "lava_crack" }
      ]
    },
    enemies: [
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 96, atk: 20, speed: 1.9, x: 8, y: 9 },
      { kind: "obsidian_overlord", namePt: "Senhor da Obsidiana", nameEn: "Obsidian Overlord", hp: 280, atk: 27, speed: 1.9, x: 14, y: 6, isBoss: true },
      { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: 96, atk: 20, speed: 1.9, x: 19.5, y: 9 }
    ]
  }
];

function makeSecretAlcove(width, isFloor20Silver = false) {
  const wallX = width - 5;
  const chestX = width - 3;
  const roomTiles = [];
  for (let y = 2; y <= 4; y++) {
    for (let x = wallX + 1; x <= width - 2; x++) {
      roomTiles.push({ x, y });
    }
  }
  const enclosingObstacles = [
    { x: wallX, y: 2, kind: "maze_wall" },
    { x: wallX, y: 4, kind: "maze_wall" },
    { x: wallX, y: 5, kind: "maze_wall" }
  ];
  for (let x = wallX + 1; x <= width - 2; x++) {
    enclosingObstacles.push({ x, y: 5, kind: "maze_wall" });
  }
  return {
    secret: {
      wall: { x: wallX, y: 3 },
      chest: { x: chestX, y: 3 },
      roomTiles,
      isFloor20Silver: Boolean(isFloor20Silver)
    },
    enclosingObstacles
  };
}

function makeProceduralCrystalFloor({
  floor,
  namePt,
  nameEn,
  difficultyType,
  width,
  height,
  theme,
  pathStyle,
  groundHexA,
  groundHexB,
  accentHex,
  puzzle = null,
  hasSecret = false,
  isFloor20Silver = false,
  hasMiniBoss = false
}) {
  const cx = Math.floor(width / 2);
  const anchors = computeDefaultAnchors(width, height);
  const obstacles = [];
  const decorations = [
    { x: 4, y: height - 4, kind: "crystal_cluster" },
    { x: width - 5, y: height - 4, kind: "crystal_cluster" },
    { x: cx - 2, y: Math.floor(height / 2) + 1, kind: "rune" }
  ];

  let chest = { x: Math.max(4, cx - 4.5), y: 3.3 };
  if (puzzle) {
    obstacles.push(...wallRow(4, 1, cx - 3, "maze_wall"));
    obstacles.push(...wallRow(4, cx + 2, width - 2, "maze_wall"));
    obstacles.push({ x: 5, y: height - 4, kind: "crystal_pillar" });
    obstacles.push({ x: width - 6, y: height - 4, kind: "crystal_pillar" });
    chest = { x: Math.min(width - 3.5, cx + 3.5), y: 2.6 };
  } else if (difficultyType === "maze") {
    anchors.spring = { x: 2.5, y: height - 3.2 };
    obstacles.push(...wallRow(height - 5, 4, cx - 2, "maze_wall"));
    obstacles.push(...wallRow(height - 5, cx + 2, width - 5, "maze_wall"));
    obstacles.push(...wallRow(6, 3, cx - 3, "maze_wall"));
    obstacles.push(...wallRow(6, cx + 3, width - 4, "maze_wall"));
    obstacles.push({ x: 4, y: 3, kind: "crystal_pillar" });
  } else {
    obstacles.push({ x: 5, y: 4, kind: "crystal_pillar" });
    obstacles.push({ x: width - 6, y: Math.max(6, height - 4), kind: "quartz_cluster" });
    obstacles.push({ x: 5, y: height - 4, kind: "quartz_cluster" });
  }

  let secret = null;
  if (hasSecret) {
    const alc = makeSecretAlcove(width, isFloor20Silver);
    secret = alc.secret;
    obstacles.push(...alc.enclosingObstacles);
    chest = { x: Math.min(secret.wall.x - 3.5, cx + 3.5), y: 3.4 };
  }

  const tierIdx = floor - 10;
  const baseHp = Math.round(78 + tierIdx * 6.5);
  const baseAtk = Math.round(17 + tierIdx * 0.45);
  const enemies = [
    { kind: "crystal_spider", namePt: "Aranha Cristalina", nameEn: "Crystal Spider", hp: baseHp, atk: baseAtk, speed: 2.08, x: Math.max(4, cx - 5), y: Math.min(height - 4, Math.floor(height * 0.6)) },
    { kind: "prism_elemental", namePt: "Elemental Prismático", nameEn: "Prism Elemental", hp: baseHp + 10, atk: baseAtk + 1, speed: 2.12, x: Math.min(width - 6, cx + 4), y: Math.min(height - 4, Math.floor(height * 0.6)) },
    hasMiniBoss
      ? {
          kind: "crystal_sentinel",
          namePt: isFloor20Silver ? "Guardião do Cofre de Prata" : "Sentinela de Cristal",
          nameEn: isFloor20Silver ? "Silver Vault Sentinel" : "Crystal Sentinel",
          hp: Math.round(baseHp * 1.45),
          atk: baseAtk + 3,
          speed: 1.9,
          x: cx - 0.5,
          y: 5.5,
          isMiniBoss: true
        }
      : {
          kind: "quartz_golem",
          namePt: "Golem de Quartzo",
          nameEn: "Quartz Golem",
          hp: baseHp + 20,
          atk: baseAtk + 2,
          speed: 1.75,
          x: cx - 0.5,
          y: 6.2
        }
  ];

  return {
    floor,
    namePt,
    nameEn,
    difficultyType,
    chest,
    ...(puzzle ? { puzzle } : {}),
    ...(secret ? { secret } : {}),
    layout: {
      width,
      height,
      difficultyType,
      theme,
      pathStyle,
      anchors,
      palette: {
        groundA: groundHexA,
        groundB: groundHexB,
        pathA: "#3f5375",
        pathB: "#344563",
        borderBg: "#09111f",
        canopyA: "#162645",
        canopyB: "#203663",
        canopyHi: "#34579e",
        wallTop: "#586d94",
        wallA: "#3c4c6b",
        wallB: "#242e42",
        moss: accentHex,
        torchColor: accentHex,
        accent: accentHex,
        particleColor: "rgba(125, 211, 252,"
      },
      obstacles,
      decorations
    },
    enemies
  };
}

function makeProceduralEmberFloor({
  floor,
  namePt,
  nameEn,
  difficultyType,
  width,
  height,
  theme,
  pathStyle,
  groundHexA,
  groundHexB,
  accentHex,
  puzzle = null,
  hasSecret = false,
  hasMiniBoss = false
}) {
  const cx = Math.floor(width / 2);
  const anchors = computeDefaultAnchors(width, height);
  const obstacles = [];
  const decorations = [
    { x: 4, y: height - 4, kind: "lava_crack" },
    { x: width - 5, y: height - 4, kind: "lava_crack" },
    { x: cx - 2, y: Math.floor(height / 2) + 1, kind: "rune" }
  ];

  let chest = { x: Math.max(4, cx - 4.5), y: 3.3 };
  if (puzzle) {
    obstacles.push(...wallRow(4, 1, cx - 3, "maze_wall"));
    obstacles.push(...wallRow(4, cx + 2, width - 2, "maze_wall"));
    obstacles.push({ x: 5, y: height - 4, kind: "obsidian_pillar" });
    obstacles.push({ x: width - 6, y: height - 4, kind: "obsidian_pillar" });
    chest = { x: Math.min(width - 3.5, cx + 3.5), y: 2.6 };
  } else if (difficultyType === "maze") {
    anchors.spring = { x: 2.5, y: height - 3.2 };
    obstacles.push(...wallRow(height - 5, 4, cx - 2, "maze_wall"));
    obstacles.push(...wallRow(height - 5, cx + 2, width - 5, "maze_wall"));
    obstacles.push(...wallRow(6, 3, cx - 3, "maze_wall"));
    obstacles.push(...wallRow(6, cx + 3, width - 4, "maze_wall"));
    obstacles.push({ x: 4, y: 3, kind: "lava_brazier" });
  } else {
    obstacles.push({ x: 5, y: 4, kind: "obsidian_pillar" });
    obstacles.push({ x: width - 6, y: Math.max(6, height - 4), kind: "lava_brazier" });
    obstacles.push({ x: 5, y: height - 4, kind: "lava_brazier" });
  }

  let secret = null;
  if (hasSecret) {
    const alc = makeSecretAlcove(width, false);
    secret = alc.secret;
    obstacles.push(...alc.enclosingObstacles);
    chest = { x: Math.min(secret.wall.x - 3.5, cx + 3.5), y: 3.4 };
  }

  const tierIdx = floor - 30;
  const baseHp = Math.round(145 + tierIdx * 6.0);
  const baseAtk = Math.round(24 + tierIdx * 0.42);
  const enemies = [
    { kind: "obsidian_knight", namePt: "Cavaleiro de Obsidiana", nameEn: "Obsidian Knight", hp: baseHp + 16, atk: baseAtk + 1, speed: 1.95, x: Math.max(4, cx - 5), y: Math.min(height - 4, Math.floor(height * 0.6)) },
    { kind: "lava_elemental", namePt: "Elemental de Lava", nameEn: "Lava Elemental", hp: baseHp, atk: baseAtk, speed: 2.15, x: Math.min(width - 6, cx + 4), y: Math.min(height - 4, Math.floor(height * 0.6)) },
    hasMiniBoss
      ? {
          kind: "inferno_golem",
          namePt: "Golem Infernal",
          nameEn: "Inferno Golem",
          hp: Math.round(baseHp * 1.45),
          atk: baseAtk + 3,
          speed: 1.85,
          x: cx - 0.5,
          y: 5.5,
          isMiniBoss: true
        }
      : {
          kind: "ash_hound",
          namePt: "Cão das Cinzas",
          nameEn: "Ash Hound",
          hp: baseHp - 8,
          atk: baseAtk,
          speed: 2.38,
          x: cx - 0.5,
          y: 6.2
        }
  ];

  return {
    floor,
    namePt,
    nameEn,
    difficultyType,
    chest,
    ...(puzzle ? { puzzle } : {}),
    ...(secret ? { secret } : {}),
    layout: {
      width,
      height,
      difficultyType,
      theme,
      pathStyle,
      anchors,
      palette: {
        groundA: groundHexA,
        groundB: groundHexB,
        pathA: "#593b37",
        pathB: "#4a312d",
        borderBg: "#170908",
        canopyA: "#361613",
        canopyB: "#4f201b",
        canopyHi: "#7d332b",
        wallTop: "#754f48",
        wallA: "#523631",
        wallB: "#33201d",
        moss: accentHex,
        torchColor: accentHex,
        accent: accentHex,
        particleColor: "rgba(251, 146, 60,"
      },
      obstacles,
      decorations
    },
    enemies
  };
}

function buildTogglePuzzle(width, height, hintPt, hintEn) {
  const cx = Math.floor(width / 2);
  return {
    mode: "toggle",
    hintPt,
    hintEn,
    nodes: [
      { id: "tg_1", order: 1, x: 4, y: height - 4, initialActive: true, toggles: ["tg_1", "tg_2"], labelPt: "Runa I", labelEn: "Rune I" },
      { id: "tg_2", order: 2, x: width - 5, y: height - 4, initialActive: false, toggles: ["tg_2", "tg_3"], labelPt: "Runa II", labelEn: "Rune II" },
      { id: "tg_3", order: 3, x: width - 5, y: 6.5, initialActive: true, toggles: ["tg_3", "tg_4"], labelPt: "Runa III", labelEn: "Rune III" },
      { id: "tg_4", order: 4, x: 4, y: 6.5, initialActive: false, toggles: ["tg_4", "tg_1"], labelPt: "Runa IV", labelEn: "Rune IV" }
    ],
    gates: [
      { x: cx - 2, y: 4 },
      { x: cx - 1, y: 4 },
      { x: cx, y: 4 },
      { x: cx + 1, y: 4 }
    ]
  };
}

function buildSequencePuzzle(width, height, hintPt, hintEn) {
  const cx = Math.floor(width / 2);
  return {
    mode: "sequence",
    hintPt,
    hintEn,
    nodes: [
      { id: "seq_1", order: 1, x: 4, y: height - 4, labelPt: "Selo I", labelEn: "Seal I" },
      { id: "seq_2", order: 2, x: width - 5, y: height - 4, labelPt: "Selo II", labelEn: "Seal II" },
      { id: "seq_3", order: 3, x: 5, y: 7, labelPt: "Selo III", labelEn: "Seal III" },
      { id: "seq_4", order: 4, x: width - 6, y: 7, labelPt: "Selo IV", labelEn: "Seal IV" }
    ],
    gates: [
      { x: cx - 2, y: 4 },
      { x: cx - 1, y: 4 },
      { x: cx, y: 4 },
      { x: cx + 1, y: 4 }
    ]
  };
}

function buildAllPuzzle(width, height, hintPt, hintEn) {
  const cx = Math.floor(width / 2);
  return {
    mode: "all",
    hintPt,
    hintEn,
    nodes: [
      { id: "al_1", order: 1, x: 4, y: height - 4, labelPt: "Placa Oeste", labelEn: "West Plate" },
      { id: "al_2", order: 2, x: cx, y: Math.floor(height * 0.65), labelPt: "Placa Central", labelEn: "Center Plate" },
      { id: "al_3", order: 3, x: width - 5, y: height - 4, labelPt: "Placa Leste", labelEn: "East Plate" }
    ],
    gates: [
      { x: cx - 2, y: 4 },
      { x: cx - 1, y: 4 },
      { x: cx, y: 4 },
      { x: cx + 1, y: 4 }
    ]
  };
}

function buildCyclePuzzle(width, height, hintPt, hintEn) {
  const cx = Math.floor(width / 2);
  return {
    mode: "cycle",
    cycleCount: 3,
    cycleIcons: ["🔥", "💎", "🌿"],
    cycleLabelsPt: ["Brasa", "Cristal", "Raiz"],
    cycleLabelsEn: ["Ember", "Crystal", "Root"],
    hintPt,
    hintEn,
    nodes: [
      { id: "cy_1", order: 1, x: 5, y: height - 4.5, state: 0, targetState: 1, initialActive: false, labelPt: "Selo I", labelEn: "Seal I" },
      { id: "cy_2", order: 2, x: cx, y: height - 3.5, state: 2, targetState: 0, initialActive: false, labelPt: "Selo II", labelEn: "Seal II" },
      { id: "cy_3", order: 3, x: width - 6, y: height - 4.5, state: 1, targetState: 2, initialActive: false, labelPt: "Selo III", labelEn: "Seal III" }
    ],
    gates: [
      { x: cx - 2, y: 4 },
      { x: cx - 1, y: 4 },
      { x: cx, y: 4 },
      { x: cx + 1, y: 4 }
    ]
  };
}

function cloneAndScaleHandcraftedFloor(base, globalFloor, hpScale, atkBonus, secretCfg = null) {
  const f = JSON.parse(JSON.stringify(base));
  f.floor = globalFloor;
  f.enemies = (f.enemies || []).map((e) => ({
    ...e,
    hp: Math.round(e.hp * hpScale),
    atk: Math.round(e.atk + atkBonus)
  }));
  if (secretCfg) {
    f.secret = secretCfg.secret;
    f.layout.obstacles = [...(f.layout.obstacles || []), ...secretCfg.enclosingObstacles];
  }
  return f;
}

function buildPhase2CrystalFloors() {
  const out = [];
  // Floors 11..19 from CRYSTAL_BASE[0..8], scaled strictly above Phase 1
  for (let i = 0; i < 9; i++) {
    const globalFloor = 11 + i;
    const hpScale = 1.95 + i * 0.06;
    const atkBonus = 5 + Math.floor(i * 0.4);
    const sec = globalFloor === 12 ? makeSecretAlcove(CRYSTAL_BASE[i].layout.width, false) : null;
    out.push(cloneAndScaleHandcraftedFloor(CRYSTAL_BASE[i], globalFloor, hpScale, atkBonus, sec));
  }

  // Floor 20: Secret Silver Vault Chamber (once-per-account 2 Silver inside secret chest!)
  out.push(
    makeProceduralCrystalFloor({
      floor: 20,
      namePt: "Cofre Secreto da Prata (Mini-Chefe)",
      nameEn: "Secret Silver Vault (Mini-Boss)",
      difficultyType: "boss_arena",
      width: 25,
      height: 15,
      theme: "silver_vault_f20",
      pathStyle: "diamond",
      groundHexA: "#162646",
      groundHexB: "#111e38",
      accentHex: "#7dd3fc",
      hasSecret: true,
      isFloor20Silver: true,
      hasMiniBoss: true
    })
  );

  // Floors 21..29
  const specs21to29 = [
    { f: 21, pt: "Salão do Berilo", en: "Beryl Hall", type: "standard", w: 22, h: 14, style: "plaza", cA: "#152b3b", cB: "#10222f", acc: "#38bdf8" },
    { f: 22, pt: "Fissura Turquesa (Difícil)", en: "Turquoise Rift (Hard)", type: "compact_hard", w: 17, h: 12, style: "zig", cA: "#142e38", cB: "#0f242c", acc: "#2dd4bf" },
    { f: 23, pt: "Labirinto de Topázio", en: "Topaz Labyrinth", type: "maze", w: 26, h: 16, style: "twin", cA: "#1f2442", cB: "#181d36", acc: "#818cf8" },
    {
      f: 24, pt: "Câmara dos Reflexos (Puzzle)", en: "Mirror Chamber (Puzzle)", type: "puzzle", w: 22, h: 14, style: "ruin_cross", cA: "#172b45", cB: "#122238", acc: "#60a5fa",
      puzzle: buildTogglePuzzle(22, 14, "Alterne os 4 Cristais Espelhados até ficarem todos acesos!", "Toggle all 4 Mirror Crystals until every rune glows!")
    },
    { f: 25, pt: "Bastião Prismático (Mini-Chefe)", en: "Prism Bastion (Mini-Boss)", type: "boss_arena", w: 24, h: 15, style: "altar_ring", cA: "#1b2447", cB: "#151c38", acc: "#a78bfa", hasMiniBoss: true },
    { f: 26, pt: "Corredor de Cobalto (Difícil)", en: "Cobalt Gauntlet (Hard)", type: "compact_hard", w: 18, h: 12, style: "split_bridge", cA: "#15263d", cB: "#101e30", acc: "#38bdf8" },
    { f: 27, pt: "Galeria Escondida", en: "Hidden Gallery", type: "standard", w: 24, h: 14, style: "sanctuary_hall", cA: "#1c2a40", cB: "#162133", acc: "#67e8f9", hasSecret: true },
    { f: 28, pt: "Labirinto Astral", en: "Astral Labyrinth", type: "maze", w: 27, h: 17, style: "maze_corridor", cA: "#211d45", cB: "#191636", acc: "#c084fc" },
    {
      f: 29, pt: "Antecâmara do Dragão (Puzzle)", en: "Dragon Antechamber (Puzzle)", type: "puzzle", w: 25, h: 16, style: "royal_carpet", cA: "#152140", cB: "#101933", acc: "#7dd3fc",
      puzzle: buildSequencePuzzle(25, 16, "Ative os 4 Selos Profundos na ordem exata (I → II → III → IV)!", "Activate the 4 Deep Seals in exact order (I → II → III → IV)!")
    }
  ];
  for (const s of specs21to29) {
    out.push(
      makeProceduralCrystalFloor({
        floor: s.f,
        namePt: s.pt,
        nameEn: s.en,
        difficultyType: s.type,
        width: s.w,
        height: s.h,
        theme: `crystal_f${s.f}`,
        pathStyle: s.style,
        groundHexA: s.cA,
        groundHexB: s.cB,
        accentHex: s.acc,
        puzzle: s.puzzle || null,
        hasSecret: !!s.hasSecret,
        hasMiniBoss: !!s.hasMiniBoss
      })
    );
  }

  // Floor 30: Crystal Dragon Milestone Boss
  out.push(cloneAndScaleHandcraftedFloor(CRYSTAL_BASE[9], 30, 1.55, 5));
  return out;
}

function buildPhase3EmberFloors() {
  const out = [];
  // Floors 31..39 from EMBER_BASE[0..8], scaled strictly above Phase 2
  for (let i = 0; i < 9; i++) {
    const globalFloor = 31 + i;
    const hpScale = 2.65 + i * 0.08;
    const atkBonus = 8 + Math.floor(i * 0.45);
    // Add secret alcove cleanly on Floor 35 (boss_arena 24x15)
    const sec = globalFloor === 35 ? makeSecretAlcove(EMBER_BASE[i].layout.width, false) : null;
    out.push(cloneAndScaleHandcraftedFloor(EMBER_BASE[i], globalFloor, hpScale, atkBonus, sec));
  }

  // Floors 40..59 (20 varied escalating volcanic chambers)
  const pathCycle = ["plaza", "zig", "twin", "ruin_cross", "diamond", "split_bridge", "altar_ring", "sanctuary_hall", "royal_carpet", "boss_ring"];
  for (let f = 40; f <= 59; f++) {
    const idx = f - 40;
    let type = "standard";
    let w = 22 + (idx % 4);
    let h = 14 + (idx % 3);
    let puzzle = null;
    let hasMiniBoss = false;
    let hasSecret = false;

    if (f % 5 === 0) {
      type = "boss_arena";
      w = 24;
      h = 15;
      hasMiniBoss = true;
      if (f === 45 || f === 55) hasSecret = true;
    } else if (f === 44) {
      type = "puzzle";
      w = 22;
      h = 14;
      puzzle = buildAllPuzzle(w, h, "Pise nas 3 Placas Vulcânicas para abrir o portão!", "Step on all 3 Volcanic Plates to unlock the gate!");
    } else if (f === 49) {
      type = "puzzle";
      w = 22;
      h = 14;
      puzzle = buildTogglePuzzle(w, h, "Acenda os 4 Braseiros Encadeados até brilharem verdes!", "Light all 4 Linked Braziers until every seal turns green!");
    } else if (f === 54) {
      type = "puzzle";
      w = 23;
      h = 15;
      puzzle = buildCyclePuzzle(w, h, "Alinhe os 3 Selos Elementais com o símbolo alvo indicado!", "Align the 3 Elemental Seals with their target emblem!");
    } else if (f === 58) {
      type = "puzzle";
      w = 26;
      h = 16;
      puzzle = buildSequencePuzzle(w, h, "Ative os 4 Selos da Obsidiana na ordem (I → II → III → IV)!", "Activate the 4 Obsidian Seals in order (I → II → III → IV)!");
    } else if (f % 4 === 3) {
      type = "maze";
      w = 26 + (idx % 3);
      h = 16 + (idx % 2);
    } else if (f % 4 === 2) {
      type = "compact_hard";
      w = 17 + (idx % 2);
      h = 11 + (idx % 2);
    }

    const r = 42 + ((idx * 7) % 24);
    const g = 22 + ((idx * 5) % 16);
    const b = 22 + ((idx * 3) % 18);
    const hex = (n) => Math.max(10, Math.min(240, n)).toString(16).padStart(2, "0");
    const groundHexA = `#${hex(r)}${hex(g)}${hex(b)}`;
    const groundHexB = `#${hex(r - 6)}${hex(g - 4)}${hex(b - 4)}`;

    out.push(
      makeProceduralEmberFloor({
        floor: f,
        namePt: hasMiniBoss
          ? `Cidadela da Brasa ${f} (Mini-Chefe)`
          : puzzle
            ? `Santuário Ígneo ${f} (Puzzle)`
            : type === "maze"
              ? `Labirinto Vulcânico ${f}`
              : type === "compact_hard"
                ? `Arena Ardente ${f} (Difícil)`
                : `Galeria das Cinzas ${f}`,
        nameEn: hasMiniBoss
          ? `Ember Citadel ${f} (Mini-Boss)`
          : puzzle
            ? `Fiery Sanctuary ${f} (Puzzle)`
            : type === "maze"
              ? `Volcanic Maze ${f}`
              : type === "compact_hard"
                ? `Blazing Gauntlet ${f} (Hard)`
                : `Ashen Gallery ${f}`,
        difficultyType: type,
        width: w,
        height: h,
        theme: `ember_f${f}`,
        pathStyle: pathCycle[idx % pathCycle.length],
        groundHexA,
        groundHexB,
        accentHex: f % 2 === 0 ? "#fb923c" : "#fb7185",
        puzzle,
        hasSecret,
        hasMiniBoss
      })
    );
  }

  // Floor 60: Obsidian Overlord Final Boss
  out.push(cloneAndScaleHandcraftedFloor(EMBER_BASE[9], 60, 1.95, 11));
  return out;
}

const CRYSTAL_FLOORS = buildPhase2CrystalFloors();
const EMBER_FLOORS = buildPhase3EmberFloors();
const ALL_FLOORS = [...FOREST_FLOORS, ...CRYSTAL_FLOORS, ...EMBER_FLOORS];

const FLOORS_BY_PHASE = {
  forest_entrance: FOREST_FLOORS,
  crystal_caverns: CRYSTAL_FLOORS,
  ember_ruins: EMBER_FLOORS
};

export function getPhaseConfig(phaseId) {
  return DUNGEON_PHASES.find((p) => p.id === phaseId) || null;
}

export function getPhaseForGlobalFloor(floorNum) {
  const f = Math.max(1, Math.min(TOTAL_DUNGEON_FLOORS, Math.floor(Number(floorNum) || 1)));
  return DUNGEON_PHASES.find((p) => f >= p.startFloor && f <= p.endFloor) || DUNGEON_PHASES[0];
}

export function getFloorTemplate(phaseIdOrFloor, floorNum = null) {
  if (typeof phaseIdOrFloor === "number" && floorNum === null) {
    const gf = Math.max(1, Math.min(TOTAL_DUNGEON_FLOORS, Math.floor(phaseIdOrFloor)));
    return ALL_FLOORS[gf - 1] || ALL_FLOORS[0];
  }
  const f = Math.floor(Number(floorNum) || 0);
  if (f >= 1 && f <= TOTAL_DUNGEON_FLOORS) {
    const exactGlobal = ALL_FLOORS[f - 1];
    if (exactGlobal && (!phaseIdOrFloor || getPhaseForGlobalFloor(f).id === phaseIdOrFloor)) {
      return exactGlobal;
    }
  }
  const phase = getPhaseConfig(phaseIdOrFloor);
  if (!phase) return ALL_FLOORS[0];
  const pool = FLOORS_BY_PHASE[phase.id] || FOREST_FLOORS;
  const localIdx = Math.max(1, Math.min(phase.totalFloors, f || 1));
  return pool[localIdx - 1] || pool[0];
}

export function getFloorLayout(phaseId, floorNum) {
  const template = getFloorTemplate(phaseId, floorNum);
  return JSON.parse(JSON.stringify(template.layout));
}

export function getFloorPuzzleState(phaseId, floorNum) {
  const template = getFloorTemplate(phaseId, floorNum);
  if (!template?.puzzle) return null;
  const p = template.puzzle;
  return {
    mode: p.mode || "all",
    hintPt: p.hintPt || "",
    hintEn: p.hintEn || "",
    cycleCount: p.cycleCount || null,
    cycleIcons: Array.isArray(p.cycleIcons) ? [...p.cycleIcons] : null,
    cycleLabelsPt: Array.isArray(p.cycleLabelsPt) ? [...p.cycleLabelsPt] : null,
    cycleLabelsEn: Array.isArray(p.cycleLabelsEn) ? [...p.cycleLabelsEn] : null,
    solved: false,
    stepOrder: 0,
    nodes: (p.nodes || []).map((n) => ({
      ...n,
      toggles: Array.isArray(n.toggles) ? [...n.toggles] : undefined,
      active: n.mode === "cycle" || p.mode === "cycle"
        ? Number(n.state) === Number(n.targetState)
        : !!n.initialActive
    })),
    gates: (p.gates || []).map((g) => ({
      x: g.x,
      y: g.y,
      open: false
    }))
  };
}

export function getAllFloorTemplates(phaseId = null) {
  if (phaseId) return FLOORS_BY_PHASE[phaseId] || [];
  return ALL_FLOORS;
}

export function isValidStartShortcutFloor(floorNum, maxUnlocked, totalOrPhase = TOTAL_DUNGEON_FLOORS, minFloorArg = 1) {
  const f = Math.floor(Number(floorNum));
  let minFloor = minFloorArg;
  let maxFloor = TOTAL_DUNGEON_FLOORS;
  if (typeof totalOrPhase === "string") {
    const phase = getPhaseConfig(totalOrPhase);
    if (phase) {
      minFloor = phase.startFloor;
      maxFloor = phase.endFloor;
    }
  } else if (Number.isFinite(Number(totalOrPhase))) {
    maxFloor = Math.max(minFloor, Number(totalOrPhase));
  }
  if (!Number.isFinite(f) || f < minFloor || f > maxFloor) return false;
  if (f > maxUnlocked) return false;
  return f === minFloor || f === 1 || f % 5 === 0;
}

export function createEmptyBag() {
  return { pp: 0, silver: 0, seeds: {}, items: {} };
}

export function addLootToBag(bag, loot) {
  if (!bag || !loot) return bag;
  if (loot.pp > 0) bag.pp = (bag.pp || 0) + Number(loot.pp);
  if (loot.silver > 0) bag.silver = (bag.silver || 0) + Number(loot.silver);
  if (loot.seeds && typeof loot.seeds === "object") {
    if (!bag.seeds || typeof bag.seeds !== "object") bag.seeds = {};
    for (const [sid, qty] of Object.entries(loot.seeds)) {
      if (qty > 0) bag.seeds[sid] = (bag.seeds[sid] || 0) + Number(qty);
    }
  }
  if (loot.items && typeof loot.items === "object") {
    if (!bag.items || typeof bag.items !== "object") bag.items = {};
    for (const [itemId, qty] of Object.entries(loot.items)) {
      if (qty > 0) bag.items[itemId] = (bag.items[itemId] || 0) + Number(qty);
    }
  }
  return bag;
}

export function hasBagLoot(bag) {
  if (!bag) return false;
  if ((bag.pp || 0) > 0) return true;
  if ((bag.silver || 0) > 0) return true;
  if (bag.seeds && typeof bag.seeds === "object") {
    for (const qty of Object.values(bag.seeds)) {
      if (qty > 0) return true;
    }
  }
  if (bag.items && typeof bag.items === "object") {
    for (const qty of Object.values(bag.items)) {
      if (qty > 0) return true;
    }
  }
  return false;
}

export function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function rollImprovisedSwordDrop(rng = Math.random) {
  const r = Number(rng());
  const rarity = r < 0.50
    ? "common"
    : r < 0.78
      ? "uncommon"
      : r < 0.93
        ? "rare"
        : "epic";
  return makeToolVariantId("tool_sword_improvised_iron", rarity, "F");
}

export function buildFloorEnemies(phaseId, floorNum) {
  const template = getFloorTemplate(phaseId, floorNum);
  const floorIdx = template.floor;
  return template.enemies.map((e, idx) => {
    const spec = getMonsterSpec(e.kind);
    return {
      id: `f${floorIdx}_e${idx + 1}`,
      kind: e.kind,
      namePt: e.namePt,
      nameEn: e.nameEn,
      hp: e.hp,
      maxHp: e.hp,
      atk: e.atk,
      speed: e.speed || 1.7,
      visionRange: e.visionRange || spec.visionRange,
      attackRange: e.attackRange || spec.attackRange,
      atkCooldownMs: e.atkCooldownMs || spec.atkCooldownMs,
      windupMs: e.windupMs || spec.windupMs,
      attackShape: e.attackShape || spec.attackShape,
      attackRadius: e.attackRadius ?? spec.attackRadius ?? null,
      attackLength: e.attackLength ?? spec.attackLength ?? null,
      attackWidth: e.attackWidth ?? spec.attackWidth ?? null,
      attackArcDeg: e.attackArcDeg ?? spec.attackArcDeg ?? null,
      lastHitAt: 0,
      x: e.x,
      y: e.y,
      isBoss: !!e.isBoss,
      isMiniBoss: !!e.isMiniBoss
    };
  });
}

export function buildFloorRunState(phaseIdOrFloor, floorNum = null, carryBag = null) {
  let globalFloor = floorNum !== null
    ? Math.max(1, Math.min(TOTAL_DUNGEON_FLOORS, Math.floor(Number(floorNum) || 1)))
    : Math.max(1, Math.min(TOTAL_DUNGEON_FLOORS, Math.floor(Number(phaseIdOrFloor) || 1)));

  let phase = typeof phaseIdOrFloor === "string" ? getPhaseConfig(phaseIdOrFloor) : getPhaseForGlobalFloor(globalFloor);
  if (phase && (globalFloor < phase.startFloor || globalFloor > phase.endFloor)) {
    phase = getPhaseForGlobalFloor(globalFloor);
  }
  if (!phase || phase.comingSoon) return null;

  const template = getFloorTemplate(phase.id, globalFloor);
  const resolvedFloor = template.floor;
  const resolvedPhase = getPhaseForGlobalFloor(resolvedFloor);
  const enemies = buildFloorEnemies(resolvedPhase.id, resolvedFloor);
  const chestPos = template.chest || { x: 14, y: 3.4 };
  const puzzle = getFloorPuzzleState(resolvedPhase.id, resolvedFloor);
  const secretTpl = template.secret || null;

  const bag = createEmptyBag();
  if (carryBag) addLootToBag(bag, carryBag);

  return {
    phaseId: resolvedPhase.id,
    phaseNumber: resolvedPhase.number,
    phaseNamePt: resolvedPhase.namePt,
    phaseNameEn: resolvedPhase.nameEn,
    phaseStartFloor: resolvedPhase.startFloor,
    phaseEndFloor: resolvedPhase.endFloor,
    phaseTotalFloors: resolvedPhase.totalFloors,
    nextPhaseId: resolvedPhase.nextPhaseId || null,
    theme: resolvedPhase.theme,
    totalFloors: TOTAL_DUNGEON_FLOORS,
    floor: resolvedFloor,
    floorNamePt: template.namePt,
    floorNameEn: template.nameEn,
    difficultyType: template.difficultyType || "standard",
    isBossFloor: resolvedFloor === resolvedPhase.endFloor,
    isFinalDungeonFloor: resolvedFloor === TOTAL_DUNGEON_FLOORS,
    layout: getFloorLayout(resolvedPhase.id, resolvedFloor),
    puzzle,
    puzzleSolved: puzzle ? false : true,
    secret: secretTpl
      ? {
          wall: { ...secretTpl.wall },
          chest: { ...secretTpl.chest },
          roomTiles: (secretTpl.roomTiles || []).map((rt) => ({ ...rt })),
          isFloor20Silver: Boolean(secretTpl.isFloor20Silver),
          opened: false,
          chestOpened: false,
          loot: null
        }
      : null,
    hp: 120,
    maxHp: 120,
    atkMin: 16,
    atkMax: 24,
    springUsed: false,
    bag,
    enemies,
    chest: {
      x: chestPos.x,
      y: chestPos.y,
      opened: false,
      loot: null
    },
    cleared: false,
    phaseCompleted: false,
    floorStates: {}
  };
}

function addRandomSeeds(loot, count = 1) {
  for (let i = 0; i < count; i++) {
    const cropId = CROP_IDS[Math.floor(Math.random() * CROP_IDS.length)];
    const seedId = SEED_MAP[cropId] || "seed_corn";
    loot.seeds[seedId] = (loot.seeds[seedId] || 0) + 1;
  }
}

// Seed rewards reduced by 70% (30% of original drop counts/chances)
export function rollEnemyDrop(floorNum, enemy, phaseNumber = 1) {
  const f = Math.max(1, Number(floorNum) || 1);
  const phaseMult = 1 + Math.max(0, (Number(phaseNumber) || 1) - 1) * 0.25;
  const loot = { pp: 0, silver: 0, seeds: {}, items: {} };
  if (enemy.isBoss) {
    loot.pp = Math.round(randomInt(140, 220) * phaseMult);
    addRandomSeeds(loot, Math.random() < 0.5 ? 2 : 1);
    return loot;
  }
  if (enemy.isMiniBoss) {
    loot.pp = Math.round(randomInt(50, 90) * phaseMult);
    if (Math.random() < 0.6) {
      addRandomSeeds(loot, 1);
    }
    return loot;
  }
  loot.pp = Math.round(randomInt(6 + f * 2, 12 + f * 4) * phaseMult);
  const seedChance = f >= 5 ? 0.3 : 0.15;
  if (Math.random() < seedChance) {
    addRandomSeeds(loot, 1);
  }
  return loot;
}

// Seed rewards reduced by 70% (30% of original chest seed quantities)
export function rollChestLoot(floorNum, phaseNumber = 1) {
  const f = Math.max(1, Number(floorNum) || 1);
  const phaseMult = 1 + Math.max(0, (Number(phaseNumber) || 1) - 1) * 0.25;
  const loot = {
    pp: 0,
    silver: 0,
    seeds: {},
    items: {}
  };

  if (f % 10 === 0) {
    loot.pp = Math.round(randomInt(280, 450) * phaseMult);
    addRandomSeeds(loot, 3);
    if (Math.random() < 0.35) {
      const swordId = rollImprovisedSwordDrop();
      loot.items[swordId] = (loot.items[swordId] || 0) + 1;
    }
  } else if (f % 5 === 0) {
    loot.pp = Math.round(randomInt(90, 160) * phaseMult);
    addRandomSeeds(loot, Math.random() < 0.5 ? 2 : 1);
    if (Math.random() < 0.25) {
      const swordId = rollImprovisedSwordDrop();
      loot.items[swordId] = (loot.items[swordId] || 0) + 1;
    }
  } else {
    loot.pp = Math.round(randomInt(18 + f * 8, 30 + f * 12) * phaseMult);
    const chance = f >= 6 ? 0.9 : 0.6;
    if (Math.random() < chance) {
      addRandomSeeds(loot, 1);
    }
  }

  if (Math.random() < 0.25) {
    loot.items.food_bread = (loot.items.food_bread || 0) + 1;
  }

  return loot;
}

export function rollSecretChestLoot(floorNum, phaseNumber = 1, { alreadyClaimedFloor20Silver = false, rng = Math.random } = {}) {
  const f = Math.max(1, Number(floorNum) || 1);
  const phaseMult = 1 + Math.max(0, (Number(phaseNumber) || 1) - 1) * 0.25;
  const loot = {
    pp: Math.round(randomInt(85, 165) * phaseMult),
    silver: 0,
    seeds: {},
    items: {},
    silverAlreadyClaimed: false
  };

  if (f === 20) {
    if (!alreadyClaimedFloor20Silver) {
      loot.silver = 2;
    } else {
      loot.silverAlreadyClaimed = true;
    }
    const swordId = rollImprovisedSwordDrop(rng);
    loot.items[swordId] = (loot.items[swordId] || 0) + 1;
    loot.items.food_bread = (loot.items.food_bread || 0) + 1;
    addRandomSeeds(loot, 1);
    return loot;
  }

  if (rng() < 0.55) {
    const swordId = rollImprovisedSwordDrop(rng);
    loot.items[swordId] = (loot.items[swordId] || 0) + 1;
  }
  loot.items.food_bread = (loot.items.food_bread || 0) + 1;
  if (rng() < 0.7) {
    addRandomSeeds(loot, 1);
  }
  return loot;
}

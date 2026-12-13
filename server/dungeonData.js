// Multi-phase Dungeon definitions & floor generators.
// Extensible: append new phases to DUNGEON_PHASES as new themes open.
// Features varied floor dimensions, compact hard arenas, multi-corridor mazes, and interactive rune puzzles.

export const CROP_IDS = ["corn", "beans", "peanut", "cassava", "banana", "pineapple"];
export const SEED_MAP = {
  corn: "seed_corn",
  beans: "seed_beans",
  peanut: "seed_peanut",
  cassava: "seed_cassava",
  banana: "seed_banana",
  pineapple: "seed_pineapple"
};

export const DUNGEON_PHASES = [
  {
    id: "forest_entrance",
    number: 1,
    namePt: "A entrada da Dungeon",
    nameEn: "The Dungeon Entrance",
    theme: "forest",
    themeLabelPt: "Floresta",
    themeLabelEn: "Forest",
    descPt: "Uma clareira ancestral tomada por slimes, lobos, labirintos, puzzles de runas e o Guardião Ancião no 10º andar.",
    descEn: "An ancient woodland clearing with slimes, wolves, labyrinths, rune puzzles, and the Elder Guardian on Floor 10.",
    totalFloors: 10,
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
    descPt: "Galerias subterrâneas repletas de golens de quartzo e morcegos sombrios.",
    descEn: "Subterranean galleries guarded by quartz golems and shadow bats.",
    totalFloors: 10,
    unlockedByDefault: false,
    comingSoon: true
  },
  {
    id: "ember_ruins",
    number: 3,
    namePt: "Ruínas de Brasa",
    nameEn: "Ember Ruins",
    theme: "volcano",
    themeLabelPt: "Vulcão",
    themeLabelEn: "Volcano",
    descPt: "Templos antigos rodeados por lava e cavaleiros de obsidiana.",
    descEn: "Ancient temples surrounded by lava and obsidian knights.",
    totalFloors: 10,
    unlockedByDefault: false,
    comingSoon: true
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

  // FLOOR 5: 24x15 Mini-Boss Arena + Downward 5-Floor Shortcut
  {
    floor: 5,
    namePt: "Teia Sombria (Mini-Chefe)",
    nameEn: "Shadow Web (Mini-Boss)",
    difficultyType: "boss_arena",
    chest: { x: 16, y: 3.4 },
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
        { x: 18, y: 4, kind: "web_totem" },
        { x: 6, y: 10, kind: "web_totem" },
        { x: 17, y: 10, kind: "web_totem" },
        { x: 8, y: 7, kind: "boulder" },
        { x: 15, y: 7, kind: "boulder" }
      ],
      decorations: [
        { x: 4, y: 5, kind: "web" },
        { x: 19, y: 5, kind: "web" },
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

export function getFloorTemplate(phaseId, floorNum) {
  const phase = getPhaseConfig(phaseId);
  const total = phase ? phase.totalFloors : 10;
  const floorIdx = Math.max(1, Math.min(total, Math.floor(Number(floorNum) || 1)));
  return FOREST_FLOORS[floorIdx - 1] || FOREST_FLOORS[0];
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
    solved: false,
    stepOrder: 0,
    nodes: (p.nodes || []).map((n) => ({
      ...n,
      active: false
    })),
    gates: (p.gates || []).map((g) => ({
      x: g.x,
      y: g.y,
      open: false
    }))
  };
}

export function getAllFloorTemplates() {
  return FOREST_FLOORS;
}

export function isValidStartShortcutFloor(floorNum, maxUnlocked, totalFloors = 10) {
  const f = Math.floor(Number(floorNum));
  if (!Number.isFinite(f) || f < 1 || f > totalFloors) return false;
  if (f > maxUnlocked) return false;
  return f === 1 || f % 5 === 0;
}

export function createEmptyBag() {
  return { pp: 0, seeds: {} };
}

export function addLootToBag(bag, loot) {
  if (!bag || !loot) return bag;
  if (loot.pp > 0) bag.pp = (bag.pp || 0) + Number(loot.pp);
  if (loot.seeds && typeof loot.seeds === "object") {
    if (!bag.seeds || typeof bag.seeds !== "object") bag.seeds = {};
    for (const [sid, qty] of Object.entries(loot.seeds)) {
      if (qty > 0) bag.seeds[sid] = (bag.seeds[sid] || 0) + Number(qty);
    }
  }
  return bag;
}

export function hasBagLoot(bag) {
  if (!bag) return false;
  if ((bag.pp || 0) > 0) return true;
  if (bag.seeds && typeof bag.seeds === "object") {
    for (const qty of Object.values(bag.seeds)) {
      if (qty > 0) return true;
    }
  }
  return false;
}

export function getPhaseConfig(phaseId) {
  return DUNGEON_PHASES.find((p) => p.id === phaseId) || null;
}

export function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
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

export function buildFloorRunState(phaseId, floorNum, carryBag = null) {
  const phase = getPhaseConfig(phaseId);
  if (!phase || phase.comingSoon) return null;

  const floorIdx = Math.max(1, Math.min(phase.totalFloors, Math.floor(Number(floorNum) || 1)));
  const template = getFloorTemplate(phase.id, floorIdx);
  const enemies = buildFloorEnemies(phase.id, floorIdx);
  const chestPos = template.chest || { x: 14, y: 3.4 };
  const puzzle = getFloorPuzzleState(phase.id, floorIdx);

  const bag = createEmptyBag();
  if (carryBag) addLootToBag(bag, carryBag);

  return {
    phaseId: phase.id,
    phaseNumber: phase.number,
    phaseNamePt: phase.namePt,
    phaseNameEn: phase.nameEn,
    theme: phase.theme,
    totalFloors: phase.totalFloors,
    floor: floorIdx,
    floorNamePt: template.namePt,
    floorNameEn: template.nameEn,
    difficultyType: template.difficultyType || "standard",
    isBossFloor: floorIdx === phase.totalFloors,
    layout: getFloorLayout(phase.id, floorIdx),
    puzzle,
    puzzleSolved: puzzle ? false : true,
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
export function rollEnemyDrop(floorNum, enemy) {
  const f = Math.max(1, Number(floorNum) || 1);
  const loot = { pp: 0, seeds: {} };
  if (enemy.isBoss) {
    loot.pp = randomInt(140, 220);
    addRandomSeeds(loot, Math.random() < 0.5 ? 2 : 1);
    return loot;
  }
  if (enemy.isMiniBoss) {
    loot.pp = randomInt(50, 90);
    if (Math.random() < 0.6) {
      addRandomSeeds(loot, 1);
    }
    return loot;
  }
  loot.pp = randomInt(6 + f * 2, 12 + f * 4);
  const seedChance = f >= 5 ? 0.3 : 0.15;
  if (Math.random() < seedChance) {
    addRandomSeeds(loot, 1);
  }
  return loot;
}

// Seed rewards reduced by 70% (30% of original chest seed quantities)
export function rollChestLoot(floorNum) {
  const f = Math.max(1, Number(floorNum) || 1);
  const loot = {
    pp: 0,
    seeds: {}
  };

  if (f >= 10) {
    loot.pp = randomInt(280, 450);
    addRandomSeeds(loot, 3);
  } else if (f === 5) {
    loot.pp = randomInt(90, 160);
    addRandomSeeds(loot, Math.random() < 0.5 ? 2 : 1);
  } else {
    loot.pp = randomInt(18 + f * 8, 30 + f * 12);
    const chance = f >= 6 ? 0.9 : 0.6;
    if (Math.random() < chance) {
      addRandomSeeds(loot, 1);
    }
  }

  return loot;
}

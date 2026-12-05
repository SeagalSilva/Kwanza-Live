// Visual Themes and Cabinet Aesthetics for all 10 Casino Slot Machines.
// Provides custom badges, color gradients, ambient glow classes,
// spin reel animation styles, and free-spin presentation profiles.

export const MACHINE_THEMES = {
  slot_1: {
    id: "slot_1",
    themeClass: "cas-theme-fruits",
    accent: "#ef4444",
    accentLight: "#fca5a5",
    glowColor: "rgba(239, 68, 68, 0.45)",
    spinClass: "cas-spin-neon",
    bgPattern: "radial-gradient(circle at 50% 25%, #2a0e14 0%, #120609 100%)",
    marqueeLabel: "🎰 VEGAS RETRO NEON",
    freeSpinLabel: "🎟️ EXTRA SPINS ARCADE",
    taglineKey: "cas.theme1Tagline",
    defaultTagline: "1 Linha Clássica · Jackpot 8× · Bilhetes Grátis"
  },
  slot_2: {
    id: "slot_2",
    themeClass: "cas-theme-kwanza",
    accent: "#f59e0b",
    accentLight: "#fde68a",
    glowColor: "rgba(245, 158, 11, 0.45)",
    spinClass: "cas-spin-gold",
    bgPattern: "radial-gradient(circle at 50% 25%, #2a1f0a 0%, #120d04 100%)",
    marqueeLabel: "🥇 TESOURO DE KWANZA",
    freeSpinLabel: "🎟️ COFRE REAL DE KWANZA",
    taglineKey: "cas.theme2Tagline",
    defaultTagline: "1 Linha de Ouro · Jackpot 8× · Moedas Reais"
  },
  slot_3: {
    id: "slot_3",
    themeClass: "cas-theme-clover",
    accent: "#10b981",
    accentLight: "#a7f3d0",
    glowColor: "rgba(16, 185, 129, 0.45)",
    spinClass: "cas-spin-clover",
    bgPattern: "radial-gradient(circle at 50% 25%, #08261a 0%, #03110b 100%)",
    marqueeLabel: "🍀 SORTE CELTA",
    freeSpinLabel: "🎟️ TREVO DA SORTE",
    taglineKey: "cas.theme3Tagline",
    defaultTagline: "1 Linha Rápida · Jackpot 8× · Trevos & Dados"
  },
  slot_4: {
    id: "slot_4",
    themeClass: "cas-theme-flame",
    accent: "#f97316",
    accentLight: "#fdba74",
    glowColor: "rgba(249, 115, 22, 0.5)",
    spinClass: "cas-spin-fire",
    bgPattern: "radial-gradient(circle at 50% 25%, #2a1306 0%, #130802 100%)",
    marqueeLabel: "🔥 INFERNO EM BRASA",
    freeSpinLabel: "🎟️ FEBRE VULCÂNICA",
    taglineKey: "cas.theme4Tagline",
    defaultTagline: "1 Linha em Brasa · Jackpot 8× · Dinamite & Fogo"
  },
  slot_5: {
    id: "slot_5",
    themeClass: "cas-theme-jungle",
    accent: "#22c55e",
    accentLight: "#bbf7d0",
    glowColor: "rgba(34, 197, 94, 0.45)",
    spinClass: "cas-spin-jungle",
    bgPattern: "radial-gradient(circle at 50% 25%, #0d2818 0%, #05140b 100%)",
    marqueeLabel: "🦁 SAFARI SAVANA 3×3",
    freeSpinLabel: "🎁 BÓNUS DA SELVA",
    taglineKey: "cas.theme5Tagline",
    defaultTagline: "5 Linhas · Bónus até 12 FS · Rei Leão & Savana"
  },
  slot_6: {
    id: "slot_6",
    themeClass: "cas-theme-star",
    accent: "#a855f7",
    accentLight: "#e9d5ff",
    glowColor: "rgba(168, 85, 247, 0.48)",
    spinClass: "cas-spin-cosmic",
    bgPattern: "radial-gradient(circle at 50% 25%, #230c33 0%, #0d0414 100%)",
    marqueeLabel: "⭐ CONSTELAÇÃO 3×3",
    freeSpinLabel: "🎁 BÓNUS ASTRAL CÓSMICO",
    taglineKey: "cas.theme6Tagline",
    defaultTagline: "5 Linhas · Bónus até 12 FS · Supernovas & Cometas"
  },
  slot_7: {
    id: "slot_7",
    themeClass: "cas-theme-thunder",
    accent: "#eab308",
    accentLight: "#fef08a",
    glowColor: "rgba(234, 179, 8, 0.5)",
    spinClass: "cas-spin-thunder",
    bgPattern: "radial-gradient(circle at 50% 25%, #261f06 0%, #120e02 100%)",
    marqueeLabel: "⚡ TEMPESTADE DE GLÓRIA 3×3",
    freeSpinLabel: "🎁 BÓNUS DO TROVÃO",
    taglineKey: "cas.theme7Tagline",
    defaultTagline: "5 Linhas · Bónus até 12 FS · Relâmpago & Troféu"
  },
  slot_8: {
    id: "slot_8",
    themeClass: "cas-theme-harvest",
    accent: "#84cc16",
    accentLight: "#d9f99d",
    glowColor: "rgba(132, 204, 22, 0.45)",
    spinClass: "cas-spin-harvest",
    bgPattern: "radial-gradient(circle at 50% 25%, #182608 0%, #0a1203 100%)",
    marqueeLabel: "🌾 COLHEITA DOURADA 3×3",
    freeSpinLabel: "🎁 FESTIVAL DA COLHEITA",
    taglineKey: "cas.theme8Tagline",
    defaultTagline: "5 Linhas · Bónus até 12 FS · Frutas da Terra"
  },
  slot_9: {
    id: "slot_9",
    themeClass: "cas-theme-diamond",
    accent: "#0ea5e9",
    accentLight: "#bae6fd",
    glowColor: "rgba(14, 165, 233, 0.5)",
    spinClass: "cas-spin-diamond",
    bgPattern: "radial-gradient(circle at 50% 25%, #082136 0%, #030d17 100%)",
    marqueeLabel: "💎 COFRE REAL DE SAFIRAS",
    freeSpinLabel: "💠 COFRE VIP DIAMANTE",
    taglineKey: "cas.theme9Tagline",
    defaultTagline: "20 Linhas VIP · Bónus com Wilds · Scatters Multiplicadores"
  },
  slot_10: {
    id: "slot_10",
    themeClass: "cas-theme-dragon",
    accent: "#dc2626",
    accentLight: "#fca5a5",
    glowColor: "rgba(220, 38, 38, 0.5)",
    spinClass: "cas-spin-dragon",
    bgPattern: "radial-gradient(circle at 50% 25%, #300c0c 0%, #140404 100%)",
    marqueeLabel: "🐉 PALÁCIO DO DRAGÃO IMPERIAL",
    freeSpinLabel: "🎁 DINASTIA DO DRAGÃO VIP",
    taglineKey: "cas.theme10Tagline",
    defaultTagline: "20 Linhas VIP · Bónus Garras de Dragão · Pérolas da Sorte"
  }
};

export function getMachineTheme(machineId) {
  return MACHINE_THEMES[machineId] || MACHINE_THEMES.slot_1;
}

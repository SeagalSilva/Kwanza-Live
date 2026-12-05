// Custom vector icon library for Casino Slot Machines (Caça-Níqueis).
// Renders rich layered SVG badges for every game symbol across Sets 1, 2, and 3,
// including themed variations for specials (Wilds, Scatters, Bonuses, Tickets).

function wrapSvg(viewBox, body, cls = "") {
  const c = cls ? `cas-icon-svg ${cls}` : "cas-icon-svg";
  return `<svg class="${c}" viewBox="${viewBox}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}

const SYMBOL_SVGS = {
  // ── Set 1: Frutas Clássicas ──────────────────────────────────
  "🍒": wrapSvg("0 0 36 36", `
    <ellipse cx="12" cy="24" rx="7.5" ry="7" fill="#b91c1c"/>
    <ellipse cx="12" cy="23.5" rx="7" ry="6.5" fill="#dc2626"/>
    <ellipse cx="10" cy="21" rx="2.5" ry="1.5" fill="#fca5a5" fill-opacity="0.65"/>
    <ellipse cx="23" cy="24" rx="7.5" ry="7" fill="#991b1b"/>
    <ellipse cx="23" cy="23.5" rx="7" ry="6.5" fill="#ef4444"/>
    <ellipse cx="21" cy="21" rx="2.5" ry="1.5" fill="#fca5a5" fill-opacity="0.65"/>
    <path d="M12 18 C12 10, 19 6, 20 5 C21 6, 23 10, 23 18" stroke="#15803d" stroke-width="2" stroke-linecap="round"/>
    <path d="M20 5 C25 4, 27 7, 26 9 C22 9, 21 7, 20 5Z" fill="#22c55e"/>
  `, "cas-sym-cherry"),

  "🍋": wrapSvg("0 0 36 36", `
    <ellipse cx="18" cy="18" rx="13" ry="10" transform="rotate(-30 18 18)" fill="#ca8a04"/>
    <ellipse cx="18" cy="18" rx="12" ry="9" transform="rotate(-30 18 18)" fill="#facc15"/>
    <ellipse cx="16" cy="15" rx="5" ry="2.2" transform="rotate(-30 16 15)" fill="#fef08a" fill-opacity="0.8"/>
    <path d="M8 8 C6 9, 5 11, 7 13" stroke="#eab308" stroke-width="2" stroke-linecap="round"/>
    <circle cx="28" cy="25" r="1.5" fill="#eab308"/>
    <path d="M7 9 C6 6, 9 5, 11 6" stroke="#16a34a" stroke-width="2" stroke-linecap="round"/>
  `, "cas-sym-lemon"),

  "🍇": wrapSvg("0 0 36 36", `
    <circle cx="14" cy="16" r="4.5" fill="#7e22ce"/>
    <circle cx="22" cy="16" r="4.5" fill="#9333ea"/>
    <circle cx="18" cy="14" r="4.5" fill="#a855f7"/>
    <circle cx="10" cy="22" r="4.2" fill="#6b21a8"/>
    <circle cx="18" cy="22" r="4.6" fill="#7e22ce"/>
    <circle cx="26" cy="22" r="4.2" fill="#9333ea"/>
    <circle cx="14" cy="28" r="4" fill="#6b21a8"/>
    <circle cx="22" cy="28" r="4" fill="#7e22ce"/>
    <circle cx="18" cy="32" r="3.2" fill="#581c87"/>
    <ellipse cx="17" cy="13" rx="1.5" ry="0.8" fill="#e9d5ff" fill-opacity="0.7"/>
    <ellipse cx="17" cy="21" rx="1.5" ry="0.8" fill="#e9d5ff" fill-opacity="0.7"/>
    <path d="M18 10 C18 6, 21 4, 23 5" stroke="#15803d" stroke-width="2" stroke-linecap="round"/>
    <path d="M18 7 C14 6, 12 8, 14 10 C16 9, 17 8, 18 7Z" fill="#22c55e"/>
  `, "cas-sym-grape"),

  "🍉": wrapSvg("0 0 36 36", `
    <path d="M6 14 C6 27, 30 27, 30 14 Z" fill="#15803d"/>
    <path d="M8 15 C8 25, 28 25, 28 15 Z" fill="#bbf7d0"/>
    <path d="M9.5 15 C9.5 24, 26.5 24, 26.5 15 Z" fill="#ef4444"/>
    <circle cx="14" cy="18" r="1" fill="#18181b"/>
    <circle cx="18" cy="20" r="1" fill="#18181b"/>
    <circle cx="22" cy="18" r="1" fill="#18181b"/>
    <circle cx="16" cy="22" r="0.8" fill="#18181b"/>
    <circle cx="20" cy="22" r="0.8" fill="#18181b"/>
    <ellipse cx="18" cy="16.5" rx="7" ry="1.2" fill="#fecaca" fill-opacity="0.4"/>
  `, "cas-sym-watermelon"),

  // ── Set 1: Ouro de Kwanza ────────────────────────────────────
  "🥇": wrapSvg("0 0 36 36", `
    <path d="M13 4 L18 14 L23 4" stroke="#dc2626" stroke-width="3" stroke-linecap="round"/>
    <path d="M15 4 L18 11 L21 4" stroke="#2563eb" stroke-width="1.8"/>
    <circle cx="18" cy="22" r="10" fill="#a16207"/>
    <circle cx="18" cy="21.5" r="9.2" fill="#eab308" stroke="#fef08a" stroke-width="1"/>
    <circle cx="18" cy="21.5" r="7.5" fill="#ca8a04"/>
    <text x="18" y="25" text-anchor="middle" font-size="9" font-weight="900" fill="#fef08a">1</text>
    <ellipse cx="15" cy="18" rx="2.5" ry="1" fill="#fff" fill-opacity="0.5"/>
  `, "cas-sym-medal"),

  "💰": wrapSvg("0 0 36 36", `
    <path d="M12 12 C12 8, 24 8, 24 12 C24 13.5, 22 14, 22 15 C27 16, 29 20, 29 26 C29 31, 23 32, 18 32 C13 32, 7 31, 7 26 C7 20, 9 16, 14 15 C14 14, 12 13.5, 12 12 Z" fill="#854d0e"/>
    <path d="M12.5 12.5 C12.5 9, 23.5 9, 23.5 12.5 C23.5 14, 21.5 14.5, 21.5 15.5 C26.5 16.5, 28 20, 28 25.5 C28 30, 23 31, 18 31 C13 31, 8 30, 8 25.5 C8 20, 9.5 16.5, 14.5 15.5 C14.5 14.5, 12.5 14, 12.5 12.5 Z" fill="#ca8a04"/>
    <rect x="13.5" y="14" width="9" height="2.5" rx="1.2" fill="#fef08a"/>
    <circle cx="18" cy="23.5" r="4.5" fill="#a16207"/>
    <text x="18" y="26.5" text-anchor="middle" font-size="8.5" font-weight="900" fill="#fef08a">Kz</text>
  `, "cas-sym-moneybag"),

  "👑": wrapSvg("0 0 36 36", `
    <path d="M6 26 L8 12 L13 18 L18 9 L23 18 L28 12 L30 26 Z" fill="#a16207"/>
    <path d="M7 25.5 L8.8 13 L13.2 18.5 L18 10.5 L22.8 18.5 L27.2 13 L29 25.5 Z" fill="#eab308"/>
    <rect x="6" y="25" width="24" height="4" rx="2" fill="#ca8a04" stroke="#fef08a" stroke-width="0.8"/>
    <circle cx="8.5" cy="12.5" r="1.5" fill="#ef4444"/>
    <circle cx="18" cy="9.5" r="1.8" fill="#3b82f6"/>
    <circle cx="27.5" cy="12.5" r="1.5" fill="#ef4444"/>
    <circle cx="13" cy="27" r="1" fill="#ef4444"/>
    <circle cx="18" cy="27" r="1.2" fill="#22c55e"/>
    <circle cx="23" cy="27" r="1" fill="#ef4444"/>
  `, "cas-sym-crown"),

  "🪙": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="18" r="13" fill="#854d0e"/>
    <circle cx="18" cy="17" r="12.2" fill="#eab308" stroke="#fef08a" stroke-width="1.2"/>
    <circle cx="18" cy="17" r="9.5" fill="#ca8a04"/>
    <circle cx="18" cy="17" r="7" stroke="#fef08a" stroke-width="0.8" stroke-dasharray="1.5 1.5"/>
    <path d="M18 12 L20 16 L24 17 L21 20 L22 24 L18 22 L14 24 L15 20 L12 17 L16 16 Z" fill="#fef08a"/>
    <ellipse cx="13" cy="12" rx="3" ry="1.2" transform="rotate(-30 13 12)" fill="#fff" fill-opacity="0.4"/>
  `, "cas-sym-coin"),

  // ── Set 1: Trevo Rápido ───────────────────────────────────────
  "🍀": wrapSvg("0 0 36 36", `
    <g fill="#15803d">
      <circle cx="13" cy="13" r="5.5"/><circle cx="23" cy="13" r="5.5"/>
      <circle cx="13" cy="23" r="5.5"/><circle cx="23" cy="23" r="5.5"/>
    </g>
    <g fill="#22c55e">
      <circle cx="13" cy="13" r="4.6"/><circle cx="23" cy="13" r="4.6"/>
      <circle cx="13" cy="23" r="4.6"/><circle cx="23" cy="23" r="4.6"/>
    </g>
    <path d="M18 18 Q19 28 26 31" stroke="#16a34a" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="18" cy="18" r="2.2" fill="#86efac"/>
    <circle cx="12" cy="11.5" r="1" fill="#fff" fill-opacity="0.7"/>
    <circle cx="22" cy="11.5" r="1" fill="#fff" fill-opacity="0.7"/>
  `, "cas-sym-clover"),

  "🎲": wrapSvg("0 0 36 36", `
    <rect x="7" y="7" width="22" height="22" rx="4.5" fill="#991b1b"/>
    <rect x="7" y="6" width="22" height="22" rx="4.5" fill="#dc2626" stroke="#fca5a5" stroke-width="0.8"/>
    <circle cx="13" cy="12" r="1.8" fill="#fef08a"/>
    <circle cx="23" cy="12" r="1.8" fill="#fef08a"/>
    <circle cx="18" cy="17" r="1.8" fill="#fef08a"/>
    <circle cx="13" cy="22" r="1.8" fill="#fef08a"/>
    <circle cx="23" cy="22" r="1.8" fill="#fef08a"/>
  `, "cas-sym-dice"),

  "🎯": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="18" r="13" fill="#dc2626"/>
    <circle cx="18" cy="18" r="10" fill="#f8fafc"/>
    <circle cx="18" cy="18" r="7" fill="#dc2626"/>
    <circle cx="18" cy="18" r="4" fill="#f8fafc"/>
    <circle cx="18" cy="18" r="1.8" fill="#eab308"/>
    <path d="M26 8 L32 2 M28 6 L32 6 L32 2 L28 2 Z" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="18" y1="18" x2="27" y2="9" stroke="#0284c7" stroke-width="1.6"/>
  `, "cas-sym-target"),

  "🃏": wrapSvg("0 0 36 36", `
    <rect x="9" y="5" width="18" height="26" rx="3" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>
    <path d="M12 12 Q18 8 24 12 Q20 18 18 19 Q16 18 12 12 Z" fill="#8b5cf6"/>
    <circle cx="12" cy="12" r="1.2" fill="#facc15"/>
    <circle cx="24" cy="12" r="1.2" fill="#facc15"/>
    <circle cx="18" cy="21" r="3.2" fill="#ec4899"/>
    <text x="18" y="24" text-anchor="middle" font-size="5" font-weight="900" fill="#fff">J</text>
    <path d="M18 25 L16.5 28 L19.5 28 Z" fill="#f59e0b"/>
  `, "cas-sym-joker"),

  // ── Set 1: Chama Clássica ────────────────────────────────────
  "🔥": wrapSvg("0 0 36 36", `
    <path d="M18 4 C20 10 26 12 26 20 C26 26.6 22.4 31 18 31 C13.6 31 10 26.6 10 20 C10 14 15 10 18 4 Z" fill="#ea580c"/>
    <path d="M18 10 C19.5 14 24 16 24 22 C24 26.5 21 29 18 29 C15 29 12 26.5 12 22 C12 17 16 14 18 10 Z" fill="#f97316"/>
    <path d="M18 17 C19 19.5 21 21 21 24 C21 26.5 19.5 28 18 28 C16.5 28 15 26.5 15 24 C15 21 17 19.5 18 17 Z" fill="#fde047"/>
  `, "cas-sym-fire"),

  "🌶️": wrapSvg("0 0 36 36", `
    <path d="M22 6 C23 4 25 4 26 5 C24 8 22 9 20 10" stroke="#15803d" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M21 9 C25 11 26 15 24 20 C22 25 18 29 12 31 C10 31.5 9 30 10 29 C13 25 14 21 16 16 C17.5 12 19 9.5 21 9 Z" fill="#b91c1c"/>
    <path d="M20.5 9.5 C24 11.5 25 15 23 19.5 C21 24 17.5 28 12.5 30 C13.5 25 14.5 21 16.5 16 C18 12 19 10 20.5 9.5 Z" fill="#ef4444"/>
    <ellipse cx="20" cy="13" rx="1.8" ry="3.5" transform="rotate(25 20 13)" fill="#fca5a5" fill-opacity="0.5"/>
  `, "cas-sym-chili"),

  "🧨": wrapSvg("0 0 36 36", `
    <rect x="13" y="10" width="10" height="21" rx="2.5" fill="#dc2626" stroke="#991b1b" stroke-width="1"/>
    <rect x="13" y="17" width="10" height="5" fill="#fef08a"/>
    <text x="18" y="21" text-anchor="middle" font-size="4.2" font-weight="900" fill="#7f1d1d">TNT</text>
    <path d="M18 10 Q18 4 22 5" stroke="#78716c" stroke-width="1.8" fill="none"/>
    <circle cx="22" cy="5" r="2.2" fill="#facc15"/>
    <circle cx="22" cy="5" r="1.2" fill="#ef4444"/>
  `, "cas-sym-dynamite"),

  "💥": wrapSvg("0 0 36 36", `
    <path d="M18 3 L22 11 L31 7 L27 16 L35 20 L26 23 L29 32 L20 27 L16 34 L14 26 L5 29 L9 20 L2 16 L10 12 L7 4 L15 9 Z" fill="#ea580c"/>
    <path d="M18 7 L21 13 L27 10 L24 17 L30 20 L23 22 L25 28 L19 24 L16 29 L14 23 L8 25 L11 18 L6 15 L12 12 L10 6 L16 10 Z" fill="#fde047"/>
    <circle cx="18" cy="18" r="5" fill="#fff"/>
  `, "cas-sym-blast"),

  // ── Set 2: Selva 3×3 ─────────────────────────────────────────
  "🦁": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="18" r="13" fill="#b45309"/>
    <path d="M8 12 C6 18 6 24 10 28 C13 31 23 31 26 28 C30 24 30 18 28 12 C25 6 11 6 8 12 Z" fill="#d97706"/>
    <ellipse cx="18" cy="19" rx="8" ry="7.5" fill="#fde047"/>
    <circle cx="14.5" cy="17" r="1.5" fill="#1c1917"/>
    <circle cx="21.5" cy="17" r="1.5" fill="#1c1917"/>
    <path d="M17 20 L19 20 L18 22 Z" fill="#78350f"/>
    <ellipse cx="18" cy="24" rx="3.5" ry="1.5" fill="#fef3c7"/>
  `, "cas-sym-lion"),

  "🐘": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="18" r="12" fill="#475569"/>
    <circle cx="10" cy="15" r="6" fill="#64748b"/>
    <circle cx="26" cy="15" r="6" fill="#64748b"/>
    <ellipse cx="18" cy="17" rx="8" ry="7" fill="#64748b"/>
    <path d="M17 21 C17 26 15 29 18 29 C20 29 20 26 20 22" stroke="#94a3b8" stroke-width="2.5" stroke-linecap="round" fill="none"/>
    <circle cx="14" cy="15" r="1.2" fill="#0f172a"/>
    <circle cx="22" cy="15" r="1.2" fill="#0f172a"/>
    <path d="M15 22 L13 25" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M21 22 L23 25" stroke="#f8fafc" stroke-width="1.8" stroke-linecap="round"/>
  `, "cas-sym-elephant"),

  "🌴": wrapSvg("0 0 36 36", `
    <path d="M16 32 C17 24 16 18 19 14" stroke="#78350f" stroke-width="3" stroke-linecap="round" fill="none"/>
    <path d="M19 14 C14 11 9 13 6 17 C10 16 15 15 19 14 Z" fill="#15803d"/>
    <path d="M19 14 C17 9 13 6 8 6 C12 8 16 10 19 14 Z" fill="#16a34a"/>
    <path d="M19 14 C20 8 23 5 28 6 C25 8 22 10 19 14 Z" fill="#16a34a"/>
    <path d="M19 14 C23 11 28 13 31 17 C27 16 22 15 19 14 Z" fill="#15803d"/>
    <circle cx="17.5" cy="15.5" r="1.6" fill="#451a03"/>
    <circle cx="20.5" cy="15.5" r="1.6" fill="#451a03"/>
  `, "cas-sym-palm"),

  "🦒": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="18" r="12" fill="#fef3c7"/>
    <path d="M14 10 C14 7, 22 7, 22 10 C22 14, 21 20, 22 30 L14 30 C15 20, 14 14, 14 10 Z" fill="#facc15"/>
    <circle cx="16" cy="13" r="1.8" fill="#78350f"/>
    <circle cx="19" cy="17" r="2.2" fill="#78350f"/>
    <circle cx="16" cy="22" r="2" fill="#78350f"/>
    <circle cx="19" cy="26" r="2.4" fill="#78350f"/>
    <circle cx="15" cy="9" r="1" fill="#1c1917"/>
    <circle cx="21" cy="9" r="1" fill="#1c1917"/>
    <line x1="15" y1="7" x2="14" y2="4" stroke="#78350f" stroke-width="1.4"/>
    <line x1="21" y1="7" x2="22" y2="4" stroke="#78350f" stroke-width="1.4"/>
  `, "cas-sym-giraffe"),

  // ── Set 2: Estrela 3×3 ───────────────────────────────────────
  "⭐": wrapSvg("0 0 36 36", `
    <path d="M18 4 L22 13 L31 14 L24 20 L27 29 L18 24 L9 29 L12 20 L5 14 L14 13 Z" fill="#ca8a04"/>
    <path d="M18 5 L21.5 13 L30 14 L23.5 19.5 L26 28 L18 23.5 L10 28 L12.5 19.5 L6 14 L14.5 13 Z" fill="#facc15"/>
    <circle cx="18" cy="18" r="4" fill="#fef08a"/>
    <ellipse cx="16" cy="13" rx="2" ry="1" fill="#fff" fill-opacity="0.6"/>
  `, "cas-sym-star"),

  "🌟": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="18" r="14" fill="#713f12" fill-opacity="0.3"/>
    <path d="M18 2 L21 12 L31 12 L23 18 L26 28 L18 22 L10 28 L13 18 L5 12 L15 12 Z" fill="#eab308"/>
    <path d="M18 6 L20 13 L27 13 L22 18 L24 25 L18 21 L12 25 L14 18 L9 13 L16 13 Z" fill="#fde047"/>
    <line x1="18" y1="1" x2="18" y2="35" stroke="#fef08a" stroke-width="1.4"/>
    <line x1="1" y1="18" x2="35" y2="18" stroke="#fef08a" stroke-width="1.4"/>
    <circle cx="18" cy="18" r="3.5" fill="#ffffff"/>
  `, "cas-sym-wild-star"),

  "🌙": wrapSvg("0 0 36 36", `
    <path d="M22 6 C14 6 8 12 8 20 C8 26.6 13.4 32 20 32 C23.5 32 26.5 30.5 28.5 28 C21 28 15 22 15 14.5 C15 11 16.5 8 18.5 6 C19.5 6 21 6 22 6 Z" fill="#4338ca"/>
    <path d="M22 7 C15 7 10 12.5 10 19.5 C10 25.5 14.5 30.5 20.5 30.5 C23 30.5 25.5 29.5 27 27.5 C20.5 27 16 21.5 16 15 C16 11.5 17.5 9 19.5 7.5 Z" fill="#818cf8"/>
    <circle cx="26" cy="12" r="1.8" fill="#fde047"/>
  `, "cas-sym-moon"),

  "☄️": wrapSvg("0 0 36 36", `
    <path d="M4 4 Q14 12 24 22" stroke="#38bdf8" stroke-width="3" stroke-linecap="round"/>
    <path d="M6 2 Q16 11 25 21" stroke="#f43f5e" stroke-width="2" stroke-linecap="round"/>
    <circle cx="25" cy="24" r="8" fill="#e11d48"/>
    <circle cx="25" cy="24" r="6.5" fill="#fb7185"/>
    <circle cx="25" cy="24" r="4.2" fill="#fef08a"/>
    <circle cx="24" cy="23" r="2" fill="#ffffff"/>
  `, "cas-sym-comet"),

  // ── Set 2: Trovão 3×3 ────────────────────────────────────────
  "⚡": wrapSvg("0 0 36 36", `
    <path d="M20 3 L8 18 L17 18 L13 33 L27 15 L18 15 Z" fill="#ca8a04"/>
    <path d="M19 4 L9 17 L17 17 L14 31 L26 16 L18 16 Z" fill="#facc15"/>
    <path d="M18 7 L12 16 L17 16 L15 27 L23 16 L18 16 Z" fill="#fef08a"/>
  `, "cas-sym-lightning"),

  "🔔": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="7" r="3" fill="#ca8a04"/>
    <path d="M10 24 C10 16 12 10 18 10 C24 10 26 16 26 24 L29 27 L7 27 Z" fill="#ca8a04"/>
    <path d="M11 23.5 C11 16.5 13 11 18 11 C23 11 25 16.5 25 23.5 L27.5 26 L8.5 26 Z" fill="#facc15"/>
    <ellipse cx="18" cy="29" rx="3.5" ry="2.2" fill="#854d0e"/>
    <ellipse cx="15" cy="16" rx="2" ry="5" fill="#fff" fill-opacity="0.4"/>
  `, "cas-sym-bell"),

  "🏆": wrapSvg("0 0 36 36", `
    <path d="M11 7 L25 7 L23 18 C23 22 20 25 18 25 C16 25 13 22 13 18 Z" fill="#eab308"/>
    <path d="M11 10 C6 10 6 18 11 18" stroke="#ca8a04" stroke-width="2.5" fill="none"/>
    <path d="M25 10 C30 10 30 18 25 18" stroke="#ca8a04" stroke-width="2.5" fill="none"/>
    <rect x="16" y="25" width="4" height="4" fill="#a16207"/>
    <rect x="12" y="29" width="12" height="3" rx="1.5" fill="#713f12"/>
    <circle cx="18" cy="14" r="2.8" fill="#fef08a"/>
  `, "cas-sym-trophy"),

  "🎖️": wrapSvg("0 0 36 36", `
    <path d="M14 4 L22 4 L20 16 L14 16 Z" fill="#2563eb"/>
    <path d="M17 4 L19 4 L19 16 L17 16 Z" fill="#dc2626"/>
    <circle cx="18" cy="24" r="9" fill="#a16207"/>
    <circle cx="18" cy="23.5" r="8" fill="#facc15"/>
    <path d="M18 18 L20 22 L24 22 L21 24.5 L22 28.5 L18 26 L14 28.5 L15 24.5 L12 22 L16 22 Z" fill="#713f12"/>
  `, "cas-sym-ribbon"),

  // ── Set 2: Colheita 3×3 ──────────────────────────────────────
  "🍍": wrapSvg("0 0 36 36", `
    <ellipse cx="18" cy="22" rx="9" ry="11" fill="#b45309"/>
    <ellipse cx="18" cy="22" rx="8.2" ry="10" fill="#eab308"/>
    <path d="M12 18 L24 26 M12 26 L24 18 M18 12 L18 32" stroke="#78350f" stroke-width="0.9" opacity="0.6"/>
    <path d="M18 12 C16 7 13 5 9 6 C13 7 16 9 18 12 Z" fill="#15803d"/>
    <path d="M18 12 C18 6 18 3 18 2 C18 5 18 8 18 12 Z" stroke="#16a34a" stroke-width="2"/>
    <path d="M18 12 C20 7 23 5 27 6 C23 7 20 9 18 12 Z" fill="#15803d"/>
  `, "cas-sym-pineapple"),

  "🍌": wrapSvg("0 0 36 36", `
    <path d="M8 25 C12 27 22 25 27 12 C27 10 26 9 24 9 C20 18 13 22 8 23 Z" fill="#ca8a04"/>
    <path d="M9 24 C13 26 22 24 26 12 C26 10.5 25 10 23.5 10 C19.5 18 13 21.5 9 23 Z" fill="#facc15"/>
    <circle cx="26" cy="11" r="1.2" fill="#78350f"/>
    <circle cx="8" cy="24" r="1" fill="#78350f"/>
  `, "cas-sym-banana"),

  "🌽": wrapSvg("0 0 36 36", `
    <path d="M13 30 C13 20 15 12 19 6 C21 10 21 16 19 28" fill="#eab308"/>
    <ellipse cx="18" cy="18" rx="5" ry="12" fill="#fde047"/>
    <path d="M10 24 C10 18 13 14 15 12 C14 18 14 24 13 30 Z" fill="#16a34a"/>
    <path d="M26 24 C26 18 23 14 21 12 C22 18 22 24 23 30 Z" fill="#15803d"/>
  `, "cas-sym-corn"),

  "🥜": wrapSvg("0 0 36 36", `
    <path d="M14 9 C17 9 18 12 17 15 C16 18 16 19 17 21 C18 24 17 28 14 28 C11 28 10 24 11 21 C12 19 12 18 11 15 C10 12 11 9 14 9 Z" transform="rotate(35 14 18)" fill="#92400e"/>
    <path d="M14 10 C16.5 10 17 12.5 16.5 15 C15.5 17.5 15.5 18.5 16.5 21 C17 23.5 16.5 27 14 27 C11.5 27 11 23.5 11.5 21 C12.5 18.5 12.5 17.5 11.5 15 C11 12.5 11.5 10 14 10 Z" transform="rotate(35 14 18)" fill="#d97706"/>
    <circle cx="16" cy="15" r="1" fill="#fef3c7" opacity="0.6"/>
  `, "cas-sym-peanut"),

  // ── Set 3: Diamante VIP 3×5 ──────────────────────────────────
  "💎": wrapSvg("0 0 36 36", `
    <path d="M10 12 L14 6 L22 6 L26 12 L18 30 Z" fill="#0284c7"/>
    <path d="M10 12 L14 6 L22 6 L26 12 L18 29 Z" fill="#38bdf8"/>
    <path d="M14 6 L18 12 L22 6" fill="#7dd3fc"/>
    <path d="M10 12 L18 12 L18 29 Z" fill="#0369a1"/>
    <path d="M18 12 L26 12 L18 29 Z" fill="#38bdf8"/>
    <polygon points="14,6 18,12 10,12" fill="#bae6fd"/>
    <polygon points="22,6 26,12 18,12" fill="#e0f2fe"/>
  `, "cas-sym-diamond"),

  "✨": wrapSvg("0 0 36 36", `
    <path d="M18 4 Q18 14 28 14 Q18 14 18 24 Q18 14 8 14 Q18 14 18 4 Z" fill="#fde047"/>
    <circle cx="18" cy="14" r="2.2" fill="#ffffff"/>
    <path d="M27 20 Q27 25 32 25 Q27 25 27 30 Q27 25 22 25 Q27 25 27 20 Z" fill="#7dd3fc"/>
    <circle cx="27" cy="25" r="1" fill="#ffffff"/>
    <path d="M9 22 Q9 26 13 26 Q9 26 9 30 Q9 26 5 26 Q9 26 9 22 Z" fill="#f472b6"/>
  `, "cas-sym-sparkle"),

  "💍": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="22" r="10" stroke="#cbd5e1" stroke-width="3" fill="none"/>
    <circle cx="18" cy="21.5" r="9.5" stroke="#f8fafc" stroke-width="1.8" fill="none"/>
    <path d="M15 11 L18 7 L21 11 L18 14 Z" fill="#38bdf8" stroke="#7dd3fc" stroke-width="0.8"/>
    <circle cx="18" cy="10" r="1.5" fill="#ffffff"/>
  `, "cas-sym-ring"),

  "🔮": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="17" r="12" fill="#312e81"/>
    <circle cx="18" cy="16.5" r="11" fill="#4338ca"/>
    <circle cx="18" cy="16.5" r="9" fill="#6366f1"/>
    <path d="M13 12 Q18 10 22 14" stroke="#c7d2fe" stroke-width="1.5" stroke-linecap="round" fill="none"/>
    <circle cx="15" cy="13" r="1.8" fill="#ffffff"/>
    <path d="M11 29 L25 29 L23 33 L13 33 Z" fill="#92400e"/>
  `, "cas-sym-orb"),

  "🧿": wrapSvg("0 0 36 36", `
    <circle cx="18" cy="18" r="13" fill="#1e3a8a"/>
    <circle cx="18" cy="18" r="10" fill="#f8fafc"/>
    <circle cx="18" cy="18" r="7" fill="#38bdf8"/>
    <circle cx="18" cy="18" r="3.5" fill="#0f172a"/>
    <circle cx="16.5" cy="16.5" r="1.2" fill="#ffffff"/>
  `, "cas-sym-nazar"),

  // ── Set 3: Dragão VIP 3×5 ────────────────────────────────────
  "🐉": wrapSvg("0 0 36 36", `
    <path d="M9 28 C9 20 14 16 18 14 C23 12 28 8 28 4 C24 8 20 10 16 12 C11 14 7 18 7 28 Z" fill="#b91c1c"/>
    <path d="M16 28 C16 22 20 18 24 16 C27 14 30 10 30 7 C27 11 24 13 21 15 C18 17 15 20 15 28 Z" fill="#eab308"/>
    <circle cx="24" cy="8" r="1.8" fill="#fef08a"/>
    <circle cx="24" cy="8" r="0.8" fill="#7f1d1d"/>
    <path d="M24 13 Q28 15 31 13" stroke="#eab308" stroke-width="1.6" stroke-linecap="round" fill="none"/>
    <circle cx="18" cy="27" r="4.5" fill="#15803d"/>
    <circle cx="18" cy="27" r="2.8" fill="#86efac"/>
  `, "cas-sym-dragon"),

  "🏮": wrapSvg("0 0 36 36", `
    <line x1="18" y1="2" x2="18" y2="7" stroke="#ca8a04" stroke-width="1.8"/>
    <rect x="14" y="7" width="8" height="2" rx="0.8" fill="#ca8a04"/>
    <ellipse cx="18" cy="18" rx="8" ry="10" fill="#b91c1c"/>
    <ellipse cx="18" cy="18" rx="7.2" ry="9" fill="#dc2626"/>
    <ellipse cx="18" cy="18" rx="4.5" ry="9" fill="#ef4444"/>
    <rect x="14" y="27" width="8" height="2" rx="0.8" fill="#ca8a04"/>
    <line x1="18" y1="29" x2="18" y2="34" stroke="#eab308" stroke-width="1.8"/>
    <ellipse cx="18" cy="18" rx="2" ry="4" fill="#fef08a" opacity="0.6"/>
  `, "cas-sym-lantern"),

  "🎴": wrapSvg("0 0 36 36", `
    <rect x="10" y="5" width="16" height="26" rx="2" fill="#1c1917" stroke="#7f1d1d" stroke-width="1.2"/>
    <rect x="11.5" y="6.5" width="13" height="23" rx="1.5" fill="#fef2f2"/>
    <circle cx="18" cy="14" r="5" fill="#dc2626"/>
    <path d="M12 28 Q18 20 24 28" fill="#15803d"/>
    <path d="M13 23 Q18 18 23 23" stroke="#047857" stroke-width="1.5" fill="none"/>
  `, "cas-sym-card"),

  "🥠": wrapSvg("0 0 36 36", `
    <path d="M9 22 C9 14 14 10 18 10 C22 10 27 14 27 22 C23 21 20 23 18 26 C16 23 13 21 9 22 Z" fill="#d97706"/>
    <path d="M10 21 C10 15 14 11.5 18 11.5 C22 11.5 26 15 26 21 C22.5 20.5 20 22 18 25 C16 22 13.5 20.5 10 21 Z" fill="#f59e0b"/>
    <rect x="15" y="16" width="12" height="3" rx="0.5" transform="rotate(-15 15 16)" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.5"/>
  `, "cas-sym-cookie"),

  "🥢": wrapSvg("0 0 36 36", `
    <line x1="8" y1="28" x2="26" y2="6" stroke="#991b1b" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="12" y1="30" x2="30" y2="8" stroke="#991b1b" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="22" y1="11" x2="26" y2="6" stroke="#eab308" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="26" y1="13" x2="30" y2="8" stroke="#eab308" stroke-width="2.6" stroke-linecap="round"/>
  `, "cas-sym-chopsticks"),

  // ── SPECIAL SYMBOLS ──────────────────────────────────────────
  // Bonus Box 🎁
  "🎁": wrapSvg("0 0 36 36", `
    <rect x="7" y="14" width="22" height="17" rx="3" fill="#6b21a8" stroke="#a855f7" stroke-width="1.2"/>
    <rect x="5.5" y="11" width="25" height="5" rx="1.5" fill="#7e22ce" stroke="#c084fc" stroke-width="1"/>
    <rect x="15.5" y="11" width="5" height="20" fill="#facc15"/>
    <path d="M18 11 C14 6 10 6 12 10 C14 11 16 11 18 11 Z" fill="#fde047"/>
    <path d="M18 11 C22 6 26 6 24 10 C22 11 20 11 18 11 Z" fill="#fde047"/>
    <circle cx="18" cy="11" r="1.5" fill="#eab308"/>
  `, "cas-sym-special-bonus"),

  // Scatter Prism 💠
  "💠": wrapSvg("0 0 36 36", `
    <rect x="18" y="4" width="18" height="18" rx="3.5" transform="rotate(45 18 4)" fill="#0284c7" stroke="#38bdf8" stroke-width="1.5"/>
    <rect x="18" y="8" width="13" height="13" rx="2.5" transform="rotate(45 18 8)" fill="#0369a1"/>
    <rect x="18" y="12" width="7" height="7" rx="1.5" transform="rotate(45 18 12)" fill="#bae6fd"/>
    <circle cx="18" cy="18" r="2.2" fill="#ffffff"/>
  `, "cas-sym-special-scatter"),

  // Extra Free Spin Ticket 🎟️
  "🎟️": wrapSvg("0 0 36 36", `
    <rect x="5" y="10" width="26" height="16" rx="3" fill="#b45309" stroke="#facc15" stroke-width="1.2"/>
    <rect x="6.5" y="11.5" width="23" height="13" rx="2" fill="#d97706"/>
    <circle cx="5" cy="18" r="3" fill="#181216"/>
    <circle cx="31" cy="18" r="3" fill="#181216"/>
    <line x1="12" y1="12" x2="12" y2="24" stroke="#fef08a" stroke-width="1" stroke-dasharray="1.5 1.5"/>
    <text x="21" y="20" text-anchor="middle" font-size="6.5" font-weight="900" fill="#fef08a" letter-spacing="0.5">FREE</text>
  `, "cas-sym-special-ticket")
};

export function renderSlotSymbolArt(symbol, machineId = null) {
  const sym = String(symbol || "");
  const svg = SYMBOL_SVGS[sym];
  if (svg) return svg;
  // Fallback to text/emoji if an untracked glyph is encountered
  return `<span class="cas-raw-emoji" aria-label="${sym}">${sym}</span>`;
}

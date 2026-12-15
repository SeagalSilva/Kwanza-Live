// Hand-crafted layered inline SVG icon system for items, ores, woods, seeds, crops,
// forged parts, tools, currencies, and HUD/UI controls.
// Uses layered vector fills + specular highlights (no duplicate <defs> IDs) for crisp
// rendering at any size (16px chips, 28px hotbar slots, 42px modal cards) and safe Node import.

function wrapSvg(viewBox, body, cls = "") {
  const c = cls ? `gi-svg ${cls}` : "gi-svg";
  return `<svg class="${c}" viewBox="${viewBox}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}

// ── Currencies ────────────────────────────────────────────────
const CURRENCY_SVGS = {
  pp: wrapSvg("0 0 32 32", `
    <circle cx="16" cy="16" r="14" fill="#1d5b35" stroke="#59d17a" stroke-width="2"/>
    <circle cx="16" cy="16" r="10.8" fill="#133d23" stroke="#9beaa8" stroke-width="1" stroke-opacity="0.45"/>
    <path d="M16 7v18" stroke="#f5c518" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M16 11c-3.5-.6-5.2-2.6-5-5 2.4.2 4.4 1.8 5 5Z" fill="#f5c518"/>
    <path d="M16 11c3.5-.6 5.2-2.6 5-5-2.4.2-4.4 1.8-5 5Z" fill="#ffe680"/>
    <path d="M16 16c-4-.6-5.8-2.6-5.5-5 2.6.2 4.8 1.9 5.5 5Z" fill="#f5c518"/>
    <path d="M16 16c4-.6 5.8-2.6 5.5-5-2.6.2-4.8 1.9-5.5 5Z" fill="#ffe680"/>
    <path d="M16 21c-3.6-.5-5.2-2.2-5-4.4 2.4.2 4.3 1.6 5 4.4Z" fill="#d49a00"/>
    <path d="M16 21c3.6-.5 5.2-2.2 5-4.4-2.4.2-4.3 1.6-5 4.4Z" fill="#f5c518"/>
  `, "gi-cur-pp"),
  bronze: wrapSvg("0 0 32 32", `
    <circle cx="16" cy="17" r="13" fill="#5e3214"/>
    <circle cx="16" cy="15.5" r="13" fill="#c8773f" stroke="#f4bd8d" stroke-width="1.6"/>
    <circle cx="16" cy="15.5" r="9.4" fill="#a85c28" stroke="#f4bd8d" stroke-width="1" stroke-opacity="0.55"/>
    <path d="M16 9.5l2 4.1 4.5.6-3.2 3.1.8 4.4-4.1-2.1-4.1 2.1.8-4.4-3.2-3.1 4.5-.6 2-4.1Z" fill="#f7c89a"/>
    <ellipse cx="11.5" cy="10" rx="3.2" ry="1.4" transform="rotate(-28 11.5 10)" fill="#fff" fill-opacity="0.35"/>
  `, "gi-cur-bronze"),
  silver: wrapSvg("0 0 32 32", `
    <circle cx="16" cy="17" r="13" fill="#5e6975"/>
    <circle cx="16" cy="15.5" r="13" fill="#c7d1dc" stroke="#ffffff" stroke-width="1.6"/>
    <circle cx="16" cy="15.5" r="9.4" fill="#9ba7b4" stroke="#ffffff" stroke-width="1" stroke-opacity="0.6"/>
    <path d="M16 9l4.8 6.5L16 22l-4.8-6.5L16 9Z" fill="#f1f6fb"/>
    <ellipse cx="11.5" cy="10" rx="3.2" ry="1.4" transform="rotate(-28 11.5 10)" fill="#fff" fill-opacity="0.5"/>
  `, "gi-cur-silver"),
  gold: wrapSvg("0 0 32 32", `
    <circle cx="16" cy="17" r="13" fill="#8a5d00"/>
    <circle cx="16" cy="15.5" r="13" fill="#f5c518" stroke="#fff2a6" stroke-width="1.6"/>
    <circle cx="16" cy="15.5" r="9.4" fill="#d99f00" stroke="#fff2a6" stroke-width="1" stroke-opacity="0.65"/>
    <path d="M10.5 19.5l1.5-6 4 2.8 4-2.8 1.5 6h-11Z" fill="#fff3b0"/>
    <circle cx="12" cy="12" r="1.1" fill="#fff3b0"/>
    <circle cx="16" cy="10.4" r="1.2" fill="#fff3b0"/>
    <circle cx="20" cy="12" r="1.1" fill="#fff3b0"/>
    <ellipse cx="11.5" cy="9.8" rx="3.2" ry="1.4" transform="rotate(-28 11.5 9.8)" fill="#fff" fill-opacity="0.5"/>
  `, "gi-cur-gold")
};

export function svgCurrencyIcon(currency) {
  return CURRENCY_SVGS[currency] || CURRENCY_SVGS.bronze;
}

// ── UI & HUD Icons ────────────────────────────────────────────
const UI_SVGS = {
  inv: wrapSvg("0 0 32 32", `
    <path d="M11.5 8.5V6.5a4.5 4.5 0 0 1 9 0v2" stroke="#d9a15b" stroke-width="2.6" stroke-linecap="round"/>
    <rect x="6" y="8" width="20" height="19" rx="5.5" fill="#7d4a26" stroke="#3b200e" stroke-width="1.8"/>
    <path d="M6.5 13.5c0-3.2 2.4-5.5 5.5-5.5h8c3.1 0 5.5 2.3 5.5 5.5v2.2c0 1.4-1.1 2.3-2.5 2.3H9c-1.4 0-2.5-.9-2.5-2.3v-2.2Z" fill="#a86434" stroke="#472711" stroke-width="1.4"/>
    <rect x="9" y="19" width="14" height="6" rx="2.5" fill="#63381b" stroke="#d9a15b" stroke-width="1.1"/>
    <rect x="13.8" y="15.5" width="4.4" height="4.2" rx="1.2" fill="#f5c518" stroke="#5c4200" stroke-width="1.1"/>
  `, "gi-ui-inv"),
  wallet: wrapSvg("0 0 32 32", `
    <rect x="4" y="7" width="22" height="18" rx="4.5" fill="#6c3f20" stroke="#361d0c" stroke-width="1.8"/>
    <path d="M5 11.5h19a2 2 0 0 1 2 2v9a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 22.5v-11h1Z" fill="#9a5c31"/>
    <path d="M5 10.5h18" stroke="#d99f6c" stroke-width="1.3" stroke-dasharray="2.5 2"/>
    <rect x="18" y="14" width="10" height="7" rx="2.5" fill="#7d4a26" stroke="#f5c518" stroke-width="1.5"/>
    <circle cx="22.5" cy="17.5" r="2" fill="#f5c518"/>
  `, "gi-ui-wallet"),
  mail: wrapSvg("0 0 32 32", `
    <rect x="3.5" y="7" width="25" height="18" rx="3.5" fill="#f2e6cf" stroke="#8a6d43" stroke-width="1.8"/>
    <path d="M4.5 8.5 16 17.5 27.5 8.5" stroke="#9e7b49" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M4.5 23.5 12 16.5M27.5 23.5 20 16.5" stroke="#c7b293" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="16" cy="17.5" r="3.4" fill="#cc092f" stroke="#7d061c" stroke-width="1.2"/>
    <circle cx="15" cy="16.6" r="1" fill="#ff8f9f" fill-opacity="0.7"/>
  `, "gi-ui-mail"),
  chat: wrapSvg("0 0 32 32", `
    <path d="M5 8.5C5 6.6 6.6 5 8.5 5h15C25.4 5 27 6.6 27 8.5v10c0 1.9-1.6 3.5-3.5 3.5H14l-5.5 4.8V22H8.5C6.6 22 5 20.4 5 18.5v-10Z" fill="#3a8bd9" stroke="#184a7a" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="11.5" cy="13.5" r="1.7" fill="#fff"/>
    <circle cx="16" cy="13.5" r="1.7" fill="#fff"/>
    <circle cx="20.5" cy="13.5" r="1.7" fill="#fff"/>
  `, "gi-ui-chat"),
  sound_on: wrapSvg("0 0 32 32", `
    <path d="M6 12.5h5l6.5-5v17L11 19.5H6a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 6 12.5Z" fill="#eef5ef" stroke="#476654" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M21 11.5a6.5 6.5 0 0 1 0 9" stroke="#59d17a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M24.2 8.2a11 11 0 0 1 0 15.6" stroke="#f5c518" stroke-width="2.2" stroke-linecap="round"/>
  `, "gi-ui-sound"),
  sound_off: wrapSvg("0 0 32 32", `
    <path d="M6 12.5h5l6.5-5v17L11 19.5H6a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 6 12.5Z" fill="#9db5a4" stroke="#476654" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M21 12.5l6 7M27 12.5l-6 7" stroke="#ff6b6b" stroke-width="2.4" stroke-linecap="round"/>
  `, "gi-ui-sound-off"),
  clock: wrapSvg("0 0 24 24", `
    <circle cx="12" cy="12" r="9.5" fill="#182b20" stroke="#f5c518" stroke-width="2"/>
    <path d="M12 7v5l3.6 2.2" stroke="#ffe680" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  `, "gi-ui-clock"),
  energy: wrapSvg("0 0 24 24", `
    <path d="M13.5 2.5L5.5 13h5.5l-1.5 8.5L18.5 11H13l.5-8.5Z" fill="#f5c518" stroke="#fff3b0" stroke-width="1.2" stroke-linejoin="round"/>
  `, "gi-ui-energy"),
  logout: wrapSvg("0 0 24 24", `
    <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" stroke="#eef5ef" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M15 8l4 4-4 4M19 12H9" stroke="#ff8e8b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `, "gi-ui-logout"),
  anvil: wrapSvg("0 0 32 32", `
    <path d="M6 11h17c3 0 5.5 1.5 6.5 3-1.8 2-4 2.5-7 2.5H19l1.5 4.5h3.5v3H8v-3h3.5L13 16.5H8.5C6.5 16.5 4.5 14 4 12c0-.6.8-1 2-1Z" fill="#6b7785" stroke="#222830" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M7.5 12h14.5c1.6 0 2.8.5 3.6 1.1H7.5V12Z" fill="#aeb8c4"/>
    <path d="M12 24h8v4h-8v-4Z" fill="#704422" stroke="#361f0d" stroke-width="1.4"/>
  `, "gi-ui-anvil"),
  forge: wrapSvg("0 0 32 32", `
    <path d="M16 4c2.8 4.4 8 7.5 8 13.2A8 8 0 1 1 8 17.2c0-3.2 1.6-6.2 3.8-8.2.2 2 1.1 3.3 2.3 3.9-.4-3.1.4-6.3 1.9-8.9Z" fill="#ff6a1a" stroke="#7a1b04" stroke-width="1.4"/>
    <path d="M16 11.5c1.8 2.4 4.2 4.2 4.2 7.2a4.2 4.2 0 1 1-8.4 0c0-2.6 1.8-4.7 4.2-7.2Z" fill="#ffd13b"/>
    <rect x="6" y="25" width="20" height="4" rx="1.8" fill="#59483f" stroke="#241b17" stroke-width="1.3"/>
  `, "gi-ui-forge"),
  skills: wrapSvg("0 0 32 32", `
    <path d="M16 26V10" stroke="#59d17a" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M16 18l-7-4.5M16 14.5l7-4.5" stroke="#8de8a6" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="16" cy="7.5" r="3.4" fill="#f5c518" stroke="#755300" stroke-width="1.4"/>
    <circle cx="8" cy="12.8" r="2.8" fill="#ff7a29" stroke="#5e2100" stroke-width="1.3"/>
    <circle cx="24" cy="9.5" r="2.8" fill="#3fa9f5" stroke="#0c4169" stroke-width="1.3"/>
    <circle cx="16" cy="25.5" r="2.6" fill="#59d17a" stroke="#164725" stroke-width="1.3"/>
  `, "gi-ui-skills"),
  profile: wrapSvg("0 0 32 32", `
    <path d="M16 4l9.5 3.5v8c0 6.2-4 10.6-9.5 12.5-5.5-1.9-9.5-6.3-9.5-12.5v-8L16 4Z" fill="#2c5c3f" stroke="#f5c518" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="16" cy="12.5" r="3.4" fill="#ffe680"/>
    <path d="M10.5 21.5c1.1-2.8 3.1-4 5.5-4s4.4 1.2 5.5 4" stroke="#ffe680" stroke-width="2" stroke-linecap="round"/>
  `, "gi-ui-profile"),
  rewards: wrapSvg("0 0 32 32", `
    <rect x="6" y="13" width="20" height="14" rx="2.5" fill="#e69a1e" stroke="#5e3106" stroke-width="1.6"/>
    <rect x="4.5" y="10" width="23" height="5" rx="1.6" fill="#ffd13b" stroke="#5e3106" stroke-width="1.6"/>
    <rect x="13.8" y="10" width="4.4" height="17" fill="#d93829" stroke="#5e1209" stroke-width="1.2"/>
    <path d="M16 10c-2.6 0-5.4-1.5-5.4-3.7A2.4 2.4 0 0 1 13 4c1.6 0 2.5 1.7 3 6Z" fill="#ff5a4a" stroke="#5e1209" stroke-width="1.3"/>
    <path d="M16 10c2.6 0 5.4-1.5 5.4-3.7A2.4 2.4 0 0 0 19 4c-1.6 0-2.5 1.7-3 6Z" fill="#ff5a4a" stroke="#5e1209" stroke-width="1.3"/>
  `, "gi-ui-rewards"),
  guide: wrapSvg("0 0 32 32", `
    <path d="M5 7.5C5 6.1 6.1 5 7.5 5h6.5c1.1 0 2 .9 2 2v18.5c0-.8-.9-1.5-2-1.5H7.5A2.5 2.5 0 0 1 5 21.5v-14Z" fill="#f5ecd6" stroke="#6b4423" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M27 7.5C27 6.1 25.9 5 24.5 5H18c-1.1 0-2 .9-2 2v18.5c0-.8.9-1.5 2-1.5h6.5A2.5 2.5 0 0 0 27 21.5v-14Z" fill="#fff7e2" stroke="#6b4423" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M8.5 10h4.5M8.5 14h4.5M19 10h4.5M19 14h4.5" stroke="#a67c52" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M21 5v6.5l1.8-1.3 1.7 1.3V5" fill="#e65100" stroke="#6b2500" stroke-width="1"/>
  `, "gi-ui-guide"),
  tutorial: wrapSvg("0 0 32 32", `
    <circle cx="16" cy="16" r="11.5" fill="#183827" stroke="#f5c518" stroke-width="1.8"/>
    <path d="M16 7.5l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5 2.5-6Z" fill="#f5c518" stroke="#fff3b0" stroke-width="1"/>
    <circle cx="16" cy="16" r="2" fill="#183827"/>
  `, "gi-ui-tutorial"),
  missions: wrapSvg("0 0 32 32", `
    <rect x="6.5" y="5" width="19" height="22" rx="3" fill="#f3e5c3" stroke="#6b4423" stroke-width="1.7"/>
    <path d="M11 4.5h10v3.5H11V4.5Z" fill="#d4933b" stroke="#6b4423" stroke-width="1.4"/>
    <path d="M10 13l2 2 4-4M10 19.5l2 2 4-4" stroke="#2d8a4e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M18 13.5h4.5M18 20h4.5" stroke="#855a30" stroke-width="1.8" stroke-linecap="round"/>
  `, "gi-ui-missions"),
  friends: wrapSvg("0 0 32 32", `
    <circle cx="11.5" cy="11.5" r="3.6" fill="#ffd99a" stroke="#472811" stroke-width="1.5"/>
    <path d="M5.5 23.5c0-3.4 2.7-5.5 6-5.5s6 2.1 6 5.5" fill="#3fa9f5" stroke="#184a7a" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="21" cy="12" r="3.2" fill="#f5c518" stroke="#694800" stroke-width="1.4"/>
    <path d="M16.5 23.5c.3-2.9 2.3-4.8 5-4.8 2.8 0 5 1.9 5 4.8" fill="#59d17a" stroke="#164725" stroke-width="1.4" stroke-linecap="round"/>
  `, "gi-ui-friends"),
  party: wrapSvg("0 0 32 32", `
    <circle cx="16" cy="10" r="3.5" fill="#ffe082" stroke="#5c4200" stroke-width="1.5"/>
    <circle cx="8.5" cy="13.5" r="2.8" fill="#9beaa8" stroke="#164725" stroke-width="1.4"/>
    <circle cx="23.5" cy="13.5" r="2.8" fill="#9beaa8" stroke="#164725" stroke-width="1.4"/>
    <path d="M10.5 24c0-3.3 2.4-5.4 5.5-5.4s5.5 2.1 5.5 5.4" fill="#f5c518" stroke="#5c4200" stroke-width="1.5"/>
    <path d="M4.5 24c.2-2.6 1.8-4.2 4-4.2M27.5 24c-.2-2.6-1.8-4.2-4-4.2" stroke="#59d17a" stroke-width="2" stroke-linecap="round"/>
  `, "gi-ui-party"),
  guild: wrapSvg("0 0 32 32", `
    <path d="M16 3.5l10 3.8v8.4c0 6.8-4.3 11.4-10 13.3-5.7-1.9-10-6.5-10-13.3V7.3L16 3.5Z" fill="#5b2d7a" stroke="#f5c518" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M11 20l2-7 3 2.5 3-2.5 2 7H11Z" fill="#f5c518" stroke="#fff3b0" stroke-width="1"/>
  `, "gi-ui-guild"),
  referral: wrapSvg("0 0 32 32", `
    <circle cx="9" cy="16" r="4.2" fill="#3fa9f5" stroke="#103657" stroke-width="1.6"/>
    <circle cx="23" cy="9" r="3.8" fill="#59d17a" stroke="#134222" stroke-width="1.6"/>
    <circle cx="23" cy="23" r="3.8" fill="#f5c518" stroke="#694800" stroke-width="1.6"/>
    <path d="M12.8 14l6.8-3.4M12.8 18l6.8 3.4" stroke="#eef5ef" stroke-width="2" stroke-linecap="round"/>
  `, "gi-ui-referral")
};

export function svgUiIcon(kind) {
  return UI_SVGS[kind] || "";
}

// ── Natural Resources: Ores, Woods, Animal Products ───────────
const RESOURCE_SVGS = {
  ore_coal: wrapSvg("0 0 32 32", `
    <path d="M6 19l3-9 8-4 7 4 3 9-5 7H10l-4-7Z" fill="#2d3138" stroke="#111317" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M9 10l8-4 2 8-7 3-3-7Z" fill="#464d57"/>
    <path d="M19 14l5-4 3 9-6 2-2-7Z" fill="#1f2329"/>
    <path d="M12 20l4-1 2 4-5 1-1-4Z" fill="#ff6d2e" fill-opacity="0.65"/>
    <path d="M11 8.5l4-1.5" stroke="#8591a1" stroke-width="1.5" stroke-linecap="round"/>
  `),
  ore_copper: wrapSvg("0 0 32 32", `
    <path d="M5 20l4-10 7-4 8 3 3 9-4 8H9l-4-6Z" fill="#5b4d46" stroke="#241c18" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M9 14l4-4 5 2-2 5-5 1-2-4Z" fill="#d97438" stroke="#f7b279" stroke-width="1"/>
    <path d="M18 16l4-2 2 5-4 3-3-2 1-4Z" fill="#c75d24" stroke="#f0a065" stroke-width="0.9"/>
    <circle cx="13" cy="21" r="2.2" fill="#e6894b"/>
    <path d="M11 11.5l2.4-1" stroke="#ffd2ad" stroke-width="1.3" stroke-linecap="round"/>
  `),
  ore_iron: wrapSvg("0 0 32 32", `
    <path d="M5 19l4-9 8-5 7 4 3 10-5 7H9l-4-7Z" fill="#5e6873" stroke="#23282e" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M9 11l7-4 3 6-6 3-4-5Z" fill="#a8b5c2"/>
    <path d="M18 14l5-2 2 7-5 3-2-8Z" fill="#cad4de"/>
    <path d="M11 19l5-2 3 5-5 2-3-5Z" fill="#8996a3"/>
    <path d="M12 8.5l3.5-1.5" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>
  `),
  ore_silver: wrapSvg("0 0 32 32", `
    <path d="M6 21l3-7 7-3 7 3 3 7-4 5H10l-4-5Z" fill="#4f5866" stroke="#1e242e" stroke-width="1.6"/>
    <path d="M11 16l3-9 4 5-2 6-5-2Z" fill="#d8e3ef" stroke="#ffffff" stroke-width="1"/>
    <path d="M17 17l4-8 4 6-3 5-5-3Z" fill="#eef5fc" stroke="#ffffff" stroke-width="1"/>
    <path d="M14 21l5-3 3 4-4 3-4-4Z" fill="#b7c6d6"/>
    <path d="M14 7l-1 4" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/>
  `),
  ore_gold: wrapSvg("0 0 32 32", `
    <path d="M5 20l4-10 7-4 8 3 3 9-4 8H9l-4-6Z" fill="#594a3d" stroke="#241c15" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M9 13l5-4 4 3-2 5-5 1-2-5Z" fill="#f5c518" stroke="#fff3a8" stroke-width="1"/>
    <path d="M18 15l4-3 3 5-4 4-4-2 1-4Z" fill="#e6a900" stroke="#ffe57f" stroke-width="1"/>
    <circle cx="13" cy="21" r="2.5" fill="#ffd942"/>
    <path d="M22 6.5v3M20.5 8h3" stroke="#fff7b8" stroke-width="1.5" stroke-linecap="round"/>
  `),
  ore_diamond: wrapSvg("0 0 32 32", `
    <path d="M9 7h14l5 7-12 13L4 14l5-7Z" fill="#1ec7e6" stroke="#084c61" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M9 7l3 7h8l3-7H9Z" fill="#8ef3ff"/>
    <path d="M4 14h8l4 13L4 14Z" fill="#0ea2c4"/>
    <path d="M28 14h-8l-4 13 12-13Z" fill="#12b6d9"/>
    <path d="M12 14h8l-4 13-4-13Z" fill="#5ce8ff"/>
    <path d="M23 5.5v3M21.5 7h3" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>
  `),

  // Woods
  wood_pine: wrapSvg("0 0 32 32", `
    <path d="M6 12l15-5c2.2-.4 4.5 1.5 5 4.2.5 2.7-.8 5.2-3 5.8L8 22l-2-10Z" fill="#b57a44" stroke="#472811" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M9 13l11-3.5M10 17l10-3.2" stroke="#7d4c23" stroke-width="1.4" stroke-linecap="round"/>
    <ellipse cx="7.5" cy="17" rx="3.8" ry="5.2" transform="rotate(-14 7.5 17)" fill="#eed0a1" stroke="#472811" stroke-width="1.6"/>
    <circle cx="7.5" cy="17" r="1.8" fill="#c79558"/>
  `),
  wood_oak: wrapSvg("0 0 32 32", `
    <rect x="5" y="13" width="21" height="11" rx="4" fill="#825027" stroke="#381f0b" stroke-width="1.7"/>
    <path d="M9 16.5h11M11 20h10" stroke="#522e12" stroke-width="1.4" stroke-linecap="round"/>
    <ellipse cx="7" cy="18.5" rx="3.4" ry="5.2" fill="#e2ba86" stroke="#381f0b" stroke-width="1.6"/>
    <circle cx="7" cy="18.5" r="1.5" fill="#ab773e"/>
    <path d="M17 13c0-4 3-7 7-7 0 4-3 7-7 7Z" fill="#4eb85c" stroke="#1e5726" stroke-width="1.3"/>
  `),
  wood_mahogany: wrapSvg("0 0 32 32", `
    <path d="M5 13l15-5 7 4v9l-15 5-7-4v-9Z" fill="#7d2b22" stroke="#360e0a" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M5 13l15-5 7 4-15 5-7-4Z" fill="#ad4335"/>
    <path d="M12 17l15-5v9l-15 5v-9Z" fill="#5e1d16"/>
    <path d="M14 19l9-3M14 22l7-2.4" stroke="#bd5748" stroke-width="1.3" stroke-linecap="round"/>
  `),
  wood_elder: wrapSvg("0 0 32 32", `
    <rect x="5" y="12" width="21" height="12" rx="4" fill="#2c6352" stroke="#0d2e24" stroke-width="1.7"/>
    <ellipse cx="7" cy="18" rx="3.5" ry="5.6" fill="#7ce6bd" stroke="#0d2e24" stroke-width="1.6"/>
    <circle cx="7" cy="18" r="1.7" fill="#299473"/>
    <path d="M12 16h10M14 20h7" stroke="#7ce6bd" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M23 6v4M21 8h4" stroke="#b5ffe2" stroke-width="1.6" stroke-linecap="round"/>
  `),

  // Animal products
  animal_egg: wrapSvg("0 0 32 32", `
    <path d="M16 4c4.8 0 8.5 7 8.5 13a8.5 8.5 0 1 1-17 0C7.5 11 11.2 4 16 4Z" fill="#f7ebd2" stroke="#8a6c46" stroke-width="1.7"/>
    <ellipse cx="13" cy="11.5" rx="2" ry="3.5" transform="rotate(-16 13 11.5)" fill="#ffffff" fill-opacity="0.7"/>
    <circle cx="19.5" cy="16" r="1.1" fill="#cbb288"/>
    <circle cx="14" cy="20" r="1.3" fill="#cbb288"/>
  `),
  animal_goat_milk: wrapSvg("0 0 32 32", `
    <rect x="11" y="4.5" width="10" height="4" rx="1.2" fill="#b57a44" stroke="#4f2e12" stroke-width="1.4"/>
    <path d="M11 9h10l3 5.5V25a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V14.5L11 9Z" fill="#d9edf7" stroke="#476e85" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M9.5 16h13v8.5a1.5 1.5 0 0 1-1.5 1.5H11a1.5 1.5 0 0 1-1.5-1.5V16Z" fill="#ffffff"/>
    <rect x="12" y="18.5" width="8" height="4" rx="1" fill="#f5c518" fill-opacity="0.5"/>
  `),
  animal_cow_milk: wrapSvg("0 0 32 32", `
    <rect x="12" y="4" width="8" height="3.5" rx="1" fill="#cc092f" stroke="#5e0415" stroke-width="1.4"/>
    <path d="M12.5 7.5h7l3 6.5v11.5a2.5 2.5 0 0 1-2.5 2.5H12a2.5 2.5 0 0 1-2.5-2.5V14l3-6.5Z" fill="#edf6fc" stroke="#466982" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M10.5 14.5h11v10.5a1.5 1.5 0 0 1-1.5 1.5h-8a1.5 1.5 0 0 1-1.5-1.5V14.5Z" fill="#ffffff"/>
    <path d="M13 18h6M13 21h4" stroke="#6aa5d1" stroke-width="1.5" stroke-linecap="round"/>
  `),

  // Fish resources
  fish_sardine: wrapSvg("0 0 32 32", `
    <path d="M5 17c4-4.5 10.5-5.5 16.5-2.5L27 11v12l-5.5-3.5C15.5 22.5 9 21.5 5 17Z" fill="#6ab7e6" stroke="#1d4d6e" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M8 16.5c4-2.5 8.5-2.5 12-.5" stroke="#d9f2ff" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="10.5" cy="16" r="1.4" fill="#102536"/>
    <circle cx="10.1" cy="15.6" r="0.5" fill="#ffffff"/>
  `),
  fish_salmon: wrapSvg("0 0 32 32", `
    <path d="M4.5 17c4.5-5 11.5-6 17.5-2.8L27.5 10v14L22 19.8C16 23 9 22 4.5 17Z" fill="#eb7357" stroke="#6e2314" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M8.5 14.5c3.8-2 8.2-2 11.5-.3" stroke="#ffbeab" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M14 14v6M17.5 14.5v5" stroke="#ffd8cc" stroke-width="1.2" stroke-linecap="round"/>
    <circle cx="9.8" cy="16.2" r="1.4" fill="#1f0b07"/>
    <circle cx="9.4" cy="15.8" r="0.5" fill="#ffffff"/>
  `),
  fish_tuna: wrapSvg("0 0 32 32", `
    <path d="M4 16.5c4.5-5.5 12-6.5 18.5-2.5L28 9.5v14l-5.5-4.5C16 23 8.5 22 4 16.5Z" fill="#2c6eb5" stroke="#112b4a" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M8 17c4 2.8 9 2.8 13 .5" fill="#a8d8f5"/>
    <path d="M13 10.5l3-3.5 2 3.8" fill="#468bd6" stroke="#112b4a" stroke-width="1.2" stroke-linejoin="round"/>
    <circle cx="9.2" cy="15.5" r="1.5" fill="#0d1c2e"/>
    <circle cx="8.8" cy="15" r="0.55" fill="#ffffff"/>
  `),
  fish_golden: wrapSvg("0 0 32 32", `
    <path d="M4.5 17c4.5-5.2 11.5-6.2 17.5-2.5L27.5 10v14L22 19.5C16 23.2 9 22.2 4.5 17Z" fill="#f5c518" stroke="#755200" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M8.5 15c3.8-2.2 8.5-2.2 12-.4" stroke="#fff6b8" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M15 6v3M13.5 7.5h3M24 5.5v3M22.5 7h3" stroke="#fff4a3" stroke-width="1.4" stroke-linecap="round"/>
    <circle cx="9.8" cy="16.2" r="1.4" fill="#3b2600"/>
    <circle cx="9.4" cy="15.8" r="0.5" fill="#ffffff"/>
  `)
};

// ── Forged Parts (Peças da Forja) ─────────────────────────────
const PART_SVGS = {
  part_wood_handle: wrapSvg("0 0 32 32", `
    <path d="M7 25L22 8l3 3-15 17-3-3Z" fill="#b57a44" stroke="#472811" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M9 22l4 3M11.5 19.5l3.8 2.8" stroke="#633214" stroke-width="2" stroke-linecap="round"/>
    <circle cx="23.5" cy="9.5" r="2.2" fill="#e6ba83" stroke="#472811" stroke-width="1.3"/>
  `),
  part_hardwood_handle: wrapSvg("0 0 32 32", `
    <path d="M6.5 25L22 7.5l3.5 3.2L10 28.2 6.5 25Z" fill="#7d2b22" stroke="#360e0a" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M8.5 22l4.2 3.4M11 19l4.2 3.4" stroke="#d4933b" stroke-width="2" stroke-linecap="round"/>
    <circle cx="23.8" cy="9.2" r="2.4" fill="#c76e5a" stroke="#360e0a" stroke-width="1.3"/>
  `),
  part_elder_shaft: wrapSvg("0 0 32 32", `
    <path d="M6.5 25L22 7.5l3.5 3.2L10 28.2 6.5 25Z" fill="#2c6352" stroke="#0d2e24" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M9 21.5l4 3.2M12 18.5l4 3.2" stroke="#7ce6bd" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="23.8" cy="9.2" r="2.4" fill="#7ce6bd" stroke="#0d2e24" stroke-width="1.3"/>
    <path d="M18 6v3M16.5 7.5h3" stroke="#b5ffe2" stroke-width="1.4" stroke-linecap="round"/>
  `),
  part_copper_head: wrapSvg("0 0 32 32", `
    <path d="M5 19l6-8h10l6 8-4 4H9l-4-4Z" fill="#cf6a30" stroke="#4f2209" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M11 11h10l3.5 4.5h-17L11 11Z" fill="#f09960"/>
    <circle cx="16" cy="17.5" r="2.1" fill="#4f2209"/>
  `),
  part_iron_ingot: wrapSvg("0 0 32 32", `
    <path d="M5 19l5-8h14l3 5-5 8H8l-3-5Z" fill="#788491" stroke="#22282e" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M10 11h14l-3 5H7l3-5Z" fill="#c4d0db"/>
    <path d="M8 24l-3-5h14l3 5H8Z" fill="#99a6b3"/>
    <path d="M12 13.5h8" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/>
  `),
  part_gold_ingot: wrapSvg("0 0 32 32", `
    <path d="M5 19l5-8h14l3 5-5 8H8l-3-5Z" fill="#cf9300" stroke="#593c00" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M10 11h14l-3 5H7l3-5Z" fill="#ffe678"/>
    <path d="M8 24l-3-5h14l3 5H8Z" fill="#f5c518"/>
    <path d="M12 13.5h8" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>
  `),
  part_diamond_core: wrapSvg("0 0 32 32", `
    <path d="M16 4l9 6 2 10-11 8-11-8 2-10 9-6Z" fill="#109bb8" stroke="#063e4d" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M16 7.5l6.5 4.5-6.5 11.5L9.5 12 16 7.5Z" fill="#78f0ff"/>
    <circle cx="16" cy="14" r="3" fill="#ffffff" fill-opacity="0.75"/>
  `)
};

// ── Tools (Pickaxes & Axes) ───────────────────────────────────
const TIER_PALETTE = {
  wood:            { main: "#b57a44", hi: "#e8be8c", dark: "#4f2c12", handle: "#87542a" },
  improvised_iron: { main: "#727e8a", hi: "#b4c0cc", dark: "#222830", handle: "#87542a" },
  iron:            { main: "#9aa8b5", hi: "#eef5fc", dark: "#2a323b", handle: "#7a4722" },
  gold:            { main: "#f5c518", hi: "#fff4ad", dark: "#694800", handle: "#7d2b22" },
  diamond:         { main: "#1cd4f2", hi: "#c7fbff", dark: "#074b5e", handle: "#285e4e" }
};

export function svgToolIcon(category, tier) {
  const p = TIER_PALETTE[tier] || TIER_PALETTE.iron;
  if (category === "axe") {
    return wrapSvg("0 0 32 32", `
      <path d="M7 26L21 9l3 2.5L10 28.5 7 26Z" fill="${p.handle}" stroke="#2b1709" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M14.5 9.5C18 6 24 6.5 27 11.5c-2.2 3.5-5.8 5.2-10.2 5l-2.3-7Z" fill="${p.main}" stroke="${p.dark}" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M23.5 8.5c2 1.6 3 3.2 2.4 5.2" stroke="${p.hi}" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="17" cy="12" r="1.4" fill="${p.hi}"/>
    `);
  }
  if (category === "rod") {
    return wrapSvg("0 0 32 32", `
      <path d="M6 27C10 19 15 11 23.5 6" stroke="${p.handle}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M15.5 14C18 10.5 21 7.8 24.5 6.2" stroke="${p.main}" stroke-width="2" stroke-linecap="round"/>
      <path d="M24 6.5V18" stroke="#dbeeff" stroke-width="1.2" stroke-dasharray="1.8 1.5"/>
      <circle cx="24" cy="20" r="2.6" fill="#e74c3c" stroke="#5c140c" stroke-width="1.1"/>
      <path d="M21.8 20h4.4" stroke="#ffffff" stroke-width="1.1"/>
      <circle cx="11.5" cy="20" r="2.2" fill="${p.main}" stroke="${p.dark}" stroke-width="1.2"/>
    `);
  }
  if (category === "sword") {
    return wrapSvg("0 0 32 32", `
      <path d="M25.5 5.5l-11 11 2.8 2.8 11-11.2-2.8-2.6Z" fill="${p.main}" stroke="${p.dark}" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M25.5 6.5l-9.5 9.5" stroke="${p.hi}" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M11.5 16.5l5 5-1.6 1.6-5-5 1.6-1.6Z" fill="#f5c518" stroke="#593b00" stroke-width="1.2"/>
      <path d="M7 25.5l4-4 1.8 1.8-4 4L7 25.5Z" fill="${p.handle}" stroke="#2b1709" stroke-width="1.3"/>
      <circle cx="6.8" cy="25.8" r="1.7" fill="#f5c518" stroke="#593b00" stroke-width="1"/>
    `);
  }
  if (category === "armor") {
    return wrapSvg("0 0 32 32", `
      <path d="M10 6h4l2 2.5L18 6h4l4 4.5-2.5 4.5v11h-15V15L6 10.5 10 6Z" fill="${p.main}" stroke="${p.dark}" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M16 9v16" stroke="${p.dark}" stroke-width="1.2" stroke-opacity="0.5"/>
      <path d="M11 11.5l3.5 2M21 11.5l-3.5 2" stroke="${p.hi}" stroke-width="1.5" stroke-linecap="round"/>
      <circle cx="16" cy="14" r="2.1" fill="${p.hi}" stroke="${p.dark}" stroke-width="1"/>
    `);
  }
  return wrapSvg("0 0 32 32", `
    <path d="M7 26L21 10l2.8 2.4-14 16L7 26Z" fill="${p.handle}" stroke="#2b1709" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M8.5 8.5c5.5-3.2 13-1.8 18.2 4.4l-2.4 2.8c-4.2-4.6-9.8-5.5-14-3.2l-1.8-4Z" fill="${p.main}" stroke="${p.dark}" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M12.5 7.4c4-.4 8.2 1 11.8 4.4" stroke="${p.hi}" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="19.5" cy="10.8" r="1.6" fill="${p.hi}" stroke="${p.dark}" stroke-width="1"/>
  `);
}

// ── Crops & Seed Packets ──────────────────────────────────────
const CROP_SVGS = {
  corn: wrapSvg("0 0 32 32", `
    <path d="M11 10c0-3.5 2.2-6 5-6s5 2.5 5 6v10c0 3-2.2 5.5-5 5.5s-5-2.5-5-5.5V10Z" fill="#f5c518" stroke="#7d5900" stroke-width="1.6"/>
    <path d="M13 9.5h6M12.5 13h7M12.5 16.5h7" stroke="#d49300" stroke-width="1.2" stroke-linecap="round"/>
    <path d="M11 16c-3.5 1-5.5 4.2-4.5 9.5 3.5.5 6.2-1 8-4" fill="#4eb85c" stroke="#1b5422" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M21 16c3.5 1 5.5 4.2 4.5 9.5-3.5.5-6.2-1-8-4" fill="#68d174" stroke="#1b5422" stroke-width="1.4" stroke-linejoin="round"/>
  `),
  beans: wrapSvg("0 0 32 32", `
    <path d="M6.5 18.5C6.5 12 12 7 18.5 7c3.6 0 6.5 2.2 6.5 5.2 0 4.5-3.8 11.8-11 11.8-4.5 0-7.5-2.2-7.5-5.5Z" fill="#7c3e26" stroke="#36160a" stroke-width="1.7"/>
    <ellipse cx="14.5" cy="13.5" rx="3.4" ry="1.6" transform="rotate(-24 14.5 13.5)" fill="#b36546"/>
    <path d="M18.5 11.5c1.5 1 2 2.4 1.2 4" stroke="#f2dec4" stroke-width="1.5" stroke-linecap="round"/>
  `),
  peanut: wrapSvg("0 0 32 32", `
    <path d="M9 19c-2.5-2-2.2-6 .4-8.2 2.2-1.8 5-1.2 6.6.6 1.5-1.8 4.4-2.4 6.6-.6 2.6 2.2 2.9 6.2.4 8.2-2.2 1.8-4.6 1.2-7-.2-2.4 1.4-4.8 2-7 .2Z" transform="rotate(-28 16 15.5)" fill="#d6a569" stroke="#5e3d17" stroke-width="1.7"/>
    <path d="M12 17l3-3M16.5 13.5l3-3" stroke="#9e6e34" stroke-width="1.3" stroke-linecap="round"/>
  `),
  cassava: wrapSvg("0 0 32 32", `
    <path d="M6 19.5c1-4.5 6.5-8.5 14-8.5 4.2 0 6.5 2 6.5 5 0 4.8-5.5 9-13.5 9-4.5 0-7.6-2-7-5.5Z" fill="#9e683b" stroke="#452810" stroke-width="1.7"/>
    <path d="M11 16.5l4-1M17 19l4-1.2" stroke="#c98f5b" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M19 11c0-3 2-5.5 5-6 0 3-2 5.5-5 6Z" fill="#59d17a" stroke="#1b5422" stroke-width="1.2"/>
  `),
  banana: wrapSvg("0 0 32 32", `
    <path d="M7.5 20.5c5.5 3.2 13 0 16.8-8.2.9-2 .3-4.8-.9-6-1.4 4.8-7 9.8-15.4 10.6-1.2.1-1.7 2.8-.5 3.6Z" fill="#f7cf2d" stroke="#7d5a00" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M22.5 5.8l2-1.3" stroke="#5c3d00" stroke-width="2" stroke-linecap="round"/>
    <path d="M11 19.2c4.8-.6 8.8-3.4 11.2-7" stroke="#fff4a8" stroke-width="1.4" stroke-linecap="round"/>
  `),
  pineapple: wrapSvg("0 0 32 32", `
    <path d="M12 10.5L9.5 4.5 14.5 8 16 3l1.5 5 5-3.5L20 10.5h-8Z" fill="#46b856" stroke="#184d20" stroke-width="1.4" stroke-linejoin="round"/>
    <ellipse cx="16" cy="19.5" rx="7.2" ry="8.8" fill="#e89a1e" stroke="#6b3e00" stroke-width="1.7"/>
    <path d="M11 15l10 8M11 23l10-8" stroke="#9e5a00" stroke-width="1.3" stroke-linecap="round"/>
    <circle cx="16" cy="19.5" r="1.3" fill="#ffd966"/>
  `)
};

const CROP_ACCENT = {
  corn: "#f5c518",
  beans: "#a84a2d",
  peanut: "#d9a262",
  cassava: "#9e683b",
  banana: "#f7cf2d",
  pineapple: "#59d17a"
};

export function svgCropIcon(cropId) {
  return CROP_SVGS[cropId] || "";
}

export function svgSeedIcon(cropId) {
  const accent = CROP_ACCENT[cropId] || "#59d17a";
  return wrapSvg("0 0 32 32", `
    <path d="M7.5 6.5h17l-1.2 4.2v14.8a2 2 0 0 1-2 2H10.7a2 2 0 0 1-2-2V10.7L7.5 6.5Z" fill="#e3c68f" stroke="#593f1a" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M7.5 6.5h17l-1.2 4.2H8.7L7.5 6.5Z" fill="#caa464" stroke="#593f1a" stroke-width="1.4" stroke-linejoin="round"/>
    <rect x="10.2" y="13" width="11.6" height="10.8" rx="2.2" fill="#1e3626" stroke="${accent}" stroke-width="1.4"/>
    <circle cx="16" cy="18.4" r="3.4" fill="${accent}"/>
    <path d="M16 14.2c1.6.2 2.4 1.2 2.2 2.6-1.4.2-2.4-.7-2.2-2.6Z" fill="#59d17a"/>
  `, "gi-seed-pouch");
}

export function svgResourceIcon(resourceId) {
  return RESOURCE_SVGS[resourceId] || "";
}

export function svgPartIcon(partId) {
  return PART_SVGS[partId] || "";
}

const BACKPACK_PALETTE = {
  backpack_10: { main: "#9c6334", hi: "#d49b66", dark: "#4a2a11", trim: "#c8773f", buckle: "#f5c518" },
  backpack_20: { main: "#386b4d", hi: "#64a87d", dark: "#173322", trim: "#c7d1dc", buckle: "#eef5fc" },
  backpack_30: { main: "#2d598a", hi: "#5c94d4", dark: "#132945", trim: "#f5c518", buckle: "#fff2a6" },
  backpack_40: { main: "#5b2d7a", hi: "#9a59c7", dark: "#260f36", trim: "#00e5ff", buckle: "#9ef6ff" }
};

export function svgBackpackIcon(backpackId) {
  const p = BACKPACK_PALETTE[backpackId] || BACKPACK_PALETTE.backpack_10;
  return wrapSvg("0 0 32 32", `
    <path d="M11.5 8.5V6.2a4.5 4.5 0 0 1 9 0v2.3" stroke="${p.trim}" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="6" y="7.5" width="20" height="20" rx="5.5" fill="${p.main}" stroke="${p.dark}" stroke-width="1.7"/>
    <path d="M6.5 13c0-3.2 2.4-5.2 5.5-5.2h8c3.1 0 5.5 2 5.5 5.2v2.4c0 1.3-1.1 2.2-2.5 2.2H9c-1.4 0-2.5-.9-2.5-2.2V13Z" fill="${p.hi}" stroke="${p.dark}" stroke-width="1.3"/>
    <rect x="9" y="19.2" width="14" height="6.2" rx="2.3" fill="${p.dark}" fill-opacity="0.45" stroke="${p.trim}" stroke-width="1.2"/>
    <rect x="13.8" y="15.2" width="4.4" height="4.2" rx="1.2" fill="${p.buckle}" stroke="${p.dark}" stroke-width="1.1"/>
    <path d="M8.5 11.5h15" stroke="${p.trim}" stroke-width="1.2" stroke-opacity="0.75" stroke-linecap="round"/>
  `, "gi-backpack");
}

const DISH_SVGS = {
  dish_grilled_corn: wrapSvg("0 0 32 32", `
    <ellipse cx="16" cy="18.5" rx="12" ry="7.5" fill="#f5efe6" stroke="#7d6448" stroke-width="1.6"/>
    <ellipse cx="16" cy="18" rx="8.8" ry="5" fill="#e6dccb"/>
    <rect x="8.5" y="14" width="15" height="6.5" rx="3.2" fill="#f5c518" stroke="#7d5200" stroke-width="1.4"/>
    <path d="M11 14.5v5.5M14.5 14v6M18 14v6M21 14.5v5.5" stroke="#b86b00" stroke-width="1.2" stroke-linecap="round"/>
    <circle cx="15.5" cy="14" r="2" fill="#fff099"/>
  `),
  dish_funge_beans: wrapSvg("0 0 32 32", `
    <path d="M5.5 16c0 6.5 4.6 10.5 10.5 10.5S26.5 22.5 26.5 16H5.5Z" fill="#a84a2d" stroke="#45190c" stroke-width="1.6" stroke-linejoin="round"/>
    <ellipse cx="16" cy="15.5" rx="10.5" ry="4" fill="#d97a41" stroke="#45190c" stroke-width="1.4"/>
    <ellipse cx="13" cy="15" rx="4.8" ry="2.2" fill="#f5deb3"/>
    <circle cx="19.5" cy="15.2" r="1.5" fill="#5e2412"/>
    <circle cx="17.5" cy="16.5" r="1.3" fill="#5e2412"/>
  `),
  dish_muamba_peanut: wrapSvg("0 0 32 32", `
    <path d="M5 15.5c0 6.8 4.8 11 11 11s11-4.2 11-11H5Z" fill="#704222" stroke="#331c0b" stroke-width="1.6" stroke-linejoin="round"/>
    <ellipse cx="16" cy="15.5" rx="11" ry="4.2" fill="#d98b32" stroke="#331c0b" stroke-width="1.4"/>
    <circle cx="13" cy="15" r="2.2" fill="#f5b849"/>
    <circle cx="18.5" cy="16" r="1.8" fill="#ffe699"/>
    <path d="M13 8.5c0 1.5 1 2 1 3.2M18 7.5c0 1.5 1 2 1 3.2" stroke="#ffe5b4" stroke-width="1.4" stroke-linecap="round"/>
  `),
  dish_omelet: wrapSvg("0 0 32 32", `
    <ellipse cx="16" cy="18" rx="12" ry="8" fill="#f2f6f9" stroke="#5c6c7a" stroke-width="1.6"/>
    <path d="M8.5 18.5c0-4 3.5-6.5 8-6.5s7.5 2.5 7 6.5c-.5 2.8-3.5 4.2-7.5 4.2s-7.5-1.5-7.5-4.2Z" fill="#ffd13b" stroke="#9e6d00" stroke-width="1.4"/>
    <path d="M12 16.5l3 2 4-2.5" stroke="#4eb85c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  dish_sardine_cassava: wrapSvg("0 0 32 32", `
    <ellipse cx="16" cy="18" rx="12" ry="8" fill="#eef5f7" stroke="#4f6670" stroke-width="1.6"/>
    <path d="M8 16.5c3-3 7.5-3.2 11.5-1.2L23.5 13v7l-4-2.3c-4 2-8.5 1.8-11.5-1.2Z" fill="#7ec4eb" stroke="#1b4d6e" stroke-width="1.4" stroke-linejoin="round"/>
    <circle cx="11.5" cy="20.8" r="2.2" fill="#e6c38c" stroke="#7d5824" stroke-width="1.1"/>
    <circle cx="16.5" cy="21" r="2.2" fill="#f2d6a2" stroke="#7d5824" stroke-width="1.1"/>
  `),
  dish_banana_custard: wrapSvg("0 0 32 32", `
    <ellipse cx="16" cy="23.5" rx="10.5" ry="3.5" fill="#f0f4f8" stroke="#687a8a" stroke-width="1.5"/>
    <path d="M9.5 22.5l2-9.5h9l2 9.5h-13Z" fill="#ffe066" stroke="#8f6300" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M11 13c2.5-1.8 7.5-1.8 10 0v2.5c-2.5 1.2-7.5 1.2-10 0V13Z" fill="#9c4514"/>
    <circle cx="16" cy="10.5" r="2.2" fill="#f7cf2d" stroke="#7d5a00" stroke-width="1.1"/>
  `),
  dish_fish_caldeirada: wrapSvg("0 0 32 32", `
    <rect x="4" y="15" width="24" height="11" rx="5" fill="#525b66" stroke="#222830" stroke-width="1.6"/>
    <path d="M2.5 17.5h3M26.5 17.5h3" stroke="#9aa8b5" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="16" cy="15.5" rx="10.5" ry="4" fill="#eb5e38" stroke="#611906" stroke-width="1.4"/>
    <circle cx="13" cy="15.2" r="2.1" fill="#ffbeab"/>
    <circle cx="19" cy="15.8" r="1.8" fill="#ffe066"/>
    <path d="M13 8.5c0 1.4.8 1.8.8 3M18.5 8c0 1.4.8 1.8.8 3" stroke="#ffe6b3" stroke-width="1.4" stroke-linecap="round"/>
  `),
  dish_royal_feast: wrapSvg("0 0 32 32", `
    <rect x="4.5" y="9" width="23" height="17" rx="4" fill="#3b1d12" stroke="#f5c518" stroke-width="1.8"/>
    <rect x="7" y="11.5" width="8.5" height="6" rx="1.5" fill="#468bd6"/>
    <rect x="16.8" y="11.5" width="8.2" height="6" rx="1.5" fill="#f5c518"/>
    <rect x="7" y="18.8" width="18" height="4.8" rx="1.5" fill="#eef5f7"/>
    <circle cx="11.2" cy="14.5" r="1.6" fill="#ffbeab"/>
    <circle cx="20.8" cy="14.5" r="1.6" fill="#59d17a"/>
    <path d="M16 4l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.4L16 4Z" fill="#f5c518" stroke="#694800" stroke-width="0.9"/>
  `)
};

export function svgDishIcon(dishId) {
  return DISH_SVGS[dishId] || "";
}

const FOOD_SVGS = {
  food_bread: wrapSvg("0 0 32 32", `
    <path d="M5 18.5C5 12 9.8 7.5 16 7.5s11 4.5 11 11c0 3.2-2.2 5.5-5.5 5.5h-11C7.2 24 5 21.7 5 18.5Z" fill="#d98b38" stroke="#5e2e0a" stroke-width="1.7"/>
    <path d="M8.5 13.5c2.2-2.6 5.2-3.5 7.5-3.5s5.3.9 7.5 3.5" stroke="#ffe0a3" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M11 12.5l2.5 3.5M15.8 11.8l2 3.8M20.2 12.6l1.8 3.2" stroke="#854210" stroke-width="1.6" stroke-linecap="round"/>
    <ellipse cx="16" cy="21.5" rx="8.5" ry="1.8" fill="#a85e1e" fill-opacity="0.55"/>
  `)
};

export function svgFoodIcon(foodId) {
  return FOOD_SVGS[foodId] || "";
}

export const FALLBACK_BOX_SVG = wrapSvg("0 0 32 32", `
  <path d="M5 10l11-5 11 5v12l-11 5-11-5V10Z" fill="#b57a44" stroke="#472811" stroke-width="1.7" stroke-linejoin="round"/>
  <path d="M5 10l11 5 11-5M16 15v12" stroke="#472811" stroke-width="1.5"/>
`);

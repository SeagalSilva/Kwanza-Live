import { t } from "../i18n.js";
import { svgCurrencyIcon } from "./icons.js";

// pp     = "Pool Points": used with the Game Market (NPC) and to buy land.
// coins  = used only in the Player Market.
export const COINS = ["bronze", "silver", "gold"];
export const ALL_CURRENCIES = ["pp", ...COINS];

/** Coin exchange rates (done in the Wallet). */
export const EXCHANGES = [
  { from: "bronze", to: "silver", cost: 1150, gain: 1 },
  { from: "silver", to: "bronze", cost: 1,    gain: 1000 },
  { from: "silver", to: "gold",   cost: 150,  gain: 1 },
  { from: "gold",   to: "silver", cost: 1,    gain: 120 }
];

export const curIcon = (c) =>
  `<i class="ico-cur ${c}">${svgCurrencyIcon(c)}</i>`;

export const curName = (c) => t(`cur.${c}`);

/** "12 [coin]" style HTML chip. */
export const money = (amount, c) =>
  `<span class="money">${curIcon(c)}<b>${Number(amount).toLocaleString()}</b></span>`;

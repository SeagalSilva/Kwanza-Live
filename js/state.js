// Single shared game state. Systems write to it, the UI/renderer read from it.
import { emit } from "./bus.js";

const blankSave = () => ({
  wallet: { pp: 0, bronze: 0, silver: 0, gold: 0 },
  inv: {},
  marketStorage: {},
  tools: { pickaxe: null, axe: null, rod: null, sword: null, armor: null, backpack: null },
  skills: { xp: 0, level: 1, points: 1, unlocked: {} },
  energy: { current: 100, max: 100, lastRegen: Date.now() },
  adExemptUntil: 0,
  workstation: { claimedDailyDates: {}, claimedShiftCycles: {} },
  tutorial: { completed: false, step: 0, updatedAt: 0 }
});

export const S = {
  uid: null,
  user: null,            // Firebase auth user
  profile: null,         // { username, look }
  save: blankSave(),     // { wallet, inv, energy, adExemptUntil }  (synced from Firebase)
  selectedSeed: "corn",
  players: {},           // other online players
  farm: {},              // public farm tiles
  lands: {},             // owned lands { L1: {owner, ownerName} }
  landOps: {},           // server-persisted land operations { L1: { mode, animals, stock, pendingEarnings } }
  landTiles: {},         // { L1: { "x_y": tile } }
  listings: {},          // player-market listings
  buyOrders: {},         // player-market buy orders
  billboardAds: {},      // player-paid town billboard announcements
  groundDrops: {},       // active server-authoritative ground item drops
  offset: 0,             // server time offset (ms)
  mapEditMode: false,    // admin drag-and-drop map editing active
  currentCity: "kwanza_central",
  room: "world",         // "world" | "casino" | "mines" | "forest" | "dungeon" | "marketRoom" | "gameMarket" | "tavern" | "workstation" | "guild" | "blacksmith" | "animalMarket"
  casino: { machines: {}, roulette: { freeSpins: 0, lockedBet: 0 }, slotSession: { machineId: null, freeSpins: 0, lockedBet: 0, mode: null }, recentWins: [] },
  mines: { rocks: {}, activeHits: {} },
  dungeon: { phases: [], activeRun: null, progress: null, floorDrops: [] },
  social: null,
  missions: null,
  lastAdAt: 0,
  _tutorialActive: false,
  _currentFocus: null,
  host: null
};

export function isTutorialDone(uid = S.uid) {
  if (S.save?.tutorial?.completed) return true;
  if (!uid || typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(`kwanza_tut_done_${uid}`) === "1";
  } catch (_) {
    return false;
  }
}

/** Server-corrected current time (ms). */
export const now = () => Date.now() + S.offset;
export const inv = (id) => (S.save.inv && S.save.inv[id]) || 0;
export const storedInv = (id) => (S.save.marketStorage && S.save.marketStorage[id]) || 0;
export const bal = (cur) => (S.save.wallet && S.save.wallet[cur]) || 0;
export const energy = () => S.save.energy || { current: 100, max: 100, lastRegen: Date.now() };
export const isAdExempt = () => (S.save?.adExemptUntil || 0) > Date.now();
export const equippedTool = (category) => {
  const id = S.save?.tools?.[category] || null;
  if (!id || inv(id) < 1) return null;
  return id;
};
export const getLocalEquippedGear = () => ({
  pickaxe: equippedTool("pickaxe"),
  axe: equippedTool("axe"),
  rod: equippedTool("rod"),
  sword: equippedTool("sword"),
  armor: equippedTool("armor"),
  backpack: equippedTool("backpack")
});

export function selectSeed(cropId) {
  S.selectedSeed = cropId;
  emit("selected", cropId);
}

export function resetState() {
  S.uid = null; S.user = null; S.profile = null;
  S.save = blankSave();
  S.players = {}; S.farm = {}; S.lands = {}; S.landOps = {}; S.landTiles = {}; S.listings = {};
  S.buyOrders = {}; S.billboardAds = {}; S.groundDrops = {};
  S.mapEditMode = false;
  S.currentCity = "kwanza_central";
  S.room = "world";
  S.casino = { machines: {}, roulette: { freeSpins: 0, lockedBet: 0 }, slotSession: { machineId: null, freeSpins: 0, lockedBet: 0, mode: null }, recentWins: [] };
  S.dungeon = { phases: [], activeRun: null, progress: null, floorDrops: [] };
  S.social = null;
  S.missions = null;
  S._tutorialActive = false;
  S._currentFocus = null;
  S.host = null;
  if (S.chat) {
    S.chat.messages = [];
    if (S.chat.bubbles instanceof Map) S.chat.bubbles.clear();
  }
}

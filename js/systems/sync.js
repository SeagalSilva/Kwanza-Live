// Realtime subscriptions that keep the shared state S up to date.
import { db, ref, onValue, onChildAdded, query, orderByChild, limitToLast } from "../firebase.js";
import { S } from "../state.js";
import { on, emit } from "../bus.js";
import { commit, savePath } from "./db.js";
import { collectSale, mergeBillboardAds } from "./market.js";
import { applyServerMapIfChanged, syncMapFromServer } from "./government.js";
import { applyServerMarketIfChanged } from "./economy.js";
import { isDraggingMapItem } from "../world/editor.js";
import { handleServerBannerBroadcast } from "./adSign.js";
import { checkAndTriggerBroadcast } from "./notifications.js";
import { normalizeSkillsState } from "../data/skills.js";

let offs = [];

/** Start listening. Resolves (true/false = "save exists") after the first save snapshot. */
export function startSync(uid) {
  stopSync();
  return new Promise((resolve) => {
    let first = true;
    let prevWallet = null;
    const listen = (r, cb) => offs.push(onValue(r, cb, (err) => {
      console.warn("[sync]", err);
      if (first) { first = false; resolve(false); }
    }));

    listen(ref(db, ".info/serverTimeOffset"), (s) => { S.offset = s.val() || 0; });

    listen(ref(db, `users/${uid}/save`), (s) => {
      const v = s.val();
      if (v) {
        const nextWallet = { pp: 0, bronze: 0, silver: 0, gold: 0, ...(v.wallet || {}) };
        if (prevWallet) {
          const dBronze = nextWallet.bronze - prevWallet.bronze;
          const dSilver = nextWallet.silver - prevWallet.silver;
          const dGold = nextWallet.gold - prevWallet.gold;
          const dPP = nextWallet.pp - prevWallet.pp;

          if (dBronze > 0 || dSilver > 0 || dGold > 0) {
            emit("coinsReceived", {
              bronze: Math.max(0, dBronze),
              silver: Math.max(0, dSilver),
              gold: Math.max(0, dGold)
            });
          }
          if (dPP > 0) {
            emit("ppReceived", { pp: dPP });
          }
        }
        prevWallet = { ...nextWallet };
        const nextStorage = {};
        if (v.marketStorage && typeof v.marketStorage === "object") {
          for (const [k, q] of Object.entries(v.marketStorage)) {
            const n = Math.floor(Number(q) || 0);
            if (Number.isFinite(n) && n > 0) nextStorage[k] = n;
          }
        }
        S.save = {
          wallet: nextWallet,
          inv: v.inv || {},
          marketStorage: nextStorage,
          tools: {
            pickaxe: v.tools?.pickaxe || null,
            axe: v.tools?.axe || null,
            rod: v.tools?.rod || null,
            sword: v.tools?.sword || null,
            armor: v.tools?.armor || null,
            backpack: v.tools?.backpack || null
          },
          skills: normalizeSkillsState(v.skills),
          energy: { current: 100, max: 100, lastRegen: Date.now(), ...(v.energy || {}) },
          adExemptUntil: v.adExemptUntil || 0,
          cityId: typeof v.cityId === "string" && v.cityId ? v.cityId : null,
          ptc: v.ptc && typeof v.ptc === "object"
            ? {
                activeSession: v.ptc.activeSession || null,
                history: Array.isArray(v.ptc.history) ? v.ptc.history : []
              }
            : { activeSession: null, history: [] },
          workstation: v.workstation && typeof v.workstation === "object"
            ? {
                claimedDailyDates: v.workstation.claimedDailyDates && typeof v.workstation.claimedDailyDates === "object"
                  ? v.workstation.claimedDailyDates
                  : {},
                claimedShiftCycles: v.workstation.claimedShiftCycles && typeof v.workstation.claimedShiftCycles === "object"
                  ? v.workstation.claimedShiftCycles
                  : {}
              }
            : { claimedDailyDates: {}, claimedShiftCycles: {} },
          tutorial: v.tutorial && typeof v.tutorial === "object"
            ? {
                completed: Boolean(v.tutorial.completed),
                step: Math.max(0, Math.floor(Number(v.tutorial.step) || 0)),
                updatedAt: Number(v.tutorial.updatedAt) || 0
              }
            : { completed: false, step: 0, updatedAt: 0 }
        };
        emit("save");
        if (S.save.cityId && S.save.cityId !== S.currentCity) {
          syncMapFromServer().catch(() => {});
        }
      }
      if (first) { first = false; resolve(!!v); }
    });

    listen(ref(db, "world/publicFarm"), (s) => { S.farm = s.val() || {}; emit("farm"); });
    listen(ref(db, "world/lands"), (s) => { S.lands = s.val() || {}; emit("lands"); });
    listen(ref(db, "world/landTiles"), (s) => { S.landTiles = s.val() || {}; emit("farm"); });
    offs.push(onValue(ref(db, "world/govState"), (s) => {
      const v = s.val();
      if (v && typeof v === "object") {
        if (
          (v.marketConfig && typeof v.marketConfig === "object") ||
          (v.animalMarketConfig && typeof v.animalMarketConfig === "object") ||
          (v.blacksmithConfig && typeof v.blacksmithConfig === "object")
        ) {
          applyServerMarketIfChanged(v.marketConfig, v.marketUpdatedAt, v.animalMarketConfig, v.blacksmithConfig);
        }
        if (v.billboardAds && typeof v.billboardAds === "object") {
          mergeBillboardAds(v.billboardAds);
        }
        if (v.signBannerBroadcast && typeof v.signBannerBroadcast === "object") {
          handleServerBannerBroadcast(v.signBannerBroadcast);
        }
        if (v.adminBroadcast && typeof v.adminBroadcast === "object") {
          checkAndTriggerBroadcast(v);
        }
        if (!isDraggingMapItem()) {
          applyServerMapIfChanged(v);
        }
      }
    }, () => {}));
    listen(query(ref(db, "market/listings"), orderByChild("createdAt"), limitToLast(200)), (s) => {
      S.listings = s.val() || {};
      emit("listings");
    });
    listen(query(ref(db, "market/buyOrders"), orderByChild("createdAt"), limitToLast(200)), (s) => {
      S.buyOrders = s.val() || {};
      emit("buyOrders");
    });

    // Money from items sold to other players arrives in the inbox.
    offs.push(onChildAdded(ref(db, `users/${uid}/inbox`), (s) => collectSale(s.key, s.val()), (e) => console.warn("[inbox]", e)));
  });
}

export function stopSync() {
  offs.forEach((off) => { try { off(); } catch (_) {} });
  offs = [];
}

on("tutorial:persist", ({ uid, payload }) => {
  if (!uid || !payload) return;
  commit({ [savePath(uid, "tutorial")]: payload }).catch(() => {});
});

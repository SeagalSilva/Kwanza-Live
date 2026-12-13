// Planting and harvesting, on the public farm and on private lands.
import { S, now, inv } from "../state.js";
import { emit } from "../bus.js";
import { serverTimestamp, increment } from "../firebase.js";
import { CROPS, getCropPhase, evaluateCropState } from "../data/crops.js";
import { seedId, cropItemId } from "../data/items.js";
import { PUBLIC_FARM_LIMIT, WITHER_AFTER_RIPE_MS } from "../config.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { fmtTime } from "../utils.js";
import { commit, savePath } from "./db.js";
import { playPlant, playHarvest } from "./audio.js";
import { grantSkillXp, getPlayerSkillSummary } from "./skills.js";
import { reportMissionEvent } from "./social.js";
import { triggerPlayerAction, spawnPlantFx, spawnHarvestFx, spawnClearFx } from "../world/actionFx.js";

export { getCropPhase };

export const tilePath = (scope, key) =>
  scope === "public" ? `world/publicFarm/${key}` : `world/landTiles/${scope}/${key}`;

export const tileData = (scope, key) =>
  scope === "public" ? S.farm[key] : (S.landTiles[scope] || {})[key];

/** empty | growing | ripe | withered  (+ progress / phase / seconds left) */
export function cropState(tile) {
  return evaluateCropState(tile, now());
}

/** Public land is open to everybody; a private land only to its owner. */
export const canUseScope = (scope) => scope === "public" || S.lands[scope]?.owner === S.uid;

export const landModeOf = (scope) =>
  scope === "public" ? "farm" : (S.landOps?.[scope]?.mode || S.lands?.[scope]?.mode || "farm");

const busy = new Set();
async function guarded(key, fn) {
  if (busy.has(key)) return;
  busy.add(key);
  try { await fn(); } finally { busy.delete(key); }
}

function parseTileCoords(key) {
  const [tx, ty] = String(key || "0_0").split("_").map(Number);
  return { tx: Number.isFinite(tx) ? tx : 0, ty: Number.isFinite(ty) ? ty : 0 };
}

export async function interactTile(scope, key, actor = null) {
  if (!canUseScope(scope)) { toast(t("msg.notYourLand"), "bad"); return; }
  const tile = tileData(scope, key);
  const st = cropState(tile);

  if (st.stage === "empty") {
    if (scope !== "public" && landModeOf(scope) !== "farm") {
      toast(t("msg.landNotFarmMode"), "bad");
      return;
    }
    return plant(scope, key, actor);
  }

  const crop = t(`crop.${tile.crop}`);
  const owner = tile.byName || "?";
  if (st.stage === "growing") {
    toast(t("msg.growingPhase", { crop, phase: st.phase, max: st.maxPhases, time: fmtTime(st.left), name: owner }));
    return;
  }
  if (st.stage === "withered") return clearTile(scope, key, actor);
  if (tile.by !== S.uid) { toast(t("msg.belongsTo", { crop, name: owner }), "bad"); return; }
  return harvest(scope, key, tile, actor);
}

async function plant(scope, key, actor = null) {
  const cropId = S.selectedSeed;
  const c = CROPS[cropId];
  const seed = seedId(cropId);
  if (!c || inv(seed) < 1) { toast(t("msg.noSeeds", { crop: t(`crop.${cropId}`) }), "bad"); return; }

  if (scope === "public") {
    const mine = Object.values(S.farm).filter((x) => x && x.by === S.uid).length;
    if (mine >= PUBLIC_FARM_LIMIT) { toast(t("msg.limitPublic", { n: PUBLIC_FARM_LIMIT }), "bad"); return; }
  }

  const { tx, ty } = parseTileCoords(key);
  if (actor) triggerPlayerAction(actor, "plant", { tx, ty, cropId });

  await guarded(key, async () => {
    const ok = await commit({
      [tilePath(scope, key)]: {
        crop: cropId, by: S.uid, byName: S.profile.username,
        at: serverTimestamp(), ttl: c.grow * 1000 + WITHER_AFTER_RIPE_MS
      },
      [savePath(S.uid, `inv/${seed}`)]: increment(-1)
    }, "msg.tileTaken");
    if (ok) {
      playPlant();
      if (actor) triggerPlayerAction(actor, "plant", { tx, ty, cropId });
      spawnPlantFx({ room: "world", tx, ty, cropId, fromX: actor?.x, fromY: actor?.y });
      await grantSkillXp(4);
      toast(t("msg.planted", { crop: t(`crop.${cropId}`) }), "good");
      emit("tutorial:plant", { scope, key, cropId, tx, ty });
    }
  });
}

async function harvest(scope, key, tile, actor = null) {
  const c = CROPS[tile.crop];
  const yieldQty = Math.max(1, c.yield + (getPlayerSkillSummary().cropYieldBonus || 0));
  const { tx, ty } = parseTileCoords(key);
  if (actor) triggerPlayerAction(actor, "harvest", { tx, ty, cropId: tile.crop });

  await guarded(key, async () => {
    const ok = await commit({
      [tilePath(scope, key)]: null,
      [savePath(S.uid, `inv/${cropItemId(tile.crop)}`)]: increment(yieldQty)
    });
    if (ok) {
      playHarvest();
      if (actor) triggerPlayerAction(actor, "harvest", { tx, ty, cropId: tile.crop });
      spawnHarvestFx({
        room: "world",
        tx,
        ty,
        cropId: tile.crop,
        yieldQty,
        toX: actor?.x,
        toY: actor?.y
      });
      toast(t("msg.harvested", { n: yieldQty, crop: t(`crop.${tile.crop}`), icon: c.emoji }), "good");
      await grantSkillXp(7);
      reportMissionEvent("farm_harvest", 1);
      emit("tutorial:harvest", { scope, key, cropId: tile.crop, yieldQty });
    }
  });
}

/** Abandoned (withered) crops can be cleared by anybody — it frees the tile. */
async function clearTile(scope, key, actor = null) {
  const { tx, ty } = parseTileCoords(key);
  if (actor) triggerPlayerAction(actor, "harvest", { tx, ty, durationMs: 360 });
  await guarded(key, async () => {
    const ok = await commit({ [tilePath(scope, key)]: null });
    if (ok) {
      spawnClearFx({ room: "world", tx, ty });
      toast(t("msg.cleared"));
    }
  });
}

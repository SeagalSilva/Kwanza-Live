import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { RESOURCES, RESOURCE_IDS, ANIMAL_PRODUCT_IDS } from "../js/data/resources.js";
import {
  ANIMALS,
  ANIMAL_FEED_DURATION_MS,
  ANIMAL_LIFESPAN_MS,
  applyAnimalMarketConfig,
  getAnimalStatus
} from "../js/data/animals.js";
import { parseItem, itemIcon, itemEmoji, itemName, ALL_ITEM_IDS } from "../js/data/items.js";
import { setLang } from "../js/i18n.js";
import {
  createDefaultAnimalMarketConfig,
  normalizeAnimalMarketConfig
} from "../server/db.js";
import { mergeRemoteLandOpIntoDb } from "../server/services/firebaseLandSync.js";
import { dbState } from "../server/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

test("animal products are registered as distinct items in RESOURCES, ALL_ITEM_IDS, and i18n", () => {
  assert.deepEqual(ANIMAL_PRODUCT_IDS, ["animal_egg", "animal_goat_milk", "animal_cow_milk"]);

  for (const id of ANIMAL_PRODUCT_IDS) {
    assert.ok(RESOURCE_IDS.includes(id), `${id} must be in RESOURCE_IDS`);
    assert.ok(ALL_ITEM_IDS.includes(id), `${id} must be in ALL_ITEM_IDS`);
    const parsed = parseItem(id);
    assert.deepEqual(parsed, { kind: "resource", category: "animal", resource: id });
    assert.equal(itemEmoji(id), RESOURCES[id].emoji);
    assert.match(itemIcon(id), /^<svg\b/);
    assert.ok(RESOURCES[id].sellPp > 0, `${id} must have a positive sellPp`);
  }

  setLang("pt");
  assert.equal(itemName("animal_egg"), "Ovos");
  assert.equal(itemName("animal_goat_milk"), "Leite de Cabra");
  assert.equal(itemName("animal_cow_milk"), "Leite de Vaca");

  setLang("en");
  assert.equal(itemName("animal_egg"), "Eggs");
  assert.equal(itemName("animal_goat_milk"), "Goat Milk");
  assert.equal(itemName("animal_cow_milk"), "Cow Milk");
});

test("admin animal market config normalizes, updates yields/sellPp/feedCost, and syncs RESOURCES sellPp", () => {
  const prevDef = createDefaultAnimalMarketConfig();
  try {
    const normalized = normalizeAnimalMarketConfig({
      chicken: { yieldQty: 5, sellPp: 14, feedCostBronze: 25 },
      goat: { yieldQty: 0, sellPp: -3, feedCostBronze: 50 },
      cow: { yieldQty: 8, sellPp: 40, feedCostBronze: 90 }
    });
    assert.deepEqual(normalized.chicken, { yieldQty: 5, sellPp: 14, feedCostBronze: 25 });
    assert.equal(normalized.goat.yieldQty, 1);
    assert.equal(normalized.goat.sellPp, 1);
    assert.equal(normalized.goat.feedCostBronze, 50);
    assert.deepEqual(normalized.cow, { yieldQty: 8, sellPp: 40, feedCostBronze: 90 });

    const changed = applyAnimalMarketConfig(normalized);
    assert.equal(changed, true);
    assert.equal(ANIMALS.chicken.yieldQty, 5);
    assert.equal(ANIMALS.chicken.sellPp, 14);
    assert.equal(ANIMALS.chicken.feedCostBronze, 25);
    assert.equal(RESOURCES.animal_egg.sellPp, 14);
    assert.equal(RESOURCES.animal_cow_milk.sellPp, 40);
  } finally {
    applyAnimalMarketConfig(prevDef);
  }
});

test("animal feeding limits production to 10 min and kills animal after 1 real week", () => {
  const cfg = ANIMALS.chicken; // 60s cooldown
  assert.equal(ANIMAL_FEED_DURATION_MS, 10 * 60 * 1000);
  assert.equal(ANIMAL_LIFESPAN_MS, 7 * 24 * 60 * 60 * 1000);

  const t0 = 1_700_000_000_000;
  // Newly bought, unfed animal cannot produce
  const animal = {
    type: "chicken",
    boughtAt: t0,
    firstFedAt: 0,
    deadAt: 0,
    fedUntil: 0,
    lastAt: 0
  };
  let st = getAnimalStatus(animal, cfg, t0 + 120_000);
  assert.equal(st.isDead, false);
  assert.equal(st.isFed, false);
  assert.equal(st.canCollect, false);
  assert.equal(st.canFeed, true);

  // Feed at t1 -> active for 10 min, lifespan is 7 days from t1
  const t1 = t0 + 120_000;
  animal.firstFedAt = t1;
  animal.deadAt = t1 + ANIMAL_LIFESPAN_MS;
  animal.fedUntil = t1 + ANIMAL_FEED_DURATION_MS;
  animal.lastAt = t1;

  // Before cooldown (30s): fed, not yet ready
  st = getAnimalStatus(animal, cfg, t1 + 30_000);
  assert.equal(st.isFed, true);
  assert.equal(st.canCollect, false);
  assert.equal(st.enoughFeedForNext, true);
  assert.equal(st.canFeed, false);

  // At 60s: ready to collect
  st = getAnimalStatus(animal, cfg, t1 + 60_000);
  assert.equal(st.canCollect, true);

  // Collect at t1 + 60s
  animal.lastAt = t1 + 60_000;
  // Advance past 10m feed expiry (at t1 + 11m): 1 cycle finished inside 10m window before expiry -> claimable once
  st = getAnimalStatus(animal, cfg, t1 + 11 * 60_000);
  assert.equal(st.isFed, false);
  assert.equal(st.canCollect, true);

  // Collect that last completed batch at t1 + 11m -> now unfed & no more harvests until fed again
  animal.lastAt = t1 + 11 * 60_000;
  st = getAnimalStatus(animal, cfg, t1 + 20 * 60_000);
  assert.equal(st.isFed, false);
  assert.equal(st.canCollect, false);
  assert.equal(st.canFeed, true);

  // After 1 real week (t1 + 7 days): animal dies, cannot feed/collect, must be removed
  st = getAnimalStatus(animal, cfg, t1 + ANIMAL_LIFESPAN_MS);
  assert.equal(st.isDead, true);
  assert.equal(st.canFeed, false);
  assert.equal(st.canCollect, false);
  assert.equal(st.canRemove, true);
});

test("server routes and Firebase land sync preserve animal lifecycle and market configuration", () => {
  const serverLandsSrc = fs.readFileSync(path.join(ROOT_DIR, "server", "routes", "lands.js"), "utf8");
  const serverEconSrc = fs.readFileSync(path.join(ROOT_DIR, "server", "routes", "economy.js"), "utf8");

  assert.match(serverLandsSrc, /router\.post\(["']\/animal\/validate-feed["']/);
  assert.match(serverLandsSrc, /router\.post\(["']\/animal\/feed["']/);
  assert.match(serverLandsSrc, /router\.post\(["']\/animal\/remove["']/);
  assert.match(serverEconSrc, /ANIMAL_BY_PRODUCT/);

  const prevLandOps = JSON.parse(JSON.stringify(dbState.landOperations || {}));
  try {
    dbState.landOperations = {};
    const remoteOp = {
      owner: "owner_anim_1",
      ownerName: "Criador",
      mode: "animals",
      animals: {
        a1: {
          type: "cow",
          boughtAt: 1000,
          firstFedAt: 2000,
          deadAt: 2000 + ANIMAL_LIFESPAN_MS,
          fedUntil: 2000 + ANIMAL_FEED_DURATION_MS,
          lastAt: 2000
        }
      },
      stock: {},
      updatedAt: 5000
    };
    assert.equal(mergeRemoteLandOpIntoDb("L9", remoteOp, "owner_anim_1"), true);
    const savedAnim = dbState.landOperations.L9.animals.a1;
    assert.equal(savedAnim.firstFedAt, 2000);
    assert.equal(savedAnim.deadAt, 2000 + ANIMAL_LIFESPAN_MS);
    assert.equal(savedAnim.fedUntil, 2000 + ANIMAL_FEED_DURATION_MS);
  } finally {
    dbState.landOperations = prevLandOps;
  }
});

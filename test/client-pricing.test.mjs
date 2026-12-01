import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMapConfig, LAND_META } from "../js/world/map.js";
import { LAND_PRICE_BRONZE_EQUIV, LAND_PRICE_GOLD } from "../js/data/lands.js";

const by = (id) => LAND_META.find((l) => l.id === id);
// Same formula as js/systems/lands.js landPriceBronze (it imports firebase, so it is restated here).
const landPriceBronze = (meta) =>
  Math.max(1, Math.round(((meta?.priceGold || LAND_PRICE_GOLD) / LAND_PRICE_GOLD) * LAND_PRICE_BRONZE_EQUIV));

test("admin price-only edit reprices without moving the land", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: { L3: { priceGold: 25 } } }, []);
  assert.equal(by("L3").priceGold, 25);
  assert.equal(by("L3").price, 25);
  assert.equal(by("L3").x0, 40);
  assert.equal(by("L3").y0, 24);
});

test("moving a land keeps its admin price", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: { L3: { x0: 40, y0: 30, priceGold: 25 } } }, []);
  assert.equal(by("L3").priceGold, 25);
  assert.equal(by("L3").y0, 30);
});

test("custom land price comes from the override", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: { L20: { x0: 20, y0: 20, priceGold: 77 } } },
    [{ id: "L20", x0: 20, y0: 20, priceGold: 77 }]);
  assert.equal(by("L20").priceGold, 77);
});

test("default land price is unchanged in bronze", () => {
  applyMapConfig({ width: 48, height: 40, buildings: {}, lands: {} }, []);
  assert.equal(landPriceBronze(by("L1")), LAND_PRICE_BRONZE_EQUIV);
});

test("bronze price scales with the admin gold price", () => {
  assert.equal(landPriceBronze({ priceGold: 20 }), LAND_PRICE_BRONZE_EQUIV * 2);
});
